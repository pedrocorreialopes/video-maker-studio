// ============================================================
// Video Maker Studio – compositor visual (Canvas 2D)
// Renderiza a composição do projeto em qualquer tempo t,
// tanto na pré-visualização quanto na exportação.
// ============================================================
import { clamp, lerp, easeInOut, easeOut, easeIn } from './utils.js';
import { projectSize, state } from './state.js';
import { getUrl, getBlob } from './media.js';
import { audioEngine } from './audio.js';

// ---------- Recursos ----------
const images = new Map();       // mediaId -> { img, state: 'loading'|'ready'|'error', url }
export const videos = new Map(); // mediaId -> { el, gain, ready, pendingSeek }
const scratch = {};             // nome -> canvas

export const runtime = { ready: false, needsRender: false, onNeedsRender: null, muteElements: false, exportMode: false };

export function requestRender() {
  runtime.needsRender = true;
  runtime.onNeedsRender?.();
}

function getScratch(name, W, H) {
  let c = scratch[name];
  if (!c) { c = document.createElement('canvas'); scratch[name] = c; }
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  return c;
}

export function invalidateMedia(mediaId) {
  images.delete(mediaId);
  const v = videos.get(mediaId);
  if (v) { try { v.el.pause(); v.el.removeAttribute('src'); v.el.load(); } catch { /* ignore */ } videos.delete(mediaId); }
}

export function clearMediaCaches() {
  for (const id of Array.from(videos.keys())) invalidateMedia(id);
  images.clear();
}

// ---------- Imagens ----------
const frameImages = new Map();
async function ensureFrameImage(id) {
  let entry = frameImages.get(id);
  if (entry) return entry;
  const { frameDataUrl } = await import('./generated.js');
  entry = { img: new Image(), state: 'loading' };
  frameImages.set(id, entry);
  entry.img.onload = () => { entry.state = 'ready'; requestRender(); };
  entry.img.onerror = () => { entry.state = 'error'; };
  entry.img.src = frameDataUrl(id);
  return entry;
}

/** Conecta o áudio dos elementos <video> ao Web Audio (após o contexto existir) */
export function attachVideoAudio() {
  if (!audioEngine.ctx) return;
  for (const entry of videos.values()) {
    if (entry.gain || entry.audioFailed) continue;
    const node = audioEngine.connectElement(entry.el);
    if (!node) { entry.audioFailed = true; continue; }
    try { node.disconnect(); } catch { /* ignore */ }
    entry.gain = audioEngine.ctx.createGain();
    node.connect(entry.gain);
    entry.gain.connect(audioEngine.elementBus);
  }
}

async function ensureImage(mediaId) {
  let entry = images.get(mediaId);
  if (entry) return entry;
  entry = { img: new Image(), state: 'loading', url: null };
  images.set(mediaId, entry);
  try {
    const url = await getUrl(mediaId);
    if (!url) { entry.state = 'error'; return entry; }
    entry.url = url;
    entry.img.decoding = 'async';
    entry.img.onload = () => { entry.state = 'ready'; requestRender(); };
    entry.img.onerror = () => { entry.state = 'error'; };
    entry.img.src = url;
  } catch { entry.state = 'error'; }
  return entry;
}

// ---------- Vídeos ----------
export function getVideoEl(mediaId) {
  let entry = videos.get(mediaId);
  if (entry) return entry;
  const el = document.createElement('video');
  el.playsInline = true;
  el.setAttribute('playsinline', '');
  el.preload = 'auto';
  el.crossOrigin = 'anonymous';
  entry = { el, gain: null, ready: false, loaded: false, error: false, mediaId };
  videos.set(mediaId, entry);
  el.addEventListener('loadeddata', () => { entry.loaded = true; requestRender(); });
  el.addEventListener('seeked', () => { entry.seeking = false; requestRender(); });
  el.addEventListener('error', () => { entry.error = true; console.warn('[compositor] erro ao carregar vídeo', mediaId); });
  (async () => {
    try {
      const url = await getUrl(mediaId);
      if (!url) { entry.error = true; return; }
      el.src = url;
      el.load();
      // roteia o áudio do elemento pelo Web Audio (permitindo mixagem/gravação)
      const node = audioEngine.connectElement(el);
      if (node) {
        entry.gain = audioEngine.ctx.createGain();
        node.disconnect();
        node.connect(entry.gain);
        entry.gain.connect(audioEngine.elementBus);
      }
    } catch { entry.error = true; }
  })();
  return entry;
}

export function videoSourceTime(clip, t) {
  const local = clamp(t - clip.start, 0, clip.duration);
  if (clip.freeze) return clip.inPoint;
  return clip.inPoint + local * (clip.speed || 1);
}

/**
 * Sincroniza os elementos <video> com o tempo atual da timeline.
 * playing=false → posiciona o quadro (busca); playing=true → reproduz.
 */
