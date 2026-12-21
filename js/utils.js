export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const uid = (prefix = 'id') => `${prefix}_${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`}`;
export const deepClone = (value) => typeof structuredClone === 'function' ? structuredClone(value) : JSON.parse(JSON.stringify(value));
export const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export function formatTime(seconds, precise = true) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}${precise ? `.${tenths}` : ''}`;
}

export function formatDuration(seconds) {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (safe < 60) return `${safe.toFixed(safe < 10 ? 1 : 0)} s`;
  return formatTime(safe, false);
}

export function formatBytes(bytes = 0) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** index).toFixed(index > 1 ? 1 : 0)} ${units[index]}`;
}

export function escapeHTML(value = '') {
  return String(value).replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);
}

export function safeFilename(value = 'video') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9-_]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'video';
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function canvasToBlob(canvas, type = 'image/png', quality) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem.')), type, quality));
}

export function fileExtension(name = '') {
  return name.includes('.') ? name.split('.').pop().toLowerCase() : '';
}

export function mediaKind(file) {
  const extension = fileExtension(file.name);
  if (file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv'].includes(extension)) return 'video';
  if (file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'avif', 'svg'].includes(extension)) return 'image';
  if (file.type.startsWith('audio/') || ['mp3', 'wav', 'aac', 'ogg', 'm4a', 'flac', 'opus'].includes(extension)) return 'audio';
  return null;
}

export function getDimensions(aspect, resolution, customWidth, customHeight) {
  if (aspect === 'custom') {
    const width = clamp(Math.round((customWidth || 1280) / 2) * 2, 16, 7680);
    const height = clamp(Math.round((customHeight || 720) / 2) * 2, 16, 4320);
    return { width, height };
  }
  const [aw, ah] = aspect.split(':').map(Number);
  const ratio = aw / ah;
  let width;
  let height;
  if (ratio >= 1) {
    height = Number(resolution) || 720;
    width = Math.round(height * ratio / 2) * 2;
  } else {
    width = Number(resolution) || 720;
    height = Math.round(width / ratio / 2) * 2;
  }
  return { width: Math.max(16, width), height: Math.max(16, height) };
}

export function parseTimestamp(value) {
  const normalized = value.trim().replace(',', '.');
  const parts = normalized.split(':').map(Number);
  if (parts.some(Number.isNaN)) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

export function parseCaptions(text) {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r/g, '');
  const blocks = clean.split(/\n{2,}/);
  const captions = [];
  for (const block of blocks) {
    const lines = block.split('\n').filter(line => line.trim());
    if (!lines.length) continue;
    if (/^WEBVTT/.test(lines[0])) continue;
    if (/^\d+$/.test(lines[0].trim())) lines.shift();
    const timingIndex = lines.findIndex(line => line.includes('-->'));
    if (timingIndex < 0) continue;
    const [startRaw, endRaw] = lines[timingIndex].split('-->').map(part => part.trim().split(/\s+/)[0]);
    const start = parseTimestamp(startRaw);
    const end = parseTimestamp(endRaw);
    const content = lines.slice(timingIndex + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (content && end > start) captions.push({ start, end, text: content });
  }
  return captions;
}

export function supportsMime(mime) {
  return globalThis.MediaRecorder?.isTypeSupported?.(mime) || false;
}

export function debounce(fn, delay = 300) {
  let timer;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
  wrapped.flush = (...args) => { clearTimeout(timer); return fn(...args); };
  wrapped.cancel = () => clearTimeout(timer);
  return wrapped;
}
