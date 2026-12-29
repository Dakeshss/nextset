// Puts the engine that runs the photo reader next to its models, so phones fetch it from NextSet and nowhere else.
// The big file is stored compressed (15 MB becomes 4) and unpacked on the phone.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
const from = "node_modules/onnxruntime-web/dist/";
mkdirSync("public/stack", { recursive: true });
for (const f of ["ort.wasm.min.js", "ort-wasm-simd-threaded.mjs"]) copyFileSync(from + f, `public/stack/${f}`);
writeFileSync("public/stack/ort.bin", gzipSync(readFileSync(`${from}ort-wasm-simd-threaded.wasm`), { level: 9 }));
