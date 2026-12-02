// Informe mensual en PDF de Pegasus Hyper: se arma con los datos del panel y se envía por correo el día 1 de cada mes.
import { PDFDocument, StandardFonts, rgb } from "./vendor/pdf-lib.esm.min.js";
import { listCol, getCfg, getDoc, putDoc, num, precioDe, empDe, cfgCat, pubDe, aplicaFijo } from "./worker.js";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const mkey = (f) => String(f || "").slice(0, 7);
const shift = (k, d) => { const [y, m] = k.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1 + d, 1)); return t.toISOString().slice(0, 7); };
const mesNombre = (k) => MESES[+k.slice(5, 7) - 1] + " " + k.slice(0, 4);
// las fuentes estándar del PDF no tienen el símbolo ₡, por eso se usa ¢ como en los recibos
const crc = (v) => "¢" + Math.round(v || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const pct = (v) => (isFinite(v) ? (v * 100).toFixed(1).replace(".", ",") : "0,0") + " %";
const dlt = (a, b) => (b ? (a - b) / Math.abs(b) : a ? 1 : 0);
const flecha = (d) => (Math.abs(d) < 0.005 ? "igual" : (d > 0 ? "+" : "") + (d * 100).toFixed(1).replace(".", ",") + " %");

function calcVenta(v, c) {
  const total = num(v.cantidad) * num(v.precioUnit) - num(v.descuento);
  const iva = c.iva ? total - total / (1 + num(c.ivaTasa)) : 0;
  const costo = num(v.cantidad) * num(v.costoUnit);
  const com = v.pago === "Tarjeta" || v.pago === "Link de pago" ? (total - iva) * num(c.comision) : 0;
  return { total, iva, costo, com, util: total - iva - costo - com };
}
function calcProd(p, c) {
  c = cfgCat(p, c);
  const blank = (v) => v === "" || v == null;
  const costoTotal = num(p.costo) + empDe(p, c) + (blank(p.envio) ? num(c.envio) : num(p.envio)) + num(p.otros);
  const precio = precioDe(p, c);
  const iva = c.iva ? precio - precio / (1 + num(c.ivaTasa)) : 0, neto = precio - iva;
  const util = neto - neto * (num(c.comision) + num(c.fijos)) - pubDe(neto, c) - costoTotal;
  return { costoTotal, precio, neto, util, margen: neto ? util / neto : 0 };
}

export async function datosInforme(env, mes) {
  const db = env.DB, c = await getCfg(db);
  const [productos, ventas, campanas, gastos, pedidos, proveedores] = await Promise.all(["productos", "ventas", "campanas", "gastos", "pedidos", "proveedores"].map((x) => listCol(db, x)));
  const prodById = Object.fromEntries(productos.map((p) => [p.id, p]));
  const prev = shift(mes, -1), m3 = [shift(mes, -2), prev, mes];
  const agg = (ms) => {
    const set = new Set(ms), vs = ventas.filter((v) => set.has(mkey(v.fecha)));
    const z = { ventas: 0, iva: 0, costo: 0, com: 0, bruta: 0, unidades: 0 };
    const ped = new Set();
    for (const v of vs) { const r = calcVenta(v, c); z.ventas += r.total; z.iva += r.iva; z.costo += r.costo; z.com += r.com; z.bruta += r.util; z.unidades += num(v.cantidad); ped.add(v.pedidoId || v.id); }
    z.pedidos = ped.size;
    z.pub = campanas.filter((x) => set.has(mkey(x.inicio))).reduce((s, x) => s + num(x.inversion), 0);
    z.gastos = gastos.filter((g) => set.has(mkey(g.fecha))).reduce((s, g) => s + num(g.monto), 0);
    z.neta = z.bruta - z.pub - z.gastos; z.neto = z.ventas - z.iva;
    z.margen = z.neto ? z.neta / z.neto : 0; z.mbruto = z.neto ? (z.neto - z.costo) / z.neto : 0;
    z.ticket = z.pedidos ? z.ventas / z.pedidos : 0; z.roas = z.pub ? z.ventas / z.pub : 0;
    z.lineas = vs; return z;
  };
  const a = agg([mes]), b = agg([prev]), t3 = agg(m3);
  // 12 meses para la tendencia
  const tendencia = []; for (let i = 11; i >= 0; i--) { const k = shift(mes, -i); const r = agg([k]); tendencia.push({ k, ventas: r.ventas, neta: r.neta }); }
  while (tendencia.length > 3 && !tendencia[0].ventas && !tendencia[0].neta) tendencia.shift();
  // desgloses del mes
  const grupo = (fn) => { const g = {}; for (const v of a.lineas) { const k = fn(v) || "Sin dato"; const r = calcVenta(v, c); g[k] = g[k] || { ventas: 0, util: 0, unidades: 0 }; g[k].ventas += r.total; g[k].util += r.util; g[k].unidades += num(v.cantidad); } return Object.entries(g).sort((x, y) => y[1].ventas - x[1].ventas); };
  const porCat = grupo((v) => (prodById[v.productoId] || {}).categoria), porCanal = grupo((v) => v.canal), porPago = grupo((v) => v.pago);
  const porProd = grupo((v) => v.nombre).sort((x, y) => y[1].util - x[1].util);
  // punto de equilibrio
  const fl = (c.fijosLista || []).filter(aplicaFijo).reduce((s, x) => s + num(x.c), 0);
  const fijos = fl > 0 ? fl : gastos.filter((g) => m3.includes(mkey(g.fecha))).reduce((s, g) => s + num(g.monto), 0) / 3;
  const vis = productos.filter((p) => p.visible !== false);
  let mc = t3.ventas ? (t3.ventas - t3.iva - t3.costo - t3.com) / t3.ventas : 0;
  if (!t3.ventas && vis.length) mc = vis.reduce((s, p) => { const q = calcProd(p, c); return s + (q.precio ? (q.neto - q.costoTotal) / q.precio : 0); }, 0) / vis.length;
  const equilibrio = mc > 0 ? (fijos + a.pub) / mc : 0;
  // pedidos del mes
  const pedMes = pedidos.filter((p) => mkey(p.fecha) === mes);
  const est = {}; pedMes.forEach((p) => (est[p.estado] = (est[p.estado] || 0) + 1));
  const ent = pedidos.filter((p) => p.estado === "entregado" && mkey(p.f_entregado) === mes && p.fecha);
  const diasEntrega = ent.length ? ent.reduce((s, p) => s + Math.max(0, (Date.parse(p.f_entregado) - Date.parse(p.fecha)) / 864e5), 0) / ent.length : 0;
  // clientes
  const compras = {}; ventas.forEach((v) => { const k = String(v.cliente || "").trim().toLowerCase(); if (k) (compras[k] = compras[k] || new Set()).add(v.pedidoId || v.id); });
  const cliMes = [...new Set(a.lineas.map((v) => String(v.cliente || "").trim().toLowerCase()).filter(Boolean))];
  const recurrentes = cliMes.filter((k) => compras[k] && compras[k].size > 1).length;
  // inventario
  const vend = {}; ventas.forEach((v) => (vend[v.productoId] = (vend[v.productoId] || 0) + num(v.cantidad)));
  const finMes = new Date(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)).toISOString().slice(0, 10);
  const hace60 = new Date(Date.parse(finMes) - 60 * 864e5).toISOString().slice(0, 10);
  const conStock = productos.map((p) => ({ p, s: num(p.stockInicial) + num(p.entradas) - (vend[p.id] || 0) })).filter((x) => x.s > 0);
  const capital = conStock.reduce((s, x) => s + x.s * calcProd(x.p, c).costoTotal, 0);
  const dormidos = conStock.filter((x) => !ventas.some((v) => v.productoId === x.p.id && v.fecha >= hace60));
  const plataDormida = dormidos.reduce((s, x) => s + x.s * calcProd(x.p, c).costoTotal, 0);
  const margenBajo = vis.map((p) => ({ p, q: calcProd(p, c) })).filter((x) => x.q.margen < num(c.margenMin)).sort((x, y) => x.q.margen - y.q.margen);
  // visitas de la tienda
  const ini = Date.parse(mes + "-01T06:00:00Z"), fin = Date.parse(shift(mes, 1) + "-01T06:00:00Z");
  let web = null;
  try {
    const q = (sql) => db.prepare(sql).bind(ini, fin);
    const tot = await q("SELECT COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? AND ts<?").first();
    const por = (await q("SELECT tipo, COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? AND ts<? GROUP BY tipo").all()).results || [];
    const orig = (await q("SELECT COALESCE(NULLIF(ref,''),'Directo') r, COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? AND ts<? AND tipo='visita' GROUP BY r ORDER BY n DESC LIMIT 6").all()).results || [];
    const vistos = (await q("SELECT prod, COUNT(*) n FROM eventos WHERE ts>=? AND ts<? AND tipo='producto' AND prod IS NOT NULL GROUP BY prod ORDER BY n DESC LIMIT 8").all()).results || [];
    const busq = (await q("SELECT LOWER(q) q, COUNT(*) n FROM eventos WHERE ts>=? AND ts<? AND tipo='busqueda' AND q IS NOT NULL AND q<>'' GROUP BY LOWER(q) ORDER BY n DESC LIMIT 8").all()).results || [];
    const disp = (await q("SELECT COALESCE(disp,'Otro') d, COUNT(DISTINCT vid) n FROM eventos WHERE ts>=? AND ts<? GROUP BY d ORDER BY n DESC").all()).results || [];
    const t = Object.fromEntries(por.map((r) => [r.tipo, r.n]));
    web = { visitantes: (tot && tot.n) || 0, producto: t.producto || 0, carrito: t.carrito || 0, pedido: t.pedido || 0, whatsapp: t.whatsapp || 0, origen: orig, vistos: vistos.map((r) => [(prodById[r.prod] || {}).nombre || r.prod, r.n]), busquedas: busq.map((r) => [r.q, r.n]), dispositivos: disp };
  } catch { web = null; }
  // cumplimiento y proveedores
  const fe = c.fe || {};
  const factPend = fe.inscrita ? pedidos.filter((p) => ["pagado", "listo", "enviado", "entregado"].includes(p.estado) && !(p.factura && ["hecha", "no"].includes(p.factura.estado))).length : 0;
  const provAct = proveedores.filter((p) => p.estado === "activo").length;
  // prioridades para el mes siguiente
  const pr = [];
  if (!fe.inscrita) pr.push("Inscribirse en Hacienda (TRIBU-CR): es el paso que más riesgo le quita al negocio.");
  if (equilibrio && a.ventas < equilibrio) pr.push("Las ventas no cubrieron el punto de equilibrio (" + crc(equilibrio) + "). Impulse ventas con un anuncio medido, combos y los carritos por recuperar.");
  if (a.ventas && a.margen < num(c.margen)) pr.push("El margen neto (" + pct(a.margen) + ") quedó bajo el objetivo (" + pct(num(c.margen)) + "). Revise precios, costos y gastos.");
  if (margenBajo.length) pr.push(margenBajo.length + " producto(s) con margen bajo el mínimo: corrija el precio o sáquelos del catálogo.");
  if (dormidos.length) pr.push(dormidos.length + " producto(s) sin venderse en 60 días (" + crc(plataDormida) + " en inventario): liquídelos y no los recompre.");
  if (a.pub && a.roas < num(c.roas)) pr.push("La publicidad devolvió " + a.roas.toFixed(1).replace(".", ",") + "x, bajo el mínimo de " + c.roas + "x: pause o cambie los anuncios.");
  if (web && web.visitantes && web.pedido / web.visitantes < 0.02) pr.push("Pocas visitas terminan en pedido (" + pct(web.pedido / web.visitantes) + "): revise fotos, precios y escriba a los carritos abandonados.");
  if (factPend) pr.push(factPend + " pedido(s) pagados sin factura electrónica.");
  if (provAct < 2) pr.push("Depende de un solo proveedor: avance con los que tiene por contactar.");
  if (b.ventas && a.ventas < b.ventas) pr.push("Las ventas bajaron " + (Math.abs(dlt(a.ventas, b.ventas)) * 100).toFixed(1).replace(".", ",") + " % frente a " + mesNombre(prev) + ".");
  return { c, mes, prev, a, b, t3, tendencia, porCat, porCanal, porPago, porProd, fijos, mc, equilibrio, est, pedMes, diasEntrega, cliMes, recurrentes, capital, conStock, dormidos, plataDormida, margenBajo, vis, web, fe, factPend, provAct, proveedores, campanas: campanas.filter((x) => mkey(x.inicio) === mes), gastosMes: gastos.filter((g) => mkey(g.fecha) === mes), pr };
}

