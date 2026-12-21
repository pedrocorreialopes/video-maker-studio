// ============================================================
// Video Maker Studio – modelos prontos, apresentação de fotos
// e projeto de demonstração
// ============================================================
import { toast, fmtTime, deepClone } from './utils.js';
import {
  state, createProjectData, makeClip, addClip, clipsOnTrack, clipEnd, projectDuration,
  touch, emit, commit, setProject, select, mediaById,
} from './state.js';
import {
  sceneDataUrl, generateSampleWav, backgroundDataUrl,
} from './generated.js';
import { createGeneratedImage, createGeneratedAudio } from './media.js';
import { TEXT_PRESETS, FONTS } from './defs.js';

// ------------------------------------------------------------
// Definição dos modelos
// ------------------------------------------------------------
export const TEMPLATES = [
  {
    id: 'birthday', name: 'Aniversário', desc: 'Festa, balões e música alegre', aspect: '16:9', icon: 'fa-cake-candles', color: 'linear-gradient(135deg,#f472b6,#a855f7)',
    scenes: ['party', 'balloons', 'flowers', 'abstract'], title: 'Feliz Aniversário!', subtitle: 'Que venham muitos anos de alegria', end: 'Parabéns!\nCom carinho', music: 'music-festa', sceneDur: 4, kb: 'zoomIn',
  },
  {
    id: 'commemorative', name: 'Comemorativo', desc: 'Memórias e momentos especiais', aspect: '16:9', icon: 'fa-heart', color: 'linear-gradient(135deg,#fb7185,#f97316)',
    scenes: ['sunrise', 'beach', 'road', 'mountains', 'abstract'], title: 'Nossas Memórias', subtitle: 'Momentos que ficam para sempre', end: 'Obrigado por fazer parte', music: 'music-amanhecer', sceneDur: 5, kb: 'zoomPanRight',
  },
  {
    id: 'institutional', name: 'Institucional', desc: 'Apresentação profissional da empresa', aspect: '16:9', icon: 'fa-building', color: 'linear-gradient(135deg,#1d4ed8,#0ea5e9)',
    scenes: ['city', 'abstract', 'mountains', 'road'], title: 'Nossa Empresa', subtitle: 'Excelência, inovação e confiança', end: 'Vamos crescer juntos', music: 'music-neon', sceneDur: 5, kb: 'zoomOut',
  },
  {
    id: 'social', name: 'Redes Sociais', desc: 'Vertical 9:16 para Reels e TikTok', aspect: '9:16', icon: 'fa-mobile-screen', color: 'linear-gradient(135deg,#8b5cf6,#ec4899)',
    scenes: ['abstract', 'city', 'party', 'flowers'], title: 'Novidade!', subtitle: 'Arraste para cima e confira', end: 'Siga-nos!\n@seuperfil', music: 'music-festa', sceneDur: 3.2, kb: 'zoomIn',
  },
  {
    id: 'promo', name: 'Promocional', desc: 'Oferta e chamada para ação', aspect: '1:1', icon: 'fa-bullhorn', color: 'linear-gradient(135deg,#f59e0b,#ef4444)',
    scenes: ['abstract', 'party', 'balloons'], title: 'OFERTA ESPECIAL', subtitle: 'Só hoje: até 50% OFF', end: 'Peça agora!\nLink na bio', music: 'music-festa', sceneDur: 4, kb: 'zoomIn',
  },
  {
    id: 'intro', name: 'Introdução', desc: 'Abertura animada para seus vídeos', aspect: '16:9', icon: 'fa-clapperboard', color: 'linear-gradient(135deg,#334155,#3b82f6)',
    scenes: ['abstract', 'sunrise'], title: 'APRESENTA', subtitle: '', end: '', music: 'sfx-boom', sceneDur: 2.6, kb: 'zoomIn', intro: true,
  },
  {
    id: 'outro', name: 'Encerramento', desc: 'Créditos finais elegantes', aspect: '16:9', icon: 'fa-flag-checkered', color: 'linear-gradient(135deg,#0f172a,#6366f1)',
    scenes: ['sunset', 'abstract'], title: 'Obrigado por assistir!', subtitle: '', end: 'Produzido com\nVideo Maker Studio', music: 'music-chuva', sceneDur: 3.2, kb: 'zoomOut', outro: true,
  },
  {
    id: 'slideshow', name: 'Apresentação de Fotos', desc: 'Use suas próprias fotos com transições', aspect: '16:9', icon: 'fa-images', color: 'linear-gradient(135deg,#14b8a6,#3b82f6)',
    scenes: [], title: 'Minhas Fotos', subtitle: 'Uma seleção especial', end: 'Fim', music: 'music-chuva', sceneDur: 4, kb: 'zoomIn', slideshow: true,
  },
];

