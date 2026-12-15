"""Modo "legenda do Zoom": lê a legenda traduzida que o Zoom mostra na tela e entrega só o texto novo.

Fluxo: captura da região (mss) -> prepara a imagem (Pillow) -> OCR (Windows OCR ou Tesseract)
       -> Rastreador (descarta o que já foi falado e espera o texto "firmar") -> voz.

É um jeito mais frágil que ouvir o áudio: depende da legenda estar visível na tela, do OCR acertar o
texto e do Zoom não reescrever muito o que já mostrou. Em compensação aproveita a transcrição e a
tradução do próprio Zoom.
"""
import collections
import difflib
import math
import os
import re
import shutil
import sys
import time
import unicodedata
import zlib

import config


class OcrIndisponivel(Exception):
    pass


# ----------------------------------------------------------------------------
# Texto: limpeza e comparação
# ----------------------------------------------------------------------------
def _canon(palavra):
    """Forma de comparação: minúsculas, sem acento e sem pontuação."""
    p = unicodedata.normalize("NFKD", palavra.lower())
    p = "".join(ch for ch in p if not unicodedata.combining(ch))
    return re.sub(r"[^0-9a-z]", "", p)


_ROTULO = re.compile(r"^\s*[^\W\d_][\w.'’\- ]{0,40}\s*\([^)]{1,32}\)\s*:?\s*$")   # "Gervin (anans3)"
_ROTULO2 = re.compile(r"^\s*[^\W\d_][\w.'’\- ]{0,30}:\s*$")                       # "Gervin:"
_UMA_LETRA = {"a", "e", "o"}          # palavras de uma letra em português (é/à viram e/a na comparação)
_LIXO = "|_~`*#\\/[]{}<>"


def _parecidas(a, b):
    """Duas palavras (já na forma de comparação) iguais, ou quase iguais por erro de OCR (1 letra trocada)."""
    if a == b:
        return True
    if min(len(a), len(b)) < 4 or abs(len(a) - len(b)) > 1:
        return False                                     # palavras curtas só valem se forem idênticas
    return difflib.SequenceMatcher(None, a, b).ratio() >= 0.75


def _quase_igual(a, b):
    """Para palavras que esperamos ver naquele ponto: aceita uma letra trocada mesmo em palavra curta."""
    if _parecidas(a, b):
        return True
    return len(a) == len(b) >= 2 and sum(x != y for x, y in zip(a, b)) == 1


def termina_frase(palavra):
    return palavra.rstrip("\"')»”").endswith((".", "?", "!", "…"))


