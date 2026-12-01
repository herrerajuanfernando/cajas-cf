/*  reglas_paddle.js — Reparte en campos el texto de OcrPaddle (etiquetas de Gypsophila).
    Este lector pega las columnas («03MI35», «7260CB3»), así que se trabaja sobre el renglón sin espacios
    y se usa el empaque como ancla: … color  APER  ST  [EMPAQUE]  BN  LON  PESO                            */
(function (g) {
  "use strict";
  const P = g.ParserCF;
  // letras y números que el lector confunde se igualan en los dos lados
  const K = (s) => P.norm(s).replace(/[OQ]/g, "0").replace(/[IL]/g, "1");

  function filas(palabras) {
    const hs = palabras.map((p) => p.y1 - p.y0).sort((a, b) => a - b), alto = hs[hs.length >> 1] || 10;
    let mejor = null;
    for (let d = -80; d <= 80; d += 4) {                     // inclinación de −8° a 8°
      const t = Math.tan((d / 10) * Math.PI / 180);
      const o = palabras.map((p) => ({ p, y: (p.y0 + p.y1) / 2 - t * (p.x0 + p.x1) / 2 })).sort((a, b) => a.y - b.y);
      const fs = []; let f = null;
      for (const q of o) {
        if (f && q.y - f.y <= 0.45 * alto) { f.w.push(q.p); f.y += (q.y - f.y) / f.w.length; } else { f = { y: q.y, w: [q.p] }; fs.push(f); }
      }
      const nota = fs.reduce((s, x) => s + x.w.length ** 2, 0) - Math.abs(d) * 0.01;
      if (!mejor || nota > mejor.nota) mejor = { nota, fs, t, alto };
    }
    mejor.fs.forEach((f) => f.w.sort((a, b) => a.x0 - b.x0));
    return mejor;
  }

  // El valor del catálogo que aparece dentro del texto (el más largo; si se repite, el último)
  function dentro(texto, catalogo, minimo) {
    let mejor = null;
    for (const v of catalogo || []) {
      const k = K(v); if (k.length < (minimo || 3)) continue;
      const i = texto.lastIndexOf(k);
      if (i >= 0 && (!mejor || k.length > mejor.k.length)) mejor = { v, k, i };
    }
    return mejor;
  }

  // Confusiones frecuentes de este lector entre letras y números parecidos
  const J = (x) => x.replace(/[8B]/g, "0").replace(/S/g, "5");

  // Empaque exacto; si no, con un carácter confundido o el último cortado, pero solo pegado a los tallos (ST)
  function empaqueEn(texto, cat) {
    const exacto = dentro(texto, cat["Empaque"], 4);
    if (exacto) return { ...exacto, seguro: true };
    const jt = J(texto); let mejor = null;
    for (const v of cat["Empaque"] || []) {
      const k = K(v); if (k.length < 4) continue;
      for (const largo of k.length >= 6 ? [k.length, k.length - 1] : [k.length]) {
        const i = jt.lastIndexOf(J(k).slice(0, largo));
        if (i > 0 && /\d$/.test(texto.slice(0, i)) && (!mejor || largo > mejor.largo)) mejor = { v, i, largo, k: texto.slice(i, i + largo), seguro: false };
      }
    }
    return mejor || empaqueUnError(texto, cat);
  }

  const TALLOS_CONFUSOS = /[0-9DA][0-9DA]$/;
  const comoNumero = (x) => x.replace(/D/g, "0").replace(/A/g, "4");
  // Empaque largo con un solo carácter equivocado («TMR16» o «TART6» por «TAR16»)
  function empaqueUnError(texto, cat) {
    let mejor = null;
    for (const v of cat["Empaque"] || []) {
      const k = K(v); if (k.length < 5) continue;
      for (let i = texto.length - k.length; i > 0; i--) {
        let errores = 0;
        for (let j = 0; j < k.length && errores < 2; j++) if (texto[i + j] !== k[j]) errores++;
        if (errores === 1 && TALLOS_CONFUSOS.test(texto.slice(0, i)) && /\d/.test(texto.slice(i - 2, i))) { if (!mejor || i > mejor.i) mejor = { v, i, k: texto.slice(i, i + k.length), seguro: false }; break; }
      }
    }
    return mejor;
  }

  // «Xlence» o «Xlence Tinted» aunque el resto del nombre salga mal escrito
  function variedadAprox(texto, cat) {
    if (!/X1?[E1]?NCE|X1ENC|XIENC|YPS0PH/.test(texto) || !/X1?[E1]?N/.test(texto)) return null;
    const v = /T1N|T1M|TLN/.test(texto) ? "Xlence Tinted" : "Xlence";
    return (cat["Variedad"] || []).includes(v) ? v : null;
  }

  function despues(resto, cat) {                              // BN + LON + PESO
    const pesos = [...(cat["Gramaje"] || [])].sort((a, b) => b.length - a.length);
    for (const sobra of ["", "\\d?"]) {            // 2.ª vuelta: a veces se repite un dígito entre longitud y peso
      for (const lon of cat["Longitud"] || []) {
        for (const peso of pesos) {
          const m = resto.match(new RegExp("^[A-Z]{0,2}(\\d{1,3}?)" + lon + sobra + K(peso)));
          if (m && +m[1] > 0) return { bn: +m[1], lon, peso };
        }
      }
    }
    return null;
  }

  function extraerPaddle(palabras, cat) {
    const sal = { lineas: [], bnCabecera: null, suma: 0, cuadra: false };
    if (!palabras.length) return sal;
    const { fs, alto } = filas(palabras);
    for (const f of fs) {
      const m = K(f.w.map((p) => p.t).join("")).match(/BN(\d{1,3})(?!\d{2})/) || f.w.map((p) => p.t).join(" ").match(/BN\s*[:;.]\s*(\d{1,3})/);
      if (m) { sal.bnCabecera = +m[1]; break; }
    }
    const textos = fs.map((f) => ({ y: f.y, k: K(f.w.map((p) => p.t).join("")), s: Math.min(...f.w.map((p) => p.s)) }));
    textos.forEach((f, i) => {
      if (/DEST1N|KUEHNE|NAGE/.test(f.k)) return;            // pie de la etiqueta, no es una línea de flor
      const emp = empaqueEn(f.k, cat);
      if (!emp) return;
      let val = despues(f.k.slice(emp.i + emp.k.length), cat);
      let junto = f.k;
      if (!val) {                                            // columnas torcidas: BN/LON/PESO quedó en el renglón vecino
        for (const j of [i - 1, i + 1]) {
          if (!textos[j] || Math.abs(textos[j].y - f.y) > 1.2 * alto) continue;
          val = despues(f.k.slice(emp.i + emp.k.length) + textos[j].k, cat) || despues(textos[j].k, cat);
          if (val) break;
        }
      }
      let antes = junto.slice(0, emp.i);
      if (TALLOS_CONFUSOS.test(antes) && !/\d\d$/.test(antes)) antes = antes.slice(0, -2) + comoNumero(antes.slice(-2));
      if (!val) {                                            // se salva lo que sí se leyó: tallos, empaque, color y peso
        if (!/\d{2}$/.test(antes) || emp.v === "NOEMP" || !dentro(antes, cat["Característica"], 3)) return;   // una línea de flor siempre trae su color
        const resto = f.k.slice(emp.i + emp.k.length);
        const peso = [...(cat["Gramaje"] || [])].filter((g) => g.length >= 3).sort((a, b) => b.length - a.length).find((g) => resto.endsWith(K(g)));
        val = { bn: 0, lon: "", peso: peso || "" };
      }
      let st = "", aper = "";
      let m = antes.match(/(\d{2})$/); if (m) { st = +m[1]; antes = antes.slice(0, -2); }
      m = antes.match(/(100|75|80|85|90|95)$/);
      if (m) { aper = m[1]; antes = antes.slice(0, -m[1].length); } else if (/STAND/.test(antes)) { aper = "STANDAR"; antes = antes.slice(0, antes.lastIndexOf("STAND")); }
      // nombre y color: en este renglón o, si la etiqueta está torcida, en el de arriba
      const arriba = textos[i - 1] && Math.abs(textos[i - 1].y - f.y) <= 1.4 * alto ? textos[i - 1].k : "";
      const abajo = textos[i + 1] && Math.abs(textos[i + 1].y - f.y) <= 1.4 * alto ? textos[i + 1].k : "";
      // color: primero el de este mismo renglón (aunque salga cortado) y solo después el del renglón de arriba
      const porInicio = (texto) => {
        const cand = (cat["Característica"] || []).filter((c) => K(c).length >= 9 && texto.includes(K(c).slice(0, 7)));
        return cand.length && new Set(cand.map((c) => K(c).slice(0, 7))).size === 1 ? { v: cand.sort((a, b) => a.length - b.length)[0] } : null;
      };
      const propio = dentro(antes, cat["Característica"], 3);
      const color = propio || porInicio(antes) || dentro(arriba, cat["Característica"], 4) || porInicio(arriba);
      const colorSeguro = !!propio;
      let vari = dentro(antes, cat["Variedad"], 5) || dentro(arriba, cat["Variedad"], 5) || dentro(abajo, cat["Variedad"], 5);
      let variSegura = !!vari;
      if (vari && vari.v === "Xlence" && /T1N|TLN/.test(antes + " " + arriba + " " + abajo) && (cat["Variedad"] || []).includes("Xlence Tinted")) vari = { v: "Xlence Tinted" };
      if (!vari) { const a = variedadAprox(antes + " " + arriba + " " + abajo, cat); if (a) vari = { v: a }; }
      if (vari && vari.v === "Xlence" && color && color.v !== "NINGUNO" && (cat["Variedad"] || []).includes("Xlence Tinted")) { vari = { v: "Xlence Tinted" }; variSegura = false; }
      const gramOk = (cat["Gramaje"] || []).includes(val.peso);
      sal.lineas.push({
        v: { "Variedad": vari ? vari.v : "", "Característica": color ? color.v : "", "Punto Corte": aper, "Tallos": st, "Empaque": emp.v,
          "Núm. Bunch": val.bn, "Longitud": val.lon ? +val.lon : "", "Gramaje": val.peso },
        c: { "Variedad": vari ? (variSegura ? 0.9 : 0.5) : 0, "Característica": color ? (colorSeguro ? 0.9 : 0.5) : 0, "Punto Corte": aper ? 0.9 : 0, "Tallos": st >= 1 && st <= 30 ? 0.9 : 0.2,
          "Empaque": emp.seguro ? 0.9 : 0.5, "Núm. Bunch": val.bn ? 0.7 : 0, "Longitud": val.lon ? 0.9 : 0, "Gramaje": gramOk ? 0.9 : 0.2 },
      });
    });
    const con = sal.lineas.find((l) => l.v["Variedad"]);
    for (const l of sal.lineas) if (!l.v["Variedad"] && con) { l.v["Variedad"] = con.v["Variedad"]; l.c["Variedad"] = 0.5; }
    sal.suma = sal.lineas.reduce((s, l) => s + l.v["Núm. Bunch"], 0);
    sal.cuadra = sal.bnCabecera !== null && sal.lineas.length > 0 && sal.suma === sal.bnCabecera;
    if (sal.cuadra) sal.lineas.forEach((l) => { l.c["Núm. Bunch"] = 0.95; });
    return sal;
  }

  /* Datos por su UBICACIÓN en la etiqueta:
       fila 1            cliente (arriba del todo, a la izquierda)
       fila 2            subcliente
       ── línea ──
       Marca   Tipo   Pedido   BN: n   n/N      <- la fila encerrada entre las dos líneas
       ── línea ──
       … CAR  APER  ST  Emp …                   <- el punto de apertura es la columna bajo «APER»            */
  function porUbicacion(palabras, cat) {
    const sal = { cliente: "", marca: "", tipo: "", aper: [] };
    if (!palabras.length) return sal;
    const { t, alto } = filas(palabras);
    const w = palabras.map((p) => ({ ...p, y: (p.y0 + p.y1) / 2 - t * (p.x0 + p.x1) / 2 }));
    const h = alto;
    const enFila = (y, tol) => w.filter((p) => Math.abs(p.y - y) <= (tol || 0.75) * h).sort((a, b) => a.x0 - b.x0);

    const marcaBN = w.find((p) => /^BN\s*[:;.]/i.test(p.t)) || w.find((p) => /BN\s*[:;]\s*\d/i.test(p.t));
    if (marcaBN) {
      const izq = enFila(marcaBN.y, 0.9).filter((p) => p.x0 < marcaBN.x0 && !/^(PULL|DATE|VARIETY|FLORAL|CAR|BN)/i.test(P.norm(p.t)));
      const tipos = (cat["Tipo Caja"] || []).map(K);
      let iTipo = -1;
      izq.forEach((p, i) => { if (tipos.includes(K(p.t))) iTipo = i; });
      if (iTipo >= 0) sal.tipo = (cat["Tipo Caja"] || [])[tipos.indexOf(K(izq[iTipo].t))];
      const antes = (iTipo >= 0 ? izq.slice(0, iTipo) : izq).filter((p) => /[A-Za-z]{2,}/.test(p.t));
      sal.marca = antes.map((p) => p.t).join(" ").trim();

      // cliente: la fila más alta de la etiqueta cuyo texto arranca en el margen izquierdo
      const margen = antes.length ? antes[0].x0 : Math.min(...w.filter((p) => p.y < marcaBN.y && p.y > marcaBN.y - 6 * h).map((p) => p.x0));
      const arriba = w.filter((p) => p.y < marcaBN.y - 0.9 * h && p.y > marcaBN.y - 6.5 * h && Math.abs(p.x0 - margen) <= 3.5 * h && /[A-Za-z]{2,}/.test(p.t))
        .sort((a, b) => a.y - b.y);
      if (arriba.length) {
        const nombre = [];
        let fin = null;
        for (const p of enFila(arriba[0].y, 0.9).filter((q) => q.x0 >= margen - 3.5 * h)) {
          if (/^\d{3,}$/.test(p.t) || /^(UPC|PRE)/i.test(p.t) || (fin !== null && p.x0 - fin > 3 * h)) break;
          nombre.push(p.t); fin = p.x1;
        }
        sal.cliente = nombre.join(" ").trim();
      }
    }

    const cab = w.find((p) => /APER|APEK|APFR/i.test(p.t));
    if (cab) {
      const i = cab.t.search(/APER|APEK|APFR/i), xa = cab.x0 + ((i + 2) * (cab.x1 - cab.x0)) / cab.t.length;
      const validos = cat["Punto Corte"] || [];
      const hallados = [];
      for (const p of w) {
        if (p.y <= cab.y + 0.5 * h || p.y > cab.y + 9 * h) continue;
        const re = /STAND[A-Z]*|\d{2,3}/gi; let m;
        while ((m = re.exec(p.t))) {
          const x = p.x0 + ((m.index + m[0].length / 2) * (p.x1 - p.x0)) / p.t.length;
          const v = /^STAND/i.test(m[0]) ? "STANDAR" : m[0];
          if (validos.includes(v) && Math.abs(x - xa) <= 2 * h) hallados.push({ v, y: p.y });
        }
      }
      sal.aper = hallados.sort((a, b) => a.y - b.y).map((x) => x.v);
    }
    return sal;
  }

  /* Variedad: en Gypsophila son pocos nombres, así que se busca cada uno en TODA la etiqueta tolerando letras mal leídas.
     La distancia es la de edición del nombre contra cualquier trozo del renglón (0 = escrito igual). */
  const LETRAS = (s) => String(s).normalize("NFKD").toUpperCase().replace(/0/g, "O").replace(/[1|]/g, "I").replace(/5/g, "S").replace(/8/g, "B").replace(/[^A-Z]/g, "");
  function distancia(patron, texto) {
    let fila = new Array(texto.length + 1).fill(0);
    for (let i = 1; i <= patron.length; i++) {
      const sig = [i];
      for (let j = 1; j <= texto.length; j++) sig.push(Math.min(fila[j - 1] + (patron[i - 1] === texto[j - 1] ? 0 : 1), fila[j] + 1, sig[j - 1] + 1));
      fila = sig;
    }
    return Math.min(...fila);
  }
  function variedadGyp(palabras, cat) {
    if (!palabras.length) return null;
    const rs = filas(palabras).fs.map((f) => LETRAS(f.w.map((p) => p.t).join(""))).filter((r) => !/DESTIN|KUEHNE|NAGEL/.test(r));
    const hay = (pat, r, max) => distancia(pat, r) <= max;
    const halladas = [];
    rs.forEach((r, i) => {
      const gyp = hay("GYPSOPHILA", r, 3), cerca = [rs[i - 1] || "", r, rs[i + 1] || ""];
      let familia = null, errores = 0;
      if (!/EXCEL/.test(r) && (hay("XLENCE", r, gyp ? 2 : 1) || r.includes("LENCE"))) { familia = "Xlence"; errores = distancia("XLENCE", r); }
      else if (hay("BILLION", r, 2) && cerca.some((x) => hay("LIGHTS", x, 2))) familia = "Billion Lights";
      else if (hay("SMALLBLOOM", r, 2)) familia = "Small Bloom";
      else if (gyp && hay("CLOUDS", r, 1)) familia = "Clouds";
      else if (gyp && r.includes("ANGEL")) familia = "Angel";
      if (!familia) return;
      const tinted = hay("TINTED", r, 1) || (gyp && cerca.some((x) => hay("TINTED", x, 1)));
      const glitter = cerca.some((x) => hay("GLITTER", x, 1)), guirnalda = hay("GARLAND", r, 1);
      let v = familia;
      if (familia === "Xlence") v = guirnalda ? "Xlence - Garlands" : tinted && glitter ? "Xlence + Tinted + Glitter" : glitter ? "Xlence + Glitter" : tinted ? "Xlence Tinted" : "Xlence";
      else if (tinted && (familia === "Angel" || familia === "Billion Lights")) v = familia + " Tinted";
      if ((cat["Variedad"] || []).includes(v)) halladas.push({ v, seguro: errores <= 1 && gyp });
    });
    if (halladas.length) {
      const mejor = halladas.find((h) => h.seguro) || halladas[0];
      return { ...mejor, varias: [...new Set(halladas.map((h) => h.v))] };
    }
    // dice «Gypsophila» pero el nombre no se lee: se propone la más común, siempre para confirmar
    if (rs.some((r) => hay("GYPSOPHILA", r, 2) || r.includes("EXCELLENCE"))) {
      // «Watercolor» o «Rainbow» solo salen en flor tinturada
      const v = rs.some((r) => /WATERCOLOR|RAINBOW|RALNBOW/.test(r)) ? "Xlence Tinted" : "Xlence";
      return { v, seguro: false, supuesta: true, varias: [v] };
    }
    return null;
  }

  // Campos para el formulario actual (una línea). Con varias líneas no se rellena lo que cambia entre ellas.
  function paraFormulario(palabras, cat) {
    const R = P.extraer(palabras, cat), x = extraerPaddle(palabras, cat);
    const campos = ["Variedad", "Característica", "Punto Corte", "Tallos", "Empaque", "Núm. Bunch", "Longitud", "Gramaje"];
    // lo que las reglas antiguas hayan puesto en estos campos se muestra solo como dato por revisar
    for (const k of campos) if (R[k]) R[k] = { v: R[k].v, c: Math.min(R[k].c, 0.5), n: "revise este dato" };
    if (x.lineas.length) {
      for (const k of campos) {
        const valores = [...new Set(x.lineas.map((l) => String(l.v[k])))];
        if (k === "Núm. Bunch") continue;
        if (valores.length === 1 && valores[0] !== "") R[k] = { v: x.lineas[0].v[k], c: x.lineas[0].c[k], n: "revise este dato" };
        else if (valores.length > 1) delete R[k];
      }
    }
    if (x.bnCabecera) {                                       // ramos de la caja = «BN:» de la cabecera
      const coincide = x.lineas.length === 1 && x.cuadra;
      R["Núm. Bunch"] = { v: x.bnCabecera, c: coincide ? 0.97 : 0.6, n: coincide ? "" : "revise los ramos" };
    }
    const u = porUbicacion(palabras, cat);
    if (u.cliente) R["Cliente"] = { v: u.cliente, c: 0.7, n: "confirme el cliente" };
    if (u.marca) {
      const [v, parecido] = P.mejorDeCatalogo(u.marca, [...(cat["Marca"] || []), "Florsani"]);
      R["Marca"] = parecido >= 0.75 ? { v, c: 0.9, n: "" } : { v: u.marca, c: 0.6, n: "revise la marca" };
    } else if (R["Marca"] && R["Marca"].c < 0.8) delete R["Marca"];
    if (u.tipo) R["Tipo Caja"] = { v: u.tipo, c: 0.9, n: "" };
    if (!R["Variedad"] || !(cat["Variedad"] || []).includes(R["Variedad"].v)) {
      const deLineas = x.lineas.map((l) => l.v["Variedad"]).filter(Boolean);
      const g = deLineas.length ? { v: deLineas[0], seguro: false, varias: [...new Set(deLineas)] } : variedadGyp(palabras, cat);
      if (g) {
        let v = g.v;
        const tenida = x.lineas.some((l) => l.v["Característica"] && l.v["Característica"] !== "NINGUNO");
        if (!deLineas.length && v === "Xlence" && tenida && (cat["Variedad"] || []).includes("Xlence Tinted")) v = "Xlence Tinted";
        const segura = g.seguro && g.varias.length === 1 && v === g.v;
        R["Variedad"] = { v, c: segura ? 0.85 : 0.5, n: g.varias.length > 1 ? `la caja tiene ${g.varias.join(" y ")}: confirme` : segura ? "" : "confirme la variedad" };
      }
    }
    const aperturas = [...new Set(u.aper)];
    if (aperturas.length === 1 && (!R["Punto Corte"] || R["Punto Corte"].c < 0.8)) R["Punto Corte"] = { v: aperturas[0], c: 0.9, n: "" };
    // el nombre del cliente se corta y se mezcla con otras notas: siempre se confirma
    if (R["Cliente"]) R["Cliente"] = { v: R["Cliente"].v, c: Math.min(R["Cliente"].c, 0.7), n: "confirme el cliente" };
    R._lineas = x;
    return R;
  }

  P.extraerPaddle = extraerPaddle;
  P.paraFormulario = paraFormulario;
  P.variedadGyp = variedadGyp;
})(typeof window !== "undefined" ? window : globalThis);
