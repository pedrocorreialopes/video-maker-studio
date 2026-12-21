// ============================================================
// Video Maker Studio – bootstrap e orquestração do aplicativo
// ============================================================
import {
  $, $$, toast, openModal, confirmDialog, promptDialog, fmtTime, clamp, debounce,
  escapeHtml, isTypingTarget, uid, deepClone, downloadBlob, safeFilename,
} from './utils.js';
import * as db from './db.js';
import {
  state, on, emit, createProjectData, setProject, saveProject, flushSave, undo, redo,
  canUndo, canRedo, commit, projectDuration, select, clearSelection, selectedClips,
  setZoom, findClip, clipEnd, clipsOnTrack, touch, findFreeStart, projectSize, makeClip, addClip, splitClip,
} from './state.js';
import {
  initLibraryUI, renderLibrary, importFiles, hydrateProjectMedia, addMediaToTimeline, clearCaches,
  getBlob, deleteMedia,
} from './media.js';
import {
  initTimeline, renderTimeline, renderPlayhead, updateDurationLabel, scrollToPlayhead,
  selectAllClips, refreshClipEl,
} from './timeline.js';
import { renderInspector, toggleInspectorDrawer, closeInspectorDrawer } from './inspector.js';
import { renderAllPanels, renderTransitionsPanel, renderEffectsPanel, openCaptionsTool } from './panels.js';
import { openExportDialog, isExporting } from './exporter.js';
import { createDemoProject, applyTemplate } from './templates.js';
import {
  renderFrame, syncVideos, pauseAllVideos, requestRender, runtime, attachVideoAudio,
} from './compositor.js';
import { audioEngine } from './audio.js';

const TOOL_TITLES = {
  media: 'Mídia', text: 'Texto', transitions: 'Transições', effects: 'Efeitos',
  audio: 'Áudio', elements: 'Elementos', templates: 'Modelos',
};

let previewCtx = null;
let rafLoop = null;
let playStartWall = 0;
let lastAutoScroll = 0;
let ready = false;
const audioLoading = new Set();

// ============================================================
// Inicialização
// ============================================================
boot().catch((err) => {
  console.error('[boot]', err);
  toast('Erro ao iniciar o aplicativo: ' + (err?.message || err), 'error', 6000);
});

async function boot() {
  bindTopbar();
  bindRail();
  bindTransport();
  bindStageEvents();
  bindGlobalDnD();
  bindKeyboard();
  bindStateEvents();
  bindMobileDock();
  bindLifecycle();

  initLibraryUI();
  initTimeline();

  const canvas = $('#preview');
  previewCtx = canvas.getContext('2d', { alpha: false });

  // Áudio só pode ser iniciado após um gesto do usuário; garantimos na primeira interação
  window.addEventListener('pointerdown', unlockAudio, { once: true, capture: true });
  window.addEventListener('keydown', unlockAudio, { once: true, capture: true });

  // Projetos
  db.requestPersistentStorage();
  let projects = [];
  try { projects = await db.listProjects(); } catch (err) {
    console.warn('IndexedDB indisponível:', err);
    toast('Armazenamento local indisponível neste navegador. O progresso não será salvo automaticamente.', 'error', 5000);
  }
  const lastId = await db.kvGet('lastProjectId', null);
  let project = null;
  if (projects.length) {
    project = projects.find((p) => p.id === lastId) || projects[0];
  }
  if (!project) {
    // Primeiro uso: cria o projeto de demonstração
    try {
      project = await createDemoProject();
      setProject(project);
      await db.putProject(deepClone(project));
      await db.kvSet('lastProjectId', project.id);
      const seenTutorial = await db.kvGet('tutorialSeen', false);
      ready = true;
      await afterProjectLoaded();
      if (!seenTutorial) setTimeout(() => openTutorial(true), 500);
      return;
    } catch (err) {
      console.error('Falha no projeto de demonstração', err);
      project = createProjectData('Meu Vídeo');
      await db.putProject(deepClone(project)).catch(() => {});
    }
  }
  setProject(project);
  ready = true;
  await afterProjectLoaded();
  startLoop();
  setInterval(() => { if (state.dirty && !isExporting()) flushSave(); }, 20000);
  document.addEventListener('visibilitychange', () => { if (document.hidden && state.dirty) flushSave(); });
}

function unlockAudio() {
  audioEngine.ensure().then(() => attachVideoAudio()).catch(() => {});
}

async function afterProjectLoaded() {
  renderFrameToPreview(state.time);
  layoutCanvas();
  renderLibrary();
  renderAllPanels();
  renderInspector();
  updateTimeUI();
  updateHistoryButtons();
  const nameInput = $('#projectName');
  if (nameInput) nameInput.value = state.project.name;
  document.title = `${state.project.name} – Video Maker Studio`;
  // carrega blobs/áudio do projeto aberto
  try { await hydrateProjectMedia(state.project); } catch (err) { console.warn(err); }
  await ensureAudioBuffs();
  emit('clips');
  requestRender();
}

/** Garante que os buffers de áudio dos clipes estão decodificados */
async function ensureAudioBuffs() {
  if (!state.project) return;
  if (!audioEngine.ctx) {
    // decodificação exige AudioContext; cria sem gesto (pode ficar suspenso, mas decodifica)
    try { await audioEngine.ensure(); } catch { /* ignore */ }
  }
  const ids = new Set();
  for (const c of state.project.clips) {
    if (!c.mediaId) continue;
    if (['music', 'voice', 'sfx'].includes(c.track) || c.mediaKind === 'audio') ids.add(c.mediaId);
  }
  for (const id of ids) {
    if (audioEngine.getBuffer(id) || audioLoading.has(id)) continue;
    audioLoading.add(id);
    try {
      const meta = state.project.media.find((m) => m.id === id);
      if (meta?.kind !== 'audio') { audioLoading.delete(id); continue; }
      const blob = await getBlob(id);
      if (blob) await audioEngine.loadBuffer(id, blob);
    } catch (err) { console.warn('[áudio]', err); }
    audioLoading.delete(id);
  }
  requestRender();
}

