// ============================================================
// Video Maker Studio – conteúdo dos painéis de ferramentas
// Texto, Transições, Efeitos, Áudio, Elementos, Modelos
// ============================================================
import { $, $$, escapeHtml, toast, openModal, confirmDialog, fmtTime, clamp, uid, deepClone, promptDialog } from './utils.js';
import {
  state, makeClip, addClip, selectedClips, clipsOnTrack, clipEnd, projectDuration, touch, emit, commit, mediaById,
} from './state.js';
import {
  TEXT_PRESETS, TRANSITIONS, FX_DEFS, FILTER_PRESETS, FONTS, EMOJIS, STICKER_SHAPES, BACKGROUNDS, FRAMES,
  isAudioTrack, AUDIO_TRACKS,
} from './defs.js';
import {
  SAMPLE_AUDIO, generateSampleWav, sceneDataUrl, backgroundDataUrl, stickerDataUrl, encodeWav,
} from './generated.js';
import { createGeneratedImage, createGeneratedAudio, importFile, getBlob } from './media.js';
import { buildTextClip, applyTemplate, TEMPLATES, listTemplateCardsHtml } from './templates.js';
import { audioEngine } from './audio.js';

// ============================================================
// Painel: TEXTO
// ============================================================
const TEXT_SECTIONS = [
  { label: 'Títulos e créditos', ids: ['title', 'subtitle', 'credits'] },
  { label: 'Legendas e destaques', ids: ['caption', 'overlay', 'animated'] },
  { label: 'Criativos', ids: ['balloon', 'custom'] },
];

export function renderTextPanel() {
  const host = $('#tabText');
  if (!host) return;
  let html = '';
  for (const sec of TEXT_SECTIONS) {
    html += `<div class="section-label">${sec.label}</div><div class="grid-cards">`;
    for (const id of sec.ids) {
      const p = TEXT_PRESETS.find((x) => x.id === id);
      if (!p) continue;
      html += `<button type="button" class="card" data-text-preset="${p.id}" title="Adicionar ${escapeHtml(p.name)} no tempo atual">
        <i class="fa-solid ${p.icon}"></i><span>${escapeHtml(p.name)}</span></button>`;
    }
    html += '</div>';
  }
  html += `<div class="section-label">Ferramentas de legenda</div>
    <div class="grid-cards one">
      <button type="button" class="card wide" data-action="captions-tool" title="Gerador de legendas com reconhecimento de fala (quando disponível)">
        <i class="fa-solid fa-closed-captioning"></i>
        <span style="text-align:left">Gerador de legendas<br><span class="card-sub">Ditado por voz ou digitação automática em blocos</span></span>
      </button>
    </div>
    <p class="hint">Clique em um tipo de texto para adicioná-lo no tempo atual do playhead. Depois, ajuste fonte, cor, animação e posição no painel <b>Propriedades</b>.</p>`;
  host.innerHTML = html;

  host.querySelector('[data-action="captions-tool"]')?.addEventListener('click', () => openCaptionsTool());

  host.querySelectorAll('[data-text-preset]').forEach((btn) => btn.addEventListener('click', () => {
    const preset = TEXT_PRESETS.find((p) => p.id === btn.dataset.textPreset);
    if (!preset) return;
    const start = state.time;
    const clip = buildTextClip(preset.id, { start, duration: preset.duration });
    // nome amigável no clipe (para identificação na linha do tempo)
    if (preset.id === 'caption') clip.name = 'Legenda';
    addClip(clip);
    commit('Adicionar texto');
    toast(`"${preset.name}" adicionado em ${fmtTime(start, false)}. Edite em Propriedades.`, 'ok', 2400);
  }));
}

