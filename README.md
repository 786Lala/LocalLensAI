# LocalLens AI Studio

A responsive, **100% client-side, zero-backend** AI studio powered by **`@huggingface/transformers` (Transformers.js v4)** with automatic **WebGPU** hardware acceleration and seamless **WebAssembly (WASM)** fallback.

- **Zero backend servers** — static frontend only.
- **Zero API keys** — open-weight ONNX models downloaded directly from Hugging Face Hub and cached in browser Cache Storage.
- **Zero external uploads** — every prompt, image, audio recording, and document stays strictly on your device, verifiable in real time via the built-in **Zero-Upload Privacy Ledger**.

## Studio Modules

1. **Local Chat** (`src/tools/chat.js`) — Streaming multi-turn LLM chat (Qwen3 0.6B with collapsible `<think>` reasoning toggle, SmolLM2 360M, LFM2 350M, Gemma 3 270M, Qwen2.5 0.5B, Llama 3.2 1B) with live tokens/sec & TTFT telemetry, stop generation, parameter drawer, local persistence, and Markdown export.
2. **Vision Lab** (`src/tools/vision.js`) — Object Detection (DETR ResNet-50, YOLOS Tiny), Background Removal (MODNet, ISNet, BiRefNet Lite) with interactive before/after slider & transparent PNG export, Monocular Depth Estimation (Depth Anything V2 Small) with Inferno/Viridis/Turbo/Grayscale colormaps, Image Captioning (ViT-GPT2), Image Classification (ViT Base), and Zero-Shot CLIP Classification. Supports drag-and-drop, clipboard paste, webcam capture, and built-in samples.
3. **Audio Studio** (`src/tools/audio.js`) — Speech-to-Text (Whisper Tiny EN / Base / Small) with live microphone recording, audio/video file decoding (16 kHz mono Web Audio resampling), streaming transcripts, timestamps, and `.txt`/`.srt` export; plus Text-to-Speech (Supertonic TTS) with 10 voices, speed/steps controls, and WAV download.
4. **Text & NLP** (`src/tools/text.js`) — Sentiment Analysis (DistilBERT SST-2), Named Entity Recognition (BERT NER), Zero-Shot Classification (MobileBERT MNLI), Abstractive Summarization (DistilBART CNN), Translation (14 OPUS-MT language pairs), Extractive Question Answering (DistilBERT SQuAD), and Semantic Search & Embeddings (all-MiniLM-L6-v2).
5. **Models & Privacy** (`src/tools/models-hub.js`) — Live WebGPU/WASM hardware inspector, backend & quantization preferences, LRU memory manager, `ModelRegistry` cache inspection & clearing, and the live **Zero-Upload Privacy Ledger**.

## Getting Started

```bash
npm install
npm run dev
```

Open `http://localhost:5173/` in a modern browser (Chrome, Edge, Safari 26+, or Firefox).

### Production Build

```bash
npm run build
npm run preview
```

During `predev` and `prebuild`, `scripts/copy-ort.mjs` copies the ONNX Runtime Web WASM binaries into `public/ort/` so runtime binaries are self-hosted alongside the static bundle. Cross-Origin Isolation headers (`COOP: same-origin`, `COEP: credentialless`) are configured in `vite.config.js` to enable multi-threaded WASM via `SharedArrayBuffer`.
