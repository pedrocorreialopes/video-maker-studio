// ============================================================
// Video Maker Studio – motor de áudio (Web Audio API)
// Reprodução, mixagem, envelope de volume, fades, loop e ondas
// ============================================================
import { clamp } from './utils.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.clipBus = null;      // músicas / narração / efeitos sonoros
    this.elementBus = null;   // áudio dos elementos <video>
    this.buffers = new Map(); // mediaId -> { buffer, promise }
    this.active = [];         // fontes agendadas
    this.masterVolume = 1;
    this.exportDest = null;
    this.exportGain = null;
    this._elementNodes = new WeakMap();
  }

  /** Cria (ou retoma) o AudioContext. Deve ser chamado após um gesto do usuário. */
  async ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
      this.clipBus = this.ctx.createGain();
      this.clipBus.connect(this.masterGain);
      this.elementBus = this.ctx.createGain();
      this.elementBus.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      try { await this.ctx.resume(); } catch { /* ignore */ }
    }
    return this.ctx;
  }

  setMasterVolume(v) {
    this.masterVolume = clamp(v, 0, 1);
    if (this.masterGain) this.masterGain.gain.setTargetAtTime(this.masterVolume, this.ctx.currentTime, 0.01);
  }

  /** Roteia o áudio de um elemento <video> para o barramento de pré-visualização */
  connectElement(el) {
    if (!this.ctx) return null;
    let node = this._elementNodes.get(el);
    if (!node) {
      try {
        node = this.ctx.createMediaElementSource(el);
      } catch { return null; }
      this._elementNodes.set(el, node);
    }
    try { node.disconnect(); } catch { /* ignore */ }
    node.connect(this.elementBus);
    return node;
  }

  /** Decodifica (com cache) o áudio de uma mídia. Retorna AudioBuffer ou null. */
  async loadBuffer(mediaId, blob) {
    if (this.buffers.has(mediaId)) return this.buffers.get(mediaId);
    if (!blob) return null;
    const ctx = await this.ensure();
    if (!ctx) return null;
    const entry = { buffer: null, promise: null };
    this.buffers.set(mediaId, entry);
    entry.promise = (async () => {
      try {
        const data = await blob.arrayBuffer();
        const buf = await ctx.decodeAudioData(data);
        entry.buffer = buf;
        return buf;
      } catch (err) {
        console.warn('[áudio] Falha ao decodificar mídia', mediaId, err);
        return null;
      }
    })();
    return entry.promise;
  }

  getBuffer(mediaId) {
    const e = this.buffers.get(mediaId);
    return e ? e.buffer : null;
  }

  /** Retorna picos normalizados (0..1) para desenhar a forma de onda */
  getPeaks(mediaId, count = 400) {
    const buf = this.getBuffer(mediaId);
    if (!buf) return null;
    const ch = buf.getChannelData(0);
    const ch2 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : null;
    const block = Math.max(1, Math.floor(ch.length / count));
    const peaks = new Float32Array(count);
    let max = 0.0001;
    for (let i = 0; i < count; i++) {
      let peak = 0;
      const start = i * block;
      const end = Math.min(ch.length, start + block);
      const step = Math.max(1, Math.floor((end - start) / 200));
      for (let j = start; j < end; j += step) {
        const v = Math.max(Math.abs(ch[j]), ch2 ? Math.abs(ch2[j]) : 0);
        if (v > peak) peak = v;
      }
      peaks[i] = peak;
      if (peak > max) max = peak;
    }
    for (let i = 0; i < count; i++) peaks[i] = Math.min(1, peaks[i] / max);
    return peaks;
  }

  /** Para todas as fontes de buffer agendadas */
  stopAll() {
    for (const s of this.active) {
      try { s.stop(); } catch { /* já parada */ }
      try { s.disconnect(); } catch { /* ignore */ }
    }
    this.active = [];
  }

  /**
   * Agenda os clipes de áudio (faixas music/voice/sfx) a partir do tempo `t0` da timeline.
   * destination: AudioNode (barramento de pré-visualização ou de exportação).
   */
  scheduleClips(clips, t0, destination, whenOffset = 0.06, mediaGetter = null) {
    const ctx = this.ctx;
    if (!ctx) return;
    const dest = destination || this.clipBus;
    const now = ctx.currentTime + whenOffset;
    for (const clip of clips) {
      const buffer = this.getBuffer(clip.mediaId) || (mediaGetter ? mediaGetter(clip.mediaId) : null);
      if (!buffer) continue;
      const end = clip.start + clip.duration;
      if (end <= t0 + 0.01) continue;
      const speed = clamp(clip.speed || 1, 0.1, 8);
      const vol = clip.volume ?? 1;
      const sourceStart = Math.max(clip.start, t0); // tempo da timeline em que a reprodução começa
      const when = now + Math.max(0, sourceStart - t0);
      const elapsed = sourceStart - clip.start; // já decorrido dentro do clipe
      let offset = clip.inPoint + elapsed * speed;
      const clipEndTimeline = clip.start + clip.duration;
      const playTimeline = clipEndTimeline - sourceStart;
      if (playTimeline <= 0) continue;

      if (clip.loop) {
        let remaining = playTimeline * speed; // tempo de buffer necessário
        let bufPos = clip.inPoint + elapsed * speed;
        let tPos = 0; // tempo relativo ao início da reprodução
        const dur = buffer.duration;
        let guard = 0;
        while (remaining > 0.01 && guard < 200) {
          guard++;
          bufPos = bufPos % dur;
          const avail = dur - bufPos;
          const chunk = Math.min(remaining, avail);
          this._scheduleSource({ buffer, when: when + tPos / speed, offset: bufPos, timelineDur: chunk / speed, speed, vol, clip, sourceStart, dest });
          remaining -= chunk;
          tPos += chunk / speed;
          bufPos = 0;
        }
      } else {
        if (offset >= buffer.duration) continue;
        this._scheduleSource({ buffer, when, offset, timelineDur: playTimeline, speed, vol, clip, sourceStart, dest });
      }
    }
  }

  _scheduleSource({ buffer, when, offset, timelineDur, speed, vol, clip, sourceStart, dest }) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = speed;
    const gain = ctx.createGain();
    src.connect(gain).connect(dest);

    // envelope: volume base × fade-in × fade-out × silenciamentos
    const fadeIn = Math.max(0, clip.fadeIn || 0);
    const fadeOut = Math.max(0, clip.fadeOut || 0);
    const clipDur = clip.duration;
    const s = sourceStart - clip.start; // posição dentro do clipe
    const e = s + timelineDur;
    const g0 = Math.max(0, vol);
    const mutes = (clip.mutes || []).filter((m) => m.e > s && m.s < e).sort((a, b) => a.s - b.s);
    const inMute = (pos) => mutes.some((m) => pos >= m.s - 0.001 && pos < m.e - 0.001);
    const envAt = (pos) => {
      if (inMute(pos)) return 0;
      let g = g0;
      if (fadeIn > 0 && pos < fadeIn) g *= Math.max(0, pos / fadeIn);
      if (fadeOut > 0 && pos > clipDur - fadeOut) g *= Math.max(0, (clipDur - pos) / fadeOut);
      return g;
    };
    // pontos de quebra do envelope (posições dentro do clipe)
    const pts = new Set([s, e]);
    if (fadeIn > s && fadeIn < e) pts.add(fadeIn);
    if (clipDur - fadeOut > s && clipDur - fadeOut < e) pts.add(clipDur - fadeOut);
    for (const m of mutes) {
      if (m.s > s && m.s < e) pts.add(m.s);
      if (m.e > s && m.e < e) pts.add(m.e);
      if (m.s <= s) pts.add(s + 0.001);
    }
    const sorted = Array.from(pts).sort((a, b) => a - b);
    const at = (pos) => when + Math.max(0, pos - s) / speed;
    gain.gain.setValueAtTime(envAt(s), at(s));
    for (const pos of sorted) {
      if (pos <= s) continue;
      gain.gain.linearRampToValueAtTime(envAt(pos), at(pos));
    }
    // término em zero (evita cliques)
    const endAt = at(e);
    gain.gain.setValueAtTime(envAt(e - 0.001), Math.max(at(s), endAt - 0.01));
    gain.gain.linearRampToValueAtTime(0, endAt);
    src.start(at(s), Math.max(0, offset));
    src.stop(endAt + 0.03);
    this.active.push(src);
    src.onended = () => {
      const i = this.active.indexOf(src);
      if (i >= 0) this.active.splice(i, 1);
      try { gain.disconnect(); } catch { /* ignore */ }
    };
  }

  /** Cria um destino de stream para exportação e redireciona os barramentos */
  createExportDestination() {
    const ctx = this.ctx;
    if (!ctx) return null;
    this.exportDest = ctx.createMediaStreamDestination();
    this.exportGain = ctx.createGain();
    this.clipBus.disconnect();
    this.clipBus.connect(this.exportGain);
    this.elementBus.disconnect();
    this.elementBus.connect(this.exportGain);
    this.exportGain.connect(this.exportDest);
    return this.exportDest.stream;
  }

  /** Cria um destino alternativo (stream) sem desconectar a pré-visualização */
  createMonitorAndStream({ includePreview = true } = {}) {
    const ctx = this.ctx;
    if (!ctx) return null;
    this.exportDest = ctx.createMediaStreamDestination();
    this.exportGain = ctx.createGain();
    this.clipBus.disconnect();
    this.elementBus.disconnect();
    this.clipBus.connect(this.exportGain);
    this.elementBus.connect(this.exportGain);
    this.exportGain.connect(this.exportDest);
    if (includePreview) {
      this.clipBus.connect(this.masterGain);
      this.elementBus.connect(this.masterGain);
    }
    return this.exportDest.stream;
  }

  /** Restaura o roteamento de pré-visualização após exportação */
  endExportRouting() {
    if (!this.ctx) return;
    try { this.clipBus.disconnect(); } catch { /* ignore */ }
    try { this.elementBus.disconnect(); } catch { /* ignore */ }
    try { this.exportGain?.disconnect(); } catch { /* ignore */ }
    this.clipBus.connect(this.masterGain);
    this.elementBus.connect(this.masterGain);
    this.exportDest = null;
    this.exportGain = null;
  }
}

export const audioEngine = new AudioEngine();
