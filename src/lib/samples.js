// Built-in sample assets & texts so users can test every tool in one click.
const HF_DOCS = 'https://huggingface.co/datasets/Xenova/transformers.js-docs/resolve/main';

export const IMAGE_SAMPLES = [
  { id: 'cats', label: 'Cats on couch', url: `${HF_DOCS}/cats.jpg` },
  { id: 'city', label: 'City street', url: `${HF_DOCS}/city-streets.jpg` },
  { id: 'portrait', label: 'Portrait', url: `${HF_DOCS}/portrait-of-woman_small.jpg` },
  { id: 'savanna', label: 'Savanna wildlife', url: `${HF_DOCS}/savanna.jpg` },
  { id: 'corgi', label: 'Corgi', url: `${HF_DOCS}/corgi.jpg` },
  { id: 'tiger', label: 'Tiger', url: `${HF_DOCS}/tiger.jpg` },
];

export const AUDIO_SAMPLES = [
  { id: 'jfk', label: 'JFK Moon Speech (11s, EN)', url: `${HF_DOCS}/jfk.wav` },
  { id: 'librispeech', label: 'LibriSpeech Clip (EN)', url: `${HF_DOCS}/librispeech_asr_demo_validation_0.wav` },
  { id: 'french', label: 'French Audio Sample (FR)', url: `${HF_DOCS}/french-audio.wav` },
];

export const CHAT_STARTERS = [
  'Explain WebGPU vs WebAssembly in 3 concise bullet points.',
  'Write a clean JavaScript debounce function with TypeScript JSDoc.',
  'Give me 5 creative names for a privacy-first local AI app.',
  'Draft a short, friendly release note for an offline-capable web app.',
];

export const TEXT_SAMPLES = {
  sentiment: [
    'LocalLens runs completely in my browser with zero uploads — honestly magical.',
    'The first download took a minute, though it is cached now.',
    'The interface crashed when I tried an unsupported file format.',
    'Hardware-accelerated WebGPU inference feels remarkably snappy on my laptop.',
  ].join('\n'),
  ner: 'On Tuesday, Elena Rostova announced that Hugging Face and Mozilla are collaborating in Paris and San Francisco to expand WebGPU support for Transformers.js across Europe.',
  zeroshotText: {
    text: 'Researchers demonstrated a quantized 4-bit language model running at 45 tokens per second directly inside a desktop browser using WebGPU shaders, eliminating cloud inference costs.',
    labels: 'technology, privacy, finance, sports, healthcare, science',
  },
  summarize:
    'WebGPU is a modern web API that exposes the capabilities of contemporary graphics hardware directly to web applications. Unlike its predecessor WebGL, which was designed primarily around graphics rendering pipelines, WebGPU includes first-class support for general-purpose GPU compute shaders. Combined with ONNX Runtime Web and quantization techniques such as 4-bit and 8-bit weights, developers can now execute neural networks—ranging from language models and speech recognition to object detection and monocular depth estimation—entirely on the user’s local device. Because user inputs never leave the browser, client-side inference unlocks strong privacy guarantees, eliminates per-token API fees, and continues working offline once model weights are cached in the browser.',
  translate:
    'Artificial intelligence is moving from distant cloud data centers directly into the web browser.\n\nWith WebGPU acceleration and WebAssembly fallback, anyone can run private models locally with zero API keys.',
  qa: {
    context:
      'LocalLens AI Studio is a zero-backend web application powered by Transformers.js v4. It runs ONNX models directly inside a dedicated Web Worker using WebGPU hardware acceleration when available, and automatically falls back to WebAssembly on devices without WebGPU. Model weights are fetched from the Hugging Face Hub and stored locally in the browser Cache Storage API so subsequent runs work completely offline.',
    question: 'Where are model weights stored so subsequent runs work offline?',
  },
  embed: {
    query: 'How do I keep user data private when running neural networks?',
    corpus: [
      'Running ONNX models in-browser via WebGPU ensures prompts and images never leave the user’s device.',
      'Preheat the oven to 400°F and roast the garlic until golden brown and tender.',
      'Transformers.js v4 caches downloaded model weights in Cache Storage for offline reuse.',
      'The Pacific Ocean is the largest and deepest of Earth’s oceanic divisions.',
      'Zero-backend architectures eliminate API keys, server hosting bills, and third-party telemetry.',
      'A Web Worker isolates heavy matrix multiplications so the UI stays responsive at 60 FPS.',
    ].join('\n'),
  },
};
