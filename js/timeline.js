import { $, clamp, escapeHTML, formatTime } from './utils.js';
import { TRACKS } from './presets.js';

const LABEL_WIDTH_FALLBACK = 116;

export class Timeline {
  constructor(engine, media, callbacks = {}) {
    this.engine = engine;
    this.media = media;
    this.callbacks = callbacks;
    this.project = null;
    this.selected = new Set();
    this.zoom = 60;
    this.snap = true;
    this.range = null;
    this.drag = null;
    this.raf = null;
    this.scroll = $('#timeline-scroll');
    this.content = $('#timeline-content');
    this.ruler = $('#timeline-ruler');
    this.rulerCanvas = $('#ruler-canvas');
    this.tracksElement = $('#timeline-tracks');
    this.playheadElement = $('#playhead');
    this.rangeElement = $('#range-indicator');
    this.bindRuler();
    this.scroll.addEventListener('scroll', () => this.updateRangeIndicator());
    window.addEventListener('resize', () => this.render());
  }

  get labelWidth() {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--track-label-w')) || LABEL_WIDTH_FALLBACK;
  }

  get timelineWidth() {
    const viewport = Math.max(300, this.scroll.clientWidth - this.labelWidth);
    return Math.max(viewport, Math.ceil((this.engine.duration + 5) * this.zoom), 600);
  }

  setProject(project) {
    this.project = project;
    this.selected.clear();
    this.range = null;
    this.snap = project.settings?.snap ?? true;
    this.render();
  }

  setSelection(ids, { notify = true } = {}) {
    this.selected = new Set([...ids].filter(id => this.project?.clips.some(clip => clip.id === id)));
    for (const element of this.tracksElement.querySelectorAll('.timeline-clip')) {
      const selected = this.selected.has(element.dataset.clipId);
      element.classList.toggle('selected', selected && this.selected.size === 1);
      element.classList.toggle('multi-selected', selected && this.selected.size > 1);
      element.setAttribute('aria-selected', String(selected));
    }
    if (notify) this.callbacks.onSelect?.([...this.selected]);
  }

  selectAll() {
    if (this.project) this.setSelection(this.project.clips.map(clip => clip.id));
  }

  setZoom(value, { preserveCenter = true } = {}) {
    const oldZoom = this.zoom;
    const centerTime = preserveCenter ? (this.scroll.scrollLeft + this.scroll.clientWidth / 2 - this.labelWidth) / oldZoom : this.engine.time;
    this.zoom = clamp(Number(value) || 60, 10, 200);
    this.render();
    if (preserveCenter) this.scroll.scrollLeft = Math.max(0, centerTime * this.zoom - this.scroll.clientWidth / 2 + this.labelWidth);
    this.callbacks.onZoom?.(this.zoom);
  }

  fit() {
    const duration = Math.max(1, this.engine.duration);
    const available = Math.max(200, this.scroll.clientWidth - this.labelWidth - 50);
    this.setZoom(clamp(available / duration, 10, 200), { preserveCenter: false });
    this.scroll.scrollLeft = 0;
  }

  toggleSnap() {
    this.snap = !this.snap;
    if (this.project) this.project.settings.snap = this.snap;
    this.callbacks.onSnap?.(this.snap);
    return this.snap;
  }

  setRange(range) {
    this.range = range;
    this.updateRangeIndicator();
  }

  updateRangeIndicator() {
    if (!this.range || this.range.start == null || this.range.end == null) {
      this.rangeElement.classList.add('hidden');
      return;
    }
    const start = Math.min(this.range.start, this.range.end);
    const end = Math.max(this.range.start, this.range.end);
    const left = this.labelWidth + start * this.zoom - this.scroll.scrollLeft;
    this.rangeElement.style.left = `${left}px`;
    this.rangeElement.style.width = `${(end - start) * this.zoom}px`;
    this.rangeElement.classList.remove('hidden');
  }

  updateTime(time) {
    this.playheadElement.style.left = `${time * this.zoom}px`;
  }

  ensurePlayheadVisible() {
    const x = this.engine.time * this.zoom;
    const visibleStart = this.scroll.scrollLeft;
    const visibleEnd = visibleStart + this.scroll.clientWidth - this.labelWidth;
    if (x < visibleStart || x > visibleEnd - 30) this.scroll.scrollLeft = Math.max(0, x - 80);
  }