// ============================================================
// Renderização da pré-visualização
// ============================================================
function layoutCanvas() {
  const area = $('.preview-area');
  const wrap = $('#canvasWrap');
  const canvas = $('#preview');
  if (!area || !wrap || !canvas || !state.project) return;
  const cs = getComputedStyle(area);
  const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const availW = Math.max(60, area.clientWidth - padX);
  const availH = Math.max(40, area.clientHeight - padY);
  const { width: pw, height: ph } = projectSize();
  const ratio = pw / ph;
  let w = availW, h = w / ratio;
  if (h > availH) { h = availH; w = h * ratio; }
  wrap.style.width = `${Math.floor(w)}px`;
  wrap.style.height = `${Math.floor(h)}px`;
  const maxDim = Math.min(1280, Math.max(pw, ph));
  const scale = Math.min(1, maxDim / Math.max(pw, ph));
  const cw = Math.max(2, Math.round(pw * scale));
  const ch = Math.max(2, Math.round(ph * scale));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
}

function renderFrameToPreview(t) {
  if (!previewCtx || !state.project) return;
  const canvas = $('#preview');
  try { renderFrame(previewCtx, canvas.width, canvas.height, t); } catch (err) { console.error('[render]', err); }
}

function startLoop() {
  if (rafLoop) cancelAnimationFrame(rafLoop);
  const tick = () => {
    rafLoop = requestAnimationFrame(tick);
    if (!state.project) return;
    if (state.playing) {
      const dur = projectDuration();
      let t = (performance.now() - playStartWall) / 1000;
      if (t < 0) t = 0;
      if (t >= dur) {
        state.time = dur;
        pausePlayback();
        updateTimeUI();
        return;
      }
      state.time = t;
      syncVideos(t, true);
      renderFrameToPreview(t);
      runtime.needsRender = false;
      updateTimeUI(true);
      const now = performance.now();
      if (now - lastAutoScroll > 450) { lastAutoScroll = now; scrollToPlayhead(false); }
    } else if (runtime.needsRender) {
      runtime.needsRender = false;
      syncVideos(state.time, false);
      renderFrameToPreview(state.time);
    }
  };
  rafLoop = requestAnimationFrame(tick);
}

runtime.onNeedsRender = () => { /* loop cuida do redesenho */ };

function updateTimeUI(light = false) {
  const dur = projectDuration();
  const cur = $('#timeCur'), durEl = $('#timeDur'), fill = $('#progressFill');
  if (cur) cur.textContent = fmtTime(Math.min(state.time, Math.max(dur, state.time)));
  if (durEl) durEl.textContent = fmtTime(dur);
  if (fill) fill.style.width = `${dur > 0 ? clamp(state.time / dur, 0, 1) * 100 : 0}%`;
  if (!light) renderPlayhead();
  const playBtn = $('#btnPlay');
  if (playBtn) playBtn.innerHTML = `<i class="fa-solid ${state.playing ? 'fa-pause' : 'fa-play'}"></i>`;
  const dockPlay = $('#dockPlay');
  if (dockPlay) dockPlay.innerHTML = `<i class="fa-solid ${state.playing ? 'fa-pause' : 'fa-play'}"></i><span>${state.playing ? 'Pausar' : 'Reproduzir'}</span>`;
}

// ============================================================
// Reprodução
// ============================================================
async function play() {
  if (!state.project) return;
  const dur = projectDuration();
  if (dur <= 0.01) { toast('Adicione mídias à linha do tempo para reproduzir.', 'warn'); return; }
  if (isExporting()) { toast('Aguarde a exportação terminar.', 'info'); return; }
  if (state.playing) return;
  if (state.time >= dur - 0.03) state.time = 0;
  await audioEngine.ensure().catch(() => null);
  attachVideoAudio();
  await ensureAudioBuffs();
  audioEngine.stopAll();
  const t0 = state.time;
  const audioClips = state.project.clips
    .filter((c) => ['music', 'voice', 'sfx'].includes(c.track) && !c.muted && c.mediaId)
    .sort((a, b) => a.start - b.start);
  try { audioEngine.scheduleClips(audioClips, t0, audioEngine.clipBus, 0.07); } catch (err) { console.warn('[play] áudio', err); }
  syncVideos(t0, true);
  state.playing = true;
  playStartWall = performance.now() + 70 - t0 * 1000;
  updateTimeUI();
  emit('playstate', true);
}

function pausePlayback() {
  if (!state.playing) return;
  state.playing = false;
  audioEngine.stopAll();
  pauseAllVideos();
  updateTimeUI();
  requestRender();
  emit('playstate', false);
}

function togglePlay() {
  if (state.playing) pausePlayback(); else play();
}

function seek(t, { keepPlaying = null } = {}) {
  if (!state.project) return;
  const dur = projectDuration();
  const wasPlaying = keepPlaying === null ? state.playing : keepPlaying;
  const target = clamp(t, 0, Math.max(dur, 0));
  if (wasPlaying) {
    pausePlayback();
    state.time = target;
    updateTimeUI();
    play();
    return;
  }
  state.time = target;
  syncVideos(target, false);
  updateTimeUI();
  requestRender();
}

