// ============================================================
// Video Maker Studio – estado do projeto, histórico e persistência
// ============================================================
import { uid, deepClone, clamp } from './utils.js';
import { defaultClipProps, resolutionFor, VISUAL_TRACKS, AUDIO_TRACKS, isAudioTrack, TRACK_MAP } from './defs.js';
import * as db from './db.js';

export const state = {
  project: null,
  time: 0,
  playing: false,
  selection: new Set(),
  pxPerSec: 70,
  activeTool: 'media',
  dirty: false,
  clipboard: null,
  lastSavedAt: 0,
  trackHeights: {},
};

const undoStack = [];
const redoStack = [];
const listeners = new Set();

export function on(evt, fn) {
  const key = evt;
  listeners.add({ key, fn });
  return () => { for (const l of listeners) if (l.fn === fn) listeners.delete(l); };
}
export function emit(evt, payload) {
  for (const l of listeners) if (l.key === evt || l.key === '*') { try { l.fn(payload, evt); } catch (e) { console.error(e); } }
}

// ---------------- Projeto ----------------
export function createProjectData(name = 'Novo Projeto', settings = {}) {
  return {
    id: uid('prj'),
    name,
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    settings: {
      aspect: '16:9',
      resolution: '1080p',
      fps: 30,
      background: '#05070d',
      ...settings,
    },
    media: [],
    clips: [],
  };
}

export function projectSize() {
  const s = state.project?.settings || { aspect: '16:9', resolution: '1080p' };
  return resolutionFor(s.aspect, s.resolution);
}

export function setProject(project) {
  state.project = project;
  state.selection.clear();
  state.time = 0;
  undoStack.length = 0;
  redoStack.length = 0;
  emit('project');
}

export function mediaById(id) {
  return state.project?.media.find((m) => m.id === id) || null;
}

export function addMediaMeta(meta) {
  state.project.media.push(meta);
  emit('media');
}

export function removeMedia(mediaId) {
  const p = state.project;
  p.media = p.media.filter((m) => m.id !== mediaId);
  const removedClips = p.clips.filter((c) => c.mediaId === mediaId).map((c) => c.id);
  p.clips = p.clips.filter((c) => c.mediaId !== mediaId);
  removedClips.forEach((id) => state.selection.delete(id));
  emit('media');
  emit('clips');
}

// ---------------- Clipes ----------------
export function findClip(id) {
  return state.project?.clips.find((c) => c.id === id) || null;
}
export function clipEnd(c) {
  return c.start + c.duration;
}
export function projectDuration() {
  const p = state.project;
  if (!p || !p.clips.length) return 0;
  return Math.max(0, ...p.clips.map(clipEnd));
}

/** Meia duração máxima de um clipe de mídia (em timeline) */
export function maxTimelineDuration(clip) {
  return clip.duration;
}
export function mediaTimelineDuration(meta, speed = 1) {
  if (!meta) return 5;
  if (meta.kind === 'image' || meta.kind === 'generated-image') return 5;
  return Math.max(0.1, (meta.duration || 5) / clamp(speed, 0.1, 8));
}

export function clipsOnTrack(track) {
  return state.project.clips.filter((c) => c.track === track);
}

/** Encontra posição livre em uma faixa, empurrando para a direita se necessário */
export function findFreeStart(track, desired, duration, ignoreIds = []) {
  // A faixa de textos aceita sobreposição (títulos e legendas simultâneos em camadas)
  if (track === 'text') return Math.round(Math.max(0, desired) * 1000) / 1000;
  const others = clipsOnTrack(track).filter((c) => !ignoreIds.includes(c.id)).sort((a, b) => a.start - b.start);
  let start = Math.max(0, desired);
  let moved = true;
  let guard = 0;
  while (moved && guard < 200) {
    moved = false; guard++;
    for (const c of others) {
      const cs = c.start, ce = c.start + c.duration;
      // sobreposição com tolerância de 5 ms
      if (start < ce - 0.005 && start + duration > cs + 0.005) {
        start = ce;
        moved = true;
      }
    }
  }
  return Math.round(start * 1000) / 1000;
}

export function makeClip(track, props) {
  return defaultClipProps(track, { id: uid('clip'), ...props });
}

export function addClip(clip, { select = true, atEnd = false } = {}) {
  const p = state.project;
  if (atEnd) {
    const ends = clipsOnTrack(clip.track).map(clipEnd);
    clip.start = ends.length ? Math.max(...ends) : 0;
    clip.start = findFreeStart(clip.track, clip.start, clip.duration);
  }
  p.clips.push(clip);
  if (select) {
    state.selection.clear();
    state.selection.add(clip.id);
  }
  touch();
  emit('clips');
  return clip;
}

