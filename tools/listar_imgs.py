"""Actualiza en public/index.html la lista de productos que tienen foto principal (img/CODIGO.jpg).
La tienda no muestra (ni cuenta en filtros) productos cuya foto no existe."""
import glob, json, os, re
f = "public/index.html"
ids = sorted(os.path.basename(p)[:-4] for p in glob.glob("public/img/*.jpg") if not re.search(r"-\d+\.jpg$", p))
s = open(f).read()
linea = "const IMGS=new Set(" + json.dumps(ids, separators=(",", ":")) + ");"
s = re.sub(r"const IMGS=new Set\(\[.*?\]\);", lambda m: linea, s, count=1) if "const IMGS=new Set(" in s else s.replace("const GAL=", linea + "\nconst GAL=", 1)
open(f, "w").write(s)
print(len(ids), "fotos principales")