// ============================================================
// Painel: TRANSIÇÕES
// ============================================================
export function renderTransitionsPanel() {
  const host = $('#tabTransitions');
  if (!host) return;
  const sel = selectedClips().filter((c) => ['video', 'image', 'text'].includes(c.track));
  const current = sel[0]?.transitionIn?.type || 'none';
  host.innerHTML = `
    <p class="hint">Selecione um clipe na linha do tempo e escolha a transição de entrada. Ela mistura o clipe ao anterior da mesma faixa.</p>
    <div class="grid-cards">
      <button type="button" class="card ${current === 'none' ? '' : ''}" data-transition="none" style="${current === 'none' ? 'border-color:#60a5fa;background:rgba(59,130,246,.18)' : ''}">
        <i class="fa-solid fa-ban"></i><span>Nenhuma</span></button>
      ${TRANSITIONS.map((t) => `<button type="button" class="card" data-transition="${t.id}" style="${current === t.id ? 'border-color:#60a5fa;background:rgba(59,130,246,.18);color:#dbeafe' : ''}" title="${escapeHtml(t.name)}">
        <i class="fa-solid ${t.icon}"></i><span>${escapeHtml(t.name)}</span></button>`).join('')}
    </div>
    <div class="insp-group" style="margin-top:4px">
      <h4><i class="fa-solid fa-sliders"></i>Ajustes da transição</h4>
      <div class="field"><label>Duração <span id="trDurVal">${(sel[0]?.transitionIn?.duration ?? 0.7).toFixed(2)}s</span></label>
        <input type="range" id="trDur" min="0.1" max="3" step="0.05" value="${sel[0]?.transitionIn?.duration ?? 0.7}">
      </div>
      <div class="field"><label>Intensidade <span id="trIntVal">${Math.round((sel[0]?.transitionIn?.intensity ?? 0.7) * 100)}%</span></label>
        <input type="range" id="trInt" min="0" max="1" step="0.05" value="${sel[0]?.transitionIn?.intensity ?? 0.7}">
      </div>
      <div class="field"><label>Direção</label>
        <select id="trDir">
          ${['left', 'right', 'up', 'down'].map((d) => `<option value="${d}" ${(sel[0]?.transitionIn?.dir || 'left') === d ? 'selected' : ''}>${({ left: 'Para a esquerda', right: 'Para a direita', up: 'Para cima', down: 'Para baixo' })[d]}</option>`).join('')}
        </select>
      </div>
    </div>
    <button type="button" class="btn" data-action="transition-all" style="margin-top:4px"><i class="fa-solid fa-wand-magic-sparkles"></i> Aplicar a mesma transição a todos os clipes visuais</button>
    <p class="hint center" id="trHint">${sel.length ? `Clipe selecionado: ${escapeHtml(sel[0].name || 'clipe')}` : 'Nenhum clipe visual selecionado.'}</p>`;

  host.querySelectorAll('[data-transition]').forEach((btn) => {
    btn.addEventListener('click', () => applyTransition(btn.dataset.transition));
  });
  const dur = $('#trDur', host), inten = $('#trInt', host), dir = $('#trDir', host);
  dur?.addEventListener('input', () => {
    $('#trDurVal', host).textContent = `${Number(dur.value).toFixed(2)}s`;
    for (const c of selectedClips().filter((x) => ['video', 'image', 'text'].includes(x.track))) c.transitionIn.duration = Number(dur.value);
    touch(); emit('clips');
  });
  dur?.addEventListener('change', () => commit('Duração da transição'));
  inten?.addEventListener('input', () => {
    $('#trIntVal', host).textContent = `${Math.round(inten.value * 100)}%`;
    for (const c of selectedClips().filter((x) => ['video', 'image', 'text'].includes(x.track))) c.transitionIn.intensity = Number(inten.value);
    touch(); emit('clips');
  });
  inten?.addEventListener('change', () => commit('Intensidade da transição'));
  dir?.addEventListener('change', () => {
    for (const c of selectedClips().filter((x) => ['video', 'image', 'text'].includes(x.track))) c.transitionIn.dir = dir.value;
    touch(); emit('clips'); commit('Direção da transição');
  });
  host.querySelector('[data-action="transition-all"]')?.addEventListener('click', () => {
    const type = selectedClips().find((c) => ['video', 'image', 'text'].includes(c.track))?.transitionIn?.type;
    if (!type) { toast('Selecione primeiro um clipe com transição definida.', 'warn'); return; }
    const list = state.project.clips.filter((c) => ['video', 'image', 'text'].includes(c.track));
    list.forEach((c, i) => { if (i > 0) c.transitionIn.type = type; });
    touch(); emit('clips'); commit('Aplicar transição a todos'); toast('Transição aplicada aos clipes visuais.', 'ok');
  });
}

function applyTransition(type) {
  const sel = selectedClips().filter((c) => ['video', 'image', 'text'].includes(c.track));
  if (!sel.length) { toast('Selecione um clipe na linha do tempo para aplicar a transição.', 'warn'); return; }
  for (const c of sel) {
    c.transitionIn.type = type;
    if (type !== 'none' && !c.transitionIn.duration) c.transitionIn.duration = 0.7;
  }
  touch(); emit('clips'); emit('clips'); commit('Aplicar transição');
  renderTransitionsPanel();
}