// ============================================================
// Topbar / menus / projetos
// ============================================================
function bindTopbar() {
  const dropdown = $('#menuDropdown');
  const menuBtn = $('#btnMenu');
  // itens extras de menu (JSON)
  const extra = document.createElement('div');
  extra.innerHTML = `<hr><button data-menu="export-json"><i class="fa-solid fa-file-code"></i>Exportar estrutura (.json)</button>
    <button data-menu="import-json"><i class="fa-solid fa-file-import"></i>Importar estrutura (.json)</button>`;
  dropdown.appendChild(extra);

  const closeMenu = () => { dropdown.hidden = true; menuBtn.setAttribute('aria-expanded', 'false'); };
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const show = dropdown.hidden;
    dropdown.hidden = !show;
    menuBtn.setAttribute('aria-expanded', String(show));
  });
  document.addEventListener('click', (e) => { if (!dropdown.hidden && !e.target.closest('.menu-wrap')) closeMenu(); });
  dropdown.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-menu]');
    if (!btn) return;
    closeMenu();
    handleMenu(btn.dataset.menu);
  });

  $('#btnNew').addEventListener('click', openNewProjectDialog);
  $('#btnOpen').addEventListener('click', openProjectsDialog);
  $('#btnSave').addEventListener('click', saveCurrent);
  $('#btnUndo').addEventListener('click', () => { if (undo()) { toast('Ação desfeita.', 'info', 1400); refreshAfterHistory(); } });
  $('#btnRedo').addEventListener('click', () => { if (redo()) { toast('Ação refeita.', 'info', 1400); refreshAfterHistory(); } });
  $('#btnExport').addEventListener('click', openExportDialog);

  const nameInput = $('#projectName');
  nameInput.addEventListener('change', () => {
    const name = nameInput.value.trim() || 'Projeto sem título';
    state.project.name = name;
    nameInput.value = name;
    document.title = `${name} – Video Maker Studio`;
    touch();
  });
  nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') nameInput.blur(); });

  $('#panelClose')?.addEventListener('click', closeToolPanel);
}

function handleMenu(action) {
  switch (action) {
    case 'new': openNewProjectDialog(); break;
    case 'open': openProjectsDialog(); break;
    case 'save': saveCurrent(); break;
    case 'duplicate': duplicateCurrentProject(); break;
    case 'rename': renameCurrentProject(); break;
    case 'delete': deleteCurrentProject(); break;
    case 'tutorial': openTutorial(false); break;
    case 'about': openAbout(); break;
    case 'export-json': exportProjectJson(); break;
    case 'import-json': importProjectJson(); break;
    default: break;
  }
}

async function saveCurrent() {
  if (!state.project) return;
  await saveProject('manual');
  toast('Projeto salvo com sucesso.', 'ok', 1800);
}

function refreshAfterHistory() {
  renderLibrary();
  renderInspector();
  renderAllPanels();
  updateTimeUI();
  updateHistoryButtons();
  emit('clips');
  requestRender();
}

function updateHistoryButtons() {
  const u = $('#btnUndo'), r = $('#btnRedo');
  if (u) u.disabled = !canUndo();
  if (r) r.disabled = !canRedo();
}

function openNewProjectDialog() {
  let aspect = '16:9';
  const body = `
    <div class="form-grid">
      <div class="full field">
        <label>Nome do projeto</label>
        <input type="text" id="npName" maxlength="80" value="Meu Vídeo" placeholder="Nome do projeto">
      </div>
      <div class="full">
        <label style="font-size:11.5px;color:var(--text-dim);font-weight:500;display:block;margin-bottom:5px">Formato (proporção)</label>
        <div class="aspect-options" id="npAspects"></div>
      </div>
      <div class="field">
        <label>Resolução</label>
        <select id="npRes">
          <option value="480p">480p (SD)</option>
          <option value="720p">720p HD</option>
          <option value="1080p" selected>1080p Full HD</option>
          <option value="2k">2K (1440p)</option>
          <option value="4k">4K (2160p)</option>
        </select>
      </div>
      <div class="field">
        <label>Taxa de quadros</label>
        <select id="npFps">
          <option value="24">24 FPS (cinema)</option>
          <option value="30" selected>30 FPS (padrão)</option>
          <option value="60">60 FPS (suave)</option>
        </select>
      </div>
      <div class="full">
        <label style="font-size:11.5px;color:var(--text-dim);font-weight:500;display:block;margin-bottom:5px">Começar com</label>
        <select id="npStart">
          <option value="empty" selected>Projeto vazio</option>
          <option value="demo">Projeto de demonstração (modelo pronto)</option>
        </select>
      </div>
    </div>`;
  openModal({
    title: 'Novo Projeto', icon: 'fa-file-circle-plus', body,
    footer: `<button class="btn" data-role="cancel">Cancelar</button><button class="btn primary" id="npCreate"><i class="fa-solid fa-check"></i> Criar projeto</button>`,
    onMount(h) {
      const aspects = h.body.querySelector('#npAspects');
      const renderAspects = () => {
        aspects.innerHTML = [
          { id: '16:9', label: '16:9', desc: 'YouTube e TV' }, { id: '9:16', label: '9:16', desc: 'Reels, TikTok, Shorts' },
          { id: '1:1', label: '1:1', desc: 'Instagram' }, { id: '4:5', label: '4:5', desc: 'Instagram Feed' },
          { id: '4:3', label: '4:3', desc: 'Tradicional' }, { id: 'custom', label: 'Personalizado', desc: 'Escolha a proporção' },
        ].map((a) => {
          const shapes = { '16:9': [32, 18], '9:16': [15, 26], '1:1': [22, 22], '4:5': [18, 22.5], '4:3': [28, 21], custom: [24, 19] };
          const [w, hh] = shapes[a.id];
          return `<button type="button" class="aspect-opt ${a.id === aspect ? 'active' : ''}" data-a="${a.id}" title="${escapeHtml(a.desc)}">
            <span class="shape" style="width:${w}px;height:${hh}px"></span>${escapeHtml(a.label)}</button>`;
        }).join('');
      };
      renderAspects();
      aspects.addEventListener('click', (e) => {
        const b = e.target.closest('[data-a]');
        if (!b) return;
        aspect = b.dataset.a;
        aspects.querySelectorAll('.aspect-opt').forEach((x) => x.classList.toggle('active', x === b));
      });
      h.foot.querySelector('[data-role="cancel"]').addEventListener('click', () => h.close());
      h.foot.querySelector('#npCreate').addEventListener('click', async () => {
        const name = h.body.querySelector('#npName').value.trim() || 'Meu Vídeo';
        const resolution = h.body.querySelector('#npRes').value;
        const fps = Number(h.body.querySelector('#npFps').value);
        const startWith = h.body.querySelector('#npStart').value;
        const aspectId = aspect === 'custom' ? '16:9' : aspect;
        h.close();
        await createAndOpenProject({ name, aspect: aspectId, resolution, fps, startWith });
      });
      setTimeout(() => { h.body.querySelector('#npName')?.select(); }, 40);
    },
  });
}

