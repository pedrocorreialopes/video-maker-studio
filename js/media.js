// ============================================================
// Video Maker Studio – biblioteca de mídias
// Importação, miniaturas, metadados, ondas sonoras e object URLs
// ============================================================
import { uid, fmtBytes, fmtDurationShort, clamp, toast, escapeHtml, $ } from './utils.js';
import { state, addMediaMeta, removeMedia, emit, mediaById } from './state.js';
import * as db from './db.js';
import { audioEngine } from './audio.js';

const urlCache = new Map();   // mediaId -> object URL
const blobCache = new Map();  // mediaId -> Blob (LRU leve)
const loadingIds = new Set();

export const KIND_LABEL = { video: 'Vídeo', image: 'Imagem', audio: 'Áudio' };
export const KIND_ICON = { video: 'fa-film', image: 'fa-image', audio: 'fa-music' };

// ---------- Compatibilidade por extensão / MIME ----------
const EXT_KIND = {
  mp4: 'video', webm: 'video', mov: 'video', m4v: 'video', ogv: 'video', mkv: 'video', avi: 'video',
  jpg: 'image', jpeg: 'image', png: 'image', gif: 'image', webp: 'image', bmp: 'image', avif: 'image', svg: 'image',
  mp3: 'audio', wav: 'audio', aac: 'audio', ogg: 'audio', m4a: 'audio', flac: 'audio', opus: 'audio',
};

export function guessKind(file) {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  if (EXT_KIND[ext]) return EXT_KIND[ext];
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('audio/')) return 'audio';
  return null;
}

function kindFromMeta(meta) {
  if (meta.kind) return meta.kind;
  if (meta.mime?.startsWith('video')) return 'video';
  if (meta.mime?.startsWith('image')) return 'image';
  if (meta.mime?.startsWith('audio')) return 'audio';
  return null;
}

// ---------- Armazenamento em memória / IndexedDB ----------
export async function getBlob(mediaId) {
  if (blobCache.has(mediaId)) return blobCache.get(mediaId);
  const blob = await db.getMediaBlob(mediaId);
  if (blob) {
    blobCache.set(mediaId, blob);
    if (blobCache.size > 24) {
      const first = blobCache.keys().next().value;
      if (first !== mediaId) blobCache.delete(first);
    }
  }
  return blob;
}

export async function getUrl(mediaId) {
  if (urlCache.has(mediaId)) return urlCache.get(mediaId);
  const blob = await getBlob(mediaId);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(mediaId, url);
  return url;
}

export async function putMedia(meta, blob) {
  if (blob) {
    await db.putMediaBlob(meta.id, blob);
    blobCache.set(meta.id, blob);
    const url = URL.createObjectURL(blob);
    urlCache.set(meta.id, url);
  }
  addMediaMeta(meta);
  return meta;
}

/** Remove da biblioteca e (se não usado por nenhum clipe) do banco */
export async function deleteMedia(mediaId) {
  const used = state.project.clips.some((c) => c.mediaId === mediaId);
  const meta = mediaById(mediaId);
  if (used) {
    // Remove os clipes que usam a mídia para manter consistência
    state.project.clips = state.project.clips.filter((c) => {
      if (c.mediaId === mediaId) state.selection.delete(c.id);
      return c.mediaId !== mediaId;
    });
  }
  removeMedia(mediaId);
  if (urlCache.has(mediaId)) { URL.revokeObjectURL(urlCache.get(mediaId)); urlCache.delete(mediaId); }
  blobCache.delete(mediaId);
  try { await db.deleteMediaBlob(mediaId); } catch { /* ignore */ }
  if (meta) toast(`"${meta.name}" foi removida da biblioteca.`, 'info', 2200);
}

export async function hydrateProjectMedia(project) {
  // Carrega blobs em cache a partir do IndexedDB para o projeto aberto
  for (const m of project.media || []) {
    if (m.kind === 'audio' || m.kind === 'video' || m.kind === 'image') {
      const blob = await getBlob(m.id).catch(() => null);
      if (blob && m.kind === 'audio') {
        // pré-carrega buffers de áudio para ondas e reprodução
        audioEngine.loadBuffer(m.id, blob).then(() => emit('waveform', m.id)).catch(() => {});
      }
    }
  }
  emit('media');
}

