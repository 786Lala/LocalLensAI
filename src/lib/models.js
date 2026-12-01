// ---------------------------------------------------------------------------
// LocalLens AI Studio — model catalog
// Every model is pulled straight from the Hugging Face Hub (download only) and
// cached in the browser's Cache Storage. Nothing is ever uploaded.
//
// dtype spec per device:
//   - array  => ordered preference list, resolved at runtime against the dtypes
//               that actually exist on the Hub (ModelRegistry.get_available_dtypes)
//   - string / object => fixed (object = per-session dtype, e.g. Whisper)
// ---------------------------------------------------------------------------

const LLM = (wasm = ['q8', 'q4']) => ({ webgpu: ['q4f16', 'q4', 'fp16'], wasm });
const ENCODER = { webgpu: ['fp16', 'fp32'], wasm: ['q8', 'fp32'] };
const ENCODER_FP32 = { webgpu: ['fp32'], wasm: ['q8', 'fp32'] };
const WHISPER = {
  webgpu: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
  wasm: { encoder_model: 'q8', decoder_model_merged: 'q8' },
};

export const MODELS = {
  // ── Chat / text generation ────────────────────────────────────────────────
  'qwen3-0.6b': {
    id: 'onnx-community/Qwen3-0.6B-ONNX', task: 'text-generation', runner: 'chat',
    name: 'Qwen3 0.6B', blurb: 'Best all-rounder. Hybrid reasoning (thinking mode).',
    size: { webgpu: '~570 MB', wasm: '~620 MB' }, dtype: LLM(), thinking: true,
  },
  'smollm2-360m': {
    id: 'HuggingFaceTB/SmolLM2-360M-Instruct', task: 'text-generation', runner: 'chat',
    name: 'SmolLM2 360M', blurb: 'Tiny & fast. Great on low-end hardware.',
    size: { webgpu: '~270 MB', wasm: '~365 MB' }, dtype: LLM(),
  },
  'lfm2-350m': {
    id: 'onnx-community/LFM2-350M-ONNX', task: 'text-generation', runner: 'chat',
    name: 'LFM2 350M', blurb: 'Liquid AI hybrid model built for on-device use.',
    size: { webgpu: '~255 MB', wasm: '~295 MB' }, dtype: LLM(['q4', 'q8']),
  },
  'gemma3-270m': {
    id: 'onnx-community/gemma-3-270m-it-ONNX', task: 'text-generation', runner: 'chat',
    name: 'Gemma 3 270M', blurb: 'Google’s compact instruction-tuned model.',
    size: { webgpu: '~275 MB', wasm: '~325 MB' }, dtype: LLM(['q4', 'q8']),
  },
  'qwen2.5-0.5b': {
    id: 'onnx-community/Qwen2.5-0.5B-Instruct', task: 'text-generation', runner: 'chat',
    name: 'Qwen2.5 0.5B', blurb: 'Solid multilingual instruction follower.',
    size: { webgpu: '~485 MB', wasm: '~510 MB' }, dtype: LLM(),
  },
  'llama3.2-1b': {
    id: 'onnx-community/Llama-3.2-1B-Instruct-ONNX', task: 'text-generation', runner: 'chat',
    name: 'Llama 3.2 1B', blurb: 'Largest option — needs a capable GPU.',
    size: { webgpu: '~1.1 GB', wasm: '~1.2 GB' }, dtype: LLM(['q8', 'q4']),
  },

  // ── Vision ────────────────────────────────────────────────────────────────
  'detr-resnet-50': {
    id: 'Xenova/detr-resnet-50', task: 'object-detection', runner: 'detect',
    name: 'DETR ResNet-50', blurb: 'Accurate COCO object detector (91 classes).',
    size: { webgpu: '~167 MB', wasm: '~43 MB' }, dtype: { webgpu: ['fp32'], wasm: ['q8', 'fp32'] },
  },
  'yolos-tiny': {
    id: 'Xenova/yolos-tiny', task: 'object-detection', runner: 'detect',
    name: 'YOLOS Tiny', blurb: 'Very small, very fast detector.',
    size: { webgpu: '~26 MB', wasm: '~10 MB' }, dtype: { webgpu: ['fp32'], wasm: ['q8', 'fp32'] },
  },
  'vit-gpt2-caption': {
    id: 'Xenova/vit-gpt2-image-captioning', task: 'image-to-text', runner: 'caption',
    name: 'ViT-GPT2 Captioner', blurb: 'Describes an image in one sentence.',
    size: { webgpu: '~480 MB', wasm: '~245 MB' }, dtype: { webgpu: ['fp16', 'fp32'], wasm: ['q8'] },
  },
  'vit-base': {
    id: 'Xenova/vit-base-patch16-224', task: 'image-classification', runner: 'classify-image',
    name: 'ViT Base (ImageNet)', blurb: '1,000-class image classifier.',
    size: { webgpu: '~173 MB', wasm: '~88 MB' }, dtype: ENCODER,
  },
  'clip-b32': {
    id: 'Xenova/clip-vit-base-patch32', task: 'zero-shot-image-classification', runner: 'zeroshot-image',
    name: 'CLIP ViT-B/32', blurb: 'Classify images with any labels you type.',
    size: { webgpu: '~305 MB', wasm: '~155 MB' }, dtype: ENCODER,
  },
  modnet: {
    id: 'Xenova/modnet', task: 'background-removal', runner: 'remove-bg',
    name: 'MODNet', blurb: 'Tiny portrait matting model (people).',
    size: { webgpu: '~26 MB', wasm: '~26 MB' }, dtype: { webgpu: ['fp32'], wasm: ['fp32'] },
  },
  isnet: {
    id: 'onnx-community/ISNet-ONNX', task: 'background-removal', runner: 'remove-bg',
    name: 'ISNet (DIS)', blurb: 'General objects & products, crisp edges.',
    size: { webgpu: '~88 MB', wasm: '~44 MB' }, dtype: { webgpu: ['fp16', 'fp32'], wasm: ['q8', 'fp32'] },
  },
  'birefnet-lite': {
    id: 'onnx-community/BiRefNet_lite-ONNX', task: 'background-removal', runner: 'remove-bg',
    name: 'BiRefNet Lite', blurb: 'Highest quality. WebGPU strongly recommended.',
    size: { webgpu: '~115 MB', wasm: '~224 MB' }, dtype: { webgpu: ['fp16', 'fp32'], wasm: ['fp32'] },
  },
  'depth-anything-v2': {
    id: 'onnx-community/depth-anything-v2-small', task: 'depth-estimation', runner: 'depth',
    name: 'Depth Anything V2 Small', blurb: 'State-of-the-art monocular depth.',
    size: { webgpu: '~50 MB', wasm: '~27 MB' }, dtype: { webgpu: ['fp16', 'fp32'], wasm: ['q8', 'fp32'] },
  },

  // ── Audio ─────────────────────────────────────────────────────────────────
  'whisper-tiny.en': {
    id: 'onnx-community/whisper-tiny.en', task: 'automatic-speech-recognition', runner: 'asr',
    name: 'Whisper Tiny (English)', blurb: 'Fastest. English only.', englishOnly: true,
    size: { webgpu: '~120 MB', wasm: '~45 MB' }, dtype: WHISPER,
  },
  'whisper-base': {
    id: 'onnx-community/whisper-base', task: 'automatic-speech-recognition', runner: 'asr',
    name: 'Whisper Base', blurb: '99 languages + translation to English.',
    size: { webgpu: '~205 MB', wasm: '~77 MB' }, dtype: WHISPER,
  },
  'whisper-small': {
    id: 'onnx-community/whisper-small', task: 'automatic-speech-recognition', runner: 'asr',
    name: 'Whisper Small', blurb: 'Most accurate. Larger download.',
    size: { webgpu: '~550 MB', wasm: '~250 MB' }, dtype: WHISPER,
  },
  supertonic: {
    id: 'onnx-community/Supertonic-TTS-ONNX', task: 'text-to-speech', runner: 'tts',
    name: 'Supertonic TTS', blurb: 'Lightning-fast, natural English speech. 10 voices.',
    size: { webgpu: '~260 MB', wasm: '~260 MB' }, dtype: { webgpu: 'fp32', wasm: 'fp32' },
  },

  // ── Text ──────────────────────────────────────────────────────────────────
  'sst2-sentiment': {
    id: 'Xenova/distilbert-base-uncased-finetuned-sst-2-english', task: 'text-classification', runner: 'sentiment',
    name: 'DistilBERT SST-2', blurb: 'Positive / negative sentiment.',
    size: { webgpu: '~134 MB', wasm: '~68 MB' }, dtype: ENCODER,
  },
  'bert-ner': {
    id: 'Xenova/bert-base-NER', task: 'token-classification', runner: 'ner',
    name: 'BERT NER', blurb: 'People, organizations, locations, misc.',
    size: { webgpu: '~216 MB', wasm: '~109 MB' }, dtype: ENCODER,
  },
  'mobilebert-mnli': {
    id: 'Xenova/mobilebert-uncased-mnli', task: 'zero-shot-classification', runner: 'zeroshot-text',
    name: 'MobileBERT MNLI', blurb: 'Classify text into any labels.',
    size: { webgpu: '~99 MB', wasm: '~27 MB' }, dtype: ENCODER_FP32,
  },
  'distilbart-cnn': {
    id: 'Xenova/distilbart-cnn-6-6', task: 'summarization', runner: 'summarize',
    name: 'DistilBART CNN', blurb: 'Abstractive news-style summaries.',
    size: { webgpu: '~460 MB', wasm: '~285 MB' }, dtype: ENCODER,
  },
  'distilbert-squad': {
    id: 'Xenova/distilbert-base-cased-distilled-squad', task: 'question-answering', runner: 'qa',
    name: 'DistilBERT SQuAD', blurb: 'Finds the answer span inside your text.',
    size: { webgpu: '~130 MB', wasm: '~65 MB' }, dtype: ENCODER,
  },
  'minilm-l6': {
    id: 'onnx-community/all-MiniLM-L6-v2-ONNX', task: 'feature-extraction', runner: 'embed',
    name: 'all-MiniLM-L6-v2', blurb: 'Fast 384-d sentence embeddings.',
    size: { webgpu: '~45 MB', wasm: '~90 MB' }, dtype: { webgpu: ['fp16', 'fp32'], wasm: ['fp32'] },
  },
};

