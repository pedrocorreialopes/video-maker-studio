// ============================================================
// Video Maker Studio – definições compartilhadas
// ============================================================

export const APP_NAME = 'Video Maker Studio';
export const PROJECT_VERSION = 1;

// Faixas da linha do tempo (ordem de baixo para cima na composição)
export const TRACKS = [
  { id: 'video', label: 'Vídeos', icon: 'fa-video', accepts: ['video'], kind: 'visual' },
  { id: 'image', label: 'Imagens', icon: 'fa-image', accepts: ['image'], kind: 'visual' },
  { id: 'text', label: 'Textos', icon: 'fa-font', accepts: ['text'], kind: 'text' },
  { id: 'music', label: 'Música', icon: 'fa-music', accepts: ['audio'], kind: 'audio' },
  { id: 'voice', label: 'Narração', icon: 'fa-microphone', accepts: ['audio'], kind: 'audio' },
  { id: 'sfx', label: 'Efeitos sonoros', icon: 'fa-bolt', accepts: ['audio'], kind: 'audio' },
];
export const TRACK_MAP = Object.fromEntries(TRACKS.map((t) => [t.id, t]));
export const VISUAL_TRACKS = ['video', 'image', 'text'];
export const AUDIO_TRACKS = ['music', 'voice', 'sfx'];
export const isAudioTrack = (id) => AUDIO_TRACKS.includes(id);

// Proporções e resoluções
export const ASPECTS = [
  { id: '16:9', label: '16:9', desc: 'YouTube e TV', ratio: 16 / 9, w: 16, h: 9 },
  { id: '9:16', label: '9:16', desc: 'Reels, TikTok, Shorts', ratio: 9 / 16, w: 9, h: 16 },
  { id: '1:1', label: '1:1', desc: 'Instagram', ratio: 1, w: 1, h: 1 },
  { id: '4:5', label: '4:5', desc: 'Instagram Feed', ratio: 4 / 5, w: 4, h: 5 },
  { id: '4:3', label: '4:3', desc: 'Formato tradicional', ratio: 4 / 3, w: 4, h: 3 },
];
export const RESOLUTIONS = [
  { id: '480p', label: '480p (SD)', short: 480 },
  { id: '720p', label: '720p HD', short: 720 },
  { id: '1080p', label: '1080p Full HD', short: 1080 },
  { id: '2k', label: '2K (1440p)', short: 1440 },
  { id: '4k', label: '4K (2160p)', short: 2160 },
];

/** Calcula largura x altura (par) para proporção + resolução */
export function resolutionFor(aspectId, resId) {
  const asp = ASPECTS.find((a) => a.id === aspectId) || ASPECTS[0];
  const res = RESOLUTIONS.find((r) => r.id === resId) || RESOLUTIONS[1];
  const short = res.short;
  let w, h;
  if (asp.ratio >= 1) {
    h = short;
    w = Math.round(short * asp.ratio);
  } else {
    w = short;
    h = Math.round(short / asp.ratio);
  }
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(w), height: even(h) };
}

// Fontes disponíveis no editor de textos
export const FONTS = [
  { id: '"Inter", "Segoe UI", Arial, sans-serif', label: 'Inter / Sans moderna' },
  { id: 'Arial, Helvetica, sans-serif', label: 'Arial' },
  { id: 'Impact, "Arial Black", sans-serif', label: 'Impact (títulos)' },
  { id: 'Georgia, "Times New Roman", serif', label: 'Georgia (clássica)' },
  { id: '"Times New Roman", Times, serif', label: 'Times New Roman' },
  { id: '"Trebuchet MS", Verdana, sans-serif', label: 'Trebuchet MS' },
  { id: 'Verdana, Geneva, sans-serif', label: 'Verdana' },
  { id: '"Courier New", Courier, monospace', label: 'Courier New (máquina)' },
  { id: '"Comic Sans MS", "Comic Sans", cursive', label: 'Comic Sans (divertida)' },
  { id: '"Brush Script MT", "Segoe Script", cursive', label: 'Manuscrita' },
];