// ---------- Extração de metadados ----------
function loadVideoMeta(url) {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.playsInline = true;
    const timer = setTimeout(() => { cleanup(); reject(new Error('Tempo esgotado ao ler vídeo.')); }, 20000);
    const cleanup = () => { clearTimeout(timer); v.removeAttribute('src'); v.load?.(); };
    v.onloadedmetadata = () => {
      const meta = { duration: isFinite(v.duration) ? v.duration : 5, width: v.videoWidth, height: v.videoHeight };
      // tenta capturar miniatura
      let done = false;
      const finish = (thumb) => {
        if (done) return; done = true;
        cleanup(); resolve({ ...meta, thumb });
      };
      v.onseeked = () => {
        try {
          const c = document.createElement('canvas');
          const w = 160; const h = Math.max(2, Math.round(w * (v.videoHeight / v.videoWidth || 0.5625)));
          c.width = w; c.height = h;
          c.getContext('2d').drawImage(v, 0, 0, w, h);
          finish(c.toDataURL('image/jpeg', 0.7));
        } catch { finish(null); }
      };
      v.onerror = () => finish(null);
      try { v.currentTime = Math.min(0.2, (meta.duration || 1) / 2); } catch { finish(null); }
      setTimeout(() => finish(null), 4000);
    };
    v.onerror = () => { cleanup(); reject(new Error('Formato de vídeo não suportado pelo navegador.')); };
    v.src = url;
  });
}

function loadImageMeta(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || 1600, h = img.naturalHeight || 900;
      let thumb = null;
      try {
        const c = document.createElement('canvas');
        const tw = 160; const th = Math.max(2, Math.round(tw * (h / w)));
        c.width = tw; c.height = th;
        const ctx = c.getContext('2d');
        ctx.drawImage(img, 0, 0, tw, th);
        thumb = c.toDataURL('image/jpeg', 0.72);
      } catch { thumb = null; }
      resolve({ width: w, height: h, duration: 0, thumb });
    };
    img.onerror = () => reject(new Error('Imagem inválida ou formato não suportado.'));
    img.src = url;
  });
}

async function loadAudioMeta(mediaId, blob) {
  const ctx = await audioEngine.ensure();
  if (!ctx) throw new Error('Web Audio API não disponível.');
  const buffer = await audioEngine.loadBuffer(mediaId, blob);
  if (!buffer) throw new Error('Não foi possível decodificar o áudio.');
  return { duration: buffer.duration, sampleRate: buffer.sampleRate, channels: buffer.numberOfChannels };
}

// ---------- Importação ----------
/**
 * Importa um File do computador; retorna meta ou lança erro.
 */
export async function importFile(file, { silent = false } = {}) {
  const kind = guessKind(file);
  if (!kind) {
    const err = new Error(`Formato não suportado: ${file.name}`);
    if (!silent) toast(err.message, 'warn');
    return { error: err };
  }
  if (file.size > 2 * 1024 ** 3) {
    const err = new Error(`Arquivo muito grande (${fmtBytes(file.size)}): ${file.name}`);
    if (!silent) toast(err.message, 'warn');
    return { error: err };
  }
  const id = uid('med');
  let url = null;
  try {
    if (kind === 'video') {
      url = URL.createObjectURL(file);
      const meta = await loadVideoMeta(url);
      if (!meta.width || !meta.height) throw new Error('Vídeo sem dimensões válidas.');
      const record = {
        id, name: file.name, kind: 'video', mime: file.type || 'video/mp4', size: file.size,
        duration: clamp(meta.duration || 5, 0.1, 6 * 3600), width: meta.width, height: meta.height,
        thumb: meta.thumb, createdAt: Date.now(), source: 'import',
      };
      URL.revokeObjectURL(url);
      return await putMedia(record, file);
    }
    if (kind === 'image') {
      url = URL.createObjectURL(file);
      const meta = await loadImageMeta(url);
      const record = {
        id, name: file.name, kind: 'image', mime: file.type || 'image/png', size: file.size,
        duration: 5, width: meta.width, height: meta.height, thumb: meta.thumb,
        createdAt: Date.now(), source: 'import',
      };
      URL.revokeObjectURL(url);
      return await putMedia(record, file);
    }
    // áudio
    const record = {
      id, name: file.name, kind: 'audio', mime: file.type || 'audio/mpeg', size: file.size,
      duration: 0, width: 0, height: 0, thumb: null, createdAt: Date.now(), source: 'import',
    };
    // adiciona primeiro para obter cache de buffer
    await db.putMediaBlob(id, file);
    blobCache.set(id, file);
    try {
      const meta = await loadAudioMeta(id, file);
      record.duration = clamp(meta.duration, 0.05, 3 * 3600);
      record.sampleRate = meta.sampleRate;
    } catch (err) {
      // Não foi possível decodificar (ex.: codec não suportado) – remove
      blobCache.delete(id);
      await db.deleteMediaBlob(id).catch(() => {});
      throw new Error(`Áudio não suportado pelo navegador: ${file.name}`);
    }
    const peaks = audioEngine.getPeaks(id, 300);
    if (peaks) record.peaks = Array.from(peaks, (v) => Math.round(v * 1000) / 1000);
    url = URL.createObjectURL(file);
    urlCache.set(id, url);
    addMediaMeta(record);
    emit('waveform', id);
    return record;
  } catch (err) {
    if (url) URL.revokeObjectURL(url);
    console.warn('[importar]', file.name, err);
    if (!silent) toast(`Não foi possível importar "${file.name}": ${err.message}`, 'error', 4200);
    return { error: err };
  }
}

