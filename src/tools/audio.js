// Audio Studio — Speech-to-Text (Whisper) with live mic & file upload + Text-to-Speech (Supertonic).
import { createModelBar } from '../components/model-bar.js';
import { ai } from '../lib/ai-client.js';
import { icons } from '../lib/icons.js';
import { decodeAudioTo16k, drawWaveform } from '../lib/media.js';
import { MODELS, SUPERTONIC_VOICES, TOOL_MODELS, WHISPER_LANGUAGES } from '../lib/models.js';
import { AUDIO_SAMPLES } from '../lib/samples.js';
import { copyText, downloadBlob, downloadText, el, fmtMs, fmtTime, toast } from '../lib/utils.js';

function toSrtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = Math.floor(s % 60);
  const ms = Math.round((s % 1) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

export function mountAudio() {
  let activeTab = 'stt';
  let modelBar = null;
  let audioData = null; // Float32Array (16 kHz)
  let audioName = '';
  let audioUrl = null;
  let running = false;

  // Mic recording state
  let recorder = null;
  let micStream = null;
  let recChunks = [];
  let recTimer = null;
  let recStart = 0;

  const tabBar = el(
    'div',
    { class: 'subtabs', role: 'tablist' },
    el('button', { type: 'button', role: 'tab', class: 'subtab active', dataset: { sub: 'stt' }, onClick: () => selectTab('stt') }, 'Speech-to-Text (Whisper)'),
    el('button', { type: 'button', role: 'tab', class: 'subtab', dataset: { sub: 'tts' }, onClick: () => selectTab('tts') }, 'Text-to-Speech (Supertonic)'),
  );

  const modelSlot = el('div');
  const bodySlot = el('div', { class: 'tool-body' });

  // ── STT UI ────────────────────────────────────────────────────────────────
  const fileInput = el('input', {
    type: 'file', accept: 'audio/*,video/*', class: 'sr-only',
    onChange: () => {
      const f = fileInput.files?.[0];
      if (f) loadAudioBlob(f, f.name);
      fileInput.value = '';
    },
  });

  const recStatus = el('span', { class: 'mono muted' });
  const recBtn = el(
    'button',
    { type: 'button', class: 'btn btn-secondary', onClick: toggleMic },
    el('span', { html: icons.audio('icon-sm') }),
    'Record mic',
  );

  const waveformCanvas = el('canvas', { width: 720, height: 72, class: 'waveform-canvas' });
  const audioPlayer = el('audio', { controls: true, class: 'audio-player hidden' });
  const audioMeta = el('div', { class: 'muted mono' }, 'No audio loaded yet.');

  const langSelect = el(
    'select',
    { class: 'select' },
    ...WHISPER_LANGUAGES.map(([val, label]) => el('option', { value: val }, label)),
  );
  const taskSelect = el(
    'select',
    { class: 'select' },
    el('option', { value: 'transcribe' }, 'Transcribe'),
    el('option', { value: 'translate' }, 'Translate to English'),
  );
  const tsCheck = el('input', { type: 'checkbox', checked: true });
  const sttRunBtn = el(
    'button',
    { type: 'button', class: 'btn btn-primary', disabled: true, onClick: runStt },
    el('span', { html: icons.sparkles('icon-sm') }),
    'Transcribe',
  );
  const sttResult = el('div', { class: 'vision-results' });

  async function loadAudioBlob(blob, name) {
    audioMeta.textContent = `Decoding ${name}…`;
    try {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      audioUrl = URL.createObjectURL(blob);
      audioPlayer.src = audioUrl;
      audioPlayer.classList.remove('hidden');

      audioData = await decodeAudioTo16k(blob);
      audioName = name;
      const dur = audioData.length / 16000;
      audioMeta.textContent = `${name} · ${fmtTime(dur)} · 16 kHz mono`;
      drawWaveform(waveformCanvas, audioData);
      sttRunBtn.disabled = false;
    } catch (err) {
      audioMeta.textContent = 'Failed to decode audio.';
      toast(`Could not decode audio: ${err.message}`, 'error');
    }
  }

  function stopMic() {
    if (recTimer) { clearInterval(recTimer); recTimer = null; }
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    if (micStream) { micStream.getTracks().forEach((t) => t.stop()); micStream = null; }
    recBtn.className = 'btn btn-secondary';
    recBtn.innerHTML = `${icons.audio('icon-sm')} Record mic`;
    recStatus.textContent = '';
  }

  async function toggleMic() {
    if (recorder && recorder.state === 'recording') {
      stopMic();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Microphone API unavailable in this browser', 'error');
      return;
    }
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recChunks = [];
      recorder = new MediaRecorder(micStream);
      recorder.ondataavailable = (e) => { if (e.data.size > 0) recChunks.push(e.data); };
      recorder.onstop = () => {
        const blob = new Blob(recChunks, { type: recorder.mimeType || 'audio/webm' });
        loadAudioBlob(blob, 'microphone-recording.webm');
      };
      recorder.start();
      recStart = Date.now();
      recBtn.className = 'btn btn-danger';
      recBtn.innerHTML = `${icons.stop('icon-sm')} Stop recording`;
      recStatus.textContent = '0:00';
      recTimer = setInterval(() => {
        recStatus.textContent = `● ${fmtTime((Date.now() - recStart) / 1000)}`;
      }, 250);
    } catch (err) {
      toast(`Microphone error: ${err.message}`, 'error');
    }
  }

  async function runStt() {
    if (!audioData || running) return;
    running = true;
    sttRunBtn.disabled = true;
    sttRunBtn.textContent = 'Transcribing…';

    const streamBox = el('div', { class: 'card result-card' });
    const streamHeader = el('div', { class: 'result-header' }, el('h4', {}, 'Live Transcript'), el('span', { class: 'pill pill-info' }, 'Running…'));
    const streamText = el('p', { class: 'transcript-text' }, 'Preparing audio…');
    streamBox.append(streamHeader, streamText);
    sttResult.innerHTML = '';
    sttResult.append(streamBox);

    let streamed = '';
    try {
      const key = modelBar.getKey();
      // Pass a copy so transferring doesn't neuter our local audioData buffer
      const copy = audioData.slice();
      const res = await ai.run(
        key,
        { audio: copy },
        {
          language: langSelect.value || undefined,
          task: taskSelect.value,
          timestamps: tsCheck.checked,
        },
        {
          transfer: [copy.buffer],
          onStream: ({ text }) => {
            streamed += text;
            streamText.textContent = streamed.trim();
          },
        },
      );

      const finalText = (res.text || streamed).trim();
      const chunks = res.chunks || [];

      const header = el(
        'div',
        { class: 'result-header' },
        el('h4', {}, 'Transcript'),
        el(
          'div',
          { class: 'result-actions' },
          el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
          el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => copyText(finalText, 'Transcript copied') }, el('span', { html: icons.copy('icon-sm') }), 'Copy'),
          el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => downloadText(finalText, `${audioName || 'transcript'}.txt`) }, el('span', { html: icons.download('icon-sm') }), 'TXT'),
          chunks.length
            ? el('button', {
                type: 'button', class: 'btn btn-ghost btn-sm',
                onClick: () => {
                  const srt = chunks
                    .map((c, i) => `${i + 1}\n${toSrtTime(c.timestamp?.[0])} --> ${toSrtTime(c.timestamp?.[1] ?? (c.timestamp?.[0] || 0) + 2)}\n${c.text.trim()}\n`)
                    .join('\n');
                  downloadText(srt, `${audioName || 'transcript'}.srt`);
                },
              }, el('span', { html: icons.download('icon-sm') }), 'SRT')
            : null,
        ),
      );

      const card = el('div', { class: 'card result-card' }, header, el('p', { class: 'transcript-text' }, finalText || '(no speech detected)'));

      if (chunks.length) {
        card.append(
          el(
            'div',
            { class: 'chunk-list' },
            ...chunks.map((c) =>
              el(
                'div',
                { class: 'chunk-row' },
                el('span', { class: 'chunk-ts mono' }, `${fmtTime(c.timestamp?.[0])} – ${c.timestamp?.[1] != null ? fmtTime(c.timestamp[1]) : '…'}`),
                el('span', {}, c.text.trim()),
              ),
            ),
          ),
        );
      }

      sttResult.innerHTML = '';
      sttResult.append(card);
    } catch (err) {
      toast(err.message, 'error');
      streamText.textContent = `Error: ${err.message}`;
    } finally {
      running = false;
      sttRunBtn.innerHTML = `${icons.sparkles('icon-sm')} Transcribe`;
      sttRunBtn.disabled = !audioData;
    }
  }

  function syncWhisperControls() {
    if (activeTab !== 'stt') return;
    const m = MODELS[modelBar.getKey()];
    const enOnly = !!m?.englishOnly;
    langSelect.disabled = enOnly;
    taskSelect.disabled = enOnly;
    if (enOnly) { langSelect.value = ''; taskSelect.value = 'transcribe'; }
  }

  const sttView = el(
    'div',
    { class: 'stack' },
    el(
      'div',
      { class: 'card audio-picker' },
      fileInput,
      el(
        'div',
        { class: 'audio-picker-actions' },
        recBtn,
        el('button', { type: 'button', class: 'btn btn-secondary', onClick: () => fileInput.click() }, el('span', { html: icons.upload('icon-sm') }), 'Upload audio / video'),
        recStatus,
      ),
      el(
        'div',
        { class: 'sample-row' },
        el('span', { class: 'sample-label' }, 'Try a sample:'),
        ...AUDIO_SAMPLES.map((s) => {
          const btn = el('button', {
            type: 'button', class: 'chip',
            onClick: async () => {
              btn.disabled = true;
              const prev = btn.textContent;
              btn.textContent = 'Loading…';
              try {
                const res = await fetch(s.url);
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                await loadAudioBlob(await res.blob(), `${s.id}.wav`);
              } catch (err) {
                toast(`Failed to load sample: ${err.message}`, 'error');
              } finally {
                btn.textContent = prev;
                btn.disabled = false;
              }
            },
          }, s.label);
          return btn;
        }),
      ),
      waveformCanvas,
      el('div', { class: 'audio-meta-row' }, audioMeta, audioPlayer),
    ),
    el(
      'div',
      { class: 'vision-controls' },
      el('div', { class: 'inline-field' }, el('label', {}, 'Language'), langSelect),
      el('div', { class: 'inline-field' }, el('label', {}, 'Mode'), taskSelect),
      el('label', { class: 'toggle-chip' }, tsCheck, el('span', {}, 'Timestamps')),
      sttRunBtn,
    ),
    sttResult,
  );

  // ── TTS UI ────────────────────────────────────────────────────────────────
  const ttsText = el('textarea', {
    class: 'textarea',
    rows: 4,
    value: 'Welcome to LocalLens AI Studio. Every word you hear is synthesized right inside your web browser using Supertonic and Transformers.js version four—with zero servers and zero API keys.',
    placeholder: 'Type English text to synthesize locally…',
  });
  const voiceSelect = el(
    'select',
    { class: 'select' },
    ...SUPERTONIC_VOICES.map(([id, label]) => el('option', { value: id }, `${label} (${id})`)),
  );
  const speedVal = el('span', { class: 'mono' }, '1.05×');
  const speedRange = el('input', {
    type: 'range', min: 0.75, max: 1.35, step: 0.05, value: 1.05,
    onInput: () => { speedVal.textContent = `${Number(speedRange.value).toFixed(2)}×`; },
  });
  const stepsVal = el('span', { class: 'mono' }, '5');
  const stepsRange = el('input', {
    type: 'range', min: 2, max: 16, step: 1, value: 5,
    onInput: () => { stepsVal.textContent = stepsRange.value; },
  });
  const ttsRunBtn = el(
    'button',
    { type: 'button', class: 'btn btn-primary', onClick: runTts },
    el('span', { html: icons.play('icon-sm') }),
    'Synthesize speech',
  );
  const ttsResult = el('div', { class: 'vision-results' });
  let ttsBlobUrl = null;

  async function runTts() {
    const text = ttsText.value.trim();
    if (!text || running) return;
    running = true;
    ttsRunBtn.disabled = true;
    ttsRunBtn.textContent = 'Synthesizing…';
    ttsResult.innerHTML = '';

    const statusPill = el('span', { class: 'pill pill-info' }, 'Starting…');
    ttsResult.append(el('div', { class: 'card result-card' }, el('div', { class: 'result-header' }, el('h4', {}, 'Generating audio…'), statusPill)));

    try {
      const key = modelBar.getKey();
      const res = await ai.run(
        key,
        { text },
        { voice: voiceSelect.value, speed: Number(speedRange.value), steps: Number(stepsRange.value) },
        { onStream: ({ chunk, total }) => { statusPill.textContent = `Synthesizing sentence ${chunk} / ${total}`; } },
      );

      if (ttsBlobUrl) URL.revokeObjectURL(ttsBlobUrl);
      ttsBlobUrl = URL.createObjectURL(res.blob);
      const player = el('audio', { controls: true, autoplay: true, src: ttsBlobUrl, class: 'audio-player' });

      ttsResult.innerHTML = '';
      ttsResult.append(
        el(
          'div',
          { class: 'card result-card' },
          el(
            'div',
            { class: 'result-header' },
            el('h4', {}, `Generated Speech (${fmtTime(res.duration)} · ${res.samplingRate} Hz)`),
            el(
              'div',
              { class: 'result-actions' },
              el('span', { class: 'pill pill-neutral mono' }, `${fmtMs(res.meta?.ms)} · ${(res.meta?.device || '').toUpperCase()}`),
              el('button', {
                type: 'button', class: 'btn btn-primary btn-sm',
                onClick: () => downloadBlob(res.blob, `locallens-${voiceSelect.value}.wav`),
              }, el('span', { html: icons.download('icon-sm') }), 'Download WAV'),
            ),
          ),
          player,
        ),
      );
    } catch (err) {
      toast(err.message, 'error');
      ttsResult.innerHTML = '';
    } finally {
      running = false;
      ttsRunBtn.innerHTML = `${icons.play('icon-sm')} Synthesize speech`;
      ttsRunBtn.disabled = false;
    }
  }

  const ttsView = el(
    'div',
    { class: 'stack' },
    el('div', { class: 'card field' }, el('label', {}, 'Text to speak'), ttsText),
    el(
      'div',
      { class: 'vision-controls' },
      el('div', { class: 'inline-field' }, el('label', {}, 'Voice'), voiceSelect),
      el('div', { class: 'inline-field' }, el('label', {}, 'Speed ', speedVal), speedRange),
      el('div', { class: 'inline-field' }, el('label', {}, 'Quality steps ', stepsVal), stepsRange),
      ttsRunBtn,
    ),
    ttsResult,
  );

  function selectTab(tab) {
    activeTab = tab;
    tabBar.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.sub === tab));
    modelBar?.destroy();
    modelBar = createModelBar({
      toolId: `audio:${tab}`,
      modelKeys: tab === 'stt' ? TOOL_MODELS.stt : TOOL_MODELS.tts,
      onChange: syncWhisperControls,
    });
    modelSlot.innerHTML = '';
    modelSlot.append(modelBar.el);
    bodySlot.innerHTML = '';
    bodySlot.append(tab === 'stt' ? sttView : ttsView);
    syncWhisperControls();
  }

  selectTab(activeTab);

  return {
    el: el('div', { class: 'tool-shell' }, tabBar, modelSlot, bodySlot),
    destroy: () => {
      stopMic();
      modelBar?.destroy();
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      if (ttsBlobUrl) URL.revokeObjectURL(ttsBlobUrl);
    },
  };
}