// Filtros / efeitos visuais (valores 0..100, exceto brilho/contraste/saturação/temperatura que são -100..100)
export const FILTER_DEFS = [
  { key: 'brightness', label: 'Brilho', min: -100, max: 100, def: 0, icon: 'fa-sun' },
  { key: 'contrast', label: 'Contraste', min: -100, max: 100, def: 0, icon: 'fa-circle-half-stroke' },
  { key: 'saturation', label: 'Saturação', min: -100, max: 100, def: 0, icon: 'fa-droplet' },
  { key: 'temperature', label: 'Temperatura de cor', min: -100, max: 100, def: 0, icon: 'fa-temperature-half' },
];

export const FX_DEFS = [
  { key: 'grayscale', label: 'Preto e branco', icon: 'fa-ghost', max: 100, def: 100 },
  { key: 'sepia', label: 'Sépia', icon: 'fa-mug-hot', max: 100, def: 100 },
  { key: 'vintage', label: 'Vintage', icon: 'fa-camera-retro', max: 100, def: 80 },
  { key: 'blur', label: 'Desfoque', icon: 'fa-water', max: 100, def: 35 },
  { key: 'sharpen', label: 'Nitidez', icon: 'fa-gem', max: 100, def: 60 },
  { key: 'vignette', label: 'Vinheta', icon: 'fa-circle-notch', max: 100, def: 70 },
  { key: 'glow', label: 'Brilho / Luz', icon: 'fa-lightbulb', max: 100, def: 55 },
  { key: 'film', label: 'Filme antigo', icon: 'fa-film', max: 100, def: 70 },
  { key: 'cinematic', label: 'Cores cinematográficas', icon: 'fa-clapperboard', max: 100, def: 75 },
  { key: 'light', label: 'Feixes de luz', icon: 'fa-wand-sparkles', max: 100, def: 60 },
  { key: 'glitch', label: 'Glitch', icon: 'fa-bolt', max: 100, def: 60 },
  { key: 'pixelate', label: 'Pixelização', icon: 'fa-border-all', max: 100, def: 50 },
];

// Transições entre cenas
export const TRANSITIONS = [
  { id: 'dissolve', name: 'Dissolver', icon: 'fa-circle-half-stroke' },
  { id: 'fadeblack', name: 'Esmaecer', icon: 'fa-moon' },
  { id: 'fade', name: 'Desvanecer', icon: 'fa-cloud' },
  { id: 'curtain', name: 'Cortina', icon: 'fa-angles-up' },
  { id: 'slideLeft', name: 'Deslizar p/ esquerda', icon: 'fa-arrow-left' },
  { id: 'slideRight', name: 'Deslizar p/ direita', icon: 'fa-arrow-right' },
  { id: 'zoom', name: 'Zoom', icon: 'fa-magnifying-glass-plus' },
  { id: 'rotate', name: 'Giro', icon: 'fa-rotate' },
  { id: 'reveal', name: 'Revelação', icon: 'fa-square-caret-right' },
  { id: 'overlap', name: 'Sobreposição', icon: 'fa-layer-group' },
  { id: 'circle', name: 'Circular', icon: 'fa-circle' },
  { id: 'mosaic', name: 'Mosaico', icon: 'fa-table-cells' },
  { id: 'particles', name: 'Partículas', icon: 'fa-sparkles' },
];

// Animações de entrada/saída
export const ANIMS = [
  { id: 'none', name: 'Nenhuma' },
  { id: 'fade', name: 'Surgir (fade)' },
  { id: 'slideUp', name: 'Deslizar de baixo' },
  { id: 'slideDown', name: 'Deslizar de cima' },
  { id: 'slideLeft', name: 'Deslizar da direita' },
  { id: 'slideRight', name: 'Deslizar da esquerda' },
  { id: 'zoomIn', name: 'Aumentar (zoom)' },
  { id: 'zoomOut', name: 'Diminuir (zoom)' },
  { id: 'typewriter', name: 'Máquina de escrever' },
];

export const KENBURNS = [
  { id: 'none', name: 'Sem movimento' },
  { id: 'zoomIn', name: 'Aproximar (zoom in)' },
  { id: 'zoomOut', name: 'Afastar (zoom out)' },
  { id: 'panLeft', name: 'Panorâmica p/ esquerda' },
  { id: 'panRight', name: 'Panorâmica p/ direita' },
  { id: 'panUp', name: 'Panorâmica p/ cima' },
  { id: 'panDown', name: 'Panorâmica p/ baixo' },
  { id: 'zoomPanLeft', name: 'Zoom + panorâmica ←' },
  { id: 'zoomPanRight', name: 'Zoom + panorâmica →' },
];