// ============================================================
// Painel: EFEITOS
// ============================================================
export function renderEffectsPanel() {
  const host = $('#tabEffects');
  if (!host) return;
  const sel = selectedClips().filter((c) => ['video', 'image'].includes(c.track) || (c.track === 'text' && c.text === null && c.gen));
  const f = sel[0]?.filters || {};
  host.innerHTML = `
    <p class="hint">Selecione um clipe de vídeo ou imagem para aplicar efeitos e ajustes. Os controles de intensidade ficam no painel <b>Propriedades</b>.</p>
    <div class="section-label">Efeitos visuais</div>
    <div class="grid-cards">
      ${FX_DEFS.map((d) => {
        const on = f[d.key] !== undefined;
        return `<button type="button" class="card" data-fx="${d.key}" style="${on ? 'border-color:#60a5fa;background:rgba(59,130,246,.18);color:#dbeafe' : ''}" title="${escapeHtml(d.label)} – ${on ? 'clique para remover' : 'clique para aplicar'}">
          <i class="fa-solid ${d.icon}"></i><span>${escapeHtml(d.label)}</span></button>`;
      }).join('')}
    </div>
    <div class="section-label">Filtros prontos</div>
    <div class="grid-cards">
      ${FILTER_PRESETS.map((p) => `<button type="button" class="card" data-fpreset="${p.id}" title="Aplicar filtro ${escapeHtml(p.name)}">
        <i class="fa-solid fa-wand-sparkles"></i><span>${escapeHtml(p.name)}</span></button>`).join('')}
    </div>
    <div class="section-label">Ajustes rápidos</div>
    <div class="insp-group">
      ${['brightness:Brilho', 'contrast:Contraste', 'saturation:Saturação', 'temperature:Temperatura'].map((pair) => {
        const [key, label] = pair.split(':');
        return `<div class="field"><label>${label} <span data-fxval="${key}">${f[key] || 0}</span></label>
          <input type="range" data-fxrange="${key}" min="-100" max="100" step="1" value="${f[key] || 0}"></div>`;
      }).join('')}
    </div>
    <div class="btn-row">
      <button type="button" class="btn small" data-action="fx-clear"><i class="fa-solid fa-rotate-left"></i> Limpar efeitos</button>
    </div>`;

  host.querySelectorAll('[data-fx]').forEach((btn) => btn.addEventListener('click', () => {
    const clipSel = selectedClips().filter((c) => ['video', 'image'].includes(c.track));
    if (!clipSel.length) { toast('Selecione um clipe de vídeo ou imagem na linha do tempo.', 'warn'); return; }
    const key = btn.dataset.fx;
    const def = FX_DEFS.find((d) => d.key === key);
    for (const c of clipSel) {
      if (c.filters[key] !== undefined) delete c.filters[key];
      else c.filters[key] = def.def;
    }
    touch(); emit('clips'); commit('Efeito visual'); renderEffectsPanel();
  }));
  host.querySelectorAll('[data-fpreset]').forEach((btn) => btn.addEventListener('click', () => {
    const clipSel = selectedClips().filter((c) => ['video', 'image'].includes(c.track));
    if (!clipSel.length) { toast('Selecione um clipe de vídeo ou imagem na linha do tempo.', 'warn'); return; }
    const preset = FILTER_PRESETS.find((p) => p.id === btn.dataset.fpreset);
    for (const c of clipSel) c.filters = { ...(preset.values || {}) };
    touch(); emit('clips'); commit('Aplicar filtro'); renderEffectsPanel();
  }));
  host.querySelectorAll('[data-fxrange]').forEach((range) => range.addEventListener('input', () => {
    const clipSel = selectedClips().filter((c) => ['video', 'image'].includes(c.track));
    if (!clipSel.length) return;
    const key = range.dataset.fxrange;
    const span = host.querySelector(`[data-fxval="${key}"]`);
    if (span) span.textContent = range.value;
    for (const c of clipSel) {
      if (Number(range.value) === 0) delete c.filters[key]; else c.filters[key] = Number(range.value);
    }
    touch(); emit('clips');
  }));
  host.querySelectorAll('[data-fxrange]').forEach((range) => range.addEventListener('change', () => commit('Ajuste de imagem')));
  host.querySelector('[data-action="fx-clear"]')?.addEventListener('click', () => {
    const clipSel = selectedClips().filter((c) => ['video', 'image'].includes(c.track));
    if (!clipSel.length) return;
    for (const c of clipSel) c.filters = {};
    touch(); emit('clips'); commit('Limpar efeitos'); renderEffectsPanel();
  });
}

// ============================================================
// Painel: ÁUDIO
// ============================================================
let audioFilter = 'music';
let mediaRecorder = null;
let recordedChunks = [];
let recordingTimer = null;

export function renderAudioPanel() {
  const host = $('#tabAudio');
  if (!host) return;
  host.innerHTML = `
    <div class="chips" id="audioChips">
      <button type="button" class="chip ${audioFilter === 'music' ? 'active' : ''}" data-af="music"><i class="fa-solid fa-music"></i> Músicas</button>
      <button type="button" class="chip ${audioFilter === 'sfx' ? 'active' : ''}" data-af="sfx"><i class="fa-solid fa-bolt"></i> Efeitos sonoros</button>
      <button type="button" class="chip ${audioFilter === 'voice' ? 'active' : ''}" data-af="voice"><i class="fa-solid fa-microphone"></i> Narração</button>
    </div>
    <div id="audioBody"></div>`;
  host.querySelectorAll('[data-af]').forEach((b) => b.addEventListener('click', () => {
    audioFilter = b.dataset.af;
    host.querySelectorAll('[data-af]').forEach((x) => x.classList.toggle('active', x === b));
    renderAudioBody();
  }));
  renderAudioBody();
}

