"""Motores: transcrição (STT), tradução e voz (TTS)."""
import asyncio
import collections
import io
import re
import wave

import numpy as np

SAMPLE_RATE = 16000

# Textos que o Whisper "alucina" em trechos de silêncio/música
_ALUCINACOES = ("for watching", "amara.org", "subtitles by", "subscribe to")


def to_wav_bytes(audio: np.ndarray, sr: int = SAMPLE_RATE) -> bytes:
    pcm = (np.clip(audio, -1, 1) * 32767).astype(np.int16)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def _texto_valido(text: str) -> bool:
    t = text.strip().lower()
    return bool(t) and not any(a in t for a in _ALUCINACOES)


# ----------------------------------------------------------------------------
# STT
# ----------------------------------------------------------------------------
def normalizar(audio, alvo=0.9):
    """Só aumenta o volume de trechos baixos (até +26 dB): ajuda bastante os modelos pequenos."""
    pico = float(np.max(np.abs(audio))) if len(audio) else 0.0
    if pico < 1e-4:
        return audio
    ganho = min(alvo / pico, 20.0)
    return (audio * ganho).astype(np.float32) if ganho > 1.0 else audio


class OpenAISTT:
    """Whisper via API. Devolve None se o trecho não for inglês (evita ouvir o próprio eco em PT)."""

    def __init__(self, client, glossario="", source_lang="english"):
        self.client = client
        self.glossario = (glossario or "").strip()
        self.source_lang = source_lang

    def transcribe(self, audio):
        extra = {"prompt": self.glossario} if self.glossario else {}
        r = self.client.audio.transcriptions.create(
            model="whisper-1",
            file=("trecho.wav", to_wav_bytes(normalizar(audio))),
            response_format="verbose_json",
            **extra,
        )
        if (getattr(r, "language", "") or "").lower() not in (self.source_lang, "en"):
            return None
        segs = getattr(r, "segments", None) or []
        if segs and np.mean([s.no_speech_prob for s in segs]) > 0.5:
            return None
        text = (r.text or "").strip()
        return text if _texto_valido(text) else None


class LocalSTT:
    """faster-whisper na sua máquina (grátis, sem enviar áudio pra nuvem).

    Ajustado para inglês: use modelos '.en' (tiny.en, base.en, small.en, medium.en), que são mais precisos
    e rápidos que os multilíngues do mesmo tamanho. Usa GPU NVIDIA se existir (e funcionar), senão CPU.
    """

    def __init__(self, model_size="base.en", threads=None, beam=1, glossario=""):
        import os
        import config
        from faster_whisper import WhisperModel
        caminho = config.garantir_modelo_whisper(model_size)           # baixa direto, sem a API do Hub
        # deixa pelo menos 1 núcleo livre: se o processador lotar, a captura de áudio perde trechos
        self.threads = threads or max(1, min(8, (os.cpu_count() or 4) - 1))
        self.beam = max(1, int(beam))
        self.glossario = (glossario or "").strip()
        self.contexto = ""
        self.model = self._carregar(WhisperModel, caminho)

    def _carregar(self, WhisperModel, caminho):
        tentativas = []
        try:
            import ctranslate2
            if ctranslate2.get_cuda_device_count() > 0:
                tentativas.append(("cuda", "float16"))
        except Exception:  # noqa: BLE001
            pass
        tentativas.append(("cpu", "int8"))
        ultimo = None
        for dev, comp in tentativas:
            try:
                m = WhisperModel(caminho, device=dev, compute_type=comp, cpu_threads=self.threads)
                # "aquece": a primeira transcrição é sempre mais lenta e atrasaria o primeiro trecho de verdade
                list(m.transcribe(np.zeros(SAMPLE_RATE, np.float32), language="en", beam_size=1,
                                  without_timestamps=True)[0])
                print("Transcrição local: " + ("GPU" if dev == "cuda" else f"CPU, {self.threads} threads"))
                return m
            except Exception as e:  # noqa: BLE001
                ultimo = e
                if dev == "cuda":
                    print(f"GPU indisponível ({e}); usando o processador.")
        raise SystemExit(f"Não consegui carregar o modelo de transcrição local: {ultimo}")

    def transcribe(self, audio):
        prompt = " ".join(p for p in (self.glossario, self.contexto[-200:]) if p) or None
        segs, _ = self.model.transcribe(
            normalizar(audio), language="en", beam_size=self.beam,
            temperature=0.0,                    # sem "novas tentativas" com temperatura (causavam picos de lentidão)
            without_timestamps=True,            # menos coisas a gerar = mais rápido
            vad_filter=True, condition_on_previous_text=False,
            initial_prompt=prompt, no_speech_threshold=0.6,
        )
        texto = " ".join(s.text.strip() for s in segs if s.no_speech_prob < 0.6).strip()
        if not _texto_valido(texto):
            return None
        if prompt and len(texto) > 15 and texto.lower() in prompt.lower():     # repetiu o contexto: descarta
            return None
        self.contexto = (self.contexto + " " + texto)[-300:]
        return texto


