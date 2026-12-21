import { $, $$, clamp, uid, deepClone, debounce, formatTime, formatDuration, formatBytes, escapeHTML, downloadBlob, getDimensions, parseCaptions, safeFilename } from './utils.js';
import { StudioStorage, createProject, normalizeProject } from './storage.js';
import { MediaManager } from './media.js';
import { VideoEngine } from './engine.js';
import { Timeline } from './timeline.js';
import { VideoExporter } from './exporter.js';
import { TRACKS, TRANSITIONS, EFFECTS, TEXT_PRESETS, TEMPLATES, SOUNDS, STICKERS, defaultClip } from './presets.js';

const storage = new StudioStorage();
const media = new MediaManager(storage);
let project = null;
let selectedIds = [];
let inspectorTab = '';
let mediaFilter = 'all';
let undoStack = [];
let redoStack = [];
let clipboard = [];
let dirty = false;
let saving = false;
let initialized = false;
let rangeStart = null;
let inspectorEditing = false;
let transitionEditing = false;
let backgroundEditing = false;
let exportResultUrl = null;
let voiceRecorder = null;
let voiceStream = null;
let voiceChunks = [];
let voiceTimer = null;
let voiceStartedAt = 0;
let voiceStartTime = 0;
let voiceAnimation = null;
let voiceCancelled = false;
let speechRecognition = null;
let speechStartedAt = 0;
let speechStartTime = 0;
let speechFinalCount = 0;
let speechTranscript = '';
let tutorialIndex = 0;

const engine = new VideoEngine($('#preview-canvas'), media, {
  onTime: time => {
    timeline?.updateTime(time);
    $('#current-time').textContent = formatTime(time);
    if (project) project.playhead = time;
  },
  onPlayState: playing => {
    $('#play-btn').innerHTML = `<i class="fa-solid ${playing ? 'fa-pause' : 'fa-play'}"></i>`;
    $('#play-btn').classList.toggle('playing', playing);
    $('#play-btn').setAttribute('aria-label', playing ? 'Pausar' : 'Reproduzir');
    if (playing) timeline?.ensurePlayheadVisible();
  },
  onEnded: () => { if (!exporter?.running) toast('Reprodução concluída.', 'success', 1800); },
  onError: error => toast(error.message, 'error'),
  onWarning: message => toast(message, 'warning', 5000),
  onFrame: () => { $('#canvas-empty').classList.toggle('hidden', !!project?.clips?.some(clip => ['video', 'image', 'text', 'shape', 'sticker'].includes(clip.kind))); }
});

const timeline = new Timeline(engine, media, {
  onSelect: ids => { selectedIds = ids; inspectorEditing = false; transitionEditing = false; renderInspector(); updateSelectionUI(); },
  onSeek: time => { engine.seek(time); updateRangeOnSeek(time); },
  onSeekEnd: () => scheduleSave(),
  onBeforeEdit: () => recordHistory(),
  onEdit: () => { updateDurationUI(); scheduleRender(); },
  onEditEnd: ({ rebuild = true } = {}) => afterChange({ rebuild }),
  onDropMedia: (mediaId, track, start) => addMediaToTimeline(mediaId, track, start),
  onFiles: (files, track, start) => importFiles(files, { track, start }),
  onInspect: id => { selectedIds = [id]; timeline.setSelection(selectedIds); openInspectorMobile(); },
  onError: error => toast(error.message, 'error'),
  onZoom: value => { $('#timeline-zoom').value = value; },
  onSnap: enabled => { $('#snap-btn').classList.toggle('active', enabled); scheduleSave(); },
  onRender: updateDurationUI
});

const exporter = new VideoExporter(engine, {
  onProgress: updateExportProgress,
  onState: state => {
    if (state === 'converting') {
      $('#export-progress-title').textContent = 'Convertendo para MP4 H.264';
      $('#export-progress-detail').textContent = 'FFmpeg.wasm está codificando o vídeo neste dispositivo.';
    }
  }
});

const scheduleSave = debounce(() => saveProject({ automatic: true }), 900);
const scheduleRender = debounce(() => engine.renderAt(engine.time), 30);

function toast(message, type = 'info', duration = 3800) {
  const element = document.createElement('div');
  element.className = `toast ${type}`;
  const icons = { info: 'fa-circle-info', success: 'fa-circle-check', error: 'fa-circle-exclamation', warning: 'fa-triangle-exclamation' };
  element.innerHTML = `<i class="fa-solid ${icons[type] || icons.info}"></i><span>${escapeHTML(message)}</span><button aria-label="Fechar aviso"><i class="fa-solid fa-xmark"></i></button>`;
  element.querySelector('button').addEventListener('click', () => element.remove());
  $('#toast-container').append(element);
  if (duration) setTimeout(() => element.remove(), duration);
}

function setLoading(visible, message = 'Processando…') {
  $('#loading-message').textContent = message;
  $('#loading-overlay').classList.toggle('hidden', !visible);
}

function confirmAction(title, message, confirmLabel = 'Excluir') {
  return new Promise(resolve => {
    const dialog = $('#confirm-dialog');
    $('#confirm-title').textContent = title;
    $('#confirm-message').textContent = message;
    $('#confirm-ok').textContent = confirmLabel;
    let settled = false;
    const close = result => {
      if (settled) return;
      settled = true;
      dialog.removeEventListener('close', onClose);
      $('#confirm-ok').removeEventListener('click', onOk);
      $('#confirm-cancel').removeEventListener('click', onCancel);
      if (dialog.open) dialog.close();
      resolve(result);
    };
    const onOk = () => close(true);
    const onCancel = () => close(false);
    const onClose = () => close(false);
    $('#confirm-ok').addEventListener('click', onOk);
    $('#confirm-cancel').addEventListener('click', onCancel);
    dialog.addEventListener('close', onClose);
    dialog.showModal();
  });
}

function recordHistory() {
  if (!project) return;
  undoStack.push(deepClone(project));
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}

function updateHistoryButtons() {
  $('#undo-btn').disabled = !undoStack.length;
  $('#redo-btn').disabled = !redoStack.length;
}

function markDirty() {
  dirty = true;
  $('#save-status').classList.add('saving');
  $('#save-status').innerHTML = '<i class="fa-solid fa-circle"></i> Alterações pendentes';
  scheduleSave();
}

async function saveProject({ automatic = false, silent = false } = {}) {
  if (!project || saving) {
    if (saving) scheduleSave();
    return;
  }
  saving = true;
  $('#save-status').classList.add('saving');
  $('#save-status').innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Salvando…';
  try {
    project.name = $('#project-name').value.trim() || 'Projeto sem título';
    project.playhead = engine.time;
    await storage.saveProject(project);
    dirty = false;
    $('#save-status').classList.remove('saving');
    $('#save-status').innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> Salvo localmente';
    if (!automatic && !silent) toast('Projeto salvo neste dispositivo.', 'success');
  } catch (error) {
    $('#save-status').innerHTML = '<i class="fa-solid fa-triangle-exclamation"></i> Falha ao salvar';
    toast(`Não foi possível salvar: ${error.message}`, 'error', 7000);
  } finally {
    saving = false;
  }
}

function afterChange({ rebuild = true, render = true, inspector = true } = {}) {
  if (!project) return;
  updateDurationUI();
  if (rebuild) timeline.render();
  if (inspector) renderInspector();
  if (render) scheduleRender();
  markDirty();
}

async function undo() {
  if (!undoStack.length || exporter.running) return;
  redoStack.push(deepClone(project));
  const previous = undoStack.pop();
  await restoreProjectState(previous);
  toast('Alteração desfeita.', 'info', 1600);
}

async function redo() {
  if (!redoStack.length || exporter.running) return;
  undoStack.push(deepClone(project));
  const next = redoStack.pop();
  await restoreProjectState(next);
  toast('Alteração refeita.', 'info', 1600);
}

async function restoreProjectState(state) {
  project = normalizeProject(state);
  await media.attachProject(project);
  selectedIds = selectedIds.filter(id => project.clips.some(clip => clip.id === id));
  await engine.setProject(project, { preserveTime: true });
  timeline.setProject(project);
  timeline.setSelection(selectedIds);
  syncProjectUI();
  renderMediaLibrary();
  renderInspector();
  updateHistoryButtons();
  markDirty();
}

function updateDurationUI() {
  if (!project) return;
  const duration = engine.duration;
  $('#total-time').textContent = formatTime(duration);
  $('#project-duration').textContent = formatTime(duration, false);
  $('#clip-count').textContent = project.clips.length;
  $('#current-time').textContent = formatTime(engine.time);
  $('#export-duration').textContent = formatTime(duration, false);
  updateSelectionUI();
}

function updateSelectionUI() {
  const selected = project?.clips.filter(clip => selectedIds.includes(clip.id)) || [];
  $('#selection-label').textContent = !selected.length ? 'Nenhum elemento selecionado' : selected.length === 1 ? selected[0].name : `${selected.length} elementos selecionados`;
  for (const id of ['split-btn', 'duplicate-btn', 'delete-btn', 'trim-start-btn', 'trim-end-btn']) $(`#${id}`).disabled = !selected.length;
}

function syncProjectUI() {
  if (!project) return;
  $('#project-name').value = project.name;
  $('#aspect-select').value = project.aspect;
  $('#resolution-select').value = String(project.resolution);
  $('#master-volume').value = project.settings.masterVolume ?? 1;
  $('#background-color').value = project.background || '#10131c';
  $('#background-color-text').value = project.background || '#10131c';
  $('#timeline-zoom').value = timeline.zoom;
  $('#snap-btn').classList.toggle('active', timeline.snap);
  $('#media-count').textContent = project.media.length;
  updateDurationUI();
  updateHistoryButtons();
  requestAnimationFrame(() => engine.fitStage());
}

async function loadProject(nextProject, { showWelcome = false } = {}) {
  if (!nextProject) return;
  scheduleSave.cancel();
  project = normalizeProject(nextProject);
  await media.attachProject(project);
  undoStack = [];
  redoStack = [];
  selectedIds = [];
  inspectorTab = '';
  rangeStart = null;
  timeline.setRange(null);
  await engine.setProject(project);
  timeline.setProject(project);
  syncProjectUI();
  renderMediaLibrary();
  renderInspector();
  updateRangeLabel();
  try { localStorage.setItem('vms:lastProject', project.id); } catch { /* Storage preference is optional. */ }
  $('#welcome-overlay').classList.toggle('hidden', !showWelcome);
  initialized = true;
}

async function createNewProject(options) {
  if (project && dirty) await saveProject({ automatic: true, silent: true });
  const next = createProject(options);
  await storage.saveProject(next);
  await loadProject(next);
  toast('Novo projeto criado.', 'success');
  return next;
}