function renderAudioBody() {
  const body = $('#audioBody');
  if (!body || !state.project) return;
  if (audioFilter === 'voice') {
    body.innerHTML = `
      <div class="insp-group" style="margin-top:10px">
        <h4><i class="fa-solid fa-microphone-lines"></i>Gravar narração</h4>
        <p class="hint">Use o microfone para gravar sua narração. O áudio é adicionado à faixa <b>Narração</b> na posição atual do playhead.</p>
        <div class="rec-row" style="margin-top:8px">
          <button type="button" class="btn" id="recStart"><i class="fa-solid fa-circle" style="color:#ef4444"></i> Gravar</button>
          <button type="button" class="btn danger" id="recStop" disabled><i class="fa-solid fa-stop"></i> Parar</button>
          <span class="rec-dot" id="recDot"></span><span id="recTime" class="hint">00:00</span>
        </div>
        <div id="recPreview"></div>
      </div>
      <div class="insp-group">
        <h4><i class="fa-solid fa-file-audio"></i>Separar áudio de um vídeo</h4>
        <p class="hint">Extrai a trilha sonora de um vídeo da biblioteca (quando o navegador suporta decodificação) e adiciona como clipe de áudio.</p>
        <div class="field" style="margin-top:8px"><label>Vídeo da biblioteca</label>
          <select id="extractVideo"><option value="">Selecione um vídeo…</option>
          ${state.project.media.filter((m) => m.kind === 'video').map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('')}
          </select></div>
        <button type="button" class="btn small" id="extractBtn"><i class="fa-solid fa-scissors"></i> Extrair áudio</button>
      </div>
      <p class="hint">Músicas e efeitos sonoros adicionais podem ser gravados ou importados na aba Mídia.</p>`;
    bindRecorder();
    return;
  }
  const list = SAMPLE_AUDIO.filter((s) => s.kind === audioFilter);
  body.innerHTML = `<div class="media-list" style="margin-top:10px">
    ${list.map((s) => {
      const existing = state.project.media.find((m) => m.source === 'generated' && m.sampleKey === s.key);
      return `<div class="media-item" style="cursor:default">
        <div class="media-thumb" style="font-size:16px"><i class="fa-solid ${s.kind === 'music' ? 'fa-music' : 'fa-bolt'}"></i><span class="dur">${Math.round(s.duration)}s</span></div>
        <div class="media-meta"><div class="media-name">${escapeHtml(s.name)}</div><div class="media-sub">${escapeHtml(s.desc)}</div></div>
        <div class="media-actions">
          <button type="button" class="icon-btn" data-audio-add="${s.key}" title="Adicionar à linha do tempo"><i class="fa-solid fa-plus"></i></button>
          <button type="button" class="icon-btn" data-audio-play="${s.key}" title="Ouvir"><i class="fa-solid fa-play"></i></button>
        </div>
      </div>`;
    }).join('')}
  </div>
  <p class="hint" style="margin-top:8px">Faixas e efeitos originais sintetizados pelo aplicativo (sem conteúdo protegido). Clique em <b>+</b> para inserir na timeline.</p>`;

  body.querySelectorAll('[data-audio-add]').forEach((b) => b.addEventListener('click', async () => {
    const key = b.dataset.audioAdd;
    const s = SAMPLE_AUDIO.find((x) => x.key === key);
    if (!s) return;
    b.disabled = true;
    try {
      const meta = await getSampleAudioMeta(key);
      const track = s.kind === 'music' ? 'music' : 'sfx';
      const start = state.time;
      const base = makeClip(track, {
        name: meta.name, mediaId: meta.id, mediaKind: 'audio',
        start, duration: s.kind === 'music' ? Math.min(meta.duration, Math.max(4, projectDuration() - start || meta.duration)) : meta.duration,
        inPoint: 0, volume: s.kind === 'music' ? 0.7 : 0.85, fadeIn: s.kind === 'music' ? 0.6 : 0, fadeOut: s.kind === 'music' ? 1 : 0,
        mediaDuration: meta.duration, loop: s.kind === 'music',
      });
      addClip(base);
      commit('Adicionar áudio');
      toast(`"${s.name}" adicionado à faixa ${track === 'music' ? 'Música' : 'Efeitos sonoros'}.`, 'ok', 2200);
    } catch (err) { toast('Não foi possível gerar o áudio: ' + err.message, 'error'); }
    b.disabled = false;
  }));
  body.querySelectorAll('[data-audio-play]').forEach((b) => b.addEventListener('click', async () => {
    const s = SAMPLE_AUDIO.find((x) => x.key === b.dataset.audioPlay);
    if (!s) return;
    await audioEngine.ensure();
    const meta = await getSampleAudioMeta(s.key);
    const buf = audioEngine.getBuffer(meta.id);
    if (!buf || !audioEngine.ctx) { toast('Áudio indisponível.', 'warn'); return; }
    audioEngine.stopAll();
    const src = audioEngine.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(audioEngine.clipBus);
    src.start();
    audioEngine.active.push(src);
    audioEngine.clipBus.gain.setValueAtTime(1, audioEngine.ctx.currentTime);
  }));
}

async function getSampleAudioMeta(key) {
  const existing = state.project.media.find((m) => m.source === 'generated' && m.sampleKey === key);
  if (existing) {
    // garante buffer carregado
    if (!audioEngine.getBuffer(existing.id)) {
      const blob = await getBlob(existing.id);
      if (blob) await audioEngine.loadBuffer(existing.id, blob);
    }
    return existing;
  }
  const s = SAMPLE_AUDIO.find((x) => x.key === key);
  const { blob, duration } = generateSampleWav(key);
  return createGeneratedAudio({ name: s?.name || key, key, duration, blob, description: s?.desc || '' });
}

