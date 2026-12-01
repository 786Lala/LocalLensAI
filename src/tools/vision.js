// Vision Lab — Object Detection, Background Removal, Depth Estimation, Captioning,
// Image Classification, and Zero-Shot CLIP Classification.
import { createImageInput } from '../components/media-drop.js';
import { createModelBar } from '../components/model-bar.js';
import { ai } from '../lib/ai-client.js';
import { icons } from '../lib/icons.js';
import {
  blobToBitmap,
  colorForLabel,
  createCompareSlider,
  drawDetections,
  renderDepthToCanvas,
} from '../lib/media.js';
import { TOOL_MODELS } from '../lib/models.js';
import { copyText, downloadBlob, downloadText, el, fmtMs, toast } from '../lib/utils.js';

const SUBTOOLS = [
  { id: 'detect', label: 'Object Detection', models: TOOL_MODELS.detect },
  { id: 'background', label: 'Background Removal', models: TOOL_MODELS.background },
  { id: 'depth', label: 'Depth Estimation', models: TOOL_MODELS.depth },
  { id: 'caption', label: 'Captioning', models: TOOL_MODELS.caption },
  { id: 'classify', label: 'Classification', models: TOOL_MODELS.classify },
  { id: 'zeroshot', label: 'Zero-Shot (CLIP)', models: TOOL_MODELS.zeroshot },
];