/** Importa vários arquivos com retorno de progresso */
export async function importFiles(files, onProgress = null) {
  const list = Array.from(files || []);
  if (!list.length) return { ok: 0, fail: 0 };
  let ok = 0, fail = 0;
  for (let i = 0; i < list.length; i++) {
    onProgress?.(i, list.length, list[i].name);
    const res = await importFile(list[i]);
    if (res && res.error) fail++; else if (res) ok++;
    await new Promise((r) => setTimeout(r, 0));
  }
  onProgress?.(list.length, list.length, '');
  if (ok && fail) toast(`${ok} arquivo(s) importado(s), ${fail} com erro.`, 'warn');
  else if (ok) toast(`${ok} arquivo(s) importado(s) com sucesso.`, 'ok', 2200);
  else if (fail) toast(`Nenhum arquivo pôde ser importado (${fail} com erro).`, 'error');
  return { ok, fail };
}

// ---------- Criação de mídias geradas ----------
export async function createGeneratedImage({ name, dataUrl, width = 1600, height = 900, duration = 5 }) {
  const blob = await (await fetch(dataUrl)).blob();
  const id = uid('gen');
  // miniatura
  let thumb = null;
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
    const c = document.createElement('canvas');
    const tw = 160, th = Math.max(2, Math.round(tw * (height / width)));
    c.width = tw; c.height = th;
    c.getContext('2d').drawImage(img, 0, 0, tw, th);
    thumb = c.toDataURL('image/jpeg', 0.72);
  } catch { thumb = null; }
  const record = {
    id, name, kind: 'image', mime: 'image/svg+xml', size: blob.size, duration,
    width, height, thumb, createdAt: Date.now(), source: 'generated',
  };
  // Evita duplicar mídias geradas com o mesmo nome no projeto
  const existing = state.project.media.find((m) => m.source === 'generated' && m.name === name && m.mime === 'image/svg+xml');
  if (existing) return existing;
  return putMedia(record, blob);
}

export async function createGeneratedAudio({ name, key, duration, blob, description = '' }) {
  const existing = state.project.media.find((m) => m.source === 'generated' && m.sampleKey === key);
  if (existing) return existing;
  const id = uid('gen');
  const record = {
    id, name, kind: 'audio', mime: 'audio/wav', size: blob.size, duration,
    width: 0, height: 0, thumb: null, createdAt: Date.now(), source: 'generated', sampleKey: key, description,
  };
  await db.putMediaBlob(id, blob);
  blobCache.set(id, blob);
  const buffer = await audioEngine.loadBuffer(id, blob);
  const peaks = audioEngine.getPeaks(id, 300);
  if (peaks) record.peaks = Array.from(peaks, (v) => Math.round(v * 1000) / 1000);
  urlCache.set(id, URL.createObjectURL(blob));
  addMediaMeta(record);
  emit('waveform', id);
  return record;
}

export function clearCaches() {
  for (const u of urlCache.values()) URL.revokeObjectURL(u);
  urlCache.clear();
  blobCache.clear();
}

// ---------- Renderização da biblioteca ----------
let filter = 'all';

export function setLibraryFilter(f) {
  filter = f;
  renderLibrary();
}

export function initLibraryUI() {
  const list = $('#mediaList');
  const search = null;
  $('#mediaFilters')?.addEventListener('click', (e) => {
    const btn = e.target.closest('.chip');
    if (!btn) return;
    filter = btn.dataset.filter;
    $('#mediaFilters .chip').forEach((c) => c.classList.toggle('active', c === btn));
    renderLibrary();
  });
  list?.addEventListener('click', async (e) => {
    const item = e.target.closest('.media-item');
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.closest('[data-act="add"]')) { addMediaToTimeline(id); return; }
    if (e.target.closest('[data-act="remove"]')) {
      const meta = mediaById(id);
      if (!meta) return;
      await deleteMedia(id);
      return;
    }
    if (e.target.closest('[data-act="preview"]')) { previewMedia(id); return; }
  });
  list?.addEventListener('dblclick', (e) => {
    const item = e.target.closest('.media-item');
    if (item) addMediaToTimeline(item.dataset.id);
  });
  list?.addEventListener('dragstart', (e) => {
    const item = e.target.closest('.media-item');
    if (!item) return;
    e.dataTransfer.setData('application/x-vms-media', item.dataset.id);
    e.dataTransfer.effectAllowed = 'copy';
  });
  renderLibrary();
}

