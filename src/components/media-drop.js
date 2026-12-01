// Reusable image picker: drag & drop, file chooser, paste, webcam, and sample buttons.
import { icons } from '../lib/icons.js';
import { IMAGE_SAMPLES } from '../lib/samples.js';
import { el, toast } from '../lib/utils.js';

export function createImageInput({ onImage, samples = IMAGE_SAMPLES }) {
  let camStream = null;

  const fileInput = el('input', {
    type: 'file', accept: 'image/*', class: 'sr-only',
    onChange: () => {
      const file = fileInput.files?.[0];
      if (file) emitBlob(file, file.name);
      fileInput.value = '';
    },
  });

  const camVideo = el('video', { autoplay: true, playsInline: true, muted: true, class: 'cam-video' });
  const camWrap = el('div', { class: 'cam-wrap hidden' });

  function stopCam() {
    if (camStream) {
      camStream.getTracks().forEach((t) => t.stop());
      camStream = null;
    }
    camVideo.srcObject = null;
    camWrap.classList.add('hidden');
  }

  async function startCam() {
    if (!navigator.mediaDevices?.getUserMedia) {
      toast('Camera API unavailable in this browser', 'error');
      return;
    }
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      camVideo.srcObject = camStream;
      camWrap.classList.remove('hidden');
    } catch (err) {
      toast(`Camera access denied: ${err.message}`, 'error');
    }
  }

  function captureCam() {
    if (!camVideo.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = camVideo.videoWidth;
    canvas.height = camVideo.videoHeight;
    canvas.getContext('2d').drawImage(camVideo, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) emitBlob(blob, 'webcam-capture.png');
      stopCam();
    }, 'image/png');
  }

  camWrap.append(
    camVideo,
    el(
      'div',
      { class: 'cam-actions' },
      el('button', { type: 'button', class: 'btn btn-primary btn-sm', onClick: captureCam }, 'Capture frame'),
      el('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: stopCam }, 'Cancel'),
    ),
  );

  function emitBlob(blob, name) {
    onImage?.({ blob, name, url: URL.createObjectURL(blob) });
  }

  async function loadSample(sample, btn) {
    btn.disabled = true;
    const prev = btn.textContent;
    btn.textContent = 'Loading…';
    try {
      const res = await fetch(sample.url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      emitBlob(blob, `${sample.id}.jpg`);
    } catch (err) {
      toast(`Could not load sample image: ${err.message}`, 'error');
    } finally {
      btn.textContent = prev;
      btn.disabled = false;
    }
  }

  const dropzone = el(
    'div',
    {
      class: 'dropzone',
      tabindex: 0,
      onClick: (e) => { if (e.target === dropzone || e.target.closest('.dropzone-body')) fileInput.click(); },
      onDragover: (e) => { e.preventDefault(); dropzone.classList.add('dragover'); },
      onDragleave: () => dropzone.classList.remove('dragover'),
      onDrop: (e) => {
        e.preventDefault();
        dropzone.classList.remove('dragover');
        const file = e.dataTransfer?.files?.[0];
        if (file && file.type.startsWith('image/')) emitBlob(file, file.name);
        else toast('Please drop an image file', 'warn');
      },
    },
    fileInput,
    el(
      'div',
      { class: 'dropzone-body' },
      el('div', { class: 'dropzone-icon', html: icons.upload() }),
      el('div', { class: 'dropzone-text' }, el('strong', {}, 'Drop an image, paste (Ctrl+V), or click to browse'), el('span', {}, 'Processed 100% locally — never uploaded')),
    ),
    el(
      'div',
      { class: 'dropzone-actions' },
      el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: (e) => { e.stopPropagation(); fileInput.click(); } }, el('span', { html: icons.upload('icon-sm') }), 'Choose file'),
      el('button', { type: 'button', class: 'btn btn-secondary btn-sm', onClick: (e) => { e.stopPropagation(); startCam(); } }, el('span', { html: icons.camera('icon-sm') }), 'Webcam'),
    ),
  );

  const sampleRow = el(
    'div',
    { class: 'sample-row' },
    el('span', { class: 'sample-label' }, 'Try a sample:'),
    ...samples.map((s) => {
      const btn = el('button', { type: 'button', class: 'chip', onClick: () => loadSample(s, btn) }, s.label);
      return btn;
    }),
  );

  const onPaste = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          emitBlob(blob, 'pasted-image.png');
          toast('Image pasted from clipboard', 'info');
          break;
        }
      }
    }
  };
  window.addEventListener('paste', onPaste);

  const root = el('div', { class: 'media-input' }, dropzone, camWrap, sampleRow);

  return {
    el: root,
    destroy: () => {
      stopCam();
      window.removeEventListener('paste', onPaste);
    },
  };
}