async function createAndOpenProject({ name, aspect, resolution, fps, startWith }) {
  await flushSave().catch(() => {});
  let project;
  if (startWith === 'demo') {
    project = await createDemoProject();
    project.name = name;
    project.settings.aspect = aspect;
    project.settings.resolution = resolution;
    project.settings.fps = fps;
    setProject(project);
  } else {
    project = createProjectData(name, { aspect, resolution, fps });
    setProject(project);
  }
  await db.putProject(deepClone(project));
  await db.kvSet('lastProjectId', project.id);
  state.dirty = false;
  await afterProjectLoaded();
  emit('clips'); emit('selection');
  toast(`Projeto "${name}" criado.`, 'ok', 2200);
}

async function openProjectsDialog() {
  const projects = await db.listProjects();
  const body = `
    <div style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
      <button class="btn small" id="plNew"><i class="fa-solid fa-plus"></i> Novo projeto</button>
      <button class="btn small" id="plImport"><i class="fa-solid fa-file-import"></i> Importar .json</button>
    </div>
    <div class="project-list" id="plList">
      ${projects.length ? projects.map((p) => {
        const thumb = p.clips.map((c) => c.thumb).find(Boolean);
        const dur = p.clips.length ? Math.max(...p.clips.map((c) => c.start + c.duration)) : 0;
        return `<div class="project-card" data-id="${p.id}">
          <div class="project-thumb">${thumb ? `<img src="${thumb}" alt="">` : '<i class="fa-solid fa-film" style="color:#334155"></i>'}</div>
          <div class="project-info">
            <b>${escapeHtml(p.name)}${p.id === state.project?.id ? '<span class="badge">Aberto</span>' : ''}</b>
            <small>${p.clips.length} clipes • ${fmtTime(dur, false)} • salvo em ${new Date(p.updatedAt || p.createdAt).toLocaleString('pt-BR')}</small>
          </div>
          <div class="btn-row">
            <button class="btn small primary" data-pact="open"><i class="fa-solid fa-folder-open"></i> Abrir</button>
            <button class="btn small" data-pact="rename" title="Renomear"><i class="fa-solid fa-pen"></i></button>
            <button class="btn small" data-pact="duplicate" title="Duplicar"><i class="fa-solid fa-copy"></i></button>
            <button class="btn small danger" data-pact="delete" title="Excluir"><i class="fa-solid fa-trash"></i></button>
          </div>
        </div>`;
      }).join('') : '<p class="hint center">Nenhum projeto salvo ainda. Crie um novo projeto para começar.</p>'}
    </div>`;
  const modal = openModal({
    title: 'Abrir Projeto', icon: 'fa-folder-open', wide: true, body,
    footer: `<button class="btn" data-role="close">Fechar</button>`,
    onMount(h) {
      h.foot.querySelector('[data-role="close"]').addEventListener('click', () => h.close());
      h.body.querySelector('#plNew').addEventListener('click', () => { h.close(); openNewProjectDialog(); });
      h.body.querySelector('#plImport').addEventListener('click', () => { h.close(); importProjectJson(); });
      h.body.querySelector('#plList').addEventListener('click', async (e) => {
        const card = e.target.closest('.project-card');
        const btn = e.target.closest('[data-pact]');
        if (!card || !btn) return;
        const id = card.dataset.id;
        const act = btn.dataset.pact;
        if (act === 'open') {
          h.close();
          await openProjectById(id);
          return;
        }
        if (act === 'rename') {
          const p = await db.getProject(id);
          if (!p) return;
          const name = await promptDialog({ title: 'Renomear projeto', label: 'Novo nome', value: p.name, okLabel: 'Renomear' });
          if (name) {
            p.name = name; p.updatedAt = Date.now();
            await db.putProject(p);
            if (state.project?.id === id) { state.project.name = name; const inp = $('#projectName'); if (inp) inp.value = name; document.title = `${name} – Video Maker Studio`; }
            h.close(); openProjectsDialog();
          }
          return;
        }
        if (act === 'duplicate') {
          const p = await db.getProject(id);
          if (!p) return;
          const copy = deepClone(p);
          copy.id = uid('prj'); copy.name = `${p.name} (cópia)`; copy.createdAt = Date.now(); copy.updatedAt = Date.now();
          await db.putProject(copy);
          toast('Projeto duplicado.', 'ok', 1800);
          h.close(); openProjectsDialog();
          return;
        }
        if (act === 'delete') {
          if (id === state.project?.id) {
            h.close();
            state._pendingDeleteId = id;
            await deleteCurrentProject();
            return;
          }
          const p = await db.getProject(id);
          const ok = await confirmDialog({ title: 'Excluir projeto', message: `Tem certeza que deseja excluir "${p?.name || 'projeto'}"?\nEsta ação não pode ser desfeita.`, okLabel: 'Excluir', danger: true });
          if (!ok) return;
          await db.deleteProject(id);
          toast('Projeto excluído.', 'info', 1800);
          h.close(); openProjectsDialog();
        }
      });
    },
  });
  return modal;
}

async function openProjectById(id) {
  try {
    await flushSave().catch(() => {});
    const p = await db.getProject(id);
    if (!p) { toast('Projeto não encontrado.', 'error'); return; }
    pausePlayback();
    state.project = p;
    state.selection.clear();
    state.time = 0;
    // reinicia histórico
    setProject(p);
    await db.kvSet('lastProjectId', id);
    await afterProjectLoaded();
    emit('clips');
    toast(`Projeto "${p.name}" aberto.`, 'ok', 1800);
  } catch (err) {
    console.error(err);
    toast('Não foi possível abrir o projeto: ' + err.message, 'error');
  }
}

async function duplicateCurrentProject() {
  if (!state.project) return;
  await flushSave();
  const copy = deepClone(state.project);
  copy.id = uid('prj');
  copy.name = `${state.project.name} (cópia)`;
  copy.createdAt = Date.now(); copy.updatedAt = Date.now();
  await db.putProject(copy);
  toast(`Projeto duplicado como "${copy.name}".`, 'ok', 2200);
}

