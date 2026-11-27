/*  parser.js — Interpreta el texto OCR de una etiqueta de caja (formato Elite / Florsani)
    y devuelve los campos de tbl_SinPistolear con una confianza por campo.
    Es la misma lógica del prototipo en Python (reconocer_etiqueta.py), portada a JavaScript.
    No depende del navegador: se puede probar en Node.                                         */
(function (g) {
  "use strict";

  const UMBRAL_CAMPO = 0.80;      // confianza mínima por campo para no pedir revisión
  const UMBRAL_CATALOGO = 0.80;   // similitud mínima para aceptar un valor del catálogo

  // ---------------------------------------------------------------- utilidades de texto
  const norm = (s) => String(s ?? "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]/g, "");

  // Distancia de Levenshtein y similitud s = 1 − d/max(|a|,|b|)
  function lev(a, b) {
    const m = a.length, n = b.length; if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j), cur = new Array(n + 1);
    for (let i = 1; i <= m; i++) {
      cur[0] = i;
      for (let j = 1; j <= n; j++)
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      [prev, cur] = [cur, prev];
    }
    return prev[n];
  }
  const similitud = (a, b) => { a = norm(a); b = norm(b); const M = Math.max(a.length, b.length); return M ? 1 - lev(a, b) / M : 0; };

  // Mejor valor del catálogo. prefijo=true: la etiqueta trunca nombres largos ("ELITE FLOWER SERVICES I")
  function mejorDeCatalogo(texto, catalogo, prefijo = false) {
    const t = norm(texto); let mejor = null, sm = 0;
    for (const c of catalogo || []) {
      const cn = norm(c); if (!cn) continue;
      let s;
      if (prefijo && t.length < cn.length) { s = similitud(t, cn.slice(0, t.length)); if (t !== cn.slice(0, t.length)) s *= 0.97; }
      else s = similitud(t, cn);
      if (s > sm) { mejor = c; sm = s; }
    }
    return [mejor, sm];
  }

  // q = probabilidad de que una lectura errónea caiga por azar en un valor válido del catálogo
  function qCatalogo(catalogo, largo) {
    const vals = (catalogo || []).map(norm).filter(Boolean);
    const n = vals.filter((c) => c.length === largo).length || vals.length;
    const espacio = vals.every((c) => /^\d+$/.test(c)) ? 10 ** largo : 36 ** largo;
    return Math.min(1, Math.max(n / espacio, 1e-6));
  }
  // Confianza = 1 − (1 − p)·q : el error exige que el OCR falle Y que el valor fallido pase la validación
  const combinar = (p, q) => Math.round((1 - (1 - p) * q) * 1000) / 1000;

  // ---------------------------------------------------------------- agrupación espacial
  // palabras: [{t, s (0-1), x0, x1, y0, y1}]
  function agruparFilas(palabras) {
    if (!palabras.length) return [];
    const hs = palabras.map((p) => p.y1 - p.y0).sort((a, b) => a - b);
    const hm = hs[Math.floor(hs.length / 2)] || 10, tol = 0.55 * hm;
    const orden = [...palabras].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
    const filas = []; let act = [orden[0]];
    const yc = (p) => (p.y0 + p.y1) / 2;
    for (const p of orden.slice(1)) {
      const ym = act.reduce((s, a) => s + yc(a), 0) / act.length;
      if (Math.abs(yc(p) - ym) <= tol) act.push(p); else { filas.push(act); act = [p]; }
    }
    filas.push(act);
    return filas.map((f) => f.sort((a, b) => a.x0 - b.x0));
  }

  // ---------------------------------------------------------------- extracción principal
  function extraer(palabrasCrudas, cat) {
    const R = {};
    const pon = (campo, valor, conf, nota = "") => { R[campo] = { v: valor, c: Math.round(conf * 100) / 100, n: nota }; };
    // Cliente: si hay catálogo de clientes se corrige contra él; si no (versión pública sin nombres de clientes),
    // se usa el texto de la etiqueta tal cual, con la confianza del OCR.
    const ponerCliente = (nom, conf) => {
      if ((cat["Cliente"] || []).length) {
        const [v, sm] = mejorDeCatalogo(nom, cat["Cliente"], true);
        pon("Cliente", sm >= UMBRAL_CATALOGO ? v : nom, conf * sm, sm >= UMBRAL_CATALOGO ? "" : `cliente no reconocido: «${nom}»`);
      } else pon("Cliente", nom.replace(/\s+[A-Z]$/, ""), conf, "tal como está en la etiqueta");
    };
    // limpiar ruido: palabras con confianza muy baja o sin letras/dígitos
    const palabras = palabrasCrudas.filter((p) => p.s >= 0.35 && /[A-Za-z0-9]/.test(p.t));
    const filas = agruparFilas(palabras);
    const txt = filas.map((f) => f.map((p) => p.t).join(" "));

    // --- fila «Marca · Tipo caja · Pedido · BN: · n/N»
    const iBN = txt.findIndex((s) => /BN\s*[:;]\s*\d/.test(s) || (/BN\s*[:;]/.test(s) && /\d{2,3}\s*\/\s*\d{2,3}/.test(s)));
    if (iBN >= 0) {
      const f = filas[iBN], s = txt[iBN];
      let m = s.match(/BN\s*[:;]\s*(\d{1,3})/);
      if (m) { const tk = f.find((p) => /BN/.test(p.t)) || f[0]; const tn = f.find((p) => p.t === m[1]); pon("Núm. Bunch", +m[1], Math.min(tk.s, tn ? tn.s : tk.s)); }
      m = s.match(/(\d{2,3})\s*\/\s*(\d{2,3})\s*$/);
      if (!m) { // a veces el OCR pierde la barra: «048 191» al final de la fila
        const u = f.slice(-2); if (u.length === 2 && u.every((p) => /^\d{3}$/.test(p.t)) && +u[0].t <= +u[1].t) m = [null, u[0].t, u[1].t];
      }
      if (m) pon("Caja n/N", `${+m[1]}/${+m[2]}`, Math.min(...f.slice(-3).filter((p) => /\d/.test(p.t)).map((p) => p.s)));
      for (const p of f) {
        if (/^\d{8}$/.test(norm(p.t))) pon("Pedido", norm(p.t), p.s);
        if (norm(p.t).length <= 4) { const [v, sm] = mejorDeCatalogo(p.t, cat["Tipo Caja"]); if (sm >= 0.99) pon("Tipo Caja", v, p.s); }
      }
      const [mv, ms] = mejorDeCatalogo(f[0].t, [...(cat["Marca"] || []), "Florsani"]);
      pon("Marca", ms >= UMBRAL_CATALOGO ? mv : f[0].t, f[0].s * ms, ms >= UMBRAL_CATALOGO ? "" : "marca fuera de catálogo");

      // filas superiores: cliente y subcliente (las dos filas con texto largo más cercanas arriba)
      const arriba = filas.slice(0, iBN).filter((fl) => fl.some((p) => /[A-Za-z]{4,}/.test(p.t)));
      const nombreDe = (fl) => fl.filter((p) => /[A-Za-z]{2,}/.test(p.t) && !/^UPC/i.test(p.t)).map((p) => p.t).join(" ").replace(/\s*\|\s*$/, "");
      const confDe = (fl) => Math.min(...fl.filter((p) => /[A-Za-z]{2,}/.test(p.t)).map((p) => p.s));
      if (arriba.length >= 2) {
        const fc = arriba[arriba.length - 2], fs = arriba[arriba.length - 1];
        ponerCliente(nombreDe(fc), confDe(fc));
        pon("Subcliente", nombreDe(fs), confDe(fs));
      } else if (arriba.length === 1) {
        ponerCliente(nombreDe(arriba[0]), confDe(arriba[0]));
      }
    }

    // --- variedad («Gypsophila Xlence»). Si el OCR pierde «Gypsophila», se busca la palabra de variedad sola.
    const qVar = qCatalogo(cat["Variedad"], 6);
    let hecha = false;
    for (let i = 0; i < filas.length && !hecha; i++) {
      const k = filas[i].findIndex((p) => /GYPS/.test(norm(p.t)));
      if (k >= 0) {
        const resto = filas[i].slice(k + 1).filter((p) => p.x0 < filas[i][k].x1 + 4 * (filas[i][k].x1 - filas[i][k].x0) && /[A-Za-z]/.test(p.t));
        const nom = resto.length ? resto[0].t : "";
        const [v, sm] = mejorDeCatalogo(nom, cat["Variedad"]);
        if (v && sm >= UMBRAL_CATALOGO) { pon("Variedad", v, combinar(Math.min(filas[i][k].s, resto[0].s) * sm, qVar)); hecha = true; }
      }
    }
    if (!hecha) {
      let mejor = null;
      for (const p of palabras) {
        if (norm(p.t).length < 4) continue;
        const [v, sm] = mejorDeCatalogo(p.t, (cat["Variedad"] || []).filter((x) => !/\s/.test(x)));
        if (v && sm >= 0.85 && (!mejor || sm * p.s > mejor[1] * mejor[2].s)) mejor = [v, sm, p];
      }
      if (mejor) pon("Variedad", mejor[0], combinar(mejor[1] * mejor[2].s, qVar) * 0.95, "«Gypsophila» no leído; variedad por palabra suelta");
    }

    // --- encabezados CAR APER ST Emp BN Lon Peso y los valores justo debajo (franja vertical)
    const ENC = new Set(["CAR", "APER", "ST", "EMP", "BN", "LON", "PESO"]);
    const enc = palabras.filter((p) => ENC.has(norm(p.t)) || p.t.split(/\s+/).some((w) => ["APER", "PESO", "EMP", "LON"].includes(norm(w))));
    // quedarnos con la fila de encabezados más poblada (BN también aparece en la fila del pedido)
    if (enc.length >= 3) {
      const filasEnc = agruparFilas(enc).sort((a, b) => b.length - a.length);
      const fe = filasEnc[0];
      const yh = fe.reduce((s, p) => s + (p.y0 + p.y1) / 2, 0) / fe.length;
      const hm = fe.map((p) => p.y1 - p.y0).sort((a, b) => a - b)[Math.floor(fe.length / 2)] || 10;
      const xIni = Math.min(...fe.map((p) => p.x0)) - hm;
      const vals = palabras.filter((p) => {
        const y = (p.y0 + p.y1) / 2;
        return y > yh + 0.5 * hm && y < yh + 2.6 * hm && p.x0 > xIni && !fe.includes(p) && !/GYPS|VARIET|XLENCE|BILLION|ANGEL/.test(norm(p.t));
      }).sort((a, b) => a.x0 - b.x0);
      const crudo = vals.map((p) => p.t).join(" ");
      let compacto = "", origen = [];
      for (const p of vals) { const n = norm(p.t); compacto += n; origen.push(...Array(n.length).fill(p.s)); }
      const confDe = (a, b) => (b > a ? Math.min(...origen.slice(a, b)) : 0);

      let posAp = 0;
      const mc = compacto.match(/^([A-Z]+)/);
      if (mc) {
        const [v, sm] = mejorDeCatalogo(mc[1], cat["Característica"]);
        pon("Característica", v, combinar(confDe(0, mc[1].length) * sm, qCatalogo(cat["Característica"], 7)));
        posAp = mc[1].length;
      }
      // empaque: código del catálogo dentro de la cadena (el OCR a veces lo pega a ST: «044CPABY»)
      let emp = null, pos = -1;
      for (const e of [...(cat["Empaque"] || [])].sort((a, b) => norm(b).length - norm(a).length)) {
        const en = norm(e); if (en.length < 3) continue;
        const p = compacto.indexOf(en, posAp); if (p >= 0) { emp = e; pos = p; break; }
      }
      if (emp) {
        const finEmp = pos + norm(emp).length;
        pon("Empaque", emp, combinar(confDe(pos, finEmp), qCatalogo(cat["Empaque"], 6)));
        let antes = compacto.slice(posAp, pos);
        let m = antes.match(/(\d{1,2})$/);
        if (m) {
          const st = +m[1], a0 = posAp + m.index, ok = st >= 1 && st <= 30;
          pon("Tallos", st, ok ? combinar(confDe(a0, pos), 0.3) : 0.2, ok ? "" : "tallos por ramo fuera de rango");
          antes = antes.slice(0, m.index);
        }
        m = antes.match(/(\d{2,3})$/);
        if (m) {
          const ap = m[1], a0 = posAp + m.index, ok = (cat["Punto Corte"] || []).includes(ap);
          pon("Punto Corte", ap, ok ? combinar(confDe(a0, a0 + ap.length), qCatalogo(cat["Punto Corte"], 2)) : 0.2, ok ? "" : `APER leído «${ap}», fuera de catálogo`);
        }
        // después del empaque: BN + Lon + Peso (a veces pegados) → separar con el BN de la cabecera
        const bn = R["Núm. Bunch"] ? R["Núm. Bunch"].v : null;
        let d = compacto.slice(finEmp), k = finEmp;
        const bnDoble = bn != null && d.startsWith(String(bn));
        if (bnDoble) { d = d.slice(String(bn).length); k += String(bn).length; }
        const lon = [...(cat["Longitud"] || [])].sort((a, b) => b.length - a.length).find((l) => d.startsWith(l));
        if (lon) { pon("Longitud", +lon, combinar(confDe(k, k + lon.length), qCatalogo(cat["Longitud"], 2))); d = d.slice(lon.length); k += lon.length; }
        if (d) {
          const ok = (cat["Gramaje"] || []).includes(d);
          pon("Gramaje", d, ok ? combinar(confDe(k, k + d.length), qCatalogo(cat["Gramaje"], 3)) : 0.2, ok ? "" : `gramaje leído «${d}», fuera de catálogo`);
        }
        if (bn != null) {
          const r = R["Núm. Bunch"];
          R["Núm. Bunch"] = bnDoble ? { v: bn, c: combinar(r.c, 0.05), n: "" } : { v: bn, c: Math.min(r.c, 0.5), n: "el BN de la cabecera no coincide con la columna BN" };
        }
      }
      R._crudo = { v: crudo, c: 1, n: "" };
    }

    // número impreso bajo el código de barras (respaldo si la cámara no decodificó el código)
    const num = palabras.find((p) => /^\d{10}$/.test(norm(p.t)) && /^00/.test(norm(p.t)));
    if (num) pon("Código impreso", norm(num.t), num.s);

    for (const [c, q] of [["Tipo Caja", qCatalogo(cat["Tipo Caja"], 2)], ["Pedido", 0.5], ["Caja n/N", 0.2]])
      if (R[c]) R[c].c = combinar(R[c].c, q);
    return R;
  }

  const OBLIGATORIOS = ["Variedad", "Cliente", "Gramaje", "Tallos", "Núm. Bunch", "Tipo Caja", "Empaque", "Punto Corte"];
  function camposARevisar(R) {
    return OBLIGATORIOS.filter((c) => !R[c] || R[c].c < UMBRAL_CAMPO);
  }

  g.ParserCF = { extraer, camposARevisar, norm, similitud, mejorDeCatalogo, combinar, qCatalogo, OBLIGATORIOS, UMBRAL_CAMPO };
})(typeof window !== "undefined" ? window : globalThis);
