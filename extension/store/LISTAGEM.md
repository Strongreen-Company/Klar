# Cadastro nas lojas — tudo pronto para copiar e colar

## Imagens (nesta pasta, geradas por `node store/gerar-imagens.mjs`)

| Campo da loja | Arquivo |
|---|---|
| Ícone da loja 128×128 | `store-icon-128.png` |
| Capturas de tela 1280×800 (até 5) | `screenshot-1.png` … `screenshot-5.png` |
| Imagem promocional pequena 440×280 | `promo-small-440x280.png` |
| Imagem promocional "marquee" 1400×560 | `promo-marquee-1400x560.png` |

## Categoria
- **Chrome Web Store / Edge Add-ons:** *Acessibilidade* (alternativa: *Produtividade*)
- **Firefox (addons.mozilla.org):** *Language Support* e *Social & Communication*
- **Idioma principal:** Português (Brasil)
- **Tags / palavras-chave:** legenda, tradução, texto para fala, reunião, Meet, Teams, YouTube, Zoom, acessibilidade, inglês

## Nome
Klar — fala a legenda

## Resumo (até 132 caracteres — Chrome) · até 250 (Firefox)
Fala em voz alta a legenda de reuniões e vídeos, traduzindo no seu computador. Termos técnicos ficam em inglês.

## Descrição completa (português)
O Klar lê a legenda que o site já mostra (Google Meet, Microsoft Teams, YouTube e Zoom no navegador), traduz para o idioma
que você escolher e **fala** a frase no seu fone. Ideal para acompanhar reuniões, aulas e palestras em inglês como se
fossem em português, e para quem prefere ouvir a ler.

COMO USAR
1. Abra a página que mostra a legenda.
2. Clique no ícone do Klar e em "Escolher a legenda"; passe o mouse sobre a legenda e clique.
3. Pronto: o que aparecer a partir de agora é traduzido e falado.

RECURSOS
• Escolha a legenda com um clique (Shift+clique para juntar várias linhas, Enter para terminar).
• Não repete o que já falou, ignora o nome de quem fala e espera o texto "firmar" antes de falar — o site às vezes reescreve a frase.
• Tradução no seu computador: Translator API do Chrome ou Bergamot (WebAssembly) no Firefox. Depois de baixar o idioma, funciona sem internet.
• Termos técnicos (endpoint, API, upload, token, deploy…) ficam em inglês; você acrescenta os seus.
• Velocidade, volume e voz ajustáveis; vozes locais não enviam texto para fora.
• Atalhos: Alt+Shift+K liga/desliga, Alt+Shift+C escolhe a legenda, Alt+Shift+X para a fala.

PRIVACIDADE
O Klar não coleta dados. Lê somente o elemento de legenda que você escolhe, nos sites listados, e nada é enviado a servidores do Klar.

Gratuito. Feito por Ströngreen.

## Full description (English)
Klar reads the captions a site already shows (Google Meet, Microsoft Teams, YouTube and Zoom on the web), translates them
on your computer and speaks them aloud. Great for following English meetings, classes and talks in Portuguese (or any
language you pick). Pick the caption with one click; Klar skips speaker names, never repeats itself and waits for the text
to settle before speaking. Technical terms (endpoint, API, upload, token…) stay in English. No data is collected. Free.

## Justificativa das permissões (Chrome Web Store)
- **tts:** falar a tradução em voz alta (chrome.tts).
- **storage:** guardar suas escolhas (idiomas, velocidade, termos) no navegador.
- **Acesso aos sites (meet.google.com, teams.*, *.youtube.com, *.zoom.us/.com):** ler somente o elemento de legenda que o usuário
  escolheu nessas páginas, para falá-lo. Nada é enviado para fora.
- **Uso de código remoto:** não há. Todo o JavaScript está no pacote.
- **Prática de dados:** não coleta nem vende dados; marque "não coleta" nas declarações.

## Firefox (addons.mozilla.org)
- ID: `klar-legenda@strongreen.com` (não pode mudar depois de publicado). Dados coletados: nenhum.
- Anexe `Klar-<versão>-Codigo-Fonte.zip` como código-fonte; as instruções de build estão em `COMO-COMPILAR.txt`.
- Os modelos do Bergamot são baixados dos servidores da Mozilla na primeira tradução (declarado em `host_permissions`).

## Política de privacidade
Publique `politica-de-privacidade-klar.html` numa URL (por exemplo, GitHub Pages) e informe no cadastro.