function bindRecorder() {
  const startBtn = $('#recStart'), stopBtn = $('#recStop'), dot = $('#recDot'), timeEl = $('#recTime'), preview = $('#recPreview');
  startBtn?.addEventListener('click', async () => {
    if (mediaRecorder && mediaRecorder.state === 'recording') return;
    if (!navigator.mediaDevices?.getUserMedia) { toast('Gravação de microfone não suportada neste navegador.', 'error'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordedChunks = [];
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => window.MediaRecorder?.isTypeSupported?.(m)) || '';
      mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const startedAt = Date.now();
      mediaRecorder.ondataavailable = (e) => { if (e.data.size) recordedChunks.push(e.data); };
      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(recordingTimer);
        dot?.classList.remove('live');
        startBtn.disabled = false; stopBtn.disabled = true;
        const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || 'audio/webm' });
        if (!blob.size) return;
        const file = new File([blob], `Narração ${new Date().toLocaleTimeString('pt-BR').replace(/:/g, '-')}.webm`, { type: blob.type });
        const meta = await importFile(file);
        if (meta && !meta.error) {
          const start = state.time;
          const clip = makeClip('voice', {
            name: meta.name, mediaId: meta.id, mediaKind: 'audio',
            start, duration: meta.duration, inPoint: 0, volume: 1, mediaDuration: meta.duration,
          });
          addClip(clip);
          commit('Gravar narração');
          toast('Narração adicionada à timeline.', 'ok');
          if (preview) preview.innerHTML = `<audio controls src="${URL.createObjectURL(blob)}" style="width:100%;margin-top:8px"></audio>`;
        }
      };
      mediaRecorder.start();
      startBtn.disabled = true; stopBtn.disabled = false;
      dot?.classList.add('live');
      recordingTimer = setInterval(() => {
        if (timeEl) timeEl.textContent = fmtTime((Date.now() - startedAt) / 1000, false);
      }, 200);
    } catch (err) {
      toast('Não foi possível acessar o microfone: ' + (err.message || err.name), 'error');
    }
  });
  stopBtn?.addEventListener('click', () => {
    if (mediaRecorder && mediaRecorder.state !== 'inactive') mediaRecorder.stop();
  });

  // Extrair áudio de vídeo
  $('#extractBtn')?.addEventListener('click', async () => {
    const id = $('#extractVideo')?.value;
    if (!id) { toast('Selecione um vídeo da biblioteca.', 'warn'); return; }
    const meta = mediaById(id);
    const btn = $('#extractBtn');
    btn.disabled = true; btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Extraindo…';
    try {
      await audioEngine.ensure();
      const blob = await getBlob(id);
      const buf = await audioEngine.loadBuffer('extract_' + id + '_' + Date.now(), blob);
      if (!buf) throw new Error('O navegador não conseguiu decodificar o áudio deste vídeo.');
      // codifica em WAV mono 16 bits
      const ch0 = buf.getChannelData(0);
      const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
      const mono = new Float32Array(buf.length);
      for (let i = 0; i < buf.length; i++) mono[i] = ch1 ? (ch0[i] + ch1[i]) / 2 : ch0[i];
      // reamostra para 22050 se muito grande (limita memória)
      const targetRate = Math.min(44100, buf.sampleRate);
      let samples = mono, rate = buf.sampleRate;
      if (buf.sampleRate > targetRate) {
        const ratio = buf.sampleRate / targetRate;
        const outLen = Math.floor(mono.length / ratio);
        samples = new Float32Array(outLen);
        for (let i = 0; i < outLen; i++) samples[i] = mono[Math.floor(i * ratio)];
        rate = targetRate;
      }
      const wav = encodeWav(samples, rate, 1);
      const file = new File([wav], `${meta.name.replace(/\.[^.]+$/, '')} (áudio).wav`, { type: 'audio/wav' });
      const audioMeta = await importFile(file);
      if (audioMeta?.error) throw audioMeta.error;
      const clip = makeClip('music', {
        name: audioMeta.name, mediaId: audioMeta.id, mediaKind: 'audio',
        start: state.time, duration: Math.min(audioMeta.duration, 3600), inPoint: 0,
        volume: 1, mediaDuration: audioMeta.duration, fadeIn: 0.3, fadeOut: 0.6,
      });
      addClip(clip);
      commit('Extrair áudio de vídeo');
      toast('Áudio extraído e adicionado à timeline.', 'ok');
    } catch (err) {
      console.error(err);
      toast('Falha ao extrair áudio: ' + err.message, 'error', 4200);
    } finally {
      btn.disabled = false; btn.innerHTML = '<i class="fa-solid fa-scissors"></i> Extrair áudio';
    }
  });
}

