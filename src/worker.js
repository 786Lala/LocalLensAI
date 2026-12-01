/// <reference lib="webworker" />
// ---------------------------------------------------------------------------
// LocalLens AI Studio — inference worker
// Hosts all Transformers.js v4 pipelines off the main thread.
//  • Auto-selects WebGPU when available, falls back to WebAssembly on failure
//  • Resolves the best available dtype per model via ModelRegistry
//  • Keeps an LRU of loaded pipelines and logs every network request
// ---------------------------------------------------------------------------
import {
  pipeline,
  env,
  ModelRegistry,
  TextStreamer,
  WhisperTextStreamer,
  InterruptableStoppingCriteria,
  RawImage,
  RawAudio,
  LogLevel,
} from '@huggingface/transformers';

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;
env.logLevel = LogLevel.ERROR;

const state = {
  gpu: null,
  settings: { device: 'auto', precision: 'balanced', maxLoaded: 3 },
  pipes: new Map(), // key -> { pipe, device, dtype, loadMs, lastUsed, busy, fellBack }
  loading: new Map(), // key -> Promise
  dtypeCache: new Map(),
  fallbacks: new Map(), // key -> reason (forced to WASM after a WebGPU failure)
  stopper: null,
};

const post = (msg, transfer = []) => self.postMessage(msg, transfer);

// ── Privacy ledger: wrap fetch so the UI can show every network request ─────
const baseFetch = env.fetch;
env.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input?.url ?? String(input);
  const method = (init?.method || 'GET').toUpperCase();
  const t0 = performance.now();
  const res = await baseFetch(input, init);
  post({
    type: 'net',
    entry: {
      url, method, status: res.status, ms: Math.round(performance.now() - t0),
      bytes: Number(res.headers.get('content-length')) || 0, uploadBytes: 0, ts: Date.now(),
    },
  });
  return res;
};

// ── Capability detection ────────────────────────────────────────────────────
async function detectGPU() {
  if (!('gpu' in navigator)) return { available: false, reason: 'WebGPU API not exposed by this browser' };
  try {
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { available: false, reason: 'No compatible GPU adapter found' };
    const info = adapter.info ?? {};
    return {
      available: true,
      fp16: adapter.features.has('shader-f16'),
      info: {
        vendor: info.vendor || '', architecture: info.architecture || '',
        device: info.device || '', description: info.description || '',
      },
      limits: {
        maxBufferSize: Number(adapter.limits.maxBufferSize),
        maxStorageBufferBindingSize: Number(adapter.limits.maxStorageBufferBindingSize),
      },
    };
  } catch (err) {
    return { available: false, reason: err?.message || String(err) };
  }
}

function resolveDevice(spec) {
  const pref = state.settings.device;
  if (pref === 'wasm') return 'wasm';
  if (state.fallbacks.has(spec.key)) return 'wasm';
  if (state.gpu?.available) return 'webgpu';
  return 'wasm';
}

const SMALLEST_FIRST = ['q4f16', 'q4', 'q8', 'int8', 'uint8', 'fp16', 'fp32'];
const BEST_FIRST = ['fp32', 'fp16', 'q8', 'q4f16', 'q4'];

async function availableDtypes(id) {
  if (state.dtypeCache.has(id)) return state.dtypeCache.get(id);
  let list = null;
  try {
    list = await ModelRegistry.get_available_dtypes(id);
  } catch {
    list = null; // offline / gated — fall back to preference order
  }
  state.dtypeCache.set(id, list);
  return list;
}