# ----------------------------------------------------------------------------
# Tradução
# ----------------------------------------------------------------------------
SYSTEM_PROMPT = (
    "Você é um intérprete simultâneo de inglês para português do Brasil em reuniões. "
    "Traduza de forma fiel, natural e falada, mantendo nomes próprios, siglas e termos "
    "técnicos de uso comum. O trecho pode começar ou terminar no meio de uma frase: "
    "traduza só o que foi dito, sem completar. Use o contexto anterior apenas para "
    "manter consistência. Responda SOMENTE com a tradução, sem aspas nem comentários."
)
CONCISO = (
    " IMPORTANTE: o falante é muito rápido e o ouvinte precisa acompanhar em tempo real. "
    "Seja CONCISO: preserve o sentido, números e nomes, mas elimine repetições, hesitações e "
    "enchimento, usando frases curtas e diretas."
)


class ProtetorTermos:
    """Mantém termos técnicos em inglês numa tradução que não sabe disso (Argos).

    Troca cada termo por uma palavra-código rara, traduz, e devolve o termo original. Se o tradutor
    estragar alguma palavra-código, quem chama usa a tradução normal (nunca piora a frase)."""

    TOKENS = ["Zorvak", "Quilmex", "Trebund", "Vaxilo", "Jorbex", "Nuvlar", "Kefroz", "Plimta", "Drovex", "Mirlan"]
    _ENDPOINT_PT = re.compile(
        r"\bpontos?\s+(?:de\s+)?(?:extremidade|acesso|termina[cç](?:ão|ões)|finais?|final)\b", re.I)

    def __init__(self, termos):
        termos = sorted({t.strip() for t in (termos or []) if t and t.strip()}, key=len, reverse=True)
        sigla = [t for t in termos if t.isupper()]            # siglas: só em MAIÚSCULAS
        outros = [t for t in termos if not t.isupper()]

        def alt(lista):
            return "|".join(re.escape(t).replace(r"\ ", r"\s+") for t in lista)

        partes = ([f"(?:{alt(sigla)})"] if sigla else []) + ([f"(?i:{alt(outros)})"] if outros else [])
        self.re = (re.compile(r"(?<![\w-])(?:" + "|".join(partes) + r")(?:s|es)?(?![\w-])")
                   if partes else None)

    def proteger(self, texto):
        """Devolve (texto com palavras-código, {código: termo original})."""
        mapa = {}
        if not self.re:
            return texto, mapa

        def troca(m):
            if len(mapa) >= len(self.TOKENS):
                return m.group(0)
            tok = self.TOKENS[len(mapa)]
            mapa[tok] = m.group(0)
            return tok

        return self.re.sub(troca, texto), mapa

    @staticmethod
    def restaurar(traduzido, mapa):
        """Troca as palavras-código pelos termos. Devolve None se alguma não veio exatamente uma vez."""
        saida = traduzido
        for tok, original in mapa.items():
            padrao = re.compile(r"(?<!\w)" + re.escape(tok) + r"(?!\w)", re.I)
            if len(padrao.findall(saida)) != 1:
                return None
            saida = padrao.sub(lambda _m, o=original: o, saida, count=1)
        return saida

    def corrigir(self, traduzido, original):
        """Plano B: se a frase tem "endpoint", desfaz as traduções comuns ("pontos de extremidade"...)."""
        m = re.search(r"(?<![\w-])endpoints?(?![\w-])", original, re.I)
        return self._ENDPOINT_PT.sub(lambda _m: m.group(0), traduzido) if m else traduzido


