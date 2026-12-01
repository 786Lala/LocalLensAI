// Client-side image, canvas, depth colormap, and 16 kHz audio utilities.
import { el } from './utils.js';

export const BOX_COLORS = [
  '#38bdf8', '#a855f7', '#22c55e', '#f59e0b', '#f43f5e',
  '#14b8a6', '#ec4899', '#eab308', '#6366f1', '#fb923c',
];

export function colorForLabel(label) {
  let h = 0;
  for (let i = 0; i < label.length; i++) h = (h * 31 + label.charCodeAt(i)) >>> 0;
  return BOX_COLORS[h % BOX_COLORS.length];
}

export async function blobToBitmap(blob) {
  return createImageBitmap(blob);
}

/** Draw image + bounding boxes (percentage coords 0..1) on a canvas. */
export function drawDetections(canvas, bitmap, detections, highlightIdx = -1) {
  const ctx = canvas.getContext('2d');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  ctx.drawImage(bitmap, 0, 0);

  const scale = Math.max(1, Math.min(bitmap.width, bitmap.height) / 520);
  const lineW = Math.round(2.5 * scale);
  const fontSize = Math.round(13 * scale);
  ctx.font = `600 ${fontSize}px Inter, system-ui, sans-serif`;
  ctx.textBaseline = 'top';

  detections.forEach((d, idx) => {
    const color = colorForLabel(d.label);
    const { xmin, ymin, xmax, ymax } = d.box;
    const x = xmin * bitmap.width;
    const y = ymin * bitmap.height;
    const w = (xmax - xmin) * bitmap.width;
    const h = (ymax - ymin) * bitmap.height;
    const active = idx === highlightIdx;

    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = active ? lineW * 1.8 : lineW;
    ctx.fillStyle = active ? `${color}30` : `${color}14`;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);

    const text = `${d.label} ${Math.round(d.score * 100)}%`;
    const padX = Math.round(6 * scale);
    const padY = Math.round(3 * scale);
    const tw = ctx.measureText(text).width + padX * 2;
    const th = fontSize + padY * 2;
    const ly = y - th >= 0 ? y - th : y;

    ctx.fillStyle = color;
    ctx.fillRect(x, ly, tw, th);
    ctx.fillStyle = '#090d16';
    ctx.fillText(text, x + padX, ly + padY);
    ctx.restore();
  });
}

// ── Depth colormaps (256-entry RGB LUTs) ────────────────────────────────────
function buildLut(stops) {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let s = 0;
    while (s < stops.length - 2 && t > stops[s + 1][0]) s++;
    const [t0, r0, g0, b0] = stops[s];
    const [t1, r1, g1, b1] = stops[s + 1];
    const f = t1 === t0 ? 0 : (t - t0) / (t1 - t0);
    lut[i * 3] = Math.round(r0 + (r1 - r0) * f);
    lut[i * 3 + 1] = Math.round(g0 + (g1 - g0) * f);
    lut[i * 3 + 2] = Math.round(b0 + (b1 - b0) * f);
  }
  return lut;
}

const LUTS = {
  inferno: buildLut([
    [0.0, 0, 0, 4], [0.25, 87, 16, 110], [0.5, 188, 55, 84],
    [0.75, 249, 142, 9], [1.0, 252, 255, 164],
  ]),
  viridis: buildLut([
    [0.0, 68, 1, 84], [0.25, 59, 82, 139], [0.5, 33, 145, 140],
    [0.75, 94, 201, 98], [1.0, 253, 231, 37],
  ]),
  turbo: buildLut([
    [0.0, 48, 18, 59], [0.25, 40, 188, 235], [0.5, 164, 252, 60],
    [0.75, 251, 126, 33], [1.0, 122, 4, 3],
  ]),
  grayscale: buildLut([[0, 0, 0, 0], [1, 255, 255, 255]]),
};

export function renderDepthToCanvas(canvas, depthData, width, height, channels = 1, palette = 'inferno', invert = false) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const out = img.data;
  const lut = LUTS[palette] || LUTS.inferno;
  const n = width * height;
  for (let i = 0; i < n; i++) {
    let v = depthData[i * channels];
    if (invert) v = 255 - v;
    const o = i * 4;
    const l = v * 3;
    out[o] = lut[l];
    out[o + 1] = lut[l + 1];
    out[o + 2] = lut[l + 2];
    out[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Interactive before/after split comparison slider. */
export function createCompareSlider(beforeEl, afterEl, { beforeLabel = 'Original', afterLabel = 'Result' } = {}) {
  const wrap = el('div', { class: 'compare-wrap' });
  const afterLayer = el('div', { class: 'compare-layer compare-after' }, afterEl);
  const beforeLayer = el('div', { class: 'compare-layer compare-before' }, beforeEl);
  const divider = el('div', { class: 'compare-divider' }, el('div', { class: 'compare-knob', html: '↔' }));
  const range = el('input', {
    type: 'range', min: 0, max: 100, value: 50,
    class: 'compare-range', 'aria-label': 'Before and after split position',
  });
  const update = () => {
    const p = Number(range.value);
    beforeLayer.style.clipPath = `inset(0 ${100 - p}% 0 0)`;
    divider.style.left = `${p}%`;
  };
  range.addEventListener('input', update);
  update();

  wrap.append(
    afterLayer,
    beforeLayer,
    el('span', { class: 'compare-tag compare-tag-l' }, beforeLabel),
    el('span', { class: 'compare-tag compare-tag-r' }, afterLabel),
    divider,
    range,
  );
  return wrap;
}

// ── Audio decoding to 16 kHz mono Float32Array (for Whisper) ────────────────
export async function decodeAudioTo16k(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  const ctx = new AudioCtx();
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer);
  } finally {
    ctx.close().catch(() => {});
  }
  const targetRate = 16000;
  const frames = Math.max(1, Math.ceil(decoded.duration * targetRate));
  const offline = new OfflineAudioContext(1, frames, targetRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

/** Draw static waveform of a Float32Array onto a canvas. */
export function drawWaveform(canvas, samples, color = '#38bdf8') {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!samples?.length) return;
  const step = Math.max(1, Math.floor(samples.length / w));
  const mid = h / 2;
  ctx.fillStyle = color;
  for (let x = 0; x < w; x += 2) {
    let min = 1;
    let max = -1;
    const start = x * step;
    for (let j = 0; j < step && start + j < samples.length; j++) {
      const v = samples[start + j];
      if (v < min) min = v;
      if (v > max) max = v;
    }
    const barH = Math.max(2, (max - min) * mid * 0.9);
    ctx.fillRect(x, mid - barH / 2, 1.5, barH);
  }
}
