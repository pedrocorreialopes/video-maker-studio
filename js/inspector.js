// ============================================================
// Video Maker Studio – inspetor de propriedades
// Edita individualmente o clipe selecionado e o projeto
// ============================================================
import { $, clamp, fmtTime, parseTime, escapeHtml, round, deepClone } from './utils.js';
import { state, emit, findClip, selectedClips, commit, touch, projectDuration, mediaById } from './state.js';
import {
  TRACKS, TRACK_MAP, FONTS, ANIMS, KENBURNS, FX_DEFS, TRANSITIONS, FILTER_PRESETS,
  ASPECTS, RESOLUTIONS, resolutionFor, isAudioTrack, AUDIO_TRACKS,
} from './defs.js';

let playingPreview = null;
let pendingCommit = null;

function commitSoon(label = 'Alterar propriedade') {
  clearTimeout(pendingCommit);
  pendingCommit = setTimeout(() => { commit(label); emit('autosave-now'); }, 450);
}

// Constrói HTML de controle reutilizável
const ctl = {
  range: (label, key, value, min, max, step = 0.01, fmt = (v) => v) => `
    <div class="field">
      <label>${escapeHtml(label)} <span data-val="${key}">${fmt(value)}</span></label>
      <input type="range" data-prop="${key}" min="${min}" max="${max}" step="${step}" value="${value}" data-fmt="${fmt === pct ? 'pct' : fmt === deg ? 'deg' : fmt === times ? 'times' : fmt === px ? 'px' : fmt === num10 ? 'num10' : 'raw'}">
    </div>`,
  num: (label, key, value, min, max, step = 1, suffix = '') => `
    <div class="field row">
      <label>${escapeHtml(label)}</label>
      <input type="number" data-prop="${key}" min="${min}" max="${max}" step="${step}" value="${value}" style="width:92px" data-suffix="${suffix}">
    </div>`,
  text: (label, key, value, ph = '') => `
    <div class="field">
      <label>${escapeHtml(label)}</label>
      <input type="text" data-prop="${key}" value="${escapeHtml(value ?? '')}" placeholder="${escapeHtml(ph)}">
    </div>`,
  color: (label, key, value) => `
    <div class="field row">
      <label>${escapeHtml(label)}</label>
      <input type="color" data-prop="${key}" value="${value || '#ffffff'}">
    </div>`,
  check: (label, key, checked) => `
    <div class="field row">
      <label>${escapeHtml(label)}</label>
      <input type="checkbox" data-prop="${key}" ${checked ? 'checked' : ''} style="width:18px;height:18px;accent-color:#3b82f6">
    </div>`,
  select: (label, key, value, options) => `
    <div class="field">
      <label>${escapeHtml(label)}</label>
      <select data-prop="${key}">
        ${options.map((o) => `<option value="${escapeHtml(o.value)}" ${String(o.value) === String(value) ? 'selected' : ''}>${escapeHtml(o.label)}</option>`).join('')}
      </select>
    </div>`,
  seg: (label, key, value, options) => `
    <div class="field">
      <label>${escapeHtml(label)}</label>
      <div class="seg" data-seg="${key}">
        ${options.map((o) => `<button type="button" data-val="${escapeHtml(o.value)}" class="${String(o.value) === String(value) ? 'active' : ''}" title="${escapeHtml(o.title || o.label)}">${o.html ?? escapeHtml(o.label)}</button>`).join('')}
      </div>
    </div>`,
};
const pct = (v) => `${Math.round(v * 100)}%`;
const deg = (v) => `${Math.round(v)}°`;
const times = (v) => `${Number(v).toFixed(2).replace(/\.?0+$/, '')}×`;
const px = (v) => `${Math.round(v)}px`;
const num10 = (v) => Number(v).toFixed(1);

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}
function setPath(obj, path, value) {
  const parts = path.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    if (cur[parts[i]] == null) cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts[parts.length - 1]] = value;
}

function fmtRangeLabel(kind, v) {
  if (kind === 'pct') return pct(v);
  if (kind === 'deg') return deg(v);
  if (kind === 'times') return times(v);
  if (kind === 'px') return px(v);
  if (kind === 'num10') return num10(v);
  return String(round(Number(v), 2));
}

