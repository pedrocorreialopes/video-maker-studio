import { clamp, getDimensions } from './utils.js';
import { EFFECTS } from './presets.js';

const VISUAL_KINDS = new Set(['video', 'image', 'text', 'shape', 'sticker']);
const TRACK_ORDER = { video: 0, image: 1, text: 2 };

function easeOut(value) { return 1 - (1 - value) ** 3; }
function easeInOut(value) { return value < .5 ? 4 * value ** 3 : 1 - (-2 * value + 2) ** 3 / 2; }
function hash(value) { const x = Math.sin(value * 12.9898) * 43758.5453; return x - Math.floor(x); }

function roundedRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, Math.abs(width) / 2, Math.abs(height) / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

export class VideoEngine {
  constructor(canvas, media, callbacks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
    this.media = media;
    this.callbacks = callbacks;
    this.project = null;
    this.time = 0;
    this.playing = false;
    this.timer = null;
    this.rendering = false;
    this.pendingRenderTime = null;
    this.playStartPerf = 0;
    this.playStartAudio = 0;
    this.playOffset = 0;
    this.videoNodes = new Map();
    this.audioSources = [];
    this.audioClips = new Map();
    this.masterGain = null;
    this.exportDestination = null;
    this.exportMode = false;
    this.exportAudio = true;
    this.renderFps = null;
    this.lastFrameTime = -1;
    this.initAudio();
  }

