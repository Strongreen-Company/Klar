## Baixar

| Quero usar... | Baixe |
|---|---|
| **No computador** (traduz o áudio de qualquer programa) | `Klar-<versão>-Windows.zip` · `Klar-<versão>-macOS-AppleSilicon.dmg` (Mac com chip M) · `Klar-<versão>-macOS-Intel.dmg` · `Klar-<versão>-Linux-x64.tar.gz` |
| **No navegador** (fala a legenda do Meet, Teams, YouTube, Zoom web) | `Klar-<versão>-Extensao-Chrome.zip` · `Klar-<versão>-Extensao-Firefox.zip` |

Os apps de computador abrem com duplo clique, **sem terminal**: a primeira abertura mostra uma janelinha
de progresso enquanto baixa os modelos (alguns minutos, uma vez só).

### Primeira abertura

- **Windows:** descompacte o zip e abra `Klar\Klar.exe`. Se o SmartScreen avisar, clique em *Mais informações → Executar assim mesmo* (o app ainda não é assinado).
- **macOS:** abra o `.dmg`, arraste o Klar para *Aplicativos*; na primeira vez, botão direito → *Abrir*. Para capturar o som da reunião é preciso o driver [BlackHole](https://existential.audio/blackhole/) (veja o README).
- **Linux:** `tar xzf Klar-*-Linux-x64.tar.gz && ./Klar/Klar`. Precisa de PulseAudio/PipeWire (`libpulse0`).

As extensões das lojas (Chrome Web Store e addons.mozilla.org) são a forma recomendada de instalar no navegador;
os `.zip` daqui servem para testar (*Carregar sem compactação* no Chrome, *Carregar extensão temporária* no Firefox).
