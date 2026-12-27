// Desglose de un pedido en PDF: lo recibe el cliente por WhatsApp (enlace) y lo puede bajar desde su cuenta.
import { PDFDocument, StandardFonts, rgb } from "./vendor/pdf-lib.esm.min.js";

const INK = rgb(0.08, 0.08, 0.09), MUTED = rgb(0.42, 0.42, 0.46), LINE = rgb(0.88, 0.88, 0.91), IRIS = rgb(0.36, 0.36, 0.84), SOFT = rgb(0.96, 0.96, 0.98), DARK = rgb(0.078, 0.078, 0.086), NAVY = rgb(0.118, 0.169, 0.271);
// las fuentes estándar del PDF no tienen el símbolo ₡, por eso se usa ¢ como en los recibos
const limpio = (s) => String(s ?? "").replace(/₡/g, "¢").replace(/[″]/g, '"').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/[–—]/g, "-").replace(/…/g, "...").replace(/[^\x20-\x7E\xA0-\xFF\n]/g, "");
const num = (v) => { const x = parseFloat(String(v ?? "").replace(/[^\d.\-]/g, "")); return isFinite(x) ? x : 0; };
const crc = (v) => "¢" + Math.round(v || 0).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
const EST = { nuevo: "Recibido - pendiente de pago", pagado: "Pago confirmado", listo: "Preparando envío", enviado: "Enviado", entregado: "Entregado", cancelado: "Cancelado" };
const fecha = (f) => { const m = String(f || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(f || ""); };
const ced = (v) => { const d = String(v || "").replace(/\D/g, ""); return d.length === 9 ? d[0] + "-" + d.slice(1, 5) + "-" + d.slice(5) : d.length === 10 ? d[0] + "-" + d.slice(1, 4) + "-" + d.slice(4) : d; };

export async function pedidoPDF(p, cfg, cli) {
  cli = cli || {};
  const pdf = await PDFDocument.create();
  const tienda = cfg.nombre || "Pegasus Hyper";
  pdf.setTitle(limpio("Pedido " + p.codigo + " - " + tienda)); pdf.setAuthor(limpio(tienda)); pdf.setCreator(limpio(tienda));
  const F = await pdf.embedFont(StandardFonts.Helvetica), B = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 44, CW = W - 2 * M;
  let page = pdf.addPage([W, H]), y = H;
  const t = (s, x, yy, size, f, color) => page.drawText(limpio(s), { x, y: yy, size, font: f || F, color: color || INK });
  const tr = (s, xr, yy, size, f, color) => { const z = limpio(s); page.drawText(z, { x: xr - (f || F).widthOfTextAtSize(z, size), y: yy, size, font: f || F, color: color || INK }); };
  const wrap = (s, size, f, maxW) => { const out = []; for (const par of limpio(s).split("\n")) { let line = ""; for (const w of par.split(" ")) { const tt = line ? line + " " + w : w; if (f.widthOfTextAtSize(tt, size) > maxW && line) { out.push(line); line = w; } else line = tt; } out.push(line); } return out; };
  const nueva = () => { page = pdf.addPage([W, H]); y = H - M; };
  const need = (h) => { if (y - h < 70) nueva(); };

  // encabezado
  page.drawRectangle({ x: 0, y: H - 96, width: W, height: 96, color: DARK });
  page.drawRectangle({ x: 0, y: H - 100, width: W, height: 4, color: IRIS });
  t("PEGASUS HYPER", M, H - 50, 20, B, rgb(1, 1, 1));
  t("DESGLOSE DE PEDIDO", M, H - 68, 8.5, B, rgb(0.73, 0.72, 0.94));
  tr("Pedido " + p.codigo, W - M, H - 50, 16, B, rgb(1, 1, 1));
  tr(fecha(p.fecha), W - M, H - 68, 10, F, rgb(0.84, 0.84, 0.97));
  y = H - 130;

  const seccion = (s) => { need(40); page.drawRectangle({ x: M, y: y + 3, width: 12, height: 3, color: IRIS }); t(s.toUpperCase(), M + 18, y, 9.5, B); y -= 16; };
  // cuadros de datos en columnas
  const cuadros = (L, cols) => {
    const gap = 8, w = (CW - gap * (cols - 1)) / cols;
    for (let i = 0; i < L.length; i += cols) {
      const fila = L.slice(i, i + cols);
      const lineas = fila.map(([, v, span]) => wrap(v || "-", 10.5, B, w * (span || 1) + gap * ((span || 1) - 1) - 20));
      const h = 26 + Math.max(...lineas.map((l) => l.length)) * 13;
      need(h + 8);
      let x = M;
      fila.forEach(([l, v, span], k) => {
        const ww = w * (span || 1) + gap * ((span || 1) - 1);
        page.drawRectangle({ x, y: y - h, width: ww, height: h, color: SOFT });
        t(l.toUpperCase(), x + 10, y - 15, 7.5, B, MUTED);
        lineas[k].forEach((ln, j) => t(ln, x + 10, y - 30 - j * 13, 10.5, B));
        x += ww + gap;
      });
      y -= h + gap;
    }
    y -= 8;
  };

  const lugar = [p.distrito || cli.distrito, p.canton || cli.canton, p.provincia || cli.provincia].filter(Boolean).join(", ");
  seccion("Cliente");
  cuadros([["Nombre completo", p.facturaNombre || p.cliente || cli.nombre], ["Cédula", ced(p.cedula || cli.cedula)], ["Teléfono", p.telefono || cli.telefono],
    ["Correo", p.correo || p.clienteUsuario || cli.usuario], ["Dirección de entrega", [lugar, p.direccion || cli.direccion].filter(Boolean).join(" - "), 2]], 3);

  seccion("Pedido");
  cuadros([["Número de pedido", p.codigo], ["Fecha", fecha(p.fecha)], ["Estado", EST[p.estado] || p.estado], ["Forma de pago", p.pago], ["Envío", p.envio || "Sin envío"], ["Número de guía", p.guia || "-"]], 3);

  // desglose
  seccion("Desglose");
  const cx = { cant: M + CW * 0.62, pu: M + CW * 0.82, st: W - M };
  const encabezado = () => { t("PRODUCTO", M, y, 7.5, B, MUTED); tr("CANT.", cx.cant, y, 7.5, B, MUTED); tr("PRECIO SIN IVA", cx.pu, y, 7.5, B, MUTED); tr("SUBTOTAL SIN IVA", cx.st, y, 7.5, B, MUTED); y -= 8; page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.8, color: LINE }); y -= 14; };
  encabezado();
  // los precios de la tienda ya traen el IVA (13 %): en el desglose se muestran sin IVA y el impuesto se suma al final
  let sub = 0, subNeto = 0;
  for (const it of p.items || []) {
    const ls = wrap(it.nombre || "", 10, F, CW * 0.52), h = ls.length * 12 + 8;
    if (y - h < 70) { nueva(); encabezado(); }
    ls.forEach((l, j) => t(l, M, y - j * 12, 10));
    const q = num(it.cantidad), pu = num(it.precio), neto = Math.round(q * pu / 1.13); sub += q * pu; subNeto += neto;
    tr(String(q), cx.cant, y, 10); tr(crc(pu / 1.13), cx.pu, y, 10); tr(crc(neto), cx.st, y, 10, B);
    y -= h; page.drawLine({ start: { x: M, y: y + 6 }, end: { x: W - M, y: y + 6 }, thickness: 0.5, color: LINE });
  }
  const envio = num(p.envioCosto), envNeto = Math.round(envio / 1.13), total = sub + envio, iva = total - subNeto - envNeto;
  const fila = (l, v, bold) => { need(18); t(l, M + CW * 0.45, y, 10, bold ? B : F, bold ? INK : MUTED); tr(v, W - M, y, 10, bold ? B : F); y -= 16; };
  y -= 4; fila("Subtotal sin IVA", crc(subNeto)); if (envio) fila("Envío sin IVA", crc(envNeto)); fila("IVA (13 %)", crc(iva)); page.drawLine({ start: { x: M + CW * 0.45, y: y + 11 }, end: { x: W - M, y: y + 11 }, thickness: 0.6, color: LINE });
  need(50); y -= 4;
  page.drawRectangle({ x: M, y: y - 34, width: CW, height: 40, color: NAVY });
  t("TOTAL DEL PEDIDO", M + 16, y - 18, 9, B, rgb(0.73, 0.72, 0.94));
  tr(crc(total), W - M - 16, y - 21, 18, B, rgb(1, 1, 1));
  y -= 58;

  // cómo pagar
  if (p.estado === "nuevo" || !p.estado) {
    seccion("Cómo pagar");
    const L = [(cfg.datosPago ? cfg.datosPago + "\n" : "") + "Pague el total por SINPE Móvil o transferencia e indique el número de pedido " + p.codigo + ".",
      "Después suba el comprobante en pegasushyper.com > Mi cuenta > Mis pedidos, o envíelo por este mismo chat de WhatsApp."];
    for (const par of L) for (const ln of wrap(par, 10, F, CW)) { need(14); t(ln, M, y, 10); y -= 14; }
    y -= 6;
  }
  if (p.notas) { seccion("Notas"); for (const ln of wrap(p.notas, 10, F, CW)) { need(14); t(ln, M, y, 10); y -= 14; } }

  // pie en todas las páginas
  const pages = pdf.getPages();
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: M, y: 48 }, end: { x: W - M, y: 48 }, thickness: 0.6, color: LINE });
    pg.drawText(limpio(tienda + " - pegasushyper.com - WhatsApp " + String(cfg.whatsapp || "").replace(/^506/, "")), { x: M, y: 34, size: 8, font: F, color: MUTED });
    const pgTxt = "Página " + (i + 1) + " de " + pages.length;
    pg.drawText(limpio(pgTxt), { x: W - M - F.widthOfTextAtSize(limpio(pgTxt), 8), y: 34, size: 8, font: F, color: MUTED });
  });
  return await pdf.save();
}
