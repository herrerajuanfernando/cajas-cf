/*  app.js — Florsani · Cuarto frío (Cajas sin pistolear)
    Sin internet: foto de la etiqueta → código de barras + OCR en el celular → revisión → cola local.
    Con señal: «Subir» abre el Forms ya lleno (un lote = varias cajas) → Power Automate → Excel.  */
(() => {
  "use strict";
  const CFG = window.CONFIG_CF, P = window.ParserCF;
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
  const abs = (p) => new URL(p, location.href).href;

  // ---------------------------------------------------------------- almacenamiento local
  const LS = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { alert("No se pudo guardar en el celular: " + e.message); } },
  };
  let sesion = LS.get("cf_sesion", null);          // {modulo, finca, nombre, pin}
  let cola = LS.get("cf_cola", []), hist = LS.get("cf_hist", []), lotes = LS.get("cf_lotes", []);
  let colaSheet = LS.get("cf_cola_sheet", []);   // cajas que faltan por guardar en el Google Sheet
  let catalogos = {};
  let actual = { id: "", fuente: "", ocr: null, usoFoto: false };
  let ubicBase = "", fincaResumen = null;

  // ORDEN FIJO: lo lee el Office Script del Excel. No cambiar sin cambiar el script.
  const CAMPOS_LOTE = ["ID", "Fuente código", "Fecha", "Finca", "Responsable", "Variedad", "Cliente", "Gramaje",
    "Punto Corte", "Característica", "Empaque", "Tallos", "Longitud", "Cantidad Cajas", "Núm. Bunch", "Marca",
    "Tipo Caja", "Num Palet", "OBSERVACIONES", "Pedido", "Caja n/N", "Subcliente", "Categoría",
    "Estado validación", "Corregidos", "Registrado en"];
  const limpiar = (v) => String(v ?? "").replace(/[;|\r\n]+/g, ",").trim();

  // ---------------------------------------------------------------- utilidades
  const avisar = (sel, tipo, txt) => { $(sel).innerHTML = txt ? `<div class="aviso ${tipo}">${txt}</div>` : ""; };
  const espera = (txt) => { if (txt) { $("#esperaTxt").textContent = txt; $("#espera").classList.remove("oculto"); } else $("#espera").classList.add("oculto"); };
  const confirmar = (txt) => new Promise((res) => {
    $("#confTxt").textContent = txt; const d = $("#dlgConfirmar"); d.showModal();
    $("#confSi").onclick = () => { d.close(); res(true); }; $("#confNo").onclick = () => { d.close(); res(false); };
  });
  const hoy = (d = new Date()) => {
    const x = new Date(d);
    if (CFG.HORA_CAMBIO_DE_DIA != null && x.getHours() >= CFG.HORA_CAMBIO_DE_DIA) x.setDate(x.getDate() + 1);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  };
  const num = (v) => (v === "" || v == null ? 0 : +v);
  const tallosDe = (r) => num(r["Cantidad Cajas"]) * num(r["Núm. Bunch"]) * num(r["Tallos"]);

  // ---------------------------------------------------------------- inicio
  async function iniciar() {
    $("#versionTxt").textContent = "Versión " + CFG.VERSION;
    try { catalogos = await (await fetch("catalogos.json")).json(); } catch { catalogos = {}; }
    if (catalogos["Característica"] && !catalogos["Característica"].includes("NINGUNO")) catalogos["Característica"].push("NINGUNO");
    for (const k of ["Variedad", "Gramaje", "Punto Corte", "Empaque", "Tipo Caja", "Característica", "Marca"]) {
      const dl = document.createElement("datalist"); dl.id = "dl-" + k;
      dl.innerHTML = (catalogos[k] || []).map((v) => `<option value="${String(v).replace(/"/g, "&quot;")}">`).join("");
      document.body.appendChild(dl);
    }
    window.addEventListener("online", pintarRed); window.addEventListener("offline", pintarRed);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    prepararZXing();
    if (sesion && sesion.modulo === "cajas") entrarCajas(); else mostrarIngreso();
  }

  // ---------------------------------------------------------------- pantalla de ingreso
  let ingreso = { modulo: "", finca: "" };
  function mostrarIngreso() {
    $("#vIngreso").classList.remove("oculto"); $("#vCajas").classList.add("oculto"); $("#vPendiente").classList.add("oculto");
    $("#usuarioBox").classList.add("oculto"); $("#subtitulo").textContent = "Cuarto frío";
    if (sesion) { ingreso = { modulo: sesion.modulo, finca: sesion.finca }; $("#clave").value = sesion.pin || ""; }
    pintarIngreso();
  }
  function pintarIngreso() {
    for (const b of $$("[data-modulo]")) b.classList.toggle("sel", b.dataset.modulo === ingreso.modulo);
    for (const b of $$("[data-finca]")) b.classList.toggle("sel", b.dataset.finca === ingreso.finca);
    $("#ingresoDatos").classList.toggle("oculto", !ingreso.modulo);
    const sel = $("#selNombre"), previo = sel.value || (sesion && sesion.nombre) || "";
    if (!ingreso.finca) sel.innerHTML = `<option value="">Elija la finca primero…</option>`;
    else {
      const nombres = (CFG.NOMBRES && CFG.NOMBRES[ingreso.finca]) || [];
      sel.innerHTML = `<option value="">Elija su nombre…</option>` + nombres.map((n) => `<option>${n}</option>`).join("") + `<option value="__otro">Otro (escribir)</option>`;
      if (nombres.includes(previo)) sel.value = previo;
      else if (previo) { sel.value = "__otro"; $("#otroNombre").value = previo; }
    }
    $("#otroNombre").classList.toggle("oculto", sel.value !== "__otro");
  }
  for (const b of $$("[data-modulo]")) b.onclick = () => {
    // Flor Sobrante ahora es una app aparte
    if (b.dataset.modulo.startsWith("fs_")) { location.href = "https://flor-sobrante.vercel.app/"; return; }
    ingreso.modulo = b.dataset.modulo; pintarIngreso();
  };
  for (const b of $$("[data-finca]")) b.onclick = () => { ingreso.finca = b.dataset.finca; pintarIngreso(); };
  $("#selNombre").onchange = () => $("#otroNombre").classList.toggle("oculto", $("#selNombre").value !== "__otro");
  $("#btnEntrar").onclick = () => {
    const nombre = $("#selNombre").value === "__otro" ? $("#otroNombre").value.trim() : $("#selNombre").value;
    const pin = $("#clave").value.trim();
    if (!ingreso.finca) return avisar("#avisoIngreso", "err", "Elija la finca.");
    if (!nombre || nombre.split(/\s+/).length < 2) return avisar("#avisoIngreso", "err", "Elija o escriba su nombre y apellido.");
    if (!pin) return avisar("#avisoIngreso", "err", "Escriba la clave de Cuarto frío.");
    sesion = { modulo: ingreso.modulo, finca: ingreso.finca, nombre, pin }; LS.set("cf_sesion", sesion);
    avisar("#avisoIngreso", "", "");
    if (sesion.modulo === "cajas") entrarCajas();
    else {
      $("#vIngreso").classList.add("oculto"); $("#vPendiente").classList.remove("oculto");
      $("#pendTitulo").textContent = sesion.modulo === "fs_ingreso" ? "🎨 Flor Sobrante · Ingreso" : "🔒 Flor Sobrante · Recepción y egreso";
    }
  };
  $("#btnVolver").onclick = mostrarIngreso;
  $("#btnSalir").onclick = () => { cerrarVisor(); mostrarIngreso(); };

  // ---------------------------------------------------------------- pantalla de cajas
  function entrarCajas() {
    $("#vIngreso").classList.add("oculto"); $("#vPendiente").classList.add("oculto"); $("#vCajas").classList.remove("oculto");
    $("#usuarioBox").classList.remove("oculto"); $("#usuarioTxt").textContent = "👤 " + sesion.nombre;
    $("#subtitulo").textContent = "Cajas sin pistolear · cuarto frío";
    fincaResumen = sesion.finca;
    limpiarFormulario(true); pintarRed(); pintarCola(); pintarHoy();
    setTimeout(() => obtenerOCR().catch(() => {}), 1200); // precarga del OCR en segundo plano
  }
  function pintarRed() {
    const on = navigator.onLine, p = $("#estadoRed");
    p.textContent = on ? "en línea" : "sin señal"; p.classList.toggle("off", !on);
    $("#btnSubir").disabled = !on || cola.length === 0;
  }

  // ubicación
  for (const b of $$("[data-ubic]")) b.onclick = () => {
    ubicBase = b.dataset.ubic;
    for (const x of $$("[data-ubic]")) x.classList.toggle("sel", x === b);
    $("#posicion").value = ""; pintarPosiciones();
    revisarListo();
  };
  // Posiciones de cada rack según el inventario (hoja BASE de rotación); «Otra» permite escribirla
  function pintarPosiciones() {
    const esRack = /^Rack/.test(ubicBase), lista = esRack ? (((catalogos["Racks"] || {})[sesion.finca] || {})[ubicBase] || []) : [];
    const sel = $("#posicionLista"), txt = $("#posicion"), actual = txt.value.trim().toUpperCase();
    sel.classList.toggle("oculto", !esRack);
    if (!esRack) { txt.classList.add("oculto"); return; }
    sel.innerHTML = '<option value="">Elija la posición (opcional)</option>' + lista.map((p) => `<option>${p}</option>`).join("") + '<option value="otra">➕ Otra (escribir)</option>';
    const enLista = lista.includes(actual);
    sel.value = enLista ? actual : actual ? "otra" : "";
    txt.classList.toggle("oculto", sel.value !== "otra");
  }
  $("#posicionLista").onchange = () => {
    const v = $("#posicionLista").value, txt = $("#posicion");
    txt.value = v === "otra" ? "" : v; txt.classList.toggle("oculto", v !== "otra");
    if (v === "otra") txt.focus();
    revisarListo();
  };
  function ubicacionFinal() {
    if (!ubicBase) return "";
    const pos = /^Rack/.test(ubicBase) ? $("#posicion").value.trim().toUpperCase().replace(/\s+/g, "") : "";
    const suf = sesion.finca === "Pyganta" ? (ubicBase === "Fosfina" ? "PYG" : "Pyg") : "";
    return ubicBase + pos + suf;
  }
  // cajas iguales
  $("#menos").onclick = () => { $("#cajas").value = Math.max(1, num($("#cajas").value) - 1); calcularTotal(); };
  $("#mas").onclick = () => { $("#cajas").value = num($("#cajas").value) + 1; calcularTotal(); };
  $("#cajas").oninput = calcularTotal;
  $("#devolucion").onchange = () => $("#motivo").classList.toggle("oculto", !$("#devolucion").checked);

  // ---------------------------------------------------------------- código de barras
  let detectorNativo;
  (async () => {
    try {
      if ("BarcodeDetector" in window) {
        const f = await BarcodeDetector.getSupportedFormats();
        if (f.includes("code_128")) detectorNativo = new BarcodeDetector({ formats: ["code_128", "itf", "ean_13", "code_39"] });
      }
    } catch { /* se usa ZXing */ }
  })();
  let zxingListo = false;
  function prepararZXing() {
    if (!zxingListo && window.ZXingWASM) {
      ZXingWASM.prepareZXingModule({ overrides: { locateFile: (r, pre) => (r.endsWith(".wasm") ? abs("vendor/zxing/zxing_reader.wasm") : pre + r) }, fireImmediately: true });
      zxingListo = true;
    }
  }
  async function detectarCodigo(canvas, intenso = false) {
    if (detectorNativo) {
      try { const r = await detectorNativo.detect(canvas); if (r.length) { const b = r[0].boundingBox; return { texto: r[0].rawValue, caja: { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height } }; } } catch { }
    }
    if (window.ZXingWASM) {
      prepararZXing();
      const img = canvas.getContext("2d", { willReadFrequently: true }).getImageData(0, 0, canvas.width, canvas.height);
      const r = await ZXingWASM.readBarcodes(img, { formats: ["Code128", "ITF", "EAN13", "Code39"], tryHarder: intenso, maxNumberOfSymbols: 1 });
      if (r.length && r[0].text) {
        const p = r[0].position, xs = [p.topLeft.x, p.topRight.x, p.bottomLeft.x, p.bottomRight.x], ys = [p.topLeft.y, p.topRight.y, p.bottomLeft.y, p.bottomRight.y];
        return { texto: r[0].text, caja: { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) } };
      }
    }
    return null;
  }
  // En una foto de lejos el código queda muy pequeño: si no sale en la foto completa, se busca por zonas ampliadas.
  async function detectarCodigoFoto(img) {
    const entera = await detectarCodigo(img, true).catch(() => null);
    if (entera) return entera;
    const W = img.width, H = img.height;
    for (const [fw, fh, e] of [[1, 0.5, 2], [0.6, 0.35, 2.5], [0.5, 0.25, 3]]) {
      const w = W * fw, h = H * fh;
      for (let j = 0; j <= 4; j++) for (let i = 0; i <= (fw < 1 ? 2 : 0); i++) {
        const sx = fw < 1 ? (W - w) * i / 2 : 0, sy = (H - h) * j / 4;
        const c = document.createElement("canvas"); c.width = Math.round(w * e); c.height = Math.round(h * e);
        const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, sx, sy, w, h, 0, 0, c.width, c.height);
        const r = await detectarCodigo(c, true).catch(() => null);
        if (r) return { texto: r.texto, caja: { x0: sx + r.caja.x0 / e, y0: sy + r.caja.y0 / e, x1: sx + r.caja.x1 / e, y1: sy + r.caja.y1 / e } };
      }
    }
    return null;
  }
  let flujo = null, escaneando = false;
  $("#btnEscanear").onclick = async () => {
    try { flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
    catch (e) { return alert("No se pudo abrir la cámara. Dé permiso de cámara a esta página.\n" + e.message); }
    const v = $("#video"); v.srcObject = flujo; await v.play();
    $("#visor").classList.remove("oculto"); escaneando = true;
    const c = document.createElement("canvas"); let vuelta = 0;
    const ciclo = async () => {
      if (!escaneando) return;
      if (v.videoWidth) {
        const e = Math.min(1, 1280 / v.videoWidth); c.width = Math.round(v.videoWidth * e); c.height = Math.round(v.videoHeight * e);
        c.getContext("2d", { willReadFrequently: true }).drawImage(v, 0, 0, c.width, c.height);
        const r = await detectarCodigo(c, (vuelta++ % 3) === 2).catch(() => null);
        if (r && /^\d{6,20}$/.test(r.texto)) { cerrarVisor(); fijarCodigo(r.texto, "cámara"); if (navigator.vibrate) navigator.vibrate(120); return; }
      }
      setTimeout(ciclo, 180);
    };
    ciclo();
  };
  function cerrarVisor() { escaneando = false; $("#visor").classList.add("oculto"); if (flujo) { flujo.getTracks().forEach((t) => t.stop()); flujo = null; } }
  $("#btnCerrarVisor").onclick = cerrarVisor;
  $("#btnCodigoManual").onclick = () => {
    const v = $("#codigoManual").value.replace(/\D/g, "");
    if (v.length < 6) return alert("Escriba el número completo que está debajo de las barras.");
    fijarCodigo(v, "manual");
  };
  function fijarCodigo(codigo, fuente) {
    actual.id = codigo; actual.fuente = fuente;
    $("#cardLectura").classList.remove("oculto");
    $("#codigoTxt").textContent = codigo;
    $("#codigoFuente").textContent = { "cámara": "Código leído con la cámara ✓", foto: "Código leído de la foto ✓", ocr: "Código leído como texto: confírmelo", manual: "Código escrito a mano: confírmelo" }[fuente] || "";
    const dup = buscarDuplicado(codigo);
    if (dup) avisar("#avisoFoto", "warn", `⚠️ Esta caja ya se registró (${dup.donde}, ${dup.fecha}). Si es la misma caja, no la vuelva a guardar.`);
    revisarListo();
  }
  function buscarDuplicado(id) {
    if (!id) return null;
    const c = cola.find((r) => r.ID === id); if (c) return { donde: "por subir", fecha: c["Fecha"] };
    const h = hist.find((r) => r.ID === id); if (h) return { donde: "ya subida", fecha: h["Fecha"] };
    return null;
  }

  // ---------------------------------------------------------------- OCR
  let ocrPromesa = null;
  function obtenerOCR() {
    if (!ocrPromesa) {
      ocrPromesa = (async () => {
        const w = await Tesseract.createWorker("eng", 1, { workerPath: abs("vendor/tesseract/worker.min.js"), corePath: abs("vendor/tesseract-core/"), langPath: abs("vendor/lang"), gzip: true, workerBlobURL: false });
        await w.setParameters({ tessedit_pageseg_mode: "11" });
        return w;
      })();
      ocrPromesa.catch(() => { ocrPromesa = null; });
    }
    return ocrPromesa;
  }
  $("#btnFoto").onclick = () => $("#inputFoto").click();
  $("#btnSinEtiqueta").onclick = () => { $("#cardLectura").classList.remove("oculto"); menus(true); revisarListo(); $("#cardLectura").scrollIntoView({ behavior: "smooth" }); };
  $("#inputFoto").onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return;
    try { await procesarFoto(f); }
    catch (err) { espera(null); $("#cardLectura").classList.remove("oculto"); avisar("#avisoFoto", "err", "No se pudo leer la foto: " + err.message + ". Llene los datos a mano."); }
  };
  async function cargarImagen(file) {
    let bmp; try { bmp = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { bmp = await createImageBitmap(file); }
    const esc = Math.min(1, 2000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * esc); c.height = Math.round(bmp.height * esc);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); return c;
  }
  function prepararParaOCR(src, caja) {
    let L = 0, T = 0, W = src.width, H = src.height;
    if (caja) {
      const w = caja.x1 - caja.x0;
      L = Math.max(0, Math.round(caja.x0 - 0.6 * w)); T = Math.max(0, Math.round(caja.y1 - 2.1 * w));
      W = Math.min(src.width - L, Math.round(4.2 * w)); H = Math.min(src.height - T, Math.round(2.5 * w));
    }
    const esc = Math.min(2.5, 1600 / W);
    const c = document.createElement("canvas"); c.width = Math.round(W * esc); c.height = Math.round(H * esc);
    const ctx = c.getContext("2d", { willReadFrequently: true }); ctx.imageSmoothingQuality = "high";
    ctx.drawImage(src, L, T, W, H, 0, 0, c.width, c.height);
    const im = ctx.getImageData(0, 0, c.width, c.height), d = im.data, h = new Uint32Array(256), Y = new Uint8ClampedArray(d.length / 4);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) { const y = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0; Y[j] = y; h[y]++; }
    const n = Y.length; let a = 0, lo = 0, hi = 255;
    for (let v = 0; v < 256; v++) { a += h[v]; if (a >= 0.02 * n) { lo = v; break; } }
    a = 0; for (let v = 255; v >= 0; v--) { a += h[v]; if (a >= 0.02 * n) { hi = v; break; } }
    const k = 255 / Math.max(1, hi - lo);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) { const v = Math.max(0, Math.min(255, (Y[j] - lo) * k)); d[i] = d[i + 1] = d[i + 2] = v; }
    ctx.putImageData(im, 0, 0); return c;
  }
  async function procesarFoto(file) {
    espera("Leyendo código…");
    const img = await cargarImagen(file);
    // el código tomado de una foto anterior no se arrastra a la nueva (sí el escaneado o escrito a mano)
    if (actual.fuente === "foto" || actual.fuente === "ocr") { actual.id = ""; actual.fuente = ""; $("#codigoTxt").textContent = "—"; $("#codigoFuente").textContent = ""; }
    $("#avisoFoto").innerHTML = "";
    const cod = await detectarCodigoFoto(img);
    if (cod) {
      if (actual.id && actual.id !== cod.texto) avisar("#avisoFoto", "warn", `⚠️ El código de la foto (${cod.texto}) no es el escaneado (${actual.id}). ¿Es la misma caja?`);
      else if (!actual.id) fijarCodigo(cod.texto, "foto");
    }
    else avisar("#avisoFoto", "warn", "No encontré el código de barras. Para que lea bien, acérquese hasta que la etiqueta llene la pantalla y tome otra foto.");
    espera("Leyendo etiqueta… (la primera vez tarda más)");
    let R = null;
    try {                                                     // lector principal (PaddleOCR)
      let L = await OcrPaddle.leer(img, (i, n) => espera(`Buscando la etiqueta… ${Math.round(100 * i / n)} %`));
      R = P.paraFormulario(L.palabras, catalogos);
      const recorte = OcrPaddle.recortarEtiqueta(img, L.renglones);
      if (recorte) {                                          // segunda lectura, solo de la etiqueta y ampliada
        const L2 = await OcrPaddle.leer(recorte, (i, n) => espera(`Leyendo etiqueta… ${Math.round(100 * i / n)} %`));
        const R2 = P.paraFormulario(L2.palabras, catalogos);
        const puntos = (x) => x._lineas.lineas.reduce((s, l) => s + Object.values(l.c).filter((v) => v >= 0.5).length, 0) + (x._lineas.cuadra ? 5 : 0);
        if (puntos(R2) >= puntos(R)) R = R2;
        if (!actual.id) {                                     // en el recorte el código de barras se ve más grande
          const c2 = await detectarCodigo(recorte, true).catch(() => null);
          if (c2) { fijarCodigo(c2.texto, "foto"); $("#avisoFoto").innerHTML = ""; }
        }
      }
    } catch (err) {
      console.warn("Lector principal no disponible, se usa el de respaldo", err);
      const w = await obtenerOCR();
      const { data } = await w.recognize(prepararParaOCR(img, cod && cod.caja), {}, { blocks: true });
      const palabras = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words)))
        .map((x) => ({ t: x.text, s: x.confidence / 100, x0: x.bbox.x0, x1: x.bbox.x1, y0: x.bbox.y0, y1: x.bbox.y1 }));
      R = P.extraer(palabras, catalogos);
    }
    espera(null);
    if (!actual.id && R["Código impreso"]) fijarCodigo(R["Código impreso"].v, "ocr");
    actual.ocr = R; actual.usoFoto = true;
    ponerEnFormulario(R);
    const lineas = (R._lineas && R._lineas.lineas) || [];
    if (R._lineas && !lineas.length) avisar("#avisoRevisar", "warn", "No pude leer la tabla de la etiqueta. Acérquese hasta que la etiqueta llene la pantalla, sostenga el celular quieto y repita la foto.");
    if (lineas.length > 1) {                                  // todavía se guarda una fila por caja: que se vea el detalle
      const detalle = lineas.map((l) => `${l.v["Característica"] || "color?"}${l.c["Característica"] < 0.8 ? " (revisar color)" : ""}: ${l.v["Núm. Bunch"] || "?"} ramos × ${l.v["Tallos"] || "?"} tallos, ${l.v["Gramaje"]}`).join(" · ");
      avisar("#avisoRevisar", "warn", `Caja con ${lineas.length} líneas (${detalle}). Anote el detalle en Observaciones y guarde la caja UNA sola vez.`);
    }
  }
  // Cliente y marca no hacen falta para el inventario; los tallos cambian de una caja a otra: ninguno se marca en rojo por duda
  const SIN_ALERTA = ["Cliente", "Marca", "Tallos"];
  const dudoso = (R, k) => !SIN_ALERTA.includes(k) && R[k].c < CFG.UMBRAL_CAMPO;
  // llenado manual: menú desplegable en los campos con lista; «Otro» deja escribir
  function menus(si) {
    for (const div of $$("#campos .campo")) {
      const k = div.dataset.c, inp = div.querySelector("[data-k]"), viejo = div.querySelector("select");
      if (viejo) viejo.remove();
      inp.classList.remove("oculto");
      const ops = k === "Núm. Bunch" ? Array.from({ length: 50 }, (_, i) => String(i + 1)) : [...(catalogos[k] || [])].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
      if (!si || !ops.length || (inp.value && !ops.includes(inp.value))) continue;
      const s = document.createElement("select");
      s.add(new Option("Elija…", "")); for (const o of ops) s.add(new Option(o)); s.add(new Option("Otro (escribir)", "_otro"));
      s.value = inp.value;
      s.onchange = () => { const otro = s.value === "_otro"; inp.classList.toggle("oculto", !otro); inp.value = otro ? "" : s.value; inp.dispatchEvent(new Event("input")); if (otro) inp.focus(); };
      inp.classList.add("oculto"); div.insertBefore(s, inp);
    }
  }
  function ponerEnFormulario(R) {
    menus(false);
    $("#cardLectura").classList.remove("oculto");
    for (const div of $$("#campos .campo")) {
      const k = div.dataset.c, inp = div.querySelector("[data-k]");
      let nota = div.querySelector(".nota"); if (nota) nota.remove();
      if (inp.dataset.auto) { inp.value = ""; delete inp.dataset.auto; }   // no arrastrar datos de la foto anterior
      if (!R[k]) { div.classList.toggle("bajo", P.OBLIGATORIOS.includes(k) && !inp.value); continue; }
      inp.value = R[k].v; inp.dataset.auto = "1";
      const bajo = dudoso(R, k); div.classList.toggle("bajo", bajo);
      if (bajo) { nota = document.createElement("div"); nota.className = "nota"; nota.textContent = R[k].n || "Revise este dato"; div.appendChild(nota); }
    }
    for (const k of ["Caja n/N", "Subcliente"]) $(`input[type=hidden][data-k="${k}"]`).value = R[k] ? R[k].v : "";
    const rev = P.OBLIGATORIOS.filter((k) => !R[k] || dudoso(R, k));
    avisar("#avisoRevisar", rev.length ? "warn" : "ok", rev.length ? `Revise lo marcado en rojo: ${rev.join(", ")}.` : "Etiqueta leída ✓ Revise y guarde.");
    calcularTotal(); revisarListo();
  }
  for (const inp of $$("#campos [data-k]")) inp.addEventListener("input", () => {
    const div = inp.closest(".campo"); delete inp.dataset.auto; div.classList.remove("bajo"); const n = div.querySelector(".nota"); if (n) n.remove();
    calcularTotal(); revisarListo();
  });
  $("#posicion").oninput = revisarListo;

  const valor = (k) => { const e = $(`#cardLectura [data-k="${k}"]`); return e ? e.value.trim() : ""; };
  function calcularTotal() {
    const cj = num($("#cajas").value), bn = num(valor("Núm. Bunch")), st = num(valor("Tallos"));
    $("#totalTallos").textContent = cj && bn && st ? (cj * bn * st).toLocaleString("es-EC") : "—";
    $("#totalDetalle").textContent = cj && bn && st ? `Total tallos (${cj} × ${bn} × ${st})` : "Total tallos";
  }
  function revisarListo() {
    const ok = P.OBLIGATORIOS.every((k) => valor(k)) && !!ubicBase && num($("#cajas").value) >= 1;
    $("#btnGuardar").disabled = !ok;
  }

  // ---------------------------------------------------------------- guardar
  $("#btnGuardar").onclick = async () => {
    const faltan = P.OBLIGATORIOS.filter((k) => !valor(k)); if (!ubicBase) faltan.push("Dónde queda la caja");
    if (faltan.length) return avisar("#avisoRevisar", "err", "Faltan: " + faltan.join(", ") + ".");
    if ($("#devolucion").checked && !$("#motivo").value) return alert("Elija el motivo de la devolución.");
    if (!actual.id && !(await confirmar("La caja no tiene código de barras. ¿Guardarla igual? Quedará para revisión."))) return;
    const dup = buscarDuplicado(actual.id);
    if (dup && !(await confirmar(`Esta caja (${actual.id}) ya se registró ${dup.donde} el ${dup.fecha}. ¿Guardarla OTRA vez?`))) return;
    const corregidos = actual.ocr ? P.OBLIGATORIOS.concat(["Cliente", "Característica", "Longitud", "Marca", "Pedido"]).filter((k) => actual.ocr[k] && P.norm(actual.ocr[k].v) !== P.norm(valor(k))) : [];
    const obs = [$("#observaciones").value.trim(), $("#devolucion").checked ? "Devolución: " + $("#motivo").value : ""].filter(Boolean).join(" · ");
    const ahora = new Date();
    const reg = {
      "ID": actual.id, "Fuente código": actual.fuente || "sin código", "Fecha": hoy(ahora), "Finca": sesion.finca, "Responsable": sesion.nombre,
      "Num Palet": ubicacionFinal(), "Cantidad Cajas": num($("#cajas").value), "OBSERVACIONES": obs,
      "Categoría": $("#devolucion").checked ? "Devolución" : "Gypsophila",
      "Estado validación": actual.id && ["cámara", "foto"].includes(actual.fuente) ? "Confirmado" : "Revisar",
      "Corregidos": actual.usoFoto ? (corregidos.join(",") || "ninguno") : "sin foto", "Registrado en": ahora.toISOString(),
    };
    for (const k of ["Variedad", "Cliente", "Gramaje", "Punto Corte", "Característica", "Empaque", "Tallos", "Longitud", "Núm. Bunch", "Marca", "Tipo Caja", "Pedido", "Caja n/N", "Subcliente"]) reg[k] = valor(k);
    cola.push(reg); LS.set("cf_cola", cola);
    if (navigator.vibrate) navigator.vibrate([60, 40, 60]);
    limpiarFormulario(true);
    avisar("#avisoFoto", "ok", `✓ Guardada (${tallosDe(reg).toLocaleString("es-EC")} tallos). Por subir: ${cola.length}.`);
    pintarCola(); pintarHoy(); window.scrollTo({ top: 0, behavior: "smooth" });
  };
  function limpiarFormulario(silencioso) {
    actual = { id: "", fuente: "", ocr: null, usoFoto: false };
    menus(false);
    $("#codigoTxt").textContent = "—"; $("#codigoFuente").textContent = ""; $("#codigoManual").value = "";
    for (const inp of $$("#cardLectura [data-k]")) inp.value = "";
    for (const div of $$("#campos .campo")) { div.classList.remove("bajo"); const n = div.querySelector(".nota"); if (n) n.remove(); }
    $("#cardLectura").classList.add("oculto"); $("#avisoRevisar").innerHTML = "";
    $("#cajas").value = 1; $("#devolucion").checked = false; $("#motivo").value = ""; $("#motivo").classList.add("oculto"); $("#observaciones").value = "";
    // la ubicación se mantiene: suelen registrar varias cajas del mismo lugar
    if (!silencioso) $("#avisoFoto").innerHTML = "";
    calcularTotal(); revisarListo();
  }

  // ---------------------------------------------------------------- cola, hoy, subir
  function pintarCola() {
    $("#colaTitulo").textContent = `Por subir: ${cola.length}` + (colaSheet.length ? ` · Sheet pendiente: ${colaSheet.length}` : "");
    $("#colaAyuda").classList.toggle("oculto", cola.length > 0);
    $("#listaCola").innerHTML = cola.map((r, i) => `<li><div class="info"><b>${r["Variedad"]} · ${r["Cliente"]}</b>
      <div class="s">${r.ID || "sin código"} · ${r["Cantidad Cajas"]}×${r["Núm. Bunch"]}×${r["Tallos"]} = ${tallosDe(r).toLocaleString("es-EC")} tallos · ${r["Num Palet"]}</div></div>
      <span class="tag ${r["Estado validación"] === "Confirmado" ? "ok" : ""}">${r["Categoría"] === "Devolución" ? "Devolución" : r["Estado validación"]}</span>
      <button class="btn peq sec" data-borrar="${i}">✕</button></li>`).join("");
    for (const b of $$("[data-borrar]")) b.onclick = async () => {
      const i = +b.dataset.borrar;
      if (await confirmar(`¿Quitar la caja ${cola[i].ID || ""}?`)) { cola.splice(i, 1); LS.set("cf_cola", cola); pintarCola(); pintarHoy(); }
    };
    pintarRed();
  }
  function pintarHoy() {
    const lim = Date.now() - CFG.DIAS_HISTORIAL * 864e5;
    hist = hist.filter((r) => Date.parse(r["Registrado en"]) >= lim); LS.set("cf_hist", hist);
    lotes = lotes.filter((l) => Date.parse(l.fecha) >= lim); LS.set("cf_lotes", lotes);
    const f = fincaResumen || sesion.finca, d = hoy();
    $("#hoyTitulo").textContent = `Hoy en ${f}`;
    const regs = [...cola.map((r) => ({ ...r, _e: "por subir" })), ...hist.map((r) => ({ ...r, _e: "subida" }))].filter((r) => r["Fecha"] === d && r["Finca"] === f);
    const cajas = regs.reduce((s, r) => s + num(r["Cantidad Cajas"]), 0), tallos = regs.reduce((s, r) => s + tallosDe(r), 0);
    $("#hoyResumen").textContent = regs.length ? `${cajas} caja(s) · ${tallos.toLocaleString("es-EC")} tallos (registradas en este celular)` : "Sin registros hoy en este celular.";
    $("#listaHoy").innerHTML = regs.slice().reverse().slice(0, 30).map((r) => `<li><div class="info"><b>${r["Variedad"]} · ${r["Cliente"]}</b>
      <div class="s">${r["Cantidad Cajas"]} caja(s) · ${tallosDe(r).toLocaleString("es-EC")} tallos · ${r["Num Palet"]}</div></div><span class="tag ${r._e === "subida" ? "ok" : ""}">${r._e}</span></li>`).join("");
  }
  $("#btnCambiarFinca").onclick = () => { fincaResumen = (fincaResumen || sesion.finca) === "Malchinguí" ? "Pyganta" : "Malchinguí"; pintarHoy(); };

  // Copia de cada lote en el Google Sheet (hoja «Cajas»). Si no hay señal queda en cola y se reintenta sola.
  let enviandoSheet = false;
  async function enviarSheet() {
    if (enviandoSheet || !CFG.SHEET_URL || !colaSheet.length || !sesion || !navigator.onLine) return;
    enviandoSheet = true;
    try {
      while (colaSheet.length) {
        const grupo = colaSheet.filter((r) => r.lote === colaSheet[0].lote).slice(0, 100);
        let r;
        try {
          r = await (await fetch(CFG.SHEET_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, redirect: "follow", credentials: "omit",
            body: JSON.stringify({ accion: "cajas", pin: sesion.pin, lote: grupo[0].lote, filas: grupo }) })).json();
        } catch { break; }
        if (!r.ok) { if (r.codigo === "DATOS") { colaSheet = colaSheet.filter((x) => !grupo.includes(x)); LS.set("cf_cola_sheet", colaSheet); continue; } break; }
        colaSheet = colaSheet.filter((x) => !grupo.includes(x)); LS.set("cf_cola_sheet", colaSheet);
      }
    } finally { enviandoSheet = false; pintarCola(); }
  }
  window.addEventListener("online", enviarSheet);
  setInterval(enviarSheet, 60000);

  function armarLotes(registros) {
    const salida = []; let act = [], largo = 0;
    const linea = (r) => CAMPOS_LOTE.map((k) => limpiar(r[k])).join(";");
    for (const r of registros) {
      const l = linea(r);
      if (act.length && largo + l.length + 1 > CFG.MAX_CARACTERES_LOTE) { salida.push(act); act = []; largo = 0; }
      act.push(r); largo += l.length + 1;
    }
    if (act.length) salida.push(act);
    return salida.map((g) => {
      const id = `${sesion.finca[0]}${new Date().toISOString().replace(/\D/g, "").slice(2, 12)}${Math.random().toString(36).slice(2, 5)}`.toUpperCase();
      const texto = [`v1;${id};${g.length}`, ...g.map(linea)].join("|");
      return { id, grupo: g, texto, url: CFG.FORMS_URL_PRELLENADO.replace("PIN_AQUI", encodeURIComponent(sesion.pin)).replace("LOTE_AQUI", encodeURIComponent(texto)) };
    });
  }
  $("#btnSubir").onclick = () => {
    if (!navigator.onLine) return alert("No hay señal. Intente al salir del cuarto frío.");
    if (!/^https:\/\/forms\.(office|cloud\.microsoft)/.test(CFG.FORMS_URL_PRELLENADO) || !/PIN_AQUI/.test(CFG.FORMS_URL_PRELLENADO))
      return alert("La app no tiene configurado el formulario de envío. Avise a Planning.");
    const ls = armarLotes(cola);
    $("#lotes").innerHTML = `<p class="pequeno">Toque cada envío: se abre el formulario ya lleno, toque <b>Enviar</b> y vuelva aquí.</p>` +
      ls.map((l, i) => `<button class="btn" data-lote="${i}">Enviar ${i + 1} de ${ls.length} (${l.grupo.length} cajas)</button>`).join("");
    for (const b of $$("[data-lote]")) b.onclick = () => {
      const l = ls[+b.dataset.lote]; window.open(l.url, "_blank");
      const g = new Set(l.grupo); cola = cola.filter((r) => !g.has(r)); LS.set("cf_cola", cola);
      hist.push(...l.grupo.map((r) => ({ ...r, Lote: l.id }))); LS.set("cf_hist", hist);
      lotes.push({ id: l.id, url: l.url, n: l.grupo.length, fecha: new Date().toISOString() }); LS.set("cf_lotes", lotes);
      colaSheet.push(...l.grupo.map((r, i) => ({ ...r, lote: l.id, op: `${l.id}-${i + 1}` }))); LS.set("cf_cola_sheet", colaSheet);
      enviarSheet();
      b.disabled = true; b.textContent = `Envío ${+b.dataset.lote + 1} abierto ✓ — toque Enviar en el formulario`;
      pintarCola(); pintarHoy();
    };
  };

  $("#btnCorreo").onclick = async () => {
    if (!CFG.SHEET_URL) return alert("La app no tiene configurado el Google Sheet. Avise a Planning.");
    if (!navigator.onLine) return alert("No hay señal. Intente al salir del cuarto frío.");
    const b = $("#btnCorreo"), txt = b.textContent; b.disabled = true; b.textContent = "Enviando…";
    try {
      await enviarSheet();                                   // primero sube lo que haya quedado pendiente
      const r = await (await fetch(CFG.SHEET_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" }, redirect: "follow", credentials: "omit",
        body: JSON.stringify({ accion: "excelCajas", pin: sesion.pin, fecha: hoy() }) })).json();
      alert(!r.ok ? r.error : r.vacio ? "Todavía no hay cajas de hoy en el Google Sheet. Suba primero las cajas con «Subir»." : `Excel enviado al correo: ${r.cajas} cajas · ${Number(r.tallos).toLocaleString("es-EC")} tallos.`);
    } catch { alert("El servidor no respondió. Intente de nuevo en un momento."); }
    finally { b.disabled = false; b.textContent = txt; }
  };

  $("#btnCSV").onclick = () => {
    const filas = [...cola.map((r) => ({ ...r, Estado: "Por subir" })), ...hist.map((r) => ({ ...r, Estado: "Subida (lote " + r.Lote + ")" }))];
    const cols = [...CAMPOS_LOTE, "Estado"];
    const csv = "﻿" + [cols.join(";"), ...filas.map((r) => cols.map((k) => `"${String(r[k] ?? "").replace(/"/g, '""')}"`).join(";"))].join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `cajas_sin_pistolear_${sesion ? sesion.finca : ""}_${hoy()}.csv`; a.click();
  };

  window.__cf = { armarLotes, CAMPOS_LOTE };
  iniciar();
  enviarSheet();
})();
