// Pegasus Hyper — servidor de la tienda (Cloudflare Worker + D1).
// Rutas públicas:   GET /api/catalog, POST /api/orders, GET /api/foto/:id, POST /api/evento (registro anónimo de visitas)
// Rutas privadas:   /api/admin/*  (requieren la sesión creada con POST /api/login)
// La contraseña vive solo en el secreto ADMIN_PASSWORD de Cloudflare.

import { informePDF, enviarInforme, informeMensual } from "./informe.js";
import { CR } from "./cr.js";
import { equipo, adminEquipo, loginEmpleado } from "./equipo.js";
import { pedidoPDF } from "./pedidopdf.js";
// código postal → { provincia, canton, distrito }
const LUGAR = {};
for (const [prov, cants] of CR) for (const [cant, dists] of cants) for (const [cp, dist] of dists) LUGAR[cp] = { provincia: prov, canton: cant, distrito: dist };

const COLS = ["productos", "ventas", "campanas", "gastos", "pedidos", "fotos", "clientes", "seguimientos", "proveedores", "ingresos", "personal", "planillas", "recordatorios", "sugerencias", "resenas"];
const DEFAULT_CFG = {
  nombre: "Pegasus Hyper", fijos: 0, iva: false, ivaTasa: 0.13, comision: 0.04, publicidad: 0.10, margen: 0.30,
  margenMin: 0.15, empaque: 300, envio: 0, redondeo: 500, roas: 3, whatsapp: "50661611731", prefijo: "PH",
  envios: [{ n: "Correos de Costa Rica", c: 2500 }, { n: "Mensajero (GAM)", c: 2000 }, { n: "Retiro en persona", c: 0 }],
  pagos: ["SINPE Móvil", "Transferencia", "Efectivo contra entrega"],
  autoCancelDias: 3, autoGastos: true, autoAgotado: true,
  porCat: { Laptops: { margen: 0.10, publicidad: 0.04, margenMin: 0.07, pubMax: 10000 } }, gananciaMin: 2000, igualarComp: true, pubMax: 6000,
};
const SESSION_DAYS = 30;
// envíos: el costo depende del peso total del pedido (tamaño de cada producto × cantidad)
const EMP_TAM={s:300,m:600,l:1500,xl:3000};
// embalaje (caja, burbuja, cinta) según el tamaño, salvo que el producto tenga el suyo
const empDe=(p,c)=>{if(!(p.empaque===""||p.empaque==null))return +p.empaque||0;const t=tamDe(p),v=c&&c.empaqueTam&&+c.empaqueTam[t];return v>0?v:EMP_TAM[t]};
const TAM_N={s:"Pequeño",m:"Mediano",l:"Grande",xl:"Extra grande"};
const TAM_KG={s:0.3,m:1,l:3,xl:6};
const TAM_CAT={"Laptops":"l","Cables":"s","Cargadores":"s","Soportes":"s","Relojes":"s","Almacenamiento":"s","Anteojos":"s","Power banks":"s","Protectores":"s","Moto":"s","Audífonos":"m","Gaming":"m","Creadores":"m","Smart y redes":"m","Parlantes":"m","Parlantes para PC":"m","Computación":"m","Iluminación":"m"};
const tamDe=p=>p&&TAM_N[p.tam]?p.tam:(TAM_CAT[p&&p.categoria]||"m");
const kgTam=(t,tams)=>{const v=tams&&+tams[t];return v>0?v:TAM_KG[t]};
const costoEnvio=(e,kg)=>{if(!e)return 0;const base=+e.c||0,extra=+e.kg||0,inc=e.inc==null||e.inc===""?1:+e.inc;if(!base&&!extra)return 0;return Math.round(base+Math.ceil(Math.max(0,kg-inc)-1e-9)*extra)};
const envioTxt=e=>!(+e.c)&&!(+e.kg)?"gratis":"desde ₡"+Math.round(+e.c||0).toLocaleString("es-CR")+(+e.kg?" según tamaño y cantidad":"");


let schemaReady = false;
async function ensureSchema(db) {
  if (schemaReady) return;
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (col, id))"
  ).run();
  // anonymous visit log: no IP address is stored, only a random id kept in the visitor's browser
  await db.prepare(
    "CREATE TABLE IF NOT EXISTS eventos (ts INTEGER NOT NULL, vid TEXT NOT NULL, sid TEXT, tipo TEXT NOT NULL, prod TEXT, q TEXT, ref TEXT, monto INTEGER, disp TEXT, so TEXT, nav TEXT, pais TEXT, region TEXT, ciudad TEXT, cid TEXT)"
  ).run();
  await db.prepare("CREATE INDEX IF NOT EXISTS eventos_ts ON eventos (ts)").run();
  schemaReady = true;
}

const json = (body, status = 200, extra = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });
const num = (v) => { const x = parseFloat(String(v ?? "").replace(/[^\d.\-]/g, "")); return isFinite(x) ? x : 0; };
const newId = () => crypto.randomUUID().replace(/-/g, "").slice(0, 20);

const MARGENES_IDEALES = {"Tablets":{margen: 0.12,publicidad:0.04,margenMin:0.08},"Smart Home":{margen: 0.12,publicidad:0.04,margenMin:0.08},"Mouses":{margen: 0.20,publicidad:0.04,margenMin:0.12},"Monitores":{margen: 0.10,publicidad:0.04,margenMin:0.07}};
async function getCfg(db) {
  const r = await db.prepare("SELECT data FROM docs WHERE col='tienda' AND id='config'").first();
  const c = { ...DEFAULT_CFG, ...(r ? JSON.parse(r.data) : {}) };
  // márgenes ideales por categoría (dic 2026): laptops bajo, tablets y smart home medio, accesorios como mouses más alto
  if (!c.margenesV) c.porCat = { ...(c.porCat || {}), ...MARGENES_IDEALES };
  else { const pc = { ...(c.porCat || {}) }; for (const [k, v] of Object.entries(MARGENES_IDEALES)) if (!pc[k]) pc[k] = v; c.porCat = pc; }  // categorías nuevas
  // laptops: tope de publicidad por unidad si la configuración guardada todavía no lo tiene
  if (c.porCat && c.porCat.Laptops && c.porCat.Laptops.pubMax == null) c.porCat = { ...c.porCat, Laptops: { ...c.porCat.Laptops, pubMax: 10000 } };
  // solo se cobra por SINPE Móvil, transferencia o efectivo: sin comisión de tarjeta en los precios
  if (c.soloSinComision !== false) {
    c.comision = 0;
    const ok = (c.pagos || []).filter((x) => /sinpe|transfer|efectivo|dep[oó]sito/i.test(String(x)));
    for (const [re, nom] of [[/sinpe/i, "SINPE Móvil"], [/transfer/i, "Transferencia"], [/efectivo/i, "Efectivo contra entrega"]]) if (!ok.some((x) => re.test(String(x)))) ok.push(nom);
    c.pagos = ok;
  }
  return c;
}
async function listCol(db, col) {
  const { results } = await db.prepare("SELECT id, data, updated FROM docs WHERE col=?").bind(col).all();
  return results.map((r) => ({ id: r.id, ...JSON.parse(r.data), _u: r.updated }));
}
async function putDoc(db, col, id, data) {
  await db.prepare("INSERT INTO docs (col,id,data,updated) VALUES (?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, updated=excluded.updated")
    .bind(col, id, JSON.stringify(data), Date.now()).run();
}

// Same pricing rule as the admin panel: cost ÷ (1 − margin − ads − fee), rounded up.
function aplicaFijo(x) { return x.aplica != null ? !!x.aplica : num(x.c) > 0 && !/almendro|factura electr/i.test(String(x.n || "")); }
function precioDe(p, c) {
  const blank = (v) => v === "" || v == null;
  if (num(p.precio) > 0) return num(p.precio);
  const costo = num(p.costo) + empDe(p, c) + (blank(p.envio) ? num(c.envio) : num(p.envio)) + num(p.otros);
  return precioAuto(costo, p.competencia, cfgCat(p, c)).precio;
}
// mismos cálculos que el panel: porcentajes por categoría e igualar a la competencia
function cfgCat(p,c){const pc=c.porCat||{},nk=s=>String(s||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/s$/,"");const cat=nk(p&&p.categoria);const key=Object.keys(pc).find(k=>nk(k)===cat||(cat==="portatil"&&nk(k)==="laptop"));const o=key?pc[key]:null;if(!o)return c;const r={...c};["margen","publicidad","margenMin","pubMax","gananciaMin"].forEach(k=>{if(o[k]!==""&&o[k]!=null&&!isNaN(+o[k]))r[k]=+o[k]});return r}
function pubDe(neto,c){const N=v=>Number(v)||0,p=neto*N(c.publicidad),t=N(c.pubMax);return t>0?Math.min(p,t):p}
function precioAuto(costoTotal,competencia,c){const N=v=>Number(v)||0;const fij=N(c.fijos),ivaF=c.iva?1+N(c.ivaTasa):1,red=N(c.redondeo)>0?N(c.redondeo):1;
  const tope=N(c.pubMax),den=1-N(c.margen)-N(c.publicidad)-N(c.comision)-fij;let net=den>0?costoTotal/den:0;
  // publicidad con tope: arriba de cierto precio se reserva un monto fijo por unidad, no un porcentaje
  if(tope>0&&net*N(c.publicidad)>tope){const d2=1-N(c.margen)-N(c.comision)-fij;net=d2>0?(costoTotal+tope)/d2:0}
  const gmin=N(c.gananciaMin);if(gmin>0){const dg=1-N(c.publicidad)-N(c.comision)-fij;const ng=dg>0?(costoTotal+gmin)/dg:0;if(ng>net)net=ng}  // ganancia mínima en colones por unidad
  const sug=net>0?Math.ceil(net*ivaF/red)*red:0;const comp=N(competencia);
  if(c.igualarComp!==false&&comp>0&&sug>comp){const p2=Math.floor((comp-1)/red)*red;const neto=p2/ivaF;const m=neto?1-N(c.comision)-fij-(pubDe(neto,c)+costoTotal)/neto:0;if(p2>0&&m>=N(c.margenMin))return{precio:p2,igualado:true,sug}}
  return{precio:sug,igualado:false,sug}}

