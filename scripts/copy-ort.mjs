// Copies the ONNX Runtime Web WASM binaries into /public/ort so the app is fully
// self-hosted: no runtime code is fetched from a third-party CDN.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules', 'onnxruntime-web', 'dist');
const dest = join(root, 'public', 'ort');

const FILES = [
  'ort-wasm-simd-threaded.asyncify.mjs',
  'ort-wasm-simd-threaded.asyncify.wasm',
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
];

if (!existsSync(src)) {
  console.warn('[copy-ort] onnxruntime-web not found — run `npm install` first. Falling back to CDN at runtime.');
  process.exit(0);
}
mkdirSync(dest, { recursive: true });
for (const f of FILES) {
  const from = join(src, f);
  if (existsSync(from)) copyFileSync(from, join(dest, f));
  else console.warn(`[copy-ort] missing ${f}`);
}
console.log(`[copy-ort] ONNX Runtime WASM files copied to public/ort`);
