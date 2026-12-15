"""Gera os PNG/ICO/ICNS do logo, o banner do README e as imagens das lojas, a partir do desenho do logo.
Uso: python assets/gerar_assets.py   (precisa de Pillow)

O desenho está duplicado de propósito em assets/logo.svg (para uso na web) e em desenhar_logo() (para os PNG).
"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
AMBAR, ESCURO = (251, 173, 24, 255), (35, 25, 10, 255)
FUNDO, TEXTO, SUAVE = (27, 23, 16, 255), (246, 241, 231, 255), (190, 180, 160, 255)
FONTES = ["C:/Windows/Fonts/segoeuib.ttf", "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
          "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"]
FONTES_L = ["C:/Windows/Fonts/segoeui.ttf", "/System/Library/Fonts/Supplemental/Arial.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"]


def fonte(tam, negrito=True):
    for f in (FONTES if negrito else FONTES_L):
        if os.path.exists(f):
            return ImageFont.truetype(f, tam)
    return ImageFont.load_default()


def desenhar_logo(tam=1024):
    """Logo em `tam` px com fundo transparente (grade de 128 como no SVG)."""
    k = tam / 128
    im = Image.new("RGBA", (tam, tam), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((0, 0, tam - 1, tam - 1), radius=28 * k, fill=AMBAR)
    # balão: corpo + rabinho
    d.rounded_rectangle((14 * k, 18 * k, 114 * k, 92 * k), radius=22 * k, fill=ESCURO)
    d.polygon([(36 * k, 80 * k), (36 * k, 112 * k), (64 * k, 88 * k)], fill=ESCURO)
    # K (traços com ponta redonda)
    def traco(p, q, larg=12):
        d.line([(p[0] * k, p[1] * k), (q[0] * k, q[1] * k)], fill=AMBAR, width=round(larg * k))
        for x, y in (p, q):
            r = larg * k / 2
            d.ellipse((x * k - r, y * k - r, x * k + r, y * k + r), fill=AMBAR)
    traco((44, 38 + 2), (44, 74 + 2))
    traco((46, 57 + 2), (79, 37 + 2))
    traco((46, 57 + 2), (81, 76 + 2))
    return im


def logo(tam, base=None):
    base = base or desenhar_logo(1024)
    return base.resize((tam, tam), Image.LANCZOS)


def sobre_fundo(w, h):
    im = Image.new("RGBA", (w, h), FUNDO)
    d = ImageDraw.Draw(im)
    # faixa de luz âmbar discreta atrás do logo
    brilho = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(brilho)
    r = int(h * 0.9)
    bd.ellipse((int(w * 0.80) - r, int(h * 0.5) - r, int(w * 0.80) + r, int(h * 0.5) + r), fill=(251, 173, 24, 46))
    brilho = brilho.filter(ImageFilter.GaussianBlur(h * 0.18))
    return Image.alpha_composite(im, brilho), d


def cartaz(w, h, subtitulo=True, assinatura=True):
    im, _ = sobre_fundo(w, h)
    d = ImageDraw.Draw(im)
    esc = h / 640
    ic = round(h * 0.52)
    im.alpha_composite(logo(ic), (round(w * 0.08), (h - ic) // 2 - round(10 * esc)))
    x = round(w * 0.08) + ic + round(h * 0.09)
    d.text((x, h * 0.5 - 118 * esc), "Klar", font=fonte(round(150 * esc)), fill=AMBAR, anchor="lm")
    if subtitulo:
        d.text((x, h * 0.5 + 8 * esc), "A legenda vira voz,", font=fonte(round(50 * esc)), fill=TEXTO, anchor="lm")
        d.text((x, h * 0.5 + 66 * esc), "em português.", font=fonte(round(50 * esc)), fill=TEXTO, anchor="lm")
    if assinatura:
        d.text((x, h * 0.5 + 138 * esc), "Tradutor ao vivo EN → PT-BR  ·  by Ströngreen",
               font=fonte(round(26 * esc), False), fill=SUAVE, anchor="lm")
    return im.convert("RGB")


def salvar(im, *partes):
    p = os.path.join(RAIZ, *partes)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    im.save(p)
    print("ok", os.path.relpath(p, RAIZ))


if __name__ == "__main__":
    base = desenhar_logo(1024)
    salvar(logo(512, base), "assets", "logo.png")
    for t in (16, 48, 128):                                   # ícones das extensões
        salvar(logo(t, base), "extension", "icons", f"{t}.png")
    salvar(logo(128, base), "extension", "store", "store-icon-128.png")
    salvar(logo(256, base), "app", "icons", "klar.png")
    ico = [logo(t, base) for t in (16, 24, 32, 48, 64, 128, 256)]
    ico[-1].save(os.path.join(RAIZ, "app", "icons", "klar.ico"), sizes=[(t, t) for t in (16, 24, 32, 48, 64, 128, 256)])
    print("ok app/icons/klar.ico")
    logo(1024, base).save(os.path.join(RAIZ, "app", "icons", "klar.icns"))
    print("ok app/icons/klar.icns")
    # banner e imagens das lojas: node extension/store/gerar-imagens.mjs (HTML renderizado no Chrome)