// ---------------- Entrada principal ----------------
export function renderInspector() {
  const body = $('#inspectorBody');
  if (!body) return;
  if (!state.project) { body.innerHTML = ''; return; }
  // controle de abas do inspetor (clipe vs projeto)
  if (!body.dataset.tab) body.dataset.tab = 'clip';
  const sel = selectedClips();
  let html = '';
  html += `<div class="seg" id="inspTabs" style="margin-bottom:12px">
      <button type="button" data-itab="clip" class="${body.dataset.tab === 'clip' ? 'active' : ''}"><i class="fa-solid fa-hand-pointer" style="margin-right:5px"></i>Clipe${sel.length > 1 ? ` (${sel.length})` : ''}</button>
      <button type="button" data-itab="project" class="${body.dataset.tab === 'project' ? 'active' : ''}"><i class="fa-solid fa-sliders" style="margin-right:5px"></i>Projeto</button>
    </div>`;
  if (body.dataset.tab === 'project') {
    html += projectPanelHtml();
  } else if (sel.length === 0) {
    html += `<div class="insp-empty"><i class="fa-solid fa-hand-pointer"></i>Selecione um clipe na linha do tempo para editar suas propriedades.<br><br>Dica: use o painel <b>Projeto</b> acima para mudar proporção, resolução e cenário.</div>`;
  } else if (sel.length > 1) {
    html += multiPanelHtml(sel);
  } else {
    html += clipPanelHtml(sel[0]);
  }
  body.innerHTML = html;
  bindInspector(body);
}

function bindInspector(body) {
  if (body._bound) { bindTabs(body); return; }
  body._bound = true;
  bindTabs(body);

  // alterações de inputs
  const onInput = (e) => {
    const target = e.target;
    if (target.closest('#inspTabs')) return;
    const prop = target.dataset.prop;
    if (!prop) return;
    const sel = selectedClips();
    if (!sel.length) return;
    let value;
    if (target.type === 'checkbox') value = target.checked;
    else if (target.type === 'range' || target.type === 'number') value = Number(target.value);
    else value = target.value;
    for (const c of sel) {
      if (prop === 'start' || prop === 'duration') {
        if (prop === 'start') {
          c.start = Math.max(0, value);
        } else {
          const prev = c.duration;
          c.duration = Math.max(0.1, value);
          // limita pela mídia quando não-loop
          const media = c.mediaId ? mediaById(c.mediaId) : null;
          if (media && media.kind !== 'image' && !c.loop && c.track !== 'text' && isAudioTrack(c.track)) {
            const maxDur = Math.max(0.1, (media.duration - c.inPoint) / (c.speed || 1));
            if (c.duration > maxDur) c.duration = maxDur;
          }
          c.fadeIn = Math.min(c.fadeIn || 0, c.duration);
          c.fadeOut = Math.min(c.fadeOut || 0, c.duration);
        }
      } else if (prop === 'inPoint') {
        c.inPoint = Math.max(0, value);
      } else if (prop.startsWith('filters.')) {
        c.filters[prop.split('.')[1]] = value;
      } else if (prop.startsWith('text.pos.')) {
        c.text.pos[prop.split('.')[2]] = clamp(value, 0, 1);
      } else if (prop.startsWith('text.')) {
        setPath(c.text, prop.slice(5), value);
        if (prop === 'text.align') {
          // posições rápidas
        }
      } else if (prop.startsWith('kenburns.')) {
        setPath(c.kenburns, prop.slice(9), value);
      } else if (prop.startsWith('border.')) {
        setPath(c.border, prop.slice(7), value);
      } else if (prop.startsWith('transitionIn.')) {
        setPath(c.transitionIn, prop.slice(13), value);
      } else if (prop.startsWith('transform.')) {
        setPath(c.transform, prop.slice(10), value);
      } else {
        c[prop] = value;
      }
    }
    // rótulos de range
    if (target.type === 'range') {
      const span = body.querySelector(`[data-val="${prop}"]`);
      if (span) span.textContent = fmtRangeLabel(target.dataset.fmt, value);
    }
    touch();
    emit('clip-live', sel[0]);
    commitSoon();
  };
  body.addEventListener('input', onInput);
  body.addEventListener('change', (e) => {
    if (e.target.type === 'checkbox' || e.target.tagName === 'SELECT' || e.target.type === 'text' || e.target.type === 'number') onInput(e);
  });

  // botões (segmentos, presets, ações)
  body.addEventListener('click', (e) => {
    if (e.target.closest('#inspTabs')) {
      const b = e.target.closest('[data-itab]');
      if (!b) return;
      body.dataset.tab = b.dataset.itab;
      renderInspector();
      return;
    }
    const seg = e.target.closest('[data-seg]');
    if (seg) {
      const btn = e.target.closest('button');
      if (!btn) return;
      const key = seg.dataset.seg;
      const val = btn.dataset.val;
      seg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === btn));
      const sel = selectedClips();
      for (const c of sel) {
        if (key.startsWith('transform.')) setPath(c.transform, key.slice(10), val === 'true' ? true : val === 'false' ? false : val);
        else if (key.startsWith('transitionIn.')) setPath(c.transitionIn, key.slice(13), val === 'true' ? true : val === 'false' ? false : val);
        else if (key.startsWith('text.')) setPath(c.text, key.slice(5), val === 'true' ? true : val === 'false' ? false : val);
        else c[key] = val === 'true' ? true : val === 'false' ? false : val;
      }
      touch(); emit('clip-changed', sel[0]); emit('clips'); commitSoon();
      return;
    }
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act) handleInspectorAction(act, e);
    const pos = e.target.closest('[data-pos]');
    if (pos) {
      const [x, y] = pos.dataset.pos.split(',').map(Number);
      const sel = selectedClips();
      for (const c of sel) { if (c.text) { c.text.pos.x = x; c.text.pos.y = y; } }
      pos.parentElement.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === pos));
      touch(); emit('clip-changed', sel[0]); commitSoon();
      return;
    }
    const preset = e.target.closest('[data-filter-preset]');
    if (preset) {
      const p = FILTER_PRESETS.find((x) => x.id === preset.dataset.filterPreset);
      if (!p) return;
      const sel = selectedClips();
      for (const c of sel) {
        c.filters = { ...(p.values || {}) };
      }
      touch(); emit('clip-changed', sel[0]); renderInspector(); emit('clips'); commit('Aplicar filtro');
      return;
    }
    const fx = e.target.closest('[data-fx-toggle]');
    if (fx) {
      const key = fx.dataset.fxToggle;
      const def = FX_DEFS.find((d) => d.key === key);
      const sel = selectedClips();
      for (const c of sel) {
        if (c.filters[key]) delete c.filters[key];
        else c.filters[key] = def?.def ?? 50;
      }
      touch(); emit('clip-changed', sel[0]); renderInspector(); commit('Efeito visual');
      return;
    }
  });
}

