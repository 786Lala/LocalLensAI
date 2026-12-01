// Main-thread client for the inference worker.
import { MODELS, specOf } from './models.js';
import { settings } from './store.js';

class AIClient {
  constructor() {
    this.worker = new Worker(new URL('../worker.js', import.meta.url), { type: 'module', name: 'locallens-ai' });
    this.pending = new Map();
    this.seq = 0;
    this.listeners = new Map();
    /** key -> { status, device, dtype, progress, loaded, total, files, error, loadMs, fellBack } */
    this.models = {};
    this.net = { requests: 0, downloaded: 0, uploaded: 0, log: [] };
    this.env = null;
    this.ready = null;

    this.worker.addEventListener('message', (e) => this.#onMessage(e.data));
    this.worker.addEventListener('error', (e) => {
      console.error('Worker error', e);
      this.emit('notice', { level: 'error', message: `AI worker crashed: ${e.message || 'unknown error'}` });
    });
  }

  // ── events ────────────────────────────────────────────────────────────────
  on(event, fn) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event).add(fn);
    return () => this.listeners.get(event)?.delete(fn);
  }
  emit(event, data) {
    this.listeners.get(event)?.forEach((fn) => {
      try { fn(data); } catch (err) { console.error(err); }
    });
  }

  #model(key) {
    return (this.models[key] ??= { status: 'idle', progress: 0, loaded: 0, total: 0, files: {} });
  }

  #onMessage(msg) {
    switch (msg.type) {
      case 'progress': {
        const m = this.#model(msg.key);
        const d = msg.data;
        if (d.status === 'progress_total') {
          m.progress = d.progress ?? m.progress;
          m.loaded = d.loaded ?? m.loaded;
          m.total = d.total ?? m.total;
        } else if (d.status === 'progress' && d.file) {
          m.files[d.file] = { loaded: d.loaded, total: d.total, progress: d.progress };
          if (!m.total) {
            const vals = Object.values(m.files);
            m.loaded = vals.reduce((s, f) => s + (f.loaded || 0), 0);
            m.total = vals.reduce((s, f) => s + (f.total || 0), 0);
            m.progress = m.total ? (m.loaded / m.total) * 100 : 0;
          }
        } else if (d.status === 'initiate' && d.file) {
          m.files[d.file] ??= { loaded: 0, total: 0, progress: 0 };
        } else if (d.status === 'done' && d.file && m.files[d.file]) {
          m.files[d.file].progress = 100;
        }
        m.status = 'loading';
        this.emit('model', { key: msg.key, ...m });
        break;
      }
      case 'model-status': {
        const m = this.#model(msg.key);
        m.status = msg.status;
        if (msg.device) m.device = msg.device;
        if (msg.dtype) m.dtype = msg.dtype;
        if (msg.status === 'loading') Object.assign(m, { progress: 0, loaded: 0, total: 0, files: {}, error: null });
        if (msg.status === 'ready') Object.assign(m, { progress: 100, loadMs: msg.loadMs, fellBack: msg.fellBack });
        if (msg.status === 'error') m.error = msg.error;
        if (msg.status === 'unloaded') m.status = 'idle';
        this.emit('model', { key: msg.key, ...m });
        break;
      }
      case 'net': {
        this.net.requests++;
        this.net.downloaded += msg.entry.bytes;
        this.net.log.unshift(msg.entry);
        if (this.net.log.length > 300) this.net.log.length = 300;
        this.emit('net', this.net);
        break;
      }
      case 'notice':
        this.emit('notice', msg);
        break;
      case 'stream': {
        this.pending.get(msg.id)?.onStream?.(msg.data);
        break;
      }
      case 'result': {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          p.resolve(msg.meta ? { ...msg.result, meta: msg.meta } : msg.result);
        }
        break;
      }
      case 'error': {
        const p = this.pending.get(msg.id);
        if (p) {
          this.pending.delete(msg.id);
          p.reject(new Error(msg.message));
        }
        break;
      }
    }
  }

  request(type, payload = {}, { onStream, transfer = [] } = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onStream });
      this.worker.postMessage({ id, type, ...payload }, transfer);
    });
  }

  // ── public API ────────────────────────────────────────────────────────────
  init() {
    if (this.ready) return this.ready;
    const ort = new URL('ort/', document.baseURI).href;
    const ua = navigator.userAgent;
    const safari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
    const safariVer = Number((ua.match(/Version\/(\d+)/) || [])[1] || 0);
    const plain = safari && safariVer < 26 && !('gpu' in navigator);
    const variant = plain ? 'ort-wasm-simd-threaded' : 'ort-wasm-simd-threaded.asyncify';
    const wasmPaths = { mjs: `${ort}${variant}.mjs`, wasm: `${ort}${variant}.wasm` };
    this.ready = this.request('init', { settings: settings.workerSettings(), wasmPaths }).then((env) => {
      this.env = env;
      this.emit('env', env);
      return env;
    });
    settings.subscribe((_, patch) => {
      if ('device' in patch || 'precision' in patch || 'maxLoaded' in patch) {
        this.request('settings', { settings: settings.workerSettings() });
        this.emit('settings', settings.all());
      }
    });
    return this.ready;
  }

  /** Which backend a model will (or did) run on. */
  plannedDevice(key) {
    const m = this.models[key];
    if (m?.device && m.status === 'ready') return m.device;
    const pref = settings.get('device');
    if (pref === 'wasm') return 'wasm';
    return this.env?.gpu?.available ? 'webgpu' : 'wasm';
  }

  status(key) {
    return this.#model(key);
  }

  async load(key) {
    await this.init();
    return this.request('load', { spec: specOf(MODELS[key]) });
  }

  async run(key, input = {}, options = {}, { onStream, transfer } = {}) {
    await this.init();
    return this.request('run', { spec: specOf(MODELS[key]), input, options }, { onStream, transfer });
  }

  interrupt() {
    return this.request('interrupt');
  }

  unload(key) {
    return this.request('unload', { key });
  }

  unloadAll() {
    return this.request('unload-all');
  }

  async isCached(keys) {
    await this.init();
    return this.request('is-cached', { specs: keys.map((k) => specOf(MODELS[k])) });
  }

  async clearCache(key) {
    await this.init();
    return this.request('clear-cache', { spec: specOf(MODELS[key]) });
  }
}

export const ai = new AIClient();
