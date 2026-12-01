/*  ocr_paddle.js — Lector PaddleOCR (modelos PP-OCRv3, los mismos de RapidOCR) dentro del navegador con onnxruntime-web.
    Entrada: un canvas. Salida: palabras [{t, s, x0, x1, y0, y1}], el mismo formato que usa parser.js.
    1) «det» dibuja un mapa de dónde hay texto; 2) cada mancha es un renglón; 3) «rec» lee cada renglón. */
(function (g) {
  "use strict";
  const base = () => new URL("vendor/", g.OCR_PADDLE_BASE || location.href).href;
  let cargando = null;
  function preparar() {
    if (!cargando) {
      cargando = (async () => {
        ort.env.wasm.wasmPaths = base() + "ort/";
        ort.env.wasm.numThreads = 1;            // GitHub Pages no permite varios hilos
        const op = { executionProviders: ["wasm"] };
        const [det, rec, car] = await Promise.all([
          ort.InferenceSession.create(base() + "paddle/det.onnx", op),
          ort.InferenceSession.create(base() + "paddle/rec.onnx", op),
          fetch(base() + "paddle/caracteres.json").then((r) => r.json()),
        ]);
        return { det, rec, letras: ["", ...car, " "] };   // 0 = vacío (CTC); el último es el espacio
      })();
      cargando.catch(() => { cargando = null; });
    }
    return cargando;
  }

  const lienzo = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

  // Tensor [1,3,alto,ancho] en orden BGR, como lo entrenaron
  function tensor(ctx, w, h, media, desv, anchoTotal) {
    const d = ctx.getImageData(0, 0, w, h).data, W = anchoTotal || w, a = new Float32Array(3 * W * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = 4 * (y * w + x), j = y * W + x;
      for (let k = 0; k < 3; k++) a[k * W * h + j] = (d[i + 2 - k] / 255 - media[k]) / desv[k];
    }
    return new ort.Tensor("float32", a, [1, 3, h, W]);
  }

  async function detectar(m, img) {
    const lado = Math.max(img.width, img.height), e = Math.min(1600 / lado, Math.max(1, 736 / Math.min(img.width, img.height)));
    const w = Math.max(32, Math.round(img.width * e / 32) * 32), h = Math.max(32, Math.round(img.height * e / 32) * 32);
    const c = lienzo(w, h), ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, 0, 0, w, h);
    const t = tensor(ctx, w, h, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]);
    const out = await m.det.run({ [m.det.inputNames[0]]: t });
    const p = out[m.det.outputNames[0]].data;

    const masc = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (p[y * w + x] > 0.3) {                     // dilatación 2×2
        masc[y * w + x] = 1; if (x + 1 < w) masc[y * w + x + 1] = 1; if (y + 1 < h) masc[(y + 1) * w + x] = 1;
      }
    }
    const cajas = [], pila = new Int32Array(w * h), puntos = new Int32Array(w * h);
    for (let ini = 0; ini < w * h; ini++) {
      if (masc[ini] !== 1) continue;
      let n = 0, tope = 0, suma = 0; pila[tope++] = ini; masc[ini] = 2;
      while (tope) {
        const i = pila[--tope]; puntos[n++] = i; suma += p[i];
        const x = i % w;
        for (const v of [x > 0 ? i - 1 : -1, x + 1 < w ? i + 1 : -1, i - w, i + w])
          if (v >= 0 && v < w * h && masc[v] === 1) { masc[v] = 2; pila[tope++] = v; }
      }
      if (n < 10 || suma / n < 0.5) continue;
      let mx = 0, my = 0; for (let k = 0; k < n; k++) { mx += puntos[k] % w; my += (puntos[k] / w) | 0; } mx /= n; my /= n;
      let xx = 0, yy = 0, xy = 0;
      for (let k = 0; k < n; k++) { const dx = (puntos[k] % w) - mx, dy = ((puntos[k] / w) | 0) - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
      let ang = 0.5 * Math.atan2(2 * xy, xx - yy);   // inclinación del renglón
      if (Math.abs(ang) > 0.35 || xx < 4 * yy) ang = 0;
      const co = Math.cos(ang), si = Math.sin(ang);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let k = 0; k < n; k++) {
        const dx = (puntos[k] % w) - mx, dy = ((puntos[k] / w) | 0) - my, u = dx * co + dy * si, v = -dx * si + dy * co;
        if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v;
      }
      let bw = u1 - u0 + 1, bh = v1 - v0 + 1;
      if (Math.min(bw, bh) < 3) continue;
      const crece = (bw * bh * 1.6) / (2 * (bw + bh));   // la mancha es más chica que la letra: se agranda
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
      bw += 2 * crece; bh += 2 * crece;
      const sx = img.width / w, sy = img.height / h;
      cajas.push({ cx: (mx + cu * co - cv * si) * sx, cy: (my + cu * si + cv * co) * sy, w: bw * sx, h: bh * sy, ang });
    }
    return cajas;
  }

  async function leerRenglon(m, img, b) {
    const e = 48 / b.h, w = Math.min(1200, Math.max(16, Math.round(b.w * e))), W = Math.max(320, w);
    const c = lienzo(w, 48), ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high";
    ctx.translate(w / 2, 24); ctx.scale(w / b.w, 48 / b.h); ctx.rotate(-b.ang); ctx.translate(-b.cx, -b.cy);
    ctx.drawImage(img, 0, 0);
    const out = await m.rec.run({ [m.rec.inputNames[0]]: tensor(ctx, w, 48, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5], W) });
    const o = out[m.rec.outputNames[0]], [, pasos, clases] = o.dims, d = o.data;
    let texto = "", conf = 0, n = 0, antes = 0;
    for (let t = 0; t < pasos; t++) {
      let mejor = 0, val = d[t * clases];
      for (let k = 1; k < clases; k++) if (d[t * clases + k] > val) { val = d[t * clases + k]; mejor = k; }
      if (mejor && mejor !== antes) { texto += m.letras[mejor] || ""; conf += val; n++; }
      antes = mejor;
    }
    return { texto: texto.trim(), conf: n ? conf / n : 0 };
  }

  // Devuelve renglones y, además, palabras separadas por espacios (la posición horizontal se reparte en proporción)
  async function leer(img, avance) {
    const m = await preparar();
    const cajas = await detectar(m, img);
    const renglones = [], palabras = [];
    for (let i = 0; i < cajas.length; i++) {
      const b = cajas[i], r = await leerRenglon(m, img, b);
      if (avance && i % 8 === 0) { avance(i, cajas.length); await new Promise((ok) => setTimeout(ok, 0)); }
      if (!r.texto || r.conf < 0.5) continue;
      const x0 = b.cx - b.w / 2, largo = r.texto.length;
      renglones.push({ t: r.texto, s: r.conf, x0, x1: x0 + b.w, y0: b.cy - b.h / 2, y1: b.cy + b.h / 2 });
      let pos = 0;
      for (const trozo of r.texto.split(" ")) {
        if (trozo) {
          const a = x0 + (b.w * pos) / largo, z = x0 + (b.w * (pos + trozo.length)) / largo;
          const cy = b.cy + Math.tan(b.ang) * ((a + z) / 2 - b.cx), alto = b.h * 0.8;
          palabras.push({ t: trozo, s: r.conf, x0: a, x1: z, y0: cy - alto / 2, y1: cy + alto / 2 });
        }
        pos += trozo.length + 1;
      }
    }
    return { renglones, palabras };
  }

  // Etiqueta principal: se agrupan los renglones cercanos y gana el grupo con más letra legible (cantidad × tamaño),
  // que es la etiqueta más cercana a la cámara. Se recorta y se amplía para volver a leerla.
  function recortarEtiqueta(img, renglones) {
    if (renglones.length < 3) return null;
    const padre = renglones.map((_, i) => i);
    const raiz = (i) => (padre[i] === i ? i : (padre[i] = raiz(padre[i])));
    for (let i = 0; i < renglones.length; i++) for (let j = i + 1; j < renglones.length; j++) {
      const a = renglones[i], b = renglones[j], ha = a.y1 - a.y0, hb = b.y1 - b.y0, h = Math.min(ha, hb);
      if (Math.max(ha, hb) > 2.2 * h) continue;                           // un rótulo grande no es de la etiqueta
      const dx = Math.max(0, a.x0 - b.x1, b.x0 - a.x1), dy = Math.max(0, a.y0 - b.y1, b.y0 - a.y1);
      if (dx < 5 * h && dy < 2.2 * h) padre[raiz(i)] = raiz(j);
    }
    const grupos = new Map();
    renglones.forEach((r, i) => { const k = raiz(i); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(r); });
    const nota = (g) => g.reduce((t, r) => t + r.t.length * (r.y1 - r.y0), 0);
    const g = [...grupos.values()].sort((a, b) => nota(b) - nota(a))[0];
    const hs = g.map((r) => r.y1 - r.y0).sort((a, b) => a - b), h = hs[hs.length >> 1];
    const L = Math.max(0, Math.min(...g.map((r) => r.x0)) - 2 * h), T = Math.max(0, Math.min(...g.map((r) => r.y0)) - 2 * h);
    const W = Math.min(img.width, Math.max(...g.map((r) => r.x1)) + 2 * h) - L, H = Math.min(img.height, Math.max(...g.map((r) => r.y1)) + 3 * h) - T;
    if (W < 100 || H < 60 || (W > 0.93 * img.width && H > 0.8 * img.height)) return null;   // ya llena la foto
    const e = Math.min(3, 1600 / W);
    const c = lienzo(Math.round(W * e), Math.round(H * e)), ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingQuality = "high"; ctx.drawImage(img, L, T, W, H, 0, 0, c.width, c.height);
    return c;
  }

  g.OcrPaddle = { preparar, leer, recortarEtiqueta };
})(window);
