#!/usr/bin/env python3
"""Klar: tradutor ao vivo EN -> PT-BR. Ouve o áudio do computador, traduz e fala / legenda."""
import argparse
import os
import queue
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import audio
import config
import engines
import legendas_tela
import preparar
import splash


class State:
    """Estado compartilhado entre a janela e as threads."""
    def __init__(self, voice=True, subs=True, show_en=True):
        self.voice, self.subs, self.show_en = voice, subs, show_en


class Aviso:
    """Evita repetir o mesmo aviso na tela a cada trecho."""
    def __init__(self, ui_q, intervalo=10.0):
        self.ui_q, self.intervalo, self.ultimo = ui_q, intervalo, 0.0

    def __call__(self, msg):
        if time.time() - self.ultimo > self.intervalo:
            self.ultimo = time.time()
            self.ui_q.put(("status", msg, None))


# ----------------------------------------------------------------------------
# Pipeline:  captura -> [dispatcher] -> STT (vários em paralelo) -> [coletor, em ordem]
#            -> tradução -> legenda + fila de voz -> [voz]
# ----------------------------------------------------------------------------
def tarefa_stt(stt, trecho, t_end, max_lag):
    """Roda numa thread do pool. Pula trechos velhos demais para não acumular atraso."""
    if time.time() - t_end > max_lag:
        return ("pulado", None, 0.0)
    t0 = time.time()
    texto = stt.transcribe(trecho)
    return ("ok", texto, time.time() - t0)


def dispatcher(seg_q, pool, fut_q, stt, max_lag, stop):
    while not stop.is_set():
        try:
            t_end, trecho = seg_q.get(timeout=0.3)
        except queue.Empty:
            continue
        fut = pool.submit(tarefa_stt, stt, trecho, t_end, max_lag)
        fut_q.put((fut, t_end, len(trecho) / audio.SAMPLE_RATE))


def coletor(fut_q, translator, ui_q, tts_q, state, stop, workers=1):
    """Pega os resultados NA ORDEM em que a fala aconteceu, traduz e distribui."""
    aviso = Aviso(ui_q)
    aviso_lento = Aviso(ui_q, intervalo=60.0)
    ema, n = None, 0               # velocidade média da transcrição (1.0 = igual ao tempo real)
    while not stop.is_set():
        try:
            fut, t_end, dur = fut_q.get(timeout=0.3)
        except queue.Empty:
            continue
        try:
            status, en, t_stt = fut.result()
        except Exception as e:  # noqa: BLE001
            print("Erro na transcrição:", e)
            aviso(f"Erro: {e}")
            continue
        if status == "pulado":
            print(f"[!] atrasado: pulei um trecho de {dur:.1f}s")
            aviso("Atrasado: pulando trechos. Use --fast ou um modelo menor.")
            continue
        rtf = t_stt / max(dur, 0.5)
        ema = rtf if ema is None else 0.7 * ema + 0.3 * rtf
        n += 1
        if n >= 4 and ema > 0.8 * workers:
            aviso_lento(f"Transcrição lenta ({ema:.1f}x o tempo real). Use um modelo menor ou o modo online.")
        if not en:
            continue
        try:
            t1 = time.time()
            pt = translator.translate(en)
            t_tr = time.time() - t1
        except Exception as e:  # noqa: BLE001
            print("Erro na tradução:", e)
            aviso(f"Erro: {e}")
            continue
        atraso = time.time() - t_end
        print(f"[trecho {dur:.1f}s | STT {t_stt:.1f}s | trad {t_tr:.1f}s | atraso {atraso:.1f}s]\n"
              f"  EN: {en}\n  PT: {pt}")
        ui_q.put(("sub", en, pt))
        if state.voice:
            tts_q.put((t_end, pt))