// ---------- Gerador de legendas ----------
export function openCaptionsTool() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let segments = [];
  let recognition = null;
  let listening = false;

  const modal = openModal({
    title: 'Gerador de Legendas',
    icon: 'fa-closed-captioning',
    wide: true,
    body: `
      <p class="hint">Dicta ou digite seu texto: o aplicativo cria automaticamente clipes de legenda na faixa <b>Textos</b>, sincronizados com o tempo atual do playhead.</p>
      ${SpeechRecognition
        ? `<div class="rec-row" style="margin-top:12px">
            <button type="button" class="btn" id="capRec"><i class="fa-solid fa-microphone"></i> Ditar por voz</button>
            <span class="rec-dot" id="capDot"></span><span class="hint" id="capStatus">Reconhecimento de fala disponível neste navegador.</span>
          </div>`
        : `<div class="export-warning" style="margin-top:12px"><i class="fa-solid fa-circle-info"></i><div>Reconhecimento de fala automático não está disponível neste navegador. Digite ou cole as frases abaixo (uma por linha) para gerar as legendas.</div></div>`}
      <div class="field" style="margin-top:10px">
        <label>Frases (uma legenda por linha) — você pode editar livremente</label>
        <textarea id="capText" rows="5" placeholder="Olá, seja bem-vindo ao vídeo!&#10;Hoje vamos mostrar como é fácil criar vídeos."></textarea>
      </div>
      <div class="form-grid">
        <div class="field"><label>Duração por legenda (segundos)</label><input type="number" id="capDur" min="0.8" max="12" step="0.1" value="2.8"></div>
        <div class="field"><label>Estilo</label><select id="capStyle">
          <option value="caption">Legenda padrão (fundo preto)</option>
          <option value="subtitle">Subtítulo elegante (com sombra)</option>
          <option value="balloon">Balão de diálogo</option>
        </select></div>
      </div>
      <div class="field" style="margin-top:6px">
        <label><input type="checkbox" id="capCursor" checked style="width:16px;height:16px;accent-color:#3b82f6;vertical-align:-3px"> Adicionar após o tempo atual do playhead</label>
      </div>`,
    footer: `<button class="btn" id="capCancel">Cancelar</button><button class="btn primary" id="capGen"><i class="fa-solid fa-plus"></i> Gerar legendas</button>`,
    onMount(h) {
      const text = h.body.querySelector('#capText');
      const recBtn = h.body.querySelector('#capRec');
      const dot = h.body.querySelector('#capDot');
      const status = h.body.querySelector('#capStatus');

      if (SpeechRecognition && recBtn) {
        recBtn.addEventListener('click', () => {
          if (listening) { try { recognition.stop(); } catch { /* ignore */ } return; }
          recognition = new SpeechRecognition();
          recognition.lang = 'pt-BR';
          recognition.continuous = true;
          recognition.interimResults = true;
          let finalText = text.value ? text.value.trim() : '';
          recognition.onstart = () => { listening = true; recBtn.innerHTML = '<i class="fa-solid fa-stop"></i> Parar ditado'; dot?.classList.add('live'); if (status) status.textContent = 'Ouvindo… fale em português.'; };
          recognition.onresult = (e) => {
            let interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const r = e.results[i];
              if (r.isFinal) finalText += (finalText ? ' ' : '') + r[0].transcript.trim();
              else interim += r[0].transcript;
            }
            text.value = (finalText + (interim ? ' ' + interim : '')).trim();
          };
          recognition.onerror = (e) => { if (status) status.textContent = 'Erro no reconhecimento: ' + e.error; };
          recognition.onend = () => { listening = false; recBtn.innerHTML = '<i class="fa-solid fa-microphone"></i> Ditar por voz'; dot?.classList.remove('live'); if (status) status.textContent = 'Ditado finalizado. Edite as frases e clique em Gerar legendas.'; };
          try { recognition.start(); } catch (err) { if (status) status.textContent = 'Não foi possível iniciar: ' + err.message; }
        });
      }

      h.foot.querySelector('#capCancel').addEventListener('click', () => { try { recognition?.stop(); } catch { /* ignore */ } h.close(); });
      h.foot.querySelector('#capGen').addEventListener('click', () => {
        try { recognition?.stop(); } catch { /* ignore */ }
        const raw = text.value.trim();
        if (!raw) { toast('Digite ou dite ao menos uma frase para gerar as legendas.', 'warn'); return; }
        const lines = raw.split(/\n+/).map((l) => l.trim()).filter(Boolean);
        // Se for um texto longo sem quebras, divide em frases/blocos de ~70 caracteres
        let phrases = [];
        for (const l of lines) {
          if (l.length <= 80) { phrases.push(l); continue; }
          const parts = l.split(/(?<=[.!?;])\s+/);
          let cur = '';
          for (const p of parts) {
            if ((cur + ' ' + p).trim().length > 80 && cur) { phrases.push(cur.trim()); cur = p; } else cur = (cur ? cur + ' ' : '') + p;
          }
          if (cur.trim()) phrases.push(cur.trim());
          // se ainda for muito longo, quebra por palavras
          phrases = phrases.flatMap((p) => {
            if (p.length <= 90) return [p];
            const words = p.split(/\s+/); const out = []; let line = '';
            for (const w of words) { if ((line + ' ' + w).trim().length > 70 && line) { out.push(line); line = w; } else line = (line ? line + ' ' : '') + w; }
            if (line) out.push(line);
            return out;
          });
        }
        const dur = clamp(Number(h.body.querySelector('#capDur').value) || 2.8, 0.8, 12);
        const styleId = h.body.querySelector('#capStyle').value;
        const afterCursor = h.body.querySelector('#capCursor').checked;
        const preset = TEXT_PRESETS.find((p) => p.id === (styleId === 'subtitle' ? 'subtitle' : styleId === 'balloon' ? 'balloon' : 'caption'));
        // ponto de partida: tempo atual (ou início, se vazio)
        let cursor = afterCursor ? state.time : state.time;
        const existingText = state.project.clips.filter((c) => c.track === 'text' && c.name === 'Legenda');
        if (existingText.length && afterCursor) {
          cursor = Math.max(cursor, ...existingText.map(clipEnd));
        }
        let count = 0;
        for (const phrase of phrases) {
          const clip = buildTextClip(styleId === 'subtitle' ? 'subtitle' : styleId === 'balloon' ? 'balloon' : 'caption', {
            name: 'Legenda',
            start: cursor,
            duration: dur,
            text: { ...preset.style, content: phrase },
            animIn: 'fade', animOut: 'fade', animDur: 0.2,
          });
          addClip(clip, { select: false });
          cursor += dur;
          count++;
        }
        h.close();
        commit('Gerar legendas');
        emit('clips');
        toast(`${count} legenda(s) adicionada(s) à faixa de Textos.`, 'ok', 2600);
      });
    },
  });
  return modal;
}

