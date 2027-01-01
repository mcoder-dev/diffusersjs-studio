import { mountViewer3D } from '../viewer3d.js';

const DB_NAME = 'diffusers-demo';
const STORE = 'images';
const SVG_NS = 'http://www.w3.org/2000/svg';

const MODEL_NAMES = {
  'prism-ml/bonsai-image-ternary-4B-mlx-2bit': 'Bonsai Image',
  'prism-ml/bonsai-image-binary-4B-mlx-1bit': 'Bonsai Image',
  'unsloth/Qwen-Image-2.1-GGUF': 'Qwen-Image',
  'unsloth/Qwen-Image-2.1-Turbo-GGUF': 'Qwen-Image',
  'unsloth/flux-3-image-klein-GGUF': 'FLUX.3 Klein',
  'unsloth/flux-3-image-klein': 'FLUX.3 Klein',
  'carlofkl/DreamLite-mobile': 'DreamLite',
  'Wan-AI/Wan2.1-T2V-1.3B-Diffusers': 'Wan 2.1',
  'kandinskylab/Kandinsky-ImageSR-2.0-GGUF': 'Kandinsky ImageSR',
  'ACE-Music/acestep-v15-xl-turbo-diffusers': 'ACE-Step 1.5 XL Turbo',
  'apple/FLiTo': 'FLiTo',
};
const KIND_LABEL = { image: 'Image', video: 'Video', audio: 'Audio', '3d': '3D' };
const KIND_ICON = { image: '#i-image', video: '#i-video', audio: '#i-audio', '3d': '#i-cube' };
const KIND_TASK = { image: 'Image generation', video: 'Video generation', audio: 'Music generation', '3d': 'Image to 3D' };
const EXTENSIONS = {
  'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/gif': 'gif',
  'video/mp4': 'mp4', 'video/webm': 'webm',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/ogg': 'ogg', 'audio/flac': 'flac', 'audio/mp4': 'm4a',
  'model/ply': 'ply', 'application/octet-stream': 'ply',
};
const TIME_SIGNATURES = { 3: '3/4', 4: '4/4', 6: '6/8' };

// Built-in 3D examples: real FLiTo image-to-3D outputs shipped with the studio.
const THREE_EXAMPLES = [
  { slug: 'alien', title: 'Alien', gaussians: 387584 },
  { slug: 'flower', title: 'White flower', gaussians: 465792 },
  { slug: 'duck', title: 'Rubber duck', gaussians: 585280 },
  { slug: 'paddle', title: 'Ping-pong paddle', gaussians: 248576 },
  { slug: 'wombat', title: 'Wombat', gaussians: 789888 },
];
let stopViewer = null;

const $ = (selector) => document.querySelector(selector);
const state = {
  items: [],
  filter: 'all',
  query: '',
  urls: new Map(),
  loading: true,
  error: null,
};

const pieces = $('#pieces');
const empty = $('#empty');
const count = $('#count');
const queryInput = $('#query');
const clearButton = $('#clear');
const lightbox = $('#lightbox');
let toastTimer;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function icon(id, className = 'icon') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', id);
  svg.append(use);
  return svg;
}

function kindOf(record) {
  return record.three ? '3d' : record.audio ? 'audio' : record.video ? 'video' : 'image';
}

function modelName(id) {
  if (!id) return 'Unknown model';
  if (MODEL_NAMES[id]) return MODEL_NAMES[id];
  const tail = String(id).split('/').pop().replace(/-GGUF$/i, '');
  return tail || 'Unknown model';
}

function formatDate(timestamp, withTime = false) {
  if (!timestamp) return 'Unknown date';
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  const options = { month: 'short', day: 'numeric', year: 'numeric' };
  if (withTime) Object.assign(options, { hour: 'numeric', minute: '2-digit' });
  return date.toLocaleDateString(undefined, options);
}