export function syncVideos(t, playing) {
  const clips = state.project?.clips.filter((c) => c.track === 'video' && c.mediaId && !c.hidden) || [];
  const activeIds = new Set();
  for (const clip of clips) {
    const end = clip.start + clip.duration;
    if (t < clip.start - 0.001 || t >= end + 0.001) continue;
    activeIds.add(clip.mediaId);
    const entry = getVideoEl(clip.mediaId);
    if (entry.error || !entry.el.src) continue;
    const src = videoSourceTime(clip, t);
    const el = entry.el;
    const muted = clip.muted || (clip.volume ?? 1) <= 0.001 || runtime.muteElements;
    if (entry.gain) {
      entry.gain.gain.value = muted ? 0 : (clip.volume ?? 1);
      el.muted = false;
    } else {
      el.muted = muted;
      el.volume = clamp(clip.volume ?? 1, 0, 1);
    }
    if (playing && !clip.freeze) {
      if (Math.abs(el.currentTime - src) > 0.32) { try { el.currentTime = src; } catch { /* ignore */ } }
      if (el.paused) { el.play().catch(() => { /* autoplay */ }); }
      el.playbackRate = clamp((clip.speed || 1) * 1, 0.0625, 16);
    } else {
      if (!el.paused) el.pause();
      el.playbackRate = 1;
      if (Math.abs(el.currentTime - src) > 0.04) {
        entry.seeking = true;
        try { el.currentTime = Math.max(0, src); } catch { /* ignore */ }
      }
    }
  }
  // pausa vídeos que saíram do tempo ativo
  for (const [id, entry] of videos) {
    if (activeIds.has(id)) continue;
    if (!entry.el.paused) entry.el.pause();
    if (entry.gain) entry.gain.gain.value = 0;
  }
}

export function pauseAllVideos() {
  for (const entry of videos.values()) {
    if (!entry.el.paused) entry.el.pause();
    if (entry.gain) entry.gain.gain.value = 0;
  }
}

/** Pré-carrega os vídeos necessários para exportação (aguarda dados) */
export async function preloadVideosForExport(onProgress) {
  const ids = Array.from(new Set(state.project.clips.filter((c) => c.mediaId && c.mediaKind === 'video').map((c) => c.mediaId)));
  let done = 0;
  for (const id of ids) {
    const entry = getVideoEl(id);
    await new Promise((resolve) => {
      if (entry.loaded || entry.error) { resolve(); return; }
      const t0 = Date.now();
      const timer = setInterval(() => {
        if (entry.loaded || entry.error || Date.now() - t0 > 15000) { clearInterval(timer); resolve(); }
      }, 60);
    });
    done++;
    onProgress?.(done, ids.length);
  }
}

// ---------- Filtros ----------
export function buildCssFilter(f) {
  const p = [];
  const brightness = (f.brightness || 0) + (f.glow ? f.glow * 0.25 : 0);
  if (brightness) p.push(`brightness(${clamp(1 + brightness / 100, 0.05, 3).toFixed(3)})`);
  let contrast = f.contrast || 0;
  if (f.cinematic) contrast += f.cinematic * 0.22;
  if (f.vintage) contrast -= f.vintage * 0.12;
  if (f.sharpen) contrast += f.sharpen * 0.18;
  if (contrast) p.push(`contrast(${clamp(1 + contrast / 100, 0.05, 3).toFixed(3)})`);
  let sat = f.saturation || 0;
  if (f.cinematic) sat += f.cinematic * 0.12;
  if (f.vintage) sat -= f.vintage * 0.3;
  if (sat !== 0) p.push(`saturate(${clamp(1 + sat / 100, 0, 4).toFixed(3)})`);
  if (f.sepia) p.push(`sepia(${(clamp(f.sepia, 0, 100) / 100 * 0.9).toFixed(3)})`);
  if (f.vintage) p.push(`sepia(${(f.vintage * 0.004).toFixed(3)})`);
  if (f.grayscale) p.push(`grayscale(${(clamp(f.grayscale, 0, 100) / 100).toFixed(3)})`);
  if (f.blur) p.push(`blur(${(f.blur * 0.14).toFixed(2)}px)`);
  if (f.temperature) {
    // aproximação de temperatura: leve rotação de matiz + saturação
    p.push(`hue-rotate(${(-f.temperature * 0.18).toFixed(1)}deg)`);
  }
  return p.length ? p.join(' ') : 'none';
}

// ---------- Desenho de mídia ----------
function drawCover(ctx, src, sw, sh, W, H, kb, progress, fit = 'cover') {
  if (!sw || !sh) return;
  const base = fit === 'contain' ? Math.min(W / sw, H / sh) : Math.max(W / sw, H / sh);
  let zoom = 1, px = 0, py = 0;
  if (kb && kb.type && kb.type !== 'none') {
    const amt = clamp(kb.amount ?? 0.15, 0, 1);
    const p = progress;
    switch (kb.type) {
      case 'zoomIn': zoom = 1 + amt * p; break;
      case 'zoomOut': zoom = 1 + amt * (1 - p); break;
      case 'panLeft': zoom = 1 + amt; px = lerp(-1, 1, p); break;
      case 'panRight': zoom = 1 + amt; px = lerp(1, -1, p); break;
      case 'panUp': zoom = 1 + amt; py = lerp(-1, 1, p); break;
      case 'panDown': zoom = 1 + amt; py = lerp(1, -1, p); break;
      case 'zoomPanLeft': zoom = 1 + amt * (0.4 + 0.6 * p); px = lerp(-1, 1, p); break;
      case 'zoomPanRight': zoom = 1 + amt * (0.4 + 0.6 * p); px = lerp(1, -1, p); break;
      default: break;
    }
  }
  const s = base * zoom;
  const dw = sw * s, dh = sh * s;
  const overX = Math.max(0, dw - W) / 2;
  const overY = Math.max(0, dh - H) / 2;
  const dx = (W - dw) / 2 + px * overX;
  const dy = (H - dh) / 2 + py * overY;
  ctx.drawImage(src, dx, dy, dw, dh);
}