function textPreset(id) {
  return TEXT_PRESETS.find((p) => p.id === id);
}

async function ensureScene(key) {
  const url = sceneDataUrl(key);
  return createGeneratedImage({ name: `Cena • ${key}`, dataUrl: url, width: 1600, height: 900, duration: 5 });
}

async function ensureSampleAudio(key) {
  const { blob, duration } = generateSampleWav(key);
  const meta = { 'music-festa': 'Festa (comemoração)', 'music-amanhecer': 'Amanhecer (animada)', 'music-neon': 'Noite Neon (synthwave)', 'music-chuva': 'Chuva Calma (ambiente)', 'sfx-boom': 'Impacto' }[key] || key;
  const kind = key.startsWith('music-') ? 'Música' : 'Efeito sonoro';
  return createGeneratedAudio({ name: `${kind} • ${meta}`, key, duration, blob });
}

/** Cria um clipe de texto no tempo indicado */
export function buildTextClip(presetId, overrides = {}) {
  const preset = textPreset(presetId) || textPreset('custom');
  const c = makeClip('text', {
    name: preset.name,
    duration: preset.duration,
    start: 0,
    text: deepClone({ ...preset.style, ...(overrides.text || {}) }),
    ...overrides,
  });
  if (overrides.text) c.text = { ...c.text, ...overrides.text };
  if (overrides.start != null) c.start = overrides.start;
  if (overrides.duration != null) c.duration = overrides.duration;
  return c;
}

