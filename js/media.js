import { uid, mediaKind, formatBytes, canvasToBlob, clamp } from './utils.js';

function once(target, event, timeout = 20000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { cleanup(); reject(new Error('Tempo esgotado ao ler o arquivo.')); }, timeout);
    const onSuccess = () => { cleanup(); resolve(); };
    const onError = () => { cleanup(); reject(new Error('O navegador não conseguiu decodificar este arquivo.')); };
    const cleanup = () => { clearTimeout(timer); target.removeEventListener(event, onSuccess); target.removeEventListener('error', onError); };
    target.addEventListener(event, onSuccess, { once: true });
    target.addEventListener('error', onError, { once: true });
  });
}

function makeWaveform(buffer, points = 180) {
  if (!buffer?.length) return [];
  const channel = buffer.getChannelData(0);
  const block = Math.max(1, Math.floor(channel.length / points));
  const peaks = [];
  for (let i = 0; i < points; i++) {
    const start = i * block;
    let peak = 0;
    const step = Math.max(1, Math.floor(block / 120));
    for (let j = 0; j < block && start + j < channel.length; j += step) peak = Math.max(peak, Math.abs(channel[start + j]));
    peaks.push(Math.round(peak * 1000) / 1000);
  }
  return peaks;
}

async function thumbnailFromSource(source, width, height, kind = 'image', waveform = []) {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#10141c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (source && width && height) {
    const scale = Math.max(canvas.width / width, canvas.height / height);
    const w = width * scale;
    const h = height * scale;
    ctx.drawImage(source, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  } else {
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
    gradient.addColorStop(0, '#172235');
    gradient.addColorStop(1, '#251c32');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = kind === 'audio' ? '#e5a958' : '#6b9ff4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const data = waveform.length ? waveform : Array.from({ length: 90 }, (_, i) => .15 + Math.abs(Math.sin(i * .43)) * .55);
    data.forEach((peak, i) => {
      const x = i / Math.max(1, data.length - 1) * canvas.width;
      const half = Math.max(1, peak * 62);
      ctx.moveTo(x, canvas.height / 2 - half);
      ctx.lineTo(x, canvas.height / 2 + half);
    });
    ctx.stroke();
  }
  return canvasToBlob(canvas, 'image/jpeg', .78);
}

export class MediaManager {
  constructor(storage) {
    this.storage = storage;
    this.resources = new Map();
    this.audioContext = null;
  }

  setAudioContext(context) {
    this.audioContext = context;
  }

  async importFiles(files, { onProgress } = {}) {
    const results = [];
    const list = [...files];
    for (let index = 0; index < list.length; index++) {
      const file = list[index];
      onProgress?.(index, list.length, file.name);
      try {
        const media = await this.importFile(file);
        results.push({ status: 'fulfilled', value: media });
      } catch (error) {
        results.push({ status: 'rejected', reason: new Error(`${file.name}: ${error.message}`) });
      }
      onProgress?.(index + 1, list.length, file.name);
    }
    return results;
  }

