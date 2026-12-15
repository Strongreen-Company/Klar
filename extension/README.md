# Klar — fala a legenda

Extensão para **Chrome e Firefox** que fala em voz alta a **legenda** de reuniões e vídeos que aparece na página,
traduzindo no seu computador e mantendo os termos técnicos (endpoint, API, upload…) em inglês.

É irmã do [Laut](https://www.strongreen.com/laut): usa o mesmo motor de voz (`chrome.tts` / Web Speech), a mesma
tradução local (Translator API do Chrome / Bergamot no Firefox) e o mesmo esquema de empacotamento.

## Como funciona

1. Abra a página que mostra a legenda (Google Meet, Teams no navegador, YouTube, Zoom no navegador…).
2. Clique no ícone do Klar → **Escolher a legenda**, passe o mouse sobre ela e clique.
   Se a legenda tem **mais de uma linha em elementos separados** (como no YouTube), use **Shift+clique** em cada linha e
   aperte **Enter** para terminar. Backspace desfaz a última, ↑ escolhe o elemento de fora (que costuma pegar tudo de
   uma vez), Esc cancela. (Só dá para juntar elementos do mesmo quadro da página.)
3. Pronto: o que aparecer na legenda a partir de agora é falado. O que já estava na tela ao abrir **não** é repetido.

Para cada frase nova o Klar decide o que falar com o rastreador de legendas (`rastreador.js`, a mesma lógica do Klar de
computador): ignora o nome de quem fala, não repete o que já falou, espera o texto "firmar" antes de falar (o site às
vezes reescreve a frase) e fala o que sobrar quando a legenda para de crescer.

## Idiomas e tradução

No painel: **A legenda está em** (ex.: inglês) e **Falar em** (padrão: o idioma do navegador, se estiver entre os 12 abaixo; senão, inglês). Se forem diferentes, cada frase é
traduzida **no seu computador** antes de ser falada.

Idiomas disponíveis (legenda e fala): português, inglês, espanhol, francês, alemão, italiano, japonês, coreano, chinês,
russo, árabe e hindi. O **painel**, os avisos na página e o nome da extensão seguem o idioma do navegador (português,
inglês, espanhol, francês, alemão, italiano, russo e chinês simplificado; os demais veem inglês). Os textos ficam em `i18n.js` e `_locales/`.

| | Chrome | Firefox |
|---|---|---|
| Motor | Translator API do navegador (Chrome 138+) | Bergamot (WebAssembly, dentro da extensão) |
| Primeira vez | baixa o pacote do idioma (botão **Baixar idioma** no painel) | baixa a lista e o modelo dos servidores da Mozilla (~MB, uma vez) |
| Depois | funciona sem internet | funciona sem internet |

Os termos técnicos ficam em inglês: cada termo vira uma palavra-código antes de traduzir e é devolvido depois; se o
tradutor estragar a palavra-código, o Klar faz uma tradução normal (e desfaz "pontos de extremidade" → "endpoints").
A lista padrão está em `termos.js` e você pode acrescentar os seus no painel.

## Atalhos

| Atalho | O que faz |
|---|---|
| `Alt+Shift+K` | Liga ou desliga a fala (o ícone mostra "off" quando desligado) |
| `Alt+Shift+C` | Escolher a legenda na página |
| `Alt+Shift+X` | Parar a fala agora |

(Não conflitam com os do Laut: `Alt+Shift+L`, `P` e `S`. Dá para mudar em `chrome://extensions/shortcuts`.)

## Instalar

Pelas lojas: [Chrome / Edge](https://chromewebstore.google.com/detail/khdjjdiblkpnmhknpaphccklhgjdcnjc/) · [Firefox](https://addons.mozilla.org/pt-BR/firefox/addon/klar/).

## Instalar para testar

- **Chrome / Edge:** baixe `Klar-*-Extensao-Chrome.zip` em [Releases](https://github.com/Strongreen-Company/Klar/releases/latest), descompacte, abra `chrome://extensions`, ligue o *Modo do desenvolvedor* e
  use *Carregar sem compactação* na pasta.
- **Firefox:** abra `about:debugging#/runtime/this-firefox` → *Carregar extensão temporária…* → escolha o `manifest.json`
  da pasta descompactada de `Klar-*-Extensao-Firefox.zip` (some ao fechar o Firefox; para instalar de forma permanente é
  preciso assinar no addons.mozilla.org).

## Por que o Klar não é um recurso do Laut

O Laut usa só `activeTab`: não pede acesso permanente a nenhum site. O Klar precisa rodar de forma contínua nos sites de
reunião (`host_permissions`). Se isso fosse uma atualização do Laut, o Chrome e o Firefox **desativariam a extensão** de
quem já a instalou até a pessoa reaprovar as novas permissões. Por isso o Klar é uma extensão separada.

## O que o Klar não faz

- Não lê o aplicativo do Zoom instalado no computador, nem nada fora do navegador (para isso existe o Klar de computador).
- Não transcreve áudio: só fala legendas que a própria página já mostra.
- Legenda desenhada em imagem/canvas ou dentro de *shadow DOM* fechado não pode ser escolhida.
- O cliente web do Zoom pode não mostrar a legenda ao vivo (varia por conta/versão): teste na sua.

## Para desenvolver

```
node testes/rodar.mjs     # 4 arquivos de teste, sem dependências (Node 18+)
node build.mjs            # gera dist/chrome e dist/firefox
node empacotar.mjs        # build + os .zip para as lojas (dist/klar-*.zip)
```

Veja `COMO-COMPILAR.txt`. Arquivos principais: `content.js` (lê a legenda, traduz, escolhe com o mouse),
`background.js` (fila de voz, atalhos, ponte do Bergamot), `fala.js`, `termos.js`, `rastreador.js`, `popup.*`.
`tts-compat.js`, `bergamot-engine.js` e `bergamot/` vêm do Laut (o `tts-compat.js` ganhou só o campo `remote`).

## Antes de publicar nas lojas

- **`LICENSE`:** é o texto do Laut com o nome trocado; revise.
- **ID do Firefox** (`build.mjs`): `klar-legenda@strongreen.com`; o ID não pode mudar depois de publicado.
- **Justificativa de permissões** (Chrome Web Store): o Klar lê só o elemento escolhido nos sites listados; a política
  está em `politica-de-privacidade-klar.html` (publique em uma URL e informe no cadastro).
- **Sites:** para acrescentar um site, edite `host_permissions` e `content_scripts.matches` no `manifest.json`.
