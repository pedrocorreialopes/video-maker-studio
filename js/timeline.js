// ============================================================
// Video Maker Studio – linha do tempo interativa
// Faixas independentes, arrastar, redimensionar, dividir, zoom,
// seleção múltipla e encaixe magnético.
// ============================================================
import { $, $$, clamp, fmtTime, niceStep, isTypingTarget, escapeHtml } from './utils.js';
import {
  state, emit, on, clipsOnTrack, findClip, clipEnd, projectDuration, touch, commit,
  select, findFreeStart, projectSize,
} from './state.js';
import { TRACKS, TRACK_MAP, isAudioTrack } from './defs.js';
import { addMediaToTimeline, getUrl } from './media.js';
import { audioEngine } from './audio.js';

const HEAD_W = () => (window.innerWidth <= 760 ? 62 : 104);
const trackEls = new Map();
let clipsLayer = null;
let drag = null;

export function initTimeline() {
  buildTracks();
  const ruler = $('#tlRuler');
  const scroll = $('#tlScroll');

  // ---- régua: clicar/arrastar move o playhead ----
  let scrubbing = false;
  const scrubTo = (clientX) => {
    const rect = ruler.getBoundingClientRect();
    const t = clamp((clientX - rect.left) / state.pxPerSec, 0, Math.max(1, projectDuration() + 5));
    emit('seek', t);
  };
  ruler.addEventListener('pointerdown', (e) => {
    scrubbing = true;
    ruler.setPointerCapture(e.pointerId);
    scrubTo(e.clientX);
  });
  ruler.addEventListener('pointermove', (e) => { if (scrubbing) scrubTo(e.clientX); });
  ruler.addEventListener('pointerup', () => { scrubbing = false; });
  ruler.addEventListener('pointercancel', () => { scrubbing = false; });

  // ---- ferramentas ----
  $('#tlZoom').addEventListener('input', (e) => emit('zoom', Number(e.target.value)));
  $('#tlZoomIn').addEventListener('click', () => emit('zoom', state.pxPerSec * 1.3));
  $('#tlZoomOut').addEventListener('click', () => emit('zoom', state.pxPerSec / 1.3));
  $('#tlFit').addEventListener('click', () => {
    const avail = scroll.clientWidth - HEAD_W() - 30;
    const dur = Math.max(5, projectDuration() + 1);
    emit('zoom', clamp(avail / dur, 8, 400));
  });
  $('#tlSplit').addEventListener('click', () => emit('split'));
  $('#tlDup').addEventListener('click', () => emit('duplicate'));
  $('#tlDel').addEventListener('click', () => emit('delete'));
  $('#tlCopy').addEventListener('click', () => emit('copy'));

  // ---- cliques nos clipes (seleção) ----
  $('#tlTracks').addEventListener('pointerdown', onClipPointerDown);

  // ---- drag & drop da biblioteca ----
  const scrollEl = $('#tlScroll');
  scrollEl.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('application/x-vms-media') && !e.dataTransfer.types.includes('application/x-vms-clip')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const { track } = trackAtPoint(e.clientX, e.clientY);
    trackEls.forEach((el, id) => el.classList.toggle('drop-ok', id === track));
  });
  scrollEl.addEventListener('dragleave', () => trackEls.forEach((el) => el.classList.remove('drop-ok')));
  scrollEl.addEventListener('drop', async (e) => {
    e.preventDefault();
    trackEls.forEach((el) => el.classList.remove('drop-ok'));
    const { track, time } = trackAtPoint(e.clientX, e.clientY);
    if (!track) return;
    const mediaId = e.dataTransfer.getData('application/x-vms-media');
    if (mediaId) { await dropMediaOnTrack(mediaId, track, time); return; }
    const clipId = e.dataTransfer.getData('application/x-vms-clip');
    if (clipId) moveClipToTrack(clipId, track, time);
  });

  on('clips', () => { renderTimeline(); renderPlayhead(); updateDurationLabel(); });
  on('selection', () => updateSelectionClasses());
  on('zoom', () => { const z = $('#tlZoom'); if (z) z.value = String(state.pxPerSec); renderTimeline(); renderPlayhead(); updateDurationLabel(); });
  on('project', () => { renderTimeline(); renderPlayhead(); updateDurationLabel(); });
  on('waveform', () => redrawWaves());
  window.addEventListener('resize', () => { renderPlayhead(); if (drag) drag = null; });
}