async function renameCurrentProject() {
  if (!state.project) return;
  const name = await promptDialog({ title: 'Renomear projeto', label: 'Novo nome', value: state.project.name, okLabel: 'Renomear' });
  if (!name) return;
  state.project.name = name;
  const inp = $('#projectName');
  if (inp) inp.value = name;
  document.title = `${name} – Video Maker Studio`;
  touch();
  await flushSave();
  toast('Projeto renomeado.', 'ok', 1800);
}

async function deleteCurrentProject() {
  if (!state.project) return;
  const ok = await confirmDialog({
    title: 'Excluir projeto',
    message: `Tem certeza que deseja excluir "${state.project.name}"?\nTodos os clipes e mídias deste projeto serão removidos. Esta ação não pode ser desfeita.`,
    okLabel: 'Excluir projeto', danger: true,
  });
  if (!ok) return;
  const id = state.project.id;
  pausePlayback();
  await db.deleteProject(id);
  clearCaches();
  toast('Projeto excluído.', 'info', 2000);
  // abre o próximo projeto disponível ou cria um novo vazio
  const rest = await db.listProjects();
  if (rest.length) { await openProjectById(rest[0].id); return; }
  const project = createProjectData('Meu Vídeo');
  await db.putProject(deepClone(project));
  await db.kvSet('lastProjectId', project.id);
  setProject(project);
  await afterProjectLoaded();
  emit('clips');
}

// ---------- JSON (estrutura do projeto) ----------
function exportProjectJson() {
  if (!state.project) return;
  const data = { format: 'video-maker-studio-project', version: 1, exportedAt: new Date().toISOString(), project: deepClone(state.project) };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `${safeFilename(state.project.name)}.vms.json`);
  toast('Estrutura do projeto exportada (.json).', 'ok', 2200);
}

function importProjectJson() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const raw = JSON.parse(await file.text());
      const p = raw.project || raw;
      if (!p || !Array.isArray(p.clips) || !p.settings) throw new Error('Arquivo não parece ser um projeto do Video Maker Studio.');
      const project = createProjectData(p.name || file.name.replace(/\.vms\.json$|\.json$/i, '') || 'Projeto importado', p.settings);
      project.clips = (p.clips || []).map((c) => ({ ...c, id: c.id || uid('clip') }));
      project.media = Array.isArray(p.media) ? p.media : [];
      await flushSave().catch(() => {});
      await db.putProject(deepClone(project));
      await db.kvSet('lastProjectId', project.id);
      setProject(project);
      state.project = project;
      await afterProjectLoaded();
      emit('clips');
      toast('Estrutura importada. Mídias externas precisam existir no armazenamento local para serem exibidas.', 'warn', 5000);
    } catch (err) {
      toast('Falha ao importar JSON: ' + err.message, 'error', 4200);
    }
  });
  input.click();
}

// ============================================================
// Painel de ferramentas (rail)
// ============================================================
function bindRail() {
  const rail = $('#rail');
  rail.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn) return;
    if (state.activeTool === btn.dataset.tab && $('#toolPanel').classList.contains('open')) {
      // fecha se já ativo no celular
      closeToolPanel();
      return;
    }
    setTool(btn.dataset.tab, true);
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('#panelBackdrop')) {
      closeToolPanel(); closeInspectorDrawer();
    }
  });
}

function setTool(tab, openOnMobile = false) {
  state.activeTool = tab;
  $$('#rail [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('#toolPanel .tab').forEach((s) => s.classList.toggle('active', s.dataset.tab === tab));
  const title = $('#panelTitle');
  if (title) title.textContent = TOOL_TITLES[tab] || '';
  if (openOnMobile && window.innerWidth <= 760) openToolPanel();
  if (tab === 'transitions') renderTransitionsPanel();
  if (tab === 'effects') renderEffectsPanel();
}

function openToolPanel() {
  $('#toolPanel')?.classList.add('open');
  showBackdrop();
}
function closeToolPanel() {
  $('#toolPanel')?.classList.remove('open');
  hideBackdropIfIdle();
}
function showBackdrop() {
  if (window.innerWidth > 1100) return;
  let bd = $('#panelBackdrop');
  if (!bd) {
    bd = document.createElement('div');
    bd.id = 'panelBackdrop';
    bd.className = 'panel-backdrop';
    document.body.appendChild(bd);
  }
  requestAnimationFrame(() => bd.classList.add('show'));
}
function hideBackdropIfIdle() {
  const insp = $('#inspector');
  if (insp?.classList.contains('open')) return;
  $('#panelBackdrop')?.classList.remove('show');
}
function bindMobileDock() {
  const dock = $('#mobileDock');
  if (!dock) return;
  dock.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dock]');
    if (!btn) return;
    const act = btn.dataset.dock;
    if (act === 'media') {
      if ($('#toolPanel').classList.contains('open') && state.activeTool === 'media') closeToolPanel();
      else { setTool('media', false); openToolPanel(); }
    } else if (act === 'inspector') {
      closeToolPanel();
      toggleInspectorDrawer();
    } else if (act === 'play') {
      togglePlay();
    } else if (act === 'export') {
      openExportDialog();
    }
  });
}