function renderMediaLibrary() {
  if (!project) return;
  const library = $('#media-library');
  library.replaceChildren();
  const items = project.media.filter(item => mediaFilter === 'all' || item.kind === mediaFilter);
  $('#media-empty').classList.toggle('hidden', !!items.length);
  $('#media-count').textContent = project.media.length;
  for (const item of items) {
    const card = document.createElement('article');
    card.className = 'media-card';
    card.draggable = !item.missing;
    card.dataset.mediaId = item.id;
    const resource = media.get(item.id);
    const thumb = resource?.thumbnailUrl;
    const icon = item.kind === 'video' ? 'fa-film' : item.kind === 'image' ? 'fa-image' : 'fa-music';
    card.innerHTML = `
      <button class="media-remove" data-tooltip="Remover da biblioteca" aria-label="Remover ${escapeHTML(item.name)}"><i class="fa-solid fa-xmark"></i></button>
      <div class="media-thumb">${thumb ? `<img src="${thumb}" alt="Miniatura de ${escapeHTML(item.name)}">` : `<i class="fa-solid ${icon}"></i>`}<span class="media-type"><i class="fa-solid ${icon}"></i></span>${item.kind !== 'image' ? `<span class="media-duration">${formatTime(item.duration || 0, false)}</span>` : ''}<span class="media-add"><span><i class="fa-solid ${item.missing ? 'fa-link' : 'fa-plus'}"></i></span></span></div>
      <div class="media-info"><span class="media-name" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</span><span class="media-meta">${item.missing ? 'Arquivo ausente · clique para religar' : escapeHTML(media.describe(item))}</span></div>`;
    card.addEventListener('dragstart', event => {
      event.dataTransfer.setData('application/x-vms-media', item.id);
      event.dataTransfer.effectAllowed = 'copy';
    });
    card.querySelector('.media-add').parentElement.addEventListener('click', event => {
      if (event.target.closest('.media-remove')) return;
      if (item.missing) relinkMedia(item);
      else addMediaToTimeline(item.id);
    });
    card.querySelector('.media-remove').addEventListener('click', event => { event.stopPropagation(); removeMedia(item.id); });
    library.append(card);
  }
}

async function importFiles(files, { track = null, start = null } = {}) {
  if (!files?.length || !project) return;
  await engine.unlockAudio();
  setLoading(true, 'Lendo arquivos…');
  try {
    const results = await media.importFiles(files, {
      onProgress: (current, total, name) => setLoading(true, `Importando ${Math.min(current + 1, total)} de ${total}: ${name}`)
    });
    const successful = results.filter(result => result.status === 'fulfilled').map(result => result.value);
    const failed = results.filter(result => result.status === 'rejected');
    if (successful.length) {
      recordHistory();
      project.media.push(...successful);
      let insertAt = start == null ? engine.time : start;
      for (const item of successful) {
        const targetTrack = track || (item.kind === 'video' ? 'video' : item.kind === 'image' ? 'image' : 'music');
        const clip = makeMediaClip(item, targetTrack, insertAt);
        project.clips.push(clip);
        insertAt += clip.duration;
      }
      selectedIds = project.clips.slice(-successful.length).map(clip => clip.id);
      timeline.setSelection(selectedIds);
      afterChange();
      renderMediaLibrary();
      await engine.seek(engine.time);
      toast(`${successful.length} arquivo${successful.length > 1 ? 's importados' : ' importado'} e adicionado${successful.length > 1 ? 's' : ''} à timeline.`, 'success');
    }
    for (const failure of failed) toast(failure.reason.message, 'error', 7000);
  } finally {
    setLoading(false);
  }
}

function makeMediaClip(item, track, start) {
  const duration = item.kind === 'image' ? 5 : Math.max(.1, item.duration || 5);
  return defaultClip({
    id: uid('clip'),
    mediaId: item.id,
    name: item.name,
    kind: item.kind,
    track,
    start: Math.max(0, start),
    duration,
    sourceStart: 0,
    sourceDuration: duration,
    fit: 'cover',
    kenBurns: item.kind === 'image' ? 'none' : undefined
  });
}

function addMediaToTimeline(mediaId, track = null, start = null) {
  const item = project.media.find(entry => entry.id === mediaId);
  if (!item || item.missing) { toast('Religue o arquivo antes de adicioná-lo.', 'warning'); return; }
  const targetTrack = track || (item.kind === 'video' ? 'video' : item.kind === 'image' ? 'image' : 'music');
  const definition = TRACKS.find(entry => entry.id === targetTrack);
  if (!definition?.accepts.includes(item.kind)) { toast(`Formato incompatível com a faixa ${definition?.name || targetTrack}.`, 'error'); return; }
  recordHistory();
  const clip = makeMediaClip(item, targetTrack, start == null ? engine.time : start);
  project.clips.push(clip);
  selectedIds = [clip.id];
  timeline.setSelection(selectedIds);
  afterChange();
  toast(`“${item.name}” adicionado à timeline.`, 'success', 2200);
}

async function removeMedia(id) {
  const item = project.media.find(entry => entry.id === id);
  if (!item) return;
  const used = project.clips.filter(clip => clip.mediaId === id).length;
  const confirmed = await confirmAction('Remover arquivo da biblioteca?', `“${item.name}”${used ? ` e ${used} clipe${used > 1 ? 's' : ''} associado${used > 1 ? 's' : ''}` : ''} será removido deste projeto. Você poderá desfazer a alteração.`, 'Remover');
  if (!confirmed) return;
  recordHistory();
  project.media = project.media.filter(entry => entry.id !== id);
  project.clips = project.clips.filter(clip => clip.mediaId !== id);
  selectedIds = selectedIds.filter(clipId => project.clips.some(clip => clip.id === clipId));
  await media.remove(id);
  afterChange();
  renderMediaLibrary();
}

function relinkMedia(item) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = item.kind === 'video' ? 'video/*,.mov' : item.kind === 'image' ? 'image/*' : 'audio/*';
  input.addEventListener('change', async () => {
    if (!input.files[0]) return;
    setLoading(true, 'Religando arquivo…');
    try {
      recordHistory();
      const updated = await media.importFile(input.files[0], item);
      Object.assign(item, updated);
      await media.attachProject(project);
      afterChange();
      renderMediaLibrary();
      toast('Arquivo religado com sucesso.', 'success');
    } catch (error) { toast(error.message, 'error', 6000); }
    finally { setLoading(false); }
  }, { once: true });
  input.click();
}

function selectedClips() { return project?.clips.filter(clip => selectedIds.includes(clip.id)) || []; }
function primaryClip() { return selectedClips()[0] || null; }

function deleteSelected() {
  const clips = selectedClips();
  if (!clips.length) return;
  if (clips.some(clip => project.tracks[clip.track]?.locked)) { toast('Há clipes em faixas bloqueadas.', 'warning'); return; }
  recordHistory();
  project.clips = project.clips.filter(clip => !selectedIds.includes(clip.id));
  selectedIds = [];
  timeline.setSelection([]);
  afterChange();
}

function duplicateSelected() {
  const clips = selectedClips();
  if (!clips.length) { toast('Selecione um elemento para duplicar.', 'warning'); return; }
  recordHistory();
  const copies = clips.map(clip => {
    const copy = deepClone(clip);
    copy.id = uid('clip');
    copy.start = clip.start + clip.duration;
    copy.name = `${clip.name} — cópia`;
    project.clips.push(copy);
    return copy;
  });
  selectedIds = copies.map(clip => clip.id);
  timeline.setSelection(selectedIds);
  afterChange();
}

function copySelected() {
  clipboard = deepClone(selectedClips());
  if (clipboard.length) toast(`${clipboard.length} elemento${clipboard.length > 1 ? 's copiados' : ' copiado'}.`, 'success', 1500);
}

function pasteClips() {
  if (!clipboard.length) { toast('Nenhum elemento copiado.', 'warning'); return; }
  recordHistory();
  const earliest = Math.min(...clipboard.map(clip => clip.start));
  const copies = clipboard.map(source => {
    const clip = deepClone(source);
    clip.id = uid('clip');
    clip.start = Math.max(0, engine.time + source.start - earliest);
    project.clips.push(clip);
    return clip;
  });
  selectedIds = copies.map(clip => clip.id);
  timeline.setSelection(selectedIds);
  afterChange();
}

function splitSelected() {
  const time = engine.time;
  let targets = selectedClips().filter(clip => time > clip.start + .02 && time < clip.start + clip.duration - .02);
  if (!targets.length) targets = project.clips.filter(clip => time > clip.start + .02 && time < clip.start + clip.duration - .02);
  if (!targets.length) { toast('Posicione o playhead dentro de um clipe para dividir.', 'warning'); return; }
  if (targets.some(clip => project.tracks[clip.track]?.locked)) { toast('Desbloqueie as faixas antes de dividir.', 'warning'); return; }
  recordHistory();
  const rightClips = [];
  for (const clip of targets) {
    const leftDuration = time - clip.start;
    const right = deepClone(clip);
    right.id = uid('clip');
    right.start = time;
    right.duration = clip.duration - leftDuration;
    right.sourceStart = clip.sourceStart + leftDuration * clip.speed;
    right.sourceDuration = Math.max(.01, clip.sourceDuration - leftDuration * clip.speed);
    right.transition = { ...clip.transition, type: 'none' };
    clip.duration = leftDuration;
    clip.sourceDuration = leftDuration * clip.speed;
    project.clips.push(right);
    rightClips.push(right);
  }
  selectedIds = rightClips.map(clip => clip.id);
  timeline.setSelection(selectedIds);
  afterChange();
  toast(`${targets.length} clipe${targets.length > 1 ? 's divididos' : ' dividido'} no playhead.`, 'success', 1800);
}

function trimSelected(side) {
  const time = engine.time;
  const targets = selectedClips().filter(clip => time > clip.start + .05 && time < clip.start + clip.duration - .05);
  if (!targets.length) { toast('O playhead deve estar dentro do clipe selecionado.', 'warning'); return; }
  recordHistory();
  for (const clip of targets) {
    if (side === 'start') {
      const delta = time - clip.start;
      clip.start = time;
      clip.duration -= delta;
      clip.sourceStart += delta * clip.speed;
      clip.sourceDuration = Math.max(.01, clip.sourceDuration - delta * clip.speed);
    } else {
      clip.duration = time - clip.start;
      clip.sourceDuration = clip.duration * clip.speed;
    }
  }
  afterChange();
}

function updateRangeOnSeek() { /* Range is set explicitly with the marker button. */ }
function updateRangeLabel() {
  $('#range-label').textContent = rangeStart == null ? 'Marcar trecho' : 'Definir saída';
  $('#markers-btn').classList.toggle('active', rangeStart != null);
}

function markRange() {
  if (rangeStart == null) {
    rangeStart = engine.time;
    timeline.setRange({ start: rangeStart, end: rangeStart + .01 });
    toast('Entrada marcada. Mova o playhead e clique em “Definir saída”.', 'info');
  } else {
    const start = Math.min(rangeStart, engine.time);
    const end = Math.max(rangeStart, engine.time);
    if (end - start < .05) { toast('O trecho precisa ter pelo menos 0,05 segundo.', 'warning'); return; }
    timeline.setRange({ start, end });
    rangeStart = null;
    toast(`Trecho marcado: ${formatTime(start)} a ${formatTime(end)}.`, 'success');
  }
  updateRangeLabel();
}