function formatLength(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value) || value <= 0) return '';
  const mins = Math.floor(value / 60);
  const secs = Math.round(value % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function snippet(record) {
  const prompt = String(record.prompt || '').trim();
  if (prompt) return prompt;
  return record.title || `${KIND_LABEL[kindOf(record)]} created with ${modelName(record.model)}`;
}

function extensionFor(kind, blob) {
  if (kind === '3d') return 'ply';
  const type = String(blob?.type || '').toLowerCase();
  return EXTENSIONS[type] || (kind === 'video' ? 'mp4' : kind === 'audio' ? 'mp3' : 'png');
}

function fileName(item) {
  if (item.record.example && item.record.title) {
    const slug = String(item.record.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'example';
    return `diffusers-${item.kind}-${slug}.${extensionFor(item.kind, item.record.blob)}`;
  }
  const short = String(item.record.id).replace(/[^a-z0-9]/gi, '').slice(0, 8) || 'result';
  return `diffusers-${item.kind}-${short}.${extensionFor(item.kind, item.record.blob)}`;
}

function blobUrl(key, blob) {
  if (!(blob instanceof Blob)) return '';
  if (!state.urls.has(key)) state.urls.set(key, URL.createObjectURL(blob));
  return state.urls.get(key);
}

function revokeItem(item) {
  for (const suffix of ['blob', 'poster']) {
    const key = `${item.id}:${suffix}`;
    const url = state.urls.get(key);
    if (url) {
      URL.revokeObjectURL(url);
      state.urls.delete(key);
    }
  }
}

function revokeAll() {
  for (const url of state.urls.values()) URL.revokeObjectURL(url);
  state.urls.clear();
}

function showToast(message) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
}

function openDb() {
  return new Promise((resolve, reject) => {
    let request;
    try {
      request = indexedDB.open(DB_NAME, 1);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open gallery storage'));
  });
}

async function readAll() {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, 'readonly');
      const request = transaction.objectStore(STORE).getAll();
      request.onsuccess = () => resolve(request.result || []);
      request.onerror = () => reject(request.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

function drawWave(canvas, waveform) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = Math.max(1, Math.round((rect.width || 320) * dpr));
  const height = Math.max(1, Math.round((rect.height || 320) * dpr));
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);

  let values = [];
  if (waveform && typeof waveform.length === 'number' && waveform.length) {
    const step = Math.max(1, Math.floor(waveform.length / 96));
    for (let i = 0; i < waveform.length; i += step) values.push(Math.abs(Number(waveform[i]) || 0));
  }
  if (!values.length) {
    values = Array.from({ length: 64 }, (_, i) => 0.2 + 0.8 * Math.abs(Math.sin(i * 0.42) * Math.cos(i * 0.13)));
  }
  const peak = Math.max(...values, 0.0001);
  const barCount = Math.min(values.length, 120);
  const gap = Math.max(1, width / barCount * 0.32);
  const barWidth = Math.max(1, (width - gap * (barCount - 1)) / barCount);
  const center = height * 0.52;
  const maxHalf = height * 0.32;

  ctx.fillStyle = 'rgba(255,255,255,.92)';
  for (let i = 0; i < barCount; i++) {
    const source = Math.floor(i * values.length / barCount);
    const half = Math.max(barWidth * 0.6, (values[source] / peak) * maxHalf);
    const x = i * (barWidth + gap);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, center - half, barWidth, half * 2, barWidth / 2);
      ctx.fill();
    } else {
      ctx.fillRect(x, center - half, barWidth, half * 2);
    }
  }
}

function matchesQuery(item) {
  if (state.filter !== 'all' && item.kind !== state.filter) return false;
  const query = state.query.trim().toLowerCase();
  if (!query) return true;
  const haystack = [
    item.record.prompt,
    item.record.title,
    item.record.lyrics,
    item.record.model,
    modelName(item.record.model),
    KIND_LABEL[item.kind],
  ].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(query);
}