def worker_voz(tts_q, tts, player, state, gate, use_gate, ui_q, stop, max_lag):
    """Fala a tradução. Se a fila acumular, junta as frases numa fala só e acelera a voz
    (em vez de descartar)."""
    aviso = Aviso(ui_q)
    while not stop.is_set():
        try:
            itens = [tts_q.get(timeout=0.3)]
        except queue.Empty:
            continue
        while True:
            try:
                itens.append(tts_q.get_nowait())
            except queue.Empty:
                break
        agora = time.time()
        frescos = [t for (te, t) in itens if agora - te <= max_lag + 10]   # voz velha demais não ajuda
        if not frescos or not state.voice:
            continue
        boost = min(40, (len(frescos) - 1) * 15)       # acumulou? fala mais rápido
        try:
            pcm, sr = tts.synth(" ".join(frescos), boost)
            if not state.voice:
                continue
            if use_gate:
                gate.set()
            player.play(pcm, sr)
        except Exception as e:  # noqa: BLE001
            print("Erro na voz:", e)
            aviso(f"Erro na voz: {e}")
        finally:
            if use_gate:
                time.sleep(0.4)
                gate.clear()


def main():
    p = argparse.ArgumentParser(description=f"{config.NOME}: tradutor ao vivo EN -> PT-BR (voz e legenda)")
    p.add_argument("--list-devices", action="store_true", help="lista dispositivos de áudio e sai")
    p.add_argument("--input", help="parte do nome da fonte a capturar (padrão: loopback da saída padrão; "
                                   "no macOS: BlackHole)")
    p.add_argument("--output", help="parte do nome da saída onde a voz traduzida toca (padrão: saída padrão)")
    p.add_argument("--stt", choices=["openai", "local"], default=None, help="transcrição (padrão: auto)")
    p.add_argument("--local-model", default=None,
                   help="modelo do faster-whisper: tiny.en / base.en / small.en / medium.en (só inglês, recomendados) "
                        "ou tiny / base / small / medium (multilíngues)")
    p.add_argument("--llm-model", default=os.getenv("LLM_MODEL", "gpt-4o-mini"), help="modelo de tradução")
    p.add_argument("--translator", choices=["llm", "argos"], default=None,
                   help="tradução: llm (OpenAI) ou argos (offline) (padrão: auto)")
    p.add_argument("--tts", choices=["edge", "openai", "piper"], default=None, help="voz (padrão: auto)")
    p.add_argument("--piper-model", default=None, help="arquivo de voz do Piper (padrão: baixa sozinho)")
    p.add_argument("--offline", action="store_true",
                   help="atalho: tudo local, sem chave e sem internet (--stt local --translator argos --tts piper)")
    p.add_argument("--setup-offline", action="store_true",
                   help="baixa tudo o que o modo offline precisa (internet só uma vez)")
    p.add_argument("--voice", help="nome da voz (edge: pt-BR-AntonioNeural / pt-BR-FranciscaNeural / "
                                   "pt-BR-ThalitaMultilingualNeural; openai: coral, nova, ...)")
    p.add_argument("--rate", default=None, help="velocidade da voz no modo edge (ex.: +25%%; padrão +10%%)")
    p.add_argument("--gate", action="store_true",
                   help="ignora a captura enquanto a voz toca (ligado sozinho se a voz e a captura são o mesmo dispositivo)")
    p.add_argument("--no-voice", action="store_true", help="começa sem voz (só legenda)")
    p.add_argument("--no-subs", action="store_true", help="começa sem legenda (só voz)")
    # --- para falantes rápidos ---
    p.add_argument("--fast", action="store_true",
                   help="falante rápido: trechos curtos, voz mais rápida e tradução concisa")
    p.add_argument("--concise", action="store_true", help="pede traduções mais curtas ao LLM (só --translator llm)")
    p.add_argument("--workers", type=int, default=None,
                   help="transcrições em paralelo (padrão: 3 online, 1 local)")
    p.add_argument("--max-lag", type=float, default=12.0,
                   help="atraso máximo em segundos; trechos mais velhos são pulados (padrão 12)")
    p.add_argument("--threads", type=int, default=None,
                   help="núcleos usados na transcrição local (padrão: todos menos 1)")
    p.add_argument("--beam", type=int, default=None,
                   help="precisão da transcrição local: 1 = mais rápido, 3+ = mais preciso (padrão: 1 no --fast, 2 senão)")
    p.add_argument("--glossary", default="",
                   help='nomes e termos difíceis, separados por vírgula (ex.: "Kubernetes, OKR, Acme")')
    p.add_argument("--traduzir-termos", action="store_true",
                   help="traduz também os termos técnicos (por padrão endpoint, API, upload, token... ficam em inglês)")
    # --- modo "legenda do Zoom": lê a legenda traduzida da tela (OCR) e só fala ---
    p.add_argument("--zoom", action="store_true",
                   help="lê a legenda traduzida que o Zoom mostra na tela (OCR) e fala, em vez de ouvir o áudio")
    p.add_argument("--regiao", default=None, help="região da legenda: esquerda,topo,largura,altura (ou use --escolher-regiao)")
    p.add_argument("--escolher-regiao", action="store_true", help="abre uma foto da tela para você marcar a legenda e sai")
    p.add_argument("--ocr", choices=["auto", "windows", "tesseract"], default="auto", help="programa de OCR (padrão: auto)")
    p.add_argument("--intervalo-ocr", type=float, default=0.5, help="segundos entre leituras da tela (padrão 0.5)")
    p.add_argument("--estavel", type=float, default=1.2,
                   help="segundos que o texto precisa ficar igual antes de ser falado (padrão 1.2)")
    p.add_argument("--ignorar", action="append", default=[],
                   help="expressão regular de linhas a ignorar na legenda (pode repetir)")
    p.add_argument("--ver-ocr", action="store_true", help="mostra no terminal o texto lido da tela (para ajustar a região)")
    p.add_argument("--zoom-ingles", action="store_true", help="a legenda do Zoom está em inglês: traduz antes de falar")
    p.add_argument("--config", action="store_true", help="abre a janela de configuração")
    p.add_argument("--version", action="version", version=f"{config.NOME} {config.VERSAO}")
    args = p.parse_args()

    if args.list_devices:
        audio.list_devices()
        return

    try:
        from dotenv import load_dotenv
        load_dotenv(os.path.join(config.data_dir(), ".env"))
        load_dotenv()
    except ImportError:
        pass

    if args.escolher_regiao:
        preparar.garantir(preparar.CORE + preparar.ZOOM)
        import setup_gui
        reg = legendas_tela.selecionar_regiao()
        if not reg:
            print("Nenhuma região escolhida.")
            return
        s = setup_gui.carregar()
        s["region"], s["source"] = [reg["left"], reg["top"], reg["width"], reg["height"]], "zoom"
        setup_gui.salvar(s)
        print(f"Região salva: {reg}\nAgora rode:  python app.py --zoom   (ou abra pelo lançador)")
        return

    # Início por duplo clique (sem argumentos) ou --config: janela de configuração + escolhas salvas
    puro = len(sys.argv) == 1
    if puro or args.config:
        import setup_gui
        s = setup_gui.carregar()
        tem_chave = bool(os.getenv("OPENAI_API_KEY"))
        if args.config or s["ask"]:
            s = setup_gui.perguntar(s, tem_chave, audio.nomes_saidas(), audio.nomes_entradas())
            if s is None:
                return
            setup_gui.salvar(s)
            tem_chave = bool(os.getenv("OPENAI_API_KEY"))      # a janela pode ter salvado uma chave
        setup_gui.aplicar(s, args, tem_chave)
    args.local_model = args.local_model or "base.en"

    config.resolver_motores(args)
    regiao = None
    if args.zoom:
        regiao = _normalizar_regiao(args.regiao)
        if regiao is None:
            raise SystemExit("Falta escolher a região da legenda do Zoom.\n"
                             "Abra a janela de configuração (Configurar-...) e clique em \"Escolher região da legenda...\", "
                             "ou rode:  python app.py --escolher-regiao")
        args.stt = "nenhum"                              # não ouve o áudio
        if not args.zoom_ingles:
            args.translator = "nenhum"                   # a legenda já vem traduzida pelo Zoom
    splash.rodar(lambda: preparar.garantir(preparar.pacotes_para(args)))   # instala só o que falta

    if args.setup_offline:
        print("Preparando tudo para uso offline (precisa de internet só agora)...")
        preparar.garantir(preparar.CORE + preparar.OFFLINE)
        engines.ArgosTranslator()
        config.garantir_voz_piper()
        engines.LocalSTT(args.local_model, args.threads)
        print("Pronto! Agora dá pra usar sem internet:  python app.py --offline")
        return

    def montar():
        usa_openai = "openai" in (args.stt, args.tts) or args.translator == "llm"
        client = None
        if usa_openai:
            if not os.getenv("OPENAI_API_KEY"):
                raise SystemExit("Falta a OPENAI_API_KEY para os modos online.\n"
                                 "Sem chave? Rode no modo offline:  python app.py --offline")
            from openai import OpenAI
            client = OpenAI()

        modo = "ONLINE (OpenAI)" if usa_openai else "OFFLINE (tudo local)"
        print(f"Modo: {modo}  |  " + ("LEGENDA DO ZOOM (OCR)  |  " if args.zoom else "")
              + f"transcrição={args.stt}  tradução={args.translator}  voz={args.tts}"
              + ("  |  RÁPIDO" if args.fast else ""))

        rate = args.rate or ("+25%" if args.fast else "+10%")
        workers = args.workers or (3 if args.stt == "openai" else 1)
        seg_kw = (dict(silence_end=0.35, soft_max=3.5, hard_max=6.0, min_speech=0.3, micro=0.1)
                  if args.fast else {})

        # termos que ficam em inglês: os do seu glossário + a lista técnica padrão
        termos = [t.strip() for t in re.split(r"[,;\n]", args.glossary or "") if t.strip()]
        if not args.traduzir_termos:
            termos += config.TERMOS_TECNICOS
        termos_txt = ", ".join(termos)               # também ajuda a transcrição a acertar essas palavras
        beam = args.beam or (1 if args.fast else 2)
        if args.stt == "nenhum":
            stt = None
        elif args.stt == "openai":
            stt = engines.OpenAISTT(client, termos_txt)
        else:
            stt = engines.LocalSTT(args.local_model, args.threads, beam, termos_txt)
        if args.translator == "nenhum":
            translator = None
        elif args.translator == "llm":
            translator = engines.Translator(client, args.llm_model, concise=args.fast or args.concise, termos=termos)
        else:
            translator = engines.ArgosTranslator(termos)
        if args.tts == "edge":
            tts = engines.EdgeTTS(args.voice or "pt-BR-AntonioNeural", rate)
        elif args.tts == "piper":
            tts = engines.PiperTTS(args.piper_model or config.garantir_voz_piper())
        else:
            tts = engines.OpenAITTS(client, voice=args.voice or "coral")

        return usa_openai, workers, seg_kw, stt, translator, tts

    usa_openai, workers, seg_kw, stt, translator, tts = splash.rodar(montar)

    speaker = audio.find_speaker_auto(args.output)
    player = audio.Player(speaker)
    state = State(voice=not args.no_voice, subs=not args.no_subs)
    stop, gate = threading.Event(), threading.Event()
    seg_q, fut_q, ui_q, tts_q = queue.Queue(), queue.Queue(), queue.Queue(), queue.Queue()
    pool = ThreadPoolExecutor(max_workers=workers, thread_name_prefix="stt")

    def erro(msg):
        print(msg)
        ui_q.put(("status", msg, None))

    if args.zoom:
        # ---- legenda do Zoom: captura a tela, faz OCR, fala só o texto novo ----
        print(f"Sistema: {sys.platform}\nLendo a tela na região {regiao}\nVoz sai em: {speaker.name}")
        state.subs = False                  # o Zoom já mostra a legenda; dá para ligar no Klar se quiser
        rastreador = legendas_tela.Rastreador(estavel=args.estavel, ignorar=args.ignorar)

        def emitir(texto):
            if args.zoom_ingles and translator is not None:
                try:
                    texto = translator.translate(texto)
                except Exception as e:  # noqa: BLE001
                    erro(f"Erro na tradução: {e}")
                    return
            print(f"[Zoom] {texto}")
            ui_q.put(("sub", "", texto))
            if state.voice:
                tts_q.put((time.time(), texto))

        threads = [
            threading.Thread(target=legendas_tela.iniciar_leitura,
                             args=(regiao, args.ocr, rastreador, emitir, stop, args.intervalo_ocr, args.ver_ocr, erro),
                             daemon=True),
            threading.Thread(target=worker_voz,
                             args=(tts_q, tts, player, state, gate, False, ui_q, stop, args.max_lag), daemon=True),
        ]
        ui_kw = dict(titulo="legenda do Zoom",
                     evitar=(regiao["left"], regiao["top"], regiao["width"], regiao["height"]))
        inicio = "Lendo a legenda do Zoom... (use --ver-ocr se quiser ver o texto lido)"
    else:
        mic = audio.find_capture(args.input)
        print(f"Sistema: {sys.platform}\nCapturando de: {mic.name}\nVoz sai em:    {speaker.name}")
        if not args.gate and audio.mesmo_dispositivo(mic, speaker):
            args.gate = True
            print("Captura e voz no mesmo dispositivo: ativei o modo anti-eco (gate) automaticamente.")
        threads = [
            threading.Thread(target=audio.capture_loop,
                             args=(mic, audio.Segmenter(**seg_kw), seg_q, stop, gate, erro), daemon=True),
            threading.Thread(target=dispatcher, args=(seg_q, pool, fut_q, stt, args.max_lag, stop), daemon=True),
            threading.Thread(target=coletor, args=(fut_q, translator, ui_q, tts_q, state, stop, workers), daemon=True),
            threading.Thread(target=worker_voz,
                             args=(tts_q, tts, player, state, gate, args.gate, ui_q, stop, args.max_lag), daemon=True),
        ]
        ui_kw = {}
        inicio = "Ouvindo... toque algum áudio em inglês."
    for t in threads:
        t.start()

    from overlay import Overlay
    ui = Overlay(state, ui_q, on_quit=stop.set, **ui_kw)
    ui_q.put(("status", inicio, None))
    try:
        ui.run()
    except KeyboardInterrupt:
        pass
    finally:
        stop.set()
        pool.shutdown(wait=False, cancel_futures=True)