function removeMarkedRange() {
  const range = timeline.range;
  if (!range || range.end - range.start < .05) { toast('Marque a entrada e a saída do trecho primeiro.', 'warning'); return; }
  const start = Math.min(range.start, range.end);
  const end = Math.max(range.start, range.end);
  const length = end - start;
  recordHistory();
  const additions = [];
  const removals = new Set();
  for (const clip of project.clips) {
    const clipEnd = clip.start + clip.duration;
    if (clipEnd <= start) continue;
    if (clip.start >= end) { clip.start -= length; continue; }
    if (clip.start >= start && clipEnd <= end) { removals.add(clip.id); continue; }
    if (clip.start < start && clipEnd > end) {
      const right = deepClone(clip);
      right.id = uid('clip');
      right.start = start;
      right.duration = clipEnd - end;
      right.sourceStart = clip.sourceStart + (end - clip.start) * clip.speed;
      right.sourceDuration = right.duration * clip.speed;
      additions.push(right);
      clip.duration = start - clip.start;
      clip.sourceDuration = clip.duration * clip.speed;
    } else if (clip.start < start) {
      clip.duration = start - clip.start;
      clip.sourceDuration = clip.duration * clip.speed;
    } else {
      const removed = end - clip.start;
      clip.sourceStart += removed * clip.speed;
      clip.duration = clipEnd - end;
      clip.sourceDuration = clip.duration * clip.speed;
      clip.start = start;
    }
  }
  project.clips = project.clips.filter(clip => !removals.has(clip.id) && clip.duration > .01);
  project.clips.push(...additions);
  selectedIds = selectedIds.filter(id => project.clips.some(clip => clip.id === id));
  timeline.setRange(null);
  rangeStart = null;
  updateRangeLabel();
  engine.seek(Math.min(start, engine.duration));
  afterChange();
  toast('Trecho removido e clipes posteriores sincronizados.', 'success');
}

function setNested(object, path, value) {
  const keys = path.split('.');
  const last = keys.pop();
  let target = object;
  for (const key of keys) target = target[key] ??= {};
  target[last] = value;
}

function rangeField(prop, label, value, min, max, step = .1, formatter = null) {
  const display = formatter ? formatter(value) : value;
  return `<div class="range-setting"><label>${label}<output data-output="${prop}">${display}</output></label><input type="range" data-prop="${prop}" min="${min}" max="${max}" step="${step}" value="${value}"></div>`;
}

function selectField(prop, label, value, options) {
  return `<label class="field-label">${label}</label><select data-prop="${prop}">${options.map(([id, name]) => `<option value="${id}" ${String(value) === String(id) ? 'selected' : ''}>${name}</option>`).join('')}</select>`;
}

function numberField(prop, label, value, min = 0, max = 9999, step = .1) {
  return `<div><label class="field-label">${label}</label><input type="number" data-prop="${prop}" value="${value}" min="${min}" max="${max}" step="${step}"></div>`;
}

function colorField(prop, label, value) {
  return `<div><label class="field-label">${label}</label><input type="color" data-prop="${prop}" value="${value || '#ffffff'}"></div>`;
}

function toggleField(prop, label, checked, description = '') {
  return `<label class="toggle-row"><span><strong>${label}</strong>${description ? `<small>${description}</small>` : ''}</span><input type="checkbox" data-prop="${prop}" ${checked ? 'checked' : ''}><span class="toggle-switch"></span></label>`;
}