function bindTabs(body) {
  // nada extra: delegação cobre
}

function handleInspectorAction(act, e) {
  const sel = selectedClips();
  if (!sel.length && act !== 'proj-aspect') return;
  const c = sel[0];
  switch (act) {
    case 'reset-filters': for (const x of sel) x.filters = {}; break;
    case 'reset-transform': for (const x of sel) x.transform = { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false }; break;
    case 'split-here': emit('split'); return;
    case 'duplicate-clip': emit('duplicate'); return;
    case 'delete-clip': emit('delete'); return;
    case 'apply-fx-all': {
      const from = c; for (const x of sel) x.filters = deepClone(from.filters); break;
    }
    case 'reset-audio-mutes': for (const x of sel) x.mutes = []; break;
    case 'fit-image': for (const x of sel) { x.transform = { ...x.transform, scale: 1, x: 0, y: 0 }; } break;
    case 'set-bg': {
      const input = e.target.closest('[data-act]');
      break;
    }
    case 'loop-fill': {
      const total = projectDuration();
      for (const x of sel) {
        if (!isAudioTrack(x.track)) continue;
        x.loop = true;
        x.duration = Math.max(x.duration, Math.max(0.5, total - x.start));
      }
      break;
    }
    case 'revert-time': {
      for (const x of sel) { x.start = 0; if (x.duration > 3) x.duration = 3; }
      emit('clips'); break;
    }
    default: return;
  }
  touch(); renderInspector(); emit('clips'); commit('Ação no inspetor');
}