  async importFile(file, existing = null) {
    if (!(file instanceof Blob)) throw new Error('Arquivo inválido.');
    const kind = existing?.kind || mediaKind(file);
    if (!kind) throw new Error('Formato não reconhecido. Use vídeo, imagem ou áudio compatível.');
    if (file.size > 2 * 1024 ** 3) throw new Error('O arquivo excede 2 GB, limite seguro para processamento local neste navegador.');
    const url = URL.createObjectURL(file);
    try {
      let metadata;
      let thumbnailBlob;
      if (kind === 'video') {
        const video = document.createElement('video');
        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.src = url;
        const loaded = once(video, 'loadedmetadata', 25000);
        video.load();
        await loaded;
        if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error('Duração inválida ou formato de vídeo não suportado.');
        const duration = video.duration;
        try {
          video.currentTime = Math.min(.15, duration / 4);
          await once(video, 'seeked', 10000);
        } catch { /* Metadata remains usable even when thumbnail seeking fails. */ }
        thumbnailBlob = await thumbnailFromSource(video.readyState >= 2 ? video : null, video.videoWidth, video.videoHeight, 'video');
        metadata = { duration, width: video.videoWidth, height: video.videoHeight };
        video.removeAttribute('src');
        video.load();
      } else if (kind === 'image') {
        const image = new Image();
        image.src = url;
        const loaded = once(image, 'load', 20000);
        await loaded;
        if (image.decode) await image.decode();
        thumbnailBlob = await thumbnailFromSource(image, image.naturalWidth, image.naturalHeight);
        metadata = { duration: 5, width: image.naturalWidth, height: image.naturalHeight };
      } else {
        if (!this.audioContext) throw new Error('O mecanismo de áudio ainda não está disponível.');
        const arrayBuffer = await file.arrayBuffer();
        let audioBuffer;
        try { audioBuffer = await this.audioContext.decodeAudioData(arrayBuffer.slice(0)); }
        catch { throw new Error('Codec de áudio não suportado pelo navegador.'); }
        const waveform = makeWaveform(audioBuffer);
        thumbnailBlob = await thumbnailFromSource(null, 0, 0, 'audio', waveform);
        metadata = { duration: audioBuffer.duration, width: 0, height: 0, waveform };
      }
      const media = {
        ...(existing || {}),
        id: existing?.id || uid('media'),
        name: existing?.name || file.name || `Mídia ${Date.now()}`,
        type: file.type || existing?.type || 'application/octet-stream',
        kind,
        size: file.size,
        createdAt: existing?.createdAt || new Date().toISOString(),
        ...metadata,
        missing: false
      };
      await this.storage.saveMedia(media, file, thumbnailBlob);
      this.resources.set(media.id, { metadata: media, blob: file, url, thumbnailUrl: URL.createObjectURL(thumbnailBlob), audioBuffer: null, element: null });
      return media;
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }

  async attachProject(project) {
    const ids = (project.media || []).map(item => item.id);
    const records = await this.storage.getMediaMany(ids);
    const next = new Map();
    for (const media of project.media || []) {
      const old = this.resources.get(media.id);
      const record = records.get(media.id);
      if (record?.blob) {
        const sameBlob = old?.blob === record.blob;
        next.set(media.id, {
          metadata: media,
          blob: record.blob,
          url: sameBlob ? old.url : URL.createObjectURL(record.blob),
          thumbnailUrl: record.thumbnailBlob ? (old?.thumbnailUrl || URL.createObjectURL(record.thumbnailBlob)) : old?.thumbnailUrl || null,
          audioBuffer: sameBlob ? old.audioBuffer : null,
          element: sameBlob ? old.element : null
        });
        media.missing = false;
      } else {
        next.set(media.id, old || { metadata: media, blob: null, url: null, thumbnailUrl: null, missing: true });
        media.missing = true;
      }
    }
    for (const [id, resource] of this.resources) {
      if (!next.has(id)) {
        resource.element?.pause?.();
        if (resource.url) URL.revokeObjectURL(resource.url);
        if (resource.thumbnailUrl) URL.revokeObjectURL(resource.thumbnailUrl);
      } else if (next.get(id).url !== resource.url && resource.url) URL.revokeObjectURL(resource.url);
    }
    this.resources = next;
    return next;
  }

  get(id) { return this.resources.get(id); }
  metadata(id) { return this.resources.get(id)?.metadata; }
  url(id) { return this.resources.get(id)?.url; }
  thumbnail(id) { return this.resources.get(id)?.thumbnailUrl || this.resources.get(id)?.url; }

  async ensureElement(id) {
    const resource = this.resources.get(id);
    if (!resource?.blob) throw new Error(`O arquivo “${resource?.metadata?.name || id}” não está disponível. Religue-o na biblioteca.`);
    if (resource.element) return resource.element;
    const kind = resource.metadata.kind;
    if (kind === 'image') {
      const image = new Image();
      image.src = resource.url;
      const loaded = once(image, 'load');
      await loaded;
      if (image.decode) await image.decode();
      resource.element = image;
    } else if (kind === 'video') {
      const video = document.createElement('video');
      video.src = resource.url;
      video.preload = 'auto';
      video.playsInline = true;
      video.crossOrigin = 'anonymous';
      video.muted = false;
      video.volume = 1;
      const loaded = once(video, 'loadeddata');
      video.load();
      await loaded;
      resource.element = video;
    }
    return resource.element;
  }

  async ensureAudio(id) {
    const resource = this.resources.get(id);
    if (!resource?.blob) throw new Error(`O arquivo “${resource?.metadata?.name || id}” não está disponível.`);
    if (resource.audioBuffer) return resource.audioBuffer;
    if (!this.audioContext) throw new Error('AudioContext não inicializado.');
    const buffer = await resource.blob.arrayBuffer();
    resource.audioBuffer = await this.audioContext.decodeAudioData(buffer);
    if (!resource.metadata.waveform?.length) resource.metadata.waveform = makeWaveform(resource.audioBuffer);
    return resource.audioBuffer;
  }

  async remove(id) {
    const resource = this.resources.get(id);
    resource?.element?.pause?.();
    if (resource?.url) URL.revokeObjectURL(resource.url);
    if (resource?.thumbnailUrl) URL.revokeObjectURL(resource.thumbnailUrl);
    this.resources.delete(id);
    // Keep the Blob until project deletion so undo and other project copies remain safe.
  }

  describe(media) {
    if (!media) return '';
    if (media.kind === 'image') return `${media.width || '?'} × ${media.height || '?'} · ${formatBytes(media.size)}`;
    if (media.kind === 'video') return `${media.width || '?'} × ${media.height || '?'} · ${formatBytes(media.size)}`;
    return `${Math.round(media.duration || 0)} s · ${formatBytes(media.size)}`;
  }

  async synthesizeSound(type) {
    if (!this.audioContext) throw new Error('Áudio indisponível.');
    const presets = {
      dawn: { name: 'Amanhecer — música original', duration: 12, tempo: 92, notes: [48, 55, 60, 64, 55, 60, 67, 64], mood: 'music' },
      pulse: { name: 'Pulso — música original', duration: 10, tempo: 120, notes: [45, 45, 52, 45, 57, 52, 45, 43], mood: 'music' },
      corporate: { name: 'Horizonte — música original', duration: 12, tempo: 104, notes: [60, 64, 67, 72, 67, 64, 62, 67], mood: 'music' },
      click: { name: 'Clique suave — efeito', duration: .35, mood: 'sfx' },
      whoosh: { name: 'Whoosh — efeito', duration: 1.2, mood: 'sfx' },
      chime: { name: 'Notificação — efeito', duration: 1.5, mood: 'sfx' },
      impact: { name: 'Impacto — efeito', duration: 1.4, mood: 'sfx' }
    };
    const preset = presets[type] || presets.dawn;
    const sampleRate = 22050;
    const length = Math.ceil(preset.duration * sampleRate);
    const buffer = this.audioContext.createBuffer(2, length, sampleRate);
    const left = buffer.getChannelData(0);
    const right = buffer.getChannelData(1);
    let noiseState = 1234567;
    const random = () => { noiseState = (noiseState * 16807) % 2147483647; return noiseState / 2147483647 * 2 - 1; };
    const beat = 60 / (preset.tempo || 100);
    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      let sample = 0;
      if (preset.mood === 'music') {
        const noteIndex = Math.floor(t / beat) % preset.notes.length;
        const noteTime = t % beat;
        const frequency = 440 * 2 ** ((preset.notes[noteIndex] - 69) / 12);
        const envelope = Math.min(1, noteTime * 18) * Math.exp(-noteTime * 2.7);
        sample += (Math.sin(2 * Math.PI * frequency * t) + .25 * Math.sin(2 * Math.PI * frequency * 2 * t)) * envelope * .24;
        const bass = 440 * 2 ** ((preset.notes[noteIndex] - 24 - 69) / 12);
        sample += Math.sin(2 * Math.PI * bass * t) * .12 * Math.min(1, noteTime * 10) * Math.exp(-noteTime * 1.5);
        if (type === 'pulse') {
          const kickTime = t % (beat / 2);
          sample += Math.sin(2 * Math.PI * (70 - kickTime * 45) * kickTime) * Math.exp(-kickTime * 28) * .35;
        }
        sample *= Math.min(1, t * 2) * Math.min(1, (preset.duration - t) * 1.5);
      } else if (type === 'click') {
        sample = random() * Math.exp(-t * 45) * .55 + Math.sin(2 * Math.PI * 900 * t) * Math.exp(-t * 35) * .25;
      } else if (type === 'whoosh') {
        const env = Math.sin(Math.PI * t / preset.duration) ** 2;
        sample = random() * env * .35 + Math.sin(2 * Math.PI * (180 + t * 500) * t) * env * .08;
      } else if (type === 'chime') {
        [880, 1320, 1760].forEach((frequency, index) => { sample += Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t * (3 + index)) * .16; });
      } else {
        sample = (Math.sin(2 * Math.PI * (75 - t * 25) * t) * .5 + random() * .25) * Math.exp(-t * 4) * Math.min(1, t * 100);
      }
      left[i] = clamp(sample, -1, 1);
      right[i] = clamp(sample * .96 + (preset.mood === 'music' ? Math.sin(t * 2) * .005 : 0), -1, 1);
    }
    const wav = audioBufferToWav(buffer);
    const file = new File([wav], `${preset.name}.wav`, { type: 'audio/wav' });
    return this.importFile(file);
  }
}

export function audioBufferToWav(buffer) {
  const channels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const frames = buffer.length;
  const bytes = 44 + frames * channels * 2;
  const array = new ArrayBuffer(bytes);
  const view = new DataView(array);
  const write = (offset, text) => { for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i)); };
  write(0, 'RIFF'); view.setUint32(4, bytes - 8, true); write(8, 'WAVE'); write(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true); write(36, 'data');
  view.setUint32(40, frames * channels * 2, true);
  let offset = 44;
  const data = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  for (let i = 0; i < frames; i++) {
    for (let channel = 0; channel < channels; channel++) {
      const sample = clamp(data[channel][i], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return array;
}
