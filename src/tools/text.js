// Text & NLP Workbench — Sentiment, NER, Zero-Shot, Summarization, Translation, Q&A, Semantic Search.
import { createModelBar } from '../components/model-bar.js';
import { ai } from '../lib/ai-client.js';
import { icons } from '../lib/icons.js';
import { LANG_NAMES, TOOL_MODELS, TRANSLATION_PAIRS } from '../lib/models.js';
import { TEXT_SAMPLES } from '../lib/samples.js';
import { copyText, dotProduct, el, escapeHtml, fmtMs, toast } from '../lib/utils.js';

const SUBTOOLS = [
  { id: 'sentiment', label: 'Sentiment' },
  { id: 'ner', label: 'Entities (NER)' },
  { id: 'zeroshotText', label: 'Zero-Shot' },
  { id: 'summarize', label: 'Summarize' },
  { id: 'translate', label: 'Translate' },
  { id: 'qa', label: 'Q&A' },
  { id: 'embed', label: 'Semantic Search' },
];

const NER_COLORS = { PER: 'ner-per', ORG: 'ner-org', LOC: 'ner-loc', MISC: 'ner-misc' };

export function mountText() {
  let activeSub = SUBTOOLS[0].id;
  let modelBar = null;
  let running = false;
  let transPair = 'opus-en-fr';

  const tabBar = el(
    'div',
    { class: 'subtabs', role: 'tablist' },
    ...SUBTOOLS.map((t) =>
      el(
        'button',
        {
          type: 'button', role: 'tab',
          class: `subtab ${t.id === activeSub ? 'active' : ''}`,
          dataset: { sub: t.id },
          onClick: () => selectSub(t.id),
        },
        t.label,
      ),
    ),
  );

  const modelSlot = el('div');
  const formSlot = el('div', { class: 'stack' });
  const resultSlot = el('div', { class: 'vision-results' });

  // Reusable inputs
  const mainInput = el('textarea', { class: 'textarea', rows: 5 });
  const secondaryInput = el('input', { type: 'text', class: 'input' });
  const corpusInput = el('textarea', { class: 'textarea', rows: 6 });
  const multiLabelCheck = el('input', { type: 'checkbox' });
  const pairSelect = el(
    'select',
    {
      class: 'select',
      onChange: () => {
        transPair = pairSelect.value;
        mountModelBar();
      },
    },
    ...TRANSLATION_PAIRS.map(([s, t]) => el('option', { value: `opus-${s}-${t}` }, `${LANG_NAMES[s]} → ${LANG_NAMES[t]}`)),
  );
  const runBtn = el('button', { type: 'button', class: 'btn btn-primary', onClick: runTool });

  function mountModelBar() {
    modelBar?.destroy();
    const keys = activeSub === 'translate' ? [transPair] : TOOL_MODELS[activeSub];
    modelBar = createModelBar({ toolId: `text:${activeSub}`, modelKeys: keys });
    modelSlot.innerHTML = '';
    modelSlot.append(modelBar.el);
  }

  function selectSub(id) {
    activeSub = id;
    tabBar.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.sub === id));
    mountModelBar();
    resultSlot.innerHTML = '';
    formSlot.innerHTML = '';

    if (id === 'sentiment') {
      mainInput.rows = 5;
      mainInput.value = TEXT_SAMPLES.sentiment;
      mainInput.placeholder = 'Enter one or more lines (each line is scored separately)…';
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Analyze sentiment`;
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Input text (one sentence per line for batch scoring)'), mainInput),
        el('div', { class: 'vision-controls' }, runBtn),
      );
    } else if (id === 'ner') {
      mainInput.rows = 4;
      mainInput.value = TEXT_SAMPLES.ner;
      mainInput.placeholder = 'Paste text to extract people, organizations, and locations…';
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Extract entities`;
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Input text'), mainInput),
        el('div', { class: 'vision-controls' }, runBtn),
      );
    } else if (id === 'zeroshotText') {
      mainInput.rows = 4;
      mainInput.value = TEXT_SAMPLES.zeroshotText.text;
      mainInput.placeholder = 'Text to classify…';
      secondaryInput.value = TEXT_SAMPLES.zeroshotText.labels;
      secondaryInput.placeholder = 'Comma-separated labels…';
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Classify text`;
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Input text'), mainInput),
        el(
          'div',
          { class: 'vision-controls' },
          el('div', { class: 'inline-field grow' }, el('label', {}, 'Candidate labels'), secondaryInput),
          el('label', { class: 'toggle-chip' }, multiLabelCheck, el('span', {}, 'Multi-label')),
          runBtn,
        ),
      );
    } else if (id === 'summarize') {
      mainInput.rows = 6;
      mainInput.value = TEXT_SAMPLES.summarize;
      mainInput.placeholder = 'Paste an article or paragraph to summarize…';
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Summarize`;
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Source passage'), mainInput),
        el('div', { class: 'vision-controls' }, runBtn),
      );
    } else if (id === 'translate') {
      mainInput.rows = 5;
      mainInput.value = TEXT_SAMPLES.translate;
      mainInput.placeholder = 'Enter text to translate…';
      pairSelect.value = transPair;
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Translate`;
      const swapBtn = el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-sm',
          title: 'Swap direction',
          onClick: () => {
            const [, src, tgt] = transPair.split('-');
            const norm = (c) => (c === 'jap' ? 'ja' : c);
            const candidate = `opus-${norm(tgt)}-${src === 'en' && norm(tgt) === 'ja' ? 'en' : src === 'ja' ? 'jap' : src}`;
            const alt = TRANSLATION_PAIRS.find(([a, b]) => norm(a) === norm(tgt) && norm(b) === norm(src));
            if (alt) {
              transPair = `opus-${alt[0]}-${alt[1]}`;
              pairSelect.value = transPair;
              mountModelBar();
            } else {
              toast(`Reverse pair not available for ${candidate}`, 'info');
            }
          },
        },
        el('span', { html: icons.swap('icon-sm') }),
        'Swap',
      );
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Source text'), mainInput),
        el('div', { class: 'vision-controls' }, el('div', { class: 'inline-field' }, el('label', {}, 'Language pair'), pairSelect), swapBtn, runBtn),
      );
    } else if (id === 'qa') {
      mainInput.rows = 5;
      mainInput.value = TEXT_SAMPLES.qa.context;
      mainInput.placeholder = 'Paste context passage…';
      secondaryInput.value = TEXT_SAMPLES.qa.question;
      secondaryInput.placeholder = 'Ask a question answered by the passage…';
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Find answer`;
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Context passage'), mainInput),
        el('div', { class: 'vision-controls' }, el('div', { class: 'inline-field grow' }, el('label', {}, 'Question'), secondaryInput), runBtn),
      );
    } else if (id === 'embed') {
      secondaryInput.value = TEXT_SAMPLES.embed.query;
      secondaryInput.placeholder = 'Search query…';
      corpusInput.value = TEXT_SAMPLES.embed.corpus;
      corpusInput.placeholder = 'One document / sentence per line…';
      runBtn.innerHTML = `${icons.sparkles('icon-sm')} Rank by similarity`;
      formSlot.append(
        el('div', { class: 'card field' }, el('label', {}, 'Documents (one per line)'), corpusInput),
        el('div', { class: 'vision-controls' }, el('div', { class: 'inline-field grow' }, el('label', {}, 'Query'), secondaryInput), runBtn),
      );
    }
  }

  async function runTool() {
    if (running) return;
    running = true;
    runBtn.disabled = true;
    const prevHtml = runBtn.innerHTML;
    runBtn.textContent = 'Running…';
    resultSlot.innerHTML = '';

    const key = modelBar.getKey();
    try {
      if (activeSub === 'sentiment') {
        const texts = mainInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (!texts.length) { toast('Enter some text first', 'warn'); return; }
        const res = await ai.run(key, { texts });
        const rows = res.items.map((item) => {
          const top = item.labels[0];
          const pos = top.label.toUpperCase().includes('POS');
          return el(
            'div',
            { class: 'sentiment-row' },
            el('div', { class: 'sentiment-text' }, item.text),
            el('span', { class: `pill ${pos ? 'pill-gpu' : 'pill-err'} mono` }, `${top.label} ${(top.score * 100).toFixed(1)}%`),
          );
        });
        resultSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el('div', { class: 'result-header' }, el('h4', {}, 'Sentiment Results'), el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`)),
            el('div', { class: 'sentiment-list' }, ...rows),
          ),
        );
      } else if (activeSub === 'ner') {
        const text = mainInput.value.trim();
        if (!text) { toast('Enter some text first', 'warn'); return; }
        const res = await ai.run(key, { text });
        const entities = res.entities || [];

        // Highlight matched entities inside a copy of text
        let highlighted = escapeHtml(text);
        const uniq = [...new Map(entities.map((e) => [e.word.trim(), e])).values()].sort((a, b) => b.word.length - a.word.length);
        for (const ent of uniq) {
          const w = ent.word.trim();
          if (!w) continue;
          const esc = escapeHtml(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const cls = NER_COLORS[ent.entity_group] || 'ner-misc';
          highlighted = highlighted.replace(
            new RegExp(`(?<!<[^>]*)\\b(${esc})\\b`, 'g'),
            `<mark class="ner-mark ${cls}">$1 <span class="ner-tag">${escapeHtml(ent.entity_group)}</span></mark>`,
          );
        }

        resultSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el('div', { class: 'result-header' }, el('h4', {}, `${entities.length} Entit${entities.length === 1 ? 'y' : 'ies'} Found`), el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`)),
            el('div', { class: 'ner-preview', html: highlighted }),
            el(
              'div',
              { class: 'ner-chips' },
              ...entities.map((e) =>
                el('span', { class: `ner-chip ${NER_COLORS[e.entity_group] || 'ner-misc'}` }, e.word, el('strong', {}, e.entity_group), el('span', { class: 'mono' }, `${Math.round(e.score * 100)}%`)),
              ),
            ),
          ),
        );
      } else if (activeSub === 'zeroshotText') {
        const text = mainInput.value.trim();
        const labels = secondaryInput.value.split(',').map((s) => s.trim()).filter(Boolean);
        if (!text || labels.length < 2) { toast('Enter text and at least 2 labels', 'warn'); return; }
        const res = await ai.run(key, { text, labels }, { multi_label: multiLabelCheck.checked });
        resultSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el('div', { class: 'result-header' }, el('h4', {}, 'Classification Scores'), el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`)),
            el(
              'div',
              { class: 'score-bars' },
              ...res.labels.map((label, i) => {
                const pct = Math.round(res.scores[i] * 1000) / 10;
                return el(
                  'div',
                  { class: 'score-row' },
                  el('div', { class: 'score-meta' }, el('span', {}, label), el('span', { class: 'mono' }, `${pct.toFixed(1)}%`)),
                  el('div', { class: 'score-track' }, el('div', { class: 'score-fill', style: { width: `${Math.min(100, pct)}%` } })),
                );
              }),
            ),
          ),
        );
      } else if (activeSub === 'summarize' || activeSub === 'translate') {
        const text = mainInput.value.trim();
        if (!text) { toast('Enter some text first', 'warn'); return; }
        const outEl = el('p', { class: 'transcript-text' }, 'Generating…');
        const statusPill = el('span', { class: 'pill pill-info' }, 'Streaming…');
        const card = el('div', { class: 'card result-card' }, el('div', { class: 'result-header' }, el('h4', {}, activeSub === 'summarize' ? 'Summary' : 'Translation'), statusPill), outEl);
        resultSlot.append(card);

        let streamed = '';
        const res = await ai.run(key, { text }, {}, {
          onStream: (d) => {
            if (activeSub === 'summarize') { streamed += d.text; outEl.textContent = streamed; }
            else { outEl.textContent = d.text; statusPill.textContent = `Paragraph ${d.done}/${d.total}`; }
          },
        });
        const finalText = res.text || streamed;
        outEl.textContent = finalText;
        statusPill.className = 'pill pill-neutral mono';
        statusPill.textContent = `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`;
        card.querySelector('.result-header').append(
          el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(finalText) }, el('span', { html: icons.copy('icon-sm') }), 'Copy'),
        );
      } else if (activeSub === 'qa') {
        const context = mainInput.value.trim();
        const question = secondaryInput.value.trim();
        if (!context || !question) { toast('Provide both a context passage and a question', 'warn'); return; }
        const res = await ai.run(key, { context, question });
        const best = res.answers[0];
        let marked = escapeHtml(context);
        if (best?.answer) {
          const esc = escapeHtml(best.answer).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          marked = marked.replace(new RegExp(`(${esc})`, 'i'), '<mark class="qa-mark">$1</mark>');
        }
        resultSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el('div', { class: 'result-header' }, el('h4', {}, 'Extracted Answer'), el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`)),
            el('div', { class: 'qa-answer' }, el('strong', {}, best?.answer || 'No answer found'), el('span', { class: 'pill pill-gpu mono' }, `${Math.round((best?.score || 0) * 100)}% confidence`)),
            el('div', { class: 'ner-preview', html: marked }),
          ),
        );
      } else if (activeSub === 'embed') {
        const query = secondaryInput.value.trim();
        const docs = corpusInput.value.split('\n').map((s) => s.trim()).filter(Boolean);
        if (!query || !docs.length) { toast('Provide a query and at least one document', 'warn'); return; }
        const res = await ai.run(key, { texts: [query, ...docs] });
        const { data, dims } = res;
        const ranked = docs
          .map((doc, i) => ({ doc, score: dotProduct(data, 0, data, (i + 1) * dims, dims) }))
          .sort((a, b) => b.score - a.score);

        resultSlot.append(
          el(
            'div',
            { class: 'card result-card' },
            el('div', { class: 'result-header' }, el('h4', {}, `Semantic Ranking (${dims}-d vectors)`), el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`)),
            el(
              'div',
              { class: 'score-bars' },
              ...ranked.map((r, idx) => {
                const pct = Math.max(0, Math.min(100, Math.round(r.score * 1000) / 10));
                return el(
                  'div',
                  { class: 'score-row' },
                  el('div', { class: 'score-meta' }, el('span', {}, el('strong', { class: 'mono' }, `#${idx + 1} `), r.doc), el('span', { class: 'mono' }, r.score.toFixed(3))),
                  el('div', { class: 'score-track' }, el('div', { class: 'score-fill', style: { width: `${pct}%` } })),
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
      runBtn.disabled = false;
    }
  }

  selectSub(activeSub);

  return {
    el: el('div', { class: 'tool-shell' }, tabBar, modelSlot, formSlot, resultSlot),
    destroy: () => modelBar?.destroy(),
  };
}
