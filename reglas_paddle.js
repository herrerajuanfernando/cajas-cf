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
    // el nombre del cliente se corta y se mezcla con otras notas: siempre se confirma
    if (R["Cliente"]) R["Cliente"] = { v: R["Cliente"].v, c: Math.min(R["Cliente"].c, 0.7), n: "confirme el cliente" };
    R._lineas = x;
    return R;
  }

  P.extraerPaddle = extraerPaddle;
  P.paraFormulario = paraFormulario;
})(typeof window !== "undefined" ? window : globalThis);