// Translation pairs (MarianMT / OPUS-MT). Generated into MODELS below.
export const TRANSLATION_PAIRS = [
  ['en', 'fr'], ['fr', 'en'], ['en', 'de'], ['de', 'en'], ['en', 'es'], ['es', 'en'],
  ['en', 'it'], ['it', 'en'], ['en', 'ru'], ['ru', 'en'], ['en', 'zh'], ['zh', 'en'],
  ['en', 'jap'], ['ja', 'en'],
];
export const LANG_NAMES = {
  en: 'English', fr: 'French', de: 'German', es: 'Spanish', it: 'Italian', ru: 'Russian',
  zh: 'Chinese', ja: 'Japanese', jap: 'Japanese',
};
for (const [src, tgt] of TRANSLATION_PAIRS) {
  MODELS[`opus-${src}-${tgt}`] = {
    id: `Xenova/opus-mt-${src}-${tgt}`, task: 'translation', runner: 'translate',
    name: `OPUS-MT ${LANG_NAMES[src]} → ${LANG_NAMES[tgt]}`, blurb: 'Helsinki-NLP MarianMT translator.',
    size: { webgpu: '~300 MB', wasm: '~110 MB' }, dtype: ENCODER_FP32, hidden: true,
  };
}

for (const [key, m] of Object.entries(MODELS)) m.key = key;