function renderInspector() {
  const content = $('#inspector-content');
  const empty = $('#inspector-empty');
  const clips = selectedClips();
  if (!clips.length) {
    content.classList.add('hidden');
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  content.classList.remove('hidden');
  if (clips.length > 1) {
    content.innerHTML = `<div class="selected-clip-header"><span class="selected-clip-icon"><i class="fa-solid fa-object-group"></i></span><div><strong>${clips.length} elementos selecionados</strong><small>Edição em grupo</small></div></div><p class="panel-description">Você pode mover, duplicar, copiar ou excluir os elementos selecionados. Selecione apenas um para ajustar suas propriedades individuais.</p><div class="inspector-actions"><button class="secondary-button" data-action="duplicate"><i class="fa-regular fa-copy"></i> Duplicar</button><button class="secondary-button" data-action="delete"><i class="fa-regular fa-trash-can"></i> Excluir</button></div>`;
    return;
  }
  const clip = clips[0];
  const icons = { video: 'fa-film', image: 'fa-image', audio: 'fa-music', text: 'fa-font', shape: 'fa-shapes', sticker: 'fa-face-smile' };
  let tabs;
  if (clip.kind === 'audio') tabs = [['audio', 'Áudio'], ['trim', 'Corte']];
  else if (clip.kind === 'text') tabs = [['text', 'Texto'], ['style', 'Estilo'], ['motion', 'Animação']];
  else if (clip.kind === 'shape' || clip.kind === 'sticker') tabs = [['visual', 'Elemento'], ['motion', 'Animação']];
  else tabs = [['visual', clip.kind === 'video' ? 'Vídeo' : 'Imagem'], ['color', 'Cor e efeitos'], ['motion', 'Movimento']];
  if (!tabs.some(([id]) => id === inspectorTab)) inspectorTab = tabs[0][0];
  let body = '';
  if (inspectorTab === 'audio') {
    body = `${rangeField('volume', 'Volume', clip.volume ?? 1, 0, 2, .01, value => `${Math.round(value * 100)}%`)}${rangeField('speed', 'Velocidade', clip.speed, .25, 4, .05, value => `${Number(value).toFixed(2)}×`)}${rangeField('fadeIn', 'Fade-in', clip.fadeIn || 0, 0, Math.max(1, clip.duration), .1, value => `${Number(value).toFixed(1)} s`)}${rangeField('fadeOut', 'Fade-out', clip.fadeOut || 0, 0, Math.max(1, clip.duration), .1, value => `${Number(value).toFixed(1)} s`)}${toggleField('muted', 'Silenciar clipe', clip.muted)}${toggleField('loop', 'Repetir áudio', clip.loop, 'Repete o trecho de origem durante o clipe.')}`;
  } else if (inspectorTab === 'trim') {
    body = `<div class="form-grid two-columns">${numberField('start', 'Início na timeline (s)', clip.start, 0, 86400, .05)}${numberField('duration', 'Duração (s)', clip.duration, .1, 86400, .05)}</div>${numberField('sourceStart', 'Início no arquivo original (s)', clip.sourceStart, 0, Math.max(0, (media.metadata(clip.mediaId)?.duration || 86400) - .1), .05)}<p class="panel-description">A duração e a velocidade determinam quanto do arquivo original será utilizado.</p>`;
  } else if (inspectorTab === 'visual') {
    if (clip.kind === 'video') {
      body += `${rangeField('speed', 'Velocidade de reprodução', clip.speed, .25, 4, .05, value => `${Number(value).toFixed(2)}× · ${value < 1 ? 'câmera lenta' : value > 1 ? 'acelerado' : 'normal'}`)}${rangeField('volume', 'Volume do vídeo', clip.volume ?? 1, 0, 2, .01, value => `${Math.round(value * 100)}%`)}${toggleField('muted', 'Silenciar áudio original', clip.muted)}${toggleField('freeze', 'Congelar quadro', !!clip.freeze, 'Mantém fixo o quadro na posição atual do playhead.')}<button class="secondary-button full-width" data-action="detach"><i class="fa-solid fa-link-slash"></i> Separar áudio do vídeo</button>`;
    }
    if (clip.kind === 'image') body += selectField('kenBurns', 'Movimento da fotografia', clip.kenBurns || 'none', [['none', 'Nenhum'], ['zoom-in', 'Ken Burns · aproximar'], ['zoom-out', 'Ken Burns · afastar'], ['pan-left', 'Panorâmica · esquerda'], ['pan-right', 'Panorâmica · direita'], ['pan-up', 'Panorâmica · cima'], ['pan-down', 'Panorâmica · baixo']]);
    if (clip.kind === 'shape') body += `${colorField('color', 'Cor do elemento', clip.color)}${clip.shape === 'gradient' ? colorField('color2', 'Segunda cor', clip.color2 || '#b45de5') : ''}`;
    body += `<div class="form-grid two-columns">${numberField('start', 'Início (s)', clip.start, 0, 86400, .05)}${numberField('duration', 'Duração (s)', clip.duration, .1, 86400, .05)}</div>${rangeField('opacity', 'Opacidade', clip.opacity ?? 1, 0, 1, .01, value => `${Math.round(value * 100)}%`)}${rangeField('scale', 'Tamanho / zoom', clip.scale || 1, .1, 4, .01, value => `${Math.round(value * 100)}%`)}${rangeField('rotation', 'Rotação', clip.rotation || 0, -180, 180, 1, value => `${value}°`)}<div class="form-grid two-columns">${numberField('x', 'Posição X (0–1)', clip.x ?? .5, -2, 3, .01)}${numberField('y', 'Posição Y (0–1)', clip.y ?? .5, -2, 3, .01)}</div>`;
    if (['video', 'image'].includes(clip.kind)) body += `${selectField('fit', 'Enquadramento', clip.fit || 'cover', [['cover', 'Preencher'], ['contain', 'Ajustar inteiro'], ['stretch', 'Esticar']])}<div class="button-grid"><button data-action="flipH" class="${clip.flipH ? 'active' : ''}" data-tooltip="Espelhar horizontalmente"><i class="fa-solid fa-arrows-left-right"></i></button><button data-action="flipV" class="${clip.flipV ? 'active' : ''}" data-tooltip="Espelhar verticalmente"><i class="fa-solid fa-arrows-up-down"></i></button><button data-action="rotate-left" data-tooltip="Girar à esquerda"><i class="fa-solid fa-rotate-left"></i></button><button data-action="rotate-right" data-tooltip="Girar à direita"><i class="fa-solid fa-rotate-right"></i></button></div>${rangeField('borderWidth', 'Largura da borda', clip.borderWidth || 0, 0, 40, 1, value => `${value} px`)}${colorField('borderColor', 'Cor da borda', clip.borderColor)}`;
  } else if (inspectorTab === 'color') {
    body = `${rangeField('brightness', 'Brilho', clip.brightness ?? 1, 0, 2, .01, value => `${Math.round(value * 100)}%`)}${rangeField('contrast', 'Contraste', clip.contrast ?? 1, 0, 2, .01, value => `${Math.round(value * 100)}%`)}${rangeField('saturation', 'Saturação', clip.saturation ?? 1, 0, 2, .01, value => `${Math.round(value * 100)}%`)}${rangeField('temperature', 'Temperatura de cor', clip.temperature || 0, -1, 1, .01, value => value < 0 ? `Fria ${Math.abs(Math.round(value * 100))}%` : `Quente ${Math.round(value * 100)}%`)}${selectField('effect', 'Filtro / efeito', clip.effect || 'none', EFFECTS.map(effect => [effect.id, effect.name]))}${rangeField('effectIntensity', 'Intensidade do efeito', clip.effectIntensity ?? 1, 0, 1, .01, value => `${Math.round(value * 100)}%`)}<button class="secondary-button full-width" data-action="reset-color"><i class="fa-solid fa-rotate-left"></i> Restaurar cores originais</button>`;
  } else if (inspectorTab === 'motion') {
    if (clip.kind === 'text') {
      body = `${selectField('animation', 'Animação de entrada', clip.animation || 'none', [['none', 'Nenhuma'], ['fade', 'Esmaecer'], ['slide-up', 'Deslizar para cima'], ['slide-left', 'Deslizar lateral'], ['zoom', 'Zoom'], ['bounce', 'Salto'], ['typewriter', 'Máquina de escrever'], ['credits', 'Rolagem de créditos']])}${selectField('outAnimation', 'Animação de saída', clip.outAnimation || 'none', [['none', 'Nenhuma'], ['fade', 'Esmaecer'], ['slide-up', 'Deslizar para cima'], ['zoom', 'Reduzir']])}${rangeField('outDuration', 'Duração da saída', clip.outDuration || .6, .1, 3, .1, value => `${value} s`)}`;
    } else {
      body = `${selectField('transition.type', 'Transição de entrada', clip.transition?.type || 'none', TRANSITIONS.map(item => [item.id, item.name]))}${rangeField('transition.duration', 'Duração da transição', clip.transition?.duration || .8, .2, 3, .1, value => `${value} s`)}${rangeField('transition.intensity', 'Intensidade', clip.transition?.intensity ?? 1, .1, 1, .05, value => `${Math.round(value * 100)}%`)}${selectField('transition.direction', 'Direção', clip.transition?.direction || 'normal', [['normal', 'Normal'], ['reverse', 'Invertida']])}${selectField('animation', 'Efeito de entrada adicional', clip.animation || 'none', [['none', 'Nenhum'], ['fade', 'Esmaecer'], ['slide-up', 'Deslizar para cima'], ['slide-left', 'Deslizar lateral'], ['zoom', 'Zoom']])}${selectField('outAnimation', 'Efeito de saída', clip.outAnimation || 'none', [['none', 'Nenhum'], ['fade', 'Esmaecer'], ['slide-up', 'Deslizar para cima'], ['zoom', 'Reduzir']])}`;
    }
    body += `<label class="field-label">Posição na tela</label><div class="position-grid">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map(index => `<button data-action="position" data-position="${index}" aria-label="Posição ${index + 1}"></button>`).join('')}</div>`;
  } else if (inspectorTab === 'text') {
    body = `<label class="field-label" for="clip-text-editor">Conteúdo</label><textarea id="clip-text-editor" data-prop="text" rows="5">${escapeHTML(clip.text || '')}</textarea><div class="form-grid two-columns">${numberField('start', 'Início (s)', clip.start, 0, 86400, .05)}${numberField('duration', 'Duração (s)', clip.duration, .1, 86400, .05)}</div><div class="form-grid two-columns">${numberField('x', 'Posição X (0–1)', clip.x ?? .5, -2, 3, .01)}${numberField('y', 'Posição Y (0–1)', clip.y ?? .5, -2, 3, .01)}</div>`;
  } else if (inspectorTab === 'style') {
    body = `${selectField('fontFamily', 'Fonte', clip.fontFamily || 'Inter', [['Inter', 'Inter'], ['Arial', 'Arial'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times'], ['Courier New', 'Courier'], ['Impact', 'Impact'], ['Verdana', 'Verdana']])}${rangeField('fontSize', 'Tamanho da fonte', clip.fontSize || 48, 8, 220, 1, value => `${value} px`)}<div class="form-grid two-columns">${colorField('color', 'Cor do texto', clip.color)}${colorField('background', 'Cor do fundo', clip.background === 'transparent' ? '#000000' : clip.background)}</div><div class="text-style-row"><button data-action="bold" class="${Number(clip.fontWeight) >= 700 ? 'active' : ''}" aria-label="Negrito"><i class="fa-solid fa-bold"></i></button><button data-action="italic" class="${clip.fontStyle === 'italic' ? 'active' : ''}" aria-label="Itálico"><i class="fa-solid fa-italic"></i></button><button data-action="align" data-value="left" class="${clip.align === 'left' ? 'active' : ''}" aria-label="Alinhar à esquerda"><i class="fa-solid fa-align-left"></i></button><button data-action="align" data-value="center" class="${clip.align !== 'left' && clip.align !== 'right' ? 'active' : ''}" aria-label="Centralizar"><i class="fa-solid fa-align-center"></i></button><button data-action="align" data-value="right" class="${clip.align === 'right' ? 'active' : ''}" aria-label="Alinhar à direita"><i class="fa-solid fa-align-right"></i></button></div>${rangeField('backgroundOpacity', 'Opacidade do fundo', clip.background === 'transparent' ? 0 : (clip.backgroundOpacity ?? 1), 0, 1, .01, value => `${Math.round(value * 100)}%`)}${rangeField('padding', 'Espaçamento do fundo', clip.padding || 0, 0, 60, 1, value => `${value} px`)}${toggleField('shadow', 'Sombra do texto', !!clip.shadow)}${rangeField('shadowBlur', 'Desfoque da sombra', clip.shadowBlur || 8, 0, 40, 1, value => `${value} px`)}${rangeField('strokeWidth', 'Largura do contorno', clip.strokeWidth || 0, 0, 15, .5, value => `${value} px`)}${colorField('strokeColor', 'Cor do contorno', clip.strokeColor || '#000000')}${rangeField('opacity', 'Transparência do texto', clip.opacity ?? 1, 0, 1, .01, value => `${Math.round(value * 100)}%`)}${rangeField('maxWidth', 'Largura máxima', clip.maxWidth || .82, .1, 1, .01, value => `${Math.round(value * 100)}%`)}`;
  }
  content.innerHTML = `<div class="selected-clip-header"><span class="selected-clip-icon"><i class="fa-solid ${icons[clip.kind] || 'fa-clone'}"></i></span><div><strong>${escapeHTML(clip.name)}</strong><small>${TRACKS.find(track => track.id === clip.track)?.name || clip.track} · ${formatDuration(clip.duration)}</small></div></div><div class="inspector-tabs">${tabs.map(([id, name]) => `<button class="inspector-tab ${id === inspectorTab ? 'active' : ''}" data-tab="${id}">${name}</button>`).join('')}</div><section class="inspector-section">${body}</section><div class="inspector-actions"><button class="secondary-button" data-action="duplicate"><i class="fa-regular fa-copy"></i> Duplicar</button><button class="secondary-button" data-action="delete"><i class="fa-regular fa-trash-can"></i> Excluir</button></div>`;
}

function updateInspectorProperty(input, isFinal = false) {
  const clip = primaryClip();
  if (!clip || !input.dataset.prop) return;
  if (!inspectorEditing) { recordHistory(); inspectorEditing = true; }
  const path = input.dataset.prop;
  let value;
  if (input.type === 'checkbox') value = input.checked;
  else if (input.type === 'number' || input.type === 'range') value = Number(input.value);
  else value = input.value;
  if (path === 'backgroundOpacity' && clip.kind === 'text') {
    if (clip.background === 'transparent') clip.background = '#000000';
  }
  if (path === 'freeze' && value) clip.freezeTime = Math.max(0, (engine.time - clip.start) * clip.speed);
  setNested(clip, path, value);
  if (path === 'speed' && ['video', 'audio'].includes(clip.kind)) clip.duration = Math.max(.1, clip.sourceDuration / Math.max(.05, clip.speed));
  if (path === 'duration' && ['video', 'audio'].includes(clip.kind)) clip.sourceDuration = clip.duration * clip.speed;
  if (path === 'sourceStart') {
    const item = media.metadata(clip.mediaId);
    if (item) clip.sourceStart = clamp(value, 0, Math.max(0, item.duration - .05));
  }
  const output = $(`[data-output="${CSS.escape(path)}"]`, $('#inspector-content'));
  if (output) {
    if (['opacity', 'volume', 'effectIntensity', 'transition.intensity', 'backgroundOpacity', 'maxWidth'].includes(path)) output.textContent = `${Math.round(value * 100)}%`;
    else if (['brightness', 'contrast', 'saturation'].includes(path)) output.textContent = `${Math.round(value * 100)}%`;
    else if (path === 'scale') output.textContent = `${Math.round(value * 100)}%`;
    else if (path === 'speed') output.textContent = `${Number(value).toFixed(2)}×`;
    else if (path === 'rotation') output.textContent = `${value}°`;
    else if (path.toLowerCase().includes('duration') || path.startsWith('fade')) output.textContent = `${value} s`;
    else output.textContent = value;
  }
  afterChange({ rebuild: isFinal || ['start', 'duration', 'speed', 'sourceStart'].includes(path), inspector: false });
}

function handleInspectorAction(button) {
  const clip = primaryClip();
  const action = button.dataset.action;
  if (action === 'duplicate') return duplicateSelected();
  if (action === 'delete') return deleteSelected();
  if (!clip) return;
  if (action === 'detach') { detachAudio(clip); return; }
  recordHistory();
  if (action === 'flipH') clip.flipH = !clip.flipH;
  if (action === 'flipV') clip.flipV = !clip.flipV;
  if (action === 'rotate-left') clip.rotation = (clip.rotation || 0) - 90;
  if (action === 'rotate-right') clip.rotation = (clip.rotation || 0) + 90;
  if (action === 'bold') clip.fontWeight = Number(clip.fontWeight) >= 700 ? 400 : 800;
  if (action === 'italic') clip.fontStyle = clip.fontStyle === 'italic' ? 'normal' : 'italic';
  if (action === 'align') clip.align = button.dataset.value;
  if (action === 'position') {
    const index = Number(button.dataset.position);
    clip.x = [.15, .5, .85][index % 3];
    clip.y = [.15, .5, .85][Math.floor(index / 3)];
  }
  if (action === 'reset-color') Object.assign(clip, { brightness: 1, contrast: 1, saturation: 1, temperature: 0, effect: 'none', effectIntensity: 1 });
  afterChange();
}

async function detachAudio(clip = primaryClip()) {
  if (!clip || clip.kind !== 'video') { toast('Selecione um clipe de vídeo com áudio.', 'warning'); return; }
  const resource = media.get(clip.mediaId);
  if (!resource?.blob) { toast('O arquivo de vídeo não está disponível para extrair o áudio.', 'warning'); return; }
  setLoading(true, 'Verificando a faixa de áudio do vídeo…');
  try {
    // decodeAudioData only succeeds when the browser can really decode the embedded audio.
    await media.ensureAudio(clip.mediaId);
    recordHistory();
    const audio = defaultClip({
      id: uid('clip'), mediaId: clip.mediaId, name: `${clip.name} · áudio`, kind: 'audio', track: 'music',
      start: clip.start, duration: clip.duration, sourceStart: clip.sourceStart, sourceDuration: clip.sourceDuration,
      speed: clip.speed, volume: clip.volume, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut
    });
    project.clips.push(audio);
    clip.muted = true;
    selectedIds = [audio.id];
    timeline.setSelection(selectedIds);
    afterChange();
    toast('Áudio separado em uma faixa independente.', 'success');
  } catch (error) {
    toast(`A separação não é suportada para este arquivo neste navegador: ${error.message}`, 'warning', 7000);
  } finally {
    setLoading(false);
  }
}

function addText(presetId = 'custom', overrides = {}) {
  const preset = TEXT_PRESETS[presetId] || TEXT_PRESETS.custom;
  recordHistory();
  const clip = defaultClip({
    ...deepClone(preset), ...overrides, id: uid('clip'), kind: 'text', track: 'text', start: engine.time,
    duration: overrides.duration || (presetId === 'credits' ? 8 : 5), fontFamily: 'Inter', fontStyle: preset.fontStyle || 'normal',
    lineHeight: 1.25, maxWidth: .82, strokeWidth: 0, strokeColor: '#000000', outAnimation: 'none', outDuration: .6
  });
  project.clips.push(clip);
  selectedIds = [clip.id];
  timeline.setSelection(selectedIds);
  afterChange();
  openInspectorMobile(true);
  return clip;
}

function addElement(type) {
  recordHistory();
  const clip = defaultClip({ id: uid('clip'), kind: 'shape', track: 'text', name: `Forma · ${type}`, shape: type, start: engine.time, duration: 5, color: '#4d8dff', color2: '#b45de5', scale: 1 });
  project.clips.push(clip);
  selectedIds = [clip.id];
  timeline.setSelection(selectedIds);
  afterChange();
}

function addSticker(sticker) {
  recordHistory();
  const clip = defaultClip({ id: uid('clip'), kind: 'sticker', track: 'text', name: `Adesivo ${sticker}`, text: sticker, start: engine.time, duration: 5, fontSize: 110, x: .5, y: .5 });
  project.clips.push(clip);
  selectedIds = [clip.id];
  timeline.setSelection(selectedIds);
  afterChange();
}

function applyTransition(type) {
  const clip = primaryClip();
  if (!clip || !['video', 'image', 'text', 'shape', 'sticker'].includes(clip.kind)) { toast('Selecione um clipe visual na timeline.', 'warning'); return; }
  recordHistory();
  clip.transition.type = type;
  clip.transition.duration = Number($('#transition-duration').value);
  clip.transition.intensity = Number($('#transition-intensity').value);
  clip.transition.direction = $('#transition-direction').value;
  afterChange();
  renderTransitionGrid();
}

function applyEffect(effect) {
  const clip = primaryClip();
  if (!clip || !['video', 'image'].includes(clip.kind)) { toast('Selecione um vídeo ou imagem para aplicar o efeito.', 'warning'); return; }
  recordHistory();
  clip.effect = effect;
  afterChange();
  renderEffectGrid();
}

function renderTransitionGrid() {
  const clip = primaryClip();
  $('#transition-grid').innerHTML = TRANSITIONS.map(item => `<button class="effect-card ${clip?.transition?.type === item.id ? 'active' : ''}" data-transition="${item.id}"><span class="effect-art"><i class="fa-solid ${item.icon}"></i></span><span>${item.name}</span></button>`).join('');
}

function renderEffectGrid() {
  const clip = primaryClip();
  $('#effect-grid').innerHTML = EFFECTS.map(item => `<button class="effect-card ${clip?.effect === item.id ? 'active' : ''}" data-effect="${item.id}"><span class="effect-art" style="--effect-filter:${item.filter === 'none' ? 'none' : item.filter}"></span><span>${item.name}</span></button>`).join('');
}

function renderTemplateList() {
  $('#template-list').innerHTML = TEMPLATES.map(template => `<button class="template-card" data-template="${template.id}"><div class="template-art" style="--template-bg:linear-gradient(135deg,${template.colors.join(',')})"><strong>${escapeHTML(template.name)}</strong><small>${template.aspect} · editável</small></div><div class="template-info"><strong>${template.name}</strong><span>${template.description}</span></div></button>`).join('');
}

function renderSoundList() {
  $('#sound-list').innerHTML = SOUNDS.map(sound => `<div class="sound-card"><span class="sound-card-icon"><i class="fa-solid ${sound.icon}"></i></span><div class="sound-card-info"><strong>${sound.name}</strong><small>${sound.description}</small></div><button class="secondary-button" data-sound="${sound.id}"><i class="fa-solid fa-plus"></i> Adicionar</button></div>`).join('');
}

async function applyTemplate(templateId) {
  const template = TEMPLATES.find(item => item.id === templateId);
  if (!template) return;
  if (project.clips.length && !await confirmAction('Substituir o conteúdo da timeline?', 'O modelo criará uma nova composição no projeto atual. Você poderá desfazer esta ação.', 'Aplicar modelo')) return;
  recordHistory();
  project.clips = [];
  project.aspect = template.aspect;
  template.scenes.forEach((scene, index) => {
    const start = index * 3;
    const background = defaultClip({ id: uid('clip'), kind: 'shape', track: 'text', name: `Fundo · cena ${index + 1}`, shape: 'gradient', start, duration: 3, color: template.colors[index % template.colors.length], color2: template.colors[(index + 1) % template.colors.length], transition: { type: index ? 'dissolve' : 'fade', duration: .6, intensity: 1, direction: 'normal' } });
    const title = defaultClip({ ...TEXT_PRESETS.title, id: uid('clip'), kind: 'text', track: 'text', name: scene, text: index === 0 && templateId === 'social' ? template.title : scene, start, duration: 3, fontSize: template.aspect === '9:16' ? 62 : 68, animation: index % 2 ? 'slide-up' : 'zoom', outAnimation: 'fade', outDuration: .4, shadow: true });
    const accent = defaultClip({ id: uid('clip'), kind: 'shape', track: 'text', name: 'Detalhe gráfico', shape: 'rectangle', start: start + .25, duration: 2.5, color: '#ffffff', opacity: .65, scale: .12, x: .5, y: .72, animation: 'zoom' });
    project.clips.push(background, title, accent);
  });
  await engine.seek(0);
  syncProjectUI();
  afterChange();
  toast(`Modelo “${template.name}” aplicado. Todos os elementos são editáveis.`, 'success');
}

function createSlideshow() {
  const images = project.media.filter(item => item.kind === 'image' && !item.missing);
  if (!images.length) { toast('Importe fotos para criar uma apresentação automática.', 'warning'); return; }
  recordHistory();
  const start = engine.duration;
  const motions = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left'];
  const transitions = ['dissolve', 'slide-left', 'zoom', 'circle'];
  images.forEach((item, index) => {
    const clip = makeMediaClip(item, 'image', start + index * 4);
    clip.duration = 4;
    clip.kenBurns = motions[index % motions.length];
    clip.transition = { type: transitions[index % transitions.length], duration: .8, intensity: 1, direction: 'normal' };
    project.clips.push(clip);
  });
  afterChange();
  toast(`Slideshow criado com ${images.length} foto${images.length > 1 ? 's' : ''}, movimento Ken Burns e transições.`, 'success');
}

async function openDemo() {
  if (project && dirty) await saveProject({ automatic: true, silent: true });
  $('#welcome-overlay').classList.add('hidden');
  const demo = createProject({ name: 'Demonstração · Crie sem limites', aspect: '16:9', resolution: 720, fps: 30 });
  demo.background = '#0b1020';
  const scenes = [
    { title: 'SUAS IDEIAS\nEM MOVIMENTO', subtitle: 'Fotos, vídeos, textos e música em um só lugar', colors: ['#14254b', '#4d8dff'] },
    { title: 'EDIÇÃO\nSEM COMPLICAÇÃO', subtitle: 'Arraste, corte, combine e crie', colors: ['#43245c', '#b45de5'] },
    { title: 'FEITO POR VOCÊ', subtitle: 'Exporte seu vídeo direto do navegador', colors: ['#153e3c', '#39a58d'] }
  ];
  scenes.forEach((scene, index) => {
    const start = index * 4;
    demo.clips.push(defaultClip({ id: uid('clip'), kind: 'shape', track: 'text', name: 'Fundo cinematográfico', shape: 'gradient', start, duration: 4, color: scene.colors[0], color2: scene.colors[1], transition: { type: index === 1 ? 'slide-left' : 'dissolve', duration: .8, intensity: 1, direction: 'normal' } }));
    demo.clips.push(defaultClip({ ...TEXT_PRESETS.title, id: uid('clip'), kind: 'text', track: 'text', name: 'Título da demonstração', text: scene.title, start: start + .25, duration: 3.5, fontSize: 72, animation: 'slide-up', outAnimation: 'fade', outDuration: .5 }));
    demo.clips.push(defaultClip({ ...TEXT_PRESETS.subtitle, id: uid('clip'), kind: 'text', track: 'text', name: 'Subtítulo da demonstração', text: scene.subtitle, start: start + .6, duration: 2.9, y: .68, fontSize: 25, animation: 'fade' }));
    demo.clips.push(defaultClip({ id: uid('clip'), kind: 'shape', track: 'text', name: 'Círculo decorativo', shape: 'circle', start, duration: 4, color: '#ffffff', opacity: .08, scale: 1.8, x: index % 2 ? .85 : .15, y: .2, animation: 'zoom' }));
  });
  await storage.saveProject(demo);
  await loadProject(demo);
  try {
    const sound = await media.synthesizeSound('dawn');
    project.media.push(sound);
    project.clips.push(makeMediaClip(sound, 'music', 0));
    renderMediaLibrary();
    afterChange();
  } catch (error) { toast(`Demonstração criada sem trilha: ${error.message}`, 'warning'); }
  toast('Projeto de demonstração pronto. Pressione Espaço para reproduzir.', 'success', 5000);
}

async function addGeneratedSound(soundId) {
  const definition = SOUNDS.find(sound => sound.id === soundId);
  if (!definition) return;
  setLoading(true, 'Sintetizando áudio original…');
  try {
    await engine.unlockAudio();
    const item = await media.synthesizeSound(soundId);
    recordHistory();
    project.media.push(item);
    const clip = makeMediaClip(item, definition.track, engine.time);
    project.clips.push(clip);
    selectedIds = [clip.id];
    timeline.setSelection(selectedIds);
    afterChange();
    renderMediaLibrary();
    $('#sound-dialog').close();
    toast(`“${definition.name}” gerado e adicionado à timeline.`, 'success');
  } catch (error) { toast(error.message, 'error'); }
  finally { setLoading(false); }
}

async function openProjects() {
  await saveProject({ automatic: true, silent: true });
  const projects = await storage.listProjects();
  const list = $('#project-list');
  if (!projects.length) list.innerHTML = '<div class="empty-state"><h3>Nenhum projeto salvo</h3><p>Crie um projeto para começar.</p></div>';
  else list.innerHTML = projects.map(item => `<article class="project-card ${item.id === project?.id ? 'current' : ''}"><span class="project-card-icon"><i class="fa-solid fa-film"></i></span><div class="project-card-info"><strong>${escapeHTML(item.name)}</strong><small>${item.clips?.length || 0} elementos · ${item.media?.length || 0} arquivos · ${new Date(item.updatedAt).toLocaleString('pt-BR')}</small></div><div class="project-card-actions"><button data-project-action="open" data-id="${item.id}" data-tooltip="Abrir"><i class="fa-regular fa-folder-open"></i></button><button data-project-action="rename" data-id="${item.id}" data-tooltip="Renomear"><i class="fa-solid fa-pen"></i></button><button data-project-action="duplicate" data-id="${item.id}" data-tooltip="Duplicar"><i class="fa-regular fa-copy"></i></button><button data-project-action="export" data-id="${item.id}" data-tooltip="Exportar estrutura JSON"><i class="fa-solid fa-file-export"></i></button><button data-project-action="delete" data-id="${item.id}" data-tooltip="Excluir"><i class="fa-regular fa-trash-can"></i></button></div></article>`).join('');
  if (!$('#project-dialog').open) $('#project-dialog').showModal();
}

async function projectAction(button) {
  const id = button.dataset.id;
  const action = button.dataset.projectAction;
  const target = await storage.getProject(id);
  if (!target) return;
  if (action === 'open') {
    $('#project-dialog').close();
    await loadProject(target);
    toast(`Projeto “${target.name}” aberto.`, 'success');
  } else if (action === 'duplicate') {
    const { copy } = await storage.duplicateProject(target);
    toast('Projeto duplicado. As mídias foram preservadas por referência.', 'success');
    await openProjects();
  } else if (action === 'rename') {
    const name = prompt('Novo nome do projeto:', target.name);
    if (!name?.trim() || name.trim() === target.name) return;
    target.name = name.trim();
    await storage.saveProject(target);
    if (project.id === id) { project.name = target.name; syncProjectUI(); }
    await openProjects();
  } else if (action === 'export') {
    const data = { ...deepClone(target), exportedAt: new Date().toISOString(), application: 'Video Maker Studio', mediaNote: 'Os arquivos binários não são embutidos no JSON. Eles permanecem no IndexedDB e são religados pelos IDs.' };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `${safeFilename(target.name)}.vms.json`);
    toast('Estrutura do projeto exportada em JSON.', 'success');
  } else if (action === 'delete') {
    if (!await confirmAction('Excluir projeto permanentemente?', `“${target.name}” será excluído deste dispositivo. Esta ação não pode ser desfeita.`, 'Excluir projeto')) return;
    await storage.deleteProject(id);
    if (project.id === id) {
      $('#project-dialog').close();
      const remaining = await storage.listProjects();
      if (remaining.length) await loadProject(remaining[0]);
      else await createNewProject({ name: 'Projeto sem título' });
    } else await openProjects();
    toast('Projeto excluído.', 'success');
  }
}