// ---------- PDF ----------
const INK = rgb(0.08, 0.08, 0.09), MUTED = rgb(0.42, 0.42, 0.46), LINE = rgb(0.88, 0.88, 0.91), IRIS = rgb(0.36, 0.36, 0.84), GOOD = rgb(0.12, 0.5, 0.3), BAD = rgb(0.72, 0.18, 0.18), SOFT = rgb(0.95, 0.95, 0.97);
// quita caracteres que las fuentes estándar del PDF no pueden dibujar (emojis, ₡, comillas raras)
const limpio = (s) => String(s ?? "").replace(/₡/g, "¢").replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/…/g, "...").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");

export async function informePDF(env, mes) {
  const D = await datosInforme(env, mes);
  const pdf = await PDFDocument.create();
  pdf.setTitle("Informe " + mesNombre(mes) + " - " + limpio(D.c.nombre)); pdf.setAuthor(limpio(D.c.nombre)); pdf.setCreator("Panel de Pegasus Hyper");
  const F = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 48, CW = W - 2 * M;
  let page, y, nPag = 0;
  const pie = () => { page.drawText(limpio(D.c.nombre + " · Informe de " + mesNombre(mes)), { x: M, y: 28, size: 8, font: F, color: MUTED }); page.drawText("Página " + nPag, { x: W - M - F.widthOfTextAtSize("Página " + nPag, 8), y: 28, size: 8, font: F, color: MUTED }); };
  const nueva = () => { if (page) pie(); page = pdf.addPage([W, H]); nPag++; y = H - M; };
  const need = (h) => { if (y - h < 50) nueva(); };
  const text = (s, o = {}) => { const f = o.bold ? B : F, size = o.size || 10; page.drawText(limpio(s), { x: o.x ?? M, y, size, font: f, color: o.color || INK }); };
  const wrap = (s, size, f, maxW) => { const out = []; for (const par of limpio(s).split("\n")) { let line = ""; for (const w of par.split(" ")) { const t = line ? line + " " + w : w; if (f.widthOfTextAtSize(t, size) > maxW && line) { out.push(line); line = w; } else line = t; } out.push(line); } return out; };
  const para = (s, o = {}) => { const size = o.size || 10, f = o.bold ? B : F; for (const l of wrap(s, size, f, o.w || CW)) { need(size + 4); page.drawText(l, { x: o.x ?? M, y: y - size, size, font: f, color: o.color || INK }); y -= size + 4; } };
  const titulo = (s) => { need(48); y -= 14; page.drawText(limpio(s).toUpperCase(), { x: M, y: y - 11, size: 11, font: B, color: IRIS }); y -= 18; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: LINE }); y -= 10; };
  const right = (s, xr, size, f, color) => page.drawText(limpio(s), { x: xr - f.widthOfTextAtSize(limpio(s), size), y: y - size, size, font: f, color: color || INK });
  // tabla: cols = [{t, w, al:"r"}]
  const tabla = (cols, rows, o = {}) => {
    const size = o.size || 9;
    const fila = (cells, bold, bg) => {
      const lines = cells.map((cv, i) => wrap(String(cv ?? ""), size, bold ? B : F, cols[i].w - 6));
      const h = Math.max(...lines.map((l) => l.length)) * (size + 3) + 6;
      need(h);
      if (bg) page.drawRectangle({ x: M, y: y - h, width: CW, height: h, color: bg });
      let x = M;
      cells.forEach((_, i) => { lines[i].forEach((l, j) => { const f = bold ? B : F; const yy = y - 4 - size - j * (size + 3); const xx = cols[i].al === "r" ? x + cols[i].w - 3 - f.widthOfTextAtSize(l, size) : x + 3; page.drawText(l, { x: xx, y: yy, size, font: f, color: bold ? MUTED : INK }); }); x += cols[i].w; });
      y -= h; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE });
    };
    fila(cols.map((c) => c.t), true, SOFT);
    if (!rows.length) { need(16); page.drawText("Sin datos en este mes.", { x: M + 3, y: y - 12, size: size, font: F, color: MUTED }); y -= 18; return; }
    rows.forEach((r) => fila(r, false));
    y -= 6;
  };
  const kpis = (items) => { // tarjetas de 3 por fila
    const cw = (CW - 16) / 3, h = 58;
    for (let i = 0; i < items.length; i += 3) {
      need(h + 8);
      items.slice(i, i + 3).forEach(([lab, val, nota, col], j) => {
        const x = M + j * (cw + 8);
        page.drawRectangle({ x, y: y - h, width: cw, height: h, color: SOFT });
        page.drawText(limpio(lab).toUpperCase(), { x: x + 10, y: y - 16, size: 7.5, font: B, color: MUTED });
        page.drawText(limpio(val), { x: x + 10, y: y - 35, size: 15, font: B, color: INK });
        if (nota) page.drawText(limpio(nota), { x: x + 10, y: y - 49, size: 8, font: F, color: col || MUTED });
      });
      y -= h + 8;
    }
  };
  const barras = (rows, fmt) => { // barras horizontales simples
    const max = Math.max(1, ...rows.map((r) => r[1]));
    for (const [lab, v] of rows) { need(18); const lw = 150; page.drawText(wrap(lab, 9, F, lw - 6)[0], { x: M, y: y - 11, size: 9, font: F, color: INK }); const bw = (CW - lw - 90) * (v / max); page.drawRectangle({ x: M + lw, y: y - 12, width: Math.max(1, bw), height: 9, color: IRIS }); page.drawText(limpio(fmt(v)), { x: M + lw + bw + 6, y: y - 11, size: 9, font: F, color: MUTED }); y -= 17; }
    y -= 4;
  };
  const { a, b, c } = D;
  const colD = (d, inv) => (Math.abs(d) < 0.005 ? MUTED : (inv ? d < 0 : d > 0) ? GOOD : BAD);

  // portada / resumen
  nueva();
  page.drawRectangle({ x: 0, y: H - 150, width: W, height: 150, color: rgb(0.043, 0.043, 0.055) });
  page.drawText(limpio(c.nombre || "Pegasus Hyper").toUpperCase(), { x: M, y: H - 60, size: 11, font: B, color: rgb(0.66, 0.66, 0.94) });
  page.drawText("Informe de " + mesNombre(mes), { x: M, y: H - 95, size: 24, font: B, color: rgb(1, 1, 1) });
  page.drawText("Funcionamiento de la empresa · generado el " + new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10).split("-").reverse().join("/"), { x: M, y: H - 118, size: 10, font: F, color: rgb(0.8, 0.8, 0.85) });
  y = H - 175;
  titulo("Resumen del mes");
  kpis([
    ["Ventas", crc(a.ventas), flecha(dlt(a.ventas, b.ventas)) + " vs " + MESES[+D.prev.slice(5, 7) - 1], colD(dlt(a.ventas, b.ventas))],
    ["Utilidad neta", crc(a.neta), flecha(dlt(a.neta, b.neta)) + " vs mes anterior", colD(dlt(a.neta, b.neta))],
    ["Margen neto", pct(a.margen), "objetivo " + pct(num(c.margen)), a.margen >= num(c.margen) ? GOOD : BAD],
    ["Pedidos entregados", String(a.pedidos), a.unidades + " unidades"],
    ["Ticket promedio", crc(a.ticket), flecha(dlt(a.ticket, b.ticket)) + " vs mes anterior", colD(dlt(a.ticket, b.ticket))],
    ["Punto de equilibrio", crc(D.equilibrio), D.equilibrio ? (a.ventas >= D.equilibrio ? "cubierto" : "faltaron " + crc(D.equilibrio - a.ventas)) : "sin datos", D.equilibrio ? (a.ventas >= D.equilibrio ? GOOD : BAD) : MUTED],
  ]);
  titulo("Prioridades para el próximo mes");
  if (D.pr.length) D.pr.slice(0, 8).forEach((s, i) => para((i + 1) + ". " + s)); else para("No hay alertas importantes. Mantenga la rutina y siga midiendo.", { color: MUTED });

  titulo("Estado de resultados");
  const fila = (l, v, vb, bold) => [l, crc(v), crc(vb), flecha(dlt(v, vb))];
  tabla([{ t: "Concepto", w: 200 }, { t: mesNombre(mes), w: 100, al: "r" }, { t: mesNombre(D.prev), w: 100, al: "r" }, { t: "Cambio", w: CW - 400, al: "r" }], [
    fila("Ventas brutas", a.ventas, b.ventas), fila("(-) IVA", a.iva, b.iva), fila("Ventas netas", a.neto, b.neto), fila("(-) Costo de lo vendido", a.costo, b.costo),
    fila("Utilidad bruta", a.neto - a.costo, b.neto - b.costo), fila("(-) Comisiones de pago", a.com, b.com), fila("(-) Publicidad", a.pub, b.pub), fila("(-) Gastos operativos", a.gastos, b.gastos), fila("Utilidad neta", a.neta, b.neta),
  ]);
  para("Margen bruto " + pct(a.mbruto) + " · margen neto " + pct(a.margen) + ". Las ventas se cuentan cuando el pedido se marca como entregado.", { size: 8.5, color: MUTED });

  titulo("Tendencia de 12 meses");
  tabla([{ t: "Mes", w: 140 }, { t: "Ventas", w: 120, al: "r" }, { t: "Utilidad neta", w: 120, al: "r" }, { t: "Margen", w: CW - 380, al: "r" }], D.tendencia.map((r) => [mesNombre(r.k), crc(r.ventas), crc(r.neta), r.ventas ? pct(r.neta / (r.ventas || 1)) : "-"]), { size: 8.5 });

  titulo("Apartados del mes (a dónde va cada colón)");
  const neto = a.ventas - a.iva, gf = num(c.fijos) ? neto * num(c.fijos) : Math.min(D.fijos, neto), pb = neto * num(c.publicidad);
  const ap = [["Reposición de producto", a.costo], ["IVA (es de Hacienda)", a.iva], ["Comisiones", a.com], ["Gastos fijos", gf], ["Publicidad", pb]];
  ap.push(["Ganancia (sueldo y reinversión)", Math.max(0, a.ventas - ap.reduce((s, x) => s + x[1], 0))]);
  barras(ap, crc);

  titulo("Ventas por categoría");
  tabla([{ t: "Categoría", w: 200 }, { t: "Unidades", w: 70, al: "r" }, { t: "Ventas", w: 110, al: "r" }, { t: "Utilidad", w: CW - 380, al: "r" }], D.porCat.map(([k, v]) => [k, String(v.unidades), crc(v.ventas), crc(v.util)]));
  titulo("Productos que más dejaron");
  tabla([{ t: "Producto", w: 250 }, { t: "Unid.", w: 50, al: "r" }, { t: "Ventas", w: 100, al: "r" }, { t: "Utilidad", w: CW - 400, al: "r" }], D.porProd.slice(0, 12).map(([k, v]) => [k, String(v.unidades), crc(v.ventas), crc(v.util)]), { size: 8.5 });
  titulo("Canales y formas de pago");
  tabla([{ t: "Canal", w: 200 }, { t: "Ventas", w: 110, al: "r" }, { t: "Participación", w: CW - 310, al: "r" }], D.porCanal.map(([k, v]) => [k, crc(v.ventas), pct(a.ventas ? v.ventas / a.ventas : 0)]));
  tabla([{ t: "Forma de pago", w: 200 }, { t: "Ventas", w: 110, al: "r" }, { t: "Participación", w: CW - 310, al: "r" }], D.porPago.map(([k, v]) => [k, crc(v.ventas), pct(a.ventas ? v.ventas / a.ventas : 0)]));

  titulo("Clientes y pedidos");
  const pm = D.pedMes.length, canc = D.est.cancelado || 0;
  kpis([
    ["Clientes que compraron", String(D.cliMes.length), D.recurrentes + " ya habían comprado antes"],
    ["Pedidos recibidos", String(pm), canc + " cancelados (" + pct(pm ? canc / pm : 0) + ")"],
    ["Tiempo de entrega", D.diasEntrega ? D.diasEntrega.toFixed(1).replace(".", ",") + " días" : "-", "del pedido a la entrega"],
  ]);
  const ESTN = { nuevo: "Sin pagar", pagado: "Pagado", listo: "Listo para enviar", enviado: "Enviado", entregado: "Entregado", cancelado: "Cancelado" };
  tabla([{ t: "Estado de los pedidos del mes", w: 300 }, { t: "Cantidad", w: CW - 300, al: "r" }], Object.entries(D.est).map(([k, v]) => [ESTN[k] || k, String(v)]));

  titulo("Tienda en línea");
  if (D.web && D.web.visitantes) {
    const w = D.web;
    kpis([
      ["Visitantes", String(w.visitantes), "personas distintas"],
      ["Agregaron al carrito", String(w.carrito), pct(w.carrito / w.visitantes) + " de las visitas"],
      ["Hicieron pedido", String(w.pedido), "conversión " + pct(w.pedido / w.visitantes)],
    ]);
    barras([["Visitaron la tienda", w.visitantes], ["Vieron un producto", w.producto], ["Agregaron al carrito", w.carrito], ["Hicieron pedido", w.pedido], ["Escribieron por WhatsApp", w.whatsapp]], (v) => String(v));
    if (w.origen.length) tabla([{ t: "De dónde llegaron", w: 300 }, { t: "Visitantes", w: CW - 300, al: "r" }], w.origen.map((r) => [r.r, String(r.n)]));
    if (w.vistos.length) tabla([{ t: "Productos más vistos", w: 380 }, { t: "Vistas", w: CW - 380, al: "r" }], w.vistos.map(([k, n]) => [k, String(n)]));
    if (w.busquedas.length) tabla([{ t: "Lo que más buscaron", w: 380 }, { t: "Veces", w: CW - 380, al: "r" }], w.busquedas.map(([k, n]) => [k, String(n)]));
  } else para("No hay visitas registradas en este mes.", { color: MUTED });

  titulo("Publicidad");
  kpis([["Invertido", crc(a.pub), D.campanas.length + " anuncio(s)"], ["Retorno", a.pub ? a.roas.toFixed(1).replace(".", ",") + "x" : "-", "mínimo " + c.roas + "x", a.pub ? (a.roas >= num(c.roas) ? GOOD : BAD) : MUTED], ["Costo por pedido", a.pub && a.pedidos ? crc(a.pub / a.pedidos) : "-", "inversión ÷ pedidos"]]);
  if (D.campanas.length) tabla([{ t: "Anuncio", w: 200 }, { t: "Inversión", w: 90, al: "r" }, { t: "Ventas", w: 60, al: "r" }, { t: "Ingresos", w: 90, al: "r" }, { t: "Retorno", w: CW - 440, al: "r" }], D.campanas.map((x) => [x.nombre, crc(num(x.inversion)), String(num(x.ventas)), crc(num(x.ingresos)), num(x.inversion) ? (num(x.ingresos) / num(x.inversion)).toFixed(1).replace(".", ",") + "x" : "-"]));

  titulo("Gastos del mes");
  tabla([{ t: "Concepto", w: 220 }, { t: "Categoría", w: 150 }, { t: "Monto", w: CW - 370, al: "r" }], D.gastosMes.sort((x, y) => num(y.monto) - num(x.monto)).map((g) => [g.concepto, g.categoria, crc(num(g.monto))]));
  para("Gastos fijos considerados para el punto de equilibrio: " + crc(D.fijos) + " al mes. Margen de contribución: " + pct(D.mc) + ".", { size: 8.5, color: MUTED });

  titulo("Inventario y catálogo");
  kpis([
    ["Capital en inventario", crc(D.capital), D.conStock.length + " productos con stock"],
    ["Plata dormida", crc(D.plataDormida), D.dormidos.length + " sin vender en 60 días", D.dormidos.length ? BAD : MUTED],
    ["Productos en la tienda", String(D.vis.length), D.margenBajo.length + " con margen bajo", D.margenBajo.length ? BAD : MUTED],
  ]);
  if (D.margenBajo.length) tabla([{ t: "Producto con margen bajo", w: 260 }, { t: "Precio", w: 80, al: "r" }, { t: "Costo", w: 80, al: "r" }, { t: "Margen", w: CW - 420, al: "r" }], D.margenBajo.slice(0, 12).map((x) => [x.p.nombre, crc(x.q.precio), crc(x.q.costoTotal), pct(x.q.margen)]), { size: 8.5 });
  if (D.dormidos.length) tabla([{ t: "Producto sin vender en 60 días", w: 300 }, { t: "Unidades", w: 70, al: "r" }, { t: "A costo", w: CW - 370, al: "r" }], D.dormidos.slice(0, 12).map((x) => [x.p.nombre, String(x.s), crc(x.s * calcProd(x.p, c).costoTotal)]), { size: 8.5 });

  titulo("Proveedores y cumplimiento");
  tabla([{ t: "Punto", w: 260 }, { t: "Estado", w: CW - 260 }], [
    ["Inscripción en Hacienda", D.fe.inscrita ? "Inscrita" : "Pendiente"],
    ["Facturas electrónicas pendientes", D.fe.inscrita ? String(D.factPend) : "Se activa al inscribirse"],
    ["Proveedores activos", String(D.provAct) + " de " + D.proveedores.length + " en la lista"],
    ["Respaldo automático", "Diario, últimos 30 días guardados"],
  ]);
  pie();
  return { bytes: await pdf.save(), datos: D };
}

