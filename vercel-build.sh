#!/bin/bash
# Arma la carpeta "sitio" para Vercel: la app + las librerias (OCR y lector de codigos) en versiones fijas.
# Es el mismo armado que hace .github/workflows/publicar.yml para GitHub Pages.
set -e
RAIZ="$(pwd)"
mkdir -p /tmp/lib && cd /tmp/lib && npm init -y >/dev/null
npm install --no-audit --no-fund tesseract.js@7.0.0 tesseract.js-core@7.0.0 @tesseract.js-data/eng@1.0.0 zxing-wasm@3.1.8 onnxruntime-web@1.20.1
cd "$RAIZ"
mkdir -p sitio && cp -r index.html app.js parser.js config.js sw.js ocr_paddle.js reglas_paddle.js manifest.webmanifest catalogos.json icon-192.png icon-512.png sitio/
mkdir -p sitio/vendor/tesseract sitio/vendor/tesseract-core sitio/vendor/lang sitio/vendor/zxing
L=/tmp/lib/node_modules
cp $L/tesseract.js/dist/tesseract.min.js $L/tesseract.js/dist/worker.min.js sitio/vendor/tesseract/
cp $L/tesseract.js-core/tesseract-core-lstm.wasm.js $L/tesseract.js-core/tesseract-core-simd-lstm.wasm.js $L/tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js sitio/vendor/tesseract-core/
cp $L/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz sitio/vendor/lang/
cp $L/zxing-wasm/dist/iife/reader/index.js sitio/vendor/zxing/zxing-reader.js
cp $L/zxing-wasm/dist/reader/zxing_reader.wasm sitio/vendor/zxing/
mkdir -p sitio/vendor/ort sitio/vendor/paddle
cp $L/onnxruntime-web/dist/ort.wasm.min.js $L/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs $L/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm sitio/vendor/ort/
cp modelos/paddle/det.onnx modelos/paddle/rec.onnx modelos/paddle/caracteres.json sitio/vendor/paddle/
ls -R sitio | head -40