class Rastreador:
    """Recebe o texto lido da tela a cada ciclo e devolve só o que ainda não foi falado.

    - O que já está na tela quando começa é tratado como já ouvido (não repete o passado).
    - Alinha o texto da tela com o histórico do que foi falado (a legenda rola e é reescrita).
    - Só entrega palavras que ficaram iguais por `estavel` segundos, para não falar texto provisório
      que o Zoom ainda vai corrigir. Quando a legenda para de crescer (`ocioso`), entrega o resto.
    """

    def __init__(self, estavel=1.2, ocioso=1.6, min_palavras=5, ignorar=()):
        self.estavel, self.ocioso, self.min_palavras = estavel, ocioso, min_palavras
        self.ignorar = [re.compile(p, re.I) for p in ignorar]
        self.hist = collections.deque(maxlen=300)       # chaves das palavras já entregues
        self.pend = []                                  # [(palavra, chave, desde)]
        self.ultima_mudanca = 0.0
        self.semeado = False
        self.n_visiveis = 0                              # palavras na tela na última leitura

    # -- limpeza do que o OCR devolveu ---------------------------------------
    def limpar(self, texto):
        if not texto:
            return []
        linhas = []
        for linha in str(texto).splitlines():
            linha = linha.strip()
            if not linha or _ROTULO.match(linha) or _ROTULO2.match(linha):
                continue                                 # vazio ou nome de quem fala
            if any(r.search(linha) for r in self.ignorar):
                continue
            linhas.append(linha)
        palavras = []
        for tok in " ".join(linhas).split():
            t = tok.strip(_LIXO)
            c = _canon(t)
            if not c or (len(c) == 1 and c not in _UMA_LETRA and not c.isdigit()):
                continue                                 # sobra de OCR (|, I, ~...)
            palavras.append(t)
        return palavras

    # -- onde começa o texto novo ---------------------------------------------
    def _onde_comeca_o_novo(self, chaves):
        """Procura, no texto da tela, as últimas palavras já faladas (tolerando erros de OCR e o Zoom
        encurtando o final da legenda). Devolve o índice da primeira palavra nova (0 = a tela é toda nova)."""
        h = list(self.hist)
        if not h or not chaves:
            return 0
        for m in range(min(8, len(h)), 1, -1):          # tenta com 8 palavras, depois 7, 6... até 2
            for sumiram in range(0, 4):                  # as últimas `sumiram` palavras podem ter sumido da tela
                if len(h) - sumiram < m:
                    break
                alvo = h[len(h) - sumiram - m:len(h) - sumiram]
                minimo = max(2, math.ceil(0.7 * m))      # aceita ~30% de palavras com erro
                melhor = None
                for ini in range(0, len(chaves) - m + 1):
                    if m < 4 and ini > 2:
                        break                            # trechos curtos só valem no começo da tela
                    pont = sum(_parecidas(a, b) for a, b in zip(alvo, chaves[ini:ini + m]))
                    if pont >= minimo and (melhor is None or pont >= melhor[0]):
                        melhor = (pont, ini + m)         # em empate, fica com a ocorrência mais recente
                if melhor:
                    pos = melhor[1]
                    for k in range(sumiram):             # versões rasuradas das palavras que "sumiram"
                        if pos < len(chaves) and _quase_igual(h[len(h) - sumiram + k], chaves[pos]):
                            pos += 1
                        else:
                            break
                    return pos
        # Trava: se quase todas as palavras longas da tela já foram faladas, não é texto novo.
        longas = [i for i, c in enumerate(chaves) if len(c) >= 5]
        if len(longas) >= 5:
            conhecidas = set(h)
            ja = [i for i in longas if chaves[i] in conhecidas
                  or any(_parecidas(chaves[i], k) for k in conhecidas if k[:1] == chaves[i][:1])]
            if len(ja) >= 0.7 * len(longas):
                return ja[-1] + 1
        return 0

    # -- ciclo ------------------------------------------------------------------
    def atualizar(self, texto, agora=None):
        """Devolve o texto novo a falar (str) ou None."""
        agora = time.monotonic() if agora is None else agora
        palavras = self.limpar(texto)
        self.n_visiveis = len(palavras)
        if not palavras:
            return self._soltar(agora)
        chaves = [_canon(p) for p in palavras]
        if not self.semeado:                             # primeira leitura: já estava na tela, não repete
            self.semeado = True
            self.hist.extend(chaves)
            return None

        ini = self._onde_comeca_o_novo(chaves)
        nova = list(zip(palavras[ini:], chaves[ini:]))

        # Alinha o que estava pendente com o que a tela mostra agora (por conteúdo, tolerando erros de OCR)
        antigas = [e[1] for e in self.pend]
        snap = [next((k for k in antigas if _parecidas(k, c)), c) for c, in ((c,) for _, c in nova)]
        casados = {}                                     # índice na tela nova -> índice em pend
        for a, b, tam in difflib.SequenceMatcher(None, antigas, snap, autojunk=False).get_matching_blocks():
            for k in range(tam):
                casados[b + k] = a + k
        usados = set(casados.values())
        if usados:                                       # as que rolaram para fora, antes da 1ª que ainda aparece
            saindo = [e for i, e in enumerate(self.pend) if i < min(usados) and i not in usados]
        else:                                            # nenhuma aparece mais: fala as que já estavam firmes
            saindo = [e for e in self.pend if agora - e[2] >= self.estavel]

        novos, mudou = [], bool(saindo) or len(nova) != len(self.pend)
        for i, (p, c) in enumerate(nova):
            if i in casados:
                e = self.pend[casados[i]]                # a mesma palavra de antes: mantém a idade
                e[3][p] += 1
                novos.append(e)
            else:
                novos.append([p, c, agora, collections.Counter([p])])   # [palavra, chave, desde, variantes]
                mudou = True
        self.pend = novos
        if mudou:
            self.ultima_mudanca = agora
        antes = self._entregar(saindo)
        depois = self._soltar(agora)
        return " ".join(x for x in (antes, depois) if x) or None

    def _entregar(self, entradas):
        """Transforma entradas pendentes em texto falado e registra no histórico."""
        if not entradas:
            return None
        palavras = [e[3].most_common(1)[0][0] for e in entradas]   # a leitura que mais se repetiu
        self.hist.extend(_canon(p) for p in palavras)
        return " ".join(palavras)

    def _com_pressa(self):
        """As palavras ainda não faladas ocupam boa parte da tela: logo vão rolar para fora e se perder."""
        return self.n_visiveis > 0 and len(self.pend) >= 0.55 * self.n_visiveis

    def _soltar(self, agora):
        if not self.pend:
            return None
        estaveis = 0
        for e in self.pend:
            if agora - e[2] >= self.estavel:
                estaveis += 1
            else:
                break
        if agora - self.ultima_mudanca >= self.ocioso:
            n = len(self.pend)                           # parou de crescer: entrega tudo
        elif estaveis >= (1 if self._com_pressa() else self.min_palavras):
            n = estaveis                                 # prefixo firme, mesmo com a legenda ainda crescendo
        elif estaveis and termina_frase(self.pend[estaveis - 1][0]):
            n = estaveis
        else:
            return None
        saida, self.pend = self.pend[:n], self.pend[n:]
        return self._entregar(saida)