async function importProjectFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.clips) || !Array.isArray(data.media)) throw new Error('O JSON não contém um projeto válido do Video Maker Studio.');
    const imported = normalizeProject(data);
    imported.id = uid('project');
    imported.name = `${data.name || 'Projeto importado'} · importado`;
    imported.createdAt = new Date().toISOString();
    await storage.saveProject(imported);
    $('#project-dialog').close();
    await loadProject(imported);
    const missing = project.media.filter(item => item.missing);
    if (missing.length) toast(`${missing.length} arquivo${missing.length > 1 ? 's não foram encontrados' : ' não foi encontrado'} neste navegador. Clique nos itens da biblioteca para religar os arquivos originais.`, 'warning', 9000);
    else toast('Projeto importado e mídias religadas com sucesso.', 'success');
  } catch (error) { toast(`Falha ao importar projeto: ${error.message}`, 'error', 7000); }
}

function openExportDialog() {
  if (!project.clips.length || !engine.duration) { toast('Adicione conteúdo à timeline antes de exportar.', 'warning'); return; }
  const dimensions = getDimensions(project.aspect, project.resolution, project.customWidth, project.customHeight);
  $('#export-project-name').textContent = project.name;
  $('#export-project-info').textContent = `${dimensions.width} × ${dimensions.height} · ${project.fps} FPS`;
  $('#export-duration').textContent = formatTime(engine.duration, false);
  $('#export-resolution').value = String(project.resolution);
  $('#export-fps').value = String(project.fps);
  $('#export-settings').classList.remove('hidden');
  $('#export-progress-view').classList.add('hidden');
  $('#export-complete-view').classList.add('hidden');
  $('.export-close').disabled = false;
  const note = exporter.nativeMp4 ? 'Este navegador grava MP4 nativamente. A renderização acontece em tempo real, com o áudio mixado.' : 'O vídeo será gravado em tempo real e convertido para MP4 H.264 com FFmpeg.wasm. Se a conversão não estiver disponível, você receberá o WebM renderizado e um aviso explícito.';
  $('#export-format-note span').textContent = note;
  $('#export-dialog').showModal();
}

