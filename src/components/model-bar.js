// Reusable model selector + live download progress + device/dtype status bar.
import { ai } from '../lib/ai-client.js';
import { MODELS } from '../lib/models.js';
import { settings } from '../lib/store.js';
import { el, fmtBytes, fmtDtype, fmtMs } from '../lib/utils.js';

export function createModelBar({ toolId, modelKeys, onChange, extraControls = [] }) {
  let activeKey = settings.modelFor(toolId, modelKeys[0]);
  if (!modelKeys.includes(activeKey)) activeKey = modelKeys[0];

  const select = el(
    'select',
    {
      class: 'select model-select',
      'aria-label': 'Select AI model',
      onChange: () => {
        activeKey = select.value;
        settings.setModelFor(toolId, activeKey);
        renderStatus();
        onChange?.(activeKey);
      },
    },
    modelKeys.map((k) => {
      const m = MODELS[k];
      const dev = ai.plannedDevice(k);
      return el('option', { value: k, selected: k === activeKey }, `${m.name} (${m.size[dev] || m.size.wasm})`);
    }),
  );

  const blurb = el('span', { class: 'model-blurb' });
  const badge = el('span', { class: 'pill' });
  const actionBtn = el('button', {
    class: 'btn btn-ghost btn-sm',
    type: 'button',
    onClick: async () => {
      const st = ai.status(activeKey);
      if (st.status === 'ready') {
        await ai.unload(activeKey);
      } else if (st.status !== 'loading') {
        actionBtn.disabled = true;
        try { await ai.load(activeKey); } catch { /* shown in status */ }
        actionBtn.disabled = false;
      }
    },
  });

  const progressWrap = el('div', { class: 'progress-wrap hidden' });
  const progressBar = el('div', { class: 'progress-fill' });
  const progressLabel = el('span', { class: 'progress-label' });
  const progressPct = el('span', { class: 'progress-pct mono' });
  progressWrap.append(
    el('div', { class: 'progress-meta' }, progressLabel, progressPct),
    el('div', { class: 'progress-track' }, progressBar),
  );

  const root = el(
    'div',
    { class: 'model-bar card' },
    el(
      'div',
      { class: 'model-bar-row' },
      el('div', { class: 'model-bar-left' }, modelKeys.length > 1 ? select : el('strong', { class: 'model-single-name' }, MODELS[activeKey].name), blurb),
      el('div', { class: 'model-bar-right' }, ...extraControls, badge, actionBtn),
    ),
    progressWrap,
  );

  function renderStatus() {
    const m = MODELS[activeKey];
    const st = ai.status(activeKey);
    const dev = st.device && st.status === 'ready' ? st.device : ai.plannedDevice(activeKey);
    blurb.textContent = m.blurb;

    if (st.status === 'loading') {
      const pct = Math.max(0, Math.min(100, Math.round(st.progress || 0)));
      badge.className = 'pill pill-info';
      badge.textContent = `Loading · ${st.device === 'webgpu' ? 'WebGPU' : 'WASM'}`;
      actionBtn.textContent = 'Loading…';
      actionBtn.disabled = true;
      progressWrap.classList.remove('hidden');
      progressBar.style.width = `${pct}%`;
      const bytesInfo = st.total ? `${fmtBytes(st.loaded)} / ${fmtBytes(st.total)}` : 'Initializing runtime…';
      progressLabel.textContent = `Fetching ${m.id} (${fmtDtype(st.dtype)}) — ${bytesInfo}`;
      progressPct.textContent = `${pct}%`;
    } else if (st.status === 'ready') {
      const isGpu = st.device === 'webgpu';
      badge.className = `pill ${isGpu ? 'pill-gpu' : 'pill-wasm'}`;
      badge.textContent = `${isGpu ? 'WebGPU' : 'WASM'} · ${fmtDtype(st.dtype)} · ${fmtMs(st.loadMs)}`;
      actionBtn.textContent = 'Unload';
      actionBtn.disabled = false;
      progressWrap.classList.add('hidden');
    } else if (st.status === 'error') {
      badge.className = 'pill pill-err';
      badge.textContent = 'Load failed';
      actionBtn.textContent = 'Retry';
      actionBtn.disabled = false;
      progressWrap.classList.add('hidden');
    } else {
      badge.className = `pill ${dev === 'webgpu' ? 'pill-gpu-dim' : 'pill-wasm-dim'}`;
      badge.textContent = `${dev === 'webgpu' ? 'WebGPU ready' : 'WASM ready'} · ${m.size[dev] || m.size.wasm}`;
      actionBtn.textContent = 'Preload';
      actionBtn.disabled = false;
      progressWrap.classList.add('hidden');
    }
  }

  const offModel = ai.on('model', (ev) => {
    if (ev.key === activeKey) renderStatus();
  });
  const offEnv = ai.on('env', renderStatus);
  const offSet = ai.on('settings', renderStatus);

  renderStatus();

  return {
    el: root,
    getKey: () => activeKey,
    setKey: (k) => {
      if (!MODELS[k]) return;
      activeKey = k;
      if (modelKeys.includes(k)) select.value = k;
      renderStatus();
    },
    destroy: () => { offModel(); offEnv(); offSet(); },
  };
}
