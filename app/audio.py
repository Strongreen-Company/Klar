"""Captura do áudio do sistema, detecção de fala (VAD) e reprodução da voz traduzida."""
import collections
import sys
import threading
import time
import warnings

import numpy as np

SAMPLE_RATE = 16000
BLOCK = 1600                      # 100 ms por bloco
BLOCK_S = BLOCK / SAMPLE_RATE


def _sc():
    """Importa o soundcard só quando precisa (dá uma mensagem de erro amigável)."""
    try:
        import soundcard as sc
        return sc
    except Exception as e:  # noqa: BLE001
        raise SystemExit(
            f"Não consegui carregar a biblioteca 'soundcard': {e}\n"
            "Linux: instale libpulse (sudo apt install libpulse0).\n"
            "Erro de numpy no Windows: pip install -U soundcard"
        )


# ----------------------------------------------------------------------------
# Dispositivos
# ----------------------------------------------------------------------------
def list_devices():
    sc = _sc()
    print("== Saídas (onde a voz traduzida pode tocar / de onde dá pra capturar loopback) ==")
    for s in sc.all_speakers():
        print("  -", s.name)
    print("\n== Entradas (inclui loopback / monitor / BlackHole) ==")
    for m in sc.all_microphones(include_loopback=True):
        tag = " [loopback]" if getattr(m, "isloopback", False) else ""
        print("  -", m.name + tag)


def _unicos(nomes):
    vistos, out = set(), []
    for n in nomes:
        if n not in vistos:
            vistos.add(n)
            out.append(n)
    return out


def nomes_saidas():
    try:
        return _unicos(s.name for s in _sc().all_speakers())
    except Exception:  # noqa: BLE001
        return []


def nomes_entradas():
    try:
        return _unicos(m.name for m in _sc().all_microphones(include_loopback=True))
    except Exception:  # noqa: BLE001
        return []


def find_speaker(name=None):
    sc = _sc()
    if not name:
        return sc.default_speaker()
    for s in sc.all_speakers():
        if name.lower() in s.name.lower():
            return s
    raise SystemExit(f"Saída '{name}' não encontrada. Rode: python app.py --list-devices")


def find_speaker_auto(name=None):
    """Como find_speaker, mas no macOS evita tocar a voz no dispositivo de saídas múltiplas/BlackHole
    (senão a tradução voltaria para a captura)."""
    sc = _sc()
    if name or sys.platform != "darwin":
        return find_speaker(name)
    import re
    ruim = re.compile(r"blackhole|multi|m[úu]ltipl|aggregate|agregad", re.I)
    padrao = sc.default_speaker()
    if ruim.search(padrao.name):
        for s in sc.all_speakers():
            if not ruim.search(s.name):
                return s
    return padrao


def mesmo_dispositivo(mic, speaker):
    """True se a captura e a saída da voz são o mesmo dispositivo (risco de eco -> liga o gate)."""
    a, b = mic.name.lower(), speaker.name.lower()
    return bool(a) and bool(b) and (a in b or b in a)


def find_capture(name=None):
    """Retorna a fonte de áudio que representa 'o que o computador está tocando'.

    - Windows / Linux: loopback da saída padrão (ou do dispositivo que casar com `name`).
    - macOS: precisa de um dispositivo virtual (BlackHole) — por padrão procura por 'BlackHole'.
    """
    sc = _sc()
    if not name:
        if sys.platform == "darwin":
            name = "BlackHole"
        else:
            spk = sc.default_speaker()
            return sc.get_microphone(id=str(spk.name), include_loopback=True)
    for m in sc.all_microphones(include_loopback=True):
        if name.lower() in m.name.lower():
            return m
    raise SystemExit(
        f"Fonte de captura '{name}' não encontrada. Rode: python app.py --list-devices\n"
        + ("No macOS instale o BlackHole (veja o README)." if sys.platform == "darwin" else "")
    )