  initAudio() {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) {
      this.callbacks.onError?.(new Error('Web Audio API não está disponível neste navegador.'));
      return;
    }
    this.audioContext = new AudioContextClass({ latencyHint: 'interactive' });
    this.masterGain = this.audioContext.createGain();
    this.masterGain.gain.value = 1;
    this.masterGain.connect(this.audioContext.destination);
    this.media.setAudioContext(this.audioContext);
  }

  async setProject(project, { preserveTime = false } = {}) {
    const oldTime = this.time;
    this.pause();
    this.project = project;
    this.time = preserveTime ? Math.min(oldTime, this.duration) : clamp(project.playhead || 0, 0, this.duration);
    this.masterVolume = project.settings?.masterVolume ?? 1;
    if (this.masterGain) this.masterGain.gain.value = this.masterVolume;
    this.resize();
    this.cleanupNodes(true);
    await this.renderAt(this.time);
  }

  get duration() {
    if (!this.project?.clips?.length) return 0;
    return this.project.clips.reduce((max, clip) => Math.max(max, clip.start + clip.duration), 0);
  }

  resize(width, height) {
    if (!this.project) return;
    const dimensions = width && height ? { width, height } : getDimensions(this.project.aspect, this.project.resolution, this.project.customWidth, this.project.customHeight);
    if (this.canvas.width !== dimensions.width || this.canvas.height !== dimensions.height) {
      this.canvas.width = dimensions.width;
      this.canvas.height = dimensions.height;
    }
    this.canvas.parentElement.style.aspectRatio = `${dimensions.width} / ${dimensions.height}`;
    this.fitStage();
  }

  fitStage() {
    const container = this.canvas.parentElement.parentElement;
    const stage = this.canvas.parentElement;
    if (!container || !stage || !this.canvas.width || !this.canvas.height) return;
    const bounds = container.getBoundingClientRect();
    const horizontalPadding = 34;
    const verticalPadding = 34;
    const availableWidth = Math.max(50, bounds.width - horizontalPadding);
    const availableHeight = Math.max(50, bounds.height - verticalPadding);
    const scale = Math.min(availableWidth / this.canvas.width, availableHeight / this.canvas.height);
    stage.style.width = `${Math.max(1, Math.floor(this.canvas.width * scale))}px`;
    stage.style.height = `${Math.max(1, Math.floor(this.canvas.height * scale))}px`;
  }

  async unlockAudio() {
    if (this.audioContext?.state === 'suspended') {
      try { await this.audioContext.resume(); } catch { /* A later user gesture can resume it. */ }
    }
  }

  setMasterVolume(value) {
    this.masterVolume = clamp(Number(value), 0, 1);
    if (this.masterGain) this.masterGain.gain.setTargetAtTime(this.masterVolume, this.audioContext.currentTime, .015);
    if (this.project) this.project.settings.masterVolume = this.masterVolume;
  }

  activeClips(time = this.time, kind = null) {
    if (!this.project) return [];
    return this.project.clips.filter(clip => {
      const active = time >= clip.start && (time < clip.start + clip.duration || (time === this.duration && time <= clip.start + clip.duration));
      return active && (!kind || clip.kind === kind);
    });
  }

  async play({ exportMode = false } = {}) {
    if (!this.project || this.duration <= 0) {
      this.callbacks.onError?.(new Error('Adicione pelo menos um elemento à timeline antes de reproduzir.'));
      return false;
    }
    if (this.playing) return true;
    await this.unlockAudio();
    if (this.time >= this.duration - .001) this.time = 0;
    this.exportMode = exportMode;
    this.playing = true;
    this.playOffset = this.time;
    const pendingAudio = this.project.clips.filter(clip => clip.kind === 'audio' && clip.start + clip.duration > this.time);
    await Promise.all(pendingAudio.map(clip => this.media.ensureAudio(clip.mediaId).catch(error => {
      this.callbacks.onWarning?.(`Áudio de “${clip.name}” indisponível: ${error.message}`);
      return null;
    })));
    const audioStart = this.audioContext?.currentTime || 0;
    await this.scheduleAudio(this.time, audioStart);
    // All sources share one clock, including clips that needed asynchronous decoding.
    this.playStartPerf = performance.now() / 1000;
    this.playStartAudio = audioStart;
    this.callbacks.onPlayState?.(true);
    const fps = this.exportMode ? (this.renderFps || this.project.fps || 30) : (this.project.fps || 30);
    this.timer = setInterval(() => this.tick(), 1000 / fps);
    await this.tick();
    return true;
  }

  pause() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    const wasPlaying = this.playing;
    this.playing = false;
    this.stopAudioSources();
    for (const node of this.videoNodes.values()) node.element.pause();
    if (wasPlaying) this.callbacks.onPlayState?.(false);
  }

  async tick() {
    if (!this.playing || this.rendering) return;
    const audioClock = this.audioContext?.state === 'running';
    const elapsed = audioClock ? this.audioContext.currentTime - this.playStartAudio : performance.now() / 1000 - this.playStartPerf;
    this.time = this.playOffset + Math.max(0, elapsed);
    if (this.time >= this.duration) {
      this.time = this.duration;
      this.pause();
      await this.renderAt(this.time);
      this.callbacks.onTime?.(this.time);
      this.callbacks.onEnded?.();
      return;
    }
    this.callbacks.onTime?.(this.time);
    await this.renderAt(this.time);
  }

  async seek(time, { keepPlaying = false } = {}) {
    const shouldResume = keepPlaying && this.playing;
    if (this.playing) this.pause();
    this.time = clamp(Number(time) || 0, 0, this.duration);
    if (this.project) this.project.playhead = this.time;
    this.stopAllVideoPlayback();
    await this.renderAt(this.time);
    this.callbacks.onTime?.(this.time);
    if (shouldResume) await this.play({ exportMode: this.exportMode });
  }

  stopAllVideoPlayback() {
    for (const node of this.videoNodes.values()) {
      node.element.pause();
      node.element.removeAttribute('data-active');
    }
  }

  cleanupNodes(all = false) {
    if (!this.project) return;
    const ids = new Set(this.project.clips.filter(clip => clip.kind === 'video').map(clip => clip.id));
    for (const [id, node] of this.videoNodes) {
      if (all || !ids.has(id)) {
        node.element.pause();
        node.element.removeAttribute('src');
        node.element.load();
        try { node.source?.disconnect(); node.gain?.disconnect(); } catch { /* Already disconnected. */ }
        this.videoNodes.delete(id);
      }
    }
  }

  async ensureVideoNode(clip) {
    if (this.videoNodes.has(clip.id)) return this.videoNodes.get(clip.id);
    const resource = this.media.get(clip.mediaId);
    if (!resource?.url) return null;
    const element = document.createElement('video');
    element.src = resource.url;
    element.preload = 'auto';
    element.playsInline = true;
    element.crossOrigin = 'anonymous';
    element.volume = 1;
    const node = { element, source: null, gain: null, ready: false };
    this.videoNodes.set(clip.id, node);
    element.addEventListener('loadeddata', () => { node.ready = true; }, { once: true });
    element.load();
    if (this.audioContext && this.masterGain) {
      try {
        node.source = this.audioContext.createMediaElementSource(element);
        node.gain = this.audioContext.createGain();
        node.gain.gain.value = 0;
        node.source.connect(node.gain);
        node.gain.connect(this.masterGain);
      } catch (error) {
        console.warn('Áudio do vídeo não pôde ser conectado:', error);
      }
    }
    if (element.readyState < 2) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 2500);
        element.addEventListener('loadeddata', () => { clearTimeout(timer); resolve(); }, { once: true });
        element.addEventListener('error', () => { clearTimeout(timer); resolve(); }, { once: true });
      });
    }
    node.ready = element.readyState >= 2;
    return node;
  }

  sourceTime(clip, time) {
    const local = Math.max(0, time - clip.start);
    if (clip.freeze) return clip.sourceStart + (clip.freezeTime || 0);
    let source = clip.sourceStart + local * clip.speed;
    const limit = clip.sourceStart + (clip.sourceDuration || clip.duration * clip.speed);
    if (clip.loop && clip.sourceDuration > 0) source = clip.sourceStart + ((source - clip.sourceStart) % clip.sourceDuration + clip.sourceDuration) % clip.sourceDuration;
    else source = Math.min(source, Math.max(clip.sourceStart, limit - .001));
    return source;
  }

  async syncVideos(time, visualClips = null) {
    if (!this.project) return;
    const active = new Set((visualClips || this.project.clips).filter(clip => clip.kind === 'video' && (visualClips ? true : time >= clip.start && time < clip.start + clip.duration)).map(clip => clip.id));
    for (const clip of this.project.clips.filter(item => item.kind === 'video')) {
      if (!active.has(clip.id)) continue;
      const node = await this.ensureVideoNode(clip);
      if (!node) continue;
      const element = node.element;
      const target = this.sourceTime(clip, time);
      const track = this.project.tracks[clip.track] || {};
      const withinActualClip = time >= clip.start && time < clip.start + clip.duration;
      const audible = this.playing && this.exportAudio !== false && withinActualClip && !clip.muted && !track.muted;
      const needsSeek = Math.abs(element.currentTime - target) > (this.playing ? .16 : .025) || (!this.playing && element.dataset.active !== 'true');
      if (needsSeek) {
        if (!this.playing) {
          await new Promise(resolve => {
            let timer;
            const done = () => { clearTimeout(timer); element.removeEventListener('seeked', done); element.removeEventListener('error', done); resolve(); };
            element.addEventListener('seeked', done, { once: true });
            element.addEventListener('error', done, { once: true });
            timer = setTimeout(done, 700);
            try { element.currentTime = target; } catch { done(); }
          });
        } else {
          try { element.currentTime = target; } catch { /* Metadata may not be seekable yet. */ }
        }
      }
      element.playbackRate = clamp(clip.speed || 1, .0625, 16);
      element.muted = false;
      if (this.playing && withinActualClip) {
        if (element.paused && element.readyState >= 2) {
          try { await element.play(); } catch (error) { this.callbacks.onWarning?.(`Não foi possível reproduzir ${clip.name}: ${error.message}`); }
        }
      } else element.pause();
      element.dataset.active = 'true';
      if (node.gain) {
        const gain = audible ? this.clipGain(clip, time) : 0;
        node.gain.gain.setTargetAtTime(gain, this.audioContext.currentTime, .015);
      }
    }
    for (const [id, node] of this.videoNodes) {
      if (!active.has(id)) {
        node.element.pause();
        node.element.dataset.active = 'false';
        if (node.gain) node.gain.gain.setTargetAtTime(0, this.audioContext.currentTime, .015);
      }
    }
  }

  clipGain(clip, time) {
    const local = Math.max(0, time - clip.start);
    const remaining = Math.max(0, clip.start + clip.duration - time);
    let envelope = 1;
    if (clip.fadeIn > 0) envelope = Math.min(envelope, clamp(local / clip.fadeIn, 0, 1));
    if (clip.fadeOut > 0) envelope = Math.min(envelope, clamp(remaining / clip.fadeOut, 0, 1));
    return clamp((clip.volume ?? 1) * envelope, 0, 4);
  }

  async scheduleAudio(time, baseAudioTime = null) {
    this.stopAudioSources();
    if (!this.audioContext || !this.project || this.exportAudio === false) return;
    const audioClips = this.project.clips.filter(clip => clip.kind === 'audio' && clip.start + clip.duration > time);
    await Promise.all(audioClips.map(async clip => {
      try {
        const buffer = await this.media.ensureAudio(clip.mediaId);
        if (!this.playing) return;
        const source = this.audioContext.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = clamp(clip.speed || 1, .0625, 16);
        const gain = this.audioContext.createGain();
        gain.gain.value = 0;
        source.connect(gain);
        gain.connect(this.masterGain);
        const local = Math.max(0, time - clip.start);
        const offset = clip.sourceStart + local * clip.speed;
        const when = (baseAudioTime ?? this.audioContext.currentTime) + Math.max(0, clip.start - time);
        const remaining = clip.start + clip.duration - Math.max(time, clip.start);
        if (remaining <= 0) return;
        if (clip.loop) {
          source.loop = true;
          source.loopStart = clamp(clip.sourceStart, 0, buffer.duration);
          source.loopEnd = clamp(clip.sourceStart + (clip.sourceDuration || buffer.duration - clip.sourceStart), 0, buffer.duration);
        } else if (offset >= buffer.duration) return;
        source.start(when, clamp(offset, 0, Math.max(0, buffer.duration - .001)));
        const available = clip.loop ? remaining : Math.min(remaining, Math.max(0, (buffer.duration - offset) / clip.speed));
        source.stop(when + available + .03);
        const entry = { source, gain, clip };
        this.audioSources.push(entry);
        this.audioClips.set(clip.id, entry);
        source.onended = () => {
          try { source.disconnect(); gain.disconnect(); } catch { /* Already disconnected. */ }
        };
      } catch (error) {
        this.callbacks.onWarning?.(`Áudio de “${clip.name}” indisponível: ${error.message}`);
      }
    }));
  }

  updateAudioGains(time) {
    if (!this.audioContext) return;
    for (const entry of this.audioSources) {
      const { clip, gain } = entry;
      const track = this.project.tracks[clip.track] || {};
      const active = time >= clip.start && time < clip.start + clip.duration;
      const value = active && !clip.muted && !track.muted ? this.clipGain(clip, time) : 0;
      gain.gain.setTargetAtTime(value, this.audioContext.currentTime, .015);
    }
  }

  stopAudioSources() {
    for (const entry of this.audioSources) {
      try { entry.source.stop(); } catch { /* Source may already have ended. */ }
      try { entry.source.disconnect(); entry.gain.disconnect(); } catch { /* Already disconnected. */ }
    }
    this.audioSources = [];
    this.audioClips.clear();
  }

  getExportAudioStream() {
    if (!this.audioContext) return null;
    if (!this.exportDestination) {
      this.exportDestination = this.audioContext.createMediaStreamDestination();
      this.masterGain.connect(this.exportDestination);
    }
    return this.exportDestination.stream;
  }

  async renderAt(time) {
    if (!this.project) return;
    if (this.rendering) {
      this.pendingRenderTime = time;
      return;
    }
    this.rendering = true;
    try {
      const ctx = this.ctx;
      const width = this.canvas.width;
      const height = this.canvas.height;
      ctx.save();
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.filter = 'none';
      ctx.fillStyle = this.project.background || '#10131c';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
      const visuals = this.activeClips(time).filter(clip => VISUAL_KINDS.has(clip.kind) && !this.project.tracks[clip.track]?.hidden);
      // Keep the outgoing adjacent scene under an incoming transition.
      for (const clip of [...visuals]) {
        const transitionDuration = Math.min(clip.duration / 2, clip.transition?.duration || .8);
        if (!clip.transition || clip.transition.type === 'none' || time > clip.start + transitionDuration) continue;
        const previous = this.project.clips.find(other => other.id !== clip.id && other.track === clip.track && other.kind === clip.kind && VISUAL_KINDS.has(other.kind) && Math.abs(other.start + other.duration - clip.start) < .03 && !this.project.tracks[other.track]?.hidden);
        if (previous && !visuals.some(item => item.id === previous.id)) visuals.push(previous);
      }
      visuals.sort((a, b) => (TRACK_ORDER[a.track] ?? 0) - (TRACK_ORDER[b.track] ?? 0) || a.start - b.start);
      // Video seeking and playback must be settled before the canvas is painted.
      await this.syncVideos(time, visuals);
      for (const clip of visuals) {
        const drawTime = clamp(time, clip.start, Math.max(clip.start, clip.start + clip.duration - .001));
        try {
          if (clip.kind === 'video' || clip.kind === 'image') await this.drawMediaClip(clip, drawTime);
          else if (clip.kind === 'text') this.drawTextClip(clip, drawTime);
          else if (clip.kind === 'shape') this.drawShapeClip(clip, drawTime);
          else if (clip.kind === 'sticker') this.drawStickerClip(clip, drawTime);
        } catch (error) {
          console.warn(`Falha ao renderizar ${clip.name}:`, error);
        }
      }
      if (this.playing) this.updateAudioGains(time);
      this.lastFrameTime = time;
      this.callbacks.onFrame?.(time, this.canvas);
    } finally {
      this.rendering = false;
    }
    if (this.pendingRenderTime != null) {
      const pending = this.pendingRenderTime;
      this.pendingRenderTime = null;
      await this.renderAt(pending);
    }
  }

  transitionState(clip, time) {
    const local = Math.max(0, time - clip.start);
    const transition = clip.transition || { type: 'none' };
    const duration = Math.min(clip.duration / 2, transition.duration || .8);
    const raw = transition.type === 'none' || duration <= 0 ? 1 : clamp(local / duration, 0, 1);
    const progress = transition.direction === 'reverse' ? 1 - easeInOut(raw) : easeInOut(raw);
    return { type: transition.type, raw, progress, intensity: transition.intensity ?? 1, local };
  }

  applyVisualAnimation(ctx, clip, time, width, height) {
    const state = this.transitionState(clip, time);
    const p = state.progress;
    const strength = state.intensity;
    let alpha = clip.opacity ?? 1;
    let offsetX = 0;
    let offsetY = 0;
    let scale = 1;
    let rotation = 0;
    if (state.type === 'dissolve' || state.type === 'fade' || state.type === 'fadeout' || state.type === 'overlap') alpha *= state.type === 'fadeout' ? state.raw : state.raw;
    if (state.type === 'slide-left') offsetX = -(1 - p) * width * strength;
    if (state.type === 'slide-right') offsetX = (1 - p) * width * strength;
    if (state.type === 'zoom') scale = .55 + .45 * p;
    if (state.type === 'spin') { rotation = (1 - p) * Math.PI * 2 * strength; scale = .5 + .5 * p; }
    if (state.type === 'curtain') scale = Math.max(.001, p);
    if (state.type === 'reveal' || state.type === 'circle' || state.type === 'mosaic') {
      ctx.save();
      ctx.beginPath();
      if (state.type === 'circle') ctx.arc(width / 2, height / 2, Math.max(width, height) * .75 * Math.max(.001, p), 0, Math.PI * 2);
      else if (state.type === 'mosaic') {
        const cells = 6;
        const cellW = width / cells;
        const cellH = height / cells;
        for (let y = 0; y < cells; y++) for (let x = 0; x < cells; x++) {
          const delay = (x + y) / (cells * 2) * .45;
          const cellP = clamp((state.raw - delay) / .55, 0, 1);
          ctx.rect(x * cellW + cellW * (1 - cellP) / 2, y * cellH + cellH * (1 - cellP) / 2, cellW * cellP, cellH * cellP);
        }
      } else ctx.rect(0, 0, width * Math.max(.001, p), height);
      ctx.clip();
    }
    const local = state.local;
    const entranceDuration = Math.min(.8, clip.duration / 3);
    const entrance = clamp(local / Math.max(.01, entranceDuration), 0, 1);
    if (clip.animation && clip.animation !== 'none' && clip.kind !== 'text') {
      if (clip.animation === 'fade') alpha *= entrance;
      if (clip.animation === 'slide-up') offsetY += (1 - easeOut(entrance)) * height * .2;
      if (clip.animation === 'slide-left') offsetX += (1 - easeOut(entrance)) * width * .2;
      if (clip.animation === 'zoom') scale *= .7 + .3 * easeOut(entrance);
    }
    const remaining = clip.start + clip.duration - time;
    const outDuration = Math.min(clip.outDuration || .6, clip.duration / 3);
    const exit = clamp(remaining / Math.max(.01, outDuration), 0, 1);
    if (clip.outAnimation === 'fade') alpha *= exit;
    if (clip.outAnimation === 'slide-up') offsetY -= (1 - exit) * height * .2;
    if (clip.outAnimation === 'zoom') scale *= .7 + .3 * exit;
    return { alpha: clamp(alpha, 0, 1), offsetX, offsetY, scale, rotation, clipped: ['reveal', 'circle', 'mosaic'].includes(state.type) };
  }

  effectFilter(clip) {
    const effect = EFFECTS.find(item => item.id === clip.effect);
    const intensity = clip.effectIntensity ?? 1;
    const base = `brightness(${clip.brightness ?? 1}) contrast(${clip.contrast ?? 1}) saturate(${clip.saturation ?? 1})`;
    if (!effect || effect.id === 'none') return base;
    if (effect.id === 'blur') return `${base} blur(${Math.round(8 * intensity)}px)`;
    if (effect.id === 'grayscale') return `${base} grayscale(${intensity})`;
    if (effect.id === 'sepia') return `${base} sepia(${.9 * intensity})`;
    if (effect.id === 'vintage') return `${base} sepia(${.45 * intensity}) contrast(${1 - .1 * intensity}) saturate(${1 - .25 * intensity})`;
    if (effect.id === 'sharpen') return `${base} contrast(${1 + .18 * intensity}) saturate(${1 + .08 * intensity})`;
    if (effect.id === 'oldfilm') return `${base} sepia(${.55 * intensity}) contrast(${1 + .15 * intensity})`;
    if (effect.id === 'cinematic') return `${base} contrast(${1 + .18 * intensity}) saturate(${1 - .18 * intensity})`;
    if (effect.id === 'glow' || effect.id === 'light') return `${base} brightness(${1 + .12 * intensity}) saturate(${1 + .15 * intensity})`;
    if (effect.id === 'glitch') return `${base} contrast(${1 + .25 * intensity}) saturate(${1 + .5 * intensity})`;
    return `${base} ${effect.filter === 'none' ? '' : effect.filter}`;
  }

  async drawMediaClip(clip, time) {
    let source;
    let sourceWidth;
    let sourceHeight;
    if (clip.kind === 'video') {
      const node = await this.ensureVideoNode(clip);
      if (!node?.ready) return;
      source = node.element;
      sourceWidth = source.videoWidth;
      sourceHeight = source.videoHeight;
    } else {
      source = await this.media.ensureElement(clip.mediaId);
      sourceWidth = source.naturalWidth;
      sourceHeight = source.naturalHeight;
    }
    if (!sourceWidth || !sourceHeight) return;
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const animation = this.applyVisualAnimation(ctx, clip, time, width, height);
    ctx.save();
    ctx.globalAlpha = animation.alpha;
    ctx.filter = this.effectFilter(clip);
    const localProgress = clamp((time - clip.start) / clip.duration, 0, 1);
    let kenScale = 1;
    let kenX = 0;
    let kenY = 0;
    if (clip.kenBurns === 'zoom-in') kenScale = 1 + localProgress * .16;
    if (clip.kenBurns === 'zoom-out') kenScale = 1.16 - localProgress * .16;
    if (clip.kenBurns === 'pan-left') { kenScale = 1.12; kenX = (localProgress - .5) * width * .09; }
    if (clip.kenBurns === 'pan-right') { kenScale = 1.12; kenX = (.5 - localProgress) * width * .09; }
    if (clip.kenBurns === 'pan-up') { kenScale = 1.12; kenY = (localProgress - .5) * height * .09; }
    if (clip.kenBurns === 'pan-down') { kenScale = 1.12; kenY = (.5 - localProgress) * height * .09; }
    const fitScale = clip.fit === 'stretch' ? 1 : clip.fit === 'contain' ? Math.min(width / sourceWidth, height / sourceHeight) : Math.max(width / sourceWidth, height / sourceHeight);
    const drawWidth = clip.fit === 'stretch' ? width : sourceWidth * fitScale;
    const drawHeight = clip.fit === 'stretch' ? height : sourceHeight * fitScale;
    const centerX = width * (clip.x ?? .5) + animation.offsetX + kenX;
    const centerY = height * (clip.y ?? .5) + animation.offsetY + kenY;
    ctx.translate(centerX, centerY);
    ctx.rotate((clip.rotation || 0) * Math.PI / 180 + animation.rotation);
    const totalScale = (clip.scale || 1) * kenScale * animation.scale;
    ctx.scale(totalScale * (clip.flipH ? -1 : 1), totalScale * (clip.flipV ? -1 : 1));
    if (clip.effect === 'pixelate') {
      const factor = Math.max(2, Math.round(4 + (clip.effectIntensity ?? 1) * 24));
      const temp = document.createElement('canvas');
      temp.width = Math.max(2, Math.round(drawWidth / factor));
      temp.height = Math.max(2, Math.round(drawHeight / factor));
      const tempCtx = temp.getContext('2d');
      tempCtx.drawImage(source, 0, 0, temp.width, temp.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(temp, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    } else if (clip.effect === 'glitch') {
      const intensity = clip.effectIntensity ?? 1;
      const shift = Math.sin(time * 37) * 12 * intensity;
      ctx.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = animation.alpha * .28 * intensity;
      ctx.drawImage(source, -drawWidth / 2 + shift, -drawHeight / 2, drawWidth, drawHeight);
      ctx.globalCompositeOperation = 'source-over';
      const slices = 5;
      for (let i = 0; i < slices; i++) {
        const sy = hash(Math.floor(time * 12) + i) * sourceHeight;
        const sh = Math.max(2, sourceHeight / 40);
        const dx = (hash(i + Math.floor(time * 18)) - .5) * 35 * intensity;
        ctx.drawImage(source, 0, sy, sourceWidth, sh, -drawWidth / 2 + dx, -drawHeight / 2 + sy / sourceHeight * drawHeight, drawWidth, sh / sourceHeight * drawHeight);
      }
    } else ctx.drawImage(source, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    ctx.filter = 'none';
    if (clip.borderWidth > 0) {
      ctx.strokeStyle = clip.borderColor || '#ffffff';
      ctx.lineWidth = clip.borderWidth * height / 720 / totalScale;
      ctx.strokeRect(-drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);
    }
    ctx.restore();
    if (animation.clipped) ctx.restore();
    this.drawEffectOverlay(clip, time);
  }

  drawEffectOverlay(clip, time) {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const intensity = clip.effectIntensity ?? 1;
    if (clip.temperature) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = Math.abs(clip.temperature) * .35;
      ctx.fillStyle = clip.temperature > 0 ? '#ff8a38' : '#3988ff';
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
    if (clip.effect === 'vignette') {
      ctx.save();
      const gradient = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * .2, width / 2, height / 2, Math.max(width, height) * .7);
      gradient.addColorStop(0, 'rgba(0,0,0,0)');
      gradient.addColorStop(1, `rgba(0,0,0,${.75 * intensity})`);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
    if (clip.effect === 'glow' || clip.effect === 'light') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const x = width * (.25 + .5 * (Math.sin(time * .35) + 1) / 2);
      const gradient = ctx.createRadialGradient(x, height * .25, 0, x, height * .25, width * .5);
      gradient.addColorStop(0, `rgba(255,225,175,${.2 * intensity})`);
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
    if (clip.effect === 'oldfilm') {
      ctx.save();
      ctx.globalAlpha = .12 * intensity;
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 90; i++) {
        const x = hash(i + Math.floor(time * 24) * 97) * width;
        const y = hash(i * 3 + Math.floor(time * 24) * 31) * height;
        ctx.fillRect(x, y, 1 + hash(i) * 2, 1 + hash(i + 9) * 2);
      }
      const scratchX = hash(Math.floor(time * 8)) * width;
      ctx.fillRect(scratchX, 0, 1, height);
      ctx.restore();
    }
    if (clip.effect === 'particles') {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      for (let i = 0; i < 45; i++) {
        const x = hash(i * 17) * width;
        const y = (hash(i * 29) * height + time * (10 + hash(i) * 25)) % height;
        const radius = (1 + hash(i * 7) * 4) * height / 720;
        ctx.globalAlpha = (.15 + hash(i) * .45) * intensity;
        ctx.fillStyle = i % 3 ? '#ffffff' : '#8ab7ff';
        ctx.beginPath();
        ctx.arc(x, y, radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  textAnimation(clip, time) {
    const local = Math.max(0, time - clip.start);
    const duration = Math.min(.8, clip.duration / 3);
    const progress = easeOut(clamp(local / Math.max(.01, duration), 0, 1));
    let alpha = clip.opacity ?? 1;
    let x = 0;
    let y = 0;
    let scale = 1;
    let text = clip.text || '';
    if (clip.animation === 'fade') alpha *= progress;
    if (clip.animation === 'slide-up') y = (1 - progress) * this.canvas.height * .15;
    if (clip.animation === 'slide-left') x = (1 - progress) * this.canvas.width * .18;
    if (clip.animation === 'zoom') scale = .65 + .35 * progress;
    if (clip.animation === 'bounce') scale = progress < .7 ? .5 + progress / .7 * .6 : 1.1 - (progress - .7) / .3 * .1;
    if (clip.animation === 'typewriter') text = text.slice(0, Math.ceil(text.length * clamp(local / Math.min(2, clip.duration / 2), 0, 1)));
    if (clip.animation === 'credits') y = (1 - local / clip.duration) * this.canvas.height * .8;
    const remaining = clip.start + clip.duration - time;
    const exit = clamp(remaining / Math.max(.01, clip.outDuration || .6), 0, 1);
    if (clip.outAnimation === 'fade') alpha *= exit;
    if (clip.outAnimation === 'slide-up') y -= (1 - exit) * this.canvas.height * .15;
    if (clip.outAnimation === 'zoom') scale *= .7 + .3 * exit;
    return { alpha, x, y, scale, text };
  }

  wrapText(ctx, text, maxWidth) {
    const output = [];
    for (const rawLine of String(text).split('\n')) {
      if (!rawLine) { output.push(''); continue; }
      const words = rawLine.split(/\s+/);
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && line) { output.push(line); line = word; }
        else line = test;
      }
      output.push(line);
    }
    return output;
  }

  drawTextClip(clip, time) {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const animation = this.textAnimation(clip, time);
    const fontSize = (clip.fontSize || 48) * height / 720;
    const fontFamily = clip.fontFamily || 'Inter';
    const fontStyle = clip.fontStyle || 'normal';
    const fontWeight = clip.fontWeight || 600;
    ctx.save();
    ctx.globalAlpha = animation.alpha;
    ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px "${fontFamily}", sans-serif`;
    ctx.textAlign = clip.align || 'center';
    ctx.textBaseline = 'middle';
    const maxWidth = width * (clip.maxWidth || .82);
    const lines = this.wrapText(ctx, animation.text, maxWidth);
    const lineHeight = fontSize * (clip.lineHeight || 1.25);
    const textHeight = Math.max(lineHeight, lines.length * lineHeight);
    const widest = Math.max(...lines.map(line => ctx.measureText(line).width), 1);
    const padding = (clip.padding || 0) * height / 720;
    let boxX = width * (clip.x ?? .5) + animation.x;
    const boxY = height * (clip.y ?? .5) + animation.y;
    if (clip.align === 'left') boxX -= widest / 2;
    if (clip.align === 'right') boxX += widest / 2;
    ctx.translate(boxX, boxY);
    ctx.scale(animation.scale, animation.scale);
    if (clip.background && clip.background !== 'transparent' && (clip.backgroundOpacity ?? 1) > 0) {
      ctx.save();
      ctx.globalAlpha = animation.alpha * (clip.backgroundOpacity ?? 1);
      ctx.fillStyle = clip.background;
      const rectW = widest + padding * 2;
      const rectH = textHeight + padding * 1.5;
      roundedRect(ctx, -rectW / 2, -rectH / 2, rectW, rectH, clip.bubble ? fontSize * .45 : 4 * height / 720);
      ctx.fill();
      if (clip.bubble) {
        ctx.beginPath();
        ctx.moveTo(-fontSize * .2, rectH / 2 - 1);
        ctx.lineTo(fontSize * .15, rectH / 2 - 1);
        ctx.lineTo(-fontSize * .05, rectH / 2 + fontSize * .35);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
    if (clip.shadow) {
      ctx.shadowColor = `rgba(0,0,0,${clip.shadowOpacity ?? .65})`;
      ctx.shadowBlur = (clip.shadowBlur || 8) * height / 720;
      ctx.shadowOffsetY = 2 * height / 720;
    }
    lines.forEach((line, index) => {
      const y = (index - (lines.length - 1) / 2) * lineHeight;
      if (clip.strokeWidth > 0) {
        ctx.strokeStyle = clip.strokeColor || '#000000';
        ctx.lineWidth = clip.strokeWidth * height / 720;
        ctx.lineJoin = 'round';
        ctx.strokeText(line, 0, y);
      }
      ctx.fillStyle = clip.color || '#ffffff';
      ctx.fillText(line, 0, y);
    });
    ctx.restore();
  }

  drawShapeClip(clip, time) {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const animation = this.applyVisualAnimation(ctx, clip, time, width, height);
    const base = Math.min(width, height) * .35;
    ctx.save();
    ctx.translate(width * (clip.x ?? .5) + animation.offsetX, height * (clip.y ?? .5) + animation.offsetY);
    ctx.rotate((clip.rotation || 0) * Math.PI / 180 + animation.rotation);
    ctx.scale((clip.scale || 1) * animation.scale * (clip.flipH ? -1 : 1), (clip.scale || 1) * animation.scale * (clip.flipV ? -1 : 1));
    ctx.globalAlpha = animation.alpha;
    ctx.fillStyle = clip.color || '#4d8dff';
    ctx.strokeStyle = clip.color || '#4d8dff';
    const shape = clip.shape || 'rectangle';
    if (shape === 'gradient') {
      const gradient = ctx.createLinearGradient(-width / 2, -height / 2, width / 2, height / 2);
      gradient.addColorStop(0, clip.color || '#4d8dff');
      gradient.addColorStop(1, clip.color2 || '#b45de5');
      ctx.fillStyle = gradient;
      ctx.fillRect(-width / 2, -height / 2, width, height);
    } else if (shape === 'circle') {
      ctx.beginPath(); ctx.arc(0, 0, base / 2, 0, Math.PI * 2); ctx.fill();
    } else if (shape === 'star') {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const radius = i % 2 ? base * .22 : base * .5;
        const angle = -Math.PI / 2 + i * Math.PI / 5;
        const x = Math.cos(angle) * radius;
        const y = Math.sin(angle) * radius;
        if (!i) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath(); ctx.fill();
    } else if (shape === 'frame') {
      ctx.lineWidth = Math.max(2, base * .035); ctx.strokeRect(-base * .75, -base * .5, base * 1.5, base);
    } else if (shape === 'line') {
      ctx.lineWidth = Math.max(2, base * .025); ctx.beginPath(); ctx.moveTo(-base, 0); ctx.lineTo(base, 0); ctx.stroke();
    } else ctx.fillRect(-base * .65, -base * .4, base * 1.3, base * .8);
    ctx.restore();
    if (animation.clipped) ctx.restore();
  }

  drawStickerClip(clip, time) {
    const ctx = this.ctx;
    const width = this.canvas.width;
    const height = this.canvas.height;
    const animation = this.textAnimation(clip, time);
    const size = (clip.fontSize || 110) * height / 720;
    ctx.save();
    ctx.globalAlpha = animation.alpha;
    ctx.translate(width * (clip.x ?? .5) + animation.x, height * (clip.y ?? .5) + animation.y);
    ctx.rotate((clip.rotation || 0) * Math.PI / 180);
    ctx.scale((clip.scale || 1) * animation.scale, (clip.scale || 1) * animation.scale);
    ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(clip.text || '⭐', 0, 0);
    ctx.restore();
  }

  destroy() {
    this.pause();
    for (const node of this.videoNodes.values()) {
      node.element.pause();
      node.element.removeAttribute('src');
      node.element.load();
    }
    this.videoNodes.clear();
    try { this.masterGain?.disconnect(); this.exportDestination?.disconnect(); } catch { /* No-op. */ }
    this.audioContext?.close();
  }
}