function updateExportProgress({ phase, progress, eta }) {
  if (phase === 'cancelled') return;
  const percent = Math.round(clamp(progress, 0, 1) * 100);
  $('#export-percent').textContent = `${percent}%`;
  $('#export-progress-bar').style.width = `${percent}%`;
  if (phase === 'loading-ffmpeg') {
    $('#export-percent').textContent = '…';
    $('#export-eta').textContent = 'Carregando codificador FFmpeg.wasm…';
    $('#export-progress-bar').style.width = '15%';
  } else if (phase === 'converting') $('#export-eta').textContent = 'Codificando H.264 localmente…';
  else $('#export-eta').textContent = eta == null ? 'Calculando tempo estimado…' : eta > 0 ? `Aproximadamente ${formatTime(eta, false)} restantes` : 'Finalizando arquivo…';
}

async function startExport() {
  const options = { format: $('#export-format').value, quality: $('#export-quality').value, resolution: Number($('#export-resolution').value), fps: Number($('#export-fps').value), audio: $('#export-audio').checked };
  $('#export-settings').classList.add('hidden');
  $('#export-complete-view').classList.add('hidden');
  $('#export-progress-view').classList.remove('hidden');
  $$('.export-close').forEach(button => { button.disabled = true; });
  $('#export-progress-title').textContent = 'Renderizando seu vídeo';
  $('#export-progress-detail').textContent = 'Mantenha esta aba aberta e visível. A duração da renderização acompanha o vídeo.';
  updateExportProgress({ phase: 'recording', progress: 0, eta: null });
  try {
    const result = await exporter.export(project, options);
    if (exportResultUrl) URL.revokeObjectURL(exportResultUrl);
    exportResultUrl = URL.createObjectURL(result.blob);
    $('#export-result-preview').src = exportResultUrl;
    $('#download-video-btn').href = exportResultUrl;
    $('#download-video-btn').download = result.filename;
    $('#download-video-btn').innerHTML = `<i class="fa-solid fa-download"></i> Baixar ${result.format.toUpperCase()} · ${formatBytes(result.blob.size)}`;
    $('#export-result-info').textContent = `${result.width} × ${result.height} · ${result.fps} FPS · ${formatBytes(result.blob.size)}${result.warning ? ` · ${result.warning}` : ''}`;
    $('#export-progress-view').classList.add('hidden');
    $('#export-complete-view').classList.remove('hidden');
    if (result.warning) toast(result.warning, 'warning', 10000);
    else toast('Vídeo renderizado com sucesso e pronto para download.', 'success', 5000);
  } catch (error) {
    $('#export-progress-view').classList.add('hidden');
    $('#export-settings').classList.remove('hidden');
    if (error.name === 'AbortError') toast('Exportação cancelada. O projeto foi preservado.', 'info');
    else toast(`Falha na exportação: ${error.message}`, 'error', 8000);
  } finally {
    $$('.export-close').forEach(button => { button.disabled = false; });
  }
}

async function startVoiceRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) { toast('Gravação de microfone não suportada neste navegador.', 'error'); return; }
  try {
    await engine.unlockAudio();
    voiceStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
    voiceChunks = [];
    voiceCancelled = false;
    voiceRecorder = new MediaRecorder(voiceStream);
    voiceRecorder.ondataavailable = event => { if (event.data.size) voiceChunks.push(event.data); };
    voiceRecorder.onstop = async () => {
      clearInterval(voiceTimer);
      cancelAnimationFrame(voiceAnimation);
      voiceStream?.getTracks().forEach(track => track.stop());
      voiceStream = null;
      if (voiceCancelled) return;
      const blob = new Blob(voiceChunks, { type: voiceRecorder.mimeType || 'audio/webm' });
      if (blob.size < 100) { toast('Nenhum áudio foi gravado.', 'warning'); return; }
      setLoading(true, 'Adicionando narração…');
      try {
        const extension = blob.type.includes('ogg') ? 'ogg' : 'webm';
        const file = new File([blob], `Narração ${new Date().toLocaleString('pt-BR')}.${extension}`, { type: blob.type });
        const item = await media.importFile(file);
        recordHistory();
        project.media.push(item);
        const clip = makeMediaClip(item, 'narration', voiceStartTime);
        project.clips.push(clip);
        selectedIds = [clip.id];
        timeline.setSelection(selectedIds);
        afterChange();
        renderMediaLibrary();
        $('#voice-dialog').close();
        toast('Narração gravada e sincronizada na timeline.', 'success');
      } catch (error) { toast(`Não foi possível adicionar a narração: ${error.message}`, 'error', 7000); }
      finally { setLoading(false); resetVoiceUI(); }
    };
    voiceStartTime = engine.time;
    voiceStartedAt = performance.now();
    voiceRecorder.start(200);
    $('#voice-record-dot').classList.add('recording');
    $('#voice-start-btn').classList.add('hidden');
    $('#voice-stop-btn').classList.remove('hidden');
    $('#voice-status').textContent = 'Gravando… fale próximo ao microfone.';
    voiceTimer = setInterval(() => { $('#voice-timer').textContent = formatTime((performance.now() - voiceStartedAt) / 1000, false); }, 200);
    visualizeVoice();
  } catch (error) { toast(`Microfone indisponível: ${error.message}`, 'error', 6000); }
}

function visualizeVoice() {
  if (!voiceStream || !engine.audioContext) return;
  const source = engine.audioContext.createMediaStreamSource(voiceStream);
  const analyser = engine.audioContext.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const canvas = $('#voice-visualizer');
  const ctx = canvas.getContext('2d');
  const draw = () => {
    if (!voiceStream) { source.disconnect(); return; }
    analyser.getByteTimeDomainData(data);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#4d8dff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    data.forEach((value, index) => {
      const x = index / (data.length - 1) * canvas.width;
      const y = value / 255 * canvas.height;
      if (!index) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.stroke();
    voiceAnimation = requestAnimationFrame(draw);
  };
  draw();
}

function stopVoiceRecording(cancel = false) {
  voiceCancelled = cancel;
  if (voiceRecorder?.state === 'recording') voiceRecorder.stop();
  else {
    voiceStream?.getTracks().forEach(track => track.stop());
    voiceStream = null;
    clearInterval(voiceTimer);
    cancelAnimationFrame(voiceAnimation);
  }
  if (cancel) resetVoiceUI();
}

function resetVoiceUI() {
  $('#voice-record-dot').classList.remove('recording');
  $('#voice-start-btn').classList.remove('hidden');
  $('#voice-stop-btn').classList.add('hidden');
  $('#voice-timer').textContent = '00:00';
  $('#voice-status').textContent = 'O navegador solicitará acesso ao microfone.';
  const canvas = $('#voice-visualizer');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  voiceRecorder = null;
}

function importCaptionsFile(file) {
  file.text().then(text => {
    const captions = parseCaptions(text);
    if (!captions.length) { toast('Nenhuma legenda válida foi encontrada no arquivo.', 'warning'); return; }
    recordHistory();
    for (const caption of captions) {
      const clip = defaultClip({ ...TEXT_PRESETS.caption, id: uid('clip'), kind: 'text', track: 'text', name: `Legenda · ${caption.text.slice(0, 30)}`, text: caption.text, start: caption.start, duration: caption.end - caption.start, fontFamily: 'Inter', maxWidth: .85 });
      project.clips.push(clip);
    }
    $('#captions-dialog').close();
    afterChange();
    toast(`${captions.length} legendas importadas como clipes editáveis.`, 'success');
  }).catch(error => toast(error.message, 'error'));
}

