// Local Chat — streaming multi-turn LLM chat running 100% in the browser.
import { createModelBar } from '../components/model-bar.js';
import { ai } from '../lib/ai-client.js';
import { icons } from '../lib/icons.js';
import { MODELS, TOOL_MODELS } from '../lib/models.js';
import { CHAT_STARTERS } from '../lib/samples.js';
import { persist } from '../lib/store.js';
import { copyText, downloadText, el, fmtMs, renderMarkdown, toast } from '../lib/utils.js';

const DEFAULT_SYSTEM = 'You are LocalLens, a concise, helpful AI assistant running 100% locally in the user’s browser.';

export function mountChat() {
  const saved = persist.load('chat', {
    messages: [],
    system: DEFAULT_SYSTEM,
    temperature: 0.7,
    maxTokens: 512,
    thinking: false,
  });

  let messages = Array.isArray(saved.messages) ? saved.messages : [];
  let generating = false;
  let showParams = false;

  const save = () => persist.save('chat', {
    messages,
    system: sysInput.value,
    temperature: Number(tempRange.value),
    maxTokens: Number(maxRange.value),
    thinking: thinkCheck.checked,
  });

  // Model bar
  const thinkLabel = el('label', { class: 'toggle-chip', title: 'Enable Qwen3 chain-of-thought reasoning' });
  const thinkCheck = el('input', { type: 'checkbox', checked: !!saved.thinking, onChange: save });
  thinkLabel.append(thinkCheck, el('span', {}, 'Thinking'));

  const paramsBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-ghost btn-sm',
      title: 'Generation parameters',
      onClick: () => {
        showParams = !showParams;
        paramsDrawer.classList.toggle('hidden', !showParams);
        paramsBtn.classList.toggle('active', showParams);
      },
    },
    el('span', { html: icons.sliders('icon-sm') }),
    'Params',
  );

  const modelBar = createModelBar({
    toolId: 'chat',
    modelKeys: TOOL_MODELS.chat,
    extraControls: [thinkLabel, paramsBtn],
    onChange: syncThinkingToggle,
  });

  function syncThinkingToggle() {
    const m = MODELS[modelBar.getKey()];
    thinkLabel.classList.toggle('hidden', !m?.thinking);
  }
  syncThinkingToggle();

  // Parameters drawer
  const sysInput = el('textarea', {
    class: 'textarea', rows: 2, value: saved.system || DEFAULT_SYSTEM,
    placeholder: 'System prompt…', onInput: save,
  });
  const tempVal = el('span', { class: 'mono' }, String(saved.temperature ?? 0.7));
  const tempRange = el('input', {
    type: 'range', min: 0, max: 1.5, step: 0.05, value: saved.temperature ?? 0.7,
    onInput: () => { tempVal.textContent = tempRange.value; save(); },
  });
  const maxVal = el('span', { class: 'mono' }, String(saved.maxTokens ?? 512));
  const maxRange = el('input', {
    type: 'range', min: 64, max: 2048, step: 64, value: saved.maxTokens ?? 512,
    onInput: () => { maxVal.textContent = maxRange.value; save(); },
  });

  const paramsDrawer = el(
    'div',
    { class: 'card params-drawer hidden' },
    el(
      'div',
      { class: 'params-grid' },
      el('div', { class: 'field field-full' }, el('label', {}, 'System prompt'), sysInput),
      el('div', { class: 'field' }, el('label', {}, 'Temperature ', tempVal), tempRange),
      el('div', { class: 'field' }, el('label', {}, 'Max new tokens ', maxVal), maxRange),
    ),
  );

  // Thread container
  const thread = el('div', { class: 'chat-thread' });

  function renderThread() {
    thread.innerHTML = '';
    if (!messages.length) {
      thread.append(
        el(
          'div',
          { class: 'empty-state' },
          el('div', { class: 'empty-icon', html: icons.sparkles() }),
          el('h3', {}, 'Private Local Chat'),
          el('p', {}, 'Run modern open-weight LLMs directly on your GPU (WebGPU) or CPU (WASM). Conversations stay in your browser.'),
          el(
            'div',
            { class: 'starter-grid' },
            ...CHAT_STARTERS.map((prompt) =>
              el('button', { type: 'button', class: 'starter-card', onClick: () => send(prompt) }, prompt),
            ),
          ),
        ),
      );
      return;
    }

    messages.forEach((m) => {
      thread.append(buildBubble(m));
    });
    thread.scrollTop = thread.scrollHeight;
  }

  function buildBubble(m) {
    const content = el('div', {
      class: 'msg-content md',
      html: m.role === 'assistant' ? renderMarkdown(m.content || '…') : '',
    });
    if (m.role !== 'assistant') content.textContent = m.content;

    const metaParts = [];
    if (m.meta) {
      if (m.meta.tps) metaParts.push(`${m.meta.tps.toFixed(1)} tok/s`);
      if (m.meta.tokens) metaParts.push(`${m.meta.tokens} tokens`);
      if (m.meta.ttftMs != null) metaParts.push(`TTFT ${fmtMs(m.meta.ttftMs)}`);
      if (m.meta.device) metaParts.push(m.meta.device.toUpperCase());
    }

    const actions = el(
      'div',
      { class: 'msg-actions' },
      metaParts.length ? el('span', { class: 'msg-telemetry mono' }, metaParts.join(' · ')) : null,
      el(
        'button',
        {
          type: 'button', class: 'icon-btn', title: 'Copy message',
          onClick: () => copyText(m.content, 'Message copied'),
        },
        el('span', { html: icons.copy('icon-xs') }),
      ),
    );

    return el(
      'div',
      { class: `msg msg-${m.role}` },
      el('div', { class: 'msg-role' }, m.role === 'user' ? 'You' : MODELS[m.model]?.name || 'Assistant'),
      content,
      actions,
    );
  }

  // Composer
  const input = el('textarea', {
    class: 'chat-input',
    rows: 1,
    placeholder: 'Ask anything locally… (Enter to send, Shift+Enter for newline)',
    onKeydown: (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        send();
      }
    },
    onInput: () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(180, input.scrollHeight)}px`;
    },
  });

  const sendBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-primary',
      onClick: () => (generating ? ai.interrupt() : send()),
    },
    el('span', { html: icons.send('icon-sm') }),
    'Send',
  );

  function setGenerating(flag) {
    generating = flag;
    input.disabled = flag;
    if (flag) {
      sendBtn.className = 'btn btn-danger';
      sendBtn.innerHTML = `${icons.stop('icon-sm')} Stop`;
    } else {
      sendBtn.className = 'btn btn-primary';
      sendBtn.innerHTML = `${icons.send('icon-sm')} Send`;
    }
  }

  async function send(presetText) {
    if (generating) return;
    const text = (presetText ?? input.value).trim();
    if (!text) return;
    input.value = '';
    input.style.height = 'auto';

    const modelKey = modelBar.getKey();
    messages.push({ role: 'user', content: text });
    const assistantMsg = { role: 'assistant', content: '', model: modelKey, meta: null };
    messages.push(assistantMsg);
    renderThread();

    const bubble = thread.lastElementChild;
    const contentEl = bubble.querySelector('.msg-content');
    const telemetryEl = el('span', { class: 'msg-telemetry mono' }, 'Loading model…');
    bubble.querySelector('.msg-actions').prepend(telemetryEl);

    setGenerating(true);
    let streamed = '';
    let tokenCount = 0;
    let firstChunkAt = null;

    const payload = [];
    if (sysInput.value.trim()) payload.push({ role: 'system', content: sysInput.value.trim() });
    for (const m of messages.slice(0, -1)) payload.push({ role: m.role, content: m.content });

    try {
      const mSpec = MODELS[modelKey];
      const opts = {
        temperature: Number(tempRange.value),
        max_new_tokens: Number(maxRange.value),
      };
      if (mSpec.thinking) opts.thinking = thinkCheck.checked;

      const res = await ai.run(modelKey, { messages: payload }, opts, {
        onStream: ({ text: chunk }) => {
          if (!firstChunkAt) firstChunkAt = performance.now();
          streamed += chunk;
          tokenCount++;
          assistantMsg.content = streamed;
          contentEl.innerHTML = renderMarkdown(streamed);
          const secs = (performance.now() - firstChunkAt) / 1000;
          telemetryEl.textContent = secs > 0.1 ? `Streaming · ${(tokenCount / secs).toFixed(1)} tok/s` : 'Streaming…';
          thread.scrollTop = thread.scrollHeight;
        },
      });

      assistantMsg.content = res.text || streamed || '(empty response)';
      assistantMsg.meta = {
        tokens: res.tokens,
        tps: res.tps,
        ttftMs: res.ttftMs,
        device: res.meta?.device,
      };
      save();
      renderThread();
    } catch (err) {
      assistantMsg.content = `**Error:** ${err.message}`;
      renderThread();
      toast(err.message, 'error');
    } finally {
      setGenerating(false);
      input.focus();
    }
  }

  const footerBar = el(
    'div',
    { class: 'chat-toolbar' },
    el(
      'button',
      {
        type: 'button', class: 'btn btn-ghost btn-sm',
        onClick: () => {
          if (!messages.length) return;
          const md = messages.map((m) => `### ${m.role === 'user' ? 'User' : 'Assistant'}\n\n${m.content}`).join('\n\n---\n\n');
          downloadText(md, 'locallens-chat.md', 'text/markdown;charset=utf-8');
        },
      },
      el('span', { html: icons.download('icon-sm') }),
      'Export MD',
    ),
    el(
      'button',
      {
        type: 'button', class: 'btn btn-ghost btn-sm',
        onClick: () => {
          if (generating) return;
          messages = [];
          save();
          renderThread();
        },
      },
      el('span', { html: icons.trash('icon-sm') }),
      'Clear chat',
    ),
  );

  const composer = el('div', { class: 'chat-composer card' }, input, sendBtn);
  const root = el('div', { class: 'tool-shell chat-shell' }, modelBar.el, paramsDrawer, thread, el('div', { class: 'chat-bottom' }, footerBar, composer));

  renderThread();

  return {
    el: root,
    destroy: () => modelBar.destroy(),
  };
}
