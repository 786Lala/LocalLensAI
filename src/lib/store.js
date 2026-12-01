// Tiny persistent settings store (localStorage) with change subscriptions.
const KEY = 'locallens:settings:v1';

const DEFAULTS = {
  device: 'auto', // auto | webgpu | wasm
  precision: 'balanced', // balanced | quality | compact
  maxLoaded: 3,
  theme: 'dark',
  models: {}, // toolId -> selected model key
};

let state = { ...DEFAULTS };
try {
  state = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
} catch { /* ignore corrupt settings */ }

const listeners = new Set();

export const settings = {
  get: (k) => state[k],
  all: () => ({ ...state }),
  set(patch) {
    state = { ...state, ...patch };
    localStorage.setItem(KEY, JSON.stringify(state));
    listeners.forEach((fn) => fn(state, patch));
  },
  modelFor(toolId, fallback) {
    return state.models?.[toolId] || fallback;
  },
  setModelFor(toolId, key) {
    settings.set({ models: { ...state.models, [toolId]: key } });
  },
  subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  /** The subset the worker cares about. */
  workerSettings: () => ({ device: state.device, precision: state.precision, maxLoaded: state.maxLoaded }),
};

/** Simple namespaced JSON persistence for tool data (chat history, etc). */
export const persist = {
  load(name, fallback) {
    try {
      const v = localStorage.getItem(`locallens:${name}`);
      return v ? JSON.parse(v) : fallback;
    } catch {
      return fallback;
    }
  },
  save(name, value) {
    try {
      localStorage.setItem(`locallens:${name}`, JSON.stringify(value));
    } catch { /* quota */ }
  },
  remove(name) {
    localStorage.removeItem(`locallens:${name}`);
  },
};