// ============================================================
// Painel: ELEMENTOS (emojis, adesivos, molduras, fundos)
// ============================================================
let elementTab = 'emoji';
let stickerColor = '#f59e0b';

export function renderElementsPanel() {
  const host = $('#tabElements');
  if (!host) return;
  host.innerHTML = `
    <div class="chips" id="elemChips">
      ${[['emoji', 'Emojis'], ['sticker', 'Adesivos'], ['frame', 'Molduras'], ['bg', 'Fundos']].map(([id, label]) =>
        `<button type="button" class="chip ${elementTab === id ? 'active' : ''}" data-et="${id}">${label}</button>`).join('')}
    </div>
    <div id="elemBody"></div>`;
  host.querySelectorAll('[data-et]').forEach((b) => b.addEventListener('click', () => {
    elementTab = b.dataset.et;
    host.querySelectorAll('[data-et]').forEach((x) => x.classList.toggle('active', x === b));
    renderElementsBody();
  }));
  renderElementsBody();
}

function renderElementsBody() {
  const body = $('#elemBody');
  if (!body) return;
  if (elementTab === 'emoji') {
    body.innerHTML = `<p class="hint" style="margin-top:10px">Clique em um emoji para adicioná-lo como texto sobreposto no tempo atual.</p>
      <div class="grid-cards" style="grid-template-columns:repeat(5,1fr);margin-top:8px">
        ${EMOJIS.map((e) => `<button type="button" class="card" data-emoji="${e}" style="min-height:48px;font-size:13px" title="Adicionar ${e}"><span class="emoji-glyph" style="font-size:22px">${e}</span></button>`).join('')}
      </div>`;
    body.querySelectorAll('[data-emoji]').forEach((b) => b.addEventListener('click', () => {
      const clip = makeClip('text', {
        name: `Emoji ${b.dataset.emoji}`, start: state.time, duration: 3,
        text: null, gen: { type: 'emoji', value: b.dataset.emoji },
        animIn: 'zoomIn', animOut: 'fade', animDur: 0.4,
        transform: { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false },
      });
      addClip(clip);
      commit('Adicionar emoji');
      toast('Emoji adicionado. Ajuste tamanho e posição em Propriedades.', 'ok', 2200);
    }));
  } else if (elementTab === 'sticker') {
    body.innerHTML = `<div class="field row" style="margin-top:10px"><label>Cor do adesivo</label><input type="color" id="stickerColor" value="${stickerColor}"></div>
      <div class="grid-cards" style="margin-top:8px">
        ${STICKER_SHAPES.map((s) => `<button type="button" class="card" data-sticker="${s.id}" title="Adicionar ${escapeHtml(s.name)}">
          <i class="fa-solid ${s.icon}" style="font-size:20px;color:${stickerColor}"></i><span>${escapeHtml(s.name)}</span></button>`).join('')}
      </div>`;
    body.querySelector('#stickerColor')?.addEventListener('input', (e) => {
      stickerColor = e.target.value;
      body.querySelectorAll('[data-sticker] i').forEach((i) => { i.style.color = stickerColor; });
    });
    body.querySelectorAll('[data-sticker]').forEach((b) => b.addEventListener('click', async () => {
      const shape = STICKER_SHAPES.find((s) => s.id === b.dataset.sticker);
      const meta = await createGeneratedImage({ name: `Adesivo • ${shape.name}`, dataUrl: stickerDataUrl(shape.id, stickerColor), width: 600, height: 600, duration: 5 });
      const clip = makeClip('image', {
        name: meta.name, mediaId: meta.id, mediaKind: 'image', start: state.time, duration: 3,
        thumb: meta.thumb, srcW: 600, srcH: 600, fit: 'contain',
        transform: { x: 0, y: 0, scale: 0.32, rotation: 0, flipH: false, flipV: false },
        animIn: 'zoomIn', animOut: 'fade', animDur: 0.4,
      });
      addClip(clip);
      commit('Adicionar adesivo');
      toast('Adesivo adicionado à faixa de Imagens.', 'ok', 2200);
    }));
  } else if (elementTab === 'frame') {
    body.innerHTML = `<p class="hint" style="margin-top:10px">Selecione um clipe de vídeo ou imagem na linha do tempo e aplique uma moldura decorativa.</p>
      <div class="grid-cards" style="margin-top:8px">
        ${FRAMES.map((f) => `<button type="button" class="card" data-frame="${f.id}" title="Aplicar ${escapeHtml(f.name)}">
          <i class="fa-solid fa-border-all"></i><span>${escapeHtml(f.name)}</span></button>`).join('')}
        <button type="button" class="card" data-frame="" title="Remover moldura"><i class="fa-solid fa-ban"></i><span>Sem moldura</span></button>
      </div>`;
    body.querySelectorAll('[data-frame]').forEach((b) => b.addEventListener('click', () => {
      const sel = selectedClips().filter((c) => ['video', 'image'].includes(c.track));
      if (!sel.length) { toast('Selecione um clipe de vídeo ou imagem na linha do tempo.', 'warn'); return; }
      for (const c of sel) c.frame = b.dataset.frame || null;
      touch(); emit('clips'); commit('Aplicar moldura');
      toast(b.dataset.frame ? 'Moldura aplicada.' : 'Moldura removida.', 'ok', 1800);
    }));
  } else {
    body.innerHTML = `<p class="hint" style="margin-top:10px">Adicione um fundo colorido como clipe de imagem no tempo atual (fica atrás dos demais elementos).</p>
      <div class="grid-cards" style="margin-top:8px">
        ${BACKGROUNDS.map((b) => `<button type="button" class="card" data-bg="${b.id}" title="Adicionar fundo ${escapeHtml(b.name)}" style="min-height:58px;background-image:url('${backgroundDataUrl(b.id)}');background-size:cover;background-blend-mode:overlay;color:#fff;text-shadow:0 1px 4px #000">
          <span>${escapeHtml(b.name)}</span></button>`).join('')}
      </div>`;
    body.querySelectorAll('[data-bg]').forEach((b) => b.addEventListener('click', async () => {
      const bg = BACKGROUNDS.find((x) => x.id === b.dataset.bg);
      const meta = await createGeneratedImage({ name: `Fundo • ${bg.name}`, dataUrl: backgroundDataUrl(bg.id), width: 1600, height: 900, duration: 5 });
      const clip = makeClip('image', {
        name: meta.name, mediaId: meta.id, mediaKind: 'image', start: state.time, duration: 4,
        thumb: meta.thumb, srcW: 1600, srcH: 900, fit: 'cover',
        animIn: 'fade', animOut: 'fade', animDur: 0.4,
      });
      addClip(clip);
      commit('Adicionar fundo');
      toast('Fundo adicionado à faixa de Imagens.', 'ok', 2200);
    }));
  }
}