export function mountVision() {
  let activeSub = SUBTOOLS[0].id;
  let currentImage = null; // { blob, name, url, bitmap }
  let running = false;
  let modelBar = null;

  // State per subtool
  let lastDepth = null; // { data, width, height, channels }
  let lastDetections = [];
  let bgBackdrop = 'checker';

  const tabBar = el(
    'div',
    { class: 'subtabs', role: 'tablist' },
    ...SUBTOOLS.map((t) =>
      el(
        'button',
        {
          type: 'button',
          role: 'tab',
          class: `subtab ${t.id === activeSub ? 'active' : ''}`,
          dataset: { sub: t.id },
          onClick: () => selectSub(t.id),
        },
        t.label,
      ),
    ),
  );

  const modelSlot = el('div');
  const controlsSlot = el('div', { class: 'vision-controls' });
  const stageSlot = el('div', { class: 'vision-stage card' });
  const resultsSlot = el('div', { class: 'vision-results' });

  // Subtool-specific inputs
  const threshVal = el('span', { class: 'mono' }, '0.50');
  const threshRange = el('input', {
    type: 'range', min: 0.1, max: 0.95, step: 0.05, value: 0.5,
    onInput: () => { threshVal.textContent = Number(threshRange.value).toFixed(2); },
  });

  const clipLabelsInput = el('input', {
    type: 'text',
    class: 'input',
    value: 'cat, dog, person, car, city street, wildlife, portrait, food',
    placeholder: 'Comma-separated labels…',
  });

  const depthPalette = el(
    'select',
    { class: 'select', onChange: rerenderDepth },
    ...['inferno', 'viridis', 'turbo', 'grayscale'].map((p) => el('option', { value: p }, p[0].toUpperCase() + p.slice(1))),
  );
  const depthInvert = el('input', { type: 'checkbox', onChange: rerenderDepth });

  const runBtn = el(
    'button',
    { type: 'button', class: 'btn btn-primary', disabled: true, onClick: runInference },
    el('span', { html: icons.sparkles('icon-sm') }),
    'Run analysis',
  );

  const imageInput = createImageInput({
    onImage: async (img) => {
      if (currentImage?.url) URL.revokeObjectURL(currentImage.url);
      if (currentImage?.bitmap) currentImage.bitmap.close?.();
      try {
        const bitmap = await blobToBitmap(img.blob);
        currentImage = { ...img, bitmap };
        runBtn.disabled = false;
        renderPreview();
      } catch (err) {
        toast(`Could not decode image: ${err.message}`, 'error');
      }
    },
  });

  function selectSub(id) {
    activeSub = id;
    tabBar.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.sub === id));
    modelBar?.destroy();
    const def = SUBTOOLS.find((t) => t.id === id);
    modelBar = createModelBar({ toolId: `vision:${id}`, modelKeys: def.models });
    modelSlot.innerHTML = '';
    modelSlot.append(modelBar.el);
    renderControls();
    resultsSlot.innerHTML = '';
    renderPreview();
  }

  function renderControls() {
    controlsSlot.innerHTML = '';
    const extra = [];
    if (activeSub === 'detect') {
      extra.push(el('div', { class: 'inline-field' }, el('label', {}, 'Confidence ', threshVal), threshRange));
    } else if (activeSub === 'zeroshot') {
      extra.push(el('div', { class: 'inline-field grow' }, el('label', {}, 'Candidate labels'), clipLabelsInput));
    } else if (activeSub === 'depth') {
      extra.push(
        el('div', { class: 'inline-field' }, el('label', {}, 'Colormap'), depthPalette),
        el('label', { class: 'toggle-chip' }, depthInvert, el('span', {}, 'Invert')),
      );
    }
    const labels = {
      detect: 'Detect objects',
      background: 'Remove background',
      depth: 'Estimate depth',
      caption: 'Generate caption',
      classify: 'Classify image',
      zeroshot: 'Score labels',
    };
    runBtn.innerHTML = `${icons.sparkles('icon-sm')} ${labels[activeSub]}`;
    runBtn.disabled = !currentImage || running;
    controlsSlot.append(...extra, runBtn);
  }

  function renderPreview() {
    stageSlot.innerHTML = '';
    if (!currentImage) {
      stageSlot.append(
        el('div', { class: 'stage-empty' }, el('p', {}, 'Select or drop an image above to preview and run vision models locally.')),
      );
      return;
    }
    const img = el('img', { src: currentImage.url, alt: currentImage.name, class: 'stage-img' });
    stageSlot.append(
      img,
      el('div', { class: 'stage-caption mono' }, `${currentImage.name} · ${currentImage.bitmap.width}×${currentImage.bitmap.height}`),
    );
  }

  let depthCanvasRef = null;
  function rerenderDepth() {
    if (!lastDepth || !depthCanvasRef) return;
    renderDepthToCanvas(depthCanvasRef, lastDepth.data, lastDepth.width, lastDepth.height, lastDepth.channels, depthPalette.value, depthInvert.checked);
  }

  async function runInference() {
    if (!currentImage || running) return;
    running = true;
    runBtn.disabled = true;
    const prevHtml = runBtn.innerHTML;
    runBtn.textContent = 'Running…';
    resultsSlot.innerHTML = '';

    const key = modelBar.getKey();
    try {
      if (activeSub === 'detect') {
        const res = await ai.run(key, { image: currentImage.blob }, { threshold: Number(threshRange.value) });
        lastDetections = res.detections || [];
        const canvas = el('canvas', { class: 'stage-canvas' });
        drawDetections(canvas, currentImage.bitmap, lastDetections);
        stageSlot.innerHTML = '';
        stageSlot.append(canvas);

        const header = el(
          'div',
          { class: 'result-header' },
          el('h4', {}, `${lastDetections.length} object${lastDetections.length === 1 ? '' : 's'} detected`),
          el(
            'div',
            { class: 'result-actions' },
            el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
            el('button', {
              type: 'button', class: 'btn btn-ghost btn-sm',
              onClick: () => downloadText(JSON.stringify(lastDetections, null, 2), 'detections.json', 'application/json'),
            }, el('span', { html: icons.download('icon-sm') }), 'JSON'),
            el('button', {
              type: 'button', class: 'btn btn-ghost btn-sm',
              onClick: () => canvas.toBlob((b) => b && downloadBlob(b, 'detections.png')),
            }, el('span', { html: icons.download('icon-sm') }), 'PNG'),
          ),
        );

        const list = el(
          'div',
          { class: 'det-list' },
          lastDetections.length
            ? lastDetections.map((d, idx) =>
                el(
                  'button',
                  {
                    type: 'button',
                    class: 'det-item',
                    onMouseenter: () => drawDetections(canvas, currentImage.bitmap, lastDetections, idx),
                    onMouseleave: () => drawDetections(canvas, currentImage.bitmap, lastDetections, -1),
                  },
                  el('span', { class: 'det-dot', style: { background: colorForLabel(d.label) } }),
                  el('span', { class: 'det-name' }, d.label),
                  el('span', { class: 'det-score mono' }, `${Math.round(d.score * 100)}%`),
                ),
              )
            : el('p', { class: 'muted' }, 'No objects above the current confidence threshold. Try lowering it.'),
        );
        resultsSlot.append(el('div', { class: 'card result-card' }, header, list));
      } else if (activeSub === 'background') {
        const res = await ai.run(key, { image: currentImage.blob });
        const cutoutUrl = URL.createObjectURL(res.blob);
        const beforeImg = el('img', { src: currentImage.url, alt: 'Original', class: 'compare-img' });
        const afterImg = el('img', { src: cutoutUrl, alt: 'Cutout', class: `compare-img bg-${bgBackdrop}` });
        const slider = createCompareSlider(beforeImg, afterImg, { beforeLabel: 'Original', afterLabel: 'Cutout' });
        stageSlot.innerHTML = '';
        stageSlot.append(slider);

        const bgButtons = ['checker', 'dark', 'light', 'green'].map((mode) =>
          el('button', {
            type: 'button',
            class: `chip ${mode === bgBackdrop ? 'active' : ''}`,
            onClick: (e) => {
              bgBackdrop = mode;
              afterImg.className = `compare-img bg-${mode}`;
              e.currentTarget.parentElement.querySelectorAll('.chip').forEach((c) => c.classList.remove('active'));
              e.currentTarget.classList.add('active');
            },
          }, mode[0].toUpperCase() + mode.slice(1)),
        );

        resultsSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el(
              'div',
              { class: 'result-header' },
              el('div', { class: 'chip-group' }, el('span', { class: 'muted' }, 'Preview backdrop:'), ...bgButtons),
              el(
                'div',
                { class: 'result-actions' },
                el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
                el('button', {
                  type: 'button', class: 'btn btn-primary btn-sm',
                  onClick: () => downloadBlob(res.blob, 'cutout.png'),
                }, el('span', { html: icons.download('icon-sm') }), 'Download transparent PNG'),
              ),
            ),
          ),
        );
      } else if (activeSub === 'depth') {
        const res = await ai.run(key, { image: currentImage.blob });
        lastDepth = res;
        const canvas = el('canvas', { class: 'compare-img' });
        depthCanvasRef = canvas;
        rerenderDepth();
        const beforeImg = el('img', { src: currentImage.url, alt: 'Original', class: 'compare-img' });
        const slider = createCompareSlider(beforeImg, canvas, { beforeLabel: 'Original', afterLabel: 'Depth map' });
        stageSlot.innerHTML = '';
        stageSlot.append(slider);

        resultsSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el(
              'div',
              { class: 'result-header' },
              el('span', { class: 'muted' }, 'Drag the divider to compare RGB vs predicted relative depth.'),
              el(
                'div',
                { class: 'result-actions' },
                el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
                el('button', {
                  type: 'button', class: 'btn btn-primary btn-sm',
                  onClick: () => canvas.toBlob((b) => b && downloadBlob(b, 'depth-map.png')),
                }, el('span', { html: icons.download('icon-sm') }), 'Download PNG'),
              ),
            ),
          ),
        );
      } else if (activeSub === 'caption') {
        const res = await ai.run(key, { image: currentImage.blob });
        const caption = res.text || '(no caption generated)';
        resultsSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el(
              'div',
              { class: 'result-header' },
              el('h4', {}, 'Generated Caption'),
              el(
                'div',
                { class: 'result-actions' },
                el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
                el('button', {
                  type: 'button', class: 'btn btn-ghost btn-sm',
                  onClick: () => copyText(caption, 'Caption copied'),
                }, el('span', { html: icons.copy('icon-sm') }), 'Copy'),
              ),
            ),
            el('p', { class: 'caption-output' }, `“${caption}”`),
          ),
        );
      } else if (activeSub === 'classify' || activeSub === 'zeroshot') {
        let res;
        if (activeSub === 'classify') {
          res = await ai.run(key, { image: currentImage.blob }, { top_k: 6 });
        } else {
          const labels = clipLabelsInput.value.split(',').map((s) => s.trim()).filter(Boolean);
          if (labels.length < 2) {
            toast('Enter at least 2 comma-separated labels', 'warn');
            return;
          }
          res = await ai.run(key, { image: currentImage.blob, labels });
        }
        const items = res.labels || [];
        resultsSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el(
              'div',
              { class: 'result-header' },
              el('h4', {}, activeSub === 'classify' ? 'Top ImageNet Predictions' : 'CLIP Label Scores'),
              el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
            ),
            el(
              'div',
              { class: 'score-bars' },
              ...items.map((item) => {
                const pct = Math.round(item.score * 1000) / 10;
                return el(
                  'div',
                  { class: 'score-row' },
                  el('div', { class: 'score-meta' }, el('span', {}, item.label), el('span', { class: 'mono' }, `${pct.toFixed(1)}%`)),
                  el('div', { class: 'score-track' }, el('div', { class: 'score-fill', style: { width: `${Math.min(100, pct)}%` } })),
                );
              }),
            ),
          ),
        );
      }
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      running = false;
      runBtn.innerHTML = prevHtml;
      runBtn.disabled = !currentImage;
    }
  }

  selectSub(activeSub);

  const root = el(
    'div',
    { class: 'tool-shell' },
    tabBar,
    modelSlot,
    imageInput.el,
    controlsSlot,
    stageSlot,
    resultsSlot,
  );

  return {
    el: root,
    destroy: () => {
      modelBar?.destroy();
      imageInput.destroy();
      if (currentImage?.url) URL.revokeObjectURL(currentImage.url);
      currentImage?.bitmap?.close?.();
    },
  };
}
