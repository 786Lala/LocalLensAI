// Shared UI, formatting, markdown, and math helpers.

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function fmtBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = bytes;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function fmtMs(ms) {
  if (ms == null) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function fmtTime(sec) {
  if (sec == null || Number.isNaN(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function fmtDtype(dtype) {
  if (!dtype) return 'auto';
  if (typeof dtype === 'string') return dtype;
  return Object.values(dtype).join('/');
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in node && k !== 'list') node[k] = v;
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    node.append(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

export async function copyText(text, label = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
    toast(label, 'success');
  } catch {
    toast('Clipboard permission denied', 'error');
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

// ── Toast notifications ─────────────────────────────────────────────────────
let toastRoot = null;
export function toast(message, level = 'info', duration = 3600) {
  if (!toastRoot) {
    toastRoot = document.getElementById('toast-root');
    if (!toastRoot) {
      toastRoot = el('div', { id: 'toast-root', class: 'toast-root', 'aria-live': 'polite' });
      document.body.append(toastRoot);
    }
  }
  const item = el('div', { class: `toast toast-${level}` }, message);
  toastRoot.append(item);
  requestAnimationFrame(() => item.classList.add('show'));
  setTimeout(() => {
    item.classList.remove('show');
    setTimeout(() => item.remove(), 250);
  }, duration);
}

// ── Safe lightweight Markdown renderer (supports Qwen3 <think> blocks) ──────
export function renderMarkdown(raw) {
  if (!raw) return '';
  let text = String(raw);

  // Extract <think>...</think> blocks (including in-progress unclosed <think>)
  const thinks = [];
  text = text.replace(/<think>([\s\S]*?)(<\/think>|$)/g, (_, body, end) => {
    const idx = thinks.length;
    const open = end === '' ? ' open' : '';
    const title = end === '' ? 'Thinking…' : 'Thought process';
    thinks.push(
      `<details class="think-block"${open}><summary>${title}</summary><div class="think-body">${escapeHtml(body.trim()).replace(/\n/g, '<br>')}</div></details>`,
    );
    return `\u0000THINK${idx}\u0000`;
  });

  // Extract fenced code blocks
  const codes = [];
  text = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, lang, code) => {
    const idx = codes.length;
    const langTag = lang ? `<span class="code-lang">${escapeHtml(lang)}</span>` : '';
    codes.push(`<pre class="md-pre">${langTag}<code>${escapeHtml(code.replace(/\n$/, ''))}</code></pre>`);
    return `\u0000CODE${idx}\u0000`;
  });

  let html = escapeHtml(text);

  // Inline code
  html = html.replace(/`([^`\n]+)`/g, '<code class="md-inline">$1</code>');
  // Bold & italic
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
  // Headings
  html = html.replace(/^### (.+)$/gm, '<h4>$1</h4>');
  html = html.replace(/^## (.+)$/gm, '<h3>$1</h3>');
  html = html.replace(/^# (.+)$/gm, '<h2>$1</h2>');

  // Paragraphs & lists
  const blocks = html.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  html = blocks
    .map((block) => {
      if (/^\u0000(CODE|THINK)\d+\u0000$/.test(block)) return block;
      if (/^<h[234]>/.test(block)) return block;
      const lines = block.split('\n');
      if (lines.every((l) => /^[-*•]\s+/.test(l))) {
        return `<ul>${lines.map((l) => `<li>${l.replace(/^[-*•]\s+/, '')}</li>`).join('')}</ul>`;
      }
      if (lines.every((l) => /^\d+\.\s+/.test(l))) {
        return `<ol>${lines.map((l) => `<li>${l.replace(/^\d+\.\s+/, '')}</li>`).join('')}</ol>`;
      }
      return `<p>${lines.join('<br>')}</p>`;
    })
    .join('');

  html = html.replace(/\u0000CODE(\d+)\u0000/g, (_, i) => codes[Number(i)]);
  html = html.replace(/\u0000THINK(\d+)\u0000/g, (_, i) => thinks[Number(i)]);
  return html;
}

// ── Cosine similarity for normalized Float32Array slices ────────────────────
export function dotProduct(a, aOff, b, bOff, len) {
  let sum = 0;
  for (let i = 0; i < len; i++) sum += a[aOff + i] * b[bOff + i];
  return sum;
}