function buildTracks() {
  const wrap = $('#tlTracks');
  wrap.innerHTML = '';
  trackEls.clear();
  // faixas exibidas de cima para baixo: texto, imagem, vídeo, efeitos, narração, música
  const order = ['text', 'image', 'video', 'sfx', 'voice', 'music'];
  for (const id of order) {
    const def = TRACK_MAP[id];
    const row = document.createElement('div');
    row.className = 'tl-row';
    row.dataset.track = id;
    const head = document.createElement('div');
    head.className = 'tl-head';
    head.innerHTML = `<i class="fa-solid ${def.icon}"></i><span>${escapeHtml(def.label)}</span>`;
    const track = document.createElement('div');
    track.className = 'tl-track';
    track.dataset.track = id;
    const bg = document.createElement('div');
    bg.className = 'tl-track-bg';
    track.appendChild(bg);
    row.append(head, track);
    wrap.appendChild(row);
    trackEls.set(id, track);
  }
  clipsLayer = null;
}

function timelineWidthPx() {
  const dur = Math.max(projectDuration(), state.time) + 12;
  return Math.max(600, Math.ceil(dur * state.pxPerSec));
}

export function renderTimeline() {
  if (!state.project) return;
  const width = timelineWidthPx();
  const ppx = state.pxPerSec;

  // largura total da área rolável (cabeçalho fixo + trilhas)
  const inner = $('#tlInner');
  if (inner) inner.style.width = `${HEAD_W() + width}px`;

  // régua
  const ruler = $('#tlRuler');
  ruler.style.width = `${width}px`;
  const step = niceStep(70, ppx);
  const sub = step / (step >= 5 ? 5 : 4);
  const dur = Math.max(projectDuration(), state.time);
  let html = '';
  const maxT = Math.max(width / ppx, dur + 2);
  for (let t = 0; t <= maxT; t += sub) {
    const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
    const x = Math.round(t * ppx);
    html += `<div class="tl-tick ${major ? 'major' : ''}" style="left:${x}px">${major ? `<span>${fmtTime(t, false)}</span>` : ''}</div>`;
  }
  ruler.innerHTML = html;

  // faixas
  let hasClips = false;
  for (const [id, track] of trackEls) {
    track.style.width = `${width}px`;
    track.querySelector('.tl-track-bg').style.setProperty('--grid-step', `${Math.max(20, step * ppx)}px`);
    // remove clipes antigos
    track.querySelectorAll('.tl-clip').forEach((n) => n.remove());
    const clips = clipsOnTrack(id).sort((a, b) => a.start - b.start);
    // distribui clipes sobrepostos em camadas (linhas) dentro da faixa
    const lanes = [];
    const laneOf = new Map();
    for (const c of clips) {
      let li = lanes.findIndex((end) => end <= c.start + 0.002);
      if (li < 0) { lanes.push(0); li = lanes.length - 1; }
      lanes[li] = c.start + c.duration;
      laneOf.set(c.id, li);
    }
    const laneCount = Math.max(1, lanes.length);
    const th = track.clientHeight || 50;
    const laneH = (th - 8) / laneCount;
    for (const c of clips) {
      hasClips = true;
      const el = makeClipEl(c);
      const li = laneOf.get(c.id) || 0;
      if (laneCount > 1) {
        el.style.top = `${4 + li * laneH + 1}px`;
        el.style.height = `${Math.max(10, laneH - 3)}px`;
        el.style.bottom = 'auto';
        if (laneH < 24) el.classList.add('slim');
      }
      track.appendChild(el);
    }
  }
  const hint = $('#tlHint');
  if (!hasClips && !hint) {
    const d = document.createElement('div');
    d.id = 'tlHint';
    d.className = 'tl-empty-hint';
    d.textContent = 'Arraste mídias da biblioteca para cá, ou dê um duplo clique em uma mídia.';
    $('#tlInner').appendChild(d);
  } else if (hasClips && hint) hint.remove();
  updateSelectionClasses();
  redrawWaves();
}

function clipIcon(c) {
  if (c.track === 'text') return 'fa-font';
  if (c.track === 'music') return 'fa-music';
  if (c.track === 'voice') return 'fa-microphone';
  if (c.track === 'sfx') return 'fa-bolt';
  if (c.track === 'image') return c.gen?.type === 'emoji' ? 'fa-face-smile' : 'fa-image';
  return 'fa-video';
}