async function resolveDtype(spec, device) {
  const raw = spec.dtype?.[device];
  if (!Array.isArray(raw)) return raw ?? 'auto'; // fixed string / per-session object
  let prefs = [...raw];
  const mode = state.settings.precision;
  if (mode === 'quality') prefs = [...new Set([...BEST_FIRST, ...prefs])];
  if (mode === 'compact') prefs = [...new Set([...SMALLEST_FIRST, ...prefs])];

  if (device === 'webgpu') {
    prefs = prefs.filter((d) => !['q8', 'int8', 'uint8'].includes(d) || raw.includes(d));
    if (!state.gpu?.fp16) prefs = prefs.filter((d) => !d.includes('16'));
    if (!prefs.length) prefs = ['fp32'];
  } else {
    prefs = prefs.filter((d) => !d.includes('16') || raw.includes(d));
  }

  const available = await availableDtypes(spec.id);
  if (available?.length) {
    const hit = prefs.find((d) => available.includes(d));
    if (hit) return hit;
  }
  return prefs[0];
}

function slimProgress(p) {
  const { status, file, progress, loaded, total, name } = p;
  return { status, file, progress, loaded, total, name };
}

// ── Pipeline lifecycle ──────────────────────────────────────────────────────
async function getPipe(spec, { forceDevice = null } = {}) {
  const device = forceDevice ?? resolveDevice(spec);
  const existing = state.pipes.get(spec.key);
  if (existing && existing.device === device) {
    existing.lastUsed = Date.now();
    return existing;
  }
  if (state.loading.has(spec.key)) return state.loading.get(spec.key);

  const promise = (async () => {
    if (existing) await unload(spec.key);
    const dtype = await resolveDtype(spec, device);
    post({ type: 'model-status', key: spec.key, status: 'loading', device, dtype });
    const t0 = performance.now();
    try {
      const pipe = await pipeline(spec.task, spec.id, {
        device,
        dtype,
        progress_callback: (p) => post({ type: 'progress', key: spec.key, data: slimProgress(p) }),
      });
      const entry = {
        pipe, device, dtype, loadMs: Math.round(performance.now() - t0),
        lastUsed: Date.now(), busy: 0, fellBack: state.fallbacks.get(spec.key) ?? null,
      };
      state.pipes.set(spec.key, entry);
      post({
        type: 'model-status', key: spec.key, status: 'ready', device, dtype,
        loadMs: entry.loadMs, fellBack: entry.fellBack,
      });
      await enforceLRU(spec.key);
      return entry;
    } catch (err) {
      if (device === 'webgpu') {
        const reason = err?.message || String(err);
        state.fallbacks.set(spec.key, reason);
        post({ type: 'notice', level: 'warn', key: spec.key, message: `WebGPU could not load this model — falling back to WebAssembly. (${reason})` });
        state.loading.delete(spec.key);
        return getPipe(spec, { forceDevice: 'wasm' });
      }
      post({ type: 'model-status', key: spec.key, status: 'error', error: err?.message || String(err) });
      throw err;
    }
  })();

  state.loading.set(spec.key, promise);
  try {
    return await promise;
  } finally {
    if (state.loading.get(spec.key) === promise) state.loading.delete(spec.key);
  }
}

async function unload(key) {
  const entry = state.pipes.get(key);
  if (!entry) return;
  state.pipes.delete(key);
  try { await entry.pipe.dispose(); } catch { /* ignore */ }
  post({ type: 'model-status', key, status: 'unloaded' });
}

async function enforceLRU(keepKey) {
  const max = Math.max(1, Number(state.settings.maxLoaded) || 3);
  if (state.pipes.size <= max) return;
  const victims = [...state.pipes.entries()]
    .filter(([k, e]) => k !== keepKey && e.busy === 0)
    .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  while (state.pipes.size > max && victims.length) {
    const [k] = victims.shift();
    await unload(k);
  }
}

// ── Helpers ─────────────────────────────────────────────────────────────────
const toImage = (blob) => RawImage.fromBlob(blob);
const now = () => performance.now();