# ----------------------------------------------------------------------------
# Captura da tela e preparo da imagem
# ----------------------------------------------------------------------------
def _mss():
    import mss
    return (getattr(mss, "MSS", None) or mss.mss)()


class Capturador:
    """Captura uma região da tela. Crie e use na MESMA thread (exigência do mss no Windows)."""

    def __init__(self, regiao):
        self.regiao = {k: int(regiao[k]) for k in ("left", "top", "width", "height")}
        self.sct = _mss()

    def pegar(self):
        from PIL import Image
        s = self.sct.grab(self.regiao)
        return Image.frombytes("RGB", s.size, s.bgra, "raw", "BGRX")


def preparar_imagem(img):
    """Deixa a imagem no formato que o OCR prefere: texto escuro em fundo claro, contraste e tamanho bons."""
    from PIL import Image, ImageOps, ImageStat
    g = img.convert("L")
    if ImageStat.Stat(g).mean[0] < 128:                  # legenda clara em fundo escuro (o caso do Zoom)
        g = ImageOps.invert(g)
    g = ImageOps.autocontrast(g)
    if g.height < 400:
        g = g.resize((g.width * 2, g.height * 2), getattr(Image, "Resampling", Image).LANCZOS)
    return g


# ----------------------------------------------------------------------------
# OCR
# ----------------------------------------------------------------------------
class OcrWindows:
    """OCR do próprio Windows (Windows.Media.Ocr, via `winocr`). Precisa do idioma português instalado."""

    def __init__(self):
        import winocr
        self.winocr = winocr
        self.lang, ultimo = None, None
        from PIL import Image
        teste = Image.new("L", (80, 40), 255)
        for cod in ("pt-BR", "pt-PT", "pt"):
            try:
                self._chamar(teste, cod)
                self.lang = cod
                break
            except Exception as e:  # noqa: BLE001
                ultimo = e
        if self.lang is None:
            raise OcrIndisponivel(
                "O OCR do Windows não tem o idioma português instalado "
                f"({ultimo}). Instale (PowerShell como administrador):\n"
                '  Add-WindowsCapability -Online -Name "Language.OCR~~~pt-BR~0.0.1.0"\n'
                "ou adicione o idioma Português (Brasil) em Configurações > Hora e idioma > Idioma.")

    def _chamar(self, img, lang):
        try:
            return self.winocr.recognize_pil_sync(img, lang)
        except TypeError:
            return self.winocr.recognize_pil_sync(img, lang=lang)

    def ler(self, img):
        r = self._chamar(img, self.lang)
        if isinstance(r, dict):
            linhas = r.get("lines")
            if linhas:
                return "\n".join(str(l.get("text", "")) if isinstance(l, dict) else str(getattr(l, "text", ""))
                                 for l in linhas)
            return str(r.get("text", ""))
        return str(getattr(r, "text", r))