// Textos prontos
export const TEXT_PRESETS = [
  {
    id: 'title', name: 'Título inicial', icon: 'fa-heading', duration: 3.5,
    style: { content: 'Meu Vídeo Incrível', size: 0.105, bold: true, color: '#ffffff', bg: false, shadow: true, stroke: 0, strokeColor: '#0b1220', pos: { x: 0.5, y: 0.44 }, animIn: 'zoomIn', animOut: 'fade', ballon: false, align: 'center', font: FONTS[0].id },
  },
  {
    id: 'subtitle', name: 'Subtítulo', icon: 'fa-text-height', duration: 3.5,
    style: { content: 'Uma história para guardar', size: 0.055, bold: false, color: '#dbeafe', bg: false, shadow: true, stroke: 0, strokeColor: '#0b1220', pos: { x: 0.5, y: 0.58 }, animIn: 'slideUp', animOut: 'fade', ballon: false, align: 'center', font: FONTS[0].id },
  },
  {
    id: 'credits', name: 'Créditos finais', icon: 'fa-list', duration: 5,
    style: { content: 'Produzido com Video Maker Studio\nObrigado por assistir!', size: 0.05, bold: false, color: '#ffffff', bg: false, shadow: true, stroke: 0, strokeColor: '#000000', pos: { x: 0.5, y: 0.5 }, animIn: 'slideUp', animOut: 'fade', ballon: false, align: 'center', font: FONTS[0].id, lineHeight: 1.5 },
  },
  {
    id: 'caption', name: 'Legenda', icon: 'fa-closed-captioning', duration: 3,
    style: { content: 'Legenda do vídeo', size: 0.042, bold: true, color: '#ffffff', bg: true, bgColor: '#000000', bgOpacity: 0.62, shadow: false, stroke: 0, strokeColor: '#000000', pos: { x: 0.5, y: 0.9 }, animIn: 'fade', animOut: 'fade', ballon: false, align: 'center', font: FONTS[0].id },
  },
  {
    id: 'overlay', name: 'Texto sobreposto', icon: 'fa-comment', duration: 3,
    style: { content: 'Texto sobreposto', size: 0.06, bold: true, color: '#fde68a', bg: false, shadow: true, stroke: 2, strokeColor: '#1e293b', pos: { x: 0.5, y: 0.22 }, animIn: 'slideLeft', animOut: 'fade', ballon: false, align: 'center', font: FONTS[0].id },
  },
  {
    id: 'animated', name: 'Texto animado', icon: 'fa-wand-magic-sparkles', duration: 3.5,
    style: { content: 'Destaque!', size: 0.12, bold: true, color: '#ffffff', bg: false, shadow: true, stroke: 3, strokeColor: '#2563eb', pos: { x: 0.5, y: 0.5 }, animIn: 'zoomIn', animOut: 'zoomOut', ballon: false, align: 'center', font: FONTS[2].id },
  },
  {
    id: 'balloon', name: 'Balão de diálogo', icon: 'fa-comment-dots', duration: 3,
    style: { content: 'Olá! Que tal começar?', size: 0.05, bold: true, color: '#111827', bg: true, bgColor: '#ffffff', bgOpacity: 1, shadow: false, stroke: 0, strokeColor: '#000000', pos: { x: 0.5, y: 0.32 }, animIn: 'zoomIn', animOut: 'fade', ballon: true, align: 'center', font: FONTS[8].id },
  },
  {
    id: 'custom', name: 'Texto personalizado', icon: 'fa-font', duration: 3,
    style: { content: 'Seu texto aqui', size: 0.07, bold: false, color: '#ffffff', bg: false, shadow: true, stroke: 0, strokeColor: '#000000', pos: { x: 0.5, y: 0.5 }, animIn: 'fade', animOut: 'fade', ballon: false, align: 'center', font: FONTS[0].id },
  },
];

export const EMOJIS = ['😀', '😂', '😍', '🥳', '🎉', '🎂', '🎁', '❤️', '⭐', '✨', '👍', '👏', '💪', '🌈', '☀️', '🌙', '🎵', '🎬', '📸', '🚀', '🏆', '💡', '🔥', '💯', '🌸', '🍀', '☕', '🎈', '🧡', '💫'];