def _normalizar_regiao(r):
    """Aceita "l,t,w,h", lista [l,t,w,h] ou dict. Devolve dict ou None."""
    if not r:
        return None
    if isinstance(r, str):
        return legendas_tela.regiao_de_texto(r)
    if isinstance(r, (list, tuple)) and len(r) == 4:
        return {"left": int(r[0]), "top": int(r[1]), "width": int(r[2]), "height": int(r[3])}
    if isinstance(r, dict):
        return {k: int(r[k]) for k in ("left", "top", "width", "height")}
    return None


@config.libera_tk
def _fatal(msg):
    print(msg, file=sys.stderr)
    if getattr(sys, "frozen", False) or not sys.stdin or not sys.stdin.isatty():
        try:
            import tkinter as tk
            from tkinter import messagebox
            r = tk.Tk()
            r.withdraw()
            messagebox.showerror(config.NOME, msg)
            r.destroy()
        except Exception:  # noqa: BLE001
            pass


if __name__ == "__main__":
    if sys.stdout is None or sys.stderr is None:      # app "sem console" (empacotado)
        _log = open(os.path.join(config.data_dir(), "log.txt"), "a", encoding="utf-8", buffering=1)
        sys.stdout = sys.stdout or _log
        sys.stderr = sys.stderr or _log
    try:
        main()
    except SystemExit as e:
        if isinstance(e.code, str):
            _fatal(e.code)
            sys.exit(1)
        raise
    except Exception as e:  # noqa: BLE001
        _fatal(f"Erro inesperado: {e}")
        raise