function makeClipEl(c) {
  const ppx = state.pxPerSec;
  const el = document.createElement('div');
  el.className = `tl-clip track-${c.track} media-${c.mediaKind || 'none'}${state.selection.has(c.id) ? ' selected' : ''}${(c.speed || 1) !== 1 ? ' speed' : ''}`;
  el.dataset.id = c.id;
  el.style.left = `${c.start * ppx}px`;
  el.style.width = `${Math.max(10, c.duration * ppx)}px`;
  el.title = `${c.name || 'Clipe'} • ${fmtTime(c.start, false)} → ${fmtTime(c.start + c.duration, false)}`;
  let inner = '';
  if (c.thumb && (c.track === 'video' || c.track === 'image')) {
    inner += `<div class="thumbstrip" style="background-image:url('${c.thumb}')"></div>`;
  }
  if (isAudioTrack(c.track)) {
    inner += `<canvas class="clip-wave" data-wave="${c.id}"></canvas>`;
  }
  inner += `<div class="clip-shade"></div>`;
  const speedTag = (c.speed || 1) !== 1 ? ` data-speed="${(c.speed).toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}×"` : '';
  inner += `<div class="clip-label"${speedTag}><i class="fa-solid ${clipIcon(c)}"></i><span>${escapeHtml(c.name || c.text?.content?.slice(0, 30) || 'Clipe')}</span></div>`;
  if (c.muted) inner += `<div class="clip-off"></div>`;
  if (c.transitionIn && c.transitionIn.type && c.transitionIn.type !== 'none') inner += `<span class="clip-badge">⇄</span>`;
  inner += '<div class="handle l" data-handle="l"></div><div class="handle r" data-handle="r"></div>';
  el.innerHTML = inner;
  return el;
}

function redrawWaves() {
  if (!state.project) return;
  $$('.clip-wave').forEach((cv) => {
    const clip = findClip(cv.dataset.wave);
    if (!clip) return;
    const peaks = audioEngine.getPeaks(clip.mediaId, 300);
    const w = Math.max(2, Math.round(cv.clientWidth || clip.duration * state.pxPerSec));
    const h = Math.max(2, Math.round(cv.clientHeight || 30));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, w, h);
    if (!peaks) return;
    const media = state.project.media.find((m) => m.id === clip.mediaId);
    const bufDur = audioEngine.getBuffer(clip.mediaId)?.duration || media?.duration || 1;
    const speed = clip.speed || 1;
    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    const barW = 2, gap = 1;
    for (let x = 0; x < w; x += barW + gap) {
      const tInClip = (x / Math.max(1, w)) * clip.duration; // segundos na timeline
      let srcT = clip.inPoint + tInClip * speed;
      if (clip.loop) srcT = srcT % bufDur;
      if (srcT < 0 || srcT > bufDur) continue;
      const idx = Math.min(peaks.length - 1, Math.floor((srcT / bufDur) * peaks.length));
      const v = peaks[idx];
      const bh = Math.max(1, v * (h - 4));
      ctx.fillRect(x, (h - bh) / 2, barW, bh);
    }
  });
}

function updateSelectionClasses() {
  if (!state.project) return;
  $$('.tl-clip').forEach((el) => el.classList.toggle('selected', state.selection.has(el.dataset.id)));
  const count = state.selection.size;
  const dur = projectDuration();
  $('#tlSplit').disabled = count === 0;
  $('#tlDup').disabled = count === 0;
  $('#tlDel').disabled = count === 0;
  $('#tlCopy').disabled = count === 0;
  const info = $('#tlDuration');
  if (info) info.textContent = fmtTime(dur);
}

export function updateDurationLabel() {
  const info = $('#tlDuration');
  if (info) info.textContent = fmtTime(projectDuration());
}

export function renderPlayhead() {
  const ph = $('#tlPlayhead');
  if (!ph) return;
  ph.style.left = `${HEAD_W() + state.time * state.pxPerSec}px`;
}