export const TOOL_MODELS = {
  chat: ['qwen3-0.6b', 'smollm2-360m', 'lfm2-350m', 'gemma3-270m', 'qwen2.5-0.5b', 'llama3.2-1b'],
  detect: ['detr-resnet-50', 'yolos-tiny'],
  caption: ['vit-gpt2-caption'],
  classify: ['vit-base'],
  zeroshot: ['clip-b32'],
  background: ['modnet', 'isnet', 'birefnet-lite'],
  depth: ['depth-anything-v2'],
  stt: ['whisper-tiny.en', 'whisper-base', 'whisper-small'],
  tts: ['supertonic'],
  sentiment: ['sst2-sentiment'],
  ner: ['bert-ner'],
  zeroshotText: ['mobilebert-mnli'],
  summarize: ['distilbart-cnn'],
  qa: ['distilbert-squad'],
  embed: ['minilm-l6'],
};

export const TASK_LABELS = {
  'text-generation': 'Chat',
  'object-detection': 'Detection',
  'image-to-text': 'Captioning',
  'image-classification': 'Classification',
  'zero-shot-image-classification': 'Zero-shot vision',
  'background-removal': 'Background removal',
  'depth-estimation': 'Depth',
  'automatic-speech-recognition': 'Speech-to-text',
  'text-to-speech': 'Text-to-speech',
  'text-classification': 'Sentiment',
  'token-classification': 'NER',
  'zero-shot-classification': 'Zero-shot text',
  summarization: 'Summarization',
  'question-answering': 'Q&A',
  'feature-extraction': 'Embeddings',
  translation: 'Translation',
};

