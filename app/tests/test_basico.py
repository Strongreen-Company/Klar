"""Testes das partes puras do Klar (sem áudio, sem rede, sem modelos).
Uso (na pasta app/):  python -m unittest discover -s tests -v
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config  # noqa: E402
import engines  # noqa: E402
import legendas_tela  # noqa: E402
import preparar  # noqa: E402


class Args:
    def __init__(self, **kw):
        self.offline = False
        self.stt = self.translator = self.tts = None
        self.__dict__.update(kw)


class Motores(unittest.TestCase):
    def setUp(self):
        self._chave = os.environ.pop("OPENAI_API_KEY", None)

    def tearDown(self):
        os.environ.pop("OPENAI_API_KEY", None)
        if self._chave:
            os.environ["OPENAI_API_KEY"] = self._chave

    def test_sem_chave_usa_offline(self):
        a = Args()
        config.resolver_motores(a)
        self.assertEqual((a.stt, a.translator, a.tts), ("local", "argos", "piper"))

    def test_com_chave_usa_nuvem(self):
        os.environ["OPENAI_API_KEY"] = "sk-teste"
        a = Args()
        config.resolver_motores(a)
        self.assertEqual((a.stt, a.translator, a.tts), ("openai", "llm", "edge"))

    def test_escolha_do_usuario_nao_e_sobrescrita(self):
        os.environ["OPENAI_API_KEY"] = "sk-teste"
        a = Args(tts="piper")
        config.resolver_motores(a)
        self.assertEqual(a.tts, "piper")

    def test_offline_forca_tudo_local(self):
        os.environ["OPENAI_API_KEY"] = "sk-teste"
        a = Args(offline=True)
        config.resolver_motores(a)
        self.assertEqual((a.stt, a.translator, a.tts), ("local", "argos", "piper"))


class Pacotes(unittest.TestCase):
    def test_versao_minima(self):
        self.assertEqual(preparar._tupla("1.40"), (1, 40, 0))
        self.assertLess(preparar._tupla("1.9.2"), preparar._tupla("1.40"))

    def test_modo_offline_pede_as_bibliotecas_offline(self):
        nomes = {n for n, _ in preparar.pacotes_para(Args(stt="local", translator="argos", tts="piper"))}
        self.assertTrue({"faster-whisper", "argostranslate", "piper-tts"} <= nomes)
        self.assertNotIn("openai", nomes)

    def test_sem_repetidos(self):
        p = preparar.pacotes_para(Args(stt="openai", translator="llm", tts="edge"))
        self.assertEqual(len(p), len(set(p)))


class Termos(unittest.TestCase):
    def setUp(self):
        self.p = engines.ProtetorTermos(["endpoint", "API", "pull request"])

    def test_protege_e_restaura(self):
        txt, mapa = self.p.proteger("Call the endpoint of the API.")
        self.assertNotIn("endpoint", txt)
        self.assertEqual(self.p.restaurar(txt, mapa), "Call the endpoint of the API.")

    def test_sigla_so_em_maiusculas(self):
        txt, mapa = self.p.proteger("An api is not the same as API")
        self.assertEqual(list(mapa.values()), ["API"])

    def test_restaurar_falha_se_o_codigo_sumiu(self):
        _, mapa = self.p.proteger("Use the endpoint")
        self.assertIsNone(self.p.restaurar("Use o ponto", mapa))

    def test_corrige_endpoint_traduzido(self):
        self.assertEqual(self.p.corrigir("Chame o ponto de extremidade", "Call the endpoint"),
                         "Chame o endpoint")


class Legenda(unittest.TestCase):
    def test_regiao_de_texto(self):
        self.assertEqual(legendas_tela.regiao_de_texto("10,20,300,80"),
                         {"left": 10, "top": 20, "width": 300, "height": 80})
        with self.assertRaises(SystemExit):
            legendas_tela.regiao_de_texto("abc")

    def test_ignora_nome_de_quem_fala(self):
        r = legendas_tela.Rastreador()
        self.assertEqual(r.limpar("Maria (maria123)\nOlá a todos, tudo bem?"), ["Olá", "a", "todos,", "tudo", "bem?"])

    def test_nao_repete_o_que_ja_estava_na_tela_ao_abrir(self):
        r = legendas_tela.Rastreador(estavel=0.0)
        texto = "isto já estava na tela quando o Klar abriu"
        r.atualizar(texto, agora=0.0)
        self.assertIsNone(r.atualizar(texto, agora=5.0))

    def test_fala_o_texto_novo_uma_vez(self):
        r = legendas_tela.Rastreador(estavel=1.0, ocioso=2.0, min_palavras=3)
        r.atualizar("começo da reunião de hoje", agora=0.0)               # semente
        novo = "começo da reunião de hoje agora vamos falar do projeto novo."
        falado = [r.atualizar(novo, agora=t) for t in (1.0, 2.5, 3.0, 5.0, 8.0)]
        falado = " ".join(x for x in falado if x)
        self.assertIn("projeto", falado)
        self.assertEqual(falado.count("projeto"), 1)


if __name__ == "__main__":
    unittest.main()


class JanelaDePreparacao(unittest.TestCase):
    """Regressão: duas janelinhas "Preparando" seguidas e depois uma coleta de lixo em outra thread derrubavam o app
    (Windows: Klar.exe parou de funcionar, tcl86t.dll; "Tcl_AsyncDelete: async handler deleted by the wrong thread")."""

    def test_tk_nao_trava_com_coleta_em_outra_thread(self):
        import subprocess
        import textwrap
        try:
            import tkinter
            tkinter.Tk().destroy()
        except Exception:  # noqa: BLE001
            self.skipTest("sem tkinter ou sem tela (ex.: Linux sem display)")
        aqui = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        codigo = textwrap.dedent(f"""
            import gc, sys, threading, time
            sys.path.insert(0, {aqui!r})
            import splash
            for _ in range(2):
                splash.rodar(lambda: (print("baixando"), time.sleep(0.4)))
            t = threading.Thread(target=lambda: [gc.collect() for _ in range(3)])
            t.start(); t.join()
            print("OK")
        """)
        r = subprocess.run([sys.executable, "-c", codigo], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr[-600:])
        self.assertIn("OK", r.stdout)
