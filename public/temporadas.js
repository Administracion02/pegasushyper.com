/* Temas de temporada de Pegasus Hyper.
   Calendario de Costa Rica (hora de Costa Rica), colores, textos, ilustraciones y animaciones.
   La tienda escoge el tema solo según la fecha; desde el panel se puede fijar uno o apagarlos.
   Para ver uno en particular: pegasushyper.com/?tema=navidad (o rebajas, escolar, viernesnegro…) */
(function () {
  "use strict";
  const DIA = 864e5;
  const D = (y, m, d) => Date.UTC(y, m - 1, d);
  // n-ésimo día de la semana (0 = domingo) de un mes
  const nth = (y, m, wd, n) => { const f = new Date(D(y, m, 1)).getUTCDay(); return D(y, m, 1 + ((wd - f + 7) % 7) + (n - 1) * 7); };
  function hoyCR() {
    const s = new Date().toLocaleDateString("en-CA", { timeZone: "America/Costa_Rica" });
    const [y, m, d] = s.split("-").map(Number); return D(y, m, d);
  }
  // [id, desde, hasta, fecha del evento para la cuenta regresiva]
  function calendario(y) {
    const bf = nth(y, 11, 4, 4) + DIA;          // viernes negro: el día después del 4.º jueves de noviembre
    const papa = nth(y, 6, 0, 3);               // día del padre en Costa Rica: 3.er domingo de junio
    return [
      ["anionuevo", D(y, 1, 1), D(y, 1, 1), D(y, 1, 1)],
      ["rebajas", D(y, 1, 2), D(y, 1, 18), null],
      ["escolar", D(y, 1, 19), D(y, 2, 9), null],
      ["amor", D(y, 2, 10), D(y, 2, 14), D(y, 2, 14)],
      ["padre", papa - 13 * DIA, papa, papa],
      ["madre", D(y, 8, 1), D(y, 8, 15), D(y, 8, 15)],
      ["independencia", D(y, 9, 1), D(y, 9, 15), D(y, 9, 15)],
      ["viernesnegro", bf - 4 * DIA, bf + 3 * DIA, null],
      ["navidad", bf + 4 * DIA, D(y, 12, 25), D(y, 12, 25)],
      ["anionuevo", D(y, 12, 26), D(y, 12, 31), D(y + 1, 1, 1)]
    ];
  }
  function porFecha(t) {
    t = t == null ? hoyCR() : t;
    const c = calendario(new Date(t).getUTCFullYear()).find(x => t >= x[1] && t <= x[2]);
    return c ? { id: c[0], desde: c[1], hasta: c[2], evento: c[3] } : null;
  }
  // próxima vez que toca un tema (para el panel y para la vista previa)
  function proxima(id, t) {
    t = t == null ? hoyCR() : t;
    const y = new Date(t).getUTCFullYear();
    const c = [...calendario(y), ...calendario(y + 1)].find(x => x[0] === id && x[2] >= t);
    return c ? { id, desde: c[1], hasta: c[2], evento: c[3] } : null;
  }

  /* ---------- ilustraciones (originales, en SVG) ---------- */
  const ART = {
    navidad: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><defs><linearGradient id="tmA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3fae6a"/><stop offset="1" stop-color="#16673b"/></linearGradient><linearGradient id="tmB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ffd9de"/></linearGradient></defs>' +
      '<g class="ta-float"><path d="M190 40 120 140h30L100 215h35L80 290h220l-55-75h35l-50-75h30z" fill="url(#tmA)"/><rect x="176" y="290" width="28" height="34" rx="4" fill="#7a4a2b"/>' +
      '<path d="M120 140q70 22 140 0M100 215q90 26 180 0" stroke="#f6d36b" stroke-width="3" fill="none" stroke-dasharray="2 9" stroke-linecap="round"/>' +
      '<g class="ta-tw"><path d="m190 14 7 15 16 2-12 11 3 16-14-8-14 8 3-16-12-11 16-2z" fill="#ffd34d"/></g>' +
      [[150, 128, "#ff4d5e", 0], [222, 120, "#ffd34d", .4], [135, 200, "#ffd34d", .8], [205, 182, "#ffffff", 1.2], [248, 206, "#ff4d5e", .6], [120, 270, "#ffffff", 1], [180, 250, "#ff4d5e", .2], [262, 268, "#ffd34d", 1.4]].map(o => '<circle class="ta-tw" style="animation-delay:' + o[3] + 's" cx="' + o[0] + '" cy="' + o[1] + '" r="7" fill="' + o[2] + '"/>').join("") + '</g>' +
      '<g class="ta-float" style="animation-delay:-1.5s"><rect x="268" y="244" width="96" height="80" rx="8" fill="url(#tmB)"/><rect x="260" y="230" width="112" height="24" rx="6" fill="#fff"/><rect x="306" y="230" width="18" height="94" fill="#d4213a"/><rect x="260" y="236" width="112" height="12" fill="#d4213a" opacity=".9"/><path d="M315 230c-18-26-44-14-30 0zM315 230c18-26 44-14 30 0z" fill="#d4213a"/></g></svg>',
    anionuevo: y => '<svg viewBox="0 0 400 360" aria-hidden="true"><defs><linearGradient id="tmG" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff3c4"/><stop offset=".55" stop-color="#e8c766"/><stop offset="1" stop-color="#b8892a"/></linearGradient></defs>' +
      '<g class="ta-float"><text x="200" y="215" text-anchor="middle" font-family="Jost,Futura,Avenir Next,Segoe UI,sans-serif" font-weight="800" font-size="118" letter-spacing="2" fill="url(#tmG)">' + y + '</text>' +
      '<text x="200" y="262" text-anchor="middle" font-family="Figtree,Segoe UI,sans-serif" font-weight="700" font-size="20" letter-spacing="9" fill="#fff" opacity=".85">FELIZ AÑO NUEVO</text></g>' +
      [[70, 90, 1], [330, 70, 1.3], [300, 300, .8], [90, 290, 1.1], [200, 60, .9], [360, 190, .7], [40, 190, .9]].map((s, i) => '<g class="ta-tw" style="animation-delay:' + (i * .35) + 's;transform-origin:' + s[0] + 'px ' + s[1] + 'px"><path transform="translate(' + s[0] + ' ' + s[1] + ') scale(' + s[2] + ')" d="M0-14 3-3 14 0 3 3 0 14-3 3-14 0-3-3z" fill="#fff3c4"/></g>').join("") + '</svg>',
    rebajas: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><g class="ta-sway" style="transform-origin:200px 24px"><path d="M200 24v54" stroke="#fff" stroke-width="3" opacity=".8"/>' +
      '<path d="M150 96 200 70l50 26v170a14 14 0 0 1-14 14H164a14 14 0 0 1-14-14z" fill="#fff"/><circle cx="200" cy="96" r="9" fill="#e4572e"/>' +
      '<text x="200" y="205" text-anchor="middle" font-family="Jost,Futura,Segoe UI,sans-serif" font-weight="800" font-size="86" fill="#e4572e">%</text>' +
      '<text x="200" y="252" text-anchor="middle" font-family="Figtree,Segoe UI,sans-serif" font-weight="800" font-size="17" letter-spacing="4" fill="#c2361a">ENERO</text></g>' +
      '<g class="ta-sway" style="transform-origin:318px 70px;animation-delay:-1.2s"><path d="M318 70v40" stroke="#fff" stroke-width="2" opacity=".7"/><path d="M290 128 318 112l28 16v92a10 10 0 0 1-10 10h-36a10 10 0 0 1-10-10z" fill="#ffd2c2"/><circle cx="318" cy="128" r="6" fill="#e4572e"/><text x="318" y="190" text-anchor="middle" font-family="Jost,Segoe UI,sans-serif" font-weight="800" font-size="40" fill="#e4572e">%</text></g>' +
      '<g class="ta-sway" style="transform-origin:86px 110px;animation-delay:-2.1s"><path d="M86 110v34" stroke="#fff" stroke-width="2" opacity=".7"/><path d="M64 160 86 146l22 14v70a8 8 0 0 1-8 8H72a8 8 0 0 1-8-8z" fill="#ffe7dc"/><circle cx="86" cy="160" r="5" fill="#e4572e"/><text x="86" y="210" text-anchor="middle" font-family="Jost,Segoe UI,sans-serif" font-weight="800" font-size="30" fill="#e4572e">%</text></g></svg>',
    escolar: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><g class="ta-float"><rect x="96" y="60" width="200" height="250" rx="14" fill="#fff"/><rect x="96" y="60" width="200" height="250" rx="14" fill="none" stroke="#cfe0fb" stroke-width="2"/>' +
      [100, 130, 160, 190, 220, 250, 280].map(y => '<path d="M124 ' + y + 'h150" stroke="#cfe0fb" stroke-width="2"/>').join("") + '<path d="M140 76v220" stroke="#ff8a8a" stroke-width="2"/>' +
      [80, 110, 140, 170, 200, 230, 260, 290].map(y => '<circle cx="96" cy="' + y + '" r="7" fill="#1e6fd9"/>').join("") +
      '<text x="156" y="122" font-family="Figtree,Segoe UI,sans-serif" font-weight="800" font-size="26" fill="#1e6fd9">A B C</text><text x="156" y="182" font-family="Figtree,Segoe UI,sans-serif" font-weight="700" font-size="22" fill="#5b6b86">1 + 2 = 3</text></g>' +
      '<g class="ta-sway" style="transform-origin:300px 290px"><g transform="rotate(-38 300 200)"><rect x="286" y="80" width="28" height="190" rx="3" fill="#ffc531"/><rect x="286" y="80" width="28" height="22" fill="#ff8fa3"/><rect x="286" y="100" width="28" height="8" fill="#c9ccd3"/><path d="M286 270h28l-14 34z" fill="#f2d3a6"/><path d="m296 294 4 10 4-10z" fill="#333"/></g></g>' +
      '<g class="ta-float" style="animation-delay:-1s"><rect x="40" y="246" width="70" height="70" rx="10" fill="#4c93f0"/><path d="M58 270h34M58 284h26M58 298h30" stroke="#fff" stroke-width="5" stroke-linecap="round"/></g></svg>',
    amor: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><defs><linearGradient id="tmH" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8fb1"/><stop offset="1" stop-color="#d6336c"/></linearGradient></defs>' +
      '<g class="ta-pulse" style="transform-origin:170px 190px"><path d="M170 290C90 232 60 196 60 150a52 52 0 0 1 110-26 52 52 0 0 1 110 26c0 46-30 82-110 140z" fill="url(#tmH)"/></g>' +
      '<g class="ta-pulse" style="transform-origin:270px 150px;animation-delay:-.5s"><path d="M270 214c-48-35-66-56-66-84a31 31 0 0 1 66-16 31 31 0 0 1 66 16c0 28-18 49-66 84z" fill="#fff" opacity=".92"/></g>' +
      '<g class="ta-tw"><path d="M330 66c-12-9-17-14-17-21a8 8 0 0 1 17-4 8 8 0 0 1 17 4c0 7-5 12-17 21z" fill="#ffc2d4"/></g><g class="ta-tw" style="animation-delay:.7s"><path d="M70 300c-10-7-14-12-14-17a7 7 0 0 1 14-4 7 7 0 0 1 14 4c0 5-4 10-14 17z" fill="#ffc2d4"/></g></svg>',
    padre: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><defs><linearGradient id="tmT" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a7bbf"/><stop offset="1" stop-color="#173a5a"/></linearGradient><pattern id="tmS" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(40)"><rect width="22" height="22" fill="url(#tmT)"/><rect width="7" height="22" fill="#e8c766" opacity=".55"/></pattern></defs>' +
      '<g class="ta-sway" style="transform-origin:200px 40px"><path d="M160 40h80l-16 40h-48z" fill="#e8c766"/><path d="M176 80h48l26 170-50 60-50-60z" fill="url(#tmS)"/></g>' +
      '<g class="ta-float" style="animation-delay:-1s"><circle cx="318" cy="98" r="40" fill="#fff"/><path d="m318 70 8 17 19 3-14 13 4 19-17-9-17 9 4-19-14-13 19-3z" fill="#e8c766"/></g>' +
      '<g class="ta-float" style="animation-delay:-2s"><rect x="40" y="220" width="78" height="86" rx="10" fill="#fff"/><path d="M118 238h12a16 16 0 0 1 0 32h-12" stroke="#fff" stroke-width="8" fill="none"/><text x="79" y="273" text-anchor="middle" font-family="Figtree,Segoe UI,sans-serif" font-weight="800" font-size="20" fill="#1f4e79">PAPÁ</text></g></svg>',
    madre: () => {
      const flor = (x, y, r, c, d) => '<g class="ta-sway" style="transform-origin:' + x + 'px 330px;animation-delay:' + d + 's"><path d="M' + x + ' ' + (y + r) + 'Q' + (x - 10) + ' 260 ' + x + ' 330" stroke="#3f8f5a" stroke-width="6" fill="none"/><path d="M' + x + ' 290q-34-10-40-36 30 2 40 36z" fill="#5fae73"/>' +
        [0, 60, 120, 180, 240, 300].map(a => '<ellipse cx="' + x + '" cy="' + (y - r * .9) + '" rx="' + r * .55 + '" ry="' + r * .95 + '" fill="' + c + '" transform="rotate(' + a + ' ' + x + ' ' + y + ')"/>').join("") + '<circle cx="' + x + '" cy="' + y + '" r="' + r * .55 + '" fill="#ffd34d"/></g>';
      return '<svg viewBox="0 0 400 360" aria-hidden="true">' + flor(150, 120, 38, "#ffb3cf", 0) + flor(250, 160, 32, "#ffffff", -1.1) + flor(320, 110, 26, "#ffd2e3", -2) + flor(70, 170, 24, "#ffe3ee", -.6) + '</svg>';
    },
    independencia: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><g class="ta-wave" style="transform-origin:60px 80px"><rect x="54" y="40" width="8" height="300" rx="3" fill="#d9d9de"/>' +
      '<g><rect x="62" y="56" width="230" height="30" fill="#002B7F"/><rect x="62" y="86" width="230" height="20" fill="#fff"/><rect x="62" y="106" width="230" height="40" fill="#CE1126"/><rect x="62" y="146" width="230" height="20" fill="#fff"/><rect x="62" y="166" width="230" height="30" fill="#002B7F"/></g></g>' +
      '<g class="ta-sway" style="transform-origin:318px 160px"><path d="M318 160v34" stroke="#fff" stroke-width="2"/><path d="M290 200h56l-8 14h-40z" fill="#002B7F"/><rect x="296" y="214" width="44" height="76" rx="6" fill="#fff3c4" opacity=".95"/><g class="ta-flick"><ellipse cx="318" cy="252" rx="9" ry="16" fill="#ffb02e"/><ellipse cx="318" cy="256" rx="4" ry="8" fill="#fff"/></g>' +
      '<path d="M296 228h44M296 276h44" stroke="#CE1126" stroke-width="5"/><path d="M290 290h56l-8 12h-40z" fill="#002B7F"/></g>' +
      '<text x="170" y="290" text-anchor="middle" font-family="Jost,Futura,Segoe UI,sans-serif" font-weight="800" font-size="56" fill="#fff">15</text><text x="170" y="318" text-anchor="middle" font-family="Figtree,Segoe UI,sans-serif" font-weight="700" font-size="15" letter-spacing="5" fill="#fff" opacity=".8">SETIEMBRE</text></svg>',
    viernesnegro: () => '<svg viewBox="0 0 400 360" aria-hidden="true"><g class="ta-float"><path d="M150 110a50 50 0 0 1 100 0" stroke="#ffd84d" stroke-width="8" fill="none" class="ta-glow"/>' +
      '<path d="M108 108h184l18 210H90z" fill="#0b0b0d" stroke="#ffd84d" stroke-width="4" class="ta-glow"/>' +
      '<text x="200" y="196" text-anchor="middle" font-family="Jost,Futura,Segoe UI,sans-serif" font-weight="800" font-size="40" letter-spacing="3" fill="#fff">VIERNES</text>' +
      '<text x="200" y="244" text-anchor="middle" font-family="Jost,Futura,Segoe UI,sans-serif" font-weight="800" font-size="46" letter-spacing="3" fill="#ffd84d" class="ta-glow">NEGRO</text>' +
      '<path d="M150 272h100" stroke="#ff4d6d" stroke-width="4" stroke-linecap="round"/></g>' +
      '<g class="ta-tw"><path d="m330 70-22 46h20l-14 40 40-56h-22l14-30z" fill="#ffd84d"/></g><g class="ta-tw" style="animation-delay:.8s"><path d="m62 236-14 30h13l-9 26 26-37H64l9-19z" fill="#ff4d6d"/></g></svg>'
  };

  /* ---------- temas ---------- */
  const TEMAS = {
    navidad: { n: "Navidad", c: ["#C8102E", "#E8455A", "#FDECEE"], bar: "linear-gradient(90deg,#7A0E1D,#C8102E 50%,#7A0E1D)", fondo: "radial-gradient(90% 120% at 78% 40%,#c4182f 0%,#6d0a18 45%,#1f0306 85%)", fx: "nieve", fxCol: ["#ffffff"],
      barra: "Regalos de Navidad con envío a todo Costa Rica", e: "Navidad en Pegasus Hyper", h: "Regale tecnología esta Navidad", t: "Ideas para toda la familia, con precio final con IVA incluido y 1 año de garantía.", cta: "Ver ideas de regalo",
      sec: ["Regalos de Navidad", "Ideas para regalar, de todos los precios"], cats: ["Smart Home", "Tablets", "Mouses", "Monitores", "Laptops"], ord: "precio", hoy: "¡Feliz Navidad!", para: "para Navidad" },
    anionuevo: { n: "Año nuevo", c: ["#8A6914", "#E8C766", "#FBF5E0"], bar: "linear-gradient(90deg,#14112b,#2a2350 50%,#14112b)", barFg: "#fff3c4", fondo: "radial-gradient(90% 120% at 78% 40%,#3a2f6e 0%,#16123a 45%,#05040f 85%)", fx: "fuegos", fxCol: ["#ffd84d", "#ff8fb1", "#8ecbff", "#ffffff", "#b4f0a8"],
      barra: "Empiece el año con equipo nuevo", e: "Feliz año nuevo", h: "Estrene tecnología este año", t: "Laptops, monitores y más para arrancar con todo. Pague por SINPE, sin recargos.", cta: "Ver lo más buscado",
      sec: ["Para estrenar este año", "Lo más buscado de la tienda"], cats: null, ord: "score", hoy: "¡Feliz año nuevo!", para: "para el año nuevo" },
    rebajas: { n: "Rebajas de enero", c: ["#B8391D", "#FF8A5B", "#FFEDE5"], bar: "linear-gradient(90deg,#9e2e14,#c2421f 50%,#9e2e14)", fondo: "radial-gradient(90% 120% at 78% 40%,#ff7a4d 0%,#c2361a 45%,#4a1006 88%)", fx: "etiquetas", fxCol: ["#ffffff", "#ffd2c2"],
      barra: "Rebajas de enero: los mejores precios de cada categoría", e: "Rebajas de enero", h: "Arranque el año ahorrando", t: "Escogimos los precios más bajos de cada categoría. Precio final con IVA incluido y SINPE sin recargos.", cta: "Ver los mejores precios",
      sec: ["Rebajas de enero", "Los precios más bajos de cada categoría"], cats: null, ord: "barato" },
    escolar: { n: "Regreso a clases", c: ["#1E6FD9", "#4C93F0", "#E6F0FD"], bar: "linear-gradient(90deg,#0e3f8a,#1e6fd9 50%,#0e3f8a)", fondo: "radial-gradient(90% 120% at 78% 40%,#2a7ee6 0%,#0e3f8a 45%,#071c3f 88%)", fx: "lapices", fxCol: ["#ffc531", "#ff8fa3", "#7ad3a0", "#8ecbff"],
      barra: "Regreso a clases: equipo para estudiar con 1 año de garantía", e: "Regreso a clases", h: "Listos para el curso lectivo", t: "Laptops, tablets y accesorios para estudiar, con envío a todo el país y 1 año de garantía.", cta: "Ver todo para clases",
      sec: ["Regreso a clases", "Para estudiar en el colegio, la U o desde la casa"], cats: ["Laptops", "Tablets", "Mouses", "Monitores"], ord: "precio" },
    amor: { n: "Día del amor y la amistad", c: ["#C2255C", "#F06595", "#FDE8EF"], bar: "linear-gradient(90deg,#8f1d47,#c2255c 50%,#8f1d47)", fondo: "radial-gradient(90% 120% at 78% 40%,#e0457d 0%,#7a1240 45%,#2b0617 88%)", fx: "corazones", fxCol: ["#ffffff", "#ffc2d4", "#ff8fb1"],
      barra: "Día del amor y la amistad: regale tecnología", e: "Amor y amistad", h: "Un regalo que se usa todos los días", t: "Ideas para su pareja o sus amigos, con envío a todo el país.", cta: "Ver ideas de regalo",
      sec: ["Para regalar el 14 de febrero", "Ideas para su pareja y sus amigos"], cats: ["Smart Home", "Tablets", "Mouses", "Monitores"], ord: "precio", hoy: "¡Feliz día del amor y la amistad!", para: "para el 14 de febrero" },
    padre: { n: "Día del padre", c: ["#1F4E79", "#3A7BBF", "#E5EEF7"], bar: "linear-gradient(90deg,#122f4a,#1f4e79 50%,#122f4a)", fondo: "radial-gradient(90% 120% at 78% 40%,#2c6aa3 0%,#173a5a 45%,#081826 88%)", fx: "confeti", fxCol: ["#e8c766", "#ffffff", "#8ecbff"],
      barra: "Día del padre: regalos para papá con envío a todo el país", e: "Día del padre", h: "Para el papá que lo tiene todo", t: "Monitores, mouses, laptops y más. Precio final con IVA incluido y 1 año de garantía.", cta: "Ver regalos para papá",
      sec: ["Regalos para papá", "Ideas para el día del padre"], cats: ["Monitores", "Mouses", "Smart Home", "Laptops", "Tablets"], ord: "score", hoy: "¡Feliz día del padre!", para: "para el día del padre" },
    madre: { n: "Día de la madre", c: ["#B03A6B", "#E486AE", "#FBE9F1"], bar: "linear-gradient(90deg,#7d2650,#a8386a 50%,#7d2650)", fondo: "radial-gradient(90% 120% at 78% 40%,#e486ae 0%,#a03264 45%,#3d0b24 88%)", fx: "petalos", fxCol: ["#ffffff", "#ffd2e3", "#ffb3cf"],
      barra: "Día de la madre, 15 de agosto: regálele tecnología", e: "Día de la madre", h: "Para la mejor mamá", t: "Tablets, asistentes con Alexa y más, con envío a todo el país y 1 año de garantía.", cta: "Ver regalos para mamá",
      sec: ["Regalos para mamá", "Ideas para el 15 de agosto"], cats: ["Smart Home", "Tablets", "Laptops", "Mouses"], ord: "score", hoy: "¡Feliz día de la madre!", para: "para el día de la madre" },
    independencia: { n: "Independencia", c: ["#1B3F9A", "#3A63C9", "#E6ECFA"], bar: "linear-gradient(180deg,#002B7F 0 calc(100% - 9px),#fff calc(100% - 9px) calc(100% - 7px),#CE1126 calc(100% - 7px) calc(100% - 2px),#fff calc(100% - 2px))", fondo: "radial-gradient(90% 120% at 78% 40%,#1a46b0 0%,#061a4f 48%,#020a22 88%)", fx: "confeti", fxCol: ["#002B7F", "#ffffff", "#CE1126"],
      barra: "¡Viva Costa Rica! Envíos a las 7 provincias", e: "Mes de la patria", h: "Celebramos 15 de setiembre", t: "Tecnología con envío a todo el país, precio final con IVA incluido y 1 año de garantía.", cta: "Ver lo más buscado",
      sec: ["Mes de la patria", "Lo más buscado, con envío a todo Costa Rica"], cats: null, ord: "score", hoy: "¡Feliz día de la independencia!", para: "para el 15 de setiembre" },
    viernesnegro: { n: "Viernes Negro", c: ["#C8102E", "#FF4D6D", "#FFE5EA"], bar: "#000", barFg: "#ffd84d", fondo: "radial-gradient(80% 120% at 78% 40%,#2a2a2e 0%,#0b0b0d 50%,#000 90%)", fx: "chispas", fxCol: ["#ffd84d", "#ffe9a3", "#ff4d6d"],
      barra: "VIERNES NEGRO en Pegasus Hyper", e: "Viernes Negro", h: "Los más buscados del año", t: "Laptops, monitores, tablets y más. Precio final con IVA incluido, SINPE sin recargos y 1 año de garantía.", cta: "Ver lo más buscado",
      sec: ["Viernes Negro", "Lo más buscado de la semana"], cats: null, ord: "score", fin: true }
  };
  Object.keys(TEMAS).forEach(k => { TEMAS[k].id = k; });

  function elegir(cfg, search) {
    let q = ""; try { q = new URLSearchParams(search || "").get("tema") || ""; } catch (e) { }
    let pick = q || cfg || "auto";
    if (pick === "ninguno") return null;
    let r;
    if (TEMAS[pick]) r = porFecha(); if (TEMAS[pick] && (!r || r.id !== pick)) r = proxima(pick);
    if (!TEMAS[pick]) { r = porFecha(); if (!r) return null; pick = r.id; }
    return Object.assign({}, TEMAS[pick], { rango: r, vista: !!q });
  }

  /* ---------- animaciones (canvas, livianas, se pausan si no se ven) ---------- */
  const QUIETO = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  function FX(cv, tipo, o) {
    o = o || {};
    const ctx = cv.getContext("2d"); if (!ctx) return { stop() { } };
    const col = o.col || ["#fff"], dens = o.dens || 1, dur = o.dur || 0, t0 = performance.now();
    let W = 0, H = 0, P = [], raf = 0, visible = true, last = 0, nextBurst = 0, dead = false;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const R = (a, b) => a + Math.random() * (b - a), pick = a => a[(Math.random() * a.length) | 0];
    function size() { const r = cv.getBoundingClientRect(); W = r.width; H = r.height; cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr)); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
    const maxN = () => Math.round(Math.min(70, Math.max(14, (W * H) / 16000)) * dens);
    function nueva(arriba) {
      const p = { x: R(0, W), y: arriba ? R(-40, -10) : R(-20, H), a: R(0, 6.28), va: R(-.03, .03), c: pick(col), o: 1, r: 4, vx: 0, vy: 0, f: R(0, 6.28) };
      if (tipo === "nieve") { p.r = R(1.2, 3.6); p.vy = R(.3, .9); p.vx = R(-.15, .15); p.o = R(.45, .95); }
      else if (tipo === "corazones" || tipo === "petalos") { p.r = R(4, 9); p.vy = R(.35, .85); p.vx = R(-.25, .25); p.o = R(.5, .9); }
      else if (tipo === "lapices") { p.r = R(8, 13); p.vy = R(.5, 1); p.vx = R(-.2, .2); p.o = .85; p.va = R(-.02, .02); }
      else if (tipo === "etiquetas") { p.r = R(7, 12); p.vy = R(.45, 1); p.vx = R(-.2, .2); p.o = R(.6, .95); }
      else if (tipo === "chispas") { p.r = R(1, 2.6); p.vy = -R(.25, .9); p.vx = R(-.25, .25); p.o = R(.5, 1); if (arriba) p.y = H + R(5, 30); }
      else { p.r = R(4, 8); p.vy = R(.7, 1.6); p.vx = R(-.5, .5); p.o = .95; p.va = R(-.12, .12); }
      return p;
    }
    function heart(r) { ctx.beginPath(); ctx.moveTo(0, r * .35); ctx.bezierCurveTo(-r * 1.2, -r * .4, -r * .5, -r * 1.2, 0, -r * .45); ctx.bezierCurveTo(r * .5, -r * 1.2, r * 1.2, -r * .4, 0, r * .35); ctx.fill(); }
    function draw(p) {
      ctx.globalAlpha = p.o * (p.life == null ? 1 : Math.max(0, p.life)); ctx.fillStyle = p.c;
      if (o.sombra) { ctx.shadowColor = "rgba(20,20,40,.16)"; ctx.shadowBlur = 2; }
      if (tipo === "nieve") { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); return; }
      if (tipo === "chispas" || p.life != null) { ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.283); ctx.fill(); ctx.globalAlpha *= .25; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 3, 0, 6.283); ctx.fill(); return; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      if (tipo === "corazones") heart(p.r);
      else if (tipo === "petalos") { ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * .55, 0, 0, 6.283); ctx.fill(); }
      else if (tipo === "lapices") { const L = p.r * 2.4, w = p.r * .42; ctx.fillRect(-L / 2, -w / 2, L, w); ctx.fillStyle = "#f2d3a6"; ctx.beginPath(); ctx.moveTo(L / 2, -w / 2); ctx.lineTo(L / 2 + w * 1.3, 0); ctx.lineTo(L / 2, w / 2); ctx.fill(); ctx.fillStyle = "#333"; ctx.beginPath(); ctx.moveTo(L / 2 + w * .9, -w * .16); ctx.lineTo(L / 2 + w * 1.3, 0); ctx.lineTo(L / 2 + w * .9, w * .16); ctx.fill(); }
      else if (tipo === "etiquetas") { ctx.font = "800 " + Math.round(p.r * 2) + "px Jost,Futura,Segoe UI,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("%", 0, 0); }
      else { ctx.scale(1, Math.cos(p.f)); ctx.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); }
      ctx.restore();
    }
    function burst() {
      const x = R(W * .15, W * .85), y = R(H * .12, H * .5), c = pick(col), n = Math.round(R(26, 40) * Math.min(1, dens));
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + R(-.1, .1), s = R(1.2, 3.2); P.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: R(1.2, 2.4), c: Math.random() < .2 ? "#fff" : c, o: 1, life: 1, dl: R(.009, .016) }); }
    }
    function tick(now) {
      raf = 0; if (dead) return;
      const k = Math.min(3, (now - (last || now)) / 16.67 || 1); last = now;
      const spawning = !dur || now - t0 < dur;
      ctx.clearRect(0, 0, W, H); ctx.globalCompositeOperation = (!o.siempre && (tipo === "chispas" || tipo === "fuegos")) ? "lighter" : "source-over";
      if (tipo === "fuegos") { if (spawning && now > nextBurst) { burst(); nextBurst = now + R(500, 1100) / Math.max(.6, dens); } }
      else if (spawning) { const m = maxN(); while (P.length < m) P.push(nueva(P.length > m * .3 || !!dur)); }
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        if (p.life != null) { p.vx *= .985; p.vy = p.vy * .985 + .035 * k; p.x += p.vx * k; p.y += p.vy * k; p.life -= p.dl * k; if (p.life <= 0) { P.splice(i, 1); continue; } }
        else { p.f += .05 * k; p.a += p.va * k; p.x += (p.vx + Math.sin(p.f) * .35) * k; p.y += p.vy * k;
          if (p.y > H + 30 || p.y < -60 || p.x < -40 || p.x > W + 40) { if (spawning) P[i] = nueva(true); else P.splice(i, 1); continue; } }
        draw(p);
      }
      ctx.globalAlpha = 1;
      if (!spawning && !P.length) { dead = true; ctx.clearRect(0, 0, W, H); if (o.done) o.done(); return; }
      if (visible && !document.hidden) raf = requestAnimationFrame(tick);
    }
    const go = () => { if (!raf && !dead && visible && !document.hidden) { last = 0; raf = requestAnimationFrame(tick); } };
    size();
    let ro = null; try { ro = new ResizeObserver(() => { size(); }); ro.observe(cv); } catch (e) { addEventListener("resize", size); }
    let io = null; if (!o.siempre) { try { io = new IntersectionObserver(es => { visible = es[0].isIntersecting; go(); }); io.observe(cv); } catch (e) { } }
    document.addEventListener("visibilitychange", go);
    go();
    return { stop() { dead = true; if (raf) cancelAnimationFrame(raf); if (ro) ro.disconnect(); if (io) io.disconnect(); document.removeEventListener("visibilitychange", go); } };
  }

  /* ---------- estilos ---------- */
  const CSS = `
.tbar{position:relative;z-index:41;background:var(--tm-bar);color:var(--tm-barfg,#fff);font:600 13.5px/1.35 var(--f-body,system-ui,sans-serif);overflow:hidden}
.tbar .tw{display:flex;align-items:center;justify-content:center;gap:10px 14px;flex-wrap:wrap;padding:9px max(44px,env(safe-area-inset-right,0px)) 9px max(16px,env(safe-area-inset-left,0px));text-align:center;position:relative;z-index:1}
.tbar .tt{letter-spacing:.01em}
.tbar .tc{font-variant-numeric:tabular-nums;background:rgba(255,255,255,.16);padding:2px 10px;border-radius:999px;font-weight:700;white-space:nowrap}
.tbar .tl{background:none;border:0;color:inherit;font:inherit;font-weight:800;cursor:pointer;text-decoration:underline;text-underline-offset:3px;padding:0;white-space:nowrap}
.tbar .tx{position:absolute;right:8px;top:50%;transform:translateY(-50%);z-index:2;width:30px;height:30px;border:0;border-radius:50%;background:transparent;color:inherit;font-size:16px;line-height:1;cursor:pointer;opacity:.75}
.tbar .tx:hover{opacity:1;background:rgba(255,255,255,.14)}
.tbar::after{content:"";position:absolute;top:0;bottom:0;left:-30%;width:25%;background:linear-gradient(100deg,transparent,rgba(255,255,255,.22),transparent);animation:tmSheen 6s ease-in-out infinite;pointer-events:none}
html[data-temporada=independencia] .tbar .tw{padding-bottom:16px}
html[data-temporada=viernesnegro] .tbar .tt{letter-spacing:.14em;text-transform:uppercase;font-weight:800;text-shadow:0 0 12px rgba(255,216,77,.55)}
html[data-temporada=viernesnegro] .tbar .tc{background:#ffd84d;color:#000}
.slide.t-temp .sbg{background:var(--tm-fondo)}
.slide.t-temp .sbg::after{content:"";position:absolute;inset:0;background:radial-gradient(60% 80% at 80% 50%,rgba(255,255,255,.12),transparent 70%)}
.slide.t-temp .eyebrow{color:var(--tm-eye,#fff);opacity:.95}
.slide.t-temp p{color:rgba(255,255,255,.86)}
.slide.t-temp .cta{background:#fff;color:var(--tm-1)}
html[data-temporada=viernesnegro] .slide.t-temp .eyebrow{color:#ffd84d}
html[data-temporada=viernesnegro] .slide.t-temp .cta{background:#ffd84d;color:#000}
html[data-temporada=anionuevo] .slide.t-temp .eyebrow{color:#e8c766}
html[data-temporada=anionuevo] .slide.t-temp .cta{background:#e8c766;color:#14112b}
.slide .im.tmp{display:grid;place-items:center;padding:18px 24px;position:relative;z-index:1}
.slide .im.tmp svg{width:min(100%,420px);height:auto;max-height:330px;overflow:visible;filter:drop-shadow(0 22px 30px rgba(0,0,0,.35))}
@media(max-width:640px){.slide .im.tmp{padding:0 18px 46px;align-items:start}.slide .im.tmp svg{max-height:210px}}
.tmfx{position:absolute;inset:0;width:100%;height:100%;z-index:2;pointer-events:none;border-radius:inherit}
.tmfx-intro{position:fixed;inset:0;width:100vw;height:100vh;z-index:70;pointer-events:none;transition:opacity 1s}
.tmchip{display:inline-flex;align-items:center;gap:6px;margin:0 0 6px;padding:4px 11px;border-radius:999px;background:var(--tm-3);color:var(--ink,#121216);font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase}
.tmchip::before{content:"";width:7px;height:7px;border-radius:50%;background:var(--tm-1);animation:tmPulse 1.8s ease-in-out infinite}
.ta-float{animation:tmFloat 5s ease-in-out infinite}
.ta-sway{animation:tmSway 4.5s ease-in-out infinite}
.ta-tw{animation:tmTw 2.2s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
.ta-pulse{animation:tmPulse 1.6s ease-in-out infinite}
.ta-wave{animation:tmWave 3.5s ease-in-out infinite}
.ta-flick{animation:tmFlick .9s ease-in-out infinite alternate;transform-box:fill-box;transform-origin:center bottom}
.ta-glow{animation:tmGlow 2.4s ease-in-out infinite}
@keyframes tmFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-10px)}}
@keyframes tmSway{0%,100%{transform:rotate(-4deg)}50%{transform:rotate(4deg)}}
@keyframes tmTw{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.45;transform:scale(.82)}}
@keyframes tmPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.07)}}
@keyframes tmWave{0%,100%{transform:skewY(0deg)}50%{transform:skewY(-3deg)}}
@keyframes tmFlick{from{transform:scaleY(1);opacity:1}to{transform:scaleY(.86);opacity:.8}}
@keyframes tmGlow{0%,100%{filter:drop-shadow(0 0 2px #ffd84d)}50%{filter:drop-shadow(0 0 10px #ffd84d)}}
@keyframes tmSheen{0%{left:-30%}60%,100%{left:130%}}
@media(prefers-reduced-motion:reduce){.ta-float,.ta-sway,.ta-tw,.ta-pulse,.ta-wave,.ta-flick,.ta-glow,.tmchip::before{animation:none!important}.tbar::after{display:none}}
`;

  /* ---------- aplicar a la tienda ---------- */
  let cuentaT = 0;
  const pad = n => String(n).padStart(2, "0");
  function textoCuenta(T) {
    const r = T.rango; if (!r) return "";
    const ahora = Date.now(), CR = 6 * 3600e3;
    if (T.fin) {
      const fin = r.hasta + DIA + CR, ini = r.desde + CR;
      if (ahora < ini) return "";
      let s = Math.max(0, Math.floor((fin - ahora) / 1000)); const d = Math.floor(s / 86400); s -= d * 86400;
      return "Termina en " + (d ? d + " d " : "") + pad(Math.floor(s / 3600)) + ":" + pad(Math.floor(s / 60) % 60) + ":" + pad(s % 60);
    }
    if (!r.evento || !T.para || hoyCR() < r.desde) return "";
    const d = Math.round((r.evento - hoyCR()) / DIA);
    if (d < 0) return ""; if (d === 0) return T.hoy || "";
    if (d === 1) return "Mañana";
    if (d > 45) return "";
    return "Faltan " + d + " días " + T.para;
  }
  function aplicar(T, opts) {
    opts = opts || {};
    const root = document.documentElement;
    if (!document.getElementById("tm-css")) { const st = document.createElement("style"); st.id = "tm-css"; st.textContent = CSS; document.head.appendChild(st); }
    root.dataset.temporada = T.id;
    const s = root.style;
    s.setProperty("--iris", T.c[0]); s.setProperty("--iris-2", T.c[1]); s.setProperty("--iris-soft", T.c[2]);
    s.setProperty("--tm-1", T.c[0]); s.setProperty("--tm-2", T.c[1]); s.setProperty("--tm-3", T.c[2]);
    s.setProperty("--tm-bar", T.bar); s.setProperty("--tm-fondo", T.fondo); if (T.barFg) s.setProperty("--tm-barfg", T.barFg);
    // barra de anuncio arriba
    let cerrada = false; try { cerrada = sessionStorage.getItem("tbar-" + T.id) === "1"; } catch (e) { }
    if (!cerrada && !document.getElementById("tbar")) {
      const b = document.createElement("div"); b.className = "tbar"; b.id = "tbar"; b.setAttribute("role", "region"); b.setAttribute("aria-label", "Promoción de temporada");
      b.innerHTML = '<div class="tw"><span class="tt"></span><span class="tc" hidden></span><button type="button" class="tl">' + (T.cta || "Ver más") + ' →</button></div><button type="button" class="tx" aria-label="Cerrar aviso">✕</button>';
      b.querySelector(".tt").textContent = T.barra;
      b.querySelector(".tl").addEventListener("click", () => { if (opts.ir) opts.ir(); });
      b.querySelector(".tx").addEventListener("click", () => { b.remove(); clearInterval(cuentaT); try { sessionStorage.setItem("tbar-" + T.id, "1"); } catch (e) { } });
      document.body.insertBefore(b, document.body.firstChild);
      const tc = b.querySelector(".tc"), upd = () => { const x = textoCuenta(T); tc.textContent = x; tc.hidden = !x; };
      upd(); clearInterval(cuentaT); cuentaT = setInterval(upd, T.fin ? 1000 : 60000);
    }
    // animación de bienvenida, una vez por visita
    let vista = false; try { vista = sessionStorage.getItem("tmfx-" + T.id) === "1"; sessionStorage.setItem("tmfx-" + T.id, "1"); } catch (e) { }
    if ((!vista || T.vista) && !QUIETO()) {
      const cv = document.createElement("canvas"); cv.className = "tmfx-intro"; cv.setAttribute("aria-hidden", "true"); document.body.appendChild(cv);
      FX(cv, T.fx, { col: T.fx === "nieve" ? ["#ffffff", "#e8eef7"] : T.fxCol, dens: 1.1, dur: 4200, siempre: true, sombra: T.fx !== "chispas" && T.fx !== "fuegos", done: () => cv.remove() });
    }
  }
  // animación continua dentro del banner
  let heroFx = null;
  function fxHero(cont) {
    if (QUIETO() || !cont) return;
    if (heroFx) { heroFx.stop(); heroFx = null; }
    const old = cont.querySelector(".tmfx"); if (old) old.remove();
    const cv = document.createElement("canvas"); cv.className = "tmfx"; cv.setAttribute("aria-hidden", "true"); cont.appendChild(cv);
    const T = PH_TEMAS.actual; if (!T) return;
    heroFx = FX(cv, T.fx, { col: T.fxCol, dens: .55 });
  }
  function arte(T) {
    const r = T.rango, y = r && r.evento ? new Date(r.evento).getUTCFullYear() : new Date().getFullYear();
    return (ART[T.id] || (() => ""))(y);
  }
  // productos para la sección de temporada
  function seleccion(T, PRODUCTS, max) {
    max = max || 10;
    const ok = PRODUCTS.filter(p => !p.agotado && !p._sec && p.foto && p.precio > 0);
    const cats = T.cats || [...new Set(ok.map(p => p.categoria))];
    const ord = T.ord === "precio" || T.ord === "barato" ? (a, b) => a.precio - b.precio : (a, b) => (b.score || 0) - (a.score || 0);
    const por = cats.map(c => ok.filter(p => p.categoria === c).sort(ord)).filter(l => l.length);
    const out = [], lim = T.ord === "barato" ? 2 : 99;
    for (let i = 0; out.length < max && i < lim; i++) { let alguno = false; for (const l of por) { if (l[i] && out.length < max) { out.push(l[i]); alguno = true; } } if (!alguno) break; }
    return out;
  }

  window.PH_TEMAS = { TEMAS, calendario, porFecha, proxima, hoyCR, elegir, aplicar, fxHero, arte, seleccion, actual: null,
    lista: Object.keys(TEMAS).map(k => [k, TEMAS[k].n]) };
})();