export function scrollToPlayhead(smooth = false) {
  const sc = $('#tlScroll');
  if (!sc) return;
  const x = state.time * state.pxPerSec;
  const left = HEAD_W();
  const visibleStart = sc.scrollLeft;
  const visibleEnd = sc.scrollLeft + sc.clientWidth - HEAD_W();
  if (x < visibleStart || x > visibleEnd - 40) {
    sc.scrollTo({ left: Math.max(0, x - (sc.clientWidth - left) * 0.35), behavior: smooth ? 'smooth' : 'auto' });
  }
}

function trackAtPoint(clientX, clientY) {
  const sc = $('#tlScroll');
  const rect = sc.getBoundingClientRect();
  let track = null;
  for (const [id, el] of trackEls) {
    const r = el.getBoundingClientRect();
    if (clientY >= r.top && clientY <= r.bottom) { track = id; break; }
  }
  if (!track) {
    // caso esteja acima/abaixo das faixas, usa a mais próxima
    let best = null, bestDist = Infinity;
    for (const [id, el] of trackEls) {
      const r = el.getBoundingClientRect();
      const d = Math.abs(clientY - (r.top + r.bottom) / 2);
      if (d < bestDist) { bestDist = d; best = id; }
    }
    track = best;
  }
  const x = clientX - rect.left + sc.scrollLeft - HEAD_W();
  const time = Math.max(0, x / state.pxPerSec);
  return { track, time };
}

function canGoToTrack(clip, track) {
  if (clip.track === track) return true;
  if (clip.track === 'video') return track === 'video';
  if (clip.track === 'image') return track === 'image';
  if (clip.track === 'text') return track === 'text';
  if (isAudioTrack(clip.track)) return isAudioTrack(track);
  return false;
}

function dropMediaOnTrack(mediaId, track, time) {
  (async () => {
    const meta = state.project.media.find((m) => m.id === mediaId);
    if (!meta) return;
    // valida compatibilidade
    let target = track;
    if (track === 'video' && meta.kind !== 'video') target = meta.kind === 'image' ? 'image' : 'music';
    if (track === 'image' && meta.kind !== 'image') target = meta.kind === 'video' ? 'video' : 'music';
    if (track === 'text') target = meta.kind === 'image' ? 'image' : meta.kind === 'video' ? 'video' : 'music';
    if (isAudioTrack(track) && meta.kind !== 'audio') target = meta.kind === 'video' ? 'video' : 'image';
    const clip = await addMediaToTimeline(mediaId, { track: target, start: Math.max(0, time) });
    if (clip) { commit('Adicionar clipe'); emit('clip-added', clip); }
  })();
}

function moveClipToTrack(clipId, track, time) {
  const c = findClip(clipId);
  if (!c || !canGoToTrack(c, track)) return;
  c.track = track;
  c.start = findFreeStart(track, Math.max(0, time), c.duration, [c.id]);
  touch(); commit('Mover clipe'); emit('clips');
}

// ---------------- Interação de arrastar / redimensionar ----------------
function onClipPointerDown(e) {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  const clipEl = e.target.closest('.tl-clip');
  if (!clipEl) {
    // clique em área vazia: limpa seleção e move o playhead
    const trackEl = e.target.closest('.tl-track');
    if (trackEl) {
      if (!e.shiftKey && !e.ctrlKey && !e.metaKey) select([]);
      const r = trackEl.getBoundingClientRect();
      const t = Math.max(0, (e.clientX - r.left) / state.pxPerSec);
      emit('seek', t);
    }
    return;
  }
  e.preventDefault();
  const id = clipEl.dataset.id;
  const clip = findClip(id);
  if (!clip) return;
  const handle = e.target.closest('.handle')?.dataset.handle || null;

  // seleção
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    if (state.selection.has(id)) state.selection.delete(id); else state.selection.add(id);
    emit('selection');
  } else if (!state.selection.has(id)) {
    select([id]);
  }
  if (!state.selection.has(id)) return;

  const ppx = state.pxPerSec;
  const selected = state.project.clips.filter((c) => state.selection.has(c.id));
  const originals = new Map(selected.map((c) => [c.id, { start: c.start, duration: c.duration, inPoint: c.inPoint, track: c.track }]));
  drag = {
    mode: handle ? `resize-${handle}` : 'move',
    pointerId: e.pointerId,
    startX: e.clientX,
    startY: e.clientY,
    clipId: id,
    originals,
    moved: false,
    lastValid: new Map(selected.map((c) => [c.id, { start: c.start, track: c.track, duration: c.duration, inPoint: c.inPoint }])),
  };
  clipEl.classList.add('dragging');
  try { clipEl.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
}