class Translator:
    def __init__(self, client, model="gpt-4o-mini", concise=False, termos=None):
        self.client = client
        self.model = model
        t = ", ".join(termos or [])
        self.system = (SYSTEM_PROMPT + (CONCISO if concise else "")
                       + (" Mantenha em inglês, sem traduzir, os termos técnicos de tecnologia de uso comum no "
                          f"Brasil (como endpoint, API, upload, token) e também estes: {t}." if t else ""))
        self.history = collections.deque(maxlen=4)

    def translate(self, text: str) -> str:
        ctx = "\n".join(self.history) or "(início da fala)"
        r = self.client.chat.completions.create(
            model=self.model,
            temperature=0.2,
            messages=[
                {"role": "system", "content": self.system},
                {"role": "user", "content": f"Contexto anterior (NÃO traduzir):\n{ctx}\n\nTraduza:\n{text}"},
            ],
        )
        self.history.append(text)
        return (r.choices[0].message.content or "").strip()


class ArgosTranslator:
    """Tradução 100% offline (Argos Translate, EN -> PT). Mais simples que um LLM, mas sem chave nem internet.

    Prefere o pacote de português do BRASIL (código "pb"); se ele não existir no índice do Argos, usa o "pt"
    (português de Portugal: "Não falhes", "tu", etc.)."""

    def __init__(self, termos=None):
        import os
        import config
        self.protetor = ProtetorTermos(termos)
        self.tr, cod = self._carregar()
        if cod != "pb":
            marcador = os.path.join(config.data_dir(), ".argos_sem_pb")     # evita checar toda vez
            if not os.path.exists(marcador):
                try:
                    print("Procurando o pacote de português do Brasil (só desta vez)...")
                    self.install(somente_pb=True)
                    self.tr, cod = self._carregar()
                    if cod != "pb":
                        open(marcador, "w").write("sem pacote pb no índice")
                except Exception as e:  # noqa: BLE001
                    print(f"Não consegui verificar o pacote do Brasil agora ({e}); tentarei na próxima vez.")
        if self.tr is None:
            print("Instalando o pacote de tradução EN->PT (só na primeira vez; precisa de internet)...")
            self.install()
            self.tr, cod = self._carregar()
        if self.tr is None:
            raise SystemExit("Não consegui instalar o pacote de tradução EN->PT. Conecte à internet e tente de novo.")
        print("Pacote de tradução EN->" + ("PT-BR (Brasil)" if cod == "pb" else "PT (Portugal)") + ": já instalado.")

    @staticmethod
    def _carregar():
        """Devolve (tradução, código) preferindo "pb" (Brasil) e, na falta dele, "pt"."""
        import argostranslate.translate as T
        langs = T.get_installed_languages()
        en = next((l for l in langs if l.code == "en"), None)
        if en is not None:
            for codigo in ("pb", "pt"):
                alvo = next((l for l in langs if l.code == codigo), None)
                if alvo is not None:
                    tr = en.get_translation(alvo)
                    if tr is not None:
                        return tr, codigo
        return None, None

    @staticmethod
    def install(somente_pb=False):
        """Baixa e instala o pacote EN->PT (precisa de internet só nesta etapa).
        Devolve o código instalado ("pb" ou "pt"), ou None se somente_pb e o Brasil não existir."""
        import argostranslate.package as P
        P.update_package_index()
        pkgs = P.get_available_packages()
        for codigo in ("pb",) if somente_pb else ("pb", "pt"):
            cand = [p for p in pkgs if p.from_code == "en" and p.to_code == codigo]
            if cand:
                P.install_from_path(cand[0].download())
                print(f"Pacote de tradução instalado (EN->{codigo}).")
                return codigo
        if somente_pb:
            return None
        raise SystemExit("Pacote de tradução EN->PT não encontrado no índice do Argos.")

    def translate(self, text: str) -> str:
        if self.protetor.re:
            protegido, mapa = self.protetor.proteger(text)
            if mapa:
                volta = self.protetor.restaurar(self.tr.translate(protegido).strip(), mapa)
                if volta is not None:
                    return volta
                print("[termos] não consegui proteger os termos nesta frase; usei a tradução normal")
                return self.protetor.corrigir(self.tr.translate(text).strip(), text)
        return self.tr.translate(text).strip()


