"""Prepara y mejora las fotos de producto para la tienda.

Uso:  python3 tools/mejorar_fotos.py CODIGO foto1 foto2 ...   (la primera es la principal)
Opcional: --tapar x1,y1,x2,y2@N  pinta de blanco un rectángulo en la foto N (1 = primera)
          --detalle  suaviza menos las zonas lisas (logos en relieve de bajo contraste)

Cada foto: fondo blanco, recorte del producto, 1000x1000 centrado (producto a 880 px),
limpieza ligera de artefactos de compresión, escalado de alta calidad, nitidez adaptativa
y un toque de contraste/color. El blanco del fondo se mantiene puro.
"""
import sys, cv2, numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

LADO, PRODUCTO = 1400, 1230


def a_blanco(im):
    """Devuelve (foto RGB sobre blanco, máscara del fondo: 255 = fondo)."""
    im = im.convert("RGBA")
    alfa = np.asarray(im.split()[3])
    bg = Image.new("RGB", im.size, "white")
    bg.paste(im, mask=im.split()[3])
    if alfa.min() < 250:  # foto con transparencia: el fondo es lo transparente
        return bg, Image.fromarray(((alfa < 8) * 255).astype(np.uint8))
    # foto con fondo blanco: solo el blanco conectado al borde es fondo.
    # Se abre la máscara con un círculo grande para cortar las "fugas" por zonas
    # plateadas casi blancas del producto, y se queda solo lo que sigue unido al borde.
    a = np.asarray(bg)
    casi = (a.min(axis=2) >= 250).astype(np.uint8)
    h, w = casi.shape
    def unido_al_borde(m):
        n, lab = cv2.connectedComponents(m, connectivity=4)
        borde = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
        return np.isin(lab, list(borde)).astype(np.uint8) if borde else np.zeros_like(m)
    fondo = unido_al_borde(casi)
    k = max(5, int(min(h, w) * 0.025)) | 1
    fondo = cv2.morphologyEx(fondo, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
    fondo = unido_al_borde(fondo)
    return bg, Image.fromarray((fondo * 255).astype(np.uint8))


def recortar(im, fondo):
    caja = Image.fromarray(255 - np.asarray(fondo)).getbbox() or (0, 0, *im.size)
    return im.crop(caja), fondo.crop(caja)


DETALLE = False

def mejorar(im, fondo):
    escala = PRODUCTO / max(im.size)
    a = np.asarray(im)
    pequena = escala > 1.2
    if pequena:  # foto pequeña: quitar bloques de compresión antes de ampliar
        a = cv2.fastNlMeansDenoisingColored(a, None, 4, 4, 7, 21)
    w, h = round(im.width * escala), round(im.height * escala)
    a = cv2.resize(a, (w, h), interpolation=cv2.INTER_CUBIC if escala > 1 else cv2.INTER_AREA)
    # quitar escalones/manchones en superficies lisas (tapas plateadas): suavizar solo donde no hay detalle
    g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY).astype(np.float32)
    grad = cv2.GaussianBlur(np.hypot(cv2.Sobel(g, cv2.CV_32F, 1, 0), cv2.Sobel(g, cv2.CV_32F, 0, 1)), (0, 0), 2)
    liso = (np.clip((5 - grad) / 4, 0, 1) if DETALLE else np.clip((14 - grad) / 10, 0, 1))[..., None]
    suave = cv2.GaussianBlur(a, (0, 0), 5).astype(np.float32)
    a = (a.astype(np.float32) * (1 - liso) + suave * liso)
    a = np.clip(a + np.random.default_rng(7).normal(0, 0.8, a.shape) * liso, 0, 255).astype(np.uint8)  # leve tramado: sin bandas
    # colores profundos: negros más firmes y saturación tipo "vibrance" (los grises/plateados quedan neutros)
    a = np.clip((a.astype(np.float32) - 6) * (255 / 249), 0, 255).astype(np.uint8)
    hsv = cv2.cvtColor(a, cv2.COLOR_RGB2HSV).astype(np.float32)
    sat = hsv[..., 1] / 255
    hsv[..., 1] = np.clip((sat + 0.35 * sat * (1 - sat)) * 255, 0, 255)
    a = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2RGB)
    im = Image.fromarray(a)
    if pequena:
        im = im.filter(ImageFilter.UnsharpMask(radius=0.8, percent=90, threshold=3))
        im = im.filter(ImageFilter.UnsharpMask(radius=2.5, percent=40, threshold=4))
    else:
        im = im.filter(ImageFilter.UnsharpMask(radius=1.1, percent=85 if escala > 1.0 else 60, threshold=3))
        im = im.filter(ImageFilter.UnsharpMask(radius=3.0, percent=28, threshold=4))
    im = ImageEnhance.Contrast(im).enhance(1.07)
    # solo el fondo (no el producto) vuelve a blanco puro
    f = (np.asarray(fondo.resize(im.size, Image.BILINEAR)) > 127).astype(np.uint8)
    f = cv2.erode(f, np.ones((5, 5), np.uint8)).astype(np.float32)
    f = cv2.GaussianBlur(f, (0, 0), 2.0)[..., None]  # transición suave, sin bordes duros
    a = np.asarray(im).astype(np.float32)
    a = a * (1 - f) + 255 * f
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def escena(im):
    """Foto con fondo de color u oscuro (banner): se conserva el fondo y se encuadra el producto."""
    a = np.asarray(im.convert("RGB"))
    g = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY).astype(np.int16)
    base = int(np.median(np.concatenate([g[:20].ravel(), g[-20:].ravel(), g[:, :20].ravel(), g[:, -20:].ravel()])))
    m = (np.abs(g - base) > 30).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8))
    ys, xs = np.nonzero(m)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    lado = int(max(x1 - x0, y1 - y0) * 1.16)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    H, W = g.shape
    lado = min(lado, H, W)
    x = min(max(cx - lado // 2, 0), W - lado); y = min(max(cy - lado // 2, 0), H - lado)
    c = Image.fromarray(a).crop((x, y, x + lado, y + lado))
    c = Image.fromarray(cv2.resize(np.asarray(c), (LADO, LADO), interpolation=cv2.INTER_AREA if lado > LADO else cv2.INTER_LANCZOS4))
    c = c.filter(ImageFilter.UnsharpMask(radius=1.4, percent=60, threshold=2))
    return ImageEnhance.Color(c).enhance(1.04)


def procesar(ruta, tapar=None):
    im = Image.open(ruta).convert("RGBA")
    rgb = np.asarray(im.convert("RGB"))
    esquinas = np.concatenate([rgb[:10, :10].reshape(-1, 3), rgb[:10, -10:].reshape(-1, 3), rgb[-10:, :10].reshape(-1, 3), rgb[-10:, -10:].reshape(-1, 3)])
    if np.asarray(im.split()[3]).min() >= 250 and esquinas.mean() < 200:
        return escena(im)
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
        elif x == "--detalle":
            DETALLE = True
        else:
            args.append(x)
    codigo, fotos = args[0], args[1:]
    for i, f in enumerate(fotos, 1):
        destino = f"public/img/{codigo}.jpg" if i == 1 else f"public/img/{codigo}-{i}.jpg"
        procesar(f, tapas.get(i)).save(destino, quality=92, optimize=True, progressive=True)
        print(destino)
    import subprocess, sys as _s
    subprocess.run([_s.executable, "-I", "tools/listar_imgs.py"], check=False)