// ---------------- Painel individual do clipe ----------------
function clipPanelHtml(c) {
  const isVisual = ['video', 'image'].includes(c.track) || c.track === 'text' || !isAudioTrack(c.track);
  const isText = c.track === 'text' && c.text;
  const isAudio = isAudioTrack(c.track) || (c.track === 'video' && c.mediaKind === 'video');
  const icon = c.track === 'text' ? 'fa-font' : c.track === 'image' ? 'fa-image' : c.track === 'video' ? 'fa-video' : TRACK_MAP[c.track]?.icon || 'fa-film';
  let h = '';

  h += `<div class="insp-title"><i class="fa-solid ${icon}"></i><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(c.name || (isText ? c.text.content.slice(0, 22) : 'Clipe'))}</span><small>${escapeHtml(TRACK_MAP[c.track]?.label || '')}</small></div>`;

  // ---- Tempo ----
  h += `<div class="insp-group"><h4><i class="fa-solid fa-clock"></i>Tempo</h4>
    <div class="two-col">
      ${ctl.num('Início (s)', 'start', round(c.start, 2), 0, 36000, 0.1)}
      ${ctl.num('Duração (s)', 'duration', round(c.duration, 2), 0.1, 36000, 0.1)}
    </div>
    ${(c.mediaKind === 'video' || c.mediaKind === 'audio' || isAudioTrack(c.track)) ? `<div class="two-col">
      ${ctl.num('Ponto de entrada (s)', 'inPoint', round(c.inPoint || 0, 2), 0, 36000, 0.1)}
      ${ctl.num('Velocidade', 'speed', c.speed || 1, 0.1, 8, 0.05)}
    </div>
    <div class="btn-row" style="margin-top:6px">
      <button type="button" class="btn small" data-speed="0.25">0.25× (câmera lenta)</button>
      <button type="button" class="btn small" data-speed="0.5">0.5×</button>
      <button type="button" class="btn small" data-speed="1">1× (normal)</button>
      <button type="button" class="btn small" data-speed="1.5">1.5×</button>
      <button type="button" class="btn small" data-speed="2">2× (acelerado)</button>
    </div>
    <div class="btn-row" style="margin-top:6px">
      <button type="button" class="btn small" data-action="freeze" title="Congelar o quadro atual e estender a duração"><i class="fa-solid fa-snowflake"></i> Congelar quadro</button>
      <button type="button" class="btn small" data-action="match-speed" title="Ajustar duração para caber no tempo disponível"><i class="fa-solid fa-gauge-high"></i> Ajustar velocidade</button>
    </div>` : ''}
    ${isText ? '' : ''}
    <div class="btn-row" style="margin-top:6px">
      <button type="button" class="btn small" data-act="split-here" title="Dividir na posição do playhead (S)"><i class="fa-solid fa-scissors"></i> Dividir</button>
      <button type="button" class="btn small" data-act="duplicate-clip" title="Duplicar (Ctrl+D)"><i class="fa-solid fa-clone"></i> Duplicar</button>
      <button type="button" class="btn small danger" data-act="delete-clip" title="Excluir (Delete)"><i class="fa-solid fa-trash"></i></button>
    </div>
  </div>`;

  // ---- Animação de entrada/saída ----
  if (isVisual) {
    h += `<div class="insp-group"><h4><i class="fa-solid fa-wand-magic-sparkles"></i>Animação</h4>
      ${ctl.select('Entrada', 'animIn', c.animIn || 'none', ANIMS.map((a) => ({ value: a.id, label: a.name })))}
      ${ctl.select('Saída', 'animOut', c.animOut || 'none', ANIMS.map((a) => ({ value: a.id, label: a.name })))}
      ${ctl.range('Duração da animação', 'animDur', c.animDur ?? 0.5, 0.1, 2, 0.05, (v) => `${Number(v).toFixed(2)}s`)}
    </div>`;
  }

  // ---- Transição de entrada ----
  if (isVisual) {
    const t = c.transitionIn || {};
    h += `<div class="insp-group"><h4><i class="fa-solid fa-right-left"></i>Transição de entrada</h4>
      ${ctl.select('Tipo', 'transitionIn.type', t.type || 'none', [{ value: 'none', label: 'Nenhuma' }, ...TRANSITIONS.map((x) => ({ value: x.id, label: x.name }))])}
      ${ctl.range('Duração', 'transitionIn.duration', t.duration ?? 0.7, 0.1, 3, 0.05, (v) => `${Number(v).toFixed(2)}s`)}
      ${ctl.range('Intensidade', 'transitionIn.intensity', t.intensity ?? 0.7, 0, 1, 0.05, pct)}
      <p class="mini-note">A transição aparece no início do clipe, misturando com o clipe anterior da mesma faixa.</p>
    </div>`;
  }

  // ---- Texto ----
  if (isText) {
    const T = c.text;
    h += `<div class="insp-group"><h4><i class="fa-solid fa-font"></i>Texto</h4>
      <div class="field"><label>Conteúdo (use Enter para várias linhas)</label>
        <textarea data-prop="text.content" rows="3">${escapeHtml(T.content)}</textarea></div>
      ${ctl.select('Fonte', 'text.font', T.font, FONTS.map((f) => ({ value: f.id, label: f.label })))}
      ${ctl.range('Tamanho', 'text.size', T.size ?? 0.075, 0.02, 0.25, 0.002, (v) => `${Math.round(v * 100)}`) }
      ${ctl.color('Cor do texto', 'text.color', T.color)}
      <div class="two-col">
        <div class="seg" data-seg="text.bold"><button type="button" data-val="true" class="${T.bold ? 'active' : ''}" title="Negrito"><i class="fa-solid fa-bold"></i></button><button type="button" data-val="false" class="${!T.bold ? 'active' : ''}" title="Normal">Aa</button></div>
        <div class="seg" data-seg="text.italic"><button type="button" data-val="true" class="${T.italic ? 'active' : ''}" title="Itálico"><i class="fa-solid fa-italic"></i></button><button type="button" data-val="false" class="${!T.italic ? 'active' : ''}" title="Normal">Ab</button></div>
      </div>
      ${ctl.seg('Alinhamento', 'text.align', T.align || 'center', [
        { value: 'left', label: 'Esq.', html: '<i class="fa-solid fa-align-left"></i>', title: 'Alinhar à esquerda' },
        { value: 'center', label: 'Centro', html: '<i class="fa-solid fa-align-center"></i>', title: 'Centralizar' },
        { value: 'right', label: 'Dir.', html: '<i class="fa-solid fa-align-right"></i>', title: 'Alinhar à direita' },
      ])}
      ${ctl.check('Sombra', 'text.shadow', T.shadow)}
      ${ctl.range('Contorno', 'text.stroke', T.stroke || 0, 0, 10, 1, (v) => String(v))}
      ${ctl.color('Cor do contorno', 'text.strokeColor', T.strokeColor)}
      ${ctl.check('Fundo do texto', 'text.bg', T.bg)}
      ${ctl.color('Cor do fundo', 'text.bgColor', T.bgColor)}
      ${ctl.range('Opacidade do fundo', 'text.bgOpacity', T.bgOpacity ?? 0.6, 0, 1, 0.05, pct)}
      ${ctl.check('Estilo balão de diálogo', 'text.ballon', T.ballon)}
      ${ctl.range('Espaçamento entre linhas', 'text.lineHeight', T.lineHeight ?? 1.25, 0.8, 2.2, 0.05, (v) => Number(v).toFixed(2))}
      ${ctl.range('Espaçamento entre letras', 'text.letterSpacing', T.letterSpacing ?? 0, -0.05, 0.3, 0.01, (v) => Number(v).toFixed(2))}
    </div>`;
    h += `<div class="insp-group"><h4><i class="fa-solid fa-arrows-up-down-left-right"></i>Posição na tela</h4>
      ${ctl.range('Horizontal', 'text.pos.x', T.pos?.x ?? 0.5, 0, 1, 0.01, pct)}
      ${ctl.range('Vertical', 'text.pos.y', T.pos?.y ?? 0.5, 0, 1, 0.01, pct)}
      <div class="pos-grid" style="margin-top:4px">
        ${[[0.2, 0.2], [0.5, 0.2], [0.8, 0.2], [0.2, 0.5], [0.5, 0.5], [0.8, 0.5], [0.2, 0.8], [0.5, 0.8], [0.8, 0.8]].map(([x, y]) => {
          const active = Math.abs((T.pos?.x ?? 0.5) - x) < 0.02 && Math.abs((T.pos?.y ?? 0.5) - y) < 0.02;
          return `<button type="button" data-pos="${x},${y}" class="${active ? 'active' : ''}" title="Posição ${Math.round(x * 100)}%, ${Math.round(y * 100)}%"></button>`;
        }).join('')}
      </div>
    </div>`;
  }

  // ---- Imagem / vídeo: transformação, Ken Burns, moldura ----
  if (['video', 'image'].includes(c.track)) {
    const tr = c.transform;
    h += `<div class="insp-group"><h4><i class="fa-solid fa-crop-simple"></i>Enquadramento</h4>
      ${ctl.range('Zoom / escala', 'transform.scale', tr.scale ?? 1, 0.2, 3, 0.01, (v) => `${Number(v).toFixed(2)}×`)}
      ${ctl.range('Posição horizontal', 'transform.x', tr.x ?? 0, -1, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
      ${ctl.range('Posição vertical', 'transform.y', tr.y ?? 0, -1, 1, 0.01, (v) => `${Math.round(v * 100)}%`)}
      ${ctl.range('Rotação', 'transform.rotation', tr.rotation ?? 0, -180, 180, 1, deg)}
      <div class="btn-row" style="margin-top:4px">
        <button type="button" class="btn small" data-rotate="-90" title="Girar 90° para a esquerda"><i class="fa-solid fa-rotate-left"></i> 90°</button>
        <button type="button" class="btn small" data-rotate="90" title="Girar 90° para a direita"><i class="fa-solid fa-rotate-right"></i> 90°</button>
      </div>
      <div class="two-col" style="margin-top:6px">
        <div class="seg" data-seg="transform.flipH"><button type="button" data-val="true" class="${tr.flipH ? 'active' : ''}" title="Espelhar horizontalmente"><i class="fa-solid fa-left-right"></i> H</button><button type="button" data-val="false" class="${!tr.flipH ? 'active' : ''}">Normal</button></div>
        <div class="seg" data-seg="transform.flipV"><button type="button" data-val="true" class="${tr.flipV ? 'active' : ''}" title="Espelhar verticalmente"><i class="fa-solid fa-up-down"></i> V</button><button type="button" data-val="false" class="${!tr.flipV ? 'active' : ''}">Normal</button></div>
      </div>
      <div class="btn-row" style="margin-top:6px">
        <button type="button" class="btn small" data-act="reset-transform"><i class="fa-solid fa-arrows-to-dot"></i> Centralizar</button>
      </div>
    </div>`;
    if (c.track === 'image') {
      h += `<div class="insp-group"><h4><i class="fa-solid fa-person-walking"></i>Efeito Ken Burns (movimento)</h4>
        ${ctl.select('Movimento', 'kenburns.type', c.kenburns?.type || 'none', KENBURNS.map((k) => ({ value: k.id, label: k.name })))}
        ${ctl.range('Intensidade', 'kenburns.amount', c.kenburns?.amount ?? 0.15, 0, 0.6, 0.01, (v) => pct(Number(v)))}
      </div>`;
    }
    h += `<div class="insp-group"><h4><i class="fa-solid fa-border-all"></i>Borda / moldura</h4>
      ${ctl.range('Espessura', 'border.width', c.border?.width || 0, 0, 60, 1, (v) => `${Math.round(v)}`)}
      ${ctl.color('Cor', 'border.color', c.border?.color || '#ffffff')}
      ${ctl.range('Cantos arredondados', 'border.radius', c.border?.radius || 0, 0, 100, 1, (v) => `${Math.round(v)}`)}
    </div>`;
  }

  // ---- Opacidade (visual) ----
  if (isVisual) {
    h += `<div class="insp-group"><h4><i class="fa-solid fa-droplet"></i>Opacidade</h4>
      ${ctl.range('Opacidade do clipe', 'opacity', c.opacity ?? 1, 0, 1, 0.01, pct)}
    </div>`;
  }

  // ---- Filtros e efeitos (visual) ----
  if (isVisual && !isText) {
    const f = c.filters || {};
    h += `<div class="insp-group"><h4><i class="fa-solid fa-sliders"></i>Ajustes de imagem</h4>
      ${ctl.range('Brilho', 'filters.brightness', f.brightness || 0, -100, 100, 1)}
      ${ctl.range('Contraste', 'filters.contrast', f.contrast || 0, -100, 100, 1)}
      ${ctl.range('Saturação', 'filters.saturation', f.saturation || 0, -100, 100, 1)}
      ${ctl.range('Temperatura de cor', 'filters.temperature', f.temperature || 0, -100, 100, 1)}
      <div style="margin-top:8px">
        <label style="font-size:11.5px;color:var(--text-dim);display:block;margin-bottom:5px">Filtros prontos</label>
        <div class="chips">
          ${FILTER_PRESETS.map((p) => `<button type="button" class="chip ${p.id === 'none' ? '' : ''}" data-filter-preset="${p.id}">${escapeHtml(p.name)}</button>`).join('')}
        </div>
      </div>
    </div>`;
    h += `<div class="insp-group"><h4><i class="fa-solid fa-star"></i>Efeitos visuais</h4>
      <div class="grid-cards" style="grid-template-columns:repeat(3,1fr)">
        ${FX_DEFS.map((d) => {
          const on = f[d.key] !== undefined;
          return `<button type="button" class="card ${on ? 'selected' : ''}" data-fx-toggle="${d.key}" style="min-height:58px;padding:7px 4px;font-size:10.5px;${on ? 'border-color:#60a5fa;background:rgba(59,130,246,.18);color:#dbeafe' : ''}">
            <i class="fa-solid ${d.icon}"></i>${escapeHtml(d.label)}</button>`;
        }).join('')}
      </div>
      <div style="margin-top:8px">
        ${FX_DEFS.filter((d) => f[d.key] !== undefined).map((d) => ctl.range(`${d.label} (intensidade)`, `filters.${d.key}`, f[d.key], 0, 100, 1, (v) => `${Math.round(v)}%`)).join('') || '<p class="mini-note">Clique em um efeito para adicioná-lo ao clipe.</p>'}
      </div>
      <div class="btn-row" style="margin-top:6px">
        <button type="button" class="btn small" data-act="apply-fx-all"><i class="fa-solid fa-copy"></i> Aplicar aos selecionados</button>
        <button type="button" class="btn small" data-act="reset-filters"><i class="fa-solid fa-rotate-left"></i> Limpar efeitos</button>
      </div>
    </div>`;
  }

  // ---- Áudio ----
  if (isAudio || isAudioTrack(c.track)) {
    const media = c.mediaId ? mediaById(c.mediaId) : null;
    h += `<div class="insp-group"><h4><i class="fa-solid fa-volume-high"></i>Áudio</h4>
      ${ctl.range('Volume', 'volume', c.volume ?? 1, 0, 2, 0.01, pct)}
      ${ctl.range('Fade-in', 'fadeIn', c.fadeIn || 0, 0, 10, 0.1, (v) => `${num10(v)}s`)}
      ${ctl.range('Fade-out', 'fadeOut', c.fadeOut || 0, 0, 10, 0.1, (v) => `${num10(v)}s`)}
      ${ctl.check('Silenciar clipe', 'muted', !!c.muted)}
      ${ctl.check('Repetir (loop)', 'loop', !!c.loop)}
      ${ctl.check('Ocultar (se aplicável)', 'hidden', !!c.hidden)}
      ${media ? `<p class="mini-note">Duração original: ${fmtTime(media.duration, false)}</p>` : ''}
      <div class="btn-row" style="margin-top:6px">
        <button type="button" class="btn small" data-act="loop-fill" title="Repetir a música até o fim do projeto"><i class="fa-solid fa-repeat"></i> Repetir até o fim</button>
        <button type="button" class="btn small" data-act="reset-audio-mutes" title="Remove silenciamentos manuais"><i class="fa-solid fa-eraser"></i> Limpar silêncios</button>
      </div>
    </div>`;
  }

  return h;
}