# ----------------------------------------------------------------------------
# TTS  (synth devolve (pcm_float32_mono, sample_rate))
# ----------------------------------------------------------------------------
class EdgeTTS:
    """Vozes neurais da Microsoft Edge (grátis, precisa de internet)."""

    sample_rate = 24000

    def __init__(self, voice="pt-BR-AntonioNeural", rate="+10%"):
        self.voice = voice
        self.base = int(str(rate).replace("%", "") or 0)

    def synth(self, text, boost=0):
        """boost: pontos percentuais extras de velocidade (usado quando a fila de voz acumula)."""
        rate = f"{max(-50, min(50, self.base + boost)):+d}%"
        import edge_tts
        import miniaudio

        async def run():
            com = edge_tts.Communicate(text, self.voice, rate=rate)
            chunks = []
            async for ch in com.stream():
                if ch["type"] == "audio":
                    chunks.append(ch["data"])
            return b"".join(chunks)

        mp3 = asyncio.run(run())
        dec = miniaudio.decode(
            mp3, output_format=miniaudio.SampleFormat.SIGNED16,
            nchannels=1, sample_rate=self.sample_rate,
        )
        pcm = np.frombuffer(dec.samples, dtype=np.int16).astype(np.float32) / 32768.0
        return pcm, self.sample_rate


class OpenAITTS:
    sample_rate = 24000

    def __init__(self, client, model="gpt-4o-mini-tts", voice="coral"):
        self.client, self.model, self.voice = client, model, voice

    def synth(self, text, boost=0):
        kwargs = {}
        if "mini-tts" in self.model:
            kwargs["instructions"] = "Fale em português do Brasil, em tom natural de conversa, ritmo ágil."
        r = self.client.audio.speech.create(
            model=self.model, voice=self.voice, input=text, response_format="pcm", **kwargs
        )
        pcm = np.frombuffer(r.content, dtype=np.int16).astype(np.float32) / 32768.0
        return pcm, self.sample_rate


class PiperTTS:
    """Voz neural 100% offline (Piper). Precisa de um arquivo de voz .onnx (+ .onnx.json ao lado)."""

    def __init__(self, model_path="voices/pt_BR-faber-medium.onnx"):
        import os
        if not os.path.exists(model_path):
            raise SystemExit(
                f"Voz do Piper não encontrada em '{model_path}'.\n"
                "Baixe uma vez (veja o README): python -m piper.download_voices pt_BR-faber-medium --data-dir voices"
            )
        from piper import PiperVoice
        self.voice = PiperVoice.load(model_path)
        self.sample_rate = getattr(getattr(self.voice, "config", None), "sample_rate", 22050)

    def synth(self, text, boost=0):
        chunks, sr = [], self.sample_rate
        if hasattr(self.voice, "synthesize_stream_raw"):          # piper-tts 1.2.x
            chunks = list(self.voice.synthesize_stream_raw(text))
        else:                                                      # piper-tts 1.3+
            for ch in self.voice.synthesize(text):
                chunks.append(ch.audio_int16_bytes)
                sr = ch.sample_rate
        pcm = np.frombuffer(b"".join(chunks), dtype=np.int16).astype(np.float32) / 32768.0
        return pcm, sr