/** Aplica um modelo ao projeto atual (substitui os clipes existentes após confirmação do chamador) */
export async function applyTemplate(templateId, { replace = false } = {}) {
  const tpl = TEMPLATES.find((t) => t.id === templateId);
  if (!tpl) return;
  toast(`Preparando modelo "${tpl.name}"…`, 'info', 1800);
  if (replace) {
    state.project.clips = [];
    state.selection.clear();
  }
  // Configura o formato do projeto do modelo, se o projeto estiver vazio ou o usuário optou por substituir
  if (replace || !state.project.clips.length) {
    state.project.settings.aspect = tpl.aspect;
  }
  // Adiciona após o final do projeto quando já existem clipes
  const start = state.project.clips.length ? Math.ceil(projectDuration() * 10) / 10 : 0;

  let cursor = start;
  const scenes = tpl.slideshow ? [] : tpl.scenes;
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const meta = await ensureScene(scene);
    const dur = tpl.sceneDur;
    const clip = makeClip('image', {
      name: meta.name,
      mediaId: meta.id,
      mediaKind: 'image',
      start: cursor,
      duration: dur,
      inPoint: 0,
      thumb: meta.thumb,
      srcW: meta.width, srcH: meta.height,
      fit: 'cover',
      kenburns: { type: tpl.kb, amount: 0.16 },
      transitionIn: { type: i === 0 ? 'fade' : (['dissolve', 'slideLeft', 'zoom', 'circle', 'curtain', 'mosaic'][i % 6]), duration: 0.8, intensity: 0.75 },
      animIn: 'fade', animOut: 'fade', animDur: 0.5,
    });
    addClip(clip, { select: false });
    cursor += dur;
  }

  // Títulos
  const totalDur = cursor - start;
  if (tpl.title) {
    const tp = textPreset('title');
    const title = buildTextClip('title', {
      name: 'Título',
      start: start + 0.3,
      duration: Math.min(3.6, Math.max(2, totalDur)),
      text: { ...tp.style, content: tpl.title, font: FONTS[0].id, size: tpl.aspect === '9:16' ? 0.085 : 0.1 },
    });
    addClip(title, { select: false });
  }
  if (tpl.subtitle) {
    const sp = textPreset('subtitle');
    const sub = buildTextClip('subtitle', {
      name: 'Subtítulo',
      start: start + 1.4,
      duration: Math.min(3.2, Math.max(1.8, totalDur - 1)),
      text: { ...sp.style, content: tpl.subtitle, size: tpl.aspect === '9:16' ? 0.045 : 0.05 },
    });
    addClip(sub, { select: false });
  }
  if (tpl.end && totalDur > 0) {
    const cp = textPreset(tpl.end.includes('\n') ? 'credits' : 'subtitle');
    const endClip = buildTextClip(tpl.end.includes('\n') ? 'credits' : 'subtitle', {
      name: 'Encerramento',
      start: Math.max(start, cursor - 2.6 - start + start),
      duration: 2.6,
      text: { ...cp.style, content: tpl.end, size: tpl.aspect === '9:16' ? 0.055 : 0.06, bg: false },
    });
    endClip.start = Math.max(start, cursor - 2.6);
    addClip(endClip, { select: false });
  }

  // Música / efeito de abertura
  if (tpl.music) {
    const audioMeta = await ensureSampleAudio(tpl.music);
    if (tpl.music.startsWith('music-')) {
      const clip = makeClip('music', {
        name: audioMeta.name, mediaId: audioMeta.id, mediaKind: 'audio',
        start, duration: Math.max(1, cursor - start), inPoint: 0, volume: 0.65,
        fadeIn: 1.2, fadeOut: 1.6, loop: true,
        mediaDuration: audioMeta.duration,
      });
      addClip(clip, { select: false });
    } else {
      const clip = makeClip('sfx', {
        name: audioMeta.name, mediaId: audioMeta.id, mediaKind: 'audio',
        start, duration: 1.6, inPoint: 0, volume: 0.8,
        mediaDuration: audioMeta.duration,
      });
      addClip(clip, { select: false });
    }
  }
  // posiciona o playhead no início da seção adicionada
  emit('seek', start);
  touch();
  commit('Aplicar modelo ' + tpl.name);
  emit('clips'); emit('settings');
  state.selection.clear();
  select(clipsOnTrack('image').slice(0, 1).map((c) => c.id));
  toast(`Modelo "${tpl.name}" aplicado. Personalize à vontade!`, 'ok', 2600);
}

// ------------------------------------------------------------
// Apresentação de fotos (a partir das imagens da biblioteca)
// ------------------------------------------------------------
export async function createSlideshowFromPhotos({ perPhoto = 4, transition = 'dissolve', kenburns = 'zoomIn', withTitle = true } = {}) {
  const images = state.project.media.filter((m) => m.kind === 'image');
  if (images.length < 1) {
    toast('Importe algumas imagens primeiro para criar a apresentação de fotos.', 'warn');
    return false;
  }
  const startAt = clipsOnTrack('image').length ? Math.max(...clipsOnTrack('image').map(clipEnd)) : 0;
  let cursor = startAt;
  images.forEach((meta, i) => {
    const clip = makeClip('image', {
      name: meta.name, mediaId: meta.id, mediaKind: 'image',
      start: cursor, duration: perPhoto, inPoint: 0,
      thumb: meta.thumb, srcW: meta.width, srcH: meta.height,
      kenburns: { type: kenburns, amount: 0.14 },
      transitionIn: { type: i === 0 ? 'fade' : transition, duration: Math.min(0.8, perPhoto / 3), intensity: 0.7 },
      animIn: 'fade', animOut: 'fade', animDur: 0.4,
    });
    addClip(clip, { select: false });
    cursor += perPhoto;
  });
  if (withTitle) {
    const tp = textPreset('title');
    const t = buildTextClip('title', { name: 'Título', start: startAt + 0.2, duration: 3, text: { ...tp.style, content: 'Minhas Fotos' } });
    addClip(t, { select: false });
  }
  emit('seek', startAt);
  touch();
  commit('Apresentação de fotos');
  emit('clips');
  toast(`Apresentação criada com ${images.length} foto(s).`, 'ok', 2600);
  return true;
}

