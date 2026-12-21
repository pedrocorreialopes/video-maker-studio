export const TRACKS = [
  { id: 'video', name: 'Vídeos', icon: 'fa-film', accepts: ['video'] },
  { id: 'image', name: 'Imagens', icon: 'fa-image', accepts: ['image'] },
  { id: 'text', name: 'Textos', icon: 'fa-font', accepts: ['text', 'shape', 'sticker'] },
  { id: 'music', name: 'Músicas', icon: 'fa-music', accepts: ['audio'] },
  { id: 'narration', name: 'Narração', icon: 'fa-microphone', accepts: ['audio'] },
  { id: 'sfx', name: 'Efeitos sonoros', icon: 'fa-bolt', accepts: ['audio'] }
];

export const TRANSITIONS = [
  { id: 'none', name: 'Nenhuma', icon: 'fa-ban' },
  { id: 'dissolve', name: 'Dissolver', icon: 'fa-circle-half-stroke' },
  { id: 'fade', name: 'Esmaecer', icon: 'fa-circle' },
  { id: 'fadeout', name: 'Desvanecer', icon: 'fa-circle-notch' },
  { id: 'curtain', name: 'Cortina', icon: 'fa-bars' },
  { id: 'slide-left', name: 'Deslizar esq.', icon: 'fa-arrow-left' },
  { id: 'slide-right', name: 'Deslizar dir.', icon: 'fa-arrow-right' },
  { id: 'zoom', name: 'Zoom', icon: 'fa-magnifying-glass-plus' },
  { id: 'spin', name: 'Giro', icon: 'fa-rotate' },
  { id: 'reveal', name: 'Revelação', icon: 'fa-align-left' },
  { id: 'overlap', name: 'Sobreposição', icon: 'fa-clone' },
  { id: 'circle', name: 'Circular', icon: 'fa-circle-dot' },
  { id: 'mosaic', name: 'Mosaico', icon: 'fa-table-cells' }
];

export const EFFECTS = [
  { id: 'none', name: 'Original', filter: 'none' },
  { id: 'grayscale', name: 'Preto e branco', filter: 'grayscale(1)' },
  { id: 'sepia', name: 'Sépia', filter: 'sepia(.85)' },
  { id: 'vintage', name: 'Vintage', filter: 'sepia(.45) contrast(.9) saturate(.75)' },
  { id: 'blur', name: 'Desfoque', filter: 'blur(4px)' },
  { id: 'sharpen', name: 'Nitidez', filter: 'contrast(1.16) saturate(1.08)' },
  { id: 'vignette', name: 'Vinheta', filter: 'contrast(1.06)' },
  { id: 'glow', name: 'Brilho', filter: 'brightness(1.12) saturate(1.15)' },
  { id: 'oldfilm', name: 'Filme antigo', filter: 'sepia(.5) contrast(1.12)' },
  { id: 'cinematic', name: 'Cinematográfico', filter: 'contrast(1.15) saturate(.85)' },
  { id: 'light', name: 'Efeito de luz', filter: 'brightness(1.08)' },
  { id: 'glitch', name: 'Glitch', filter: 'contrast(1.2) saturate(1.4)' },
  { id: 'pixelate', name: 'Pixelização', filter: 'none' },
  { id: 'particles', name: 'Partículas', filter: 'brightness(1.05)' }
];

export const TEXT_PRESETS = {
  title: { name: 'Título principal', text: 'Seu título aqui', fontSize: 72, fontWeight: 800, color: '#ffffff', x: .5, y: .46, align: 'center', animation: 'fade', background: 'transparent', shadow: true },
  subtitle: { name: 'Subtítulo', text: 'Adicione um subtítulo', fontSize: 38, fontWeight: 500, color: '#ffffff', x: .5, y: .58, align: 'center', animation: 'slide-up', background: 'transparent', shadow: true },
  lower: { name: 'Tarja de apresentação', text: 'NOME SOBRENOME\nCargo ou descrição', fontSize: 32, fontWeight: 700, color: '#ffffff', x: .12, y: .78, align: 'left', animation: 'slide-left', background: '#3478ed', backgroundOpacity: .9, padding: 18 },
  caption: { name: 'Legenda', text: 'Digite sua legenda aqui', fontSize: 34, fontWeight: 600, color: '#ffffff', x: .5, y: .86, align: 'center', animation: 'none', background: '#000000', backgroundOpacity: .72, padding: 12 },
  credits: { name: 'Créditos finais', text: 'CRÉDITOS\n\nDireção\nSeu nome\n\nProdução\nSua equipe\n\nObrigado por assistir', fontSize: 34, fontWeight: 500, color: '#ffffff', x: .5, y: .5, align: 'center', animation: 'credits', background: 'transparent', shadow: true },
  bubble: { name: 'Balão de diálogo', text: 'Olá!', fontSize: 40, fontWeight: 600, color: '#171a20', x: .5, y: .4, align: 'center', animation: 'zoom', background: '#ffffff', backgroundOpacity: 1, bubble: true, padding: 24 },
  animated: { name: 'Texto animado', text: 'TEXTO ANIMADO', fontSize: 68, fontWeight: 800, fontStyle: 'italic', color: '#69a0ff', x: .5, y: .5, align: 'center', animation: 'typewriter', background: 'transparent', shadow: true },
  custom: { name: 'Texto personalizado', text: 'Digite seu texto', fontSize: 48, fontWeight: 600, color: '#ffffff', x: .5, y: .5, align: 'center', animation: 'none', background: 'transparent', shadow: true }
};

