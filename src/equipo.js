// Panel de empleados (/equipo/): cada empleado entra con su correo y contraseña y solo ve y cambia lo de sus áreas.
// Nunca recibe costos, proveedores, márgenes, finanzas, gastos ni ajustes: el servidor filtra los datos antes de enviarlos.
import { listCol, getCfg, getDoc, putDoc, num, precioDe, json, hashPassword, hmac, safeEqual, newId, normUser, costoTotalDe } from "./worker.js";

export const AREAS = {
  pedidos: "Pedidos y envíos",
  inventario: "Inventario y productos",
  publicidad: "Publicidad y visitas",
  clientes: "Clientes y carritos",
};
const DIAS = 30;
const enc = new TextEncoder();
const hoyCR = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);
const espera = () => new Promise((r) => setTimeout(r, 1000));
const cookieE = (v, maxAge) => `ph_e=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
const idDe = async (correo) => {
  const h = await crypto.subtle.digest("SHA-256", enc.encode("emp:" + normUser(correo)));
  return Array.from(new Uint8Array(h).slice(0, 10), (b) => b.toString(16).padStart(2, "0")).join("");
};
const publico = (e) => ({ id: e.id, nombre: e.nombre, correo: e.correo, areas: e.areas || [], activo: e.activo !== false, creado: e.creado, ultimo: e.ultimo || null });

// ---------- sesión ----------
async function sesion(env, e) {
  const exp = Date.now() + 14 * 864e5;
  return e.id + "." + exp + "." + (e.ver || 0) + "." + (await hmac(env.ADMIN_PASSWORD, "e:" + e.id + ":" + exp + ":" + (e.ver || 0)));
}
export async function empleadoActual(req, env) {
  if (!env.ADMIN_PASSWORD) return null;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)ph_e=([^;]+)/);
  if (!m) return null;
  const [id, exp, ver, sig] = decodeURIComponent(m[1]).split(".");
  if (!id || !sig || +exp < Date.now()) return null;
  if (!safeEqual(sig, await hmac(env.ADMIN_PASSWORD, "e:" + id + ":" + exp + ":" + ver))) return null;
  const e = await getDoc(env.DB, "empleados", id);
  if (!e || e.activo === false || String(e.ver || 0) !== ver) return null;
  return { id, ...e };
}
// usado por el login de la tienda: si el correo es de un empleado, entra a /equipo/
export async function loginEmpleado(env, correo, password) {
  const id = await idDe(correo);
  const e = await getDoc(env.DB, "empleados", id);
  if (!e || e.activo === false) return null;
  if (!safeEqual((await hashPassword(String(password || ""), e.salt)).hash, e.hash)) return null;
  await putDoc(env.DB, "empleados", id, { ...e, ultimo: new Date().toISOString() });
  return cookieE(await sesion(env, { id, ...e }), 14 * 86400);
}

// ---------- la dueña administra a su equipo (rutas de /api/admin) ----------
export async function adminEquipo(req, env, path) {
  const db = env.DB;
  let b = {}; if (req.method !== "GET") { try { b = await req.json(); } catch {} }
  const areas = (Array.isArray(b.areas) ? b.areas : []).filter((a) => a in AREAS);
  if (path === "/api/admin/empleados" && req.method === "GET") return json({ empleados: (await listCol(db, "empleados")).map(publico), areas: AREAS });
  if (path === "/api/admin/empleados" && req.method === "POST") {
    const correo = normUser(b.correo);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) return json({ error: "Escriba un correo válido." }, 400);
    if (!String(b.nombre || "").trim()) return json({ error: "Escriba el nombre." }, 400);
    if (String(b.clave || "").length < 8) return json({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
    if (!areas.length) return json({ error: "Escoja al menos un área." }, 400);
    const id = await idDe(correo);
    if (await getDoc(db, "empleados", id)) return json({ error: "Ya hay un empleado con ese correo." }, 409);
    await putDoc(db, "empleados", id, { nombre: String(b.nombre).trim().slice(0, 80), correo, areas, activo: true, ver: 0, creado: hoyCR(), ...(await hashPassword(String(b.clave))) });
    return json({ ok: true, id });
  }
  const m = path.match(/^\/api\/admin\/empleados\/([0-9a-f]{20})$/);
  if (m) {
    const e = await getDoc(db, "empleados", m[1]);
    if (!e) return json({ error: "No existe ese empleado." }, 404);
    if (req.method === "DELETE") { await db.prepare("DELETE FROM docs WHERE col='empleados' AND id=?").bind(m[1]).run(); return json({ ok: true }); }
    if (req.method === "PUT") {
      const upd = { ...e };
      if (b.nombre != null && String(b.nombre).trim()) upd.nombre = String(b.nombre).trim().slice(0, 80);
      if (Array.isArray(b.areas)) { if (!areas.length) return json({ error: "Escoja al menos un área." }, 400); upd.areas = areas; }
      if (b.activo != null) { upd.activo = !!b.activo; if (!upd.activo) upd.ver = (e.ver || 0) + 1; }
      if (b.clave) {
        if (String(b.clave).length < 8) return json({ error: "La contraseña debe tener al menos 8 caracteres." }, 400);
        Object.assign(upd, await hashPassword(String(b.clave)), { ver: (e.ver || 0) + 1 });
      }
      await putDoc(db, "empleados", m[1], upd);
      return json({ ok: true, empleado: publico({ id: m[1], ...upd }) });
    }
  }
  return null;
}

// ---------- API del panel de empleados ----------
const PROD_CAMPOS = ["nombre", "modelo", "marca", "categoria", "descripcion", "visible", "agotado", "stockInicial", "entradas", "stockMin", "conexiones"];
function prodPublico(p, c) {
  return { id: p.id, nombre: p.nombre || "", modelo: p.modelo || "", marca: p.marca || "", categoria: p.categoria || "", descripcion: p.descripcion || "", foto: p.foto || "", fotoSubida: !!p.fotoSubida, fotoV: p.fotoV || 0, visible: p.visible !== false, agotado: !!p.agotado, stockInicial: num(p.stockInicial), entradas: num(p.entradas), stockMin: num(p.stockMin), conexiones: Array.isArray(p.conexiones) ? p.conexiones : [], precio: precioDe(p, c) };
}
const quien = (e) => ({ por: e.nombre, porId: e.id, editado: new Date().toISOString() });

export async function equipo(req, env, path, url) {
  const db = env.DB;
  let b = {}; if (req.method !== "GET" && req.method !== "DELETE") { try { b = await req.json(); } catch {} }
  if (path === "/api/equipo/login" && req.method === "POST") {
    const ck = await loginEmpleado(env, b.correo, b.password);
    if (!ck) { await espera(); return json({ error: "Correo o contraseña incorrectos." }, 401); }
    return json({ ok: true }, 200, { "set-cookie": ck });
  }
  if (path === "/api/equipo/salir") return json({ ok: true }, 200, { "set-cookie": cookieE("", 0) });
  const e = await empleadoActual(req, env);
  if (!e) return json({ error: "Sesión vencida" }, 401);
  const A = new Set(e.areas || []), tiene = (...xs) => xs.some((x) => A.has(x));
  const no = () => json({ error: "Su usuario no tiene permiso para esto." }, 403);
  const c = await getCfg(db);

  if (path === "/api/equipo/clave" && req.method === "POST") {
    if (!safeEqual((await hashPassword(String(b.actual || ""), e.salt)).hash, e.hash)) { await espera(); return json({ error: "La contraseña actual no es correcta." }, 400); }
    if (String(b.nueva || "").length < 8) return json({ error: "La contraseña nueva debe tener al menos 8 caracteres." }, 400);
    const { id, ...resto } = e; const upd = { ...resto, ...(await hashPassword(String(b.nueva))), ver: (e.ver || 0) + 1 };
    await putDoc(db, "empleados", id, upd);
    return json({ ok: true }, 200, { "set-cookie": cookieE(await sesion(env, { id, ...upd }), 14 * 86400) });
  }

  if (path === "/api/equipo/datos" && req.method === "GET") {
    const out = { yo: { nombre: e.nombre, correo: e.correo, areas: [...A] }, areas: AREAS, tienda: { nombre: c.nombre, whatsapp: c.whatsapp, envios: c.envios, pagos: c.pagos, prefijo: c.prefijo || "PH" } };
    if (tiene("inventario", "pedidos", "publicidad", "clientes")) out.productos = (await listCol(db, "productos")).map((p) => prodPublico(p, c));
    // solo lo necesario para calcular el stock: sin montos ni costos
    if (tiene("inventario", "pedidos")) out.vendidos = (await listCol(db, "ventas")).map((v) => ({ productoId: v.productoId, cantidad: num(v.cantidad), fecha: v.fecha }));
    if (tiene("pedidos")) out.pedidos = (await listCol(db, "pedidos")).map(({ _u, factura, ...p }) => p);
    if (tiene("publicidad")) out.campanas = (await listCol(db, "campanas")).map(({ _u, ...x }) => x);
    if (tiene("clientes", "pedidos")) out.clientes = (await listCol(db, "clientes")).map((x) => ({ id: x.id, nombre: x.nombre, usuario: x.usuario, telefono: x.telefono, provincia: x.provincia, canton: x.canton, distrito: x.distrito, direccion: x.direccion, codigoPostal: x.codigoPostal, creado: x.creado }));
    if (tiene("clientes")) out.seguimientos = (await listCol(db, "seguimientos")).map(({ _u, ...x }) => x);
    return json(out);
  }

  // visitas de la tienda (publicidad) y carritos abandonados (clientes)
  if (path === "/api/equipo/visitas" && req.method === "GET") {
    if (!tiene("publicidad", "clientes")) return no();
    const dias = Math.min(90, Math.max(1, num(url.searchParams.get("dias")) || DIAS));
    const desde = Date.now() - dias * 864e5;
    const q = (sql, ...x) => db.prepare(sql).bind(desde, ...x);
    const out = {};
    const prods = Object.fromEntries((await listCol(db, "productos")).map((p) => [p.id, p]));
    if (tiene("publicidad")) {
      const por = (await q("SELECT tipo, COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? GROUP BY tipo").all()).results || [];
      const t = Object.fromEntries(por.map((r) => [r.tipo, r.n]));
      out.embudo = { visitantes: ((await q("SELECT COUNT(DISTINCT vid) n FROM eventos WHERE ts>=?").first()) || {}).n || 0, producto: t.producto || 0, carrito: t.carrito || 0, pedido: t.pedido || 0, whatsapp: t.whatsapp || 0 };
      out.origen = ((await q("SELECT COALESCE(NULLIF(ref,''),'Directo') r, COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? AND tipo='visita' GROUP BY r ORDER BY n DESC LIMIT 10").all()).results || []);
      out.vistos = ((await q("SELECT prod, COUNT(*) n FROM eventos WHERE ts>=? AND tipo='producto' AND prod IS NOT NULL GROUP BY prod ORDER BY n DESC LIMIT 15").all()).results || []).map((r) => ({ id: r.prod, nombre: (prods[r.prod] || {}).nombre || r.prod, n: r.n }));
      out.busquedas = ((await q("SELECT LOWER(q) q, COUNT(*) n FROM eventos WHERE ts>=? AND tipo='busqueda' AND q<>'' GROUP BY LOWER(q) ORDER BY n DESC LIMIT 15").all()).results || []);
      out.dias = ((await q("SELECT strftime('%Y-%m-%d', ts/1000 - 21600, 'unixepoch') d, COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? GROUP BY d ORDER BY d").all()).results || []);
    }
    if (tiene("clientes")) {
      // clientes con cuenta que agregaron al carrito y no terminaron el pedido
      const ev = (await q("SELECT ts, cid, tipo, prod FROM eventos WHERE ts>=? AND cid IS NOT NULL AND cid<>'' AND tipo IN ('carrito','pedido') ORDER BY ts").all()).results || [];
      const porCli = {};
      for (const x of ev) (porCli[x.cid] = porCli[x.cid] || []).push(x);
      const segs = Object.fromEntries((await listCol(db, "seguimientos")).map((s) => [s.id, s]));
      const clis = Object.fromEntries((await listCol(db, "clientes")).map((x) => [x.id, x]));
      out.carritos = [];
      for (const [cid, xs] of Object.entries(porCli)) {
        const lastPed = xs.filter((x) => x.tipo === "pedido").reduce((a, x) => Math.max(a, x.ts), 0);
        const carts = xs.filter((x) => x.tipo === "carrito" && x.ts > lastPed);
        if (!carts.length) continue;
        const L = carts[carts.length - 1].ts; if (Date.now() - L < 30 * 60e3) continue;
        const key = "cart-" + cid.replace(/[^\w]/g, "_"), sg = segs[key], cli = clis[cid] || {};
        const ids = [...new Set(carts.map((x) => x.prod).filter(Boolean))];
        out.carritos.push({ key, ts: L, cliente: cli.nombre || "Cliente", telefono: cli.telefono || "", correo: cli.usuario || "", productos: ids.map((id) => ({ id, nombre: (prods[id] || {}).nombre || id, precio: prods[id] ? precioDe(prods[id], c) : 0 })), contactado: sg && sg.ts >= L ? sg.fecha : null });
      }
      out.carritos.sort((a, b) => (!!a.contactado - !!b.contactado) || b.ts - a.ts);
    }
    return json(out);
  }

  // ---------- escrituras permitidas por área ----------
  const m = path.match(/^\/api\/equipo\/([a-z]+)(?:\/([\w\-.:@+~]+))?$/);
  if (!m) return json({ error: "Ruta no encontrada" }, 404);
  const [, que, id] = m;

  if (que === "producto" && id && req.method === "PUT") {
    if (!tiene("inventario")) return no();
    const p = await getDoc(db, "productos", id);
    if (!p) return json({ error: "Ese producto ya no existe." }, 404);
    const upd = { ...p };
    for (const k of PROD_CAMPOS) if (k in b) upd[k] = ["stockInicial", "entradas", "stockMin"].includes(k) ? Math.max(0, Math.round(num(b[k]))) : ["visible", "agotado"].includes(k) ? !!b[k] : k === "conexiones" ? (Array.isArray(b[k]) ? b[k].slice(0, 8).map(String) : []) : String(b[k] ?? "").slice(0, k === "descripcion" ? 3000 : 160);
    if (!String(upd.nombre || "").trim()) return json({ error: "El producto necesita un título." }, 400);
    await putDoc(db, "productos", id, { ...upd, ...quien(e) });
    return json({ ok: true, producto: prodPublico({ id, ...upd }, c) });
  }
  if (que === "foto" && id && req.method === "PUT") {
    if (!tiene("inventario")) return no();
    const p = await getDoc(db, "productos", id);
    if (!p) return json({ error: "Ese producto ya no existe." }, 404);
    if (!/^data:image\/(jpeg|png|webp);base64,/.test(String(b.img || "")) || String(b.img).length > 1400000) return json({ error: "La foto no es válida o es muy grande." }, 400);
    await putDoc(db, "fotos", id, { img: b.img });
    const fotoV = Date.now();
    await putDoc(db, "productos", id, { ...p, fotoSubida: true, fotoV, ...quien(e) });
    return json({ ok: true, fotoV });
  }
  if (que === "pedido") {
    if (!tiene("pedidos")) return no();
    const ESTADOS = ["nuevo", "pagado", "listo", "enviado", "entregado", "cancelado"];
    const prev = id ? await getDoc(db, "pedidos", id) : null;
    if (id && !prev) return json({ error: "Ese pedido ya no existe." }, 404);
    if (req.method === "POST" && !id) {
      // pedido nuevo tomado por WhatsApp o en persona
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((i) => ({ productoId: String(i.productoId || ""), nombre: String(i.nombre || "").slice(0, 160), cantidad: Math.max(1, Math.round(num(i.cantidad))), precio: Math.max(0, num(i.precio)) })).filter((i) => i.nombre);
      if (!items.length || !String(b.cliente || "").trim()) return json({ error: "Faltan el cliente o los productos." }, 400);
      const nid = newId();
      const ped = { codigo: String(b.codigo || (c.prefijo || "PH") + "-" + Date.now().toString().slice(-7)).slice(0, 20), fecha: hoyCR(), estado: "nuevo", canal: String(b.canal || "WhatsApp").slice(0, 40), cliente: String(b.cliente).slice(0, 120), telefono: String(b.telefono || "").slice(0, 40), direccion: String(b.direccion || "").slice(0, 400), codigoPostal: String(b.codigoPostal || "").slice(0, 5), provincia: b.provincia || "", canton: b.canton || "", distrito: b.distrito || "", envio: String(b.envio || "").slice(0, 80), envioCosto: Math.max(0, num(b.envioCosto)), pago: String(b.pago || "").slice(0, 60), notas: String(b.notas || "").slice(0, 400), items, origen: "equipo", ...quien(e) };
      await putDoc(db, "pedidos", nid, ped);
      return json({ ok: true, id: nid });
    }
    if (req.method === "PUT" && id) {
      const upd = { ...prev };
      // datos de entrega y seguimiento que el equipo puede corregir
      for (const k of ["guia", "notas", "telefono", "direccion", "codigoPostal", "provincia", "canton", "distrito"]) if (k in b) upd[k] = String(b[k] ?? "").slice(0, 400);
      if (b.estado && b.estado !== prev.estado) {
        if (!ESTADOS.includes(b.estado)) return json({ error: "Estado no válido." }, 400);
        upd.estado = b.estado; upd["f_" + b.estado] = hoyCR();
        // al entregar se registra la venta (con el costo calculado aquí, sin mostrarlo); si se devuelve el estado, se quita
        if (b.estado === "entregado") {
          for (const i of prev.items || []) {
            const pr = i.productoId ? await getDoc(db, "productos", i.productoId) : null;
            await putDoc(db, "ventas", newId(), { fecha: hoyCR(), productoId: i.productoId || "", nombre: i.nombre, cantidad: num(i.cantidad), precioUnit: num(i.precio), costoUnit: pr ? costoTotalDe(pr, c) : 0, descuento: 0, canal: prev.canal || "Catálogo", pago: prev.pago || "", cliente: prev.cliente || "", pedidoId: id, pedido: prev.codigo });
          }
        }
        if (prev.estado === "entregado" && b.estado !== "entregado") await db.prepare("DELETE FROM docs WHERE col='ventas' AND json_extract(data,'$.pedidoId')=?").bind(id).run();
      }
      await putDoc(db, "pedidos", id, { ...upd, ...quien(e) });
      return json({ ok: true });
    }
  }
  if (que === "campana") {
    if (!tiene("publicidad")) return no();
    if (req.method === "DELETE" && id) { await db.prepare("DELETE FROM docs WHERE col='campanas' AND id=?").bind(id).run(); return json({ ok: true }); }
    if ((req.method === "POST" && !id) || (req.method === "PUT" && id)) {
      const x = { nombre: String(b.nombre || "").slice(0, 120), plataforma: String(b.plataforma || "").slice(0, 60), producto: String(b.producto || "").slice(0, 160), inicio: String(b.inicio || hoyCR()).slice(0, 10), fin: String(b.fin || "").slice(0, 10), inversion: num(b.inversion), alcance: num(b.alcance), mensajes: num(b.mensajes), ventas: num(b.ventas), ingresos: num(b.ingresos), ...quien(e) };
      if (!x.nombre) return json({ error: "Póngale un nombre al anuncio." }, 400);
      const nid = id || newId();
      await putDoc(db, "campanas", nid, x);
      return json({ ok: true, id: nid });
    }
  }
  if (que === "seguimiento" && id && req.method === "PUT") {
    if (!tiene("clientes")) return no();
    if (!/^cart-\w+$/.test(id)) return json({ error: "No válido." }, 400);
    await putDoc(db, "seguimientos", id, { tipo: "carrito", ts: Date.now(), fecha: hoyCR(), estado: "contactado", ...quien(e) });
    return json({ ok: true });
  }
  return json({ error: "Ruta no encontrada" }, 404);
}
