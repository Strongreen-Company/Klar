"""Janela de configuração para quem inicia com duplo clique (sem linha de comando).

As escolhas ficam salvas em settings.json (na pasta do app do usuário).
Para abrir a janela de novo: Configurar-Windows.bat / Configurar-Mac.command / Configurar-Linux.sh
(ou `python app.py --config`).
"""
import json
import os

import config

PADRAO = {"mode": "auto", "local_model": "base.en", "glossary": "", "keep_terms": True, "fast": False, "voice": True,
          "subs": True, "output": "", "input": "", "ask": True,
          "source": "audio", "region": None}   # source: "audio" (transcreve) ou "zoom" (lê a legenda da tela)

AUTO = "Automático"
MODELOS = [   # modelos ".en": só inglês, mais precisos e rápidos que os multilíngues do mesmo tamanho
    ("tiny.en", "tiny.en — o mais rápido, erra mais (~75 MB)"),
    ("base.en", "base.en — equilibrado, recomendado sem placa de vídeo (~145 MB)"),
    ("small.en", "small.en — mais preciso, exige PC bom (~485 MB)"),
    ("medium.en", "medium.en — só com placa de vídeo NVIDIA (~1,5 GB)"),
]


def _arquivo():
    return os.path.join(config.data_dir(), "settings.json")


def carregar():
    s = dict(PADRAO)
    try:
        with open(_arquivo(), encoding="utf-8") as f:
            s.update(json.load(f))
    except (OSError, ValueError):
        pass
    if s.get("local_model") in ("tiny", "base", "small", "medium"):   # versão antiga -> modelo só de inglês
        s["local_model"] += ".en"
    return s


def salvar(s):
    try:
        with open(_arquivo(), "w", encoding="utf-8") as f:
            json.dump(s, f, indent=2, ensure_ascii=False)
    except OSError:
        pass


def aplicar(s, args, tem_chave):
    """Copia as escolhas salvas para os argumentos (o que veio da linha de comando tem prioridade)."""
    modo = s["mode"]
    if modo == "online" and not tem_chave:
        modo = "auto"
    if modo == "offline":
        args.offline = True
    elif modo == "online":
        args.stt = args.stt or "openai"
        args.translator = args.translator or "llm"
        args.tts = args.tts or "edge"
    args.local_model = args.local_model or s["local_model"]
    args.glossary = args.glossary or s.get("glossary", "")
    args.traduzir_termos = args.traduzir_termos or not s.get("keep_terms", True)
    args.fast = args.fast or bool(s["fast"])
    args.no_voice = args.no_voice or not s["voice"]
    args.no_subs = args.no_subs or not s["subs"]
    args.output = args.output or (s["output"] or None)
    args.input = args.input or (s["input"] or None)
    args.zoom = args.zoom or s.get("source") == "zoom"
    args.regiao = args.regiao or s.get("region")


def salvar_chave(chave):
    """Guarda OPENAI_API_KEY no .env da pasta de dados (para quem não usa terminal) e já vale nesta sessão."""
    chave = chave.strip()
    if not chave or any(c.isspace() for c in chave):
        raise ValueError("A chave não pode ter espaços.")
    caminho = os.path.join(config.data_dir(), ".env")
    try:
        with open(caminho, encoding="utf-8") as f:
            linhas = [l for l in f.read().splitlines() if not l.startswith("OPENAI_API_KEY=")]
    except OSError:
        linhas = []
    linhas.append(f"OPENAI_API_KEY={chave}")
    with open(caminho, "w", encoding="utf-8") as f:
        f.write("\n".join(linhas) + "\n")
    try:
        os.chmod(caminho, 0o600)             # só o próprio usuário lê (não faz efeito no Windows)
    except OSError:
        pass
    os.environ["OPENAI_API_KEY"] = chave


def abrir_pasta_de_dados():
    import subprocess
    import sys
    pasta = config.data_dir()
    try:
        if sys.platform.startswith("win"):
            os.startfile(pasta)  # noqa: S606
        else:
            subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", pasta])
    except OSError:
        pass


def _resumo_regiao(reg):
    if not reg:
        return "nenhuma região escolhida"
    l, t, w, h = reg
    return f"{w} x {h} px, em ({l}, {t})"