export function renderLibrary() {
  const list = $('#mediaList');
  if (!list || !state.project) return;
  const media = state.project.media.slice().reverse();
  const filtered = media.filter((m) => filter === 'all' || m.kind === filter);
  list.innerHTML = filtered.map((m) => {
    const size = m.kind === 'image' ? `${m.width}×${m.height}` : m.kind === 'video' ? `${m.width}×${m.height} • ${fmtDurationShort(m.duration)}` : fmtDurationShort(m.duration);
    const thumb = m.thumb
      ? `<img src="${m.thumb}" alt="" loading="lazy">`
      : `<i class="fa-solid ${KIND_ICON[m.kind] || 'fa-file'}"></i>`;
    const badge = m.kind !== 'image' && m.duration ? `<span class="dur">${fmtDurationShort(m.duration)}</span>` : '';
    return `
      <div class="media-item" data-id="${m.id}" draggable="true" title="Arraste para a linha do tempo ou dê um duplo clique para adicionar">
        <div class="media-thumb">${thumb}${badge}</div>
        <div class="media-meta">
          <div class="media-name" title="${escapeHtml(m.name)}">${escapeHtml(m.name)}</div>
          <div class="media-sub"><span class="media-kind"><i class="fa-solid ${KIND_ICON[m.kind] || 'fa-file'}"></i>${KIND_LABEL[m.kind] || 'Arquivo'}</span> • ${escapeHtml(size)}</div>
        </div>
        <div class="media-actions">
          <button class="icon-btn" data-act="add" title="Adicionar à linha do tempo" aria-label="Adicionar à linha do tempo"><i class="fa-solid fa-plus"></i></button>
          <button class="icon-btn" data-act="preview" title="Visualizar/ouvir" aria-label="Visualizar"><i class="fa-solid fa-eye"></i></button>
          <button class="icon-btn" data-act="remove" title="Remover da biblioteca" aria-label="Remover"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      </div>`;
  }).join('');
  const empty = $('#mediaEmpty');
  if (empty) {
    empty.hidden = filtered.length > 0;
    empty.textContent = state.project.media.length ? 'Nenhuma mídia nesta categoria.' : 'Nenhuma mídia importada ainda. Arraste arquivos ou use a biblioteca de áudio e elementos.';
  }
}

/** Cria um clipe a partir de uma mídia e adiciona à timeline */
export async function addMediaToTimeline(mediaId, opts = {}) {
  const meta = mediaById(mediaId);
  if (!meta) return null;
  const { makeClip, addClip, findFreeStart } = await import('./state.js');
  let track = opts.track;
  if (!track) track = meta.kind === 'video' ? 'video' : meta.kind === 'image' ? 'image' : (opts.audioTrack || 'music');
  // valida tipo de faixa
  if (track === 'video' && meta.kind !== 'video') track = meta.kind === 'image' ? 'image' : 'music';
  if (track === 'image' && meta.kind !== 'image') track = meta.kind === 'video' ? 'video' : 'image';
  if (['music', 'voice', 'sfx'].includes(track) && meta.kind === 'image') track = 'music';
  const duration = meta.kind === 'image' ? (opts.duration || 5) : Math.max(0.1, meta.duration / 1);
  const desired = opts.start != null ? opts.start : state.time;
  const start = findFreeStart(track, desired, duration);
  const clip = makeClip(track, {
    name: meta.name,
    mediaId: meta.id,
    mediaKind: meta.kind,
    start,
    duration,
    inPoint: 0,
    thumb: meta.thumb || null,
    srcW: meta.width, srcH: meta.height,
    mediaDuration: meta.duration || 0,
  });
  if (opts.gen) clip.gen = { ...opts.gen };
  addClip(clip);
  return clip;
}

export function previewMedia(mediaId) {
  const meta = mediaById(mediaId);
  if (!meta) return;
  (async () => {
    const url = await getUrl(mediaId);
    if (!url) { toast('Arquivo não encontrado no armazenamento local.', 'error'); return; }
    import('./utils.js').then(({ openModal }) => {
      const body = meta.kind === 'image'
        ? `<img src="${url}" alt="${escapeHtml(meta.name)}" style="width:100%;border-radius:10px;display:block">`
        : meta.kind === 'video'
          ? `<video src="${url}" controls autoplay playsinline style="width:100%;border-radius:10px;background:#000;display:block"></video>`
          : `<audio src="${url}" controls autoplay style="width:100%;display:block"></audio>`;
      openModal({ title: meta.name, icon: KIND_ICON[meta.kind], body: `<div>${body}</div><p class="mini-note">${KIND_LABEL[meta.kind]} • ${meta.kind === 'image' ? `${meta.width}×${meta.height}` : fmtDurationShort(meta.duration)} • ${fmtBytes(meta.size)}</p>` });
    });
  })();
}