// ============================================================
// Transporte (player) e palco
// ============================================================
function bindTransport() {
  $('#btnPlay').addEventListener('click', togglePlay);
  $('#btnStart').addEventListener('click', () => seek(0));
  $('#btnPrev').addEventListener('click', () => seek(state.time - (state.playing ? 2 : 1)));
  $('#btnNext').addEventListener('click', () => seek(state.time + (state.playing ? 2 : 1)));
  const prog = $('#progressBar');
  let dragging = false;
  const seekFromEvent = (e) => {
    const r = prog.getBoundingClientRect();
    const p = clamp((e.clientX - r.left) / r.width, 0, 1);
    const dur = projectDuration();
    seek(p * dur, { keepPlaying: false });
  };
  prog.addEventListener('pointerdown', (e) => { dragging = true; prog.setPointerCapture(e.pointerId); seekFromEvent(e); });
  prog.addEventListener('pointermove', (e) => { if (dragging) seekFromEvent(e); });
  prog.addEventListener('pointerup', () => { dragging = false; });
  prog.addEventListener('pointercancel', () => { dragging = false; });

  const vol = $('#masterVol');
  vol.addEventListener('input', () => audioEngine.setMasterVolume(Number(vol.value)));

  $('#btnFull').addEventListener('click', () => {
    const stage = $('.stage');
    if (!document.fullscreenElement) stage.requestFullscreen?.().catch(() => toast('Tela cheia não permitida pelo navegador.', 'warn'));
    else document.exitFullscreen?.();
  });
  document.addEventListener('fullscreenchange', () => {
    const btn = $('#btnFull');
    if (btn) btn.innerHTML = `<i class="fa-solid ${document.fullscreenElement ? 'fa-compress' : 'fa-expand'}"></i>`;
    setTimeout(layoutCanvas, 60);
  });
  window.addEventListener('resize', debounce(() => layoutCanvas(), 80));
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(debounce(() => layoutCanvas(), 60));
    ro.observe($('.preview-area'));
  }
}

function bindStageEvents() {
  // duplo clique no palco: play/pause
  $('#canvasWrap')?.addEventListener('dblclick', togglePlay);
}

// ============================================================
// Drag & drop global de arquivos
// ============================================================
function bindGlobalDnD() {
  const dz = $('#dropzone');
  let dragDepth = 0;
  const isFileDrag = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');

  window.addEventListener('dragenter', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    dz?.classList.add('dragover');
  });
  window.addEventListener('dragover', (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dz?.classList.add('dragover');
  });
  window.addEventListener('dragleave', (e) => {
    if (!isFileDrag(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dz?.classList.remove('dragover');
  });
  window.addEventListener('drop', async (e) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    dz?.classList.remove('dragover');
    if (e.target.closest('#tlScroll')) return; // tratado pela timeline
    const files = e.dataTransfer.files;
    if (!files || !files.length) return;
    await importWithProgress(files);
  });
  dz?.addEventListener('click', () => $('#fileInput').click());
  $('#fileInput').addEventListener('change', async (e) => {
    const files = e.target.files;
    if (files?.length) await importWithProgress(files);
    e.target.value = '';
  });
  $('#btnImport')?.addEventListener('click', (e) => { e.stopPropagation(); $('#fileInput').click(); });
}