function snappingCandidates(excludeIds) {
  const cands = [0, state.time];
  for (const c of state.project.clips) {
    if (excludeIds.includes(c.id)) continue;
    cands.push(c.start, c.start + c.duration);
  }
  return cands;
}

function snapTime(t, cands, threshold) {
  let best = t, bestDist = threshold;
  for (const c of cands) {
    const d = Math.abs(c - t);
    if (d < bestDist) { bestDist = d; best = c; }
  }
  return best;
}

function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const dxSec = (e.clientX - drag.startX) / state.pxPerSec;
  if (!drag.moved && Math.abs(e.clientX - drag.startX) < 3 && Math.abs(e.clientY - drag.startY) < 6) return;
  drag.moved = true;

  const ids = Array.from(drag.originals.keys());
  const primary = findClip(drag.clipId);
  if (!primary) return;
  const snapThreshold = 7 / state.pxPerSec;

  if (drag.mode === 'move') {
    // faixa de destino (só para o clipe primário)
    let targetTrack = drag.originals.get(primary.id).track;
    const { track } = trackAtPoint(e.clientX, e.clientY);
    if (track && canGoToTrack(primary, track)) targetTrack = track;

    // posição com snap (baseada no clipe primário)
    const orig = drag.originals.get(primary.id);
    let newStart = Math.max(0, orig.start + dxSec);
    const cands = snappingCandidates(ids);
    const snappedStart = snapTime(newStart, cands, snapThreshold);
    const snappedEnd = snapTime(newStart + orig.duration, cands, snapThreshold) - orig.duration;
    if (Math.abs(snappedStart - newStart) < snapThreshold) newStart = snappedStart;
    else if (Math.abs(snappedEnd - newStart) < snapThreshold) newStart = snappedEnd;
    const delta = newStart - orig.start;

    for (const id of ids) {
      const c = findClip(id); if (!c) continue;
      const o = drag.originals.get(id);
      c.start = Math.max(0, Math.round((o.start + delta) * 1000) / 1000);
    }
    if (targetTrack !== primary.track) {
      primary.track = targetTrack;
      // re-renderiza para mover o elemento de faixa
      renderTimeline();
      const el = document.querySelector(`.tl-clip[data-id="${primary.id}"]`);
      el?.classList.add('dragging');
    }
    // atualiza posições no DOM
    for (const id of ids) {
      const c = findClip(id); if (!c) continue;
      const el = document.querySelector(`.tl-clip[data-id="${id}"]`);
      if (el) el.style.left = `${c.start * state.pxPerSec}px`;
    }
  } else if (drag.mode === 'resize-l' || drag.mode === 'resize-r') {
    const c = primary;
    const o = drag.originals.get(c.id);
    const minLen = 0.15;
    const cands = snappingCandidates(ids);
    if (drag.mode === 'resize-l') {
      let newStart = clamp(o.start + dxSec, 0, o.start + o.duration - minLen);
      const sn = snapTime(newStart, cands, snapThreshold);
      if (Math.abs(sn - newStart) < snapThreshold) newStart = sn;
      newStart = clamp(newStart, 0, o.start + o.duration - minLen);
      const deltaStart = newStart - o.start;
      const maxLeft = o.inPoint; // não pode recuar antes do início da mídia
      const minStartAllowed = o.start - (c.mediaKind === 'image' ? 0 : maxLeft / (c.speed || 1));
      const finalStart = Math.max(newStart, minStartAllowed);
      const d = finalStart - o.start;
      c.start = Math.round(finalStart * 1000) / 1000;
      c.duration = Math.round((o.duration - d) * 1000) / 1000;
      if (c.mediaKind === 'video' || c.mediaKind === 'audio' || isAudioTrack(c.track)) {
        c.inPoint = Math.max(0, o.inPoint + d * (c.speed || 1));
      }
      if (c.mediaKind === 'image') c.inPoint = 0;
    } else {
      let newEnd = o.start + o.duration + dxSec;
      const sn = snapTime(newEnd, cands, snapThreshold);
      if (Math.abs(sn - newEnd) < snapThreshold) newEnd = sn;
      newEnd = Math.max(o.start + minLen, newEnd);
      let dur = newEnd - o.start;
      // limite pelo tamanho da mídia (se não for loop)
      const media = state.project.media.find((m) => m.id === c.mediaId);
      if (media && media.kind !== 'image' && !c.loop && c.track !== 'text') {
        const maxDur = Math.max(minLen, (media.duration - c.inPoint) / (c.speed || 1));
        dur = Math.min(dur, maxDur);
      }
      c.duration = Math.round(dur * 1000) / 1000;
    }
    const el = document.querySelector(`.tl-clip[data-id="${c.id}"]`);
    if (el) {
      el.style.left = `${c.start * state.pxPerSec}px`;
      el.style.width = `${Math.max(10, c.duration * state.pxPerSec)}px`;
    }
    redrawWaves();
    emit('clip-live', c);
  }
  emit('scrub-preview', drag.clipId);
}

