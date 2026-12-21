import { clamp, getDimensions, safeFilename, supportsMime, wait } from './utils.js';

const MP4_MIMES = [
  'video/mp4;codecs="avc1.42E01E,mp4a.40.2"',
  'video/mp4;codecs="avc1.4d401f,mp4a.40.2"',
  'video/mp4;codecs="avc1,mp4a"',
  'video/mp4'
];
const WEBM_MIMES = [
  'video/webm;codecs="vp9,opus"',
  'video/webm;codecs="vp8,opus"',
  'video/webm;codecs=vp9',
  'video/webm'
];

function firstSupported(candidates) {
  return candidates.find(mime => supportsMime(mime)) || '';
}

export class VideoExporter {
  constructor(engine, callbacks = {}) {
    this.engine = engine;
    this.callbacks = callbacks;
    this.running = false;
    this.cancelled = false;
    this.recorder = null;
    this.ffmpeg = null;
    this.stream = null;
  }

  get nativeMp4() { return firstSupported(MP4_MIMES); }
  get nativeWebm() { return firstSupported(WEBM_MIMES); }

  async export(project, options = {}) {
    if (this.running) throw new Error('Já existe uma exportação em andamento.');
    if (!project?.clips?.length || !this.engine.duration) throw new Error('Adicione elementos à timeline antes de exportar.');
    if (!globalThis.MediaRecorder || !this.engine.canvas.captureStream) throw new Error('Este navegador não oferece MediaRecorder ou Canvas.captureStream. Use uma versão atual do Chrome, Edge ou Firefox.');
    const format = options.format === 'webm' ? 'webm' : 'mp4';
    const nativeMime = format === 'mp4' ? this.nativeMp4 : this.nativeWebm;
    const recordingMime = nativeMime || this.nativeWebm;
    if (!recordingMime) throw new Error('Nenhum codificador de vídeo compatível foi encontrado neste navegador.');
    const dimensions = getDimensions(project.aspect, options.resolution || project.resolution, project.customWidth, project.customHeight);
    const fps = Number(options.fps) || project.fps || 30;
    const quality = options.quality || 'medium';
    const bitrates = { low: 1_500_000, medium: 4_500_000, high: 10_000_000 };
    const pixels = dimensions.width * dimensions.height;
    const pixelFactor = clamp(pixels / (1280 * 720), .35, 5);
    const videoBitsPerSecond = Math.round(bitrates[quality] * pixelFactor);
    const original = {
      time: this.engine.time,
      width: this.engine.canvas.width,
      height: this.engine.canvas.height,
      volume: this.engine.masterVolume,
      exportAudio: this.engine.exportAudio,
      renderFps: this.engine.renderFps
    };
    this.running = true;
    this.cancelled = false;
    this.callbacks.onState?.('recording');
    let blob;
    try {
      this.engine.pause();
      this.engine.exportAudio = options.audio !== false;
      this.engine.renderFps = fps;
      this.engine.resize(dimensions.width, dimensions.height);
      await this.engine.seek(0);
      const stream = this.engine.canvas.captureStream(fps);
      this.stream = stream;
      if (options.audio !== false) {
        const audioStream = this.engine.getExportAudioStream();
        audioStream?.getAudioTracks().forEach(track => stream.addTrack(track));
      }
      const recorderOptions = { videoBitsPerSecond, audioBitsPerSecond: quality === 'high' ? 192000 : 128000 };
      if (recordingMime) recorderOptions.mimeType = recordingMime;
      let recorder;
      try { recorder = new MediaRecorder(stream, recorderOptions); }
      catch {
        delete recorderOptions.mimeType;
        recorder = new MediaRecorder(stream, recorderOptions);
      }
      this.recorder = recorder;
      const chunks = [];
      recorder.ondataavailable = event => { if (event.data?.size) chunks.push(event.data); };
      const stopped = new Promise((resolve, reject) => {
        recorder.onstop = resolve;
        recorder.onerror = event => reject(event.error || new Error('O codificador interrompeu a gravação.'));
      });
      recorder.start(250);
      const startedAt = performance.now();
      await this.engine.play({ exportMode: true });
      while (this.engine.playing && !this.cancelled) {
        const progress = clamp(this.engine.time / this.engine.duration, 0, 1);
        const elapsed = (performance.now() - startedAt) / 1000;
        const eta = progress > .015 ? Math.max(0, elapsed / progress - elapsed) : null;
        this.callbacks.onProgress?.({ phase: 'recording', progress, eta });
        await wait(100);
      }
      if (this.cancelled) throw new DOMException('Exportação cancelada pelo usuário.', 'AbortError');
      await this.engine.renderAt(this.engine.duration);
      this.callbacks.onProgress?.({ phase: 'recording', progress: 1, eta: 0 });
      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;
      stream.getVideoTracks().forEach(track => track.stop());
      // Do not stop the shared audio destination track; it belongs to the engine.
      blob = new Blob(chunks, { type: recorder.mimeType || recordingMime || 'video/webm' });
      if (!blob.size) throw new Error('O codificador não produziu dados. Tente uma resolução menor ou outro formato.');
      let actualFormat = blob.type.includes('mp4') ? 'mp4' : 'webm';
      let warning = '';
      if (format === 'mp4' && actualFormat !== 'mp4') {
        this.callbacks.onState?.('converting');
        try {
          blob = await this.convertToMp4(blob, { quality, audio: options.audio !== false });
          actualFormat = 'mp4';
        } catch (error) {
          if (error.name === 'AbortError' || this.cancelled) throw error;
          console.warn('Conversão MP4 indisponível:', error);
          warning = `A conversão MP4 não pôde ser concluída (${error.message}). O vídeo foi exportado em WebM, sem simulação ou perda do conteúdo renderizado.`;
        }
      }
      if (this.cancelled) throw new DOMException('Exportação cancelada pelo usuário.', 'AbortError');
      const extension = actualFormat === 'mp4' ? 'mp4' : 'webm';
      const filename = `${safeFilename(project.name)}.${extension}`;
      return { blob, filename, format: actualFormat, mime: blob.type, warning, width: dimensions.width, height: dimensions.height, fps };
    } finally {
      this.engine.pause();
      this.engine.exportMode = false;
      this.engine.exportAudio = original.exportAudio;
      this.engine.renderFps = original.renderFps;
      if (this.recorder && this.recorder.state !== 'inactive') {
        try { this.recorder.stop(); } catch { /* Already stopped. */ }
      }
      this.stream?.getVideoTracks().forEach(track => track.stop());
      this.stream = null;
      this.recorder = null;
      if (this.ffmpeg) {
        try { this.ffmpeg.terminate(); } catch { /* No-op. */ }
        this.ffmpeg = null;
      }
      this.engine.resize(original.width, original.height);
      this.engine.setMasterVolume(original.volume);
      await this.engine.seek(original.time);
      this.running = false;
      this.callbacks.onState?.('idle');
    }
  }