// ---------- correo (Cloudflare Email Routing) ----------
const b64 = (u8) => { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s).replace(/.{76}/g, "$&\r\n"); };
const b64txt = (s) => b64(new TextEncoder().encode(s));
const hdr = (s) => "=?UTF-8?B?" + btoa(String.fromCharCode(...new TextEncoder().encode(s))) + "?=";

export async function enviarInforme(env, mes, destino) {
  if (!env.CORREO) return { ok: false, error: "El envío por correo todavía no está activado en Cloudflare." };
  const c = await getCfg(env.DB);
  const to = String(destino || c.informeCorreo || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return { ok: false, error: "Falta el correo de destino en Ajustes." };
  const from = "informes@" + (env.DOMINIO || "pegasushyper.com");
  const { bytes, datos: D } = await informePDF(env, mes);
  const nombre = "Informe-" + (c.nombre || "Pegasus Hyper").replace(/\s+/g, "-") + "-" + mes + ".pdf";
  const cuerpo = "Hola,\n\nAdjunto el informe de " + mesNombre(mes) + " de " + (c.nombre || "Pegasus Hyper") + ".\n\n" +
    "Ventas: " + crc(D.a.ventas) + " (" + flecha(dlt(D.a.ventas, D.b.ventas)) + " vs mes anterior)\n" +
    "Utilidad neta: " + crc(D.a.neta) + "\nMargen neto: " + pct(D.a.margen) + "\nPedidos entregados: " + D.a.pedidos + "\n\n" +
    (D.pr.length ? "Prioridades:\n" + D.pr.slice(0, 5).map((s, i) => (i + 1) + ". " + s).join("\n") + "\n\n" : "") +
    "El detalle completo está en el PDF adjunto.\n\nPanel de " + (c.nombre || "Pegasus Hyper");
  const bnd = "ph-" + crypto.randomUUID();
  const raw = [
    "From: " + hdr(c.nombre || "Pegasus Hyper") + " <" + from + ">", "To: " + to, "Subject: " + hdr("Informe de " + mesNombre(mes) + " · " + (c.nombre || "Pegasus Hyper")),
    "Date: " + new Date().toUTCString(), "Message-ID: <" + crypto.randomUUID() + "@" + from.split("@")[1] + ">", "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="' + bnd + '"', "", "--" + bnd, 'Content-Type: text/plain; charset="UTF-8"', "Content-Transfer-Encoding: base64", "", b64txt(cuerpo), "",
    "--" + bnd, 'Content-Type: application/pdf; name="' + nombre + '"', 'Content-Disposition: attachment; filename="' + nombre + '"', "Content-Transfer-Encoding: base64", "", b64(bytes), "", "--" + bnd + "--", "",
  ].join("\r\n");
  const { EmailMessage } = await import("cloudflare:email");
  await env.CORREO.send(new EmailMessage(from, to, raw));
  await putDoc(env.DB, "sistema", "informe-" + mes, { enviado: new Date().toISOString(), a: to });
  return { ok: true, a: to };
}

// se llama desde el cron diario: el día 1 (o el primer día que corra en el mes) manda el informe del mes anterior
export async function informeMensual(env) {
  const hoy = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10), mes = shift(hoy.slice(0, 7), -1);
  if (+hoy.slice(8, 10) > 7) return null; // solo en la primera semana del mes
  if (await getDoc(env.DB, "sistema", "informe-" + mes)) return null;
  const c = await getCfg(env.DB);
  if (!env.CORREO || !c.informeCorreo) return null;
  const r = await enviarInforme(env, mes);
  return r.ok ? "informe de " + mesNombre(mes) + " enviado a " + r.a : "no se pudo enviar el informe: " + r.error;
}
