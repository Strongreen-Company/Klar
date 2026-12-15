"""Janela flutuante com legendas e os controles (Voz / Legenda / Original)."""
import collections
import queue
import time
import tkinter as tk

import config

BG = "#101114"
BAR = "#1c1e24"
FG = "#ffffff"
FG_DIM = "#9aa0aa"
ACCENT = config.AMARELO


class Overlay:
    def __init__(self, state, ui_q: queue.Queue, on_quit, titulo=None, evitar=None):
        self.state, self.q, self.on_quit = state, ui_q, on_quit
        self.zoom = titulo is not None
        self.lines = collections.deque(maxlen=3)   # últimos (en, pt)
        self.expire = 0.0

        r = self.root = tk.Tk()
        r.title(config.NOME)
        r.overrideredirect(True)                    # sem borda
        r.attributes("-topmost", True)
        try:
            r.attributes("-alpha", 0.9)
        except tk.TclError:
            pass
        r.configure(bg=BG)

        sw, sh = r.winfo_screenwidth(), r.winfo_screenheight()
        self.w = min(int(sw * 0.7), 1100)

        # --- barra de controles (arraste por aqui) ---
        tk.Frame(r, bg=ACCENT, height=3).pack(fill="x")      # filete amarelo da marca
        self.bar = tk.Frame(r, bg=BAR)
        self.bar.pack(fill="x")
        title = tk.Label(self.bar, text=f"≡  {config.NOME}  " + (titulo or "EN > PT"), fg=ACCENT, bg=BAR,
                         font=("Helvetica", 10, "bold"), padx=8, pady=4)
        title.pack(side="left")

        self.var_voice = tk.BooleanVar(value=state.voice)
        self.var_subs = tk.BooleanVar(value=state.subs)
        self.var_en = tk.BooleanVar(value=state.show_en)

        def cb(text, var):
            return tk.Checkbutton(
                self.bar, text=text, variable=var, command=self._sync,
                fg=FG, bg=BAR, selectcolor=BAR, activebackground=BAR,
                activeforeground=FG, highlightthickness=0, bd=0, font=("Helvetica", 10),
            )

        tk.Button(self.bar, text="✕", command=self.quit, bg=BAR, fg=FG, bd=0,
                  activebackground="#c0392b", activeforeground=FG,
                  font=("Helvetica", 10, "bold"), padx=8).pack(side="right")
        if not self.zoom:
            cb("Original (EN)", self.var_en).pack(side="right", padx=4)
        cb("Legenda", self.var_subs).pack(side="right", padx=4)
        cb("Voz", self.var_voice).pack(side="right", padx=4)

        # --- corpo com as legendas ---
        self.body = tk.Frame(r, bg=BG)
        self.lbl_pt = tk.Label(self.body, text="", fg=FG, bg=BG, justify="center",
                               font=("Helvetica", 20, "bold"), wraplength=self.w - 40, height=4)
        self.lbl_en = tk.Label(self.body, text="", fg=FG_DIM, bg=BG, justify="center",
                               font=("Helvetica", 12), wraplength=self.w - 40, height=2)
        self.lbl_pt.pack(fill="x", padx=20, pady=(10, 0))
        self.lbl_en.pack(fill="x", padx=20, pady=(0, 10))
        self.body.pack(fill="both")

        for wdg in (self.bar, title, self.body, self.lbl_pt, self.lbl_en):
            wdg.bind("<ButtonPress-1>", self._drag_start)
            wdg.bind("<B1-Motion>", self._drag_move)

        r.update_idletasks()
        h = r.winfo_reqheight()
        x, y = (sw - self.w) // 2, sh - h - 90
        if evitar:                                       # não ficar em cima da legenda que o OCR está lendo
            l, t, w_, h_ = evitar
            if x < l + w_ and x + self.w > l and y < t + h_ and y + h > t:
                y = 40
        r.geometry(f"{self.w}x{h}+{x}+{y}")
        self._sync()
        r.after(100, self._poll)

    # ---- interação ----
    def _drag_start(self, e):
        self._dx = e.x_root - self.root.winfo_x()
        self._dy = e.y_root - self.root.winfo_y()

    def _drag_move(self, e):
        self.root.geometry(f"+{e.x_root - self._dx}+{e.y_root - self._dy}")

    def _sync(self):
        s = self.state
        s.voice, s.subs, s.show_en = self.var_voice.get(), self.var_subs.get(), self.var_en.get()
        if s.subs:
            self.body.pack(fill="both")
        else:
            self.body.pack_forget()
        self._render()
        self.root.update_idletasks()
        self.root.geometry(f"{self.w}x{self.root.winfo_reqheight()}")

    def quit(self):
        self.on_quit()
        self.root.destroy()

    # ---- legendas ----
    def _render(self):
        self.lbl_pt.config(text="\n".join(pt for _, pt in self.lines))
        self.lbl_en.config(text=" ".join(en for en, _ in self.lines) if self.state.show_en else "")

    def _poll(self):
        try:
            while True:
                kind, a, b = self.q.get_nowait()
                if kind == "sub":
                    self.lines.append((a, b))
                    self.expire = time.time() + 5 + len(b) / 10
                    self._render()
                elif kind == "status":
                    self.lines.clear()
                    self.lines.append(("", a))
                    self.expire = time.time() + 6
                    self._render()
        except queue.Empty:
            pass
        if self.expire and time.time() > self.expire:
            self.lines.clear()
            self.expire = 0.0
            self._render()
        self.root.after(100, self._poll)

    def run(self):
        self.root.mainloop()