  render() {
    if (!this.project) return;
    const width = this.timelineWidth;
    const totalWidth = width + this.labelWidth;
    this.content.style.width = `${totalWidth}px`;
    this.content.style.minWidth = '100%';
    this.ruler.style.width = `${width}px`;
    this.tracksElement.replaceChildren();
    for (const track of TRACKS) {
      const row = document.createElement('div');
      row.className = 'timeline-track';
      row.dataset.track = track.id;
      const state = this.project.tracks[track.id] || {};
      const isAudio = ['music', 'narration', 'sfx'].includes(track.id);
      const label = document.createElement('div');
      label.className = 'track-label';
      label.innerHTML = `<i class="fa-solid ${track.icon}"></i><span>${track.name}</span>`;
      const visibility = document.createElement('button');
      visibility.className = `track-mute ${(isAudio ? state.muted : state.hidden) ? 'active' : ''}`;
      visibility.dataset.trackAction = isAudio ? 'mute' : 'hide';
      visibility.dataset.tooltip = isAudio ? 'Silenciar faixa' : 'Ocultar faixa';
      visibility.setAttribute('aria-label', `${isAudio ? 'Silenciar' : 'Ocultar'} ${track.name}`);
      visibility.innerHTML = `<i class="fa-solid ${isAudio ? (state.muted ? 'fa-volume-xmark' : 'fa-volume-high') : (state.hidden ? 'fa-eye-slash' : 'fa-eye')}"></i>`;
      const lock = document.createElement('button');
      lock.className = `track-lock ${state.locked ? 'active' : ''}`;
      lock.dataset.trackAction = 'lock';
      lock.dataset.tooltip = 'Bloquear faixa';
      lock.setAttribute('aria-label', `Bloquear ${track.name}`);
      lock.innerHTML = `<i class="fa-solid ${state.locked ? 'fa-lock' : 'fa-lock-open'}"></i>`;
      label.append(visibility, lock);
      const lane = document.createElement('div');
      lane.className = 'track-lane';
      lane.dataset.track = track.id;
      lane.style.width = `${width}px`;
      lane.style.flex = '0 0 auto';
      lane.style.backgroundSize = `${this.zoom}px 100%`;
      lane.addEventListener('dragover', event => this.onLaneDragOver(event, track));
      lane.addEventListener('dragleave', () => lane.classList.remove('dragover'));
      lane.addEventListener('drop', event => this.onLaneDrop(event, track, lane));
      lane.addEventListener('pointerdown', event => {
        if (event.target === lane && !event.ctrlKey && !event.metaKey && !event.shiftKey) this.setSelection([]);
      });
      for (const clip of this.project.clips.filter(item => item.track === track.id).sort((a, b) => a.start - b.start)) lane.append(this.createClipElement(clip));
      row.append(label, lane);
      this.tracksElement.append(row);
    }
    this.tracksElement.querySelectorAll('[data-track-action]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      const row = button.closest('.timeline-track');
      const track = row.dataset.track;
      const action = button.dataset.trackAction;
      const state = this.project.tracks[track];
      this.callbacks.onBeforeEdit?.();
      if (action === 'lock') state.locked = !state.locked;
      if (action === 'mute') state.muted = !state.muted;
      if (action === 'hide') state.hidden = !state.hidden;
      this.callbacks.onEditEnd?.({ render: true, rebuild: true });
    }));
    this.drawRuler();
    this.updateTime(this.engine.time);
    this.setSelection([...this.selected]);
    this.updateRangeIndicator();
    this.callbacks.onRender?.();
  }

  createClipElement(clip) {
    const element = document.createElement('div');
    const selected = this.selected.has(clip.id);
    element.className = `timeline-clip track-${clip.track}${selected ? (this.selected.size > 1 ? ' multi-selected' : ' selected') : ''}`;
    element.dataset.clipId = clip.id;
    element.style.left = `${clip.start * this.zoom}px`;
    element.style.width = `${Math.max(5, clip.duration * this.zoom)}px`;
    element.setAttribute('role', 'option');
    element.setAttribute('aria-selected', String(selected));
    element.setAttribute('aria-label', `${clip.name}, início ${formatTime(clip.start, false)}, duração ${formatTime(clip.duration, false)}`);
    const media = clip.mediaId ? this.media.metadata(clip.mediaId) : null;
    const thumbnail = clip.mediaId ? this.media.thumbnail(clip.mediaId) : null;
    const icons = { video: 'fa-film', image: 'fa-image', audio: 'fa-music', text: 'fa-font', shape: 'fa-shapes', sticker: 'fa-face-smile' };
    if (thumbnail && clip.kind !== 'audio') {
      const bg = document.createElement('span');
      bg.className = 'clip-bg';
      bg.style.backgroundImage = `url("${thumbnail}")`;
      element.append(bg);
    }
    if (clip.kind === 'audio' || (clip.kind === 'video' && media?.waveform?.length)) {
      const wave = document.createElement('canvas');
      wave.className = 'clip-wave';
      wave.width = Math.max(10, Math.min(1600, Math.round(clip.duration * this.zoom)));
      wave.height = 24;
      element.append(wave);
      requestAnimationFrame(() => this.drawWaveform(wave, media?.waveform || []));
    }
    const content = document.createElement('div');
    content.className = 'clip-content';
    content.innerHTML = `<i class="fa-solid ${icons[clip.kind] || 'fa-clone'}"></i><span class="clip-name">${escapeHTML(clip.name)}</span>`;
    element.append(content);
    if (clip.transition?.type && clip.transition.type !== 'none') {
      const transition = document.createElement('span');
      transition.className = 'clip-transition';
      transition.style.width = `${Math.min(element.style.width ? parseFloat(element.style.width) / 2 : 12, clip.transition.duration * this.zoom)}px`;
      element.append(transition);
    }
    for (const side of ['left', 'right']) {
      const handle = document.createElement('span');
      handle.className = `clip-handle ${side}`;
      handle.dataset.handle = side;
      handle.addEventListener('pointerdown', event => this.onClipPointerDown(event, clip, side === 'left' ? 'trim-start' : 'trim-end'));
      element.append(handle);
    }
    element.addEventListener('pointerdown', event => this.onClipPointerDown(event, clip, 'move'));
    element.addEventListener('dblclick', () => this.callbacks.onInspect?.(clip.id));
    return element;
  }

  drawWaveform(canvas, waveform) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#fff4c7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const data = waveform.length ? waveform : Array.from({ length: 80 }, (_, i) => .12 + Math.abs(Math.sin(i * .7)) * .35);
    for (let x = 0; x < canvas.width; x += 2) {
      const index = Math.floor(x / canvas.width * data.length);
      const peak = Math.max(.03, data[index] || 0);
      const half = peak * canvas.height * .45;
      ctx.moveTo(x + .5, canvas.height / 2 - half);
      ctx.lineTo(x + .5, canvas.height / 2 + half);
    }
    ctx.stroke();
  }

  drawRuler() {
    const width = this.timelineWidth;
    const height = 27;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    this.rulerCanvas.style.width = `${width}px`;
    this.rulerCanvas.width = Math.round(width * ratio);
    this.rulerCanvas.height = Math.round(height * ratio);
    const ctx = this.rulerCanvas.getContext('2d');
    ctx.scale(ratio, ratio);
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#11151c';
    ctx.fillRect(0, 0, width, height);
    const intervals = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const interval = intervals.find(value => value * this.zoom >= 70) || 600;
    const minor = interval / 5;
    ctx.font = '8px Inter, sans-serif';
    ctx.textBaseline = 'top';
    for (let time = 0; time <= width / this.zoom; time += minor) {
      const x = Math.round(time * this.zoom) + .5;
      const major = Math.abs(time / interval - Math.round(time / interval)) < .001;
      ctx.strokeStyle = major ? '#536075' : '#303846';
      ctx.beginPath();
      ctx.moveTo(x, major ? 13 : 20);
      ctx.lineTo(x, 27);
      ctx.stroke();
      if (major) {
        ctx.fillStyle = '#778397';
        ctx.fillText(formatTime(time, false), x + 4, 3);
      }
    }
  }

  bindRuler() {
    let scrubbing = false;
    const seek = event => {
      const rect = this.ruler.getBoundingClientRect();
      const time = clamp((event.clientX - rect.left) / this.zoom, 0, this.engine.duration);
      this.callbacks.onSeek?.(time);
    };
    this.ruler.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      scrubbing = true;
      this.ruler.setPointerCapture(event.pointerId);
      seek(event);
    });
    this.ruler.addEventListener('pointermove', event => { if (scrubbing) seek(event); });
    const stop = event => {
      if (!scrubbing) return;
      scrubbing = false;
      if (this.ruler.hasPointerCapture(event.pointerId)) this.ruler.releasePointerCapture(event.pointerId);
      this.callbacks.onSeekEnd?.();
    };
    this.ruler.addEventListener('pointerup', stop);
    this.ruler.addEventListener('pointercancel', stop);
  }

  onLaneDragOver(event, track) {
    const mediaId = event.dataTransfer?.types.includes('application/x-vms-media');
    const files = event.dataTransfer?.types.includes('Files');
    if (!mediaId && !files) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    event.currentTarget.classList.add('dragover');
  }

  onLaneDrop(event, track, lane) {
    event.preventDefault();
    lane.classList.remove('dragover');
    const rect = lane.getBoundingClientRect();
    const start = Math.max(0, (event.clientX - rect.left) / this.zoom);
    const mediaId = event.dataTransfer.getData('application/x-vms-media');
    if (mediaId) {
      const media = this.media.metadata(mediaId);
      if (!media || !track.accepts.includes(media.kind)) {
        this.callbacks.onError?.(new Error(`Este arquivo não pode ser adicionado à faixa ${track.name}.`));
        return;
      }
      this.callbacks.onDropMedia?.(mediaId, track.id, this.snapTime(start));
    } else if (event.dataTransfer.files?.length) this.callbacks.onFiles?.([...event.dataTransfer.files], track.id, start);
  }

  snapTime(time, ignoreId = null, considerEnd = false, duration = 0) {
    if (!this.snap || !this.project) return Math.max(0, Math.round(time * 1000) / 1000);
    const threshold = 8 / this.zoom;
    const points = [0, this.engine.time];
    for (const clip of this.project.clips) {
      if (clip.id === ignoreId || this.selected.has(clip.id)) continue;
      points.push(clip.start, clip.start + clip.duration);
    }
    let result = time;
    let distance = threshold;
    for (const point of points) {
      const startDistance = Math.abs(time - point);
      if (startDistance < distance) { distance = startDistance; result = point; }
      if (considerEnd) {
        const endDistance = Math.abs(time + duration - point);
        if (endDistance < distance) { distance = endDistance; result = point - duration; }
      }
    }
    return Math.max(0, Math.round(result * 1000) / 1000);
  }

  onClipPointerDown(event, clip, mode) {
    if (event.button !== 0 || !this.project) return;
    const state = this.project.tracks[clip.track];
    if (state?.locked) {
      this.callbacks.onError?.(new Error('Desbloqueie a faixa antes de editar este clipe.'));
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (event.ctrlKey || event.metaKey) {
      const next = new Set(this.selected);
      if (next.has(clip.id)) next.delete(clip.id); else next.add(clip.id);
      this.setSelection(next);
    } else if (event.shiftKey) {
      const next = new Set(this.selected);
      next.add(clip.id);
      this.setSelection(next);
    } else if (!this.selected.has(clip.id)) this.setSelection([clip.id]);
    const selectedClips = this.project.clips.filter(item => this.selected.has(item.id));
    this.drag = {
      pointerId: event.pointerId,
      mode,
      primaryId: clip.id,
      startX: event.clientX,
      startY: event.clientY,
      started: false,
      originals: selectedClips.map(item => ({ id: item.id, start: item.start, duration: item.duration, sourceStart: item.sourceStart, sourceDuration: item.sourceDuration, track: item.track })),
      targetTrack: clip.track
    };
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const move = moveEvent => this.onPointerMove(moveEvent);
    const up = upEvent => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      if (target.hasPointerCapture?.(upEvent.pointerId)) target.releasePointerCapture(upEvent.pointerId);
      this.onPointerUp();
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
  }

  onPointerMove(event) {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const deltaX = (event.clientX - drag.startX) / this.zoom;
    if (!drag.started && Math.abs(event.clientX - drag.startX) < 3 && Math.abs(event.clientY - drag.startY) < 3) return;
    if (!drag.started) {
      drag.started = true;
      this.callbacks.onBeforeEdit?.();
    }
    const primaryOriginal = drag.originals.find(item => item.id === drag.primaryId);
    const primary = this.project.clips.find(item => item.id === drag.primaryId);
    if (!primary || !primaryOriginal) return;
    if (drag.mode === 'move') {
      let desired = Math.max(0, primaryOriginal.start + deltaX);
      desired = this.snapTime(desired, primary.id, true, primaryOriginal.duration);
      const appliedDelta = desired - primaryOriginal.start;
      let targetTrack = primaryOriginal.track;
      if (primary.kind === 'audio' && drag.originals.length === 1) {
        const lane = document.elementFromPoint(event.clientX, event.clientY)?.closest('.track-lane');
        if (lane && TRACKS.find(track => track.id === lane.dataset.track)?.accepts.includes('audio')) targetTrack = lane.dataset.track;
      }
      for (const original of drag.originals) {
        const clip = this.project.clips.find(item => item.id === original.id);
        if (!clip) continue;
        clip.start = Math.max(0, Math.round((original.start + appliedDelta) * 1000) / 1000);
        if (drag.originals.length === 1) clip.track = targetTrack;
      }
    } else {
      const minDuration = .1;
      if (drag.mode === 'trim-start') {
        let nextStart = clamp(primaryOriginal.start + deltaX, 0, primaryOriginal.start + primaryOriginal.duration - minDuration);
        if (this.snap) nextStart = this.snapTime(nextStart, primary.id);
        nextStart = clamp(nextStart, 0, primaryOriginal.start + primaryOriginal.duration - minDuration);
        const actual = nextStart - primaryOriginal.start;
        primary.start = nextStart;
        primary.duration = primaryOriginal.duration - actual;
        if (primary.kind === 'video' || primary.kind === 'audio') {
          primary.sourceStart = Math.max(0, primaryOriginal.sourceStart + actual * primary.speed);
          primary.sourceDuration = Math.max(minDuration * primary.speed, primaryOriginal.sourceDuration - actual * primary.speed);
        }
      } else {
        let nextDuration = Math.max(minDuration, primaryOriginal.duration + deltaX);
        const media = primary.mediaId ? this.media.metadata(primary.mediaId) : null;
        if (media && ['video', 'audio'].includes(primary.kind) && !primary.loop && !primary.freeze) {
          const maxDuration = Math.max(minDuration, (media.duration - primaryOriginal.sourceStart) / primary.speed);
          nextDuration = Math.min(nextDuration, maxDuration);
        }
        if (this.snap) {
          const desiredEnd = this.snapTime(primaryOriginal.start + nextDuration, primary.id);
          nextDuration = Math.max(minDuration, desiredEnd - primaryOriginal.start);
        }
        primary.duration = Math.round(nextDuration * 1000) / 1000;
        if (['video', 'audio'].includes(primary.kind)) primary.sourceDuration = primary.duration * primary.speed;
      }
    }
    this.updateDraggedElements();
    this.callbacks.onEdit?.();
  }

  updateDraggedElements() {
    if (!this.drag) return;
    for (const original of this.drag.originals) {
      const clip = this.project.clips.find(item => item.id === original.id);
      const element = this.tracksElement.querySelector(`[data-clip-id="${CSS.escape(original.id)}"]`);
      if (!clip || !element) continue;
      element.style.left = `${clip.start * this.zoom}px`;
      element.style.width = `${Math.max(5, clip.duration * this.zoom)}px`;
      if (clip.track !== original.track) {
        const lane = this.tracksElement.querySelector(`.track-lane[data-track="${clip.track}"]`);
        if (lane) lane.append(element);
        element.className = `timeline-clip track-${clip.track} selected`;
      }
    }
  }

  onPointerUp() {
    if (!this.drag) return;
    const changed = this.drag.started;
    this.drag = null;
    if (changed) this.callbacks.onEditEnd?.({ render: true, rebuild: true });
  }
}