function startSpeechRecognition() {
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
  if (!Recognition) { toast('Reconhecimento de fala não está disponível neste navegador. Você pode importar SRT ou VTT.', 'warning', 6000); return; }
  try {
    speechRecognition = new Recognition();
    speechRecognition.lang = 'pt-BR';
    speechRecognition.continuous = true;
    speechRecognition.interimResults = true;
    speechStartedAt = performance.now();
    speechStartTime = engine.time;
    speechFinalCount = 0;
    speechTranscript = '';
    speechRecognition.onresult = event => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0].transcript.trim();
        if (result.isFinal && text) {
          const end = speechStartTime + (performance.now() - speechStartedAt) / 1000;
          const duration = clamp(text.split(/\s+/).length / 2.5, 1.5, 6);
          const clip = defaultClip({ ...TEXT_PRESETS.caption, id: uid('clip'), kind: 'text', track: 'text', name: `Legenda · ${text.slice(0, 30)}`, text, start: Math.max(speechStartTime, end - duration), duration, fontFamily: 'Inter' });
          recordHistory();
          project.clips.push(clip);
          speechFinalCount++;
          speechTranscript += `${text}\n`;
          afterChange({ rebuild: false, inspector: false });
        } else if (!result.isFinal) interim += text;
      }
      $('#speech-transcript').textContent = speechTranscript + (interim ? `…${interim}` : '') || 'O texto reconhecido aparecerá aqui.';
    };
    speechRecognition.onerror = event => toast(`Reconhecimento de fala: ${event.error}`, 'error', 5000);
    speechRecognition.onend = () => {
      $('#speech-start-btn').classList.remove('hidden');
      $('#speech-stop-btn').classList.add('hidden');
      timeline.render();
      if (speechFinalCount) toast(`${speechFinalCount} legenda${speechFinalCount > 1 ? 's criadas' : ' criada'} por reconhecimento de fala.`, 'success');
      speechRecognition = null;
    };
    speechRecognition.start();
    $('#speech-start-btn').classList.add('hidden');
    $('#speech-stop-btn').classList.remove('hidden');
    $('#speech-transcript').textContent = 'Ouvindo… fale em português.';
  } catch (error) { toast(error.message, 'error'); }
}

function switchPanel(name) {
  $$('.rail-button[data-panel]').forEach(button => button.classList.toggle('active', button.dataset.panel === name));
  $$('.tool-panel').forEach(panel => panel.classList.toggle('active', panel.dataset.toolPanel === name));
  if (matchMedia('(max-width: 760px)').matches) $('#library-panel').classList.add('mobile-open');
  if (name === 'transitions') renderTransitionGrid();
  if (name === 'effects') renderEffectGrid();
}

function openInspectorMobile(force = true) {
  if (matchMedia('(max-width: 1020px)').matches) $('#inspector').classList.toggle('mobile-open', force);
}

const tutorialSteps = [
  { selector: '#import-btn', title: 'Importe sua história', text: 'Adicione vídeos, fotos e músicas do computador. Os arquivos ficam armazenados localmente no IndexedDB.' },
  { selector: '#media-library', title: 'Construa sua biblioteca', text: 'Clique no botão de adicionar sobre uma mídia ou arraste o arquivo diretamente para uma faixa compatível.' },
  { selector: '.timeline-area', title: 'Edite na timeline', text: 'Mova clipes, arraste as bordas para aparar, use Ctrl+clique para seleção múltipla e ajuste o zoom.' },
  { selector: '#play-btn', title: 'Veja em tempo real', text: 'Reproduza a composição com Espaço. O playhead controla todos os vídeos, textos, efeitos e áudios.' },
  { selector: '#inspector', title: 'Refine cada detalhe', text: 'Selecione um clipe para ajustar cor, velocidade, volume, posição, animações e muito mais.' },
  { selector: '#export-btn', title: 'Exporte de verdade', text: 'Escolha formato, qualidade, resolução e FPS. O vídeo é renderizado no navegador e fica pronto para download.' }
];

function startTutorial() {
  $('#welcome-overlay').classList.add('hidden');
  tutorialIndex = 0;
  $('#tutorial-overlay').classList.remove('hidden');
  showTutorialStep();
}

function showTutorialStep() {
  const step = tutorialSteps[tutorialIndex];
  const target = $(step.selector);
  if (!target) return;
  const rect = target.getBoundingClientRect();
  const spotlight = $('#tutorial-spotlight');
  const pad = 5;
  spotlight.style.left = `${Math.max(4, rect.left - pad)}px`;
  spotlight.style.top = `${Math.max(4, rect.top - pad)}px`;
  spotlight.style.width = `${Math.min(innerWidth - 8, rect.width + pad * 2)}px`;
  spotlight.style.height = `${Math.min(innerHeight - 8, rect.height + pad * 2)}px`;
  $('#tutorial-step').textContent = `PASSO ${tutorialIndex + 1} DE ${tutorialSteps.length}`;
  $('#tutorial-title').textContent = step.title;
  $('#tutorial-text').textContent = step.text;
  $('#tutorial-prev').disabled = tutorialIndex === 0;
  $('#tutorial-next').textContent = tutorialIndex === tutorialSteps.length - 1 ? 'Concluir' : 'Próximo';
  const card = $('#tutorial-card');
  const cardWidth = Math.min(340, innerWidth - 30);
  let left = rect.right + 15;
  if (left + cardWidth > innerWidth - 15) left = Math.max(15, rect.left - cardWidth - 15);
  if (left < 15 || (rect.width > innerWidth * .6)) left = clamp(rect.left, 15, innerWidth - cardWidth - 15);
  let top = clamp(rect.top, 15, innerHeight - 230);
  if (rect.width > innerWidth * .6) top = clamp(rect.top + 70, 15, innerHeight - 230);
  card.style.left = `${left}px`;
  card.style.top = `${top}px`;
}

function endTutorial() {
  $('#tutorial-overlay').classList.add('hidden');
  try { localStorage.setItem('vms:tutorialSeen', '1'); } catch { /* Optional preference. */ }
}