  async convertToMp4(input, { quality = 'medium', audio = true } = {}) {
    this.callbacks.onProgress?.({ phase: 'loading-ffmpeg', progress: 0, eta: null });
    let FFmpeg;
    try {
      ({ FFmpeg } = await import('https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js'));
    } catch {
      throw new Error('FFmpeg.wasm não pôde ser carregado; verifique a conexão e a política de scripts do navegador.');
    }
    if (this.cancelled) throw new DOMException('Exportação cancelada.', 'AbortError');
    const ffmpeg = new FFmpeg();
    this.ffmpeg = ffmpeg;
    const base = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm';
    ffmpeg.on('progress', ({ progress }) => {
      this.callbacks.onProgress?.({ phase: 'converting', progress: clamp(progress, 0, 1), eta: null });
    });
    try {
      await ffmpeg.load({
        classWorkerURL: new URL('../vendor/ffmpeg-worker.js', import.meta.url).href,
        coreURL: `${base}/ffmpeg-core.js`,
        wasmURL: `${base}/ffmpeg-core.wasm`
      });
      if (this.cancelled) throw new DOMException('Exportação cancelada.', 'AbortError');
      await ffmpeg.writeFile('vms-input.webm', new Uint8Array(await input.arrayBuffer()));
      const crf = quality === 'high' ? '18' : quality === 'low' ? '28' : '23';
      const args = ['-i', 'vms-input.webm', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-pix_fmt', 'yuv420p'];
      if (audio) args.push('-c:a', 'aac', '-b:a', quality === 'high' ? '192k' : '128k');
      else args.push('-an');
      args.push('-movflags', '+faststart', 'vms-output.mp4');
      await ffmpeg.exec(args);
      const data = await ffmpeg.readFile('vms-output.mp4');
      if (!data?.length) throw new Error('FFmpeg não gerou um arquivo MP4.');
      return new Blob([data], { type: 'video/mp4' });
    } catch (error) {
      if (this.cancelled) throw new DOMException('Exportação cancelada.', 'AbortError');
      throw new Error(error?.message || 'Falha durante a codificação H.264.');
    }
  }

  cancel() {
    if (!this.running) return;
    this.cancelled = true;
    this.engine.pause();
    if (this.recorder && this.recorder.state !== 'inactive') {
      try { this.recorder.stop(); } catch { /* No-op. */ }
    }
    if (this.ffmpeg) {
      try { this.ffmpeg.terminate(); } catch { /* No-op. */ }
    }
    this.callbacks.onProgress?.({ phase: 'cancelled', progress: 0, eta: 0 });
  }
}
