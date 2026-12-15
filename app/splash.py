"""Janelinha "Preparando o Klar..." para o app empacotado (sem terminal).

Baixar o modelo de transcrição e a voz leva minutos na primeira vez. Sem terminal, o usuário não veria nada,
então esta janela mostra as mesmas mensagens que iriam para o console. Só aparece quando não há terminal
(app empacotado ou duplo clique); pelos lançadores (.bat/.sh) continua tudo no terminal.
"""
import queue
import re
import sys
import threading

import config


def precisa():
    """True se não há terminal para o usuário ver o progresso."""
    if sys.platform == "darwin" and getattr(sys, "frozen", False):
        return True
    try:
        return not sys.__stdout__.isatty()
    except (AttributeError, ValueError):
        return True


class _Espelho:
    """Substitui sys.stdout: repassa tudo ao destino original e manda a última linha para a janela."""
    def __init__(self, destino, fila):
        self.destino, self.fila = destino, fila

    def write(self, texto):
        if self.destino is not None:
            try:
                self.destino.write(texto)
            except Exception:  # noqa: BLE001
                pass
        for parte in re.split(r"[\r\n]+", texto):
            if parte.strip():
                self.fila.put(parte.strip())
        return len(texto)

    def flush(self):
        try:
            if self.destino is not None:
                self.destino.flush()
        except Exception:  # noqa: BLE001
            pass

    def isatty(self):
        return False


@config.libera_tk
def rodar(funcao, titulo="Preparando o Klar..."):
    """Executa funcao() numa thread enquanto mostra a janela. Devolve o resultado ou repete a exceção
    (inclusive SystemExit, que o app usa para mensagens de erro)."""
    if not precisa():
        return funcao()
    try:
        import tkinter as tk
        from tkinter import ttk
    except ImportError:
        return funcao()

    fila, saida = queue.Queue(), {}

    def trabalho():
        try:
            saida["valor"] = funcao()
        except BaseException as e:  # noqa: BLE001
            saida["erro"] = e
        finally:
            fila.put(None)

    root = tk.Tk()
    root.title(config.NOME)
    root.configure(bg="#23190a")
    root.resizable(False, False)
    larg, alt = 460, 150
    root.geometry(f"{larg}x{alt}+{(root.winfo_screenwidth() - larg) // 2}+{(root.winfo_screenheight() - alt) // 3}")
    root.protocol("WM_DELETE_WINDOW", lambda: None)            # não fecha no meio do download
    tk.Label(root, text=titulo, fg=config.AMARELO, bg="#23190a", font=("Helvetica", 14, "bold")).pack(pady=(22, 6))
    msg = tk.Label(root, text="Conferindo o que já está pronto...", fg="#f6f1e7", bg="#23190a",
                   font=("Helvetica", 10), wraplength=420)
    msg.pack()
    barra = ttk.Progressbar(root, mode="indeterminate", length=380)
    barra.pack(pady=14)
    barra.start(12)
    tk.Label(root, text="Na primeira vez isso pode levar alguns minutos.", fg="#bfb4a0", bg="#23190a",
             font=("Helvetica", 9)).pack()

    original = sys.stdout
    sys.stdout = _Espelho(original, fila)
    threading.Thread(target=trabalho, daemon=True).start()

    def girar():
        try:
            while True:
                m = fila.get_nowait()
                if m is None:
                    barra.stop()                      # sem isso o Tk ainda agenda a barra depois de fechar
                    root.destroy()
                    return
                msg.config(text=m[:160])
        except queue.Empty:
            pass
        root.after(100, girar)

    root.after(100, girar)
    try:
        root.mainloop()
    finally:
        sys.stdout = original
    if "erro" in saida:
        raise saida["erro"]
    return saida.get("valor")