// Coherencia de precios: entre laptops del mismo modelo, pantalla, RAM y disco,
// la de mejor procesador nunca cuesta menos (el proveedor a veces cobra más por la menor).
function tierCpu(d) {
  const m = String(d || "").match(/Procesador (?:Intel|AMD) (?:Intel )?(Core Ultra|Core i|Core|Ryzen AI|Ryzen)\s?(\d)/);
  if (!m) return null;
  return num(m[2]) + ({ "Core Ultra": 0.6, "Ryzen AI": 0.6, "Core": 0.3, "Core i": 0, "Ryzen": 0 }[m[1]] || 0);
}
function grupoCoh(p) {
  const d = String(p.descripcion || "");
  const ram = (d.match(/(\d+) GB(?: DDR\d)? de memoria RAM/) || [])[1], disco = (d.match(/disco (?:SSD )?de (\d+ (?:GB|TB))/) || [])[1];
  const pan = (d.match(/Pantalla (táctil )?de ([\d,.]+)"/) || []).slice(1).join("");
  if (!ram || !disco || !pan) return null;
  const cpu = (d.match(/Procesador (Intel|AMD)/) || [])[1];
  if (!cpu) return null;
  return [p.marca, p.modelo, cpu, pan, ram, disco].map((x) => String(x || "").toLowerCase().trim()).join("|");
}
function costoCoh(p, c) { const blank = (v) => v === "" || v == null; return num(p.costo) + empDe(p, c) + (blank(p.envio) ? num(c.envio) : num(p.envio)) + num(p.otros); }
function margenA(p, precio, c0) {
  const c = cfgCat(p, c0), ivaF = c.iva ? 1 + num(c.ivaTasa) : 1, neto = precio / ivaF;
  return neto ? 1 - num(c.comision) - num(c.fijos) - (pubDe(neto, c) + costoCoh(p, c)) / neto : -1;
}
// Solo equipos listos para usar: sin reacondicionados, sin Windows 10/modo S/sin Windows, sin HDD, RAM estándar, ≥256 GB, CPU actual.
// temas de temporada de la tienda (public/temporadas.js): "auto" los cambia solo según la fecha
const TEMAS_OK = ["auto", "ninguno", "navidad", "anionuevo", "rebajas", "escolar", "amor", "padre", "madre", "independencia", "viernesnegro"];
const NO_APTO_IDS = ["SH640436","SH608597","SH684003","SH960544","SH922870","NBGAT604","NBHP023","NBDEL605","NBHP803","NBLEN901","NBLEN697","NBHP731","NBHP001","NBLEN002","NBLEN201","NBLEN200","NBACE400","NBLEN485","NBDEL600","NBTOS001","NBLEN809","NBLEN804","NBLEN802"];
function noApto(p) {
  if (!p) return true;
  if (NO_APTO_IDS.includes(p.id)) return true;
  const t = String(p.nombre || "") + " " + String(p.descripcion || "");
  if (/reacondicionad|refurbish|open box/i.test(t)) return true;
  if (/sin Windows|FreeDOS|sin sistema operativo|Windows 10|modo S\b|S mode/i.test(t)) return true;
  if (/\bHDD\b|disco duro mec/i.test(t)) return true;
  if (!/laptop|port[aá]til/i.test(String(p.categoria || "") + " " + String(p.nombre || ""))) return false; // lo siguiente aplica solo a laptops
  const ram = t.match(/(\d+)\s*GB(?:\s*DDR\d\w*)?\s*de memoria RAM/i);
  if (ram && ![8, 16, 32, 64, 128].includes(+ram[1])) return true;
  const d = t.match(/(?:SSD|disco)[^.\n]{0,20}?de (\d+)\s*GB/i);
  if (d && +d[1] < 256) return true;
  const ig = t.match(/\bi[3579]-(\d{2})\d{2,3}[A-Z]/);
  if (ig && +ig[1] <= 11) return true;
  const ry = t.match(/Ryzen \d(?: Pro)? ([1-5])\d{3}[A-Z]/i);
  if (ry) return true;
  return false;
}

function preciosCoherentes(prods, c) {
  const out = {};
  for (const p of prods) out[p.id] = precioDe(p, c);
  const grupos = {};
  for (const p of prods) { const g = grupoCoh(p), t = tierCpu(p.descripcion); if (g && t != null) (grupos[g] = grupos[g] || []).push({ p, t }); }
  const red = num(c.redondeo) > 0 ? num(c.redondeo) : 1;
  const paso = (v) => Math.max(red, Math.round((v * 0.02) / red) * red);
  for (const lista of Object.values(grupos)) {
    if (lista.length < 2) continue;
    lista.sort((a, b) => a.t - b.t);
    for (let vuelta = 0; vuelta < 4; vuelta++) {
      let cambio = false;
      for (let i = 0; i < lista.length; i++) for (let j = i + 1; j < lista.length; j++) {
        const lo = lista[i], hi = lista[j];
        if (lo.t >= hi.t || out[lo.p.id] < out[hi.p.id]) continue;
        const autoLo = !(num(lo.p.precio) > 0), autoHi = !(num(hi.p.precio) > 0);
        // la menor baja lo más que permite su margen mínimo; la mejor sube solo lo que falte
        let piso = out[lo.p.id];
        if (autoLo) {
          const mmin = num(cfgCat(lo.p, c).margenMin);
          let a = 0, b = out[lo.p.id];
          while (b - a > red) { const m = Math.floor((a + b) / 2 / red) * red; if (margenA(lo.p, m, c) >= mmin) b = m; else a = m; }
          piso = Math.ceil(b / red) * red;
        }
        const objetivoLo = Math.floor((out[hi.p.id] - paso(out[hi.p.id])) / red) * red;
        if (autoLo && objetivoLo >= piso) { out[lo.p.id] = objetivoLo; cambio = true; continue; }
        if (autoLo) out[lo.p.id] = Math.min(out[lo.p.id], piso);
        if (autoHi) { const nuevo = Math.ceil((out[lo.p.id] + paso(out[lo.p.id])) / red) * red; if (nuevo > out[hi.p.id]) out[hi.p.id] = nuevo; }
        cambio = true;
      }
      if (!cambio) break;
    }
  }
  return out;
}

function fotoUrl(p) {
  if (p.fotoSubida) return "/api/foto/" + encodeURIComponent(p.id) + "?v=" + (p.fotoV || 1);
  return p.foto || "";
}

// ---------- sessions ----------
const enc = new TextEncoder();
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey("raw", enc.encode("pegasus:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(msg));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]));
}
function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}
// La contraseña del panel puede cambiarse desde el panel o recuperarse: la nueva se guarda cifrada en D1.
// El secreto ADMIN_PASSWORD de Cloudflare siempre sigue funcionando como llave maestra.
async function adminPass(env) { return (await getDoc(env.DB, "sistema", "adminpass")) || { ver: 0 }; }
async function adminPassOk(env, pw) {
  pw = String(pw || "");
  if (!pw) return false;
  if (env.ADMIN_PASSWORD && safeEqual(pw, env.ADMIN_PASSWORD)) return true;
  const a = await adminPass(env);
  return !!(a.hash && safeEqual((await hashPassword(pw, a.salt)).hash, a.hash));
}
async function setAdminPass(env, pw) {
  const a = await adminPass(env);
  const h = await hashPassword(pw);
  // subir la versión cierra las sesiones abiertas con la contraseña anterior
  await putDoc(env.DB, "sistema", "adminpass", { ...a, ...h, ver: (a.ver || 0) + 1, cambiada: new Date().toISOString() });
}
// El panel se abre con correo y contraseña. El correo es el del secreto ADMIN_EMAIL de Cloudflare o el que se guarde en Ajustes → Seguridad.
async function adminCorreos(env) {
  const c = await getCfg(env.DB), ok = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
  return new Set([normUser(env.ADMIN_EMAIL), normUser(c.adminCorreo)].filter(ok));
}
async function esAdminLogin(env, correo, pw) { return (await adminCorreos(env)).has(normUser(correo)) && (await adminPassOk(env, pw)); }
const claveValida = (pw) => String(pw || "").length >= 10 ? "" : "La contraseña debe tener al menos 10 caracteres.";
async function makeSession(env) {
  const exp = Date.now() + ADMIN_HORAS * 3600e3, v = (await adminPass(env)).ver || 0;
  return exp + "." + v + "." + (await hmac(env.ADMIN_PASSWORD, "s:" + exp + ":" + v));
}
async function isAdmin(req, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ph_s=([^;]+)/);
  if (!m) return false;
  const [exp, v, sig] = decodeURIComponent(m[1]).split(".");
  if (!exp || !sig || +exp < Date.now()) return false;
  if (String((await adminPass(env)).ver || 0) !== v) return false;
  return safeEqual(sig, await hmac(env.ADMIN_PASSWORD, "s:" + exp + ":" + v));
}
const cookie = (v, maxAge) => `ph_s=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;


// ---------- seguridad de acceso: límite de intentos, código por correo, dispositivos de confianza y registro ----------
const ADMIN_HORAS = 12; // la sesión del panel dura como máximo 12 horas
const ipDe = (req) => req.headers.get("cf-connecting-ip") || "x";
async function limite(env, req, quien) {
  const ip = ipDe(req), now = Date.now(), win = 15 * 60000;
  const ku = "lg-" + (await hmac("lim", ip + "|" + normUser(quien))).slice(0, 20), ki = "lgip-" + (await hmac("lim", ip)).slice(0, 20);
  const fresh = (d) => (d && now - d.t < win ? d : { n: 0, t: now });
  const U = fresh(await getDoc(env.DB, "limites", ku)), I = fresh(await getDoc(env.DB, "limites", ki));
  const base = U.n >= 5 ? U.t : I.n >= 20 ? I.t : 0;
  return { ku, ki, U, I, bloqueado: base ? Math.max(1, Math.ceil((win - (now - base)) / 60000)) : 0 };
}
async function fallo(env, L) {
  await putDoc(env.DB, "limites", L.ku, { n: L.U.n + 1, t: L.U.t });
  await putDoc(env.DB, "limites", L.ki, { n: L.I.n + 1, t: L.I.t });
}
async function exito(env, L) { await env.DB.prepare("DELETE FROM docs WHERE col='limites' AND id=?").bind(L.ku).run(); }
const msjBloqueo = (m) => json({ error: "Demasiados intentos fallidos. Por seguridad, espere " + m + " minuto" + (m === 1 ? "" : "s") + " e intente de nuevo." }, 429);
async function correoAdmin(env, host, asunto, txt, d) {
  const c = await getCfg(env.DB), to = c.adminCorreo || normUser(env.ADMIN_EMAIL) || c.informeCorreo;
  return enviarCorreo(env, host, to, asunto, txt, d);
}
// fecha y hora de Costa Rica para los correos
function horaCR(ts) {
  try { return new Date(ts || Date.now()).toLocaleString("es-CR", { timeZone: "America/Costa_Rica", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" }); }
  catch { return new Date((ts || Date.now()) - 6 * 3600e3).toISOString().slice(0, 16).replace("T", " ") + " (hora de Costa Rica)"; }
}
const escH = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
// plantilla de los correos con el diseño de la tienda (tablas y estilos en línea para que se vea bien en Gmail, Outlook y el celular)
// d: { pre, eye, titulo, parr:[], codigo, codigoNota, datos:[[k,v]], boton:[texto,url], parr2:[], nota }
function correoHTML(host, d) {
  const base = "https://" + String(host || "pegasushyper.com").replace(/^www\./, "");
  const F = "font-family:Figtree,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  const p = (t, st) => '<p style="margin:0 0 14px;' + F + 'font-size:15px;line-height:1.6;color:#3A3A46;' + (st || "") + '">' + escH(t) + "</p>";
  let h = "";
  if (d.ic) h += '<img class="phi" src="' + base + '/img/correo-ic-' + d.ic + '.gif" width="64" height="64" alt="" style="display:block;width:64px;height:64px;border:0;margin:0 0 14px">';
  if (d.eye) h += '<p style="margin:0 0 8px;' + F + 'font-size:12px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#5A57C9">' + escH(d.eye) + "</p>";
  if (d.titulo) h += '<h1 style="margin:0 0 16px;' + F + 'font-size:24px;line-height:1.25;font-weight:700;color:#121216">' + escH(d.titulo) + "</h1>";
  (d.parr || []).forEach((t) => (h += p(t)));
  if (d.pasos != null) {
    const P = ["Recibido", "Pagado", "Preparando", "En camino", "Entregado"];
    h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 22px;table-layout:fixed"><tr>' + P.map((n, i) =>
      '<td style="padding:0 3px;vertical-align:top"><div style="height:6px;border-radius:3px;background:' + (i <= d.pasos ? (i === d.pasos ? "#6C69D6" : "#121216") : "#E4E4EA") + '"></div><div style="' + F + 'font-size:11px;line-height:1.3;margin-top:7px;color:' + (i <= d.pasos ? "#121216" : "#9A9AA8") + ';font-weight:' + (i === d.pasos ? "700" : "500") + '">' + n + "</div></td>").join("") + "</tr></table>";
  }
  if (d.codigo) h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 20px"><tr><td align="center" style="background:#F1F0FF;border:1px solid #DCDAFB;border-radius:14px;padding:22px 12px">' +
    '<div class="phc" style="font-family:\'SF Mono\',Menlo,Consolas,\'Courier New\',monospace;font-size:36px;font-weight:700;letter-spacing:10px;color:#121216;padding-left:10px">' + escH(d.codigo) + "</div>" +
    (d.codigoNota ? '<div style="' + F + 'font-size:13px;color:#6A6A76;margin-top:8px">' + escH(d.codigoNota) + "</div>" : "") + "</td></tr></table>";
  if (d.items && d.items.length) {
    h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 6px;border-top:1px solid #E4E4EA">' + d.items.map((x) =>
      '<tr><td style="padding:11px 0;border-bottom:1px solid #EEEEF3;' + F + 'font-size:14px;color:#121216;line-height:1.4">' + escH(x[0]) + '<span style="color:#6A6A76;font-size:13px"> &times; ' + escH(x[1]) + '</span></td><td align="right" style="padding:11px 0 11px 12px;border-bottom:1px solid #EEEEF3;' + F + 'font-size:14px;color:#121216;white-space:nowrap;vertical-align:top">' + escH(x[2]) + "</td></tr>").join("") +
      (d.tot || []).map((x) => '<tr><td style="padding:' + (x[2] ? "12px" : "7px") + ' 0 0;' + F + 'font-size:' + (x[2] ? "16px" : "13.5px") + ';color:' + (x[2] ? "#121216" : "#6A6A76") + ';font-weight:' + (x[2] ? "700" : "500") + '">' + escH(x[0]) + '</td><td align="right" style="padding:' + (x[2] ? "12px" : "7px") + ' 0 0 12px;' + F + 'font-size:' + (x[2] ? "18px" : "13.5px") + ';color:#121216;font-weight:' + (x[2] ? "800" : "600") + ';white-space:nowrap">' + escH(x[1]) + "</td></tr>").join("") + "</table>";
    h += '<div style="height:16px;line-height:16px;font-size:0">&nbsp;</div>';
  }
  if (d.pagar) h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr><td style="background:#F1F0FF;border:1px solid #DCDAFB;border-radius:14px;padding:16px 18px"><div style="' + F + 'font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#5A57C9;margin-bottom:8px">Cómo pagar</div><div style="' + F + 'font-size:14.5px;line-height:1.6;color:#121216;white-space:pre-line">' + escH(d.pagar) + "</div></td></tr></table>";
  if (d.boton) h += '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 22px"><tr><td class="phb" style="border-radius:12px;background:#121216"><a href="' + escH(d.boton[1]) + '" style="display:inline-block;padding:14px 26px;' + F + 'font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:12px">' + escH(d.boton[0]) + " &rarr;</a></td>" + (d.boton2 ? '<td style="width:10px"></td><td style="border-radius:12px;border:1px solid #D7D7DF"><a href="' + escH(d.boton2[1]) + '" style="display:inline-block;padding:13px 20px;' + F + 'font-size:14.5px;font-weight:600;color:#121216;text-decoration:none;border-radius:12px">' + escH(d.boton2[0]) + "</a></td>" : "") + "</tr></table>";
  if (d.datos && d.datos.length) h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;border-top:1px solid #E4E4EA">' + d.datos.filter((x) => x[1]).map((x) =>
    '<tr><td style="padding:11px 0;border-bottom:1px solid #E4E4EA;' + F + 'font-size:13.5px;color:#6A6A76;width:38%;vertical-align:top">' + escH(x[0]) + '</td><td style="padding:11px 0;border-bottom:1px solid #E4E4EA;' + F + 'font-size:14px;color:#121216;font-weight:600;vertical-align:top">' + escH(x[1]) + "</td></tr>").join("") + "</table>";
  (d.parr2 || []).forEach((t) => (h += p(t, "font-size:13px;color:#6A6A76;overflow-wrap:anywhere;word-break:normal")));
  if (d.nota) h += '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 4px"><tr><td style="background:#FBF7EC;border-left:3px solid #C79A2E;border-radius:8px;padding:12px 14px;' + F + 'font-size:13.5px;line-height:1.5;color:#4A4636">' + escH(d.nota) + "</td></tr></table>";
  return '<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><style>@keyframes phIn{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}@keyframes phPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}@keyframes phGlow{0%,100%{box-shadow:0 0 0 0 rgba(108,105,214,.45)}50%{box-shadow:0 0 0 8px rgba(108,105,214,0)}}.phf{animation:phIn .7s ease-out both}.phc{animation:phPulse 2.4s ease-in-out infinite}.phb{animation:phGlow 2.2s ease-out infinite}@media (prefers-reduced-motion:reduce){.phf,.phc,.phb{animation:none}}</style><title>' + escH(d.titulo || "Pegasus Hyper") + "</title></head>" +
    '<body style="margin:0;padding:0;background:#F4F4F7">' +
    (d.pre ? '<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">' + escH(d.pre) + "</div>" : "") +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F4F7"><tr><td align="center" style="padding:28px 14px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:18px;overflow:hidden;border:1px solid #E4E4EA">' +
    '<tr><td style="background:#000000;padding:0;line-height:0"><a href="' + base + '" style="text-decoration:none"><img src="' + base + '/img/correo-cabecera.gif" width="560" alt="PEGASUS HYPER · Tecnología desde 2026" style="display:block;width:100%;max-width:560px;height:auto;border:0;background:#000000;color:#FFFFFF;' + F + 'font-size:18px;letter-spacing:4px;line-height:1.4"></a></td></tr>' +
    '<tr><td class="phf" style="padding:30px 32px 18px">' + h + "</td></tr>" +
    '<tr><td style="padding:18px 32px 26px;border-top:1px solid #EEEEF3"><p style="margin:0 0 4px;' + F + 'font-size:12.5px;color:#6A6A76"><b style="color:#121216">Pegasus Hyper</b> · Envíos a todo Costa Rica · 1 año de garantía' + (d.wa ? " · WhatsApp " + escH(d.wa) : "") + "</p>" +
    '<p style="margin:0;' + F + 'font-size:12px;color:#9A9AA8"><a href="' + base + '" style="color:#5A57C9;text-decoration:none">' + base.replace("https://", "") + "</a> · Este correo se envió automáticamente, no hace falta responderlo.</p></td></tr>" +
    "</table></td></tr></table></body></html>";
}
const b64t = (t) => btoa(String.fromCharCode(...enc.encode(t))).replace(/.{76}/g, "$&\r\n");
// envío por Gmail (Google Workspace) con contraseña de aplicación: llega a cualquier correo sin plan de pago en Cloudflare
// secretos en Cloudflare: GMAIL_USUARIO (ej. administracion@pegasushypercr.com) y GMAIL_CLAVE (contraseña de aplicación de 16 letras)
const gmailListo = (env) => !!(env.GMAIL_USUARIO && env.GMAIL_CLAVE);
const correoOn = (env) => !!env.CORREO || gmailListo(env);
async function smtpGmail(env, to, raw) {
  const { connect } = await import("cloudflare:sockets");
  const user = String(env.GMAIL_USUARIO).trim(), pass = String(env.GMAIL_CLAVE).replace(/\s+/g, "");
  const sock = connect({ hostname: "smtp.gmail.com", port: 465 }, { secureTransport: "on", allowHalfOpen: false });
  const w = sock.writable.getWriter(), r = sock.readable.getReader(), dec = new TextDecoder();
  let buf = "";
  const leer = async () => {
    for (;;) {
      const L = buf.split("\r\n");
      for (let i = 0; i < L.length - 1; i++) if (/^\d{3} /.test(L[i])) { buf = L.slice(i + 1).join("\r\n"); return L.slice(0, i + 1).join("\n"); }
      const { value, done } = await r.read(); if (done) throw new Error("SMTP cerró la conexión"); buf += dec.decode(value, { stream: true });
    }
  };
  const cmd = async (c, ok) => { if (c != null) await w.write(enc.encode(c + "\r\n")); const res = await leer(); if (!res.startsWith(String(ok))) throw new Error("SMTP " + res.slice(0, 120)); return res; };
  try {
    await cmd(null, 220); await cmd("EHLO pegasushyper.com", 250);
    await cmd("AUTH LOGIN", 334); await cmd(btoa(user), 334); await cmd(btoa(pass), 235);
    await cmd("MAIL FROM:<" + user + ">", 250); await cmd("RCPT TO:<" + to + ">", 250); await cmd("DATA", 354);
    await w.write(enc.encode(raw.replace(/\r\n\./g, "\r\n..") + "\r\n.\r\n")); await cmd(null, 250);
    try { await cmd("QUIT", 221); } catch {}
    return true;
  } finally { try { await sock.close(); } catch {} }
}
async function enviarCorreo(env, host, to, asunto, txt, d) {
  if ((!env.CORREO && !gmailListo(env)) || !to) return false;
  const dom = String(host || "pegasushyper.com").replace(/^www\./, ""), from = gmailListo(env) ? String(env.GMAIL_USUARIO).trim() : "informes@" + dom;
  const head = ["From: Pegasus Hyper <" + from + ">", "To: " + to, "Subject: =?UTF-8?B?" + btoa(String.fromCharCode(...enc.encode(asunto))) + "?=", "Date: " + new Date().toUTCString(), "Message-ID: <" + crypto.randomUUID() + "@" + dom + ">", "MIME-Version: 1.0"];
  let raw;
  if (d) {
    const bd = "ph-" + crypto.randomUUID();
    raw = [...head, 'Content-Type: multipart/alternative; boundary="' + bd + '"', "", "--" + bd, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64t(txt), "--" + bd, 'Content-Type: text/html; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64t(correoHTML(dom, d)), "--" + bd + "--", ""].join("\r\n");
  } else raw = [...head, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64t(txt)].join("\r\n");
  if (gmailListo(env)) { try { return await smtpGmail(env, to, raw); } catch (e) { console.log("gmail", String(e && e.message || e)); } }
  if (!env.CORREO) return false;
  const fromCF = "informes@" + dom, rawCF = from === fromCF ? raw : raw.replace("From: Pegasus Hyper <" + from + ">", "From: Pegasus Hyper <" + fromCF + ">");
  try { const { EmailMessage } = await import("cloudflare:email"); await env.CORREO.send(new EmailMessage(fromCF, to, rawCF)); return true; } catch { return false; }
}
// ---------- correos del pedido al cliente: uno por cada cambio de estado ----------
const crcM = (n) => "₡" + Math.round(Number(n) || 0).toLocaleString("es-CR");
const PASO = { nuevo: 0, pagado: 1, listo: 2, enviado: 3, entregado: 4 };
async function correoPedido(env, origin, id, p, tipo) {
  try {
    const to = String(p.correo || p.clienteUsuario || "").trim();
    if (!correoOn(env) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return false;
    const c = await getCfg(env.DB), base = String(origin).replace("://www.", "://"), host = base.replace(/^https?:\/\//, "");
    const nom = String(p.cliente || "").split(" ")[0], cod = p.codigo || "";
    const wa = String(c.whatsapp || "").replace(/^506/, "").replace(/(\d{4})(\d{4})/, "$1-$2");
    const its = (p.items || []).map((x) => [x.nombre, x.cantidad, crcM(x.cantidad * x.precio)]);
    const sub = (p.items || []).reduce((a, x) => a + x.cantidad * x.precio, 0), envC = num(p.envioCosto), tot = sub + envC;
    const tots = [["Subtotal", crcM(sub)], ["Envío" + (p.envio ? " (" + p.envio + ")" : ""), envC ? crcM(envC) : "Gratis"], ["Total con IVA", crcM(tot), 1]];
    const pdf = await linkPDF(env, base, id), cuenta = base + "/#mi-cuenta";
    const T = {
      recibido: { asunto: "Recibimos su pedido " + cod, ic: "recibo", titulo: "¡Recibimos su pedido!", pre: "Pedido " + cod + " por " + crcM(tot) + ". Le explicamos cómo pagar.",
        parr: ["Hola " + nom + ", gracias por comprar en Pegasus Hyper. Ya apartamos los productos de su pedido."], items: 1, pagar: c.datosPago || "", boton: ["Subir comprobante de pago", cuenta], boton2: ["Ver desglose (PDF)", pdf],
        parr2: ["Cuando pague, suba el comprobante en Mi cuenta. Lo revisamos y le confirmamos por correo."] },
      verificando: { asunto: "Estamos verificando su pago · " + cod, ic: "recibo", titulo: "Estamos verificando su pago", pre: "Recibimos su comprobante. Le avisamos apenas lo confirmemos.",
        parr: ["Hola " + nom + ", recibimos el comprobante de pago de su pedido " + cod + ".", "Lo estamos revisando y le avisamos por correo apenas lo confirmemos, normalmente el mismo día."], boton: ["Ver mi pedido", cuenta] },
      pagado: { asunto: "¡Pago confirmado! Su compra está hecha · " + cod, ic: "sobre", titulo: "¡Pago confirmado, gracias por su compra!", pre: "Confirmamos el pago del pedido " + cod + ". Ya lo estamos preparando.",
        parr: ["Hola " + nom + ", confirmamos el pago de su pedido " + cod + ". ¡Su compra está hecha!", "Ya estamos preparando su pedido y le avisaremos cuando vaya en camino."], items: 1, boton: ["Ver mi pedido", cuenta], boton2: ["Ver desglose (PDF)", pdf] },
      rechazado: { asunto: "No pudimos confirmar su pago · " + cod, ic: "recibo", titulo: "No pudimos confirmar su pago", pre: "Revise el comprobante del pedido " + cod + ".",
        parr: ["Hola " + nom + ", revisamos el comprobante de su pedido " + cod + " pero no pudimos confirmar el pago."], nota: (p.comprobante && p.comprobante.nota) || "Revise los datos y suba el comprobante de nuevo.", pagar: c.datosPago || "", boton: ["Subir otro comprobante", cuenta] },
      listo: { asunto: "Su pedido está listo para salir · " + cod, ic: "recibo", titulo: "Su pedido está listo", pre: "Empacamos su pedido " + cod + " y pronto sale.",
        parr: ["Hola " + nom + ", ya empacamos su pedido " + cod + ". En cuanto lo entreguemos al servicio de envío le mandamos el número de guía."], boton: ["Ver mi pedido", cuenta] },
      enviado: { asunto: "¡Su pedido va en camino! · " + cod, ic: "sobre", titulo: "¡Su pedido va en camino!", pre: "Pedido " + cod + " enviado" + (p.guia ? ", guía " + p.guia : "") + ".",
        parr: ["Hola " + nom + ", su pedido " + cod + " ya salió hacia su dirección."], datos: [["Envío", p.envio || ""], ["Número de guía", p.guia || ""], ["Dirección", [p.direccion, p.distrito, p.canton, p.provincia].filter(Boolean).join(", ")]],
        parr2: [/correos/i.test(p.envio || "") && p.guia ? "Puede rastrearlo en el sitio de Correos de Costa Rica con el número de guía." : ""].filter(Boolean), boton: ["Ver mi pedido", cuenta] },
      entregado: { asunto: "¡Gracias por su compra, " + nom + "!", ic: "sobre", titulo: "¡Gracias por su compra!", pre: "Su pedido " + cod + " fue entregado. ¿Nos cuenta qué le pareció?",
        parr: ["Hola " + nom + ", su pedido " + cod + " fue entregado. Esperamos que lo disfrute mucho.", "¿Nos ayuda con una reseña? Su opinión le sirve a otros clientes para escoger."], boton: ["Dejar una reseña", cuenta],
        nota: "Todos los productos tienen 1 año de garantía. Si algo falla, escríbanos" + (wa ? " por WhatsApp al " + wa : "") + " y le ayudamos." },
      cancelado: { asunto: "Su pedido " + cod + " fue cancelado", ic: "recibo", titulo: "Su pedido fue cancelado", pre: "Cancelamos el pedido " + cod + ".",
        parr: ["Hola " + nom + ", cancelamos su pedido " + cod + (p.autoCancelado ? " porque no recibimos el pago a tiempo y había que liberar los productos." : "."), "Si todavía lo quiere, puede hacer un pedido nuevo en la tienda o escribirnos y con gusto le ayudamos."], boton: ["Ir a la tienda", base] },
    }[tipo];
    if (!T) return false;
    const d = { ...T, eye: "Pedido " + cod, wa, pasos: PASO[p.estado] != null && tipo !== "cancelado" ? PASO[p.estado] : null };
    if (T.items) { d.items = its; d.tot = tots; }
    const txt = "Hola " + nom + ",\r\n\r\n" + [d.titulo, ...(d.parr || [])].join("\r\n\r\n") + (T.items ? "\r\n\r\n" + its.map((x) => "• " + x[0] + " × " + x[1] + ": " + x[2]).join("\r\n") + "\r\nTotal con IVA: " + crcM(tot) : "") +
      (d.datos ? "\r\n\r\n" + d.datos.filter((x) => x[1]).map((x) => x[0] + ": " + x[1]).join("\r\n") : "") + (d.pagar ? "\r\n\r\nCómo pagar:\r\n" + d.pagar : "") + (d.nota ? "\r\n\r\n" + d.nota : "") +
      "\r\n\r\n" + d.boton[0] + ": " + d.boton[1] + "\r\n\r\nPegasus Hyper · " + host + "\r\n";
    return await enviarCorreo(env, host, to, T.asunto, txt, d);
  } catch { return false; }
}
// decide qué correo toca cuando cambia un pedido (no repite el mismo correo)
async function avisarPedido(env, origin, id, antes, despues) {
  const ya = { ...((antes && antes.correos) || {}), ...((despues && despues.correos) || {}) };
  let tipo = null;
  const ca = antes && antes.comprobante, cd = despues.comprobante;
  if (cd && cd.estado === "rechazado" && !(ca && ca.estado === "rechazado" && ca.revisado === cd.revisado)) tipo = "rechazado";
  else if (despues.estado !== (antes && antes.estado) && ["pagado", "listo", "enviado", "entregado", "cancelado"].includes(despues.estado) && !ya[despues.estado]) tipo = despues.estado;
  if (!tipo) return null;
  const ok = await correoPedido(env, origin, id, despues, tipo);
  if (ok && tipo !== "rechazado") { ya[tipo] = Date.now(); await putDoc(env.DB, "pedidos", id, { ...despues, correos: ya }); }
  return ok;
}
// dispositivo de confianza: 30 días sin pedir código; deja de valer si cambia la contraseña
async function dispCookie(env) {
  const exp = Date.now() + 30 * 864e5, v = (await adminPass(env)).ver || 0;
  return `ph_d=${exp}.${v}.${await hmac(env.ADMIN_PASSWORD, "d:" + exp + ":" + v)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${30 * 86400}`;
}
async function dispConfiable(req, env) {
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ph_d=([^;]+)/);
  if (!m) return false;
  const [exp, v, sig] = decodeURIComponent(m[1]).split(".");
  if (!exp || !sig || +exp < Date.now() || String((await adminPass(env)).ver || 0) !== v) return false;
  return safeEqual(sig, await hmac(env.ADMIN_PASSWORD, "d:" + exp + ":" + v));
}
// segundo paso: código de 6 dígitos al correo de la administradora. Devuelve una respuesta si falta el código, o null si ya puede entrar.
async function segundoPaso(env, req, url, b) {
  const c = await getCfg(env.DB);
  if (!correoOn(env) || c.dosPasos === false || (await dispConfiable(req, env))) return null;
  const codigo = String(b.codigo || "").replace(/\D/g, "");
  const o = await getDoc(env.DB, "sistema", "otp");
  if (codigo) {
    if (o && o.exp > Date.now() && (o.n || 0) < 5 && safeEqual(await hmac(env.ADMIN_PASSWORD, "otp:" + codigo), o.h)) {
      await env.DB.prepare("DELETE FROM docs WHERE col='sistema' AND id='otp'").run();
      return null;
    }
    if (o) await putDoc(env.DB, "sistema", "otp", { ...o, n: (o.n || 0) + 1 });
    await new Promise((r) => setTimeout(r, 800));
    return json({ ok: false, paso: "codigo", error: "El código no es correcto o ya venció." }, 401);
  }
  if (!(o && Date.now() - o.creado < 60000 && o.exp > Date.now())) {
    const cod = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
    await putDoc(env.DB, "sistema", "otp", { h: await hmac(env.ADMIN_PASSWORD, "otp:" + cod), exp: Date.now() + 10 * 60000, creado: Date.now(), n: 0 });
    const cf = req.cf || {};
    const lugar = [cf.city, cf.country].filter(Boolean).join(", ");
    const enviado = await correoAdmin(env, url.hostname, "Código para entrar al panel: " + cod,
      "Hola,\r\n\r\nSu código para entrar al panel de Pegasus Hyper es: " + cod + "\r\n\r\nVence en 10 minutos.\r\nIntento desde: " + lugar + " (" + dispDe(req) + ").\r\n\r\nSi no fue usted, alguien conoce su contraseña: cámbiela de inmediato en Ajustes → Seguridad.\r\n",
      { pre: "Su código es " + cod + ". Vence en 10 minutos.", ic: "candado", eye: "Seguridad del panel", titulo: "Su código para entrar", parr: ["Escriba este código en la pantalla de ingreso del panel de Pegasus Hyper."], codigo: cod, codigoNota: "Vence en 10 minutos · sirve una sola vez",
        datos: [["Intento desde", lugar], ["Dispositivo", dispDe(req)], ["Fecha", horaCR()]], nota: "¿No fue usted? Alguien conoce su contraseña. Cámbiela de inmediato en el panel, en Ajustes → Seguridad, y no comparta este código con nadie." });
    if (!enviado) return null; // si el correo no sale, no se deja a la dueña afuera
  }
  return json({ ok: false, paso: "codigo", mensaje: "Le enviamos un código de 6 dígitos a su correo. Escríbalo para entrar." });
}
function dispDe(req) {
  const ua = String(req.headers.get("user-agent") || "");
  const so = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Otro";
  const nav = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Otro";
  return nav + " en " + so;
}
async function registrarAcceso(env, req, url, ok, quien, tipo) {
  const cf = req.cf || {}, disp = dispDe(req);
  const e = { ts: Date.now(), ok: !!ok, tipo: tipo || "admin", quien: normUser(quien).slice(0, 60), ip: ipDe(req), pais: cf.country || "", ciudad: cf.city || "", disp };
  let previos = [];
  if (ok && e.tipo === "admin") previos = (await listCol(env.DB, "accesos")).filter((a) => a.ok && a.tipo === "admin");
  await putDoc(env.DB, "accesos", Date.now().toString(36) + newId().slice(0, 4), e);
  await env.DB.prepare("DELETE FROM docs WHERE col='accesos' AND id NOT IN (SELECT id FROM docs WHERE col='accesos' ORDER BY id DESC LIMIT 300)").run();
  // aviso si la dueña entra desde un país o dispositivo que nunca se había usado
  if (ok && e.tipo === "admin" && previos.length && !previos.some((a) => a.pais === e.pais && a.disp === e.disp)) {
    const lug = [e.ciudad, e.pais].filter(Boolean).join(", ");
    await correoAdmin(env, url.hostname, "Nuevo acceso al panel de Pegasus Hyper",
      "Hola,\r\n\r\nAlguien entró al panel desde un dispositivo o lugar nuevo:\r\n\r\n  " + disp + "\r\n  " + lug + "\r\n  " + horaCR(e.ts) + "\r\n\r\nSi fue usted, no tiene que hacer nada. Si no, cambie su contraseña de inmediato en Ajustes → Seguridad.\r\n",
      { pre: "Entraron al panel desde " + disp + (lug ? " en " + lug : "") + ".", ic: "candado", eye: "Seguridad del panel", titulo: "Nuevo acceso al panel", parr: ["Alguien entró al panel de Pegasus Hyper desde un dispositivo o un lugar que no se había usado antes."],
        datos: [["Dispositivo", disp], ["Lugar", lug], ["Fecha", horaCR(e.ts)]], nota: "Si fue usted, no tiene que hacer nada. Si no, cambie su contraseña de inmediato en Ajustes → Seguridad y use «Cerrar todas las sesiones»." });
  }
}
function respAdmin(body, cookies) {
  const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  cookies.forEach((c) => h.append("set-cookie", c));
  return new Response(JSON.stringify(body), { headers: h });
}
// entrada completa de la administradora: límite, contraseña, código por correo, registro
async function entrarAdmin(env, req, url, correo, b, extra) {
  const L = await limite(env, req, correo);
  if (L.bloqueado) return msjBloqueo(L.bloqueado);
  const sp = await segundoPaso(env, req, url, b);
  if (sp) { if (sp.status === 401) { await fallo(env, L); await registrarAcceso(env, req, url, false, correo, "admin"); } return sp; }
  await exito(env, L);
  await registrarAcceso(env, req, url, true, correo, "admin");
  const cks = [cookie(await makeSession(env), ADMIN_HORAS * 3600)];
  if (b.recordar && correoOn(env)) cks.push(await dispCookie(env));
  return respAdmin({ ok: true, ...(extra || {}) }, cks);
}
// encabezados de seguridad para todas las respuestas
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; upgrade-insecure-requests";
function conSeguridad(r) {
  const h = new Headers(r.headers);
  h.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  h.set("x-frame-options", "DENY");
  h.set("x-content-type-options", "nosniff");
  h.set("referrer-policy", "strict-origin-when-cross-origin");
  h.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
  h.set("cross-origin-opener-policy", "same-origin-allow-popups");
  if ((h.get("content-type") || "").includes("text/html")) h.set("content-security-policy", CSP);
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h });
}

// ---------- customer accounts ----------
const PBKDF2_ITER = 10000;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
async function hashPassword(pw, saltB64) {
  const salt = saltB64 ? Uint8Array.from(atob(saltB64), (c) => c.charCodeAt(0)) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PBKDF2_ITER }, key, 256);
  return { hash: b64(bits), salt: b64(salt) };
}
async function clienteId(usuario) {
  const d = await crypto.subtle.digest("SHA-256", enc.encode("u:" + usuario));
  return "c_" + [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const normUser = (u) => String(u || "").trim().toLowerCase().slice(0, 120);
async function getDoc(db, col, id) {
  const r = await db.prepare("SELECT data FROM docs WHERE col=? AND id=?").bind(col, id).first();
  return r ? JSON.parse(r.data) : null;
}
async function custSession(env, id) {
  const exp = Date.now() + 60 * 864e5;
  return id + "." + exp + "." + (await hmac(env.ADMIN_PASSWORD, "c:" + id + ":" + exp));
}
// buzón de sugerencias y quejas de la tienda (público, con límite por hora)
const SUG_TIPOS = ["Sugerencia", "Queja", "Felicitación", "Otro"];
async function sugerencia(req, env) {
  const b = await req.json().catch(() => ({}));
  if (b.web) return json({ ok: true }); // trampa para robots
  const mensaje = String(b.mensaje || "").trim().slice(0, 1500);
  if (mensaje.length < 5) return json({ error: "Escriba su mensaje." }, 400);
  const ip = req.headers.get("cf-connecting-ip") || "x", hora = new Date().toISOString().slice(0, 13);
  const key = "sug-" + (await hmac("sug", ip + hora)).slice(0, 16);
  const cnt = (await getDoc(env.DB, "limites", key)) || { n: 0 };
  if (cnt.n >= 5) return json({ error: "Recibimos varios mensajes desde su conexión. Intente de nuevo en una hora." }, 429);
  await putDoc(env.DB, "limites", key, { n: cnt.n + 1, hora });
  const cli = await currentCustomer(req, env);
  const tipo = SUG_TIPOS.includes(b.tipo) ? b.tipo : "Sugerencia";
  const id = newId();
  await putDoc(env.DB, "sugerencias", id, { ts: Date.now(), fecha: new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10), tipo, mensaje,
    nombre: String(b.nombre || (cli && cli.nombre) || "").trim().slice(0, 100), contacto: String(b.contacto || (cli && (cli.correo || cli.usuario || cli.telefono)) || "").trim().slice(0, 120),
    pedido: String(b.pedido || "").trim().slice(0, 30), quiereRespuesta: !!b.quiereRespuesta, clienteId: cli ? cli.id : "", estado: "nueva", nota: "" });
  return json({ ok: true });
}
async function currentCustomer(req, env) {
  if (!env.ADMIN_PASSWORD) return null;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ph_c=([^;]+)/);
  if (!m) return null;
  const [id, exp, sig] = decodeURIComponent(m[1]).split(".");
  if (!id || !exp || !sig || +exp < Date.now()) return null;
  if (!safeEqual(sig, await hmac(env.ADMIN_PASSWORD, "c:" + id + ":" + exp))) return null;
  const c = await getDoc(env.DB, "clientes", id);
  return c ? { id, ...c } : null;
}
const custCookie = (v, maxAge) => `ph_c=${v}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
// confirmación del correo del cliente: enlace firmado que vence en 7 días
async function linkVerif(env, origin, id) {
  const exp = Date.now() + 7 * 864e5;
  return origin + "/api/cuenta/verificar?i=" + encodeURIComponent(id) + "&e=" + exp + "&s=" + (await hmac(env.ADMIN_PASSWORD, "v:" + id + ":" + exp));
}
async function correoVerif(env, url, id, c) {
  const link = await linkVerif(env, url.origin.replace("://www.", "://"), id);
  const nom = String(c.nombre || "").split(" ")[0];
  return enviarCorreo(env, url.hostname, c.usuario, "Confirme su cuenta en Pegasus Hyper",
    "Hola " + nom + ",\r\n\r\nGracias por crear su cuenta en Pegasus Hyper.\r\n\r\nPara confirmar que este es su correo, abra este enlace:\r\n\r\n" + link + "\r\n\r\nEl enlace vence en 7 días. Si usted no creó esta cuenta, ignore este mensaje.\r\n\r\nPegasus Hyper · pegasushyper.com\r\n",
    { pre: "Confirme su correo para empezar a comprar.", ic: "sobre", eye: "Su cuenta", titulo: "¡Hola" + (nom ? ", " + nom : "") + "!", parr: ["Gracias por crear su cuenta en Pegasus Hyper.", "Confirme que este es su correo para poder hacer pedidos, subir comprobantes de pago y ver el estado de sus compras."],
      boton: ["Confirmar mi correo", link], parr2: ["Si el botón no funciona, copie y pegue este enlace en el navegador: " + link], nota: "El enlace vence en 7 días. Si usted no creó esta cuenta, ignore este mensaje." });
}
// enlace firmado al PDF del desglose de un pedido (se manda por WhatsApp y está en la cuenta del cliente)
async function linkPDF(env, origin, id) { return origin.replace("://www.", "://") + "/api/pedido.pdf?i=" + encodeURIComponent(id) + "&s=" + (await hmac(env.ADMIN_PASSWORD, "pdf:" + id)).slice(0, 32); }
async function respPDF(env, p, inline) {
  const cfg = await getCfg(env.DB), cli = p.clienteId ? await getDoc(env.DB, "clientes", p.clienteId) : null;
  const bytes = await pedidoPDF(p, cfg, cli || {});
  return new Response(bytes, { headers: { "content-type": "application/pdf", "content-disposition": (inline ? "inline" : "attachment") + '; filename="Pedido-' + String(p.codigo || "").replace(/[^\w-]/g, "") + '.pdf"', "cache-control": "private, no-store", "x-robots-tag": "noindex" } });
}
// cédula de Costa Rica: física 9 dígitos, jurídica 10, DIMEX 11 o 12
const cedNorm = (v) => String(v ?? "").replace(/\D/g, "").slice(0, 12);
const cedOk = (v) => [9, 10, 11, 12].includes(cedNorm(v).length);
const CED_ERR = "Escriba su cédula: física de 9 dígitos (ej. 1-2345-6789), jurídica de 10 o DIMEX de 11 o 12.";
const publicCustomer = (c) => ({ usuario: c.usuario, verificado: !!c.verificado, verifPend: !c.verificado && !!c.verifEnviado, cedula: c.cedula || "", nombre: c.nombre || "", telefono: c.telefono || "", direccion: c.direccion || "", codigoPostal: c.codigoPostal || "", provincia: c.provincia || "", canton: c.canton || "", distrito: c.distrito || "" });
// código postal de Costa Rica: 5 dígitos
const cpDe = (v) => String(v ?? "").replace(/\D/g, "").slice(0, 5);
const cpOk = (v) => !!LUGAR[cpDe(v)];
const lugarDe = (v) => ({ codigoPostal: cpDe(v), ...LUGAR[cpDe(v)] });

async function cuenta(req, env, path) {
  const db = env.DB, url = new URL(req.url);
  if (!env.ADMIN_PASSWORD) return json({ error: "La tienda todavía no está configurada" }, 503);
  let b = {};
  if (req.method !== "GET") { try { b = await req.json(); } catch {} }
  const s = (v, n) => String(v ?? "").trim().slice(0, n);
  if (path === "/api/cuenta/registro" && req.method === "POST") {
    const usuario = normUser(b.usuario);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(usuario)) return json({ error: "Escriba un correo válido como usuario." }, 400);
    if (String(b.password || "").length < 8) return json({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
    if (!s(b.nombre, 120)) return json({ error: "Escriba su nombre." }, 400);
    if (!cedOk(b.cedula)) return json({ error: CED_ERR }, 400);
    if (!cpOk(b.codigoPostal)) return json({ error: "Escoja su provincia, cantón y distrito." }, 400);
    if (!s(b.direccion, 400)) return json({ error: "Escriba su dirección exacta." }, 400);
    if (!b.acepta) return json({ error: "Debe aceptar el uso de sus datos para crear la cuenta." }, 400);
    const id = await clienteId(usuario);
    if (await getDoc(db, "clientes", id)) return json({ error: "Ya existe una cuenta con ese correo. Inicie sesión." }, 409);
    const { hash, salt } = await hashPassword(String(b.password));
    const now = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
    const c = { usuario, nombre: s(b.nombre, 120), cedula: cedNorm(b.cedula), telefono: s(b.telefono, 40), direccion: s(b.direccion, 400), ...lugarDe(b.codigoPostal), hash, salt, creado: now, acepta: now };
    if (await correoVerif(env, new URL(req.url), id, c)) c.verifEnviado = Date.now();
    await putDoc(db, "clientes", id, c);
    return json({ ok: true, cliente: publicCustomer(c) }, 200, { "set-cookie": custCookie(await custSession(env, id), 60 * 86400) });
  }
  if (path === "/api/cuenta/login" && req.method === "POST") {
    const usuario = normUser(b.usuario);
    const L = await limite(env, req, usuario);
    if (L.bloqueado) return msjBloqueo(L.bloqueado);
    // the store owner signs in from the same window with the admin user and the ADMIN_PASSWORD secret
    // la dueña entra con su correo de administradora y su contraseña, desde la misma ventana
    if (await esAdminLogin(env, usuario, b.password)) return await entrarAdmin(env, req, url, usuario, b, { admin: true });
    // los empleados entran desde la misma ventana y van a su panel
    const ckE = await loginEmpleado(env, usuario, b.password);
    if (ckE) { await exito(env, L); await registrarAcceso(env, req, url, true, usuario, "equipo"); return json({ ok: true, equipo: true }, 200, { "set-cookie": ckE }); }
    const id = await clienteId(usuario);
    const c = await getDoc(db, "clientes", id);
    const ok = c && safeEqual((await hashPassword(String(b.password || ""), c.salt)).hash, c.hash);
    if (!ok) { await fallo(env, L); if (!c && (await adminCorreos(env)).has(usuario)) await registrarAcceso(env, req, url, false, usuario, "admin"); await new Promise((r) => setTimeout(r, 1000)); return json({ error: "Correo o contraseña incorrectos." }, 401); }
    await exito(env, L);
    return json({ ok: true, cliente: publicCustomer(c) }, 200, { "set-cookie": custCookie(await custSession(env, id), 60 * 86400) });
  }
  if (path === "/api/cuenta/logout") return json({ ok: true }, 200, { "set-cookie": custCookie("", 0) });
  const c = await currentCustomer(req, env);
  if (!c) return json({ error: "Inicie sesión" }, 401);
  if (path === "/api/cuenta" && req.method === "GET") {
    const origin = new URL(req.url).origin;
    const pedidos = (await Promise.all((await listCol(db, "pedidos")).filter((p) => p.clienteId === c.id).map(async (p) => ({ ...p, _pdf: await linkPDF(env, origin, p.id) }))))
      .map((p) => ({ pdf: p._pdf, codigo: p.codigo, fecha: p.fecha, estado: p.estado, items: (p.items || []).map((i) => ({ productoId: i.productoId || "", nombre: i.nombre, cantidad: i.cantidad, precio: i.precio })), envio: p.envio, envioCosto: p.envioCosto, pago: p.pago || "", guia: p.guia || "", comprobante: p.comprobante ? { ts: p.comprobante.ts, estado: p.comprobante.estado, nota: p.comprobante.nota || "" } : null }))
      .sort((a, b) => String(b.fecha + b.codigo).localeCompare(String(a.fecha + a.codigo)));
    const resenas = (await listCol(db, "resenas")).filter((r) => r.clienteId === c.id).map((r) => ({ productoId: r.productoId, estrellas: r.estrellas, texto: r.texto, estado: r.estado }));
    return json({ cliente: publicCustomer(c), pedidos, resenas });
  }
  if (path === "/api/cuenta/reenviar" && req.method === "POST") {
    if (c.verificado) return json({ ok: true, ya: true });
    const L = await limite(env, req, "verif-" + c.id);
    if (L.bloqueado) return msjBloqueo(L.bloqueado);
    await fallo(env, L);
    const { id, ...rest } = c;
    if (!(await correoVerif(env, new URL(req.url), id, rest))) return json({ error: "No pudimos enviar el correo en este momento. Intente más tarde." }, 503);
    await putDoc(db, "clientes", id, { ...rest, verifEnviado: Date.now() });
    return json({ ok: true });
  }
  // cambiar el correo (que es el usuario): pide la contraseña actual y mueve todo lo del cliente a la cuenta nueva
  if (path === "/api/cuenta/correo" && req.method === "POST") {
    const nuevo = normUser(b.correo);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevo)) return json({ error: "Escriba un correo válido." }, 400);
    if (nuevo === c.usuario) return json({ error: "Ese ya es su correo." }, 400);
    const L = await limite(env, req, "correo-" + c.id);
    if (L.bloqueado) return msjBloqueo(L.bloqueado);
    if (!safeEqual((await hashPassword(String(b.password || ""), c.salt)).hash, c.hash)) { await fallo(env, L); return json({ error: "La contraseña no es correcta." }, 401); }
    if ((await adminCorreos(env)).has(nuevo)) return json({ error: "Ese correo no se puede usar." }, 400);
    const nid = await clienteId(nuevo);
    if (await getDoc(db, "clientes", nid)) return json({ error: "Ya existe una cuenta con ese correo." }, 409);
    const { id: viejo, ...rest } = c;
    const nc = { ...rest, usuario: nuevo, verificado: "" };
    delete nc.verifEnviado;
    if (await correoVerif(env, new URL(req.url), nid, nc)) nc.verifEnviado = Date.now();
    await putDoc(db, "clientes", nid, nc);
    for (const p of (await listCol(db, "pedidos")).filter((p) => p.clienteId === viejo)) {
      const { id, _u, ...d } = p;
      await putDoc(db, "pedidos", id, { ...d, clienteId: nid, clienteUsuario: nuevo, ...(d.correo === c.usuario || !d.correo ? { correo: nuevo } : {}) });
    }
    for (const r of (await listCol(db, "resenas")).filter((r) => r.clienteId === viejo)) {
      const { id, _u, ...d } = r;
      await putDoc(db, "resenas", "r-" + nid + "-" + d.productoId, { ...d, clienteId: nid });
      await db.prepare("DELETE FROM docs WHERE col='resenas' AND id=?").bind(id).run();
    }
    for (const col of ["comprobantes", "sugerencias"]) for (const x of (await listCol(db, col)).filter((x) => x.clienteId === viejo)) { const { id, _u, ...d } = x; await putDoc(db, col, id, { ...d, clienteId: nid }); }
    await db.prepare("DELETE FROM docs WHERE col='clientes' AND id=?").bind(viejo).run();
    return json({ ok: true, cliente: publicCustomer(nc) }, 200, { "set-cookie": custCookie(await custSession(env, nid), 60 * 86400) });
  }
  // reseñas: solo de productos que el cliente compró y ya recibió; una por producto (la puede editar)
  if (path === "/api/cuenta/resena" && req.method === "POST") {
    const pid = String(b.productoId || ""), est = Math.round(Number(b.estrellas));
    if (!(est >= 1 && est <= 5)) return json({ error: "Escoja de 1 a 5 estrellas." }, 400);
    const texto = s(b.texto, 600);
    const peds = (await listCol(db, "pedidos")).filter((p) => p.clienteId === c.id && p.estado === "entregado" && (p.items || []).some((i) => i.productoId === pid));
    if (!pid || !peds.length) return json({ error: "Puede calificar un producto cuando ya le haya llegado." }, 400);
    const L = await limite(env, req, "res-" + c.id);
    if (L.bloqueado) return msjBloqueo(L.bloqueado);
    await fallo(env, L);
    const it = peds[0].items.find((i) => i.productoId === pid), id = "r-" + c.id + "-" + pid;
    const prev = await getDoc(db, "resenas", id);
    const partes = String(c.nombre || "Cliente").trim().split(/\s+/), nom = partes[0] + (partes[1] ? " " + partes[1].charAt(0).toUpperCase() + "." : "");
    await putDoc(db, "resenas", id, { productoId: pid, producto: it ? it.nombre : "", clienteId: c.id, nombre: nom, provincia: c.provincia || "", estrellas: est, texto, fecha: crDate(), pedido: peds[0].codigo, estado: "pendiente", respuesta: prev ? prev.respuesta || "" : "" });
    return json({ ok: true });
  }
  // el cliente sube el comprobante de pago de un pedido suyo (foto o PDF)
  if (path === "/api/cuenta/comprobante" && req.method === "POST") {
    const ped = (await listCol(db, "pedidos")).find((p) => p.clienteId === c.id && p.codigo === String(b.codigo || ""));
    if (!ped) return json({ error: "No encontramos ese pedido en su cuenta." }, 404);
    if (ped.estado !== "nuevo") return json({ error: "Este pedido ya no necesita comprobante." }, 400);
    if (ped.comprobante && ped.comprobante.estado === "verificado") return json({ error: "El pago de este pedido ya fue verificado." }, 400);
    const a = String(b.archivo || "");
    const m = a.match(/^data:(image\/(?:jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/);
    if (!m) return json({ error: "Suba una foto (JPG o PNG) o un PDF del comprobante." }, 400);
    if (a.length > 1400000) return json({ error: "El archivo es muy pesado. Suba una foto o un PDF de menos de 1 MB." }, 400);
    const L = await limite(env, req, "comp-" + c.id);
    if (L.bloqueado) return msjBloqueo(L.bloqueado);
    await fallo(env, L); // cuenta cada subida: máximo 5 cada 15 minutos
    const ts = Date.now();
    await putDoc(db, "comprobantes", ped.id, { pedidoId: ped.id, codigo: ped.codigo, clienteId: c.id, ts, tipo: m[1], nombre: s(b.nombre, 120), archivo: a });
    await putDoc(db, "pedidos", ped.id, { ...ped, comprobante: { ts, estado: "pendiente", tipo: m[1] } });
    await correoPedido(env, new URL(req.url).origin, ped.id, { ...ped, comprobante: { ts, estado: "pendiente" } }, "verificando");
    { const hst = new URL(req.url).hostname;
    await correoAdmin(env, hst, "Comprobante de pago: pedido " + ped.codigo,
      "Hola,\r\n\r\n" + (c.nombre || "Un cliente") + " subió el comprobante de pago del pedido " + ped.codigo + ".\r\n\r\nRevíselo en el panel: Pedidos → " + ped.codigo + " → Ver comprobante.\r\n",
      { pre: (c.nombre || "Un cliente") + " subió el comprobante del pedido " + ped.codigo + ".", ic: "recibo", eye: "Pedidos", titulo: "Nuevo comprobante de pago", parr: [(c.nombre || "Un cliente") + " subió el comprobante de pago de su pedido. Revíselo y, si todo está bien, márquelo como verificado para preparar el envío."],
        datos: [["Pedido", ped.codigo], ["Cliente", c.nombre || ""], ["Total", ped.total ? "₡" + Math.round(ped.total).toLocaleString("es-CR") : ""], ["Recibido", horaCR(ts)]], boton: ["Revisar en el panel", "https://" + hst.replace(/^www\./, "") + "/admin/#pedidos"] }); }
    return json({ ok: true, comprobante: { ts, estado: "pendiente" } });
  }
  if (path === "/api/cuenta" && req.method === "PUT") {
    const { id, ...rest } = c;
    if (!cpOk(b.codigoPostal)) return json({ error: "Escoja su provincia, cantón y distrito." }, 400);
    if (!s(b.direccion, 400)) return json({ error: "Escriba su dirección exacta." }, 400);
    if (!cedOk(b.cedula)) return json({ error: CED_ERR }, 400);
    const upd = { ...rest, nombre: s(b.nombre, 120) || rest.nombre, cedula: cedNorm(b.cedula), telefono: s(b.telefono, 40), direccion: s(b.direccion, 400), ...lugarDe(b.codigoPostal) };
    if (b.password) {
      if (String(b.password).length < 8) return json({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
      Object.assign(upd, await hashPassword(String(b.password)));
    }
    await putDoc(db, "clientes", id, upd);
    return json({ ok: true, cliente: publicCustomer(upd) });
  }
  if (path === "/api/cuenta" && req.method === "DELETE") {
    await db.prepare("DELETE FROM docs WHERE col='clientes' AND id=?").bind(c.id).run();
    return json({ ok: true }, 200, { "set-cookie": custCookie("", 0) });
  }
  return json({ error: "Ruta no encontrada" }, 404);
}

// ---------- handlers ----------
async function catalog(env) {
  const c = await getCfg(env.DB);
  const vendidos = {};
  if (c.autoAgotado !== false) for (const v of await listCol(env.DB, "ventas")) vendidos[v.productoId] = (vendidos[v.productoId] || 0) + num(v.cantidad);
  // a product whose stock is tracked shows as sold out on its own when the stock runs out
  const sinStock = (p) => c.autoAgotado !== false && num(p.stockInicial) + num(p.entradas) > 0 && num(p.stockInicial) + num(p.entradas) - (vendidos[p.id] || 0) <= 0;
  const vis = (await listCol(env.DB, "productos")).filter((p) => p.nombre && p.visible !== false && !noApto(p));
  const pc = preciosCoherentes(vis, c);
  const prods = vis
    .map((p) => ({ id: p.id, nombre: p.nombre, modelo: p.modelo || "", marca: p.marca || "", ...(Array.isArray(p.conexiones) ? { conexiones: p.conexiones.slice(0, 8).map(String) } : {}), categoria: p.categoria || "", descripcion: p.descripcion || "", foto: fotoUrl(p), precio: pc[p.id], agotado: !!p.agotado || sinStock(p), tam: tamDe(p) }))
    .sort((a, b) => (a.categoria + a.nombre).localeCompare(b.categoria + b.nombre, "es"));
  const store = { nombre: c.nombre, whatsapp: c.whatsapp, prefijo: c.prefijo || "PH", envios: c.envios, pagos: c.pagos, tams: c.tams || null, datosPago: String(c.datosPago || "").slice(0, 600), tema: TEMAS_OK.includes(c.tema) ? c.tema : "auto" };
  return json({ store, productos: prods }, 200, { "cache-control": "public, max-age=30" });
}

async function createOrder(req, env) {
  let b;
  try { b = await req.json(); } catch { return json({ error: "Pedido inválido" }, 400); }
  const s = (v, n) => String(v ?? "").trim().slice(0, n);
  const items = Array.isArray(b.items) ? b.items.slice(0, 30) : [];
  if (!items.length) return json({ error: "El pedido está vacío" }, 400);
  if (!s(b.cliente, 120) || !s(b.telefono, 40)) return json({ error: "Faltan nombre o teléfono" }, 400);
  const c = await getCfg(env.DB);
  const prods = await listCol(env.DB, "productos");
  const pc = preciosCoherentes(prods.filter((p) => p.nombre && p.visible !== false && !noApto(p)), c);
  const lines = [];
  for (const it of items) {
    const p = prods.find((x) => x.id === String(it.id));
    const q = Math.max(1, Math.min(50, Math.floor(num(it.cantidad))));
    if (!p || p.visible === false || noApto(p)) return json({ error: "Un producto del pedido ya no está disponible. Recargue la página." }, 409);
    lines.push({ productoId: p.id, nombre: p.nombre, cantidad: q, precio: pc[p.id] ?? precioDe(p, c), kg: kgTam(tamDe(p), c.tams) });
  }
  const env0 = (c.envios || []).find((e) => e.n === b.envio) || (c.envios || [])[0] || { n: "", c: 0 };
  const pago = (c.pagos || []).includes(b.pago) ? b.pago : (c.pagos || [""])[0];
  const codigo = /^[A-Z]{1,5}-\d{4}-\d{3}$/.test(String(b.codigo || "")) ? b.codigo : (c.prefijo || "PH") + "-" + Date.now().toString().slice(-7);
  const cli = await currentCustomer(req, env);
  // solo compran clientes registrados
  if (!cli) return json({ error: "Para comprar debe ingresar o crear su cuenta.", cuenta: true }, 401);
  const codigoPostal = cpDe(b.codigoPostal || cli.codigoPostal);
  if (!cpOk(codigoPostal)) return json({ error: "Escoja la provincia, el cantón y el distrito de entrega." }, 400);
  const direccion = s(b.direccion, 400) || s(cli.direccion, 400);
  if (!direccion) return json({ error: "Escriba la dirección exacta de entrega." }, 400);
  if (cli.verifEnviado && !cli.verificado) return json({ error: "Confirme su correo antes de comprar: le enviamos un enlace a " + cli.usuario + ". Si no lo ve, revise la carpeta de spam o pida otro desde Mi cuenta.", cuenta: true }, 403);
  const cedula = cedOk(b.cedula) ? cedNorm(b.cedula) : cli.cedula || "";
  if (!cedOk(cedula)) return json({ error: CED_ERR }, 400);
  if (!cli.cedula) { const { id, ...rest } = cli; await putDoc(env.DB, "clientes", cli.id, { ...rest, cedula }); }
  const now = new Date(Date.now() - 6 * 3600e3); // Costa Rica (UTC-6)
  const pedido = {
    codigo, fecha: now.toISOString().slice(0, 10), estado: "nuevo", canal: "Catálogo",
    cliente: s(b.cliente, 120), telefono: s(b.telefono, 40), direccion, ...lugarDe(codigoPostal), notas: s(b.notas, 400),
    correo: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s(b.correo, 120)) ? s(b.correo, 120).toLowerCase() : (cli ? cli.usuario : ""),
    cedula, facturaNombre: s(b.facturaNombre, 120),
    envio: env0.n, envioCosto: costoEnvio(env0, lines.reduce((a, l) => a + l.cantidad * l.kg, 0)), pesoKg: Math.round(lines.reduce((a, l) => a + l.cantidad * l.kg, 0) * 10) / 10, pago, items: lines, origen: "web",
    ...(cli ? { clienteId: cli.id, clienteUsuario: cli.usuario } : {}),
  };
  const pid = newId();
  await putDoc(env.DB, "pedidos", pid, pedido);
  const total = lines.reduce((a, l) => a + l.cantidad * l.precio, 0) + pedido.envioCosto;
  const org = new URL(req.url).origin;
  if (await correoPedido(env, org, pid, pedido, "recibido")) await putDoc(env.DB, "pedidos", pid, { ...pedido, correos: { recibido: Date.now() } });
  await correoAdmin(env, new URL(req.url).hostname, "Nuevo pedido " + codigo + " · " + crcM(total),
    "Hola,\r\n\r\nEntró el pedido " + codigo + " de " + pedido.cliente + " por " + crcM(total) + ".\r\n\r\nRevíselo en el panel: Pedidos.\r\n",
    { ic: "recibo", eye: "Pedidos", titulo: "Nuevo pedido " + codigo, pre: pedido.cliente + " hizo un pedido por " + crcM(total) + ".", parr: [pedido.cliente + " hizo un pedido en la tienda. Queda pendiente de pago."],
      items: lines.map((x) => [x.nombre, x.cantidad, crcM(x.cantidad * x.precio)]), tot: [["Envío" + (pedido.envio ? " (" + pedido.envio + ")" : ""), pedido.envioCosto ? crcM(pedido.envioCosto) : "Gratis"], ["Total", crcM(total), 1]],
      datos: [["Cliente", pedido.cliente], ["Teléfono", pedido.telefono], ["Entrega", [pedido.distrito, pedido.canton, pedido.provincia].filter(Boolean).join(", ")], ["Pago", pedido.pago]], boton: ["Ver en el panel", org.replace("://www.", "://") + "/admin/#pedidos"] });
  return json({ ok: true, codigo, total, pdf: await linkPDF(env, new URL(req.url).origin, pid) });
}

async function foto(env, id) {
  const r = await env.DB.prepare("SELECT data FROM docs WHERE col='fotos' AND id=?").bind(id).first();
  if (!r) return new Response("No encontrada", { status: 404 });
  const { img } = JSON.parse(r.data);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(img || "");
  if (!m) return new Response("No encontrada", { status: 404 });
  const bin = Uint8Array.from(atob(m[2]), (ch) => ch.charCodeAt(0));
  return new Response(bin, { headers: { "content-type": m[1], "cache-control": "public, max-age=31536000, immutable" } });
}

/* ---------- visit log ---------- */
const TIPOS = new Set(["visita", "producto", "carrito", "busqueda", "categoria", "pedido", "whatsapp", "instagram", "registro", "login", "favorito"]);
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp\/|headless|lighthouse|python|curl|wget|httpclient|monitor/i;
const RECENT = new Map();
async function evento(req, env) {
  const done = new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
  const ua = req.headers.get("user-agent") || "";
  if (!ua || BOTS.test(ua)) return done;
  if (await isAdmin(req, env)) return done; // the owner's own visits are not counted
  let b; try { b = JSON.parse((await req.text()).slice(0, 4000)); } catch { return done; }
  const tipo = String(b.t || "");
  const vid = String(b.v || "").replace(/[^\w]/g, "").slice(0, 24);
  if (!TIPOS.has(tipo) || vid.length < 8) return done;
  // simple flood guard per visitor and isolate
  const now = Date.now(), k = vid + ":" + Math.floor(now / 60000), c = (RECENT.get(k) || 0) + 1;
  RECENT.set(k, c); if (RECENT.size > 5000) RECENT.clear();
  if (c > 60) return done;
  const s = (x, n) => (x == null || x === "" ? null : String(x).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n) || null);
  const cf = req.cf || {};
  const disp = /ipad|tablet/i.test(ua) ? "Tablet" : /mobi|android|iphone/i.test(ua) ? "Celular" : "Computadora";
  const so = /iphone|ipad|ipod/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac os/i.test(ua) ? "Mac" : /linux|cros/i.test(ua) ? "Linux" : "Otro";
  const nav = /edg\//i.test(ua) ? "Edge" : /samsungbrowser/i.test(ua) ? "Samsung" : /fban|fbav|instagram/i.test(ua) ? (/instagram/i.test(ua) ? "Instagram" : "Facebook") : /chrome|crios/i.test(ua) ? "Chrome" : /firefox|fxios/i.test(ua) ? "Firefox" : /safari/i.test(ua) ? "Safari" : "Otro";
  const cust = await currentCustomer(req, env);
  const monto = Math.max(0, Math.min(1e9, Math.round(num(b.m)))) || null;
  await env.DB.prepare("INSERT INTO eventos (ts,vid,sid,tipo,prod,q,ref,monto,disp,so,nav,pais,region,ciudad,cid) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(now, vid, s(String(b.s || "").replace(/[^\w]/g, ""), 24), tipo, s(b.p, 400), s(b.q, 80), s(b.r, 80), monto, disp, so, nav,
      s(cf.country, 4), s(cf.region, 60), s(cf.city, 60), cust ? cust.id : null).run();
  if (Math.random() < 0.01) await env.DB.prepare("DELETE FROM eventos WHERE ts < ?").bind(now - 400 * 864e5).run();
  return done;
}
const EV_COLS = ["ts", "vid", "sid", "tipo", "prod", "q", "ref", "monto", "disp", "so", "nav", "pais", "region", "ciudad", "cid"];
// Busca en el catálogo CABYS oficial de Hacienda (api.hacienda.go.cr) para asignar códigos a los productos
async function cabys(url) {
  const q = String(url.searchParams.get("q") || "").trim().slice(0, 80);
  if (q.length < 3) return json({ resultados: [] });
  const u = /^\d{13}$/.test(q) ? "https://api.hacienda.go.cr/fe/cabys?codigo=" + q : "https://api.hacienda.go.cr/fe/cabys?top=25&q=" + encodeURIComponent(q);
  try {
    const r = await fetch(u, { headers: { accept: "application/json" }, cf: { cacheTtl: 86400 } });
    if (!r.ok) return json({ error: "Hacienda no respondió (" + r.status + "). Intente de nuevo en un rato." }, 502);
    const d = await r.json();
    const arr = Array.isArray(d) ? d : (d.cabys || []);
    return json({ resultados: arr.slice(0, 25).map((x) => ({ codigo: String(x.codigo || ""), descripcion: String(x.descripcion || ""), impuesto: Number(x.impuesto ?? 13) })) });
  } catch { return json({ error: "No se pudo consultar el catálogo de Hacienda. Intente de nuevo." }, 502); }
}

async function eventosAdmin(env, url) {
  const dias = Math.max(1, Math.min(400, parseInt(url.searchParams.get("dias") || "30", 10) || 30));
  const desde = Date.now() - dias * 864e5;
  const rs = await env.DB.prepare(`SELECT ${EV_COLS.join(",")} FROM eventos WHERE ts >= ? ORDER BY ts DESC LIMIT 60000`).bind(desde).all();
  return json({ cols: EV_COLS, rows: (rs.results || []).map((r) => EV_COLS.map((c) => r[c])), desde, dias });
}

const ADJ_MAX = 8 * 1024 * 1024, ADJ_PARTE = 700000;
async function admin(req, env, path) {
  const db = env.DB;
  if (path === "/api/admin/all" && req.method === "GET") {
    const out = { cfg: await getCfg(db) };
    for (const c of ["productos", "ventas", "campanas", "gastos", "pedidos", "seguimientos", "proveedores", "ingresos", "personal", "planillas", "recordatorios", "sugerencias", "resenas"]) out[c] = await listCol(db, c);
    // una sola vez: agregar a la lista de gastos fijos los cobros que la dueña pidió tomar en cuenta
    const cf = await getDoc(db, "tienda", "config");
    if (cf && Array.isArray(cf.fijosLista) && !cf.migFijos2) {
      const tiene = (re) => cf.fijosLista.some((x) => re.test(String(x.n || "")));
      const add = [];
      if (!tiene(/workspace|gmail|correo/i)) add.push({ n: "Google Workspace, correo del negocio (USD 15 al mes)", c: 6900 });
      if (!tiene(/dominio/i)) add.push({ n: "Dominio pegasushyper.com (USD 12 al año)", c: 455 });
      else cf.fijosLista = cf.fijosLista.map((x) => (/dominio/i.test(x.n) && !(num(x.c) > 0) ? { ...x, c: 455 } : x));
      if (!tiene(/claude/i)) add.push({ n: "Claude Pro (USD 20 al mes + IVA)", c: 10300 });
      if (!tiene(/electric|luz/i)) add.push({ n: "Electricidad (solo uso de la PC)", c: 3300 });
      cf.fijosLista = add.concat(cf.fijosLista); cf.migFijos2 = true;
      // si ya tenía meta de ventas, el porcentaje de gastos fijos se recalcula con la lista nueva
      if (num(cf.ventasMes) > 0) cf.fijos = Math.round((cf.fijosLista.filter(aplicaFijo).reduce((s, x) => s + num(x.c), 0) / num(cf.ventasMes)) * 1000) / 1000;
      await putDoc(db, "tienda", "config", cf);
      out.cfg = { ...out.cfg, fijosLista: cf.fijosLista, fijos: cf.fijos, migFijos2: true };
    }
    // electricidad: solo el uso de la PC (unos 36 kWh al mes a ₡90 el kWh)
    const cf3 = await getDoc(db, "tienda", "config");
    if (cf3 && Array.isArray(cf3.fijosLista) && !cf3.migFijos3) {
      cf3.fijosLista = cf3.fijosLista.map((x) => (/electric|luz/i.test(String(x.n || "")) && !(num(x.c) > 0) ? { n: "Electricidad (solo uso de la PC)", c: 3300 } : x));
      if (num(cf3.ventasMes) > 0) cf3.fijos = Math.round((cf3.fijosLista.filter(aplicaFijo).reduce((s, x) => s + num(x.c), 0) / num(cf3.ventasMes)) * 1000) / 1000;
      cf3.migFijos3 = true;
      await putDoc(db, "tienda", "config", cf3);
      out.cfg = { ...out.cfg, fijosLista: cf3.fijosLista, fijos: cf3.fijos, migFijos3: true };
    }
    out.auto = await getDoc(db, "sistema", "auto");
    out.correoActivo = !!env.CORREO || gmailListo(env); out.correoGmail = gmailListo(env);
    out.clientes = (await listCol(db, "clientes")).map(({ hash, salt, ...c }) => c);
    return json(out);
  }
  if (path === "/api/admin/config" && req.method === "PUT") {
    const data = await req.json();
    await putDoc(db, "tienda", "config", { ...DEFAULT_CFG, ...data });
    return json({ ok: true });
  }
  if (path === "/api/admin/import" && req.method === "POST") {
    const data = await req.json();
    let n = 0;
    if (data.cfg) { await putDoc(db, "tienda", "config", { ...DEFAULT_CFG, ...data.cfg }); n++; }
    const now = Date.now();
    for (const c of COLS.filter((x) => x !== "clientes")) {
      const list = Array.isArray(data[c]) ? data[c] : [];
      for (let i = 0; i < list.length; i += 40) {
        const chunk = list.slice(i, i + 40).map((d) => { const { id, _u, ...rest } = d; return [String(id || newId()), rest]; });
        // merge mode only adds or updates the fields sent, keeping prices, photos and stock already saved
        let prevMap = {};
        if (data.merge && chunk.length) {
          const rs = await db.prepare(`SELECT id,data FROM docs WHERE col=? AND id IN (${chunk.map(() => "?").join(",")})`).bind(c, ...chunk.map((x) => x[0])).all();
          for (const r of rs.results || []) prevMap[r.id] = JSON.parse(r.data);
        }
        const stmts = [];
        for (const [key, rest] of chunk) {
          const prev = prevMap[key];
          if (data.merge && !prev) continue;
          stmts.push(db.prepare("INSERT INTO docs (col,id,data,updated) VALUES (?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, updated=excluded.updated").bind(c, key, JSON.stringify(prev ? { ...prev, ...rest } : rest), now));
        }
        if (stmts.length) { await db.batch(stmts); n += stmts.length; }
      }
    }
    // remove products that left the catalog, and hide ones kept only for the record
    const borrar = (Array.isArray(data.borrar) ? data.borrar : []).map(String).slice(0, 400);
    for (let i = 0; i < borrar.length; i += 40) {
      const ids = borrar.slice(i, i + 40);
      await db.batch(ids.flatMap((id) => [db.prepare("DELETE FROM docs WHERE col='productos' AND id=?").bind(id), db.prepare("DELETE FROM docs WHERE col='fotos' AND id=?").bind(id)]));
      n += ids.length;
    }
    const ocultar = (Array.isArray(data.ocultar) ? data.ocultar : []).map(String).slice(0, 400);
    for (let i = 0; i < ocultar.length; i += 40) {
      const ids = ocultar.slice(i, i + 40);
      const rs = await db.prepare(`SELECT id,data FROM docs WHERE col='productos' AND id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
      const st = (rs.results || []).map((r) => db.prepare("UPDATE docs SET data=?, updated=? WHERE col='productos' AND id=?").bind(JSON.stringify({ ...JSON.parse(r.data), visible: false }), now, r.id));
      if (st.length) { await db.batch(st); n += st.length; }
    }
    return json({ ok: true, importados: n });
  }
  const rs = path.match(/^\/api\/admin\/clientes\/([\w]+)\/reset$/);
  if (rs && req.method === "POST") {
    const c = await getDoc(db, "clientes", rs[1]);
    if (!c) return json({ error: "Cliente no encontrado" }, 404);
    const temp = "PH-" + [...crypto.getRandomValues(new Uint8Array(4))].map((b) => b.toString(36).padStart(2, "0")).join("").toUpperCase().slice(0, 6);
    await putDoc(db, "clientes", rs[1], { ...c, ...(await hashPassword(temp)) });
    return json({ ok: true, temporal: temp });
  }
  // archivos adjuntos (fotos o PDF de facturas y contratos), guardados en trozos dentro de la base de datos
  if (path === "/api/admin/adjunto" && req.method === "POST") {
    const b = await req.json().catch(() => ({}));
    const tipo = String(b.tipo || "");
    if (!/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(tipo)) return json({ error: "Solo se pueden subir fotos (JPG o PNG) o archivos PDF." }, 400);
    const data = String(b.data || "").replace(/^data:[^,]*,/, "");
    if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return json({ error: "El archivo llegó dañado. Intente de nuevo." }, 400);
    const size = Math.floor((data.length * 3) / 4);
    if (size > ADJ_MAX) return json({ error: "El archivo pesa más de 8 MB. Tómele una foto o redúzcalo e intente de nuevo." }, 413);
    const id = newId(), now = Date.now(), partes = Math.ceil(data.length / ADJ_PARTE);
    const st = [];
    for (let i = 0; i < partes; i++) st.push(db.prepare("INSERT OR REPLACE INTO docs (col,id,data,updated) VALUES ('adj_partes',?,?,?)").bind(id + "." + i, data.slice(i * ADJ_PARTE, (i + 1) * ADJ_PARTE), now));
    for (let i = 0; i < st.length; i += 4) await db.batch(st.slice(i, i + 4));
    const meta = { nombre: String(b.nombre || "archivo").slice(0, 120), tipo, size, partes, creado: now };
    await putDoc(db, "adjuntos", id, meta);
    return json({ ok: true, adjunto: { id, nombre: meta.nombre, tipo, size } });
  }
  const ma = path.match(/^\/api\/admin\/adjunto\/([\w\-]+)$/);
  if (ma) {
    const meta = await getDoc(db, "adjuntos", ma[1]);
    if (req.method === "DELETE") {
      await db.batch([db.prepare("DELETE FROM docs WHERE col='adjuntos' AND id=?").bind(ma[1]), db.prepare("DELETE FROM docs WHERE col='adj_partes' AND id LIKE ?").bind(ma[1] + ".%")]);
      return json({ ok: true });
    }
    if (req.method === "GET") {
      if (!meta) return json({ error: "Archivo no encontrado" }, 404);
      const ids = Array.from({ length: meta.partes }, (_, i) => ma[1] + "." + i);
      const rs = await db.prepare(`SELECT id,data FROM docs WHERE col='adj_partes' AND id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
      const map = {}; for (const r of rs.results || []) map[r.id] = r.data;
      const bin = atob(ids.map((k) => map[k] || "").join(""));
      const bytes = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, { headers: { "content-type": meta.tipo, "content-disposition": "inline; filename*=UTF-8''" + encodeURIComponent(meta.nombre), "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
    }
  }
  const m = path.match(/^\/api\/admin\/doc\/([a-z]+)(?:\/([\w\-.:@+~]+))?$/);
  if (m && COLS.includes(m[1])) {
    const [, col, id] = m;
    if (col === "clientes" && req.method !== "DELETE") return json({ error: "Use las acciones de clientes" }, 400);
    if (req.method === "POST" && !id) { const nid = newId(); await putDoc(db, col, nid, await req.json()); return json({ ok: true, id: nid }); }
    if (req.method === "PUT" && id) {
      const { id: _x, _u, ...data } = await req.json();
      const antes = col === "pedidos" ? await getDoc(db, col, id) : null;
      if (antes && antes.correos) data.correos = { ...antes.correos, ...(data.correos || {}) };
      await putDoc(db, col, id, data);
      if (col === "pedidos" && antes) await avisarPedido(env, new URL(req.url).origin, id, antes, data);
      return json({ ok: true, id });
    }
    if (req.method === "DELETE" && id) { await db.prepare("DELETE FROM docs WHERE col=? AND id=?").bind(col, id).run(); return json({ ok: true }); }
  }
  return json({ error: "Ruta no encontrada" }, 404);
}

// ---------- recuperar la contraseña del panel ----------
async function recuperar(req, env, path, url) {
  let b = {}; try { b = await req.json(); } catch {}
  const espera = () => new Promise((r) => setTimeout(r, 1200));
  const entrar = async () => json({ ok: true }, 200, { "set-cookie": cookie(await makeSession(env), ADMIN_HORAS * 3600) });
  if (path === "/api/recuperar/inicio") {
    // ¿la cuenta es la del panel o la de un cliente? decide qué opciones ver
    const esAdmin = (await adminCorreos(env)).has(normUser(b.usuario));
    return json({ tipo: esAdmin ? "admin" : "cliente" });
  }
  if (path === "/api/recuperar/codigo") {
    const L = await limite(env, req, "recuperar");
    if (L.bloqueado) return msjBloqueo(L.bloqueado);
    const rc = await getDoc(env.DB, "sistema", "recuperacion");
    const codigo = String(b.codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/(.{5})(?=.)/g, "$1-");
    if (!rc || !safeEqual((await hashPassword(codigo, rc.salt)).hash, rc.hash)) { await fallo(env, L); await espera(); return json({ error: "El código no es correcto." }, 401); }
    const e = claveValida(b.nueva); if (e) return json({ error: e }, 400);
    await setAdminPass(env, String(b.nueva));
    await env.DB.prepare("DELETE FROM docs WHERE col='sistema' AND id='recuperacion'").run(); // un solo uso
    return await entrar();
  }
  if (path === "/api/recuperar/correo") {
    const c = await getCfg(env.DB), to = c.adminCorreo || normUser(env.ADMIN_EMAIL) || c.informeCorreo;
    const prev = await getDoc(env.DB, "sistema", "reset");
    // como mucho un enlace cada 2 minutos
    if (correoOn(env) && to && !(prev && Date.now() - prev.creado < 120000)) {
      const token = Array.from(crypto.getRandomValues(new Uint8Array(24)), (x) => x.toString(16).padStart(2, "0")).join("");
      await putDoc(env.DB, "sistema", "reset", { hash: await hmac(env.ADMIN_PASSWORD, "r:" + token), creado: Date.now(), exp: Date.now() + 30 * 60000 });
      const link = url.origin.replace("://www.", "://") + "/admin/#restablecer=" + token;
      const txt = "Hola,\r\n\r\nPidieron cambiar la contraseña del panel de " + (c.nombre || "Pegasus Hyper") + ".\r\nPara poner una nueva, abra este enlace (vence en 30 minutos y sirve una sola vez):\r\n\r\n" + link + "\r\n\r\nSi no fue usted, ignore este correo: su contraseña no cambia.\r\n";
      await enviarCorreo(env, url.hostname, to, "Recuperar la contraseña del panel", txt,
        { pre: "Enlace para poner una contraseña nueva. Vence en 30 minutos.", ic: "candado", eye: "Seguridad del panel", titulo: "Cambiar la contraseña", parr: ["Pidieron cambiar la contraseña del panel de " + (c.nombre || "Pegasus Hyper") + ". Para poner una nueva, use este botón:"],
          boton: ["Poner una contraseña nueva", link], parr2: ["Si el botón no funciona, copie y pegue este enlace en el navegador: " + link], nota: "El enlace vence en 30 minutos y sirve una sola vez. Si no fue usted, ignore este correo: su contraseña no cambia." });
    }
    await espera();
    // la respuesta es la misma siempre, para no revelar si hay un correo configurado
    return json({ ok: true, mensaje: "Si el correo de recuperación está activo, le llegó un enlace. Revise también la carpeta de spam." });
  }
  if (path === "/api/recuperar/enlace") {
    const r = await getDoc(env.DB, "sistema", "reset");
    const ok = r && r.exp > Date.now() && safeEqual(r.hash, await hmac(env.ADMIN_PASSWORD, "r:" + String(b.token || "")));
    if (!ok) { await espera(); return json({ error: "El enlace venció o ya se usó. Pida uno nuevo." }, 401); }
    const e = claveValida(b.nueva); if (e) return json({ error: e }, 400);
    await setAdminPass(env, String(b.nueva));
    await env.DB.prepare("DELETE FROM docs WHERE col='sistema' AND id='reset'").run();
    return await entrar();
  }
  return json({ error: "Ruta no encontrada" }, 404);
}

// ---------- automatizaciones (corren solas cada día con el Cron de Cloudflare) ----------
const crDate = (d = new Date()) => new Date(d.getTime() - 6 * 3600e3).toISOString().slice(0, 10);
async function automatizar(env) {
  const db = env.DB, c = await getCfg(db), hoy = crDate(), log = [];
  // 1. pedidos sin pagar después de N días se cancelan para no apartar producto
  const dias = num(c.autoCancelDias);
  if (dias > 0) {
    const limite = crDate(new Date(Date.now() - dias * 864e5));
    const { results } = await db.prepare("SELECT id, data FROM docs WHERE col='pedidos'").all();
    const st = [], canc = [];
    for (const r of results) {
      const p = JSON.parse(r.data);
      if (p.estado === "nuevo" && p.fecha && p.fecha < limite) {
        p.estado = "cancelado"; p.f_cancelado = hoy; p.autoCancelado = true;
        p.notas = ((p.notas ? p.notas + " · " : "") + "Cancelado automáticamente: sin pago en " + dias + " días").slice(0, 400);
        st.push(db.prepare("UPDATE docs SET data=?, updated=? WHERE col='pedidos' AND id=?").bind(JSON.stringify(p), Date.now(), r.id));
        canc.push([r.id, p]);
      }
    }
    for (let i = 0; i < st.length; i += 40) await db.batch(st.slice(i, i + 40));
    for (const [cid, cp] of canc.slice(0, 30)) if (await correoPedido(env, "https://pegasushyper.com", cid, cp, "cancelado")) await putDoc(db, "pedidos", cid, { ...cp, correos: { ...(cp.correos || {}), cancelado: Date.now() } });
    if (st.length) log.push(st.length + " pedido(s) sin pagar cancelado(s)");
  }
  // 2. los gastos fijos del mes se anotan solos el primer día que corre en el mes
  if (c.autoGastos !== false && Array.isArray(c.fijosLista)) {
    const mes = hoy.slice(0, 7); let k = 0;
    // no repetir un gasto fijo que ya se anotó este mes (se compara por nombre, aunque cambie el orden de la lista)
    const ya = new Set((await listCol(db, "gastos")).filter((g) => g.auto && String(g.fecha || "").startsWith(mes)).map((g) => String(g.concepto || "").trim().toLowerCase()));
    for (const g of c.fijosLista) {
      if (!(num(g.c) > 0) || !g.n || !aplicaFijo(g)) continue;
      const nombre = String(g.n).slice(0, 120);
      if (ya.has(nombre.trim().toLowerCase())) continue;
      const id = "fijo-" + mes + "-" + nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").slice(0, 40);
      await putDoc(db, "gastos", id, { fecha: mes + "-01", concepto: nombre, categoria: "Gastos fijos", monto: num(g.c), auto: true });
      k++;
    }
    if (k) log.push(k + " gasto(s) fijo(s) de " + mes + " anotado(s)");
  }
  await db.prepare("DELETE FROM docs WHERE col='limites' AND updated < ?").bind(Date.now() - 86400000).run();
  // 3. respaldo diario dentro de la base de datos; se guardan los últimos 30
  if (!(await getDoc(db, "respaldos", hoy))) {
    const snap = { fecha: hoy, cfg: c };
    for (const col of COLS.filter((x) => x !== "fotos")) snap[col] = (await listCol(db, col)).map(({ _u, ...x }) => x);
    const txt = JSON.stringify(snap);
    if (txt.length < 1800000) {
      await db.prepare("INSERT OR REPLACE INTO docs (col,id,data,updated) VALUES ('respaldos',?,?,?)").bind(hoy, txt, Date.now()).run();
      await db.prepare("DELETE FROM docs WHERE col='respaldos' AND id NOT IN (SELECT id FROM docs WHERE col='respaldos' ORDER BY id DESC LIMIT 30)").run();
      log.push("respaldo del " + hoy + " guardado");
    } else log.push("el respaldo es muy grande para guardarlo automáticamente; descárguelo desde Ajustes");
  }
  // 4. informe mensual en PDF por correo (el día 1, con el mes anterior)
  try { const r = await informeMensual(env); if (r) log.push(r); } catch (e) { log.push("no se pudo armar el informe: " + String(e && e.message || e)); }
  const estado = { ultima: new Date().toISOString(), hoy, log };
  await putDoc(db, "sistema", "auto", estado);
  return estado;
}

// catálogo para Google Merchant Center y Facebook/Instagram (formato RSS con campos g:)
async function feed(env, url) {
  const c = await getCfg(env.DB), base = url.origin;
  const x = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const vend = {};
  for (const v of await listCol(env.DB, "ventas")) vend[v.productoId] = (vend[v.productoId] || 0) + num(v.cantidad);
  const visF = (await listCol(env.DB, "productos")).filter((p) => p.nombre && p.visible !== false && !noApto(p));
  const pcF = preciosCoherentes(visF, c);
  const items = visF.map((p) => {
    const tracked = num(p.stockInicial) + num(p.entradas) > 0;
    const agot = p.agotado || (c.autoAgotado !== false && tracked && num(p.stockInicial) + num(p.entradas) - (vend[p.id] || 0) <= 0);
    const foto = fotoUrl(p), img = /^https?:/.test(foto) ? foto : base + "/" + String(foto).replace(/^\//, "");
    const desc = String(p.descripcion || p.nombre).replace(/\s+/g, " ").slice(0, 4900);
    return "<item><g:id>" + x(p.id) + "</g:id><g:title>" + x(String(p.nombre).slice(0, 150)) + "</g:title><g:description>" + x(desc) + "</g:description>" +
      "<g:link>" + x(base + "/?o=catalogo#producto-" + encodeURIComponent(p.id)) + "</g:link><g:image_link>" + x(img) + "</g:image_link>" +
      "<g:availability>" + (agot ? "out_of_stock" : "in_stock") + "</g:availability><g:price>" + pcF[p.id] + ".00 CRC</g:price><g:condition>new</g:condition>" +
      (p.marca ? "<g:brand>" + x(p.marca) + "</g:brand>" : "") + (p.modelo ? "<g:mpn>" + x(p.modelo) + "</g:mpn>" : "") +
      (/^\d{8,14}$/.test(p.id) ? "<g:gtin>" + x(p.id) + "</g:gtin>" : "") + (p.categoria ? "<g:product_type>" + x(p.categoria) + "</g:product_type>" : "") + "</item>";
  });
  const body = '<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0"><channel><title>' + x(c.nombre) + "</title><link>" + base + "/</link><description>Catálogo de " + x(c.nombre) + "</description>" + items.join("") + "</channel></rss>";
  return new Response(body, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
}

function costoTotalDe(p, c) {
  const blank = (v) => v === "" || v == null;
  return num(p.costo) + empDe(p, c) + (blank(p.envio) ? num(c.envio) : num(p.envio)) + num(p.otros);
}
export { aplicaFijo, cfgCat, pubDe, empDe, tamDe, kgTam, costoEnvio, listCol, getCfg, getDoc, putDoc, num, precioDe, json, hashPassword, hmac, safeEqual, newId, normUser, costoTotalDe };

export default {
  async scheduled(event, env, ctx) {
    await ensureSchema(env.DB);
    ctx.waitUntil(automatizar(env));
  },
  async fetch(req, env) { return conSeguridad(await manejar(req, env)); },
};
async function manejar(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;
    // www.pegasushyper.com → pegasushyper.com (one address, one login)
    if (url.hostname.startsWith("www.")) { url.hostname = url.hostname.slice(4); return Response.redirect(url.toString(), 301); }
    if (path === "/feed.xml") { await ensureSchema(env.DB); return await feed(env, url); }
    if (!path.startsWith("/api/")) {
      const r = await env.ASSETS.fetch(req);
      // las páginas siempre se revisan para que nadie se quede con una versión vieja
      if ((r.headers.get("content-type") || "").includes("text/html")) { const h = new Headers(r.headers); h.set("cache-control", "no-cache"); return new Response(r.body, { status: r.status, headers: h }); }
      return r;
    }
    try {
      await ensureSchema(env.DB);
      if (path === "/api/catalog" && req.method === "GET") return await catalog(env);
      if (path === "/api/orders" && req.method === "POST") return await createOrder(req, env);
      if (path === "/api/evento" && req.method === "POST") return await evento(req, env);
      if (path === "/api/sugerencia" && req.method === "POST") return await sugerencia(req, env);
      if (path === "/api/resenas" && req.method === "GET") {
        await ensureSchema(env.DB);
        const L = (await listCol(env.DB, "resenas")).filter((r) => r.estado === "publicada").sort((a, b) => String(b.fecha).localeCompare(String(a.fecha))).slice(0, 400)
          .map((r) => ({ productoId: r.productoId, producto: r.producto, nombre: r.nombre, provincia: r.provincia, estrellas: r.estrellas, texto: r.texto, fecha: r.fecha, respuesta: r.respuesta || "" }));
        return json({ resenas: L }, 200, { "cache-control": "public, max-age=120" });
      }
      if (path.startsWith("/api/foto/") && req.method === "GET") return await foto(env, decodeURIComponent(path.slice(10)));
      if (path === "/api/login" && req.method === "POST") {
        if (!env.ADMIN_PASSWORD) return json({ error: "Falta configurar ADMIN_PASSWORD en Cloudflare" }, 503);
        let b = {}; try { b = await req.json(); } catch {}
        { const L = await limite(env, req, b.correo); if (L.bloqueado) return msjBloqueo(L.bloqueado);
          if (!(await esAdminLogin(env, b.correo, b.password))) { await fallo(env, L); await registrarAcceso(env, req, url, false, b.correo, "admin"); } }
        if (!(await esAdminLogin(env, b.correo, b.password))) {
          await new Promise((r) => setTimeout(r, 1200));
          return json({ error: (await adminCorreos(env)).size ? "Correo o contraseña incorrectos." : "Falta configurar el correo de administradora (ADMIN_EMAIL) en Cloudflare." }, 401);
        }
        return await entrarAdmin(env, req, url, b.correo, b);
      }
      if (path === "/api/logout") return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
      if (path.startsWith("/api/equipo/")) return await equipo(req, env, path, url);
      if (path.startsWith("/api/recuperar") && req.method === "POST") return await recuperar(req, env, path, url);
      if (path === "/api/pedido.pdf" && req.method === "GET") {
        await ensureSchema(env.DB);
        const id = url.searchParams.get("i") || "", sig = url.searchParams.get("s") || "";
        if (!env.ADMIN_PASSWORD || !id || !safeEqual(sig, (await hmac(env.ADMIN_PASSWORD, "pdf:" + id)).slice(0, 32))) return json({ error: "Enlace no válido" }, 404);
        const p = await getDoc(env.DB, "pedidos", id);
        if (!p) return json({ error: "Ese pedido ya no existe" }, 404);
        return await respPDF(env, { id, ...p }, true);
      }
      if (path === "/api/cuenta/verificar" && req.method === "GET") {
        await ensureSchema(env.DB);
        const id = url.searchParams.get("i") || "", exp = +url.searchParams.get("e") || 0, sig = url.searchParams.get("s") || "";
        const ok = env.ADMIN_PASSWORD && exp > Date.now() && safeEqual(sig, await hmac(env.ADMIN_PASSWORD, "v:" + id + ":" + exp));
        const c = ok ? await getDoc(env.DB, "clientes", id) : null;
        if (c && !c.verificado) await putDoc(env.DB, "clientes", id, { ...c, verificado: crDate() });
        return Response.redirect(url.origin + "/#" + (c ? "cuenta-verificada" : "enlace-vencido"), 302);
      }
      if (path.startsWith("/api/cuenta")) return await cuenta(req, env, path);
      if (path.startsWith("/api/admin/")) {
        if (!(await isAdmin(req, env))) return json({ error: "Sesión vencida" }, 401);
        if (path === "/api/admin/ping") return json({ ok: true });
        if (path.startsWith("/api/admin/empleados") || path.startsWith("/api/admin/bitacora")) { const r = await adminEquipo(req, env, path); if (r) return r; }
        if (path === "/api/admin/eventos" && req.method === "GET") return await eventosAdmin(env, url);
        if (path === "/api/admin/cabys" && req.method === "GET") return await cabys(url);
        if (path === "/api/admin/clave" && req.method === "POST") {
          let b = {}; try { b = await req.json(); } catch {}
          const L = await limite(env, req, "clave");
          if (L.bloqueado) return msjBloqueo(L.bloqueado);
          if (!(await adminPassOk(env, b.actual))) { await fallo(env, L); await new Promise((r) => setTimeout(r, 1000)); return json({ error: "La contraseña actual no es correcta." }, 400); }
          const e = claveValida(b.nueva); if (e) return json({ error: e }, 400);
          await setAdminPass(env, String(b.nueva));
          return json({ ok: true }, 200, { "set-cookie": cookie(await makeSession(env), ADMIN_HORAS * 3600) });
        }
        if (path === "/api/admin/codigo" && req.method === "POST") {
          // código de recuperación de un solo uso: se muestra una vez y se guarda cifrado
          const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = crypto.getRandomValues(new Uint8Array(20));
          const codigo = [0, 5, 10, 15].map((i) => Array.from(r.slice(i, i + 5), (x) => abc[x % abc.length]).join("")).join("-");
          const h = await hashPassword(codigo);
          await putDoc(env.DB, "sistema", "recuperacion", { ...h, creado: new Date().toISOString() });
          return json({ codigo });
        }
        if (path === "/api/admin/seguridad" && req.method === "GET") {
          const a = await adminPass(env), rc = await getDoc(env.DB, "sistema", "recuperacion");
          return json({ cambiada: a.cambiada || null, codigo: rc ? rc.creado : null, correo: correoOn(env), dosPasos: correoOn(env) && (await getCfg(env.DB)).dosPasos !== false, horas: ADMIN_HORAS });
        }
        if (path === "/api/admin/accesos" && req.method === "GET") {
          const L = (await listCol(env.DB, "accesos")).sort((x, y) => y.ts - x.ts).slice(0, 60).map(({ ip, ...x }) => ({ ...x, ip: String(ip || "").replace(/(\d+)\.(\d+)$/, "x.x").replace(/:[0-9a-f]*:[0-9a-f]*$/i, ":…") }));
          return json({ accesos: L });
        }
        if (path === "/api/admin/salir-todo" && req.method === "POST") {
          // cierra todas las sesiones abiertas y los dispositivos de confianza (sube la versión)
          const a = await adminPass(env);
          await putDoc(env.DB, "sistema", "adminpass", { ...a, ver: (a.ver || 0) + 1 });
          return respAdmin({ ok: true }, [cookie(await makeSession(env), ADMIN_HORAS * 3600), "ph_d=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0"]);
        }
        if (path === "/api/admin/auto" && req.method === "GET") return json((await getDoc(env.DB, "sistema", "auto")) || {});
        if (path === "/api/admin/auto/run" && req.method === "POST") return json(await automatizar(env));
        if (path === "/api/admin/informe" && req.method === "GET") {
          const mes = /^\d{4}-\d{2}$/.test(url.searchParams.get("mes") || "") ? url.searchParams.get("mes") : crDate().slice(0, 7);
          const { bytes } = await informePDF(env, mes);
          return new Response(bytes, { headers: { "content-type": "application/pdf", "content-disposition": 'attachment; filename="Informe-Pegasus-Hyper-' + mes + '.pdf"', "cache-control": "no-store" } });
        }
        if (path === "/api/admin/informe/enviar" && req.method === "POST") {
          let b = {}; try { b = await req.json(); } catch {}
          const mes = /^\d{4}-\d{2}$/.test(b.mes || "") ? b.mes : crDate().slice(0, 7);
          const r = await enviarInforme(env, mes, b.correo);
          return json(r, r.ok ? 200 : 400);
        }
        if (path === "/api/admin/respaldos" && req.method === "GET") {
          const { results } = await env.DB.prepare("SELECT id, length(data) AS bytes FROM docs WHERE col='respaldos' ORDER BY id DESC").all();
          return json({ respaldos: results });
        }
        if (path.startsWith("/api/admin/respaldos/") && req.method === "GET") {
          const r = await getDoc(env.DB, "respaldos", decodeURIComponent(path.slice(21)));
          if (!r) return json({ error: "No existe ese respaldo" }, 404);
          // la copia descargable no lleva las contraseñas cifradas de los clientes
          if (Array.isArray(r.clientes)) r.clientes = r.clientes.map(({ hash, salt, ...x }) => x);
          return json(r);
        }
        if (path.startsWith("/api/admin/comprobante/") && req.method === "GET") {
          const r = await getDoc(env.DB, "comprobantes", decodeURIComponent(path.slice(23)));
          if (!r) return json({ error: "Este pedido no tiene comprobante." }, 404);
          return json({ ts: r.ts, tipo: r.tipo, nombre: r.nombre, archivo: r.archivo });
        }
        if (path.startsWith("/api/admin/pedido-pdf/") && req.method === "GET") {
          const id = decodeURIComponent(path.slice(22)), p = await getDoc(env.DB, "pedidos", id);
          if (!p) return json({ error: "No existe ese pedido" }, 404);
          if (url.searchParams.get("link")) return json({ url: await linkPDF(env, url.origin, id) });
          return await respPDF(env, { id, ...p }, false);
        }
        if (path === "/api/admin/comprobante-revisar" && req.method === "POST") {
          let b = {}; try { b = await req.json(); } catch {}
          const pidR = String(b.pedidoId || ""), p0 = await getDoc(env.DB, "pedidos", pidR), p = p0 && { ...p0, id: pidR };
          if (!p || !p.comprobante) return json({ error: "No hay comprobante para revisar." }, 404);
          const ok = !!b.ok, nota = String(b.nota || "").trim().slice(0, 300);
          const upd = { ...p, comprobante: { ...p.comprobante, estado: ok ? "verificado" : "rechazado", nota: ok ? "" : nota || "No pudimos confirmar el pago. Revise los datos y suba el comprobante de nuevo.", revisado: Date.now() } };
          if (ok && p.estado === "nuevo") upd.estado = "pagado";
          await putDoc(env.DB, "pedidos", p.id, upd);
          { const { id: _i, ...antes } = p; const { id: _j, ...desp } = upd; await avisarPedido(env, new URL(req.url).origin, p.id, antes, desp); const nuevo = await getDoc(env.DB, "pedidos", p.id); if (nuevo) Object.assign(upd, nuevo); }
          return json({ ok: true, pedido: { id: p.id, ...upd } });
        }
        return await admin(req, env, path);
      }
      return json({ error: "Ruta no encontrada" }, 404);
    } catch (e) {
      return json({ error: "Error del servidor", detalle: String(e && e.message || e) }, 500);
    }
}