export const SUPERTONIC_VOICES = [
  ['F1', 'Female 1'], ['F2', 'Female 2'], ['F3', 'Female 3'], ['F4', 'Female 4'], ['F5', 'Female 5'],
  ['M1', 'Male 1'], ['M2', 'Male 2'], ['M3', 'Male 3'], ['M4', 'Male 4'], ['M5', 'Male 5'],
];

export const WHISPER_LANGUAGES = [
  ['', 'Auto-detect'], ['english', 'English'], ['chinese', 'Chinese'], ['german', 'German'], ['spanish', 'Spanish'],
  ['russian', 'Russian'], ['korean', 'Korean'], ['french', 'French'], ['japanese', 'Japanese'],
  ['portuguese', 'Portuguese'], ['turkish', 'Turkish'], ['polish', 'Polish'], ['catalan', 'Catalan'],
  ['dutch', 'Dutch'], ['arabic', 'Arabic'], ['swedish', 'Swedish'], ['italian', 'Italian'],
  ['indonesian', 'Indonesian'], ['hindi', 'Hindi'], ['finnish', 'Finnish'], ['vietnamese', 'Vietnamese'],
  ['hebrew', 'Hebrew'], ['ukrainian', 'Ukrainian'], ['greek', 'Greek'], ['malay', 'Malay'], ['czech', 'Czech'],
  ['romanian', 'Romanian'], ['danish', 'Danish'], ['hungarian', 'Hungarian'], ['tamil', 'Tamil'],
  ['norwegian', 'Norwegian'], ['thai', 'Thai'], ['urdu', 'Urdu'], ['croatian', 'Croatian'],
  ['bulgarian', 'Bulgarian'], ['lithuanian', 'Lithuanian'], ['tagalog', 'Tagalog'], ['persian', 'Persian'],
  ['bengali', 'Bengali'], ['swahili', 'Swahili'],
];

/** Serializable subset passed to the worker. */
export function specOf(model) {
  const { key, id, task, runner, dtype, englishOnly } = model;
  return { key, id, task, runner, dtype, englishOnly: !!englishOnly };
}