class OcrTesseract:
    """Tesseract (precisa do programa instalado + idioma 'por'). Funciona em Windows, Mac e Linux."""

    CAMINHOS_WINDOWS = (r"C:\Program Files\Tesseract-OCR\tesseract.exe",
                        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe")

    def __init__(self):
        import pytesseract
        self.pt = pytesseract
        cmd = shutil.which("tesseract")
        if not cmd and sys.platform.startswith("win"):
            cmd = next((c for c in self.CAMINHOS_WINDOWS if os.path.exists(c)), None)
        if not cmd:
            raise OcrIndisponivel(
                "Não encontrei o Tesseract. Instale: Windows = instalador do UB Mannheim; "
                "Mac = `brew install tesseract tesseract-lang`; Linux = `sudo apt install tesseract-ocr tesseract-ocr-por`.")
        self.pt.pytesseract.tesseract_cmd = cmd
        try:
            langs = self.pt.get_languages(config="")
        except Exception as e:  # noqa: BLE001
            raise OcrIndisponivel(f"O Tesseract não respondeu: {e}")
        if "por" not in langs:
            raise OcrIndisponivel("Falta o idioma português do Tesseract (arquivo 'por.traineddata'): "
                                  "Mac `brew install tesseract-lang`; Linux `sudo apt install tesseract-ocr-por`; "
                                  "Windows: marque 'Portuguese' no instalador.")

    def ler(self, img):
        return self.pt.image_to_string(img, lang="por", config="--psm 6")


def criar_ocr(nome="auto"):
    """Devolve (objeto OCR, nome). Em "auto": Windows OCR no Windows (com Tesseract como plano B)."""
    if nome == "auto":
        ordem = ["windows", "tesseract"] if sys.platform.startswith("win") else ["tesseract"]
    else:
        ordem = [nome]
    erros = []
    for n in ordem:
        try:
            return (OcrWindows() if n == "windows" else OcrTesseract()), n
        except OcrIndisponivel as e:
            erros.append(f"[{n}] {e}")
        except Exception as e:  # noqa: BLE001
            erros.append(f"[{n}] {type(e).__name__}: {e}")
    raise OcrIndisponivel("Não consegui iniciar o OCR.\n" + "\n".join(erros))


# ----------------------------------------------------------------------------
# Laço de leitura (roda numa thread)
# ----------------------------------------------------------------------------
def laco_leitura(cap, ocr, rastreador, emitir, stop, intervalo=0.5, ver_ocr=False, erro=print):
    """A cada `intervalo` s: captura, (se a imagem mudou) faz OCR e entrega o texto novo a `emitir`."""
    anterior, ultimo_texto, falhas = None, "", 0
    while not stop.is_set():
        t0 = time.time()
        try:
            img = preparar_imagem(cap.pegar())
            h = zlib.crc32(img.tobytes())
            if h != anterior:                            # só refaz o OCR se a imagem mudou
                anterior = h
                ultimo_texto = ocr.ler(img)
                if ver_ocr:
                    print("[OCR]", " ".join(ultimo_texto.split()))
                    try:
                        img.save(os.path.join(config.data_dir(), "ocr_ultimo.png"))
                    except Exception:  # noqa: BLE001
                        pass
            novo = rastreador.atualizar(ultimo_texto)
            if novo:
                emitir(novo)
            falhas = 0
        except Exception as e:  # noqa: BLE001
            falhas += 1
            if falhas in (1, 20):
                erro(f"Falha ao ler a legenda da tela: {e}")
        stop.wait(max(0.05, intervalo - (time.time() - t0)))


def iniciar_leitura(regiao, ocr_nome, rastreador, emitir, stop, intervalo, ver_ocr, erro):
    """Cria captura e OCR NA thread de leitura (mss e COM do Windows pedem isso) e roda o laço."""
    try:
        cap = Capturador(regiao)
        ocr, nome = criar_ocr(ocr_nome)
    except Exception as e:  # noqa: BLE001
        erro(str(e))
        return
    print(f"Lendo a legenda da região {regiao} com OCR '{nome}'.")
    laco_leitura(cap, ocr, rastreador, emitir, stop, intervalo, ver_ocr, erro)


# ----------------------------------------------------------------------------
# Escolha da região (janela com a captura da tela: arraste um retângulo)
# ----------------------------------------------------------------------------
def regiao_da_selecao(mon, escala, x0, y0, x1, y1):
    """Converte o retângulo desenhado na imagem reduzida para coordenadas reais da tela."""
    xa, xb = sorted((x0, x1))
    ya, yb = sorted((y0, y1))
    return {"left": int(mon["left"] + xa * escala), "top": int(mon["top"] + ya * escala),
            "width": max(10, int((xb - xa) * escala)), "height": max(10, int((yb - ya) * escala))}


def regiao_de_texto(txt):
    """'esquerda,topo,largura,altura' -> dict."""
    try:
        l, t, w, h = (int(x) for x in re.split(r"[,; ]+", txt.strip()))
    except ValueError:
        raise SystemExit("Use --regiao esquerda,topo,largura,altura (números inteiros, em pixels).")
    return {"left": l, "top": t, "width": w, "height": h}


@config.libera_tk
def selecionar_regiao(pai=None):
    """Abre uma foto da tela; você arrasta um retângulo em volta da legenda. Devolve dict ou None."""
    import base64
    import io
    import tkinter as tk
    from PIL import Image

    with _mss() as sct:
        mon = dict(sct.monitors[0])                      # todos os monitores juntos
        shot = sct.grab(mon)
        img = Image.frombytes("RGB", shot.size, shot.bgra, "raw", "BGRX")

    top = tk.Toplevel(pai) if pai is not None else tk.Tk()
    top.title(f"{config.NOME} — escolha a região da legenda")
    sw, sh = top.winfo_screenwidth(), top.winfo_screenheight()
    reducao = max(img.width / (sw * 0.9), img.height / (sh * 0.8), 1.0)
    exib = img.resize((max(1, int(img.width / reducao)), max(1, int(img.height / reducao))))
    escala = img.width / exib.width
    buf = io.BytesIO()
    exib.save(buf, "PNG")
    foto = tk.PhotoImage(data=base64.b64encode(buf.getvalue()).decode("ascii"))

    tk.Label(top, text="Arraste um retângulo em volta da legenda do Zoom (só a legenda, sem a sua janela do Klar). "
                       "Enter = confirmar · Esc = cancelar", wraplength=exib.width, justify="left").pack(padx=8, pady=6)
    cv = tk.Canvas(top, width=exib.width, height=exib.height, cursor="crosshair", highlightthickness=0)
    cv.pack(padx=8)
    cv.create_image(0, 0, anchor="nw", image=foto)
    cv.foto = foto                                       # evita que a imagem seja descartada
    est = {"ini": None, "fim": None, "ret": None, "res": None}

    def apertou(e):
        est["ini"], est["fim"] = (e.x, e.y), (e.x, e.y)
        if est["ret"]:
            cv.delete(est["ret"])
        est["ret"] = cv.create_rectangle(e.x, e.y, e.x, e.y, outline=config.AMARELO, width=3)

    def arrastou(e):
        if est["ini"]:
            est["fim"] = (e.x, e.y)
            cv.coords(est["ret"], est["ini"][0], est["ini"][1], e.x, e.y)

    def confirmar(*_):
        if est["ini"] and est["fim"] and abs(est["fim"][0] - est["ini"][0]) > 8 and abs(est["fim"][1] - est["ini"][1]) > 8:
            est["res"] = regiao_da_selecao(mon, escala, *est["ini"], *est["fim"])
        top.destroy()

    cv.bind("<ButtonPress-1>", apertou)
    cv.bind("<B1-Motion>", arrastou)
    barra = tk.Frame(top)
    barra.pack(pady=8)
    tk.Button(barra, text="Cancelar", command=top.destroy).pack(side="left", padx=6)
    tk.Button(barra, text="Confirmar", command=confirmar, bg=config.AMARELO, fg="#101114",
              font=("Helvetica", 10, "bold")).pack(side="left", padx=6)
    top.bind("<Return>", confirmar)
    top.bind("<Escape>", lambda e: top.destroy())

    top.lift()
    top.attributes("-topmost", True)
    if pai is not None:
        top.transient(pai)
        top.grab_set()
        top.wait_window()
    else:
        top.mainloop()
    return est["res"]