@config.libera_tk
def perguntar(s, tem_chave, saidas, entradas):
    """Mostra a janela. Devolve o dicionário de configurações, ou None se cancelou."""
    import itertools
    import time
    import tkinter as tk
    from tkinter import messagebox, ttk

    root = tk.Tk()
    root.title(f"{config.NOME} — configuração")
    root.resizable(False, False)

    cab = tk.Frame(root, bg="#101114")
    cab.grid(row=0, column=0, sticky="ew")
    tk.Label(cab, text=config.NOME, fg=config.AMARELO, bg="#101114",
             font=("Helvetica", 20, "bold"), padx=16, pady=6).pack(side="left")
    tk.Label(cab, text="tradução ao vivo  EN > PT", fg="#9aa0aa", bg="#101114",
             font=("Helvetica", 10)).pack(side="left")
    tk.Frame(root, bg=config.AMARELO, height=3).grid(row=1, column=0, sticky="ew")
    frm = ttk.Frame(root, padding=16)
    frm.grid(row=2, column=0)

    linha = itertools.count()                      # próxima linha livre da grade (sem números fixos)

    def titulo(texto, topo=12):
        ttk.Label(frm, text=texto, font=("Helvetica", 11, "bold")).grid(row=next(linha), column=0, sticky="w", pady=(topo, 0))

    def colocar(widget, **kw):
        widget.grid(row=next(linha), column=0, sticky=kw.pop("sticky", "w"), **kw)
        return widget

    # ---- 1) o que o Klar vai usar ----
    fonte = tk.StringVar(value=s.get("source", "audio"))
    regiao = {"v": s.get("region")}
    titulo("O que o Klar vai usar", topo=0)
    colocar(ttk.Radiobutton(frm, text="Áudio da reunião (transcreve e traduz sozinho)", variable=fonte, value="audio"))
    colocar(ttk.Radiobutton(frm, text="Legenda do Zoom na tela (lê a legenda que o Zoom já traduziu e só fala)",
                            variable=fonte, value="zoom"))
    linha_reg = ttk.Frame(frm)
    colocar(linha_reg, pady=(2, 0))
    lbl_reg = ttk.Label(linha_reg, text=_resumo_regiao(regiao["v"]), foreground="#666")

    def escolher_regiao():
        try:
            import preparar
            preparar.garantir(preparar.ZOOM)
            import legendas_tela
        except SystemExit as e:
            messagebox.showerror(config.NOME, str(e))
            return
        try:
            root.attributes("-alpha", 0.0)         # esconde esta janela para não sair na foto da tela
        except tk.TclError:
            pass
        root.update()
        time.sleep(0.5)
        try:
            reg = legendas_tela.selecionar_regiao(root)
        except Exception as e:  # noqa: BLE001
            reg = None
            messagebox.showerror(config.NOME, f"Não consegui abrir a tela de seleção: {e}")
        try:
            root.attributes("-alpha", 1.0)
        except tk.TclError:
            pass
        if reg:
            regiao["v"] = [reg["left"], reg["top"], reg["width"], reg["height"]]
            lbl_reg.config(text=_resumo_regiao(regiao["v"]))
            fonte.set("zoom")

    ttk.Button(linha_reg, text="Escolher região da legenda...", command=escolher_regiao).pack(side="left")
    lbl_reg.pack(side="left", padx=8)
    colocar(ttk.Label(frm, text="No modo Zoom o Klar só fala o que o Zoom já mostra; a opção \"Como traduzir\" "
                                "abaixo só escolhe a voz.", foreground="#666", wraplength=520))

    # ---- 2) como traduzir ----
    modo = tk.StringVar(value=s["mode"])
    titulo("Como traduzir")
    colocar(ttk.Radiobutton(frm, text="Automático (nuvem se tiver chave da OpenAI, senão offline)", variable=modo, value="auto"))
    colocar(ttk.Radiobutton(frm, text="Online (OpenAI) — melhor qualidade e mais rápido (precisa da chave abaixo)",
                            variable=modo, value="online"))
    colocar(ttk.Radiobutton(frm, text="Offline — tudo no seu computador, sem chave e sem internet", variable=modo, value="offline"))

    # ---- 3) modelo de transcrição ----
    titulo("Modelo de transcrição (offline, modo áudio)")
    atual = next((d for k, d in MODELOS if k == s["local_model"]), MODELOS[1][1])
    modelo = tk.StringVar(value=atual)
    cb_modelo = colocar(ttk.Combobox(frm, textvariable=modelo, values=[d for _, d in MODELOS], state="readonly", width=58))
    colocar(ttk.Label(frm, text="Modelos .en = só inglês: mais precisos e rápidos. Na 1ª vez o modelo é baixado.",
                      foreground="#666"))

    def _atualiza(*_):
        cb_modelo.state(["disabled"] if modo.get() == "online" else ["!disabled"])
    modo.trace_add("write", _atualiza)
    _atualiza()

    # ---- 4) opções ----
    titulo("Opções")
    fast = tk.BooleanVar(value=s["fast"])
    voz = tk.BooleanVar(value=s["voice"])
    leg = tk.BooleanVar(value=s["subs"])
    colocar(ttk.Checkbutton(frm, text="Falante rápido (trechos curtos, voz mais rápida, tradução concisa)", variable=fast))
    colocar(ttk.Checkbutton(frm, text="Falar a tradução (voz)", variable=voz))
    colocar(ttk.Checkbutton(frm, text="Mostrar legenda", variable=leg))

    # ---- 5) dispositivos ----
    titulo("Onde a voz toca (seu fone)")
    saida = tk.StringVar(value=s["output"] or AUTO)
    colocar(ttk.Combobox(frm, textvariable=saida, values=[AUTO] + saidas, state="readonly", width=58))
    titulo("De onde captura o áudio (reunião) — modo áudio", topo=8)
    entrada = tk.StringVar(value=s["input"] or AUTO)
    colocar(ttk.Combobox(frm, textvariable=entrada, values=[AUTO] + entradas, state="readonly", width=58))

    # ---- 5b) chave da OpenAI (só modo online) ----
    titulo("Chave da OpenAI (opcional, só para o modo Online)", topo=8)
    chave = tk.StringVar()
    colocar(ttk.Entry(frm, textvariable=chave, width=60, show="•"))
    colocar(ttk.Label(frm, text="Já há uma chave salva neste computador (deixe em branco para mantê-la)." if tem_chave
                      else "Fica salva só neste computador, em um arquivo .env na pasta de dados do Klar.",
                      foreground="#666", wraplength=520))

    # ---- 6) glossário e termos ----
    titulo("Nomes e termos difíceis (opcional, separados por vírgula)", topo=8)
    gloss = tk.StringVar(value=s.get("glossary", ""))
    colocar(ttk.Entry(frm, textvariable=gloss, width=60))
    manter = tk.BooleanVar(value=s.get("keep_terms", True))
    colocar(ttk.Checkbutton(frm, text="Manter termos técnicos em inglês (endpoint, API, upload, token...)", variable=manter),
            pady=(6, 0))

    ask = tk.BooleanVar(value=s["ask"])
    colocar(ttk.Checkbutton(frm, text="Mostrar esta janela ao iniciar (desmarque para abrir direto)", variable=ask),
            pady=(12, 0))

    resultado = {"v": None}

    def iniciar(*_):
        if fonte.get() == "zoom" and not regiao["v"]:
            messagebox.showinfo(config.NOME, "Para ler a legenda do Zoom, clique em \"Escolher região da legenda...\" "
                                             "e arraste um retângulo em volta dela.")
            return
        nova = chave.get().strip()
        if modo.get() == "online" and not (tem_chave or nova):
            messagebox.showinfo(config.NOME, "O modo Online precisa da chave da OpenAI. Cole a chave no campo próprio "
                                             "ou escolha Offline/Automático.")
            return
        if nova:
            try:
                salvar_chave(nova)
            except (ValueError, OSError) as e:
                messagebox.showerror(config.NOME, f"Não consegui salvar a chave: {e}")
                return
        chave_modelo = next((k for k, d in MODELOS if d == modelo.get()), "base.en")
        resultado["v"] = {
            "mode": modo.get(), "local_model": chave_modelo, "glossary": gloss.get().strip(), "keep_terms": manter.get(),
            "fast": fast.get(), "voice": voz.get(), "subs": leg.get(),
            "output": "" if saida.get() == AUTO else saida.get(),
            "input": "" if entrada.get() == AUTO else entrada.get(), "ask": ask.get(),
            "source": fonte.get(), "region": regiao["v"],
        }
        root.destroy()

    botoes = ttk.Frame(frm)
    colocar(botoes, sticky="e", pady=(14, 0))
    ttk.Button(botoes, text="Abrir pasta de dados", command=abrir_pasta_de_dados).grid(row=0, column=0, padx=6)
    ttk.Button(botoes, text="Cancelar", command=root.destroy).grid(row=0, column=1, padx=6)
    tk.Button(botoes, text="Iniciar", command=iniciar, bg=config.AMARELO, fg="#23190a",
              activebackground="#ffc24d", activeforeground="#23190a", relief="flat", bd=0,
              font=("Helvetica", 10, "bold"), padx=20, pady=5, cursor="hand2").grid(row=0, column=2)
    root.bind("<Return>", iniciar)
    root.bind("<Escape>", lambda e: root.destroy())

    root.lift()
    root.attributes("-topmost", True)
    root.after(400, lambda: root.attributes("-topmost", False))
    root.mainloop()
    return resultado["v"]