// ---------------- Múltiplos selecionados ----------------
function multiPanelHtml(sel) {
  const tracks = new Set(sel.map((c) => c.track));
  const sameTrack = tracks.size === 1;
  return `
    <div class="insp-title"><i class="fa-solid fa-layer-group"></i><span>${sel.length} clipes selecionados</span><small>${sameTrack ? TRACK_MAP[[...tracks][0]]?.label || '' : 'Várias faixas'}</small></div>
    <div class="insp-group"><h4><i class="fa-solid fa-arrows-up-down-left-right"></i>Ações em lote</h4>
      <div class="btn-row">
        <button type="button" class="btn small" data-act="duplicate-clip"><i class="fa-solid fa-clone"></i> Duplicar</button>
        <button type="button" class="btn small danger" data-act="delete-clip"><i class="fa-solid fa-trash"></i> Excluir</button>
      </div>
      ${sameTrack && [...tracks][0] !== 'text' ? `
        <div style="margin-top:10px">
          ${ctl.range('Opacidade (todos)', 'opacity', 1, 0, 1, 0.01, pct)}
          ${ctl.range('Volume (áudio)', 'volume', 1, 0, 2, 0.01, pct)}
        </div>` : ''}
      <p class="mini-note" style="margin-top:8px">Selecione um único clipe para editar todas as propriedades individuais (filtros, texto, Ken Burns, transições…).</p>
    </div>
    <div class="insp-group"><h4><i class="fa-solid fa-clock"></i>Resumo</h4>
      <p class="mini-note">Início: ${fmtTime(Math.min(...sel.map((c) => c.start)), false)}<br>Fim: ${fmtTime(Math.max(...sel.map((c) => c.start + c.duration)), false)}</p>
    </div>`;
}

