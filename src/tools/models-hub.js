// Models, Runtime Settings & Zero-Upload Privacy Ledger.
import { ai } from '../lib/ai-client.js';
import { icons } from '../lib/icons.js';
import { MODELS, TASK_LABELS } from '../lib/models.js';
import { settings } from '../lib/store.js';
import { el, fmtBytes, fmtDtype, fmtMs, toast } from '../lib/utils.js';

export function mountModelsHub() {
  const visibleModels = Object.values(MODELS).filter((m) => !m.hidden);
  let cachedMap = {};

  // ── 1. Runtime & Hardware Inspector ───────────────────────────────────────
  const hwGrid = el('div', { class: 'hw-grid' });
  function renderHardware() {
    const env = ai.env;
    const gpu = env?.gpu;
    const gpuName = gpu?.available
      ? [gpu.info?.vendor, gpu.info?.architecture, gpu.info?.description].filter(Boolean).join(' · ') || 'WebGPU Adapter Ready'
      : gpu?.reason || 'Unavailable (using WASM)';

    hwGrid.innerHTML = '';
    hwGrid.append(
      statCard('Active Accelerator', gpu?.available ? 'WebGPU' : 'WebAssembly', gpuName, gpu?.available ? 'accent-gpu' : 'accent-wasm'),
      statCard('Shader FP16', gpu?.available ? (gpu.fp16 ? 'Supported' : 'Not supported') : 'N/A', gpu?.available ? `Max buffer ${fmtBytes(gpu.limits?.maxBufferSize)}` : 'FP32 / INT8 on CPU'),
      statCard('WASM Threads', `${env?.threads || navigator.hardwareConcurrency || 1} cores`, env?.crossOriginIsolated ? 'SharedArrayBuffer active (multi-threaded)' : 'Single-threaded fallback'),
      statCard('Transformers.js', `v${env?.version || '4.x'}`, '100% client-side ONNX Runtime Web'),
    );
  }

  function statCard(label, value, sub, cls = '') {
    return el(
      'div',
      { class: `card stat-card ${cls}` },
      el('div', { class: 'stat-label' }, label),
      el('div', { class: 'stat-value' }, value),
      el('div', { class: 'stat-sub' }, sub),
    );
  }

  // ── 2. Global Settings ────────────────────────────────────────────────────
  const deviceSelect = el(
    'select',
    {
      class: 'select',
      onChange: () => {
        settings.set({ device: deviceSelect.value });
        toast(`Backend preference set to ${deviceSelect.value.toUpperCase()}`, 'info');
      },
    },
    el('option', { value: 'auto', selected: settings.get('device') === 'auto' }, 'Auto (WebGPU → WASM fallback)'),
    el('option', { value: 'webgpu', selected: settings.get('device') === 'webgpu' }, 'Prefer WebGPU'),
    el('option', { value: 'wasm', selected: settings.get('device') === 'wasm' }, 'Force WebAssembly (CPU)'),
  );

  const precSelect = el(
    'select',
    {
      class: 'select',
      onChange: () => {
        settings.set({ precision: precSelect.value });
        toast(`Precision profile set to ${precSelect.value}`, 'info');
      },
    },
    el('option', { value: 'balanced', selected: settings.get('precision') === 'balanced' }, 'Balanced (recommended)'),
    el('option', { value: 'compact', selected: settings.get('precision') === 'compact' }, 'Compact (smallest downloads)'),
    el('option', { value: 'quality', selected: settings.get('precision') === 'quality' }, 'Quality (highest precision)'),
  );

  const lruSelect = el(
    'select',
    {
      class: 'select',
      onChange: () => settings.set({ maxLoaded: Number(lruSelect.value) }),
    },
    ...[1, 2, 3, 5].map((n) => el('option', { value: n, selected: Number(settings.get('maxLoaded')) === n }, `${n} model${n > 1 ? 's' : ''} in memory`)),
  );

  const settingsCard = el(
    'div',
    { class: 'card settings-card' },
    el(
      'div',
      { class: 'result-header' },
      el('h3', {}, 'Inference Settings'),
      el('button', {
        type: 'button', class: 'btn btn-ghost btn-sm',
        onClick: async () => { await ai.unloadAll(); toast('All loaded models evicted from memory', 'info'); },
      }, 'Unload all from RAM/VRAM'),
    ),
    el(
      'div',
      { class: 'settings-grid' },
      el('div', { class: 'field' }, el('label', {}, 'Execution backend'), deviceSelect),
      el('div', { class: 'field' }, el('label', {}, 'Quantization profile'), precSelect),
      el('div', { class: 'field' }, el('label', {}, 'Memory limit (LRU)'), lruSelect),
    ),
  );

  // ── 3. Model Catalog & Browser Cache Manager ──────────────────────────────
  const catalogBody = el('tbody');
  const refreshCacheBtn = el(
    'button',
    { type: 'button', class: 'btn btn-ghost btn-sm', onClick: checkCaches },
    el('span', { html: icons.refresh('icon-sm') }),
    'Check cache',
  );

  function renderCatalog() {
    catalogBody.innerHTML = '';
    for (const m of visibleModels) {
      const st = ai.status(m.key);
      const dev = st.device && st.status === 'ready' ? st.device : ai.plannedDevice(m.key);
      const cached = cachedMap[m.key];

      let statusEl;
      if (st.status === 'loading') {
        statusEl = el('span', { class: 'pill pill-info mono' }, `Loading ${Math.round(st.progress || 0)}%`);
      } else if (st.status === 'ready') {
        statusEl = el('span', { class: `pill ${st.device === 'webgpu' ? 'pill-gpu' : 'pill-wasm'} mono` }, `Loaded · ${st.device.toUpperCase()} (${fmtDtype(st.dtype)})`);
      } else if (cached) {
        statusEl = el('span', { class: 'pill pill-gpu-dim' }, 'Cached offline');
      } else {
        statusEl = el('span', { class: 'pill pill-neutral' }, 'Not downloaded');
      }

      const actions = el('div', { class: 'table-actions' });
      if (st.status === 'ready') {
        actions.append(el('button', { type: 'button', class: 'btn btn-ghost btn-xs', onClick: () => ai.unload(m.key) }, 'Unload'));
      } else {
        actions.append(
          el('button', {
            type: 'button', class: 'btn btn-secondary btn-xs', disabled: st.status === 'loading',
            onClick: async () => {
              try {
                await ai.load(m.key);
                cachedMap[m.key] = true;
                renderCatalog();
              } catch (err) {
                toast(err.message, 'error');
              }
            },
          }, st.status === 'loading' ? 'Loading…' : cached ? 'Load' : 'Download'),
        );
      }

      if (cached || st.status === 'ready') {
        actions.append(
          el('button', {
            type: 'button', class: 'btn btn-ghost btn-xs', title: 'Delete cached weights from browser storage',
            onClick: async () => {
              await ai.clearCache(m.key);
              cachedMap[m.key] = false;
              renderCatalog();
              toast(`Cleared cache for ${m.name}`, 'info');
            },
          }, el('span', { html: icons.trash('icon-xs') })),
        );
      }

      catalogBody.append(
        el(
          'tr',
          {},
          el('td', {}, el('div', { class: 'model-cell-name' }, m.name), el('div', { class: 'model-cell-id mono' }, m.id)),
          el('td', {}, el('span', { class: 'pill pill-neutral' }, TASK_LABELS[m.task] || m.task)),
          el('td', { class: 'mono' }, m.size[dev] || m.size.wasm),
          el('td', {}, statusEl),
          el('td', {}, actions),
        ),
      );
    }
  }

  async function checkCaches() {
    refreshCacheBtn.disabled = true;
    try {
      cachedMap = await ai.isCached(visibleModels.map((m) => m.key));
      renderCatalog();
    } catch { /* ignore */ }
    refreshCacheBtn.disabled = false;
  }

  const catalogCard = el(
    'div',
    { class: 'card' },
    el('div', { class: 'result-header' }, el('h3', {}, 'On-Device Model Registry'), refreshCacheBtn),
    el(
      'div',
      { class: 'table-wrap' },
      el(
        'table',
        { class: 'data-table' },
        el('thead', {}, el('tr', {}, el('th', {}, 'Model'), el('th', {}, 'Task'), el('th', {}, 'Est. Size'), el('th', {}, 'Status'), el('th', {}, 'Actions'))),
        catalogBody,
      ),
    ),
  );

  // ── 4. Zero-Upload Privacy Ledger ─────────────────────────────────────────
  const netStats = el('div', { class: 'privacy-stats' });
  const netList = el('div', { class: 'net-log mono' });

  function renderNet() {
    const n = ai.net;
    netStats.innerHTML = '';
    netStats.append(
      el('span', { class: 'pill pill-gpu mono' }, `0 B uploaded`),
      el('span', { class: 'pill pill-neutral mono' }, `${fmtBytes(n.downloaded)} weights fetched`),
      el('span', { class: 'pill pill-neutral mono' }, `${n.requests} GET request${n.requests === 1 ? '' : 's'}`),
    );
    netList.innerHTML = '';
    if (!n.log.length) {
      netList.append(el('div', { class: 'muted' }, 'No network requests yet. Model weights are fetched directly from Hugging Face Hub on first use and cached locally.'));
      return;
    }
    for (const item of n.log.slice(0, 40)) {
      const shortUrl = item.url.replace('https://huggingface.co/', 'hf://');
      netList.append(
        el(
          'div',
          { class: 'net-row' },
          el('span', { class: 'net-method' }, item.method),
          el('span', { class: 'net-status' }, String(item.status)),
          el('span', { class: 'net-url', title: item.url }, shortUrl),
          el('span', { class: 'net-meta' }, `${item.bytes ? fmtBytes(item.bytes) : 'cached'} · ${fmtMs(item.ms)}`),
        ),
      );
    }
  }

  const privacyCard = el(
    'div',
    { class: 'card' },
    el(
      'div',
      { class: 'result-header' },
      el('div', { class: 'privacy-title' }, el('span', { html: icons.shield('icon-sm') }), el('h3', {}, 'Zero-Upload Privacy Ledger')),
      netStats,
    ),
    el('p', { class: 'muted' }, 'Every fetch made by the AI worker is audited below. User prompts, images, audio, and documents never leave your browser.'),
    netList,
  );

  const offEnv = ai.on('env', renderHardware);
  const offModel = ai.on('model', renderCatalog);
  const offNet = ai.on('net', renderNet);
  const offSet = ai.on('settings', renderCatalog);

  renderHardware();
  renderCatalog();
  renderNet();
  checkCaches();

  return {
    el: el('div', { class: 'tool-shell' }, hwGrid, settingsCard, catalogCard, privacyCard),
    destroy: () => { offEnv(); offModel(); offNet(); offSet(); },
  };
}
