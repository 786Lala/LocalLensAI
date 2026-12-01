import { defineConfig } from 'vite';

// Cross-origin isolation enables SharedArrayBuffer => multi-threaded WASM inference.
// `credentialless` keeps cross-origin CORS fetches (Hugging Face Hub) working.
const isolationHeaders = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'credentialless',
};

export default defineConfig({
  base: './',
  server: { headers: isolationHeaders },
  preview: { headers: isolationHeaders },
  optimizeDeps: {
    // Transformers.js / onnxruntime-web use dynamic imports + wasm; don't pre-bundle.
    exclude: ['@huggingface/transformers'],
  },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
});