function splitSentences(text, maxLen = 280) {
  const parts = text.replace(/\s+/g, ' ').trim().match(/[^.!?。！？]+[.!?。！？]*\s*/g) || [text];
  const chunks = [];
  let cur = '';
  for (const p of parts) {
    if ((cur + p).length > maxLen && cur) { chunks.push(cur.trim()); cur = ''; }
    cur += p;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

// ── Runners ─────────────────────────────────────────────────────────────────
const RUNNERS = {
  async chat(entry, input, opts, ctx) {
    const { pipe } = entry;
    const stopper = new InterruptableStoppingCriteria();
    state.stopper = stopper;
    let tokens = 0;
    let firstAt = null;
    const t0 = now();
    const streamer = new TextStreamer(pipe.tokenizer, {
      skip_prompt: true,
      skip_special_tokens: true,
      callback_function: (text) => ctx.stream({ text }),
      token_callback_function: () => { tokens++; firstAt ??= now(); },
    });
    const temperature = Number(opts.temperature ?? 0.7);
    const genOpts = {
      max_new_tokens: Number(opts.max_new_tokens ?? 512),
      do_sample: temperature > 0,
      repetition_penalty: Number(opts.repetition_penalty ?? 1.1),
      streamer,
      stopping_criteria: stopper,
    };
    if (temperature > 0) {
      genOpts.temperature = temperature;
      genOpts.top_p = Number(opts.top_p ?? 0.9);
    }
    if (typeof opts.thinking === 'boolean') genOpts.tokenizer_encode_kwargs = { enable_thinking: opts.thinking };
    const out = await pipe(input.messages, genOpts);
    const t1 = now();
    state.stopper = null;
    const gen = out[0].generated_text;
    const text = Array.isArray(gen) ? gen.at(-1).content : gen;
    const genSecs = firstAt ? (t1 - firstAt) / 1000 : 0;
    return {
      result: {
        text, tokens, interrupted: stopper.interrupted,
        ttftMs: firstAt ? Math.round(firstAt - t0) : null,
        tps: genSecs > 0 ? tokens / genSecs : null,
      },
    };
  },

  async detect(entry, input, opts) {
    const image = await toImage(input.image);
    const out = await entry.pipe(image, { threshold: Number(opts.threshold ?? 0.5), percentage: true });
    return { result: { detections: out, width: image.width, height: image.height } };
  },

  async caption(entry, input, opts) {
    const out = await entry.pipe(await toImage(input.image), { max_new_tokens: Number(opts.max_new_tokens ?? 40) });
    return { result: { text: out[0]?.generated_text ?? '' } };
  },

  async 'classify-image'(entry, input, opts) {
    const out = await entry.pipe(await toImage(input.image), { top_k: Number(opts.top_k ?? 5) });
    return { result: { labels: out } };
  },

  async 'zeroshot-image'(entry, input, opts) {
    const out = await entry.pipe(await toImage(input.image), input.labels, {
      hypothesis_template: opts.template || 'a photo of {}',
    });
    return { result: { labels: out } };
  },

  async 'remove-bg'(entry, input) {
    const image = await toImage(input.image);
    const out = await entry.pipe(image);
    const result = Array.isArray(out) ? out[0] : out;
    const blob = await result.toBlob('image/png');
    return { result: { blob, width: result.width, height: result.height } };
  },

  async depth(entry, input) {
    const out = await entry.pipe(await toImage(input.image));
    const { depth } = Array.isArray(out) ? out[0] : out;
    const data = new Uint8Array(depth.data);
    return { result: { data, width: depth.width, height: depth.height, channels: depth.channels }, transfer: [data.buffer] };
  },

  async asr(entry, input, opts, ctx, spec) {
    const { pipe } = entry;
    const timestamps = !!opts.timestamps;
    const fe = pipe.processor?.feature_extractor?.config;
    const time_precision = fe && pipe.model?.config?.max_source_positions
      ? fe.chunk_length / pipe.model.config.max_source_positions : 0.02;
    const streamer = new WhisperTextStreamer(pipe.tokenizer, {
      time_precision,
      skip_prompt: true,
      callback_function: (text) => ctx.stream({ text }),
    });
    const args = {
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: timestamps,
      streamer,
    };
    if (!spec.englishOnly) {
      if (opts.language) args.language = opts.language;
      args.task = opts.task === 'translate' ? 'translate' : 'transcribe';
    }
    const out = await pipe(input.audio, args);
    return { result: { text: out.text, chunks: out.chunks ?? [], duration: input.audio.length / 16000 } };
  },

  async tts(entry, input, opts, ctx) {
    const voice = opts.voice || 'F1';
    const speaker_embeddings = `https://huggingface.co/onnx-community/Supertonic-TTS-ONNX/resolve/main/voices/${voice}.bin`;
    const chunks = splitSentences(input.text);
    const pieces = [];
    let sr = 44100;
    for (let i = 0; i < chunks.length; i++) {
      ctx.stream({ chunk: i + 1, total: chunks.length });
      const audio = await entry.pipe(chunks[i], {
        speaker_embeddings,
        num_inference_steps: Number(opts.steps ?? 5),
        speed: Number(opts.speed ?? 1.05),
      });
      sr = audio.sampling_rate;
      pieces.push(audio.data);
      if (i < chunks.length - 1) pieces.push(new Float32Array(Math.round(sr * 0.18))); // natural pause
    }
    const raw = new RawAudio(pieces, sr);
    const samples = pieces.reduce((n, p) => n + p.length, 0);
    return { result: { blob: raw.toBlob(), samplingRate: sr, duration: samples / sr } };
  },

  async sentiment(entry, input) {
    const lines = input.texts;
    const out = await entry.pipe(lines, { top_k: 2 });
    return { result: { items: lines.map((t, i) => ({ text: t, labels: out[i] })) } };
  },

  async ner(entry, input) {
    const groups = await entry.pipe(input.text, { aggregation_strategy: 'simple' });
    return { result: { entities: groups } };
  },

  async 'zeroshot-text'(entry, input, opts) {
    const out = await entry.pipe(input.text, input.labels, { multi_label: !!opts.multi_label });
    return { result: out };
  },

  async summarize(entry, input, opts, ctx) {
    const streamer = new TextStreamer(entry.pipe.tokenizer, {
      skip_prompt: true, callback_function: (text) => ctx.stream({ text }),
    });
    const out = await entry.pipe(input.text, {
      max_new_tokens: Number(opts.max_new_tokens ?? 160),
      min_length: Number(opts.min_length ?? 30),
      streamer,
    });
    return { result: { text: out[0]?.summary_text ?? '' } };
  },

  async translate(entry, input, opts, ctx) {
    const paragraphs = input.text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const results = [];
    for (let i = 0; i < paragraphs.length; i++) {
      const out = await entry.pipe(paragraphs[i], { max_new_tokens: 512 });
      results.push(out[0]?.translation_text ?? '');
      ctx.stream({ text: results.join('\n\n'), done: i + 1, total: paragraphs.length });
    }
    return { result: { text: results.join('\n\n') } };
  },

  async qa(entry, input) {
    const out = await entry.pipe(input.question, input.context, { top_k: 3 });
    return { result: { answers: Array.isArray(out) ? out : [out] } };
  },

  async embed(entry, input, opts, ctx) {
    const texts = input.texts;
    const batch = 16;
    let dims = 0;
    const all = [];
    for (let i = 0; i < texts.length; i += batch) {
      const t = await entry.pipe(texts.slice(i, i + batch), { pooling: 'mean', normalize: true });
      dims = t.dims.at(-1);
      all.push(new Float32Array(t.data));
      ctx.stream({ done: Math.min(i + batch, texts.length), total: texts.length });
    }
    const flat = new Float32Array(texts.length * dims);
    let off = 0;
    for (const a of all) { flat.set(a, off); off += a.length; }
    return { result: { data: flat, dims, count: texts.length }, transfer: [flat.buffer] };
  },
};

// ── Request handling ────────────────────────────────────────────────────────
async function run(id, spec, input, opts, retried = false) {
  const runner = RUNNERS[spec.runner];
  if (!runner) throw new Error(`Unknown runner: ${spec.runner}`);
  const entry = await getPipe(spec);
  entry.busy++;
  entry.lastUsed = Date.now();
  const ctx = { stream: (data) => post({ id, type: 'stream', data }) };
  const t0 = now();
  let outcome;
  try {
    outcome = await runner(entry, input, opts, ctx, spec);
  } catch (err) {
    entry.busy--;
    const interrupted = state.stopper?.interrupted;
    if (entry.device === 'webgpu' && !retried && !interrupted) {
      const reason = err?.message || String(err);
      state.fallbacks.set(spec.key, reason);
      post({ type: 'notice', level: 'warn', key: spec.key, message: `WebGPU inference failed — retrying on WebAssembly. (${reason})` });
      await unload(spec.key);
      return run(id, spec, input, opts, true);
    }
    throw err;
  }
  entry.busy--;
  const { result, transfer = [] } = outcome;
  post({
    id, type: 'result', result,
    meta: { ms: Math.round(now() - t0), device: entry.device, dtype: entry.dtype, fellBack: entry.fellBack },
  }, transfer);
}

self.addEventListener('message', async (e) => {
  const msg = e.data;
  const { id, type } = msg;
  try {
    switch (type) {
      case 'init': {
        if (msg.wasmPaths) env.backends.onnx.wasm.wasmPaths = msg.wasmPaths;
        Object.assign(state.settings, msg.settings || {});
        state.gpu = await detectGPU();
        post({
          id, type: 'result',
          result: {
            version: env.version,
            gpu: state.gpu,
            crossOriginIsolated: self.crossOriginIsolated === true,
            threads: navigator.hardwareConcurrency || 1,
          },
        });
        break;
      }
      case 'settings': {
        const prevDevice = state.settings.device;
        Object.assign(state.settings, msg.settings || {});
        if (prevDevice !== state.settings.device) state.fallbacks.clear();
        await enforceLRU(null);
        post({ id, type: 'result', result: true });
        break;
      }
      case 'load': {
        const entry = await getPipe(msg.spec);
        post({ id, type: 'result', result: { device: entry.device, dtype: entry.dtype, loadMs: entry.loadMs } });
        break;
      }
      case 'run':
        await run(id, msg.spec, msg.input || {}, msg.options || {});
        break;
      case 'interrupt':
        state.stopper?.interrupt();
        post({ id, type: 'result', result: true });
        break;
      case 'unload':
        await unload(msg.key);
        post({ id, type: 'result', result: true });
        break;
      case 'unload-all':
        for (const k of [...state.pipes.keys()]) await unload(k);
        post({ id, type: 'result', result: true });
        break;
      case 'is-cached': {
        const results = {};
        await Promise.all(msg.specs.map(async (spec) => {
          try {
            const device = resolveDevice(spec);
            const dtype = await resolveDtype(spec, device);
            results[spec.key] = await ModelRegistry.is_pipeline_cached(spec.task, spec.id, { device, dtype });
          } catch {
            results[spec.key] = false;
          }
        }));
        post({ id, type: 'result', result: results });
        break;
      }
      case 'clear-cache': {
        await unload(msg.spec.key);
        const device = resolveDevice(msg.spec);
        const dtype = await resolveDtype(msg.spec, device);
        const r = await ModelRegistry.clear_pipeline_cache(msg.spec.task, msg.spec.id, { device, dtype });
        post({ id, type: 'result', result: r });
        break;
      }
      default:
        throw new Error(`Unknown message type: ${type}`);
    }
  } catch (err) {
    console.error('[LocalLens worker]', err);
    post({ id, type: 'error', message: err?.message || String(err) });
  }
});