async function importWithProgress(files) {
  setTool('media', false);
  const dz = $('#dropzone');
  const original = dz ? dz.innerHTML : '';
  if (dz) dz.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i><p><b>Importando…</b></p><p class="hint" id="importProgress">0 / ${files.length}</p>`;
  try {
    await importFiles(files, (i, total, name) => {
      const el = $('#importProgress');
      if (el) el.textContent = `${Math.min(i + 1, total)} / ${total} — ${name || ''}`;
    });
  } finally {
    if (dz) dz.innerHTML = original;
    // re-vincula clique no dropzone restaurado
    dz?.addEventListener('click', () => $('#fileInput').click());
    $('#btnImport')?.addEventListener('click', (e) => { e.stopPropagation(); $('#fileInput').click(); });
    await afterMediaImported();
  }
}

async function afterMediaImported() {
  renderLibrary();
  await ensureAudioBuffs();
  renderInspector();
}

// ============================================================
// Atalhos de teclado
// ============================================================
function bindKeyboard() {
  window.addEventListener('keydown', (e) => {
    // modais abertos capturam o teclado (exceto Escape, tratado em utils)
    if ($('#modalRoot').children.length) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key;
    const typing = isTypingTarget(e.target);
    const k = key.toLowerCase();

    if (typing) {
      if (key === 'Escape') e.target.blur();
      return;
    }

    if (mod && k === 'z') { e.preventDefault(); if (e.shiftKey ? redo() : undo()) { refreshAfterHistory(); } return; }
    if (mod && k === 'y') { e.preventDefault(); if (redo()) refreshAfterHistory(); return; }
    if (mod && k === 's') { e.preventDefault(); saveCurrent(); return; }
    if (mod && k === 'd') { e.preventDefault(); duplicateSelected(); return; }
    if (mod && k === 'c') { e.preventDefault(); copySelected(); return; }
    if (mod && k === 'v') { e.preventDefault(); pasteClipboard(); return; }
    if (mod && k === 'a') { e.preventDefault(); selectAllClips(); return; }
    if (mod) return;

    if (key === ' ') { e.preventDefault(); togglePlay(); return; }
    if (key === 'Delete' || key === 'Backspace') { e.preventDefault(); deleteSelected(); return; }
    if (k === 's') { e.preventDefault(); splitSelected(); return; }
    if (key === 'Home') { e.preventDefault(); seek(0); return; }
    if (key === 'End') { e.preventDefault(); seek(projectDuration()); return; }
    if (key === 'Escape') { clearSelection(); return; }
    if (key === 'ArrowLeft') { e.preventDefault(); seek(state.time - (e.shiftKey ? 1 : 0.1)); return; }
    if (key === 'ArrowRight') { e.preventDefault(); seek(state.time + (e.shiftKey ? 1 : 0.1)); return; }
    if (key === 'ArrowUp') { e.preventDefault(); seek(state.time - 1); return; }
    if (key === 'ArrowDown') { e.preventDefault(); seek(state.time + 1); return; }
    if (k === 'f') { $('#btnFull')?.click(); return; }
  });
}

// ============================================================
// Ações de edição da timeline
// ============================================================
function splitSelected() {
  const t = state.time;
  let targets = selectedClips().filter((c) => t > c.start + 0.05 && t < c.start + c.duration - 0.05);
  if (!targets.length) {
    // clipe sob o playhead (preferindo faixa visual mais alta)
    const order = ['text', 'video', 'image', 'music', 'voice', 'sfx'];
    for (const tr of order) {
      const c = state.project.clips.find((x) => x.track === tr && t > x.start + 0.05 && t < x.start + x.duration - 0.05);
      if (c) { targets = [c]; break; }
    }
  }
  if (!targets.length) { toast('Posicione o playhead sobre um clipe para dividir.', 'warn'); return; }
  const newIds = [];
  for (const c of targets) {
    const right = splitClip(c.id, t);
    if (right) newIds.push(right.id);
  }
  if (newIds.length) {
    select([...targets.map((c) => c.id), ...newIds]);
    commit('Dividir clipe');
    emit('clips');
    updateTimeUI();
    toast(`${newIds.length} clipe(s) dividido(s).`, 'ok', 1600);
  }
}

function duplicateSelected() {
  const sel = selectedClips();
  if (!sel.length) { toast('Selecione clipes para duplicar.', 'warn'); return; }
  const created = [];
  for (const c of sel) {
    const copy = deepClone(c);
    copy.id = uid('clip');
    copy.name = c.name ? `${c.name} (cópia)` : 'Cópia';
    copy.start = findFreeStart(c.track, c.start + c.duration, c.duration);
    state.project.clips.push(copy);
    created.push(copy);
  }
  state.selection = new Set(created.map((c) => c.id));
  touch(); commit('Duplicar clipe');
  emit('clips'); emit('selection');
  toast(`${created.length} clipe(s) duplicado(s).`, 'ok', 1600);
}

function deleteSelected() {
  const sel = selectedClips();
  if (!sel.length) return;
  const ids = sel.map((c) => c.id);
  state.project.clips = state.project.clips.filter((c) => !ids.includes(c.id));
  state.selection.clear();
  touch(); commit('Excluir clipe');
  emit('clips'); emit('selection');
  updateTimeUI();
  toast(`${ids.length} clipe(s) excluído(s). Use Ctrl+Z para desfazer.`, 'info', 2200);
}

function copySelected() {
  const sel = selectedClips();
  if (!sel.length) { toast('Selecione clipes para copiar.', 'warn'); return; }
  const minStart = Math.min(...sel.map((c) => c.start));
  state.clipboard = sel.map((c) => ({ ...deepClone(c), _offset: c.start - minStart }));
  toast(`${sel.length} clipe(s) copiado(s). Pressione Ctrl+V para colar no playhead.`, 'info', 2200);
}

function pasteClipboard() {
  const cb = state.clipboard;
  if (!cb || !cb.length) { toast('Nada para colar. Copie clipes com Ctrl+C.', 'info', 1800); return; }
  const created = [];
  for (const item of cb) {
    const copy = deepClone(item);
    delete copy._offset;
    copy.id = uid('clip');
    const desired = state.time + (item._offset || 0);
    copy.start = findFreeStart(copy.track, desired, copy.duration);
    state.project.clips.push(copy);
    created.push(copy);
  }
  state.selection = new Set(created.map((c) => c.id));
  touch(); commit('Colar clipes');
  emit('clips'); emit('selection');
  updateTimeUI();
  toast(`${created.length} clipe(s) colado(s).`, 'ok', 1600);
}

// ============================================================
// Eventos de estado
// ============================================================
function bindStateEvents() {
  on('seek', (t) => seek(t));
  on('zoom', (v) => { setZoom(v, null, true); });
  on('split', splitSelected);
  on('duplicate', duplicateSelected);
  on('delete', deleteSelected);
  on('copy', copySelected);

  on('selection', () => {
    if (window.innerWidth <= 1100 && selectedClips().length) {
      // em tablet/celular abre o inspetor automaticamente ao selecionar
      if (window.innerWidth <= 760) closeToolPanel();
      toggleInspectorDrawer();
    }
    renderInspector();
    if (state.activeTool === 'transitions') renderTransitionsPanel();
    if (state.activeTool === 'effects') renderEffectsPanel();
  });

  on('clips', () => {
    const dur = projectDuration();
    if (state.time > dur) state.time = Math.max(0, dur);
    updateTimeUI();
    updateDurationLabel();
    requestRender();
    updateHistoryButtons();
    renderInspectorIfIdle();
  });

  on('clip-live', (clip) => {
    if (clip) refreshClipEl(clip.id);
    requestRender();
    updateTimeUI();
  });

  on('clip-changed', (clip) => {
    if (clip) refreshClipEl(clip.id);
    requestRender();
    if (state.activeTool === 'effects') renderEffectsPanel();
  });

  on('settings', () => {
    layoutCanvas();
    renderFrameToPreview(state.time);
    requestRender();
  });

  on('project', () => {
    layoutCanvas();
    updateTimeUI();
    updateHistoryButtons();
  });

  on('project-meta', () => {
    const inp = $('#projectName');
    if (inp && state.project) inp.value = state.project.name;
  });

  on('media', () => {
    renderLibrary();
    ensureAudioBuffs().then(() => requestRender());
  });

  on('waveform', () => { requestRender(); });

  on('saved', (reason) => { /* salvamento silencioso */ });
  on('save-error', (err) => { toast('Erro ao salvar o projeto: ' + (err?.message || 'armazenamento indisponível'), 'error', 4000); });
  on('history', () => updateHistoryButtons());
}

/** Atualiza o inspetor em mudanças estruturais, sem atrapalhar a digitação */
let inspRefreshTimer = null;
function renderInspectorIfIdle() {
  if (inspRefreshTimer) return;
  const active = document.activeElement;
  const typing = active && active.closest && active.closest('#inspectorBody') && isTypingTarget(active);
  if (typing) return;
  inspRefreshTimer = setTimeout(() => { inspRefreshTimer = null; renderInspector(); }, 30);
}

// ============================================================
// Ciclo de vida
// ============================================================
function bindLifecycle() {
  window.addEventListener('pagehide', () => { if (state.project && state.dirty) flushSave(); });
  window.addEventListener('beforeunload', (e) => {
    if (state.exportJobActive) { e.preventDefault(); e.returnValue = ''; return; }
    if (state.project && state.dirty) flushSave();
  });
}

// ============================================================
// Tutorial interativo
// ============================================================
const TUTORIAL_STEPS = [
  {
    icon: 'fa-hand-sparkles', title: 'Bem-vindo ao Video Maker Studio!',
    text: 'Este é um editor de vídeos completo que roda direto no navegador. Em poucos minutos você vai criar vídeos com fotos, músicas, textos e efeitos.',
    list: ['Tudo fica salvo automaticamente no seu navegador', 'Você pode importar seus próprios arquivos', 'A exportação gera um vídeo real para baixar'],
  },
  {
    icon: 'fa-photo-film', title: '1. Importe suas mídias',
    text: 'Use o painel Mídia (à esquerda) para importar vídeos, fotos e músicas do seu computador. Arraste os arquivos para a área indicada ou clique em Importar arquivos.',
    list: ['Vídeos: MP4, WebM, MOV', 'Imagens: JPG, PNG, GIF, WebP', 'Áudios: MP3, WAV, AAC, OGG'],
  },
  {
    icon: 'fa-timeline', title: '2. Monte a linha do tempo',
    text: 'Arraste as mídias para a linha do tempo (parte inferior) ou dê um duplo clique nelas. Cada faixa tem uma função: Vídeos, Imagens, Textos, Música, Narração e Efeitos sonoros.',
    list: ['Arraste os clipes para mover', 'Puxe as bordas para ajustar a duração', 'Use a tecla S ou o botão Dividir para cortar no playhead'],
  },
  {
    icon: 'fa-wand-magic-sparkles', title: '3. Adicione textos, efeitos e transições',
    text: 'Use a barra lateral de ferramentas para inserir títulos, legendas, transições entre cenas, efeitos visuais, músicas, adesivos e modelos prontos.',
    list: ['Selecione um clipe e ajuste tudo no painel Propriedades', 'Aplique efeitos como Preto e branco, Vintage, Glitch e mais', 'Crie apresentações automáticas de fotos com um clique'],
  },
  {
    icon: 'fa-play', title: '4. Pré-visualize e exporte',
    text: 'Pressione Espaço para reproduzir. Quando o vídeo estiver pronto, clique em Exportar Vídeo para gerar um arquivo MP4 ou WebM real, com áudio.',
    list: ['Escolha proporção, resolução (até 4K) e FPS', 'Acompanhe o progresso e baixe o arquivo ao final', 'Atalhos: Ctrl+Z desfaz, Ctrl+S salva, Delete exclui'],
  },
];

function openTutorial(isFirstRun = false) {
  let step = 0;
  const m = openModal({
    title: 'Tutorial interativo', icon: 'fa-graduation-cap', wide: true,
    body: `<div id="tutBody"></div>`,
    footer: `<label style="display:flex;align-items:center;gap:6px;margin-right:auto;font-size:12px;color:var(--text-dim);cursor:pointer">
        <input type="checkbox" id="tutDontShow" style="width:15px;height:15px;accent-color:#3b82f6"> Não mostrar novamente
      </label>
      <button class="btn" id="tutPrev"><i class="fa-solid fa-arrow-left"></i> Anterior</button>
      <button class="btn primary" id="tutNext">Próximo <i class="fa-solid fa-arrow-right"></i></button>`,
    onMount(h) {
      const body = h.body.querySelector('#tutBody');
      const prev = h.foot.querySelector('#tutPrev');
      const next = h.foot.querySelector('#tutNext');
      const render = () => {
        const s = TUTORIAL_STEPS[step];
        body.innerHTML = `
          <div class="tut-steps">${TUTORIAL_STEPS.map((_, i) => `<div class="tut-step-dot ${i <= step ? 'done' : ''}"></div>`).join('')}</div>
          <div class="tut-content">
            <div class="tut-icon"><i class="fa-solid ${s.icon}"></i></div>
            <div><h4>${escapeHtml(s.title)}</h4><p>${escapeHtml(s.text)}</p>
              ${s.list ? `<ul>${s.list.map((li) => `<li>${escapeHtml(li)}</li>`).join('')}</ul>` : ''}
            </div>
          </div>`;
        prev.disabled = step === 0;
        next.innerHTML = step === TUTORIAL_STEPS.length - 1 ? '<i class="fa-solid fa-check"></i> Concluir' : 'Próximo <i class="fa-solid fa-arrow-right"></i>';
      };
      prev.addEventListener('click', () => { if (step > 0) { step--; render(); } });
      next.addEventListener('click', async () => {
        if (step < TUTORIAL_STEPS.length - 1) { step++; render(); return; }
        if (h.foot.querySelector('#tutDontShow').checked) await db.kvSet('tutorialSeen', true);
        h.close();
      });
      h.onClose = async () => {
        if (h.foot.querySelector('#tutDontShow')?.checked) await db.kvSet('tutorialSeen', true);
      };
      render();
    },
  });
  return m;
}

function openAbout() {
  openModal({
    title: 'Sobre o Video Maker Studio', icon: 'fa-circle-info', wide: true,
    body: `
      <div class="tut-content">
        <div class="tut-icon"><i class="fa-solid fa-clapperboard"></i></div>
        <div>
          <h4>Video Maker Studio</h4>
          <p>Editor de vídeos profissional inspirado no Windows Movie Maker, feito com HTML5, CSS3, Canvas API, Web Audio API e MediaRecorder. Todos os recursos rodam localmente no seu navegador.</p>
          <ul>
            <li>Linha do tempo com 6 faixas independentes, zoom e encaixe magnético</li>
            <li>Efeitos, transições, textos animados, Ken Burns, molduras e adesivos</li>
            <li>Mixagem de áudio com fades, loop, silenciamento e ondas sonoras</li>
            <li>Músicas e efeitos sonoros originais sintetizados pelo aplicativo</li>
            <li>Exportação real em MP4 (H.264) ou WebM com áudio</li>
            <li>Projetos salvos automaticamente no armazenamento do navegador (IndexedDB)</li>
          </ul>
          <p style="margin-top:8px">Formatos de exportação e codecs dependem do navegador. Para melhores resultados, use Chrome ou Edge atualizados.</p>
        </div>
      </div>`,
    footer: `<button class="btn primary" data-role="ok">Entendi</button>`,
    onMount(h) { h.foot.querySelector('[data-role="ok"]').addEventListener('click', () => h.close()); },
  });
}

// exporta para uso em debug/console
window.__vms = { state, seek, play, pausePlayback };