export const STICKER_SHAPES = [
  { id: 'star', name: 'Estrela', icon: 'fa-star' },
  { id: 'heart', name: 'Coração', icon: 'fa-heart' },
  { id: 'badge', name: 'Selo', icon: 'fa-certificate' },
  { id: 'burst', name: 'Explosão', icon: 'fa-burst' },
  { id: 'arrow', name: 'Seta', icon: 'fa-arrow-right' },
  { id: 'underline', name: 'Sublinhado', icon: 'fa-minus' },
];

export const BACKGROUNDS = [
  { id: 'blueNight', name: 'Noite azul' },
  { id: 'sunset', name: 'Pôr do sol' },
  { id: 'ocean', name: 'Oceano' },
  { id: 'forest', name: 'Floresta' },
  { id: 'purple', name: 'Roxo neon' },
  { id: 'warm', name: 'Dourado' },
  { id: 'rose', name: 'Rosé' },
  { id: 'paper', name: 'Papel claro' },
];

export const FRAMES = [
  { id: 'white', name: 'Moldura branca' },
  { id: 'gold', name: 'Moldura dourada' },
  { id: 'film', name: 'Película de filme' },
  { id: 'polaroid', name: 'Polaroid' },
];

export const FILTER_PRESETS = [
  { id: 'none', name: 'Original', values: {} },
  { id: 'vivid', name: 'Vívido', values: { saturation: 30, contrast: 12, brightness: 3 } },
  { id: 'cool', name: 'Frio', values: { temperature: -45, saturation: 5 } },
  { id: 'warm', name: 'Quente', values: { temperature: 45, saturation: 10 } },
  { id: 'bw', name: 'P&B', values: { grayscale: 100, contrast: 15 } },
  { id: 'vintage', name: 'Vintage', values: { vintage: 80, contrast: -8, saturation: -15 } },
  { id: 'cinema', name: 'Cinema', values: { cinematic: 75 } },
  { id: 'soft', name: 'Suave', values: { brightness: 8, contrast: -12, blur: 8, glow: 25 } },
];

// Modelos de exportação
export const EXPORT_FPS = [24, 30, 60];
export const EXPORT_QUALITIES = [
  { id: 'low', name: 'Baixa', videoBits: 1_200_000, label: 'Arquivo leve' },
  { id: 'medium', name: 'Média', videoBits: 4_000_000, label: 'Equilíbrio' },
  { id: 'high', name: 'Alta', videoBits: 9_000_000, label: 'Melhor qualidade' },
];

/** Estado padrão de um clipe */
export function defaultClipProps(track, extra = {}) {
  const base = {
    id: '',
    track,
    name: '',
    start: 0,
    duration: 3,
    inPoint: 0,
    speed: 1,
    muted: false,
    hidden: false,
    opacity: 1,
    mediaId: null,
    mediaKind: null,
    fit: 'cover',
    frame: null,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false },
    filters: {},
    kenburns: { type: 'none', amount: 0.15 },
    border: { width: 0, color: '#ffffff', radius: 0 },
    transitionIn: { type: 'none', duration: 0.7, dir: 'left', intensity: 0.7 },
    animIn: 'none',
    animOut: 'none',
    animDur: 0.5,
    freeze: false,
    // áudio
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    loop: false,
    mutes: [],
    // texto
    text: null,
    // gerado
    gen: null,
  };
  const merged = { ...base, ...extra };
  merged.transform = { ...base.transform, ...(extra.transform || {}) };
  merged.filters = { ...(extra.filters || {}) };
  merged.kenburns = { ...base.kenburns, ...(extra.kenburns || {}) };
  merged.border = { ...base.border, ...(extra.border || {}) };
  merged.transitionIn = { ...base.transitionIn, ...(extra.transitionIn || {}) };
  if (track === 'text' && extra.text !== null) {
    merged.text = {
      content: 'Texto',
      font: FONTS[0].id,
      size: 0.075,
      color: '#ffffff',
      bold: false,
      italic: false,
      align: 'center',
      shadow: true,
      stroke: 0,
      strokeColor: '#0b1220',
      bg: false,
      bgColor: '#000000',
      bgOpacity: 0.6,
      pos: { x: 0.5, y: 0.5 },
      ballon: false,
      lineHeight: 1.25,
      letterSpacing: 0,
      ...(extra.text || {}),
    };
  }
  return merged;
}