function createCard(item) {
  const { record, kind } = item;
  const text = snippet(record);
  const card = el('article', 'g-card');
  card.dataset.kind = kind;
  card.dataset.id = item.id;
  const media = el('button', 'g-card-media');
  media.type = 'button';
  media.setAttribute('aria-label', `Open ${KIND_LABEL[kind].toLowerCase()}: ${text.slice(0, 120)}`);
  const waveCanvases = [];

  if (kind === 'audio') {
    const wrap = el('div', 'g-wave-wrap');
    const canvas = el('canvas', 'g-wave');
    canvas.setAttribute('aria-hidden', 'true');
    wrap.append(canvas);
    media.append(wrap);
    waveCanvases.push([canvas, record.waveform]);
  } else if (kind === '3d') {
    const image = el('img');
    image.src = record.poster
      ? blobUrl(`${item.id}:poster`, record.poster)
      : blobUrl(`${item.id}:blob`, record.blob);
    image.alt = text.slice(0, 160);
    image.loading = 'lazy';
    image.decoding = 'async';
    media.append(image);
    const cube = el('span', 'g-play g-cube');
    cube.append(icon('#i-cube'));
    media.append(cube);
  } else {
    const blob = record.blob;
    if (kind === 'video') {
      const poster = blobUrl(`${item.id}:poster`, record.poster);
      if (poster) {
        const image = el('img');
        image.src = poster;
        image.alt = '';
        image.loading = 'lazy';
        image.decoding = 'async';
        media.append(image);
      } else {
        const preview = el('video');
        preview.src = blobUrl(`${item.id}:blob`, blob);
        preview.muted = true;
        preview.playsInline = true;
        preview.preload = 'metadata';
        media.append(preview);
      }
      const play = el('span', 'g-play');
      play.append(icon('#i-play'));
      media.append(play);
    } else {
      const image = el('img');
      image.src = blobUrl(`${item.id}:blob`, blob);
      image.alt = text.slice(0, 160);
      image.loading = 'lazy';
      image.decoding = 'async';
      media.append(image);
    }
  }

  const badge = el('span', 'g-kind');
  badge.append(icon(KIND_ICON[kind]));
  badge.append(document.createTextNode(KIND_LABEL[kind]));
  media.append(badge);

  const body = el('div', 'g-card-body');
  const prompt = el('p', 'g-prompt', text);
  prompt.title = text;
  const sub = el('div', 'g-card-sub');
  sub.append(el('span', 'g-model', modelName(record.model)));
  const time = el('time', null, record.example ? 'Example' : formatDate(record.createdAt));
  if (record.createdAt && !record.example) time.dateTime = new Date(record.createdAt).toISOString();
  sub.append(time);
  body.append(prompt, sub);
  card.append(media, body);

  card.addEventListener('click', () => openLightbox(item));
  card._waves = waveCanvases;
  return card;
}

function render() {
  const all = state.items;
  const counts = {
    image: all.filter((item) => item.kind === 'image' && !item.record.example).length,
    video: all.filter((item) => item.kind === 'video' && !item.record.example).length,
    audio: all.filter((item) => item.kind === 'audio' && !item.record.example).length,
    '3d': all.filter((item) => item.kind === '3d' && !item.record.example).length,
  };
  const saved = all.filter((item) => !item.record.example);
  const examples = all.length - saved.length;
  const visible = all.filter(matchesQuery);

  if (state.loading) {
    count.textContent = 'Loading your locally saved media…';
  } else if (state.error) {
    count.textContent = 'Gallery storage is unavailable in this browser.';
  } else if (!all.length) {
    count.textContent = 'Nothing saved yet — images, videos, songs and 3D models you generate in the studio appear here.';
  } else {
    const parts = [];
    if (saved.length) {
      parts.push(`${saved.length} item${saved.length === 1 ? '' : 's'} saved locally in this browser`);
      if (counts.image) parts.push(`${counts.image} image${counts.image === 1 ? '' : 's'}`);
      if (counts.video) parts.push(`${counts.video} video${counts.video === 1 ? '' : 's'}`);
      if (counts.audio) parts.push(`${counts.audio} audio`);
      if (counts['3d']) parts.push(`${counts['3d']} 3D`);
    } else {
      parts.push('No media saved in this browser yet');
    }
    if (examples) parts.push(`${examples} built-in 3D example${examples === 1 ? '' : 's'}`);
    count.textContent = parts.join(' · ');
  }

  clearButton.hidden = !saved.length || !!state.error;
  for (const button of $('#filters').children) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === state.filter));
  }

  const fragment = document.createDocumentFragment();
  for (const item of visible) fragment.append(createCard(item));
  pieces.replaceChildren(fragment);

  for (const card of pieces.children) {
    for (const [canvas, waveform] of card._waves || []) requestAnimationFrame(() => drawWave(canvas, waveform));
  }

  if (visible.length) {
    empty.hidden = true;
    return;
  }
  empty.hidden = false;
  const title = $('#emptyTitle');
  const description = $('#emptyText');
  const cta = $('#emptyCta');
  if (state.error) {
    title.textContent = 'Gallery unavailable';
    description.textContent = state.error;
    cta.hidden = true;
  } else if (!all.length && !state.loading) {
    title.textContent = 'Your gallery is empty';
    description.textContent = 'Images, videos, songs and 3D models you generate in Diffusers.js Studio are saved in this browser and show up here.';
    cta.hidden = false;
  } else {
    title.textContent = 'No matches';
    description.textContent = 'Try a different search, or switch the filter to see the rest of your gallery.';
    cta.hidden = true;
  }
}

