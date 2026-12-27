"""Laptops que comparten fotos: cada una muestra una foto principal distinta.
Grupo: (origen, cantidad de fotos, [(codigo, numero de foto principal), ...])."""
import shutil
GRUPOS = [
    ("NBDEL1825", 6, [("NBDEL1825", 1), ("NBDEL604", 2), ("NBDEL1809", 3), ("NBDEL000", 4)]),
    ("NBLEN605", 6, [("NBLEN605", 1), ("NBLEN811", 4)]),
    ("NBDEL1823", 5, [("NBDEL1823", 1), ("NBDEL600", 2)]),
    ("NBDEL1821", 6, [("NBDEL1821", 1), ("NBDEL603", 2), ("NBDEL802", 3)]),
    ("NBTOS846", 4, [("NBTOS846", 1), ("NBTOS641", 2), ("NBTOS842", 3)]),
    ("NBTOS845", 3, [("NBTOS845", 1), ("NBTOS852", 2), ("NBTOS000", 3)]),
    ("NBHP797", 4, [("NBHP797", 1), ("NBHP805", 2)]),
    ("NBLEN808", 3, [("NBLEN808", 1), ("NBLEN810", 2)]),
    ("TABLET893", 3, [("TABLET893", 1), ("TABLET892", 2)]),
    ("NBHP601", 5, [("NBHP601", 1), ("NBHP802", 2)]),
]
ruta = lambda c, k: f"public/img/{c}.jpg" if k == 1 else f"public/img/{c}-{k}.jpg"
for origen, n, prods in GRUPOS:
    import tempfile, os
    tmp = tempfile.mkdtemp()
    for k in range(1, n + 1):
        shutil.copy(ruta(origen, k), f"{tmp}/{k}.jpg")
    for codigo, m in prods:
        orden = [m] + [k for k in range(1, n + 1) if k != m]
        for i, k in enumerate(orden, 1):
            shutil.copy(f"{tmp}/{k}.jpg", ruta(codigo, i))
    shutil.rmtree(tmp)
print("listo")