// ------------------------------------------------------------
// Projeto de demonstração (novos usuários)
// ------------------------------------------------------------
export async function createDemoProject() {
  const oldProject = state.project;
  const project = createProjectData('Projeto de Demonstração', { aspect: '16:9', resolution: '1080p', fps: 30, background: '#05070d' });
  // monta em um projeto temporário usando o state atual
  const backup = oldProject ? { project: state.project } : null;
  state.project = project;
  state.selection.clear();
  try {
    const tpl = TEMPLATES.find((t) => t.id === 'commemorative');
    const scenes = ['sunrise', 'balloons', 'beach', 'city', 'party'];
    let cursor = 0;
    for (let i = 0; i < scenes.length; i++) {
      const meta = await ensureScene(scenes[i]);
      const clip = makeClip('image', {
        name: meta.name, mediaId: meta.id, mediaKind: 'image', start: cursor, duration: 4, inPoint: 0,
        thumb: meta.thumb, srcW: meta.width, srcH: meta.height,
        kenburns: { type: i % 2 ? 'zoomOut' : 'zoomPanRight', amount: 0.18 },
        transitionIn: { type: i === 0 ? 'fade' : ['dissolve', 'slideLeft', 'zoom', 'circle', 'curtain'][i % 5], duration: 0.9, intensity: 0.8 },
        animIn: 'fade', animOut: 'fade', animDur: 0.6,
      });
      addClip(clip, { select: false });
      cursor += 4;
    }
    // títulos
    const tp = textPreset('title');
    addClip(buildTextClip('title', { name: 'Título', start: 0.4, duration: 3.4, text: { ...tp.style, content: 'Bem-vindo ao\nVideo Maker Studio', size: 0.095, lineHeight: 1.2 } }), { select: false });
    const sp = textPreset('subtitle');
    addClip(buildTextClip('subtitle', { name: 'Subtítulo', start: 1.6, duration: 2.8, text: { ...sp.style, content: 'Arraste esta linha do tempo e explore!' } }), { select: false });
    addClip(buildTextClip('overlay', { name: 'Legenda', start: 5, duration: 3, text: { ...textPreset('overlay').style, content: 'Textos animados e efeitos ✨', pos: { x: 0.5, y: 0.18 } } }), { select: false });
    addClip(buildTextClip('credits', { name: 'Créditos', start: cursor - 3.2, duration: 3.2, text: { ...textPreset('credits').style, content: 'Crie seus próprios vídeos!\nÉ fácil e gratuito.' } }), { select: false });
    // música
    const music = await ensureSampleAudio('music-amanhecer');
    addClip(makeClip('music', { name: music.name, mediaId: music.id, mediaKind: 'audio', start: 0, duration: cursor, inPoint: 0, volume: 0.6, fadeIn: 1, fadeOut: 2, loop: true, mediaDuration: music.duration }), { select: false });
    const chime = await ensureSampleAudio('sfx-chime');
    addClip(makeClip('sfx', { name: chime.name, mediaId: chime.id, mediaKind: 'audio', start: 0.2, duration: chime.duration, inPoint: 0, volume: 0.7, mediaDuration: chime.duration }), { select: false });
    project.clips = state.project.clips;
    project.media = state.project.media;
    project.updatedAt = Date.now();
    return project;
  } catch (err) {
    console.error('Falha ao criar projeto de demonstração', err);
    if (backup) state.project = backup.project;
    throw err;
  }
}

/** Retorna número de projetos etc — usado na tela inicial */
export function listTemplateCardsHtml() {
  return TEMPLATES.map((t) => `
    <button type="button" class="card-tpl" data-template="${t.id}" title="${t.name}: ${t.desc}">
      <div class="tpl-prev" style="background:${t.color}"><i class="fa-solid ${t.icon}"></i></div>
      <div class="tpl-name">${t.name}<small>${t.desc}</small></div>
    </button>`).join('');
}
