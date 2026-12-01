// LocalLens AI Studio — application shell & router
import './styles.css';
import { ai } from './lib/ai-client.js';
import { icons } from './lib/icons.js';
import { settings } from './lib/store.js';
import { el, toast } from './lib/utils.js';
import { mountAudio } from './tools/audio.js';
import { mountChat } from './tools/chat.js';
import { mountModelsHub } from './tools/models-hub.js';
import { mountText } from './tools/text.js';
import { mountVision } from './tools/vision.js';

const SECTIONS = [
  { id: 'chat', label: 'Local Chat', desc: 'Streaming on-device LLMs', icon: icons.chat, mount: mountChat },
  { id: 'vision', label: 'Vision Lab', desc: 'Detection, matting, depth, CLIP', icon: icons.vision, mount: mountVision },
  { id: 'audio', label: 'Audio Studio', desc: 'Whisper STT & Supertonic TTS', icon: icons.audio, mount: mountAudio },
  { id: 'text', label: 'Text & NLP', desc: 'Sentiment, NER, translate, RAG', icon: icons.text, mount: mountText },
  { id: 'models', label: 'Models & Privacy', desc: 'WebGPU, cache & network ledger', icon: icons.models, mount: mountModelsHub },
];

let activeId = null;
let activeView = null;
let mobileOpen = false;

// Theme setup
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme === 'light' ? 'light' : 'dark';
}
applyTheme(settings.get('theme'));

// Header hardware & privacy pills
const hwPill = el('button', {
  type: 'button',
  class: 'pill pill-neutral hw-pill',
  title: 'Inspect hardware acceleration & runtime settings',
  onClick: () => navigate('models'),
}, 'Detecting WebGPU…');

const privacyPill = el('button', {
  type: 'button',
  class: 'pill pill-gpu privacy-pill',
  title: 'Zero uploads — inspect network ledger',
  onClick: () => navigate('models'),
}, el('span', { html: icons.shield('icon-xs') }), '0 B Uploaded');

const themeBtn = el('button', {
  type: 'button',
  class: 'icon-btn',
  title: 'Toggle light/dark theme',
  'aria-label': 'Toggle theme',
  onClick: () => {
    const next = settings.get('theme') === 'light' ? 'dark' : 'light';
    settings.set({ theme: next });
    applyTheme(next);
    syncThemeIcon();
  },
});
function syncThemeIcon() {
  themeBtn.innerHTML = settings.get('theme') === 'light' ? icons.moon('icon-sm') : icons.sun('icon-sm');
}
syncThemeIcon();

// Navigation sidebar
const navButtons = new Map();
const navList = el(
  'nav',
  { class: 'sidebar-nav', 'aria-label': 'Studio sections' },
  ...SECTIONS.map((s) => {
    const btn = el(
      'button',
      {
        type: 'button',
        class: 'nav-item',
        onClick: () => { navigate(s.id); setMobileNav(false); },
      },
      el('span', { class: 'nav-icon', html: s.icon() }),
      el('span', { class: 'nav-copy' }, el('span', { class: 'nav-label' }, s.label), el('span', { class: 'nav-desc' }, s.desc)),
    );
    navButtons.set(s.id, btn);
    return btn;
  }),
);

const sidebarFoot = el(
  'div',
  { class: 'sidebar-foot' },
  el('div', { class: 'foot-badge' }, el('span', { html: icons.shield('icon-sm') }), el('span', {}, '100% Client-Side')),
  el('p', { class: 'foot-note' }, 'Powered by Transformers.js v4. Zero servers, zero API keys, zero data uploads.'),
);

const sidebar = el(
  'aside',
  { class: 'sidebar' },
  el(
    'div',
    { class: 'brand' },
    el('div', { class: 'brand-mark', html: icons.lens() }),
    el('div', { class: 'brand-copy' }, el('span', { class: 'brand-name' }, 'LocalLens'), el('span', { class: 'brand-sub' }, 'AI Studio')),
    el('button', { type: 'button', class: 'icon-btn mobile-only', 'aria-label': 'Close menu', onClick: () => setMobileNav(false) }, el('span', { html: icons.x('icon-sm') })),
  ),
  navList,
  sidebarFoot,
);

const backdrop = el('div', { class: 'sidebar-backdrop', onClick: () => setMobileNav(false) });

function setMobileNav(open) {
  mobileOpen = open;
  sidebar.classList.toggle('open', open);
  backdrop.classList.toggle('open', open);
}

const pageTitle = el('h1', { class: 'topbar-title' }, 'Local Chat');
const topbar = el(
  'header',
  { class: 'topbar' },
  el(
    'div',
    { class: 'topbar-left' },
    el('button', { type: 'button', class: 'icon-btn mobile-only', 'aria-label': 'Open menu', onClick: () => setMobileNav(!mobileOpen) }, el('span', { html: icons.menu('icon-sm') })),
    pageTitle,
  ),
  el('div', { class: 'topbar-right' }, hwPill, privacyPill, themeBtn),
);

const workspace = el('main', { class: 'workspace' });
const shell = el('div', { class: 'app-shell' }, backdrop, sidebar, el('div', { class: 'app-main' }, topbar, workspace));
document.getElementById('app').replaceChildren(shell);

function navigate(id, pushHash = true) {
  const sec = SECTIONS.find((s) => s.id === id) || SECTIONS[0];
  if (activeId === sec.id) return;
  activeView?.destroy?.();
  activeId = sec.id;
  pageTitle.textContent = sec.label;
  navButtons.forEach((btn, key) => btn.classList.toggle('active', key === sec.id));

  workspace.innerHTML = '';
  activeView = sec.mount();
  workspace.append(activeView.el);
  workspace.scrollTop = 0;

  if (pushHash && location.hash !== `#${sec.id}`) {
    history.replaceState(null, '', `#${sec.id}`);
  }
}

// Worker environment & notices
ai.on('env', (env) => {
  const gpu = env.gpu?.available;
  const pref = settings.get('device');
  const usingGpu = gpu && pref !== 'wasm';
  hwPill.className = `pill hw-pill ${usingGpu ? 'pill-gpu' : 'pill-wasm'}`;
  hwPill.innerHTML = `${icons.gpu('icon-xs')} ${usingGpu ? 'WebGPU' : 'WASM'} · v${env.version}`;
});

ai.on('settings', () => {
  if (!ai.env) return;
  const usingGpu = ai.env.gpu?.available && settings.get('device') !== 'wasm';
  hwPill.className = `pill hw-pill ${usingGpu ? 'pill-gpu' : 'pill-wasm'}`;
  hwPill.innerHTML = `${icons.gpu('icon-xs')} ${usingGpu ? 'WebGPU' : 'WASM'} · v${ai.env.version}`;
});

ai.on('notice', (n) => toast(n.message, n.level || 'info', 5200));

window.addEventListener('hashchange', () => {
  const id = location.hash.replace(/^#/, '');
  if (id) navigate(id, false);
});

// Boot
const initial = location.hash.replace(/^#/, '') || 'chat';
navigate(initial, false);
ai.init().catch((err) => toast(`Runtime initialization failed: ${err.message}`, 'error'));