// ============================================================
// Painel: MODELOS
// ============================================================
export function renderTemplatesPanel() {
  const host = $('#tabTemplates');
  if (!host) return;
  host.innerHTML = `
    <p class="hint">Escolha um modelo pronto para começar rapidamente. Você poderá personalizar tudo depois.</p>
    <div class="grid-cards" style="grid-template-columns:1fr 1fr;margin-top:4px">
      ${listTemplateCardsHtml()}
    </div>
    <p class="hint center">Modelos criam cenas ilustradas, títulos e músicas originais.</p>`;
  host.querySelectorAll('[data-template]').forEach((b) => b.addEventListener('click', async () => {
    const tpl = TEMPLATES.find((t) => t.id === b.dataset.template);
    if (!tpl) return;
    if (tpl.slideshow) {
      const ok = await import('./templates.js').then((m) => m.createSlideshowFromPhotos({ perPhoto: 4, transition: 'dissolve', kenburns: 'zoomIn', withTitle: true }));
      return;
    }
    const hasClips = state.project.clips.length > 0;
    if (hasClips) {
      const choice = await new Promise((resolve) => {
        const m = openModal({
          title: `Aplicar modelo: ${tpl.name}`,
          icon: 'fa-table-cells-large',
          body: `<p>O projeto já possui ${state.project.clips.length} clipe(s). O que você deseja fazer?</p>`,
          footer: `<button class="btn" data-c="cancel">Cancelar</button>
                   <button class="btn" data-c="append"><i class="fa-solid fa-plus"></i> Adicionar ao final</button>
                   <button class="btn primary" data-c="replace"><i class="fa-solid fa-arrows-rotate"></i> Substituir a linha do tempo</button>`,
          onMount(h) {
            h.onClose = (r) => resolve(r || 'cancel');
            h.foot.querySelectorAll('[data-c]').forEach((btn) => btn.addEventListener('click', () => h.close(btn.dataset.c)));
          },
        });
      });
      if (choice === 'cancel') return;
      await applyTemplate(tpl.id, { replace: choice === 'replace' });
    } else {
      await applyTemplate(tpl.id, { replace: false });
    }
    renderTemplatesPanel();
  }));
}

export function renderAllPanels() {
  if (!state.project) return;
  renderTextPanel();
  renderTransitionsPanel();
  renderEffectsPanel();
  renderAudioPanel();
  renderElementsPanel();
  renderTemplatesPanel();
}
