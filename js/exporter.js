// ============================================================
// Video Maker Studio – exportação real no navegador
// Renderiza a composição quadro a quadro em um canvas na resolução
// escolhida, grava com MediaRecorder (MP4/H.264 quando suportado,
// WebM/VP9 como alternativa) e mistura o áudio pelo Web Audio API.
// ============================================================
import { $, clamp, fmtTime, fmtBytes, safeFilename, downloadBlob, toast, openModal, escapeHtml } from './utils.js';
import { state, projectDuration, clipEnd, mediaById, projectSize } from './state.js';
import { ASPECTS, RESOLUTIONS, EXPORT_FPS, EXPORT_QUALITIES, resolutionFor, isAudioTrack } from './defs.js';
import { renderFrame, preloadVideosForExport, syncVideos, pauseAllVideos, videos, clearMediaCaches, attachVideoAudio, runtime } from './compositor.js';
import { audioEngine } from './audio.js';
import { getBlob } from './media.js';

// ---------- Detecção de formatos suportados ----------
const MIME_CANDIDATES = [
  { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', label: 'MP4 (H.264 + AAC)', ext: 'mp4', container: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.4d0028,mp4a.40.2', label: 'MP4 (H.264 + AAC)', ext: 'mp4', container: 'mp4' },
  { mime: 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', label: 'MP4 (H.264 + AAC)', ext: 'mp4', container: 'mp4' },
  { mime: 'video/mp4', label: 'MP4 (H.264)', ext: 'mp4', container: 'mp4' },
  { mime: 'video/webm;codecs=vp9,opus', label: 'WebM (VP9 + Opus)', ext: 'webm', container: 'webm' },
  { mime: 'video/webm;codecs=vp8,opus', label: 'WebM (VP8 + Opus)', ext: 'webm', container: 'webm' },
  { mime: 'video/webm;codecs=vp9', label: 'WebM (VP9)', ext: 'webm', container: 'webm' },
  { mime: 'video/webm;codecs=vp8', label: 'WebM (VP8)', ext: 'webm', container: 'webm' },
  { mime: 'video/webm', label: 'WebM', ext: 'webm', container: 'webm' },
];

export function detectExportFormats() {
  const supported = typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  if (!supported) return { supported: false, formats: [] };
  const seen = new Set();
  const formats = [];
  for (const c of MIME_CANDIDATES) {
    if (seen.has(c.label)) continue;
    try {
      if (MediaRecorder.isTypeSupported(c.mime)) { formats.push({ ...c, supported: true }); seen.add(c.label); }
    } catch { /* ignore */ }
  }
  // mantém um fallback mesmo que isTypeSupported não confirme (alguns navegadores retornam false)
  if (!formats.length) {
    formats.push({ mime: '', label: 'Padrão do navegador (WebM)', ext: 'webm', container: 'webm', supported: true });
  }
  return { supported: true, formats };
}

// ---------- Pipeline de exportação ----------
let activeJob = null;

export function isExporting() { return !!activeJob; }

/**
 * Executa a exportação real.
 * options: { format (item de detectExportFormats), width, height, fps, videoBits, includeAudio, qualityLabel }
 * callbacks: { onProgress({pct, elapsed, eta, stage}), onLog }
 * Retorna { promise, cancel }
 */
export function startExport(options, callbacks = {}) {
  if (activeJob) throw new Error('Já existe uma exportação em andamento.');
  const cancelled = { value: false };
  const job = { cancelled: false, cancel: null };
  activeJob = job;

  const promise = (async () => {
    const project = state.project;
    const duration = projectDuration();
    if (!project || duration <= 0) throw new Error('A linha do tempo está vazia. Adicione mídias antes de exportar.');
    if (!detectExportFormats().supported) throw new Error('Este navegador não suporta gravação de vídeo (MediaRecorder / canvas.captureStream). Use Chrome, Edge ou Firefox atualizados.');

    const { width, height, fps, videoBits, includeAudio, format } = options;
    const W = Math.max(2, Math.round(width / 2) * 2);
    const H = Math.max(2, Math.round(height / 2) * 2);

    // 1) Para a pré-visualização e garante contexto de áudio
    pauseAllVideos();
    if (includeAudio) { await audioEngine.ensure(); attachVideoAudio(); }
    runtime.muteElements = !includeAudio;

    // 2) Assegura buffers de áudio decodificados das faixas de áudio
    const audioClips = project.clips.filter((c) => isAudioTrack(c.track) && c.mediaId && !c.muted).sort((a, b) => a.start - b.start);
    callbacks.onProgress?.({ stage: 'Preparando áudio…', pct: 0, elapsed: 0, eta: 0 });
    const bufMap = new Map();
    const audioIds = Array.from(new Set(audioClips.map((c) => c.mediaId)));
    for (const id of audioIds) {
      if (cancelled.value) throw makeAbortError();
      const blob = await getBlob(id);
      if (!blob) continue;
      const buf = await audioEngine.loadBuffer(id, blob);
      if (buf) bufMap.set(id, buf);
    }
    const getBuf = (id) => bufMap.get(id) || audioEngine.getBuffer(id);

    // 3) Pré-carrega vídeos usados
    callbacks.onProgress?.({ stage: 'Carregando vídeos…', pct: 0, elapsed: 0, eta: 0 });
    await preloadVideosForExport();
    if (cancelled.value) throw makeAbortError();

    // 4) Define formato de gravação
    let mime = format?.mime || '';
    if (mime && !MediaRecorder.isTypeSupported(mime)) {
      const alt = detectExportFormats().formats[0];
      mime = alt.mime;
    }
    const ext = format?.ext || 'webm';
    const container = format?.container || 'webm';

    // 5) Canvas de saída
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d', { alpha: false, desynchronized: false });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    renderFrame(ctx, W, H, 0);

    // 6) Stream de vídeo + áudio
    let stream;
    let videoTrack;
    try {
      stream = canvas.captureStream(fps);
      videoTrack = stream.getVideoTracks()[0];
    } catch (err) {
      throw new Error('Não foi possível capturar o canvas: ' + err.message);
    }
    let audioStream = null;
    let scheduled = false;
    if (includeAudio) {
      try {
        audioStream = audioEngine.createMonitorAndStream({ includePreview: false });
        if (audioStream) {
          for (const t of audioStream.getAudioTracks()) stream.addTrack(t);
        }
      } catch (err) { console.warn('[exportar] áudio não pôde ser anexado:', err); }
    }

    // 7) MediaRecorder
    const recorderOptions = { videoBitsPerSecond: videoBits };
    if (mime) recorderOptions.mimeType = mime;
    if (container === 'webm' || container === 'mp4') recorderOptions.audioBitsPerSecond = 128000;
    let recorder;
    try {
      recorder = new MediaRecorder(stream, recorderOptions);
    } catch (err) {
      try { recorder = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: videoBits }); }
      catch (err2) { cleanup(); throw new Error('MediaRecorder não aceitou os parâmetros: ' + err2.message); }
    }
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

    const stopped = new Promise((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.onerror = (e) => { console.error('[exportar] erro do gravador', e); };

    const cleanup = () => {
      try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch { /* ignore */ }
      try { videoTrack?.stop(); } catch { /* ignore */ }
      try { audioStream?.getAudioTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      try { audioEngine.stopAll(); } catch { /* ignore */ }
      try { audioEngine.endExportRouting(); } catch { /* ignore */ }
      runtime.muteElements = false;
      syncVideos(0, false);
      activeJob = null;
    };

    job.cancel = () => {
      cancelled.value = true;
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* ignore */ }
    };
    const cancel = job.cancel;

    const startedAt = performance.now();
    let rafId = 0;
    let finished = false;
    let rejectJob = () => {};

    const fail = (err) => {
      if (finished) return;
      finished = true;
      cancelAnimationFrame(rafId);
      cleanup();
      rejectJob(err);
    };

    await new Promise((resolve, reject) => {
      rejectJob = reject;
      try {
        recorder.start(1000);
      } catch (err) { fail(err); return; }

      // agenda o áudio a partir do instante zero
      if (includeAudio) {
        const when = 0.09;
        audioEngine.scheduleClips(audioClips, 0, audioEngine.exportGain, when, getBuf);
        scheduled = true;
      }

      const t0 = performance.now();
      let lastUiUpdate = 0;
      let lastTime = -1;
      let lastFrameWall = performance.now();
      let slowFrames = 0;

      const step = () => {
        if (finished) return;
        if (cancelled.value) { finished = true; cleanup(); reject(makeAbortError()); return; }
        const wall = (performance.now() - t0) / 1000;
        let t = wall - (includeAudio ? when : 0.0);
        if (t < 0) t = 0;
        if (t > duration) t = duration;

        // Se o navegador atrasou (aba em segundo plano), os quadros ficam irregulares:
        // apenas continua a partir do tempo real para manter sincronia com o áudio gravado.
        const frameDt = performance.now() - lastFrameWall;
        lastFrameWall = performance.now();
        if (frameDt > 250) slowFrames++;

        try {
          syncVideos(t, true);
          renderFrame(ctx, W, H, t);
        } catch (err) {
          console.error('[exportar] erro ao renderizar quadro', err);
        }
        lastTime = t;

        const now = performance.now();
        if (now - lastUiUpdate > 120) {
          lastUiUpdate = now;
          const pct = clamp(t / duration, 0, 1);
          const elapsed = wall;
          const eta = pct > 0.01 ? Math.max(0, (elapsed / pct) * (1 - pct)) : 0;
          callbacks.onProgress?.({ stage: 'Renderizando e gravando…', pct, elapsed, eta, time: t, duration, slowFrames });
        }
        if (t >= duration - 0.001) {
          // aguarda um último instante para o gravador capturar o quadro final
          setTimeout(() => {
            if (finished) return;
            finished = true;
            try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* ignore */ }
            callbacks.onProgress?.({ stage: 'Finalizando arquivo…', pct: 1, elapsed: (performance.now() - t0) / 1000, eta: 0 });
            cleanup();
            resolve();
          }, 160);
          return;
        }
        rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    }).catch((err) => { throw err; });

    await stopped;
    await new Promise((r) => setTimeout(r, 60));
    const blob = new Blob(chunks, { type: container === 'mp4' ? 'video/mp4' : 'video/webm' });
    if (!blob.size) throw new Error('O gravador não produziu dados. Tente novamente com outra qualidade ou resolução.');
    const realType = blob.type || mime || 'video/webm';
    const durationSec = duration;
    return {
      blob, url: URL.createObjectURL(blob), mime: realType, ext,
      width: W, height: H, fps, duration: durationSec,
      filename: `${safeFilename(project.name || 'video')}.${ext}`,
    };
  })();

  // Garante limpeza mesmo em erro inesperado
  promise.catch(() => { if (activeJob === job) activeJob = null; });

  return { promise, cancel: job.cancel || (() => { cancelled.value = true; }) };
}

function makeAbortError() {
  const e = new Error('Exportação cancelada.');
  e.name = 'AbortError';
  return e;
}

// ---------- Interface do modal de exportação ----------
export function openExportDialog() {
  const duration = projectDuration();
  if (!state.project || duration <= 0) {
    toast('Adicione pelo menos uma mídia à linha do tempo antes de exportar.', 'warn');
    return;
  }
  const det = detectExportFormats();
  const s = state.project.settings;
  const defaultSize = projectSize();
  const hasAudio = state.project.clips.some((c) => isAudioTrack(c.track) || (c.track === 'video' && !c.muted));

  const body = `
    ${!det.supported ? `<div class="export-warning"><i class="fa-solid fa-triangle-exclamation"></i><div>Seu navegador não suporta a gravação de vídeo necessária para exportar. Use o Chrome, Edge ou Firefox atualizados em um computador.</div></div>` : ''}
    <div class="form-grid">
      <div class="field">
        <label>Formato do arquivo</label>
        <select id="exFormat">
          ${det.formats.map((f, i) => `<option value="${i}">${escapeHtml(f.label)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Qualidade</label>
        <select id="exQuality">
          ${EXPORT_QUALITIES.map((q) => `<option value="${q.id}" ${q.id === 'medium' ? 'selected' : ''}>${escapeHtml(q.name)} – ${escapeHtml(q.label)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Proporção</label>
        <select id="exAspect">
          ${ASPECTS.map((a) => `<option value="${a.id}" ${a.id === s.aspect ? 'selected' : ''}>${a.label} – ${escapeHtml(a.desc)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Resolução</label>
        <select id="exRes">
          ${RESOLUTIONS.map((r) => `<option value="${r.id}" ${r.id === s.resolution ? 'selected' : ''}>${escapeHtml(r.label)}</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Taxa de quadros</label>
        <select id="exFps">
          ${EXPORT_FPS.map((f) => `<option value="${f}" ${f === Number(s.fps) ? 'selected' : ''}>${f} FPS</option>`).join('')}
        </select>
      </div>
      <div class="field">
        <label>Áudio</label>
        <select id="exAudio">
          <option value="1" selected>Incluir áudio</option>
          <option value="0">Sem áudio (mudo)</option>
        </select>
      </div>
      <div class="full">
        <p class="mini-note" id="exInfo"></p>
      </div>
    </div>
    <div id="exWarning" class="export-warning" style="margin-top:12px;display:none"></div>
    <div id="exProgressWrap" hidden style="margin-top:14px">
      <div class="export-progress"><div class="bar" id="exBar"></div></div>
      <div class="export-stats">
        <span id="exStage">Preparando…</span>
        <span><b id="exPct">0%</b></span>
      </div>
      <div class="export-stats">
        <span>Tempo decorrido: <b id="exElapsed">00:00</b></span>
        <span>Tempo restante estimado: <b id="exEta">--:--</b></span>
      </div>
      <p class="mini-note" style="margin-top:8px">A exportação renderiza o vídeo em tempo real na resolução escolhida. Mantenha esta aba visível durante o processo.</p>
    </div>
    <div id="exError" class="export-error" hidden></div>
    <div id="exResult" class="export-result" hidden></div>
  `;

  let jobRef = null;
  let resultUrl = null;

  const modal = openModal({
    title: 'Exportar Vídeo',
    icon: 'fa-file-export',
    wide: true,
    body,
    footer: `<button class="btn" id="exCancel" data-role="close">Fechar</button>
             <button class="btn primary" id="exStart" ${det.supported ? '' : 'disabled'}><i class="fa-solid fa-play"></i> Exportar Vídeo</button>`,
    onMount(h) {
      h.onClose = () => {
        if (jobRef) { jobRef.cancel(); jobRef = null; }
        if (resultUrl) setTimeout(() => URL.revokeObjectURL(resultUrl), 5000);
      };
      const $id = (x) => h.el.querySelector(x);
      const updateInfo = () => {
        const asp = $id('#exAspect').value;
        const res = $id('#exRes').value;
        const fps = Number($id('#exFps').value);
        const q = $id('#exQuality').value;
        const size = resolutionFor(asp, res);
        const qd = EXPORT_QUALITIES.find((x) => x.id === q);
        const fmt = det.formats[Number($id('#exFormat').value)];
        const totalFrames = Math.round(duration * fps);
        $id('#exInfo').innerHTML = `Saída: <b>${size.width} × ${size.height}px</b> • ${fps} FPS • ~${totalFrames} quadros • duração ${fmtTime(duration, false)} • taxa ~${(qd.videoBits / 1e6).toFixed(1)} Mbps • container ${escapeHtml(fmt?.label || '')}`;
        // avisos de peso
        const warn = $id('#exWarning');
        const msgs = [];
        const bigPixels = size.width * size.height;
        if (bigPixels > 1920 * 1080) msgs.push('Resoluções acima de Full HD exigem mais memória e podem ficar lentas em dispositivos modestos.');
        if (fps === 60 && bigPixels > 1920 * 1080) msgs.push('60 FPS em alta resolução é bastante pesado — considere 30 FPS.');
        if (fmt?.container === 'webm' && $id('#exFormat').selectedOptions[0]?.textContent.includes('MP4')) msgs.push('');
        if (msgs.filter(Boolean).length) { warn.style.display = 'flex'; warn.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i><div>${msgs.filter(Boolean).map(escapeHtml).join('<br>')}</div>`; }
        else warn.style.display = 'none';
      };
      ['#exAspect', '#exRes', '#exFps', '#exQuality', '#exFormat'].forEach((sel) => $id(sel).addEventListener('change', updateInfo));
      updateInfo();

      if (det.formats.length && det.formats[0].container !== 'mp4') {
        // informa que MP4 não está disponível neste navegador
      }

      $id('#exStart').addEventListener('click', () => {
        const asp = $id('#exAspect').value;
        const res = $id('#exRes').value;
        const fps = Number($id('#exFps').value);
        const q = $id('#exQuality').value;
        const fmt = det.formats[Number($id('#exFormat').value)];
        const includeAudio = $id('#exAudio').value === '1' && hasAudio;
        const size = resolutionFor(asp, res);
        const qd = EXPORT_QUALITIES.find((x) => x.id === q);
        // bits escalam com resolução e fps
        const pixelFactor = (size.width * size.height * fps) / (1920 * 1080 * 30);
        const videoBits = Math.round(qd.videoBits * clamp(pixelFactor, 0.35, 3));

        // trava formulário
        h.el.querySelectorAll('select').forEach((x) => { x.disabled = true; });
        $id('#exStart').disabled = true;
        $id('#exStart').innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Exportando…';
        $id('#exCancel').textContent = 'Cancelar exportação';
        $id('#exError').hidden = true;
        $id('#exProgressWrap').hidden = false;
        $id('#exResult').hidden = true;

        const onProgress = ({ stage, pct = 0, elapsed = 0, eta = 0 }) => {
          $id('#exBar').style.width = `${clamp(pct * 100, 0, 100).toFixed(1)}%`;
          $id('#exPct').textContent = `${Math.round(pct * 100)}%`;
          $id('#exStage').textContent = stage || '';
          $id('#exElapsed').textContent = fmtTime(elapsed, false);
          $id('#exEta').textContent = pct > 0.01 && pct < 1 ? fmtTime(eta, false) : (pct >= 1 ? '00:00' : '--:--');
        };

        const job = startExport({ format: fmt, width: size.width, height: size.height, fps, videoBits, includeAudio }, { onProgress });
        jobRef = job;
        job.promise.then((result) => {
          jobRef = null;
          resultUrl = result.url;
          $id('#exBar').style.width = '100%';
          $id('#exPct').textContent = '100%';
          $id('#exStage').textContent = 'Concluído!';
          $id('#exEta').textContent = '00:00';
          $id('#exStart').innerHTML = '<i class="fa-solid fa-rotate-right"></i> Exportar novamente';
          $id('#exStart').disabled = false;
          h.el.querySelectorAll('select').forEach((x) => { x.disabled = false; });
          $id('#exCancel').textContent = 'Fechar';

          const res = $id('#exResult');
          res.hidden = false;
          res.innerHTML = `
            <h4><i class="fa-solid fa-circle-check"></i>Vídeo exportado com sucesso!</h4>
            <p style="color:var(--text-dim);font-size:12.5px">${escapeHtml(result.filename)} • ${fmtBytes(result.blob.size)} • ${result.width}×${result.height} • ${result.fps} FPS • ${fmtTime(result.duration, false)} • ${escapeHtml(result.mime)}</p>
            <video src="${result.url}" controls playsinline preload="metadata"></video>
            <div class="btn-row" style="margin-top:10px">
              <button class="btn primary" id="exDownload"><i class="fa-solid fa-download"></i> Baixar vídeo (${result.ext.toUpperCase()})</button>
            </div>`;
          res.querySelector('#exDownload').addEventListener('click', () => {
            downloadBlob(result.blob, result.filename);
            toast('Download iniciado: ' + result.filename, 'ok');
          });
          toast('Vídeo exportado com sucesso!', 'ok', 2600);
        }).catch((err) => {
          jobRef = null;
          h.el.querySelectorAll('select').forEach((x) => { x.disabled = false; });
          $id('#exStart').innerHTML = '<i class="fa-solid fa-play"></i> Exportar Vídeo';
          $id('#exStart').disabled = false;
          $id('#exCancel').textContent = 'Fechar';
          if (err && err.name === 'AbortError') {
            $id('#exProgressWrap').hidden = true;
            $id('#exError').hidden = false;
            $id('#exError').textContent = 'Exportação cancelada pelo usuário.';
          } else {
            console.error('[exportar]', err);
            $id('#exError').hidden = false;
            $id('#exError').textContent = 'Falha na exportação: ' + (err?.message || err);
          }
        });
      });

      $id('#exCancel').addEventListener('click', () => {
        if (jobRef) { jobRef.cancel(); } else { h.close(); }
      });
    },
  });
  return modal;
}