function hash(n) {
  let x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

// Ruído pré-gerado para o efeito de filme antigo
let noiseCanvas = null;
function getNoise() {
  if (noiseCanvas) return noiseCanvas;
  const c = document.createElement('canvas');
  c.width = 160; c.height = 90;
  const cx = c.getContext('2d');
  const img = cx.createImageData(160, 90);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = Math.random() * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  cx.putImageData(img, 0, 0);
  noiseCanvas = c;
  return c;
}

/**
 * Desenha o conteúdo visual de um clipe (mídia ou texto) num canvas de camada,
 * já com efeitos e transformações do clipe. Retorna alpha final a usar na composição.
 */
function renderClipContent(layerCtx, clip, t, W, H, opts = {}) {
  const local = clamp(t - clip.start, 0, clip.duration);
  const dur = clip.duration || 0.001;
  const f = clip.filters || {};
  const tr = clip.transform || { x: 0, y: 0, scale: 1, rotation: 0, flipH: false, flipV: false };

  layerCtx.save();
  layerCtx.clearRect(0, 0, W, H);

  // ----- Animação de entrada / saída -----
  const animDur = clamp(clip.animDur ?? 0.5, 0.01, Math.max(0.01, dur / 2));
  let alpha = 1, ox = 0, oy = 0, as = 1, arot = 0;
  const applyAnim = (type, p) => {
    if (!type || type === 'none') return;
    // p vai de 0 (início) a 1 (fim da animação)
    const e = easeOut(clamp(p, 0, 1));
    switch (type) {
      case 'fade': alpha *= e; break;
      case 'slideUp': alpha *= e; oy += (1 - e) * H * 0.25; break;
      case 'slideDown': alpha *= e; oy -= (1 - e) * H * 0.25; break;
      case 'slideLeft': alpha *= e; ox += (1 - e) * W * 0.3; break;
      case 'slideRight': alpha *= e; ox -= (1 - e) * W * 0.3; break;
      case 'zoomIn': alpha *= e; as *= lerp(0.55, 1, e); break;
      case 'zoomOut': alpha *= e; as *= lerp(1.45, 1, e); break;
      case 'typewriter': break; // tratado no texto
      default: break;
    }
  };
  const inType = clip.animIn || clip.transitionIn?.type === 'none' ? clip.animIn : clip.animIn;
  if (clip.animIn && clip.animIn !== 'none' && local < animDur) applyAnim(clip.animIn, local / animDur);
  if (clip.animOut && clip.animOut !== 'none' && local > dur - animDur) applyAnim(clip.animOut, (dur - local) / animDur);
  if (opts.hideAnim) { alpha = 1; ox = 0; oy = 0; as = 1; }

  alpha *= (clip.opacity ?? 1);

  const animTransform = (ctx2) => {
    ctx2.translate(W / 2 + tr.x * W + ox, H / 2 + tr.y * H + oy);
    ctx2.rotate(((tr.rotation || 0) * Math.PI) / 180 + arot);
    const s = (tr.scale ?? 1) * as;
    ctx2.scale(s * (tr.flipH ? -1 : 1), s * (tr.flipV ? -1 : 1));
    ctx2.translate(-W / 2, -H / 2);
  };

  const isText = !!clip.text;
  const isEmoji = !!(clip.gen && clip.gen.type === 'emoji');

  if (isText) {
    drawTextClip(layerCtx, clip, local, W, H, animTransform, opts);
    layerCtx.restore();
    return alpha;
  }

  if (isEmoji) {
    layerCtx.save();
    animTransform(layerCtx);
    const fs = Math.min(W, H) * 0.32;
    layerCtx.font = `${fs}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;
    layerCtx.textAlign = 'center';
    layerCtx.textBaseline = 'middle';
    layerCtx.fillText(clip.gen.value || '😀', W / 2, H / 2);
    layerCtx.restore();
    layerCtx.restore();
    return alpha;
  }

  // ----- Conteúdo de mídia -----
  const content = getScratch('content', W, H);
  const cctx = content.getContext('2d');
  cctx.save();
  cctx.clearRect(0, 0, W, H);
  cctx.filter = buildCssFilter(f);
  const progress = clamp(local / dur, 0, 1);

  let drawn = false;
  if (clip.mediaId) {
    if (clip.mediaKind === 'video') {
      const entry = getVideoEl(clip.mediaId);
      if (entry.loaded && entry.el.videoWidth > 0) {
        const kb = clip.kenburns && clip.kenburns.type !== 'none' ? clip.kenburns : null;
        drawCover(cctx, entry.el, entry.el.videoWidth, entry.el.videoHeight, W, H, kb, progress, clip.fit);
        drawn = true;
      }
    } else {
      const img = images.get(clip.mediaId);
      if (img && img.state === 'ready') {
        const kb = clip.kenburns && clip.kenburns.type !== 'none' ? clip.kenburns : null;
        drawCover(cctx, img.img, img.img.naturalWidth, img.img.naturalHeight, W, H, kb, progress, clip.fit);
        drawn = true;
      } else {
        ensureImage(clip.mediaId);
      }
    }
  }
  cctx.filter = 'none';
  if (!drawn) {
    // placeholder: fundo escuro com ícone
    cctx.fillStyle = '#111827';
    cctx.fillRect(0, 0, W, H);
    cctx.fillStyle = '#334155';
    cctx.font = `${Math.round(H * 0.06)}px sans-serif`;
    cctx.textAlign = 'center'; cctx.textBaseline = 'middle';
    cctx.fillText(clip.mediaKind === 'video' ? '🎞 Carregando vídeo…' : 'Carregando…', W / 2, H / 2);
  }

  // Temperatura de cor (camada de mesclagem suave)
  if (f.temperature) {
    cctx.save();
    cctx.globalCompositeOperation = 'soft-light';
    const a = Math.min(0.65, Math.abs(f.temperature) / 100 * 0.7);
    cctx.fillStyle = f.temperature > 0 ? `rgba(255,148,64,${a})` : `rgba(64,140,255,${a})`;
    cctx.fillRect(0, 0, W, H);
    cctx.restore();
  }

  // Efeito cinematográfico: tons frios nas sombras e quentes nos realces
  if (f.cinematic) {
    const k = clamp(f.cinematic, 0, 100) / 100;
    cctx.save();
    const g = cctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, `rgba(10,60,90,${0.32 * k})`);
    g.addColorStop(1, `rgba(255,140,60,${0.28 * k})`);
    cctx.globalCompositeOperation = 'soft-light';
    cctx.fillStyle = g;
    cctx.fillRect(0, 0, W, H);
    cctx.restore();
  }

  // Pixelização
  if (f.pixelate) {
    const k = clamp(f.pixelate, 0, 100) / 100;
    const small = Math.max(8, Math.round(W * lerp(1, 0.035, k)));
    const tmp = getScratch('pixel', small, Math.max(2, Math.round(small * H / W)));
    const tctx = tmp.getContext('2d');
    tctx.imageSmoothingEnabled = true;
    tctx.clearRect(0, 0, tmp.width, tmp.height);
    tctx.drawImage(content, 0, 0, tmp.width, tmp.height);
    cctx.save();
    cctx.imageSmoothingEnabled = false;
    cctx.clearRect(0, 0, W, H);
    cctx.drawImage(tmp, 0, 0, W, H);
    cctx.restore();
  }

  // Glitch
  if (f.glitch) {
    const k = clamp(f.glitch, 0, 100) / 100;
    const tick = Math.floor((opts.globalTime ?? t) * 14);
    const src = getScratch('glitch', W, H);
    src.getContext('2d').drawImage(content, 0, 0);
    const slices = 4 + Math.round(k * 8);
    for (let i = 0; i < slices; i++) {
      const r1 = hash(tick * 13.7 + i * 3.1 + (clip.id?.length || 1));
      const r2 = hash(tick * 7.3 + i * 5.9);
      const r3 = hash(tick * 2.9 + i * 9.1);
      if (r3 > 0.35 + k * 0.3) continue;
      const sy = r1 * H;
      const sh = Math.max(4, (0.03 + r2 * 0.08) * H);
      const dx = (r3 - 0.5) * W * 0.12 * k;
      cctx.save();
      cctx.drawImage(src, 0, sy, W, sh, dx, sy, W, sh);
      if (r2 > 0.6) {
        cctx.globalCompositeOperation = 'lighter';
        cctx.fillStyle = `rgba(255,0,80,${0.12 * k})`;
        cctx.fillRect(0, sy, W, sh);
      }
      cctx.restore();
    }
  }

  // Filme antigo: grão + riscos
  if (f.film) {
    const k = clamp(f.film, 0, 100) / 100;
    const tick = Math.floor((opts.globalTime ?? t) * 12);
    cctx.save();
    cctx.globalAlpha = 0.22 * k;
    cctx.globalCompositeOperation = 'overlay';
    const noise = getNoise();
    const ox = Math.floor(hash(tick) * noise.width);
    const oy = Math.floor(hash(tick + 5) * noise.height);
    cctx.drawImage(noise, -ox, -oy, noise.width * 6, noise.height * 6);
    cctx.restore();
    // riscos verticais
    cctx.save();
    cctx.strokeStyle = `rgba(255,255,255,${0.18 * k})`;
    cctx.lineWidth = Math.max(1, W * 0.0012);
    for (let i = 0; i < 3; i++) {
      const rx = hash(tick * 3.3 + i * 17) * W;
      cctx.beginPath(); cctx.moveTo(rx, 0); cctx.lineTo(rx + (hash(tick + i) - 0.5) * 20, H); cctx.stroke();
    }
    cctx.restore();
    // vinheta escura
    const vg = cctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(20,10,0,${0.55 * k})`);
    cctx.fillStyle = vg;
    cctx.fillRect(0, 0, W, H);
  }

  // Nitidez (aproximação com cópia em alto contraste)
  if (f.sharpen) {
    const k = clamp(f.sharpen, 0, 100) / 100;
    const src = getScratch('sharp', W, H);
    const sx = src.getContext('2d');
    sx.save(); sx.filter = 'blur(1.5px)'; sx.clearRect(0, 0, W, H); sx.drawImage(content, 0, 0); sx.restore();
    cctx.save();
    cctx.globalCompositeOperation = 'overlay';
    cctx.globalAlpha = 0.55 * k;
    cctx.drawImage(src, 0, 0);
    cctx.restore();
  }

  // Glow / brilho suave
  if (f.glow) {
    const k = clamp(f.glow, 0, 100) / 100;
    const src = getScratch('glow', W, H);
    const sx = src.getContext('2d');
    sx.save(); sx.filter = `blur(${Math.round(H * 0.018 * k + 2)}px) brightness(1.25)`; sx.clearRect(0, 0, W, H); sx.drawImage(content, 0, 0); sx.restore();
    cctx.save();
    cctx.globalCompositeOperation = 'screen';
    cctx.globalAlpha = 0.45 * k;
    cctx.drawImage(src, 0, 0);
    cctx.restore();
  }

  // ----- Camada: conteúdo transformado -----
  layerCtx.save();
  animTransform(layerCtx);
  layerCtx.drawImage(content, 0, 0);
  layerCtx.restore();

  // Efeitos em espaço de quadro (aplicados sobre os pixels existentes)
  layerCtx.save();
  layerCtx.globalCompositeOperation = 'source-atop';
  if (f.vignette) {
    const k = clamp(f.vignette, 0, 100) / 100;
    const g = layerCtx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${0.85 * k})`);
    layerCtx.fillStyle = g;
    layerCtx.fillRect(0, 0, W, H);
  }
  if (f.light) {
    const k = clamp(f.light, 0, 100) / 100;
    layerCtx.globalCompositeOperation = 'lighter';
    const g = layerCtx.createLinearGradient(W * 0.15, 0, W * 0.65, H);
    g.addColorStop(0, `rgba(255,246,200,${0.34 * k})`);
    g.addColorStop(0.45, `rgba(255,236,170,${0.05 * k})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    layerCtx.fillStyle = g;
    layerCtx.beginPath();
    layerCtx.moveTo(W * 0.18, 0); layerCtx.lineTo(W * 0.42, 0); layerCtx.lineTo(W * 0.9, H); layerCtx.lineTo(W * 0.5, H); layerCtx.closePath();
    layerCtx.fill();
    layerCtx.beginPath();
    layerCtx.moveTo(W * 0.52, 0); layerCtx.lineTo(W * 0.64, 0); layerCtx.lineTo(W, H * 0.82); layerCtx.lineTo(W * 0.8, H); layerCtx.closePath();
    layerCtx.fill();
  }
  layerCtx.restore();

  // Moldura (overlay decorativo) escolhida no painel Elementos
  if (clip.frame) {
    const fe = frameImages.get(clip.frame);
    if (fe?.state === 'ready') {
      layerCtx.save();
      layerCtx.globalAlpha = 1;
      layerCtx.drawImage(fe.img, 0, 0, W, H);
      layerCtx.restore();
    } else if (!fe) { ensureFrameImage(clip.frame); }
  }

  // Borda / moldura do clipe
  const bd = clip.border;
  if (bd && bd.width > 0) {
    layerCtx.save();
    layerCtx.strokeStyle = bd.color || '#ffffff';
    layerCtx.lineWidth = Math.max(1, bd.width * Math.min(W, H) / 1000);
    const r = Math.min(W, H) * 0.02 * (bd.radius || 0);
    roundRect(layerCtx, bd.width * Math.min(W, H) / 2000, bd.width * Math.min(W, H) / 2000, W - bd.width * Math.min(W, H) / 1000, H - bd.width * Math.min(W, H) / 1000, r);
    layerCtx.stroke();
    layerCtx.restore();
  }

  layerCtx.restore();
  return alpha;
}