function onPointerUp(e) {
  if (!drag) return;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
  window.removeEventListener('pointercancel', onPointerUp);
  const wasMoved = drag.moved;
  const primary = findClip(drag.clipId);
  const before = drag.originals;
  drag = null;
  document.querySelectorAll('.tl-clip.dragging').forEach((el) => el.classList.remove('dragging'));
  if (!wasMoved) return;
  // valida sobreposições: resolve empurrando (mantendo o resultado mais próximo)
  resolveOverlaps(before);
  if (primary) emit('clip-changed', primary);
  commit('Editar clipe');
  emit('clips');
}

function resolveOverlaps(before) {
  // Garante que clipes na mesma faixa não fiquem sobrepostos.
  // Clipes que NÃO foram movidos têm prioridade e permanecem onde estavam.
  const movedIds = new Set(before.keys());
  for (const id of movedIds) {
    const c = findClip(id);
    if (!c || c.track === 'text') continue;
    const others = state.project.clips
      .filter((o) => o.track === c.track && o.id !== c.id && !movedIds.has(o.id))
      .sort((a, b) => a.start - b.start);
    let start = Math.max(0, c.start);
    for (let pass = 0; pass < 30; pass++) {
      let clash = null;
      for (const o of others) {
        if (start < o.start + o.duration - 0.01 && start + c.duration > o.start + 0.01) { clash = o; break; }
      }
      if (!clash) break;
      // tenta encaixar antes do clipe em conflito; se não couber, vai para depois
      const beforeStart = clash.start - c.duration;
      if (beforeStart >= 0 && (start + c.duration > clash.start)) {
        // verifica se antes não bate com outro
        const prevClash = others.find((o) => beforeStart < o.start + o.duration - 0.01 && beforeStart + c.duration > o.start + 0.01);
        if (!prevClash) { start = beforeStart; break; }
      }
      start = clash.start + clash.duration;
    }
    c.start = Math.round(start * 1000) / 1000;
  }
  // Também garante que clipes movidos entre si não se sobreponham
  const byTrack = {};
  for (const id of movedIds) {
    const c = findClip(id); if (!c) continue;
    (byTrack[c.track] = byTrack[c.track] || []).push(c);
  }
  for (const list of Object.values(byTrack)) {
    if (list[0]?.track === 'text') continue;
    list.sort((a, b) => a.start - b.start);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1], cur = list[i];
      if (cur.start < prev.start + prev.duration - 0.01) {
        // usa a posição original para desempatar
        const o = before.get(cur.id);
        const oPrev = before.get(prev.id);
        if (o && oPrev && o.start < oPrev.start) {
          prev.start = cur.start + cur.duration;
        } else {
          cur.start = prev.start + prev.duration;
        }
      }
    }
  }
}

// ---------------- Selecionar todos / limpar ----------------
export function selectAllClips() {
  select(state.project.clips.map((c) => c.id));
}

/** Atualiza rapidamente a posição/tamanho de um clipe no DOM (durante edições no inspetor) */
export function refreshClipEl(clipId) {
  const c = findClip(clipId);
  if (!c) return;
  const el = document.querySelector(`.tl-clip[data-id="${clipId}"]`);
  if (!el) return;
  el.style.left = `${c.start * state.pxPerSec}px`;
  el.style.width = `${Math.max(10, c.duration * state.pxPerSec)}px`;
  const label = el.querySelector('.clip-label span');
  if (label && c.name && label.textContent !== c.name) label.textContent = c.name;
  redrawWaves();
}