export const TEMPLATES = [
  { id: 'social', name: 'Redes sociais', description: '3 cenas · formato vertical', title: 'SUA IDEIA\nEM MOVIMENTO', aspect: '9:16', colors: ['#6d4aff', '#ec5d9b', '#12152a'], scenes: ['APRESENTE', 'DESTAQUE', 'COMPARTILHE'] },
  { id: 'birthday', name: 'Aniversário', description: '4 cenas · celebração', title: 'FELIZ\nANIVERSÁRIO', aspect: '16:9', colors: ['#9b4dca', '#f06b83', '#f5b94f'], scenes: ['HOJE É O SEU DIA', 'CELEBRE CADA MOMENTO', 'SORRIA E APROVEITE', 'FELIZ ANIVERSÁRIO!'] },
  { id: 'corporate', name: 'Institucional', description: '4 cenas · apresentação', title: 'NOSSA\nEMPRESA', aspect: '16:9', colors: ['#183d66', '#2878b8', '#101c2e'], scenes: ['QUEM SOMOS', 'NOSSA MISSÃO', 'NOSSOS VALORES', 'VAMOS CONVERSAR'] },
  { id: 'promo', name: 'Promocional', description: '3 cenas · oferta especial', title: 'OFERTA\nESPECIAL', aspect: '16:9', colors: ['#e04d3d', '#f39b38', '#351a22'], scenes: ['CHEGOU A HORA', 'CONDIÇÕES ESPECIAIS', 'APROVEITE AGORA'] },
  { id: 'intro', name: 'Introdução', description: '2 cenas · abertura de canal', title: 'SEU CANAL', aspect: '16:9', colors: ['#151a2a', '#386fd0', '#6d4aff'], scenes: ['BEM-VINDO AO', 'SEU CANAL'] },
  { id: 'outro', name: 'Encerramento', description: '2 cenas · chamada final', title: 'OBRIGADO', aspect: '16:9', colors: ['#121a25', '#246c60', '#4d8dff'], scenes: ['OBRIGADO POR ASSISTIR', 'INSCREVA-SE E COMPARTILHE'] },
  { id: 'event', name: 'Comemoração', description: '4 cenas · momentos especiais', title: 'NOSSOS\nMOMENTOS', aspect: '16:9', colors: ['#6b4b75', '#c17c83', '#e9b779'], scenes: ['UM DIA ESPECIAL', 'PESSOAS INESQUECÍVEIS', 'MEMÓRIAS PARA SEMPRE', 'QUE VENHAM MAIS'] }
];

export const SOUNDS = [
  { id: 'dawn', name: 'Amanhecer', description: 'Música suave · 12 s', icon: 'fa-cloud-sun', track: 'music' },
  { id: 'pulse', name: 'Pulso', description: 'Música rítmica · 10 s', icon: 'fa-wave-square', track: 'music' },
  { id: 'corporate', name: 'Horizonte', description: 'Música motivacional · 12 s', icon: 'fa-music', track: 'music' },
  { id: 'click', name: 'Clique suave', description: 'Efeito sonoro · 0,35 s', icon: 'fa-computer-mouse', track: 'sfx' },
  { id: 'whoosh', name: 'Whoosh', description: 'Efeito de movimento · 1,2 s', icon: 'fa-wind', track: 'sfx' },
  { id: 'chime', name: 'Notificação', description: 'Efeito brilhante · 1,5 s', icon: 'fa-bell', track: 'sfx' },
  { id: 'impact', name: 'Impacto', description: 'Efeito grave · 1,4 s', icon: 'fa-burst', track: 'sfx' }
];

export const STICKERS = ['⭐', '❤️', '🔥', '🎉', '✨', '👍', '🎬', '📸', '🎵', '💡', '🚀', '🌈', '💬', '✅', '💯'];

export function defaultClip(data = {}) {
  return {
    id: data.id || `clip_${crypto.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2)}`,
    name: 'Novo clipe',
    track: 'video',
    kind: 'video',
    start: 0,
    duration: 5,
    sourceStart: 0,
    sourceDuration: 5,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    loop: false,
    opacity: 1,
    scale: 1,
    x: .5,
    y: .5,
    rotation: 0,
    flipH: false,
    flipV: false,
    fit: 'cover',
    brightness: 1,
    contrast: 1,
    saturation: 1,
    temperature: 0,
    effect: 'none',
    effectIntensity: 1,
    kenBurns: 'none',
    borderWidth: 0,
    borderColor: '#ffffff',
    transition: { type: 'none', duration: .8, intensity: 1, direction: 'normal' },
    animation: 'none',
    outAnimation: 'none',
    ...data,
    transition: { type: 'none', duration: .8, intensity: 1, direction: 'normal', ...(data.transition || {}) }
  };
}