function metadataRows(record, kind) {
  const rows = [];
  rows.push(['Model', modelName(record.model)]);
  rows.push(['Type', kind === '3d' ? 'Image to 3D' : record.factor ? 'Super resolution' : record.references ? 'Image editing' : KIND_TASK[kind]]);
  if (kind === '3d' && record.gaussians) rows.push(['Gaussians', Number(record.gaussians).toLocaleString()]);
  if (record.width && record.height && kind !== '3d') rows.push(['Size', `${record.width} × ${record.height}`]);
  if (kind === 'audio') {
    const length = formatLength(record.duration);
    if (length) rows.push(['Length', length]);
    if (record.bpm) rows.push(['Tempo', `${record.bpm} BPM`]);
    if (record.keyscale) rows.push(['Key', record.keyscale]);
    if (record.timesignature && TIME_SIGNATURES[record.timesignature]) rows.push(['Time signature', TIME_SIGNATURES[record.timesignature]]);
  }
  if (record.frames) rows.push(['Frames', String(record.frames)]);
  if (record.steps) rows.push(['Steps', String(record.steps)]);
  if (record.seed != null) rows.push(['Seed', String(record.seed)]);
  if (record.factor) rows.push(['Scale', `${record.factor}×`]);
  if (record.seconds != null && Number.isFinite(Number(record.seconds))) rows.push(['Generated in', `${Number(record.seconds).toFixed(1)} s`]);
  if (record.example) rows.push(['Source', 'Built-in 3D example']);
  else rows.push(['Created', formatDate(record.createdAt, true)]);
  return rows;
}

function openLightbox(item) {
  const { record, kind } = item;
  const text = String(record.prompt || '').trim();
  const title = String(record.title || '').trim();
  const lyrics = String(record.lyrics || '').trim();
  const url = blobUrl(`${item.id}:blob`, record.blob);

  const wrap = el('div', 'g-lb');
  const close = el('button', 'g-lb-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close');
  close.append(icon('#i-x'));
  close.addEventListener('click', () => lightbox.close());

  const stage = el('div', 'g-lb-stage');
  let audioCanvas = null;
  let threeHost = null;
  if (kind === '3d') {
    threeHost = el('div', 'g-lb-three');
    stage.append(threeHost);
  } else if (kind === 'image') {
    const image = el('img');
    image.src = url;
    image.alt = text || snippet(record);
    stage.append(image);
  } else if (kind === 'video') {
    const video = el('video');
    video.controls = true;
    video.autoplay = true;
    video.playsInline = true;
    video.src = url;
    const poster = blobUrl(`${item.id}:poster`, record.poster);
    if (poster) video.poster = poster;
    stage.append(video);
  } else {
    const audioWrap = el('div', 'g-lb-audio');
    const art = el('div', 'g-lb-art g-wave-wrap');
    audioCanvas = el('canvas', 'g-wave');
    audioCanvas.setAttribute('aria-hidden', 'true');
    art.append(audioCanvas);
    const audio = el('audio');
    audio.controls = true;
    audio.autoplay = true;
    audio.src = url;
    audioWrap.append(art, audio);
    stage.append(audioWrap);
  }

  const info = el('aside', 'g-lb-info');
  const eyebrow = el('div', 'g-eyebrow');
  eyebrow.append(icon(KIND_ICON[kind]));
  eyebrow.append(document.createTextNode(`${KIND_LABEL[kind]} · ${modelName(record.model)}`));
  info.append(eyebrow);

  if (title) info.append(el('h2', 'g-lb-title', title));

  if (text) {
    const section = el('div', 'g-lb-section');
    section.append(el('h3', null, title && kind === 'audio' ? 'Style prompt' : 'Prompt'));
    section.append(el('p', null, text));
    info.append(section);
  }

  if (kind === 'audio' && lyrics) {
    const section = el('div', 'g-lb-section');
    section.append(el('h3', null, 'Lyrics'));
    section.append(el('p', 'g-lyrics', lyrics));
    info.append(section);
  }

  const meta = el('dl', 'g-lb-meta');
  for (const [label, value] of metadataRows(record, kind)) {
    const row = el('div');
    row.append(el('dt', null, label), el('dd', null, value));
    meta.append(row);
  }
  info.append(meta);

  const actions = el('div', 'g-lb-actions');
  const download = el('a', 'primary');
  download.href = url;
  download.download = fileName(item);
  download.append(icon('#i-download'), document.createTextNode('Download'));
  const openLibrary = el('a', 'chip', 'Open library');
  openLibrary.href = '../#library';
  actions.append(download, openLibrary);
  if (!record.example) {
    const remove = el('button', 'chip danger');
    remove.type = 'button';
    remove.append(icon('#i-trash'), document.createTextNode('Delete'));
    remove.addEventListener('click', async () => {
      const removed = await deleteItem(item);
      if (removed) lightbox.close();
    });
    actions.append(remove);
  }
  info.append(actions);

  wrap.append(close, stage, info);
  stopViewer?.();
  stopViewer = null;
  lightbox.replaceChildren(wrap);
  if (!lightbox.open) lightbox.showModal();
  if (audioCanvas) requestAnimationFrame(() => drawWave(audioCanvas, record.waveform));
  if (threeHost) {
    const posterUrl = record.poster ? blobUrl(`${item.id}:poster`, record.poster) : undefined;
    mountViewer3D(threeHost, { url: record.viewerUrl || url, posterUrl }).then((cleanup) => {
      if (lightbox.open && threeHost.isConnected) stopViewer = cleanup;
      else cleanup();
    }).catch((error) => {
      console.error(error);
      showToast('Could not show this 3D model');
    });
  }
}

