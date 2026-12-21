// ============================================================
// Video Maker Studio – utilitários gerais
// ============================================================
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

let _uid = 0;
export function uid(prefix = 'id') {
  _uid += 1;
  return `${prefix}_${Date.now().toString(36)}_${_uid.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const round = (v, p = 2) => { const m = 10 ** p; return Math.round(v * m) / m; };

export function deepClone(obj) {
  if (typeof structuredClone === 'function') {
    try { return structuredClone(obj); } catch { /* fallback */ }
  }
  return JSON.parse(JSON.stringify(obj));
}

export function escapeHtml(str = '') {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Formata segundos como MM:SS.d (ou HH:MM:SS.d quando necessário) */
export function fmtTime(sec, showTenths = true) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const t = Math.floor((sec - Math.floor(sec)) * 10);
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  const base = h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
  return showTenths ? `${base}.${t}` : base;
}

/** Converte "mm:ss", "mm:ss.d" ou segundos em número */
export function parseTime(str) {
  if (typeof str === 'number') return str;
  const s = String(str || '').trim().replace(',', '.');
  if (!s) return 0;
  if (!s.includes(':')) return Math.max(0, parseFloat(s) || 0);
  const parts = s.split(':').map((p) => parseFloat(p) || 0);
  if (parts.length === 2) return Math.max(0, parts[0] * 60 + parts[1]);
  if (parts.length === 3) return Math.max(0, parts[0] * 3600 + parts[1] * 60 + parts[2]);
  return 0;
}

export function fmtBytes(bytes = 0) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

export function fmtDurationShort(sec) {
  if (!isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}m${s ? ` ${s}s` : ''}`;
}

export function debounce(fn, ms = 200) {
  let t = null;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(t);
  wrapped.flush = (...args) => { clearTimeout(t); fn(...args); };
  return wrapped;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15000);
}

export function safeFilename(name = 'video') {
  return name.toString().trim().replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').slice(0, 80) || 'video';
}

// ---------- Toasts ----------
export function toast(message, type = 'info', ms = 3200) {
  const root = $('#toastRoot');
  if (!root) return;
  const icons = { info: 'fa-circle-info', ok: 'fa-circle-check', error: 'fa-triangle-exclamation', warn: 'fa-circle-exclamation' };
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const ic = document.createElement('i');
  ic.className = `fa-solid ${icons[type] || icons.info}`;
  const span = document.createElement('span');
  span.textContent = message;
  el.append(ic, span);
  root.appendChild(el);
  const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 220); };
  const timer = setTimeout(remove, ms);
  el.addEventListener('click', () => { clearTimeout(timer); remove(); });
}

// ---------- Modais ----------
const modalStack = [];

export function openModal({ title = '', icon = 'fa-window-maximize', body = '', footer = '', wide = false, closable = true, onMount = null, className = '' }) {
  const root = $('#modalRoot');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const modal = document.createElement('div');
  modal.className = `modal ${wide ? 'wide' : ''} ${className}`.trim();
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = `
    <div class="modal-head">
      <h3><i class="fa-solid ${icon}"></i><span class="modal-title-text"></span></h3>
      ${closable ? '<button class="icon-btn modal-x" aria-label="Fechar" title="Fechar"><i class="fa-solid fa-xmark"></i></button>' : ''}
    </div>
    <div class="modal-body"></div>
    ${footer ? '<div class="modal-foot"></div>' : ''}`;
  modal.querySelector('.modal-title-text').textContent = title;
  modal.querySelector('.modal-body').innerHTML = body;
  if (footer) modal.querySelector('.modal-foot').innerHTML = footer;
  backdrop.appendChild(modal);
  root.appendChild(backdrop);

  let closed = false;
  const handle = {
    el: modal,
    body: modal.querySelector('.modal-body'),
    foot: modal.querySelector('.modal-foot'),
    close(result) {
      if (closed) return;
      closed = true;
      const idx = modalStack.indexOf(handle);
      if (idx >= 0) modalStack.splice(idx, 1);
      backdrop.remove();
      handle.onClose?.(result);
    },
    onClose: null,
  };
  modalStack.push(handle);
  if (closable) {
    modal.querySelector('.modal-x')?.addEventListener('click', () => handle.close());
    backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) handle.close(); });
  }
  if (typeof onMount === 'function') onMount(handle);
  return handle;
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modalStack.length) {
    const top = modalStack[modalStack.length - 1];
    if (top.el.querySelector('.modal-x')) { e.stopPropagation(); top.close(); }
  }
}, true);

export function confirmDialog({ title = 'Confirmar', message = '', okLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false, icon = 'fa-circle-question' }) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      icon: danger ? 'fa-triangle-exclamation' : icon,
      body: `<p>${escapeHtml(message).replace(/\n/g, '<br>')}</p>`,
      footer: `<button class="btn" data-act="cancel">${escapeHtml(cancelLabel)}</button>
               <button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok">${escapeHtml(okLabel)}</button>`,
      onMount(h) {
        h.onClose = (r) => resolve(r === 'ok');
        h.foot.querySelector('[data-act="cancel"]').addEventListener('click', () => h.close('cancel'));
        h.foot.querySelector('[data-act="ok"]').addEventListener('click', () => h.close('ok'));
        h.foot.querySelector('[data-act="ok"]').focus();
      },
    });
  });
}

export function promptDialog({ title = 'Digite', label = '', value = '', okLabel = 'OK', placeholder = '' }) {
  return new Promise((resolve) => {
    const m = openModal({
      title,
      icon: 'fa-pen',
      body: `<div class="field"><label>${escapeHtml(label)}</label><input type="text" id="promptInput" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" maxlength="120"></div>`,
      footer: `<button class="btn" data-act="cancel">Cancelar</button><button class="btn primary" data-act="ok">${escapeHtml(okLabel)}</button>`,
      onMount(h) {
        const input = h.body.querySelector('#promptInput');
        h.onClose = (r) => resolve(r === 'ok' ? input.value.trim() : null);
        const ok = () => h.close('ok');
        h.foot.querySelector('[data-act="cancel"]').addEventListener('click', () => h.close('cancel'));
        h.foot.querySelector('[data-act="ok"]').addEventListener('click', ok);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter') ok(); });
        setTimeout(() => { input.focus(); input.select(); }, 30);
      },
    });
  });
}

// ---------- helpers de DOM ----------
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'html') node.innerHTML = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'dataset') Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export function svgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Interpolação suave usada nas animações */
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
export const easeOut = (t) => 1 - (1 - t) ** 3;
export const easeIn = (t) => t ** 3;

/** Gera um índice de ticks "bonito" para a régua (1, 2, 5 × 10^n) */
export function niceStep(minPx, pxPerSec) {
  const target = minPx / pxPerSec; // segundos desejados entre ticks
  const pow = 10 ** Math.floor(Math.log10(target));
  const candidates = [1, 2, 5, 10].map((n) => n * pow);
  return candidates.find((c) => c >= target) || pow * 10;
}

export function isTypingTarget(target) {
  if (!target) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