function bindEvents() {
  $('#import-btn').addEventListener('click', () => $('#media-input').click());
  $('#drop-zone').addEventListener('click', () => $('#media-input').click());
  $('#drop-zone').addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') $('#media-input').click(); });
  $('#import-audio-btn').addEventListener('click', () => $('#audio-input').click());
  $('#media-input').addEventListener('change', event => { importFiles([...event.target.files]); event.target.value = ''; });
  $('#audio-input').addEventListener('change', event => { importFiles([...event.target.files], { track: 'music' }); event.target.value = ''; });
  for (const zone of [$('#drop-zone'), document.body]) {
    zone.addEventListener('dragover', event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); $('#drop-zone').classList.add('dragover'); } });
    zone.addEventListener('dragleave', event => { if (!event.relatedTarget) $('#drop-zone').classList.remove('dragover'); });
    zone.addEventListener('drop', event => {
      if (!event.dataTransfer.files?.length || event.target.closest('.track-lane')) return;
      event.preventDefault();
      event.stopPropagation();
      $('#drop-zone').classList.remove('dragover');
      importFiles([...event.dataTransfer.files]);
    });
  }
  $$('.filter-chip').forEach(button => button.addEventListener('click', () => {
    mediaFilter = button.dataset.mediaFilter;
    $$('.filter-chip').forEach(item => item.classList.toggle('active', item === button));
    renderMediaLibrary();
  }));
  $$('.rail-button[data-panel]').forEach(button => button.addEventListener('click', () => switchPanel(button.dataset.panel)));
  $('#close-library-btn').addEventListener('click', () => $('#library-panel').classList.remove('mobile-open'));
  $('#mobile-inspector-btn').addEventListener('click', () => openInspectorMobile(!$('#inspector').classList.contains('mobile-open')));
  $('#close-inspector-btn').addEventListener('click', () => $('#inspector').classList.remove('mobile-open'));
  $('#new-project-btn').addEventListener('click', () => $('#new-project-dialog').showModal());
  $('#modal-new-project').addEventListener('click', () => { $('#project-dialog').close(); $('#new-project-dialog').showModal(); });
  $('#open-project-btn').addEventListener('click', openProjects);
  $('#save-project-btn').addEventListener('click', () => saveProject());
  $('#project-name').addEventListener('input', () => { if (project) { project.name = $('#project-name').value; markDirty(); } });
  $('#project-name').addEventListener('change', () => saveProject({ automatic: true, silent: true }));
  $('#new-project-aspect').addEventListener('change', () => $('#custom-resolution-fields').classList.toggle('hidden', $('#new-project-aspect').value !== 'custom'));
  $('#new-project-form').addEventListener('submit', async event => {
    event.preventDefault();
    await createNewProject({ name: $('#new-project-name').value.trim(), aspect: $('#new-project-aspect').value, resolution: Number($('#new-project-resolution').value), customWidth: Number($('#custom-width').value), customHeight: Number($('#custom-height').value), fps: Number($('#new-project-fps').value) });
    $('#new-project-dialog').close();
  });
  $('#undo-btn').addEventListener('click', undo);
  $('#redo-btn').addEventListener('click', redo);
  $('#play-btn').addEventListener('click', () => engine.playing ? engine.pause() : engine.play());
  $('#skip-start-btn').addEventListener('click', () => engine.seek(0));
  $('#skip-end-btn').addEventListener('click', () => engine.seek(engine.duration));
  $('#rewind-btn').addEventListener('click', () => engine.seek(engine.time - 5));
  $('#forward-btn').addEventListener('click', () => engine.seek(engine.time + 5));
  $('#master-volume').addEventListener('input', event => { engine.setMasterVolume(event.target.value); $('#mute-btn').innerHTML = `<i class="fa-solid ${Number(event.target.value) ? 'fa-volume-high' : 'fa-volume-xmark'}"></i>`; markDirty(); });
  $('#mute-btn').addEventListener('click', () => { const next = engine.masterVolume > 0 ? 0 : 1; engine.setMasterVolume(next); $('#master-volume').value = next; $('#mute-btn').innerHTML = `<i class="fa-solid ${next ? 'fa-volume-high' : 'fa-volume-xmark'}"></i>`; markDirty(); });
  $('#aspect-select').addEventListener('change', async event => {
    if (event.target.value === 'custom') {
      const width = Number(prompt('Largura personalizada em pixels:', project.customWidth || 1280));
      const height = Number(prompt('Altura personalizada em pixels:', project.customHeight || 720));
      if (!width || !height) { event.target.value = project.aspect; return; }
      recordHistory(); project.customWidth = clamp(Math.round(width), 16, 7680); project.customHeight = clamp(Math.round(height), 16, 4320);
    } else recordHistory();
    project.aspect = event.target.value;
    engine.resize(); afterChange({ rebuild: false });
  });
  $('#resolution-select').addEventListener('change', event => { recordHistory(); project.resolution = Number(event.target.value); engine.resize(); afterChange({ rebuild: false }); });
  $('#preview-fullscreen-btn').addEventListener('click', () => $('#stage-container').requestFullscreen?.());
  $('#fullscreen-app-btn').addEventListener('click', () => document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.());
  document.addEventListener('fullscreenchange', () => setTimeout(() => engine.fitStage(), 100));
  window.addEventListener('resize', debounce(() => { engine.fitStage(); if (!$('#tutorial-overlay').classList.contains('hidden')) showTutorialStep(); }, 100));
  $('#split-btn').addEventListener('click', splitSelected);
  $('#duplicate-btn').addEventListener('click', duplicateSelected);
  $('#delete-btn').addEventListener('click', deleteSelected);
  $('#trim-start-btn').addEventListener('click', () => trimSelected('start'));
  $('#trim-end-btn').addEventListener('click', () => trimSelected('end'));
  $('#markers-btn').addEventListener('click', markRange);
  $('#remove-range-btn').addEventListener('click', removeMarkedRange);
  $('#timeline-zoom').addEventListener('input', event => timeline.setZoom(event.target.value));
  $('#zoom-in-btn').addEventListener('click', () => timeline.setZoom(timeline.zoom + 15));
  $('#zoom-out-btn').addEventListener('click', () => timeline.setZoom(timeline.zoom - 15));
  $('#fit-timeline-btn').addEventListener('click', () => timeline.fit());
  $('#snap-btn').addEventListener('click', () => timeline.toggleSnap());
  $('#inspector-content').addEventListener('input', event => updateInspectorProperty(event.target, false));
  $('#inspector-content').addEventListener('change', event => { updateInspectorProperty(event.target, true); inspectorEditing = false; });
  $('#inspector-content').addEventListener('click', event => {
    const tab = event.target.closest('[data-tab]');
    if (tab) { inspectorTab = tab.dataset.tab; inspectorEditing = false; renderInspector(); return; }
    const action = event.target.closest('[data-action]');
    if (action) handleInspectorAction(action);
  });
  $$('.text-preset').forEach(button => button.addEventListener('click', () => addText(button.dataset.textPreset)));
  $('#transition-grid').addEventListener('click', event => { const button = event.target.closest('[data-transition]'); if (button) applyTransition(button.dataset.transition); });
  $('#effect-grid').addEventListener('click', event => { const button = event.target.closest('[data-effect]'); if (button) applyEffect(button.dataset.effect); });
  for (const [id, prop] of [['transition-duration', 'duration'], ['transition-intensity', 'intensity']]) {
    $(`#${id}`).addEventListener('input', event => {
      $(`#${id}-value`).textContent = prop === 'duration' ? `${Number(event.target.value).toFixed(1)} s` : `${Math.round(event.target.value * 100)}%`;
      const clip = primaryClip();
      if (clip?.transition) {
        if (!transitionEditing) { recordHistory(); transitionEditing = true; }
        clip.transition[prop] = Number(event.target.value);
        scheduleRender();
        markDirty();
      }
    });
    $(`#${id}`).addEventListener('change', () => { transitionEditing = false; timeline.render(); });
  }
  $('#transition-direction').addEventListener('change', event => { const clip = primaryClip(); if (clip) { recordHistory(); clip.transition.direction = event.target.value; afterChange({ rebuild: false }); } });
  $('#template-list').addEventListener('click', event => { const button = event.target.closest('[data-template]'); if (button) applyTemplate(button.dataset.template); });
  $('#slideshow-btn').addEventListener('click', createSlideshow);
  $('#demo-btn').addEventListener('click', openDemo);
  $$('.element-grid [data-element]').forEach(button => button.addEventListener('click', () => addElement(button.dataset.element)));
  $('#sticker-grid').innerHTML = STICKERS.map(sticker => `<button data-sticker="${sticker}" aria-label="Adicionar ${sticker}">${sticker}</button>`).join('');
  $('#sticker-grid').addEventListener('click', event => { const button = event.target.closest('[data-sticker]'); if (button) addSticker(button.dataset.sticker); });
  $('#background-color').addEventListener('input', event => {
    if (!project) return;
    if (!backgroundEditing) { recordHistory(); backgroundEditing = true; }
    project.background = event.target.value;
    $('#background-color-text').value = event.target.value;
    scheduleRender();
    markDirty();
  });
  $('#background-color').addEventListener('change', () => { backgroundEditing = false; });
  $('#background-color-text').addEventListener('change', event => { if (/^#[0-9a-f]{6}$/i.test(event.target.value)) { recordHistory(); project.background = event.target.value; $('#background-color').value = event.target.value; afterChange({ rebuild: false }); } else toast('Use uma cor hexadecimal no formato #RRGGBB.', 'warning'); });
  $('#sound-library-btn').addEventListener('click', () => $('#sound-dialog').showModal());
  $('#sound-list').addEventListener('click', event => { const button = event.target.closest('[data-sound]'); if (button) addGeneratedSound(button.dataset.sound); });
  $('#detach-audio-btn').addEventListener('click', () => detachAudio());
  $('#record-voice-btn').addEventListener('click', () => { resetVoiceUI(); $('#voice-dialog').showModal(); });
  $('#voice-start-btn').addEventListener('click', startVoiceRecording);
  $('#voice-stop-btn').addEventListener('click', () => stopVoiceRecording(false));
  $$('.voice-close').forEach(button => button.addEventListener('click', () => stopVoiceRecording(true)));
  $('#voice-dialog').addEventListener('cancel', () => stopVoiceRecording(true));
  $('#captions-btn').addEventListener('click', () => $('#captions-dialog').showModal());
  $('#import-captions-btn').addEventListener('click', () => $('#captions-input').click());
  $('#captions-input').addEventListener('change', event => { if (event.target.files[0]) importCaptionsFile(event.target.files[0]); event.target.value = ''; });
  $('#speech-start-btn').addEventListener('click', startSpeechRecognition);
  $('#speech-stop-btn').addEventListener('click', () => speechRecognition?.stop());
  $$('.captions-close').forEach(button => button.addEventListener('click', () => speechRecognition?.stop()));
  $('#export-btn').addEventListener('click', openExportDialog);
  $('#start-export-btn').addEventListener('click', startExport);
  $('#cancel-export-btn').addEventListener('click', () => exporter.cancel());
  $('#export-again-btn').addEventListener('click', () => { $('#export-complete-view').classList.add('hidden'); $('#export-settings').classList.remove('hidden'); });
  $('#export-format').addEventListener('change', event => { $('#export-format-note span').textContent = event.target.value === 'webm' ? 'WebM será codificado diretamente com VP9/VP8 e áudio Opus quando suportado, sem etapa adicional de conversão.' : exporter.nativeMp4 ? 'Este navegador grava MP4 nativamente.' : 'O WebM renderizado será convertido para MP4 H.264 com FFmpeg.wasm; se indisponível, o WebM será entregue com um aviso.'; });
  $('#project-list').addEventListener('click', event => { const button = event.target.closest('[data-project-action]'); if (button) projectAction(button); });
  $('#import-project-btn').addEventListener('click', () => $('#project-input').click());
  $('#project-input').addEventListener('change', event => { if (event.target.files[0]) importProjectFile(event.target.files[0]); event.target.value = ''; });
  $$('.dialog-close').forEach(button => button.addEventListener('click', () => {
    if (button.classList.contains('export-close') && exporter.running) return;
    button.closest('dialog')?.close();
  }));
  $$('dialog').forEach(dialog => dialog.addEventListener('click', event => {
    if (event.target === dialog && !exporter.running && dialog.id !== 'confirm-dialog') {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  }));
  $('#welcome-demo').addEventListener('click', openDemo);
  $('#welcome-new').addEventListener('click', () => { $('#welcome-overlay').classList.add('hidden'); $('#new-project-dialog').showModal(); });
  $('#welcome-tutorial').addEventListener('click', startTutorial);
  $('#tutorial-btn').addEventListener('click', startTutorial);
  $('#tutorial-skip').addEventListener('click', endTutorial);
  $('#tutorial-prev').addEventListener('click', () => { tutorialIndex = Math.max(0, tutorialIndex - 1); showTutorialStep(); });
  $('#tutorial-next').addEventListener('click', () => { if (tutorialIndex >= tutorialSteps.length - 1) endTutorial(); else { tutorialIndex++; showTutorialStep(); } });
  document.addEventListener('keydown', handleKeyboard);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && engine.playing && !exporter.running) engine.pause();
    if (document.hidden && dirty) saveProject({ automatic: true, silent: true });
  });
  window.addEventListener('beforeunload', event => { if (dirty) { event.preventDefault(); event.returnValue = ''; } });
}

function handleKeyboard(event) {
  if (!initialized || exporter.running) return;
  const target = event.target;
  const editingText = target.matches('input, textarea, select, [contenteditable="true"]');
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && event.key.toLowerCase() === 's') { event.preventDefault(); saveProject(); return; }
  if (editingText) return;
  if (event.code === 'Space') { event.preventDefault(); engine.playing ? engine.pause() : engine.play(); }
  else if (modifier && event.key.toLowerCase() === 'z' && !event.shiftKey) { event.preventDefault(); undo(); }
  else if ((modifier && event.key.toLowerCase() === 'y') || (modifier && event.shiftKey && event.key.toLowerCase() === 'z')) { event.preventDefault(); redo(); }
  else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); deleteSelected(); }
  else if (modifier && event.key.toLowerCase() === 'c') { event.preventDefault(); copySelected(); }
  else if (modifier && event.key.toLowerCase() === 'v') { event.preventDefault(); pasteClips(); }
  else if (modifier && event.key.toLowerCase() === 'd') { event.preventDefault(); duplicateSelected(); }
  else if (modifier && event.key.toLowerCase() === 'a') { event.preventDefault(); timeline.selectAll(); }
  else if (event.key === 'ArrowLeft') { event.preventDefault(); engine.seek(engine.time - (event.shiftKey ? 1 : 1 / project.fps)); }
  else if (event.key === 'ArrowRight') { event.preventDefault(); engine.seek(engine.time + (event.shiftKey ? 1 : 1 / project.fps)); }
  else if (event.key.toLowerCase() === 's' && !modifier) { event.preventDefault(); splitSelected(); }
  else if (event.key === 'Home') { event.preventDefault(); engine.seek(0); }
  else if (event.key === 'End') { event.preventDefault(); engine.seek(engine.duration); }
}

async function init() {
  bindEvents();
  renderTransitionGrid();
  renderEffectGrid();
  renderTemplateList();
  renderSoundList();
  setLoading(true, 'Abrindo o estúdio…');
  try {
    await storage.init();
    await storage.requestPersistence();
    const projects = await storage.listProjects();
    let lastId = null;
    try { lastId = localStorage.getItem('vms:lastProject'); } catch { /* Optional preference. */ }
    const last = projects.find(item => item.id === lastId) || projects[0];
    if (last) await loadProject(last);
    else {
      const first = createProject({ name: 'Meu primeiro vídeo' });
      await storage.saveProject(first);
      await loadProject(first, { showWelcome: true });
    }
    const estimate = await storage.estimate();
    if (estimate?.quota && estimate.usage / estimate.quota > .85) toast('O armazenamento do navegador está quase cheio. Exporte backups e remova projetos que não precisa mais.', 'warning', 8000);
  } catch (error) {
    console.error(error);
    toast(`Não foi possível iniciar o editor: ${error.message}`, 'error', 12000);
    $('#welcome-overlay').classList.remove('hidden');
  } finally {
    setLoading(false);
  }
}

init();
