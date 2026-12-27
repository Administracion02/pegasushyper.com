"""Prepara y mejora las fotos de producto para la tienda.

Uso:  python3 tools/mejorar_fotos.py CODIGO foto1 foto2 ...   (la primera es la principal)
Opcional: --tapar x1,y1,x2,y2@N  pinta de blanco un rectángulo en la foto N (1 = primera)

Cada foto: fondo blanco, recorte del producto, 1000x1000 centrado (producto a 880 px),
limpieza ligera de artefactos de compresión, escalado de alta calidad, nitidez adaptativa
y un toque de contraste/color. El blanco del fondo se mantiene puro.
"""
import sys, cv2, numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

LADO, PRODUCTO = 1000, 880


def a_blanco(im):
    """Devuelve (foto RGB sobre blanco, máscara del fondo: 255 = fondo)."""
    im = im.convert("RGBA")
    alfa = np.asarray(im.split()[3])
    bg = Image.new("RGB", im.size, "white")
    bg.paste(im, mask=im.split()[3])
    if alfa.min() < 250:  # foto con transparencia: el fondo es lo transparente
        return bg, Image.fromarray(((alfa < 8) * 255).astype(np.uint8))
    # foto con fondo blanco: solo el blanco conectado al borde es fondo
    a = np.asarray(bg)
    casi = (a.min(axis=2) >= 246).astype(np.uint8)
    h, w = casi.shape
    m = np.zeros((h + 2, w + 2), np.uint8)
    lleno = casi.copy() * 1
    for x, y in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1), (w // 2, 0), (w // 2, h - 1), (0, h // 2), (w - 1, h // 2)]:
        if lleno[y, x] == 1:
            cv2.floodFill(lleno, m, (x, y), 2)
    return bg, Image.fromarray(((lleno == 2) * 255).astype(np.uint8))


def recortar(im, fondo):
    caja = Image.fromarray(255 - np.asarray(fondo)).getbbox() or (0, 0, *im.size)
    return im.crop(caja), fondo.crop(caja)


def mejorar(im, fondo):
    escala = PRODUCTO / max(im.size)
    a = np.asarray(im)
    if escala > 1.2:  # foto pequeña: quitar bloques de compresión antes de ampliar
        a = cv2.fastNlMeansDenoisingColored(a, None, 3, 3, 5, 15)
    w, h = round(im.width * escala), round(im.height * escala)
    a = cv2.resize(a, (w, h), interpolation=cv2.INTER_LANCZOS4 if escala > 1 else cv2.INTER_AREA)
    im = Image.fromarray(a)
    fuerza = 110 if escala > 1.6 else 80 if escala > 1.1 else 55
    im = im.filter(ImageFilter.UnsharpMask(radius=1.6, percent=fuerza, threshold=2))
    im = ImageEnhance.Contrast(im).enhance(1.04)
    im = ImageEnhance.Color(im).enhance(1.05)
    # solo el fondo (no el producto) vuelve a blanco puro
    f = np.asarray(fondo.resize(im.size, Image.NEAREST)) > 127
    f = cv2.erode(f.astype(np.uint8), np.ones((3, 3), np.uint8)).astype(bool)
    a = np.asarray(im).copy()
    a[f] = 255
    return Image.fromarray(a)


def procesar(ruta, tapar=None):
    im = Image.open(ruta).convert("RGBA")
    if tapar:
        ImageDraw.Draw(im).rectangle(tapar, fill=(255, 255, 255, 255))
    im, fondo = a_blanco(im)
    im = mejorar(*recortar(im, fondo))
    c = Image.new("RGB", (LADO, LADO), "white")
    c.paste(im, ((LADO - im.width) // 2, (LADO - im.height) // 2))
    return c


if __name__ == "__main__":
    args, tapas = [], {}
    it = iter(sys.argv[1:])
    for x in it:
        if x == "--tapar":
            caja, n = next(it).split("@")
            tapas[int(n)] = tuple(int(v) for v in caja.split(","))
        else:
            args.append(x)
    codigo, fotos = args[0], args[1:]
    for i, f in enumerate(fotos, 1):
        destino = f"public/img/{codigo}.jpg" if i == 1 else f"public/img/{codigo}-{i}.jpg"
        procesar(f, tapas.get(i)).save(destino, quality=90, optimize=True, progressive=True)
        print(destino)