export function removeClips(ids) {
  const set = new Set(ids);
  state.project.clips = state.project.clips.filter((c) => !set.has(c.id));
  ids.forEach((id) => state.selection.delete(id));
  touch();
  emit('clips');
}

export function splitClip(id, atTime) {
  const c = findClip(id);
  if (!c) return null;
  const rel = atTime - c.start;
  const minLen = 0.1;
  if (rel < minLen || rel > c.duration - minLen) return null;
  const right = deepClone(c);
  right.id = uid('clip');
  right.start = atTime;
  right.duration = c.duration - rel;
  if (c.mediaKind === 'video' || c.track === 'video') {
    right.inPoint = c.inPoint + rel * (c.speed || 1);
  } else if (isAudioTrack(c.track) || c.mediaKind === 'audio') {
    right.inPoint = c.inPoint + rel * (c.speed || 1);
  } else if (c.mediaKind === 'image') {
    right.inPoint = c.inPoint + rel;
  }
  if (right.text) right.text = deepClone(c.text);
  // fade-out da parte esquerda não é herdado pela direita e vice-versa
  c.duration = rel;
  c.fadeOut = Math.min(c.fadeOut || 0, c.duration);
  right.fadeIn = Math.min(right.fadeIn || 0, right.duration);
  right.transitionIn = { ...(right.transitionIn || c.transitionIn), duration: Math.min(c.transitionIn?.duration || 0, right.duration) };
  state.project.clips.push(right);
  touch();
  emit('clips');
  return right;
}

// ---------------- Histórico (desfazer / refazer) ----------------
function snapshot() {
  const p = state.project;
  if (!p) return null;
  return JSON.stringify({ settings: p.settings, clips: p.clips, name: p.name });
}

export function commit(label = '') {
  const snap = snapshot();
  if (!snap) return;
  if (undoStack.length && undoStack[undoStack.length - 1].snap === snap) return;
  undoStack.push({ snap, label });
  if (undoStack.length > 80) undoStack.shift();
  redoStack.length = 0;
  touch();
  emit('history');
}

function restore(snap) {
  const data = JSON.parse(snap);
  state.project.settings = data.settings;
  state.project.clips = data.clips;
  state.project.name = data.name;
  const validIds = new Set(state.project.clips.map((c) => c.id));
  for (const id of Array.from(state.selection)) if (!validIds.has(id)) state.selection.delete(id);
  emit('clips'); emit('project-meta'); emit('selection');
}

export function undo() {
  if (!undoStack.length) return false;
  const cur = snapshot();
  const item = undoStack.pop();
  redoStack.push({ snap: cur, label: item.label });
  restore(item.snap);
  touch();
  emit('history');
  return true;
}
export function redo() {
  if (!redoStack.length) return false;
  const cur = snapshot();
  const item = redoStack.pop();
  undoStack.push({ snap: cur, label: item.label });
  restore(item.snap);
  touch();
  emit('history');
  return true;
}
export function canUndo() { return undoStack.length > 0; }
export function canRedo() { return redoStack.length > 0; }

export function touch() {
  if (!state.project) return;
  state.project.updatedAt = Date.now();
  state.dirty = true;
  scheduleAutosave();
  emit('dirty');
}

// ---------------- Autosave / persistência ----------------
let saveTimer = null;
let saving = null;

export function saveProject(reason = 'manual') {
  if (!state.project) return Promise.resolve();
  state.project.updatedAt = Date.now();
  const data = deepClone(state.project);
  saving = db.putProject(data).then(() => {
    state.dirty = false;
    state.lastSavedAt = Date.now();
    emit('saved', reason);
    return data;
  }).catch((err) => {
    console.error('Erro ao salvar projeto:', err);
    emit('save-error', err);
  });
  return saving;
}

function scheduleAutosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveProject('auto'); }, 900);
}
export function flushSave() {
  clearTimeout(saveTimer);
  return saveProject('flush');
}

// ---------------- Seleção ----------------
export function select(ids, { additive = false } = {}) {
  if (!additive) state.selection.clear();
  for (const id of ids) state.selection.add(id);
  emit('selection');
}
export function clearSelection() {
  if (!state.selection.size) return;
  state.selection.clear();
  emit('selection');
}
export function selectedClips() {
  return state.project ? state.project.clips.filter((c) => state.selection.has(c.id)) : [];
}

// ---------------- Zoom ----------------
export function setZoom(pxPerSec, anchorTime = null, silent = false) {
  state.pxPerSec = clamp(pxPerSec, 8, 400);
  if (!silent && anchorTime !== true) emit('zoom', anchorTime);
}

export function isVisualTrack(track) { return VISUAL_TRACKS.includes(track); }
export function trackLabel(track) { return TRACK_MAP[track]?.label || track; }
export function isAudioClip(c) { return AUDIO_TRACKS.includes(c.track) || ['audio', 'generated-audio'].includes(c.mediaKind); }