async function deleteItem(item) {
  if (!confirm(`Delete this ${KIND_LABEL[item.kind].toLowerCase()}? It will be removed from this browser.`)) return false;
  try {
    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        transaction.objectStore(STORE).delete(item.record.id);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
    state.items = state.items.filter((entry) => entry.id !== item.id);
    revokeItem(item);
    render();
    showToast('Deleted from your gallery');
    return true;
  } catch (error) {
    console.error(error);
    showToast('Could not delete this item');
    return false;
  }
}

async function clearGallery() {
  if (!confirm('Permanently delete all generated images, videos, songs and 3D models from this browser?')) return;
  try {
    const db = await openDb();
    try {
      await new Promise((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        transaction.objectStore(STORE).clear();
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
    const examples = state.items.filter((item) => item.record.example);
    for (const item of state.items) revokeItem(item);
    state.urls.clear();
    state.items = examples;
    render();
    showToast('Gallery cleared');
  } catch (error) {
    console.error(error);
    showToast('Could not clear the gallery');
  }
}

async function loadThreeExamples() {
  const results = await Promise.all(THREE_EXAMPLES.map(async (example) => {
    try {
      const base = `../assets/three/${example.slug}`;
      const [plyRes, posterRes, inputRes] = await Promise.all([
        fetch(`${base}.ply`),
        fetch(`${base}-poster.webp`),
        fetch(`${base}.webp`),
      ]);
      if (!plyRes.ok) return null;
      const blob = await plyRes.blob();
      const poster = posterRes.ok ? await posterRes.blob() : undefined;
      const input = inputRes.ok ? await inputRes.blob() : undefined;
      return {
        id: `example-three-${example.slug}`,
        title: example.title,
        example: true,
        model: 'apple/FLiTo',
        three: true,
        width: 512,
        height: 512,
        gaussians: example.gaussians || undefined,
        viewerUrl: `${base}.splat`,
        prompt: '',
        blob,
        ...(poster ? { poster } : {}),
        ...(input ? { inputs: [input] } : {}),
        createdAt: 0,
      };
    } catch (error) {
      console.warn('Could not load 3D example', example.slug, error);
      return null;
    }
  }));
  return results.filter(Boolean);
}

async function load() {
  state.loading = true;
  state.error = null;
  render();
  try {
    const [records, examples] = await Promise.all([readAll(), loadThreeExamples()]);
    revokeAll();
    const saved = records
      .filter((record) => record && record.id && (record.blob instanceof Blob || record.poster instanceof Blob))
      .map((record) => {
        const kind = kindOf(record);
        return { id: String(record.id), record, kind };
      })
      .sort((a, b) => (Number(b.record.createdAt) || 0) - (Number(a.record.createdAt) || 0));
    const exampleItems = examples.map((record) => ({ id: record.id, record, kind: '3d' }));
    state.items = [...saved, ...exampleItems];
  } catch (error) {
    console.error(error);
    state.items = [];
    state.error = 'Your browser did not allow access to local gallery storage. Open this page on the same site and browser where you generate media.';
  }
  state.loading = false;
  render();
}

$('#filters').addEventListener('click', (event) => {
  const button = event.target.closest('button[data-filter]');
  if (!button) return;
  state.filter = button.dataset.filter;
  render();
});

queryInput.addEventListener('input', () => {
  state.query = queryInput.value;
  render();
});

clearButton.addEventListener('click', clearGallery);

lightbox.addEventListener('click', (event) => {
  if (event.target === lightbox) lightbox.close();
});
lightbox.addEventListener('close', () => {
  for (const media of lightbox.querySelectorAll('video, audio')) media.pause();
  stopViewer?.();
  stopViewer = null;
  lightbox.replaceChildren();
});

window.addEventListener('keydown', (event) => {
  if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.querySelector('dialog[open], input:focus, textarea:focus')) return;
  event.preventDefault();
  queryInput.focus();
});

load();
