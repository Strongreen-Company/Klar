<div align="center">

<img src="assets/logo.png" alt="Klar" width="120" height="120">

# Klar

### A legenda vira voz, em português.

Tradutor ao vivo para reuniões, aulas e vídeos, com foco em **inglês → português do Brasil**. A extensão também traduz entre
12 idiomas e tem o painel em 8 (veja [Idiomas](#-idiomas)).
Ele ouve (ou lê a legenda), traduz no seu computador e **fala** no seu fone.

[![Release](https://img.shields.io/github/v/release/Strongreen-Company/Klar?color=FBAD18&label=vers%C3%A3o&labelColor=23190a)](https://github.com/Strongreen-Company/Klar/releases/latest)
[![CI](https://img.shields.io/github/actions/workflow/status/Strongreen-Company/Klar/ci.yml?label=testes&labelColor=23190a)](https://github.com/Strongreen-Company/Klar/actions/workflows/ci.yml)
![Plataformas](https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux%20%C2%B7%20Chrome%20%C2%B7%20Firefox-23190a)
[![Licença](https://img.shields.io/badge/licen%C3%A7a-source--available-FBAD18?labelColor=23190a)](LICENSE)

[**🧩 Instalar no Chrome**](https://chromewebstore.google.com/detail/khdjjdiblkpnmhknpaphccklhgjdcnjc/) &nbsp;·&nbsp; [**🦊 Instalar no Firefox**](https://addons.mozilla.org/pt-BR/firefox/addon/klar/)

<sub>*Klar* é "claro" em alemão (lê-se "clar") · by Ströngreen</sub>

<img src="assets/banner.png" alt="Klar: a legenda vira voz, em português" width="800">

</div>

---

## Dois jeitos de usar

| | **Klar para computador** | **Klar para navegador** |
|---|---|---|
| **O que faz** | Escuta o áudio que toca no PC (Zoom, Meet, Teams, YouTube, qualquer programa), transcreve, traduz e fala. Também mostra legenda numa janelinha flutuante. | Fala em voz alta a legenda que a página já mostra (Meet, Teams, YouTube, Zoom web), traduzindo no navegador. |
| **Instalação** | Baixar, abrir, pronto. Sem terminal. | Extensão para Chrome e Firefox. |
| **Funciona offline** | Sim (modo offline completo) | Sim, depois de baixar o idioma uma vez |
| **Ideal para** | Qualquer áudio em inglês | Reuniões e vídeos com legenda no navegador |

## Baixar

Pegue a versão do seu sistema na página de [**Releases**](https://github.com/Strongreen-Company/Klar/releases/latest):

| Sistema | Arquivo | Como abrir |
|---|---|---|
| 🪟 **Windows** | `Klar-<versão>-Windows.zip` | Descompacte e abra `Klar\Klar.exe` |
| 🍎 **macOS** (chip M) | `Klar-<versão>-macOS-AppleSilicon.dmg` | Arraste para *Aplicativos* |
| 🍎 **macOS** (Intel) | `Klar-<versão>-macOS-Intel.dmg` | Arraste para *Aplicativos* |
| 🐧 **Linux** | `Klar-<versão>-Linux-x64.tar.gz` | `tar xzf Klar-*-Linux-x64.tar.gz && ./Klar/Klar` |
| 🧩 **Chrome / Edge** | [Chrome Web Store](https://chromewebstore.google.com/detail/khdjjdiblkpnmhknpaphccklhgjdcnjc/) | Clique em *Usar no Chrome* |
| 🦊 **Firefox** | [addons.mozilla.org](https://addons.mozilla.org/pt-BR/firefox/addon/klar/) | Clique em *Adicionar ao Firefox* |

> **Primeira abertura.** Os apps ainda não são assinados digitalmente, então o sistema pode avisar:
> no **Windows**, *Mais informações → Executar assim mesmo*; no **macOS**, botão direito → *Abrir*.
> Na primeira vez o Klar baixa os modelos (alguns minutos, uma vez só) e mostra o andamento numa janelinha.

## 🖥️ App para computador

Abra o Klar, escolha o modo na janela de configuração e clique em **Iniciar**. Uma janelinha flutuante e arrastável
mostra a legenda; nela dá para ligar e desligar **Voz**, **Legenda** e **Original (EN)** a qualquer momento.
Latência típica: 2 a 4 segundos depois que a pessoa termina a frase.

**Modos**

- **Offline:** `faster-whisper` + Argos Translate + voz Piper. Sem chave, sem enviar nada para a nuvem.
- **Online:** Whisper + LLM da OpenAI + voz do Edge. Melhor qualidade; precisa de uma chave da OpenAI
  (cole na própria janela de configuração).
- **Automático:** online se houver chave, senão offline.
- **Legenda do Zoom na tela:** lê (OCR) a legenda já traduzida que o Zoom mostra e só fala.

**Recursos pensados para reunião**

- Falante rápido: trechos curtos, vozes mais ágeis e tradução concisa; se a voz atrasa, junta o que acumulou em vez de descartar.
- Termos técnicos (`endpoint`, `API`, `token`, `deploy`, `pull request`…) ficam em inglês, e você acrescenta os seus.
- Anti-eco automático quando a voz sai no mesmo dispositivo que a captura.
- Corte inteligente entre palavras, glossário de nomes e modelos só de inglês (`.en`) para mais precisão.

**Por sistema**

- **Windows:** nada extra.
- **macOS:** para capturar o som é preciso um driver virtual: `brew install blackhole-2ch`, e em *Configuração de Áudio MIDI*
  crie um *dispositivo de saídas múltiplas* (fone + BlackHole 2ch). O app procura o BlackHole sozinho.
- **Linux:** PulseAudio/PipeWire (`sudo apt install libpulse0`).

Guia completo (modo Zoom, precisão, erro 429 do Hugging Face, linha de comando): [`app/README.md`](app/README.md).

## 🧩 Extensão para o navegador

**Instale pela loja:** [Chrome / Edge](https://chromewebstore.google.com/detail/khdjjdiblkpnmhknpaphccklhgjdcnjc/) · [Firefox](https://addons.mozilla.org/pt-BR/firefox/addon/klar/)

1. Abra a página com a legenda (Meet, Teams, YouTube, Zoom web).
2. Clique no ícone do Klar → **Escolher a legenda** e clique sobre ela (Shift+clique para juntar linhas separadas).
3. O que aparecer a partir de agora é traduzido e falado. O que já estava na tela não é repetido.

| Atalho | O que faz |
|---|---|
| `Alt+Shift+K` | Liga ou desliga a fala |
| `Alt+Shift+C` | Escolher a legenda na página |
| `Alt+Shift+X` | Parar a fala agora |

A tradução roda **no seu computador**: Translator API do Chrome (138+) ou Bergamot em WebAssembly no Firefox.

**Para testar uma versão do release** (`Klar-<versão>-Extensao-Chrome.zip` / `-Firefox.zip`, em [Releases](https://github.com/Strongreen-Company/Klar/releases/latest))

- **Chrome / Edge:** descompacte, abra `chrome://extensions`, ative o *Modo do desenvolvedor* → *Carregar sem compactação*.
- **Firefox:** `about:debugging#/runtime/this-firefox` → *Carregar extensão temporária…* → escolha o `manifest.json` da pasta descompactada.

Detalhes e limitações: [`extension/README.md`](extension/README.md).

### Imagens

<p align="center">
  <img src="extension/store/screenshot-1.png" width="48%" alt="Klar falando a legenda de uma reunião">
  <img src="extension/store/screenshot-2.png" width="48%" alt="Escolhendo a legenda com um clique">
  <img src="extension/store/screenshot-4.png" width="48%" alt="Termos técnicos em inglês">
  <img src="extension/store/screenshot-5.png" width="48%" alt="Atalhos de teclado">
</p>

## 🌐 Idiomas

- **Extensão:** a legenda e a fala podem estar em português, inglês, espanhol, francês, alemão, italiano, japonês, coreano,
  chinês, russo, árabe ou hindi. Quando não há modelo direto para um par, o Firefox traduz passando pelo inglês; no Chrome
  vale o que a Translator API oferece, e o painel avisa quando um par não está disponível.
- **Painel da extensão:** segue o idioma do navegador, em português, inglês, espanhol, francês, alemão, italiano, russo e chinês (simplificado).
  Em qualquer outro idioma aparece em inglês. O nome e o resumo na loja também são traduzidos nesses idiomas.
- **App para computador:** por enquanto traduz só inglês → português do Brasil.

## 🔒 Privacidade

- **Extensão:** não coleta dados. Lê só o elemento de legenda que você escolhe, nos sites listados no manifesto, e traduz localmente.
  [Política de privacidade](extension/politica-de-privacidade-klar.html).
- **App, modo offline:** nada sai do computador (a internet é usada só para baixar os modelos na primeira vez).
- **App, modo online:** o áudio vai para a OpenAI (transcrição e tradução) e o texto traduzido para a Microsoft (voz do Edge).
  A chave fica só no seu computador, num arquivo `.env` na pasta de dados do Klar.

## 🛠️ Para desenvolver

```text
Klar/
├── app/          app de computador (Python + Tkinter), empacotado com PyInstaller
├── extension/    extensão Chrome/Firefox (JavaScript puro, sem dependências)
├── assets/       logo e banner (gerar_assets.py gera os ícones)
└── .github/      CI e a publicação automática dos releases
```

```bash
# extensão (Node 18+)
cd extension
node testes/rodar.mjs        # testes
node store/gerar-imagens.mjs # recria prints e imagens das lojas (precisa do Chrome ou Edge)
node empacotar.mjs           # gera dist/Klar-*-Extensao-Chrome.zip, -Extensao-Firefox.zip e -Codigo-Fonte.zip

# app (Python 3.10+)
cd app
python app.py                # ou Iniciar-Windows.bat / Iniciar-Mac.command / Iniciar-Linux.sh
python -m unittest discover -s tests -v
pip install -r requirements-build.txt && python build.py   # gera o app empacotado do seu sistema
```

### Publicar uma versão

```bash
git tag v1.0.0 && git push origin v1.0.0
```

O workflow [`release.yml`](.github/workflows/release.yml) compila o app em Windows, macOS (Apple Silicon e Intel) e Linux,
empacota as extensões e publica tudo no release. As lojas de extensões recebem os mesmos `.zip` manualmente
(textos e justificativas de permissão em [`extension/store/`](extension/store)).

## Licença

Código-fonte disponível (*source-available*): uso gratuito, leitura e auditoria liberadas; cópia, modificação e
redistribuição dependem de autorização. Veja [`LICENSE`](LICENSE).

<div align="center"><sub>Feito com carinho por <b>Ströngreen</b></sub></div>
