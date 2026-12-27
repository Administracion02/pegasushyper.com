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
    im = im.convert("RGBA")
    bg = Image.new("RGB", im.size, "white")
    bg.paste(im, mask=im.split()[3])
    return bg


def recortar(im):
    m = ImageChops.difference(im, Image.new("RGB", im.size, "white")).convert("L").point(lambda v: 255 if v > 8 else 0)
    return im.crop(m.getbbox() or (0, 0, *im.size))


def mejorar(im):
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
    # el fondo casi blanco vuelve a blanco puro
    a = np.asarray(im).copy()
    a[(a.min(axis=2) >= 248)] = 255
    return Image.fromarray(a)


def procesar(ruta, tapar=None):
    im = a_blanco(Image.open(ruta))
    if tapar:
        ImageDraw.Draw(im).rectangle(tapar, fill="white")
    im = mejorar(recortar(im))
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