function roundRect(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- Textos ----------
function wrapText(ctx, text, maxWidth) {
  const out = [];
  const paragraphs = String(text || '').split('\n');
  for (const para of paragraphs) {
    if (!para.trim()) { out.push(''); continue; }
    const words = para.split(/\s+/);
    let line = '';
    for (const w of words) {
      const test = line ? `${line} ${w}` : w;
      if (ctx.measureText(test).width > maxWidth && line) { out.push(line); line = w; }
      else line = test;
    }
    if (line) out.push(line);
  }
  return out;
}

function drawTextClip(ctx, clip, local, W, H, animTransform, opts) {
  const T = clip.text || {};
  const dur = clip.duration || 0.001;
  const fs = Math.max(8, (T.size ?? 0.075) * H);
  const weight = T.bold ? '700' : '400';
  const style = T.italic ? 'italic' : 'normal';
  ctx.save();
  animTransform(ctx);

  const isTypewriter = clip.animIn === 'typewriter' && local < (clip.animDur || 0.5) * 2 && opts.typewriter !== false;
  let content = String(T.content ?? '');
  if (isTypewriter) {
    const total = content.length;
    const shown = Math.ceil(clamp(local / ((clip.animDur || 0.5) * 2), 0, 1) * total);
    content = content.slice(0, shown);
  }

  ctx.font = `${style} ${weight} ${fs}px ${T.font || 'Arial, sans-serif'}`;
  ctx.textAlign = T.align || 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = `${(T.letterSpacing || 0) * fs}px`;

  const maxW = W * 0.86;
  const lines = wrapText(ctx, content, maxW);
  const lineH = fs * (T.lineHeight || 1.25);
  const blockH = lines.length * lineH;
  const cx = (T.pos?.x ?? 0.5) * W;
  const cy = (T.pos?.y ?? 0.5) * H;
  const top = cy - blockH / 2 + lineH / 2;

  let maxLineW = 0;
  for (const l of lines) maxLineW = Math.max(maxLineW, ctx.measureText(l).width);
  if (lines.some((l) => ctx.measureText(l).width > maxW)) {
    // re-quebra com fonte menor se estourar muito
  }

  const padX = fs * 0.45, padY = fs * 0.3;

  // Fundo / balão
  if (T.bg || T.ballon) {
    const bw = Math.min(W * 0.94, maxLineW + padX * 2);
    const bh = blockH + padY * 2;
    const bx = clamp(cx - bw / 2, W * 0.02, W * 0.98 - bw);
    const by = clamp(cy - bh / 2, H * 0.02, H * 0.98 - bh);
    const alpha = clamp(T.bgOpacity ?? 0.6, 0, 1);
    ctx.save();
    ctx.globalAlpha *= alpha;
    ctx.fillStyle = T.bgColor || '#000000';
    const r = T.ballon ? Math.min(bh / 2, fs * 1.2) : fs * 0.3;
    roundRect(ctx, bx, by, bw, bh, r);
    ctx.fill();
    if (T.ballon) {
      // rabinho do balão
      ctx.beginPath();
      ctx.moveTo(cx - fs * 0.45, by + bh - 2);
      ctx.lineTo(cx + fs * 0.05, by + bh - 2);
      ctx.lineTo(cx - fs * 0.25, by + bh + fs * 0.65);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  // Sombra / contorno
  const strokeW = (T.stroke || 0) * Math.max(1, fs * 0.035);
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;

  const drawPass = (fn) => {
    lines.forEach((line, i) => {
      const y = top + i * lineH;
      let x = cx;
      if (ctx.textAlign === 'left') x = clamp(cx - maxW / 2, 6, W);
      else if (ctx.textAlign === 'right') x = clamp(cx + maxW / 2, 0, W - 6);
      fn(line, x, y);
    });
  };

  if (T.shadow) {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.75)';
    ctx.shadowBlur = fs * 0.22;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = fs * 0.06;
    ctx.fillStyle = T.color || '#ffffff';
    drawPass((line, x, y) => ctx.fillText(line, x, y));
    ctx.restore();
  }
  if (strokeW > 0) {
    ctx.save();
    ctx.strokeStyle = T.strokeColor || '#000000';
    ctx.lineWidth = strokeW * 2;
    drawPass((line, x, y) => ctx.strokeText(line, x, y));
    ctx.restore();
  }
  ctx.fillStyle = T.color || '#ffffff';
  drawPass((line, x, y) => ctx.fillText(line, x, y));

  if (isTypewriter && local < (clip.animDur || 0.5) * 2 && Math.floor(local * 4) % 2 === 0) {
    // cursor piscando
    const last = lines[lines.length - 1] || '';
    const w = ctx.measureText(last).width;
    let x = cx + w / 2;
    if (ctx.textAlign === 'left') x = 0 + w; else if (ctx.textAlign === 'right') x = 0;
    ctx.fillStyle = T.color || '#ffffff';
    ctx.globalAlpha *= 0.7;
    ctx.fillRect(ctx.textAlign === 'center' ? cx + w / 2 + 3 : cx, top + (lines.length - 1) * lineH - fs * 0.45, Math.max(2, fs * 0.06), fs * 0.9);
  }
  ctx.restore();
}

// ---------- Transições ----------
function previousClipOnTrack(clip) {
  const same = state.project.clips.filter((c) => c.track === clip.track && c.id !== clip.id && c.start + c.duration <= clip.start + 0.02);
  if (!same.length) return null;
  same.sort((a, b) => (b.start + b.duration) - (a.start + a.duration));
  const prev = same[0];
  // só considera transição se o clipe anterior estiver encostado (até 0,05s de folga)
  if (clip.start - (prev.start + prev.duration) > 0.05) return null;
  return prev;
}

function getAtTime(t, clip, W, H, hideAnim = false) {
  // Renderiza um clipe em um canvas próprio; retorna { canvas, alpha }
  const cv = getScratch(`rt_${clip.id}_${Math.random().toString(36).slice(2, 6)}`, W, H);
  const cctx = cv.getContext('2d');
  cctx.setTransform(1, 0, 0, 1, 0, 0);
  cctx.globalCompositeOperation = 'source-over';
  cctx.globalAlpha = 1;
  cctx.clearRect(0, 0, W, H);
  const alpha = renderClipContent(cctx, clip, t, W, H, { globalTime: t, hideAnim });
  return { canvas: cv, alpha, clip };
}

// usa um pool fixo de canvas para evitar centenas de canvases
const layerPool = [];
let layerPoolIdx = 0;
function acquireLayer(W, H) {
  let c = layerPool[layerPoolIdx];
  if (!c) { c = document.createElement('canvas'); layerPool.push(c); }
  layerPoolIdx = (layerPoolIdx + 1) % 6;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const cx = c.getContext('2d');
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.globalCompositeOperation = 'source-over';
  cx.globalAlpha = 1;
  cx.filter = 'none';
  cx.clearRect(0, 0, W, H);
  return c;
}

function renderLayerAt(clip, t, W, H, hideAnim) {
  const cv = acquireLayer(W, H);
  const cctx = cv.getContext('2d');
  const alpha = renderClipContent(cctx, clip, t, W, H, { globalTime: t, hideAnim });
  return { canvas: cv, alpha };
}

/** Desenha uma transição entre o quadro anterior (prev) e o atual (cur) */
function drawTransition(ctx, type, p, prev, cur, W, H, cfg, time) {
  const prog = easeInOut(clamp(p, 0, 1));
  const intensity = clamp(cfg?.intensity ?? 0.7, 0, 1);
  ctx.save();
  switch (type) {
    case 'fadeblack': {
      // escurece o anterior até preto, depois revela o novo
      const half = prog < 0.5 ? prog * 2 : 1;
      if (prog < 0.5) {
        ctx.globalAlpha = prev.alpha * (1 - half);
        ctx.drawImage(prev.canvas, 0, 0);
        ctx.globalAlpha = half;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
      } else {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
        ctx.globalAlpha = cur.alpha * ((prog - 0.5) * 2);
        ctx.drawImage(cur.canvas, 0, 0);
      }
      break;
    }
    case 'fade': {
      ctx.globalAlpha = prev.alpha * (1 - prog * 0.85);
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.globalAlpha = cur.alpha * prog;
      ctx.drawImage(cur.canvas, 0, 0);
      break;
    }
    case 'dissolve':
    case 'overlap': {
      ctx.globalAlpha = prev.alpha * (1 - prog);
      ctx.drawImage(prev.canvas, 0, 0);
      if (type === 'overlap') {
        const s = lerp(1.08, 1, prog);
        ctx.save();
        ctx.globalAlpha = cur.alpha * prog;
        ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
        ctx.drawImage(cur.canvas, 0, 0);
        ctx.restore();
      } else {
        ctx.globalAlpha = cur.alpha * prog;
        ctx.drawImage(cur.canvas, 0, 0);
      }
      break;
    }
    case 'slideLeft':
    case 'slideRight': {
      const dir = type === 'slideLeft' ? 1 : -1; // conteúdo entra da direita e sai pela esquerda
      const shift = W * prog * dir;
      ctx.save();
      ctx.translate(-shift, 0);
      ctx.globalAlpha = prev.alpha;
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(W * dir - shift, 0);
      ctx.globalAlpha = cur.alpha;
      ctx.drawImage(cur.canvas, 0, 0);
      ctx.restore();
      // sombra na divisa
      ctx.save();
      ctx.globalAlpha = 0.35 * Math.sin(Math.PI * prog);
      const g = ctx.createLinearGradient(W * dir - shift - 60, 0, W * dir - shift + 60, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(0,0,0,0.9)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      break;
    }
    case 'zoom': {
      ctx.globalAlpha = prev.alpha;
      ctx.save();
      const s = 1 + prog * 0.5;
      ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
      ctx.globalAlpha = prev.alpha * (1 - prog);
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.restore();
      ctx.save();
      const s2 = lerp(0.45, 1, prog);
      ctx.translate(W / 2, H / 2); ctx.scale(s2, s2); ctx.translate(-W / 2, -H / 2);
      ctx.globalAlpha = cur.alpha * prog;
      ctx.drawImage(cur.canvas, 0, 0);
      ctx.restore();
      break;
    }
    case 'rotate': {
      ctx.globalAlpha = prev.alpha;
      ctx.save();
      ctx.translate(W / 2, H / 2); ctx.rotate(prog * 0.5); ctx.scale(1 - prog * 0.3, 1 - prog * 0.3); ctx.translate(-W / 2, -H / 2);
      ctx.globalAlpha = prev.alpha * (1 - prog);
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.restore();
      ctx.save();
      ctx.translate(W / 2, H / 2); ctx.rotate((1 - prog) * -0.6); ctx.scale(lerp(0.6, 1, prog), lerp(0.6, 1, prog)); ctx.translate(-W / 2, -H / 2);
      ctx.globalAlpha = cur.alpha * prog;
      ctx.drawImage(cur.canvas, 0, 0);
      ctx.restore();
      break;
    }
    case 'curtain': {
      ctx.globalAlpha = prev.alpha;
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.globalAlpha = cur.alpha;
      const half = W / 2 * prog;
      ctx.drawImage(cur.canvas, 0, 0, half, H, 0, 0, half, H);
      ctx.drawImage(cur.canvas, W - half, 0, half, H, W - half, 0, half, H);
      // faixa central
      ctx.save();
      ctx.globalAlpha = 0.55 * (1 - prog) * prev.alpha + 0.25;
      const g = ctx.createLinearGradient(W / 2 - 22, 0, W / 2 + 22, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, 'rgba(0,0,0,0.85)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(W / 2 - 22, 0, 44, H);
      ctx.restore();
      break;
    }
    case 'reveal': {
      ctx.globalAlpha = prev.alpha;
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.globalAlpha = cur.alpha;
      const w = W * prog;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, H);
      ctx.clip();
      ctx.drawImage(cur.canvas, 0, 0);
      ctx.restore();
      ctx.save();
      ctx.globalAlpha = 0.6 * (1 - prog);
      const g = ctx.createLinearGradient(w - 50, 0, w + 10, 0);
      g.addColorStop(0, 'rgba(96,165,250,0)'); g.addColorStop(0.8, 'rgba(96,165,250,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0.9)');
      ctx.fillStyle = g; ctx.fillRect(w - 50, 0, 60, H);
      ctx.restore();
      break;
    }
    case 'circle': {
      ctx.globalAlpha = prev.alpha;
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.globalAlpha = cur.alpha;
      const r = Math.hypot(W, H) / 2 * prog;
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(cur.canvas, 0, 0);
      ctx.restore();
      break;
    }
    case 'mosaic': {
      const cols = 8, rows = Math.max(4, Math.round(8 * H / W));
      const cw = W / cols, ch = H / rows;
      let seed = 0;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          seed++;
          const order = (hash(seed * 12.9898 + Math.floor(time * 0.001)) * 0.6 + (r + c) / (rows + cols) * 0.4);
          const localP = clamp((prog - order * (1 - intensity * 0.6)) / Math.max(0.15, intensity * 0.5), 0, 1);
          const x = c * cw, y = r * ch;
          ctx.globalAlpha = prev.alpha;
          ctx.drawImage(prev.canvas, x, y, cw, ch, x, y, cw, ch);
          if (localP > 0) {
            ctx.save();
            ctx.globalAlpha = cur.alpha * localP;
            const sc = lerp(0.7, 1, localP);
            ctx.translate(x + cw / 2, y + ch / 2); ctx.scale(sc, sc); ctx.translate(-cw / 2, -ch / 2);
            ctx.drawImage(cur.canvas, x, y, cw, ch, 0, 0, cw, ch);
            ctx.restore();
          }
        }
      }
      break;
    }
    case 'particles': {
      ctx.globalAlpha = prev.alpha;
      ctx.drawImage(prev.canvas, 0, 0);
      // "partículas" revelando o novo quadro
      const N = Math.round(60 + intensity * 140);
      const tick = Math.floor(time * 30);
      for (let i = 0; i < N; i++) {
        const h1 = hash(i * 1.7 + 0.3), h2 = hash(i * 3.1 + 7.7), h3 = hash(i * 5.3 + 1.9);
        const delay = h3 * 0.6;
        const lp = clamp((prog - delay) / 0.4, 0, 1);
        if (lp <= 0) continue;
        const size = lerp(8, 2.5 * Math.max(1, W / 400), lp) * (0.6 + h3 * 0.9);
        const x = h1 * W, y = h2 * H + (1 - lp) * H * 0.05;
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, size * lp * 4, 0, Math.PI * 2);
        ctx.clip();
        ctx.globalAlpha = cur.alpha;
        ctx.drawImage(cur.canvas, 0, 0);
        ctx.restore();
        ctx.save();
        ctx.globalAlpha = (1 - lp) * 0.7 * cur.alpha;
        ctx.fillStyle = '#93c5fd';
        ctx.beginPath(); ctx.arc(x, y, size * 0.9, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      // dissolve final suave para completar
      if (prog > 0.75) {
        ctx.globalAlpha = cur.alpha * ((prog - 0.75) / 0.25);
        ctx.drawImage(cur.canvas, 0, 0);
      }
      break;
    }
    default: {
      ctx.globalAlpha = prev.alpha;
      ctx.drawImage(prev.canvas, 0, 0);
      ctx.globalAlpha = cur.alpha * prog;
      ctx.drawImage(cur.canvas, 0, 0);
    }
  }
  ctx.restore();
}

// ---------- Renderização principal ----------
/**
 * Desenha a composição completa no contexto informado.
 * W,H: resolução de saída (mesma proporção do projeto).
 */
export function renderFrame(outCtx, W, H, t) {
  const project = state.project;
  outCtx.setTransform(1, 0, 0, 1, 0, 0);
  outCtx.globalAlpha = 1;
  outCtx.globalCompositeOperation = 'source-over';
  outCtx.filter = 'none';
  outCtx.fillStyle = project?.settings?.background || '#05070d';
  outCtx.fillRect(0, 0, W, H);
  if (!project) return;

  const tracks = ['video', 'image', 'text'];
  for (const track of tracks) {
    const clips = project.clips.filter((c) => c.track === track && !c.hidden && !c.muted).sort((a, b) => a.start - b.start);
    if (!clips.length) continue;
    const active = clips.filter((c) => t >= c.start - 0.0001 && t < c.start + c.duration - 0.0001);
    if (!active.length) continue;
    for (const clip of active) {
      const local = t - clip.start;
      const tr = clip.transitionIn || { type: 'none', duration: 0 };
      const prev = tr.type && tr.type !== 'none' && tr.duration > 0 && local < tr.duration ? previousClipOnTrack(clip) : null;
      if (prev) {
        // quadro do clipe anterior no seu instante final
        const prevT = prev.start + prev.duration - 0.001;
        const prevLayer = renderLayerAt(prev, prevT, W, H, true);
        // preserva o canvas anterior antes de pegar o próximo do pool
        const prevCopy = getScratch('trans_prev', W, H);
        const pcx = prevCopy.getContext('2d');
        pcx.clearRect(0, 0, W, H);
        pcx.globalAlpha = 1;
        pcx.drawImage(prevLayer.canvas, 0, 0);
        const curLayer = renderLayerAt(clip, t, W, H, false);
        const p = clamp(local / tr.duration, 0, 1);
        drawTransition(outCtx, tr.type, p, { canvas: prevCopy, alpha: prevLayer.alpha }, curLayer, W, H, tr, t);
      } else {
        const layer = renderLayerAt(clip, t, W, H, false);
        outCtx.save();
        outCtx.globalAlpha = layer.alpha;
        outCtx.drawImage(layer.canvas, 0, 0);
        outCtx.restore();
      }
    }
  }
}

/** Redimensiona o canvas de pré-visualização mantendo a proporção do projeto */
export function fitPreviewCanvas(canvas) {
  const { width: pw, height: ph } = projectSize();
  const maxDim = 1280;
  const scale = Math.min(1, maxDim / Math.max(pw, ph));
  const w = Math.max(2, Math.round(pw * scale));
  const h = Math.max(2, Math.round(ph * scale));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return { width: w, height: h };
}

export function cleanupLayerPool() { layerPool.length = 0; }