// ---------------- Painel do projeto ----------------
function projectPanelHtml() {
  const s = state.project.settings;
  const size = resolutionFor(s.aspect, s.resolution);
  return `
    <div class="insp-title"><i class="fa-solid fa-sliders"></i><span>Configurações do projeto</span></div>
    <div class="insp-group"><h4><i class="fa-solid fa-crop"></i>Formato</h4>
      <div class="aspect-options" data-aspects>
        ${ASPECTS.map((a) => {
          // desenha um retângulo proporcional
          const maxW = 34, maxH = 26;
          let w = maxW, h = maxW / a.ratio;
          if (h > maxH) { h = maxH; w = maxH * a.ratio; }
          return `<button type="button" class="aspect-opt ${a.id === s.aspect ? 'active' : ''}" data-proj-aspect="${a.id}" title="${escapeHtml(a.desc)}">
            <span class="shape" style="width:${Math.round(w)}px;height:${Math.round(h)}px"></span>${escapeHtml(a.label)}</button>`;
        }).join('')}
      </div>
      <div class="field" style="margin-top:8px">
        <label>Resolução</label>
        <select data-proj="resolution">
          ${RESOLUTIONS.map((r) => `<option value="${r.id}" ${r.id === s.resolution ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
        </select>
      </div>
      <div class="field row"><label>Quadros por segundo</label>
        <select data-proj="fps" style="width:90px">
          ${[24, 30, 60].map((f) => `<option value="${f}" ${Number(s.fps) === f ? 'selected' : ''}>${f} FPS</option>`).join('')}
        </select>
      </div>
      <p class="mini-note">Saída: <b>${size.width} × ${size.height}</b> px</p>
    </div>
    <div class="insp-group"><h4><i class="fa-solid fa-palette"></i>Cenário</h4>
      <div class="field row"><label>Cor de fundo</label><input type="color" data-proj="background" value="${s.background || '#05070d'}"></div>
      <p class="mini-note">O fundo aparece onde não há vídeo, imagem ou texto.</p>
    </div>
    <div class="insp-group"><h4><i class="fa-solid fa-circle-info"></i>Informações</h4>
      <p class="mini-note">
        Mídias na biblioteca: <b>${state.project.media.length}</b><br>
        Clipes na linha do tempo: <b>${state.project.clips.length}</b><br>
        Duração total: <b>${fmtTime(projectDuration(), false)}</b><br>
        Criado em: ${new Date(state.project.createdAt).toLocaleString('pt-BR')}
      </p>
    </div>`;
}

// Ações extras que não são tratadas via data-act no switch acima
document.addEventListener('click', (e) => {
  const body = e.target.closest('#inspectorBody');
  if (!body) return;
  const sel = selectedClips();

  const aspectBtn = e.target.closest('[data-proj-aspect]');
  if (aspectBtn) {
    state.project.settings.aspect = aspectBtn.dataset.projAspect;
    touch(); emit('settings'); commit('Alterar proporção');
    renderInspector();
    return;
  }
  const speedBtn = e.target.closest('[data-speed]');
  if (speedBtn && sel.length) {
    const sp = Number(speedBtn.dataset.speed);
    for (const c of sel) {
      const media = c.mediaId ? mediaById(c.mediaId) : null;
      // mantém o fim do clipe, ajustando duração conforme velocidade (quando há mídia linear)
      if (media && media.kind !== 'image' && c.track !== 'text') {
        const end = c.start + c.duration;
        const consumed = c.duration * (c.speed || 1);
        c.speed = sp;
        c.duration = Math.max(0.1, Math.min(consumed / sp, (media.duration - c.inPoint) / sp));
        c.start = Math.max(0, end - c.duration);
      } else {
        c.speed = sp;
      }
    }
    touch(); emit('clips'); emit('clip-changed', sel[0]); renderInspector(); commit('Alterar velocidade');
    return;
  }
  const rotBtn = e.target.closest('[data-rotate]');
  if (rotBtn && sel.length) {
    const delta = Number(rotBtn.dataset.rotate);
    for (const c of sel) {
      c.transform = { ...c.transform, rotation: ((c.transform?.rotation || 0) + delta + 540) % 360 - 180 };
    }
    touch(); emit('clip-changed', sel[0]); renderInspector(); emit('clips'); commit('Girar clipe');
    return;
  }
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action && sel.length) {
    const c = sel[0];
    if (action === 'freeze') {
      // Congela o quadro: fixa inPoint no instante atual e ativa freeze
      const t = state.time >= c.start && state.time < c.start + c.duration ? state.time : c.start;
      c.freeze = true;
      c.inPoint = c.inPoint + (t - c.start) * (c.speed || 1);
      c.speed = 1;
      c.start = t;
      c.duration = 3;
      touch(); emit('clips'); emit('clip-changed', c); renderInspector(); commit('Congelar quadro');
      return;
    }
    if (action === 'match-speed') {
      const media = c.mediaId ? mediaById(c.mediaId) : null;
      if (media && media.duration > 0 && c.track !== 'text') {
        // velocidade para consumir toda a mídia na duração atual
        c.speed = clamp(media.duration / Math.max(0.1, c.duration), 0.1, 8);
        c.inPoint = 0;
        c.duration = Math.max(0.1, (media.duration - 0) / c.speed);
        touch(); emit('clips'); emit('clip-changed', c); renderInspector(); commit('Ajustar velocidade');
      }
      return;
    }
  }
  const act2 = e.target.closest('[data-act]')?.dataset.act;
  if (act2 === 'loop-fill' && sel.length) {
    for (const c of sel) {
      c.loop = true;
      c.duration = Math.max(c.duration, projectDuration() - c.start);
    }
    touch(); emit('clips'); renderInspector(); commit('Repetir música');
  }
});

// Controles do projeto via delegação global (o inspetor é recriado com frequência)
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-proj]');
  if (!el || !state.project) return;
  const key = el.dataset.proj;
  let val = el.value;
  if (key === 'fps') val = Number(val);
  state.project.settings[key] = val;
  touch();
  emit('settings');
  if (key !== 'background') {
    // atualiza o texto de saída
    const size = resolutionFor(state.project.settings.aspect, state.project.settings.resolution);
    const note = el.closest('.insp-group')?.querySelector('.mini-note b');
    if (note) note.textContent = `${size.width} × ${size.height}`;
  }
  commitSoon('Configuração do projeto');
});

export function openInspectorDrawer(force = true) {
  const insp = $('#inspector');
  if (!insp) return;
  if (window.innerWidth > 1100 && !insp.classList.contains('drawer-mode')) {
    // em desktop fica sempre visível
    return;
  }
  insp.classList.add('open');
  showBackdrop();
}
export function closeInspectorDrawer() {
  $('#inspector')?.classList.remove('open');
  hideBackdrop();
}
export function toggleInspectorDrawer() {
  const insp = $('#inspector');
  if (insp.classList.contains('open')) closeInspectorDrawer(); else openInspectorDrawer(true);
}
function showBackdrop() {
  let bd = $('#panelBackdrop');
  if (!bd) {
    bd = document.createElement('div');
    bd.id = 'panelBackdrop';
    bd.className = 'panel-backdrop';
    bd.addEventListener('click', () => {
      closeInspectorDrawer();
      $('#toolPanel')?.classList.remove('open');
      bd.classList.remove('show');
    });
    document.body.appendChild(bd);
  }
  bd.classList.add('show');
}
function hideBackdrop() {
  const insp = $('#inspector');
  const tool = $('#toolPanel');
  if (insp?.classList.contains('open') || tool?.classList.contains('open')) return;
  $('#panelBackdrop')?.classList.remove('show');
}
export { hideBackdrop };
