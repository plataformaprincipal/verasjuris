// Publica os arquivos do OCR no próprio domínio: nenhum documento ou modelo passa por CDN.
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const target = path.join(import.meta.dirname, "../public/ocr");
const from = (name) => path.dirname(require.resolve(`${name}/package.json`));

const files = [
  [from("pdfjs-dist"), "legacy/build/pdf.min.mjs"],
  [from("pdfjs-dist"), "legacy/build/pdf.worker.min.mjs"],
  [from("tesseract.js"), "dist/tesseract.min.js"],
  [from("tesseract.js"), "dist/worker.min.js"],
  [from("tesseract.js-core"), "tesseract-core-lstm.wasm.js"],
  [from("tesseract.js-core"), "tesseract-core-simd-lstm.wasm.js"],
  [from("tesseract.js-core"), "tesseract-core-relaxedsimd-lstm.wasm.js"],
  [from("@tesseract.js-data/por"), "4.0.0_best_int/por.traineddata.gz"],
];

rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
for (const [root, file] of files) {
  cpSync(path.join(root, file), path.join(target, path.basename(file)), { dereference: true });
}