# ----------------------------------------------------------------------------
# Segmentação por pausas (VAD simples por energia) com corte inteligente
# ----------------------------------------------------------------------------
class Segmenter:
    """Recebe blocos de 100 ms e devolve trechos de fala completos.

    Corta numa pausa (silence_end). Se o falante não parar, depois de soft_max segundos procura uma
    "baixa de energia" (entre palavras/frases) nos últimos ~1 s e corta ali; em hard_max corta no ponto
    mais quieto dos últimos 1 s. Assim quase nunca parte uma palavra ao meio (isso piorava a precisão).
    """

    def __init__(self, silence_end=0.6, soft_max=6.0, hard_max=10.0,
                 min_speech=0.4, preroll=0.3, min_thr=0.006, ratio=3.0, micro=0.2):
        self.silence_end = silence_end
        self.soft_max = soft_max
        self.hard_max = hard_max
        self.min_speech = min_speech
        self.micro = micro
        self.min_thr = min_thr
        self.ratio = ratio
        self.preroll = collections.deque(maxlen=max(1, int(preroll / BLOCK_S)))   # (bloco, rms)
        self.noise = 0.002
        self.reset()

    def reset(self):
        self.active = False
        self.buf, self.rms, self.flags = [], [], []
        self.silent = 0
        self.preroll.clear()

    def feed(self, block):
        rms = float(np.sqrt(np.mean(np.square(block))))
        thr = max(self.min_thr, self.noise * self.ratio)
        speech = rms > thr

        if not self.active:
            if speech:
                self.active = True
                self.buf = [b for b, _ in self.preroll] + [block]
                self.rms = [r for _, r in self.preroll] + [rms]
                self.flags = [False] * len(self.preroll) + [True]
                self.silent = 0
            else:
                self.noise = min(0.01, 0.98 * self.noise + 0.02 * rms)
                self.preroll.append((block, rms))
            return None

        self.buf.append(block)
        self.rms.append(rms)
        self.flags.append(speech)
        self.silent = 0 if speech else self.silent + 1

        dur = len(self.buf) * BLOCK_S
        sil = self.silent * BLOCK_S
        if sil >= self.silence_end or (dur >= self.soft_max and sil >= self.micro):
            return self._fechar(len(self.buf))
        if dur >= self.soft_max:
            janela = range(max(1, len(self.buf) - 10), len(self.buf) - 1)
            if len(janela):
                k = min(janela, key=lambda i: self.rms[i])
                if self.rms[k] < 2 * thr or dur >= self.hard_max:
                    return self._fechar(k + 1)
        return None

    def _fechar(self, n):
        """Entrega os n primeiros blocos; o resto (se houver) começa o próximo trecho."""
        audio = np.concatenate(self.buf[:n])
        ok = sum(self.flags[:n]) * BLOCK_S >= self.min_speech
        if n >= len(self.buf):
            self.reset()
        else:
            self.buf, self.rms, self.flags = self.buf[n:], self.rms[n:], self.flags[n:]
            self.silent = 0
            for f in reversed(self.flags):
                if f:
                    break
                self.silent += 1
        return audio if ok else None


# ----------------------------------------------------------------------------
# Captura e reprodução
# ----------------------------------------------------------------------------
LEITURA = 3                 # lê 300 ms por chamada (a biblioteca recomenda pedir mais quadros por leitura)
INTERVALO_AVISO = 15.0
_descontinuidade = {"visto": False}


def _filtrar_descontinuidade():
    """O soundcard imprime um aviso a cada falha de leitura (inunda o terminal). Em vez disso, só
    registramos que ocorreu e o laço de captura decide se foi uma perda real de áudio."""
    antigo = warnings.showwarning

    def mostrar(message, category, filename, lineno, file=None, line=None):
        if "discontinuity" in str(message):
            _descontinuidade["visto"] = True
            return
        antigo(message, category, filename, lineno, file, line)

    warnings.showwarning = mostrar
    warnings.filterwarnings("always", message=".*discontinuity.*")


def _prioridade_alta():
    """Windows: a thread que lê o áudio passa na frente das que fazem a transcrição (evita perder trechos
    quando o processador está cheio)."""
    if sys.platform.startswith("win"):
        try:
            import ctypes
            k = ctypes.windll.kernel32
            k.SetThreadPriority(k.GetCurrentThread(), 2)       # THREAD_PRIORITY_HIGHEST
        except Exception:  # noqa: BLE001
            pass


def capture_loop(mic, segmenter, out_q, stop: threading.Event, gate: threading.Event, on_error):
    """Lê o áudio e joga os trechos de fala em out_q como (quando terminou, áudio)."""
    _prioridade_alta()
    _filtrar_descontinuidade()
    perdas, t_rel = 0, time.time()
    try:
        with mic.recorder(samplerate=SAMPLE_RATE) as rec:
            while not stop.is_set():
                data = rec.record(numframes=BLOCK * LEITURA)
                mono = (data.mean(axis=1) if data.ndim == 2 else data).astype(np.float32)

                visto, _descontinuidade["visto"] = _descontinuidade["visto"], False
                if visto and (segmenter.active or (len(mono) and float(np.abs(mono).max()) > 0.02)):
                    perdas += 1            # falha no meio de som de verdade (silêncio do Windows não conta)
                if time.time() - t_rel > INTERVALO_AVISO:
                    if perdas:
                        print(f"[!] Perdi trechos do áudio {perdas}x nos últimos {INTERVALO_AVISO:.0f}s: o computador "
                              "está sobrecarregado. Feche programas pesados ou use um modelo menor.")
                    perdas, t_rel = 0, time.time()

                if gate.is_set():                      # estamos falando: ignora o que entra
                    segmenter.reset()
                    continue
                for k in range(len(mono) // BLOCK):
                    seg = segmenter.feed(mono[k * BLOCK:(k + 1) * BLOCK])
                    if seg is not None:
                        out_q.put((time.time(), seg))
    except Exception as e:  # noqa: BLE001
        on_error(f"Falha na captura de áudio: {e}")


class Player:
    def __init__(self, speaker):
        self.speaker = speaker

    def play(self, pcm: np.ndarray, sample_rate: int):
        pcm = np.clip(pcm.astype(np.float32), -1.0, 1.0)
        stereo = np.column_stack([pcm, pcm])
        with self.speaker.player(samplerate=sample_rate, channels=2) as p:
            p.play(stereo)
