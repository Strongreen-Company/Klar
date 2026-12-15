# Klar — tradutor ao vivo EN → PT-BR

*Klar* é "claro" em alemão (lê-se "clar"). O app ouve o áudio que está tocando no seu computador
(Zoom, Meet, Teams, YouTube...), traduz do inglês para o português do Brasil e:

- **fala** a tradução no seu fone (voz neural), e/ou
- mostra **legenda** numa janelinha flutuante e arrastável, com o original em inglês opcional.

Na janelinha dá pra ligar/desligar **Voz**, **Legenda** e **Original (EN)** a qualquer momento.
Latência típica: 2 a 4 segundos depois que o falante termina a frase.

## Como usar

**Sem instalar nada:** baixe o app do seu sistema em [Releases](https://github.com/Strongreen-Company/Klar/releases/latest) e abra (sem terminal).

**Pelo código-fonte (1 clique):** só precisa ter o **Python 3** instalado. Dê dois cliques no lançador do seu sistema:

| Sistema | Abrir | Reconfigurar |
|---|---|---|
| Windows | `Iniciar-Windows.bat` | `Configurar-Windows.bat` |
| macOS | `Iniciar-Mac.command` (se bloquear: botão direito > Abrir) | `Configurar-Mac.command` |
| Linux | `Iniciar-Linux.sh` | `Configurar-Linux.sh` |

1. **Bibliotecas:** na primeira vez ele cria um ambiente (`.venv`). Em toda abertura confere o que já está
   instalado e **instala só o que falta**. As bibliotecas do modo offline (grandes) só são instaladas se você usar esse modo.
2. **Janela de configuração:** escolha o modo (automático, online ou offline), o **modelo de transcrição**,
   se o falante é rápido, voz/legenda e os dispositivos de áudio. As escolhas ficam salvas; desmarque
   "Mostrar esta janela ao iniciar" para abrir direto.
3. O app detecta sozinho o sistema, a fonte de áudio certa (loopback no Windows/Linux, BlackHole no Mac) e liga o
   anti-eco (`--gate`) se a captura e a voz saem no mesmo dispositivo.

Modelos, log e configurações ficam em `%APPDATA%\Klar` (Windows), `~/Library/Application Support/Klar` (Mac)
ou `~/.local/share/Klar` (Linux). Se existir a pasta da versão antiga (`TradutorAoVivo`), ela é aproveitada.

Quem prefere linha de comando: `python app.py --help` (e `python preparar.py` para só conferir as bibliotecas).

## Modo "legenda do Zoom" (ler a legenda traduzida da tela e só falar)

Se o Zoom já mostra a legenda **traduzida** para português na sua tela, o Klar pode ler essa legenda (OCR) e
apenas **falar**. Aproveita a transcrição e a tradução do próprio Zoom, que costumam ser melhores que as do modo offline.

1. Deixe a legenda traduzida do Zoom visível.
2. Na janela de configuração, escolha **Legenda do Zoom na tela**, clique em **Escolher região da legenda...** e
   arraste um retângulo em volta da legenda (só ela; deixe de fora a janela do Klar). Clique em **Iniciar**.
   (Pela linha de comando: `python app.py --escolher-regiao` e depois `python app.py --zoom`, ou direto
   `--zoom --regiao esquerda,topo,largura,altura`.)
3. O Klar fala só o texto **novo**: ignora o que já estava na tela ao abrir, o nome de quem fala (linhas como
   `Fulano (usuario)`) e o que já falou, e espera o texto "firmar" (padrão 1,2 s, ajustável com `--estavel`) para não
   falar uma frase que o Zoom ainda vai corrigir. Se a legenda parar de crescer, fala o que sobrou.
   Em testes simulados com o texto de uma legenda real, falou 94% a 99% das palavras com repetição quase nula,
   mesmo com o OCR errando 15% das palavras e o Zoom reescrevendo as últimas palavras.

**Requisitos do OCR** (`--ocr auto` escolhe sozinho):

- **Windows:** usa o OCR do próprio Windows (pacote `winocr`), que precisa do idioma **português** instalado.
  Se faltar, a mensagem de erro mostra o comando (PowerShell como administrador):
  `Add-WindowsCapability -Online -Name "Language.OCR~~~pt-BR~0.0.1.0"`. Plano B: Tesseract.
- **Mac / Linux (ou plano B no Windows):** Tesseract com o idioma português. Mac: `brew install tesseract tesseract-lang`;
  Linux: `sudo apt install tesseract-ocr tesseract-ocr-por`; Windows: instalador do UB Mannheim marcando *Portuguese*.
- Mac: dê permissão de **Gravação de tela** ao Terminal. Linux: no Wayland a captura de tela pode ser bloqueada (use X11).

**Se a leitura sair ruim:** rode com `--ver-ocr` (mostra o texto lido no terminal e salva a última imagem em
`ocr_ultimo.png` na pasta de dados). Marque a região de novo, mais justa em volta do texto, e confira se a legenda
tem bom contraste. Se a legenda do Zoom estiver em inglês, use `--zoom-ingles` para traduzir antes de falar.

**Limitações:** a legenda precisa estar **visível** (Zoom não minimizado, nem coberto por outra janela, na mesma tela);
há atraso de alguns segundos (o do Zoom + OCR + a espera para o texto firmar); o OCR pode errar palavras e acentos, e
quando o Zoom reescreve uma frase já falada, parte dela pode ser dita de novo. É mais frágil que ouvir o áudio.
Por padrão a legenda do Klar fica desligada nesse modo (o Zoom já mostra a dele) e a janelinha do Klar sai de cima da região lida.
No modo Zoom, "Como traduzir" só escolhe a voz: online = voz do Edge, offline = voz do Piper.

## Modos

- **Online:** Whisper + LLM da OpenAI + voz do Edge. Melhor qualidade. Precisa de `OPENAI_API_KEY`
  (copie `.env.example` para `.env`, na pasta do app ou na pasta de dados acima).
- **Offline:** faster-whisper + Argos Translate + Piper. Sem chave e sem enviar nada para a nuvem.
  Na primeira vez baixa o pacote de tradução, a voz e o modelo (internet só nessa vez).
  Sem placa de vídeo NVIDIA, prefira o modelo `base.en` (ou `tiny.en` se atrasar). A tradução do Argos é mais literal que a de um LLM. Ele usa o pacote de **português do Brasil** quando existe
  (senão o de Portugal, que gera coisas como "Não falhes"); a checagem é feita uma vez e anotada.
- **Automático:** online se houver chave, senão offline. Dá para misturar pela linha de comando
  (ex.: `--stt local --translator llm --tts piper`).

## Falante rápido

Marque **Falante rápido** na janela (ou `python app.py --fast`): trechos mais curtos, voz mais rápida (+25%) e,
com LLM, tradução concisa. Para não perder conteúdo, o app também:

- transcreve vários trechos **em paralelo** e entrega **na ordem** certa;
- se a voz fica para trás, **junta o que acumulou e fala mais rápido**, em vez de descartar;
- se o atraso passar de `--max-lag` segundos (padrão 12), pula trechos antigos para voltar ao tempo real.

Cada tradução imprime no terminal algo como `[trecho 4.2s | STT 3.1s | trad 0.6s | atraso 5.0s]`:
`STT` perto da duração do trecho = transcrição lenta (use um modelo menor, GPU ou o modo online);
`atraso` crescendo = ligue o modo rápido. Se a voz ainda ficar atrás, use só a legenda (`--no-voice`).

## Precisão e velocidade (modo offline)

- **Modelos `.en`** (`tiny.en`, `base.en`, `small.en`, `medium.en`): só inglês, mais precisos e rápidos que os
  multilíngues do mesmo tamanho. É o padrão. Quem ainda tem `base`, `small`... salvos é migrado para `.en`
  (o arquivo novo é baixado uma vez). Pela linha de comando, `--local-model base` continua usando o multilíngue.
- **Corte inteligente:** quando o falante não pausa, o trecho é cortado numa baixa de energia (entre palavras),
  e não no meio de uma palavra.
- **Mais rápido:** decodificação sem timestamps e sem novas tentativas por temperatura, modelo "aquecido" ao abrir,
  GPU NVIDIA usada automaticamente se existir (senão processador, deixando 1 núcleo livre: `--threads` ajusta).
- **Mais preciso:** volume do trecho normalizado, contexto do trecho anterior e **glossário** de nomes/termos
  difíceis (campo na janela de configuração ou `--glossary "Acme, OKR, Kubernetes"`). Os termos do glossário ficam em
  inglês na tradução (veja a próxima seção). `--beam 3` aumenta a precisão
  (e o tempo de processamento).
- **Termos técnicos em inglês (padrão):** `endpoint`, `API`, `JSON`, `upload`, `token`, `payload`, `backend`, `deploy`,
  `login`, `firewall`, `pull request`, `Docker`... não são traduzidos e ainda entram no prompt da transcrição, o que ajuda a
  acertá-los (a lista está em `config.py`, em `TERMOS_TECNICOS`; os termos do seu glossário também ficam em inglês).
  Siglas em maiúsculas só casam em maiúsculas (assim "REST" não pega a palavra "rest"). Desmarque a opção na janela de
  configuração, ou use `--traduzir-termos`, para traduzir tudo. No modo online isso vai no pedido ao LLM; no offline
  (Argos) cada termo é trocado por uma palavra-código antes de traduzir e devolvido depois — se o tradutor estragar a
  palavra-código, o Klar usa a tradução normal (corrigindo "pontos de extremidade/acesso" para "endpoints").
- **Aviso automático:** se a transcrição estiver mais lenta que a fala, aparece "Transcrição lenta (Nx o tempo real)".

**Para saber o que está errado**, olhe as duas linhas que o terminal mostra a cada trecho:
`EN:` errado = problema na transcrição (modelo maior, glossário, `--beam`); `EN:` certo e `PT:` ruim = problema
na tradução (o Argos é literal; o modo online usa um LLM e traduz bem melhor).

### Aviso "data discontinuity in recording"

Significa que o programa não leu o áudio a tempo e **trechos se perderam** (a causa costuma ser o processador lotado
pela transcrição). O Klar agora lê em blocos maiores, dá prioridade à leitura no Windows, deixa um núcleo livre para
ela e, em vez de imprimir um aviso por falha, mostra um resumo: "Perdi trechos do áudio Nx...". Se ele aparecer
com frequência: feche programas pesados, use um modelo menor ou o modo online.

## Evitando eco

- **Melhor:** o Zoom toca num dispositivo e a tradução sai em outro (ex.: Zoom → cabo virtual, tradução → fone),
  escolhendo os dois na janela de configuração.
- **Um fone só:** o anti-eco liga sozinho. Perde um pouco do original durante a tradução; abaixe o volume do Zoom.

## Por sistema

**Windows** — nada extra. Se der erro de numpy na captura: `pip install -U soundcard`.
**Linux** — `sudo apt install python3-venv python3-tk libpulse0`.
**macOS** — precisa de um driver virtual para capturar o som:
`brew install blackhole-2ch`; em *Configuração de Áudio MIDI* crie um *dispositivo de saídas múltiplas*
(seu fone + BlackHole 2ch) e use-o como saída. O app procura "BlackHole" sozinho.
Instalar driver de áudio exige permissão de administrador. Se o Tk não abrir: `brew install python-tk`.

## O que ele confere a cada abertura

Nada é baixado de novo se já existir. Depois que você escolhe o modo, o terminal mostra o resultado de cada checagem:

| Item | Como confere | Mensagem |
|---|---|---|
| Bibliotecas Python | versão instalada no ambiente `.venv` | "tudo já instalado" |
| Modelo de transcrição (offline) | pasta `models/whisper-<tamanho>`, o cache de versões antigas e o cache padrão do Hugging Face (`~/.cache/huggingface`) | "já baixado" |
| Pacote de tradução EN→PT | pacote já instalado no Argos | "já instalado" |
| Voz offline (Piper) | arquivo em `models/` | "já baixada" |

A checagem é **por tamanho de modelo**: se você baixou o `small` e escolheu `base` na janela, o `base` ainda será baixado.
Download que parou no meio não conta como pronto e é retomado.

## Erro 429 ao baixar modelos (Hugging Face)

O Hugging Face limita downloads por IP, o que é comum em rede de empresa. O Klar já baixa os arquivos direto,
tenta de novo sozinho (respeitando o tempo pedido pelo servidor) e **retoma de onde parou**. Se mesmo assim falhar:

1. Espere alguns minutos e abra de novo.
2. Crie uma conta grátis em huggingface.co, gere um token (Settings > Access Tokens) e coloque
   `HF_TOKEN=hf_...` no arquivo `.env` (veja `.env.example`).
3. Baixe os arquivos pelo navegador, em casa, e coloque em `Klar/models/whisper-base/` dentro da pasta de dados
   (a mensagem de erro mostra o caminho e os links exatos). Modelo menor = download menor (`tiny` ≈ 75 MB).

## Sobre as dependências

Pacotes: `numpy`, `soundcard`, `python-dotenv`, `openai`, `edge-tts`, `miniaudio`, `faster-whisper`,
`argostranslate`, `piper-tts`; no modo Zoom: `mss`, `Pillow`, `winocr` (Windows) e `pytesseract` (precisa do programa
Tesseract instalado). `pyinstaller` só para empacotar. O `argostranslate` traz o `torch` por baixo,
então o modo offline é uma instalação grande. O `piper-tts` é GPL (ok para uso interno). A voz offline vem do
repositório oficial `rhasspy/piper-voices`. `--tts edge` envia o texto traduzido à Microsoft; no modo offline nada sai do PC.

## App empacotado

Os releases do GitHub já trazem o app pronto para cada sistema (gerado por `.github/workflows/release.yml`).
Para gerar o seu: `pip install -r requirements-build.txt && python build.py` — cria `dist/Klar-<versão>-Windows.zip`,
`dist/Klar-<versão>-macOS-<AppleSilicon|Intel>.dmg` ou `dist/Klar-<versão>-Linux-<x64|arm64>.tar.gz` conforme o sistema em que roda
(é preciso rodar em cada um). O app empacotado abre sem terminal, mostra uma janelinha de progresso nos downloads da
primeira vez e guarda o log em `log.txt` na pasta de dados. A chave da OpenAI pode ser colada na janela de configuração.
Apps não assinados são avisados pelo SmartScreen (Windows) e pelo Gatekeeper (macOS: botão direito > Abrir).

## Limitações

Quando várias pessoas falam ao mesmo tempo o trecho sai misturado, e o app não identifica quem está falando.
