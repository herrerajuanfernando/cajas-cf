/* sw.js — guarda la app y sus librerías en el celular para que funcione sin señal. */
const VERSION = "cf-1.7.1";
const ARCHIVOS = [
  "./", "./index.html", "./app.js", "./parser.js", "./config.js", "./catalogos.json", "./manifest.webmanifest",
  "./icon-192.png", "./icon-512.png",
  "./vendor/tesseract/tesseract.min.js", "./vendor/tesseract/worker.min.js",
  "./vendor/tesseract-core/tesseract-core-lstm.wasm.js", "./vendor/tesseract-core/tesseract-core-simd-lstm.wasm.js",
  "./vendor/tesseract-core/tesseract-core-relaxedsimd-lstm.wasm.js",
  "./vendor/lang/eng.traineddata.gz",
  "./vendor/zxing/zxing-reader.js", "ocr_paddle.js", "reglas_paddle.js", "vendor/ort/ort.wasm.min.js", "vendor/ort/ort-wasm-simd-threaded.mjs", "vendor/ort/ort-wasm-simd-threaded.wasm", "vendor/paddle/det.onnx", "vendor/paddle/rec.onnx", "vendor/paddle/caracteres.json", "./vendor/zxing/zxing_reader.wasm",
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== "GET") return; // el Forms va directo a internet
  // config.js y catálogos: primero internet (para recibir cambios), si no hay señal, la copia guardada
  if (/config\.js$|catalogos\.json$/.test(url.pathname)) {
    e.respondWith(fetch(e.request, { cache: "no-store" }).then((r) => { const c = r.clone(); caches.open(VERSION).then((ca) => ca.put(e.request, c)); return r; })
      .catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
