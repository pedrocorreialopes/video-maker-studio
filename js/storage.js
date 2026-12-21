import { uid, deepClone } from './utils.js';
import { defaultClip } from './presets.js';

const DB_NAME = 'video-maker-studio';
const DB_VERSION = 1;
const PROJECTS = 'projects';
const MEDIA = 'media';

export class StudioStorage {
  constructor() {
    this.db = null;
  }

  async init() {
    if (!globalThis.indexedDB) throw new Error('Este navegador não oferece IndexedDB. Use uma versão atual do Chrome, Edge, Firefox ou Safari.');
    this.db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(PROJECTS)) {
          const store = db.createObjectStore(PROJECTS, { keyPath: 'id' });
          store.createIndex('updatedAt', 'updatedAt');
        }
        if (!db.objectStoreNames.contains(MEDIA)) db.createObjectStore(MEDIA, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error('Falha ao abrir o armazenamento local.'));
      request.onblocked = () => reject(new Error('O armazenamento está bloqueado por outra aba. Feche as outras abas do editor e tente novamente.'));
    });
    this.db.onversionchange = () => this.db.close();
    return this;
  }

  transaction(storeNames, mode = 'readonly') {
    if (!this.db) throw new Error('Armazenamento ainda não inicializado.');
    return this.db.transaction(storeNames, mode);
  }

  static request(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  static complete(transaction) {
    return new Promise((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error || new Error('A operação de armazenamento foi cancelada.'));
    });
  }

  async saveProject(project) {
    const record = deepClone(project);
    record.updatedAt = new Date().toISOString();
    const tx = this.transaction([PROJECTS], 'readwrite');
    tx.objectStore(PROJECTS).put(record);
    await StudioStorage.complete(tx);
    project.updatedAt = record.updatedAt;
    return record;
  }

  async listProjects() {
    const tx = this.transaction([PROJECTS]);
    const projects = await StudioStorage.request(tx.objectStore(PROJECTS).getAll());
    return projects.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async getProject(id) {
    const tx = this.transaction([PROJECTS]);
    return StudioStorage.request(tx.objectStore(PROJECTS).get(id));
  }

  async deleteProject(id) {
    const project = await this.getProject(id);
    const tx = this.transaction([PROJECTS], 'readwrite');
    tx.objectStore(PROJECTS).delete(id);
    await StudioStorage.complete(tx);
    if (project?.media?.length) await this.removeOrphanMedia(project.media.map(item => item.id));
  }

  async saveMedia(media, blob, thumbnailBlob = null) {
    const tx = this.transaction([MEDIA], 'readwrite');
    tx.objectStore(MEDIA).put({ id: media.id, metadata: deepClone(media), blob, thumbnailBlob });
    await StudioStorage.complete(tx);
  }

  async getMedia(id) {
    const tx = this.transaction([MEDIA]);
    return StudioStorage.request(tx.objectStore(MEDIA).get(id));
  }

  async getMediaMany(ids) {
    const unique = [...new Set(ids.filter(Boolean))];
    const tx = this.transaction([MEDIA]);
    const store = tx.objectStore(MEDIA);
    const entries = await Promise.all(unique.map(async id => [id, await StudioStorage.request(store.get(id))]));
    return new Map(entries.filter(([, value]) => value));
  }

  async deleteMedia(id) {
    const tx = this.transaction([MEDIA], 'readwrite');
    tx.objectStore(MEDIA).delete(id);
    await StudioStorage.complete(tx);
  }

  async removeOrphanMedia(ids) {
    const projects = await this.listProjects();
    const used = new Set(projects.flatMap(project => (project.media || []).map(item => item.id)));
    const orphans = [...new Set(ids)].filter(id => !used.has(id));
    if (!orphans.length) return;
    const tx = this.transaction([MEDIA], 'readwrite');
    const store = tx.objectStore(MEDIA);
    orphans.forEach(id => store.delete(id));
    await StudioStorage.complete(tx);
  }

  async duplicateProject(source) {
    const copy = deepClone(source);
    const oldId = copy.id;
    copy.id = uid('project');
    copy.name = `${source.name} — cópia`;
    copy.createdAt = new Date().toISOString();
    copy.updatedAt = copy.createdAt;
    // Media Blobs are intentionally shared by stable IDs; deletion is reference-aware.
    await this.saveProject(copy);
    return { copy, oldId };
  }

  async estimate() {
    if (!navigator.storage?.estimate) return null;
    return navigator.storage.estimate();
  }

  async requestPersistence() {
    if (!navigator.storage?.persist) return false;
    try { return await navigator.storage.persist(); } catch { return false; }
  }
}

export function createProject(options = {}) {
  const now = new Date().toISOString();
  return {
    version: 1,
    id: uid('project'),
    name: options.name || 'Projeto sem título',
    createdAt: now,
    updatedAt: now,
    aspect: options.aspect || '16:9',
    resolution: Number(options.resolution) || 720,
    customWidth: Number(options.customWidth) || 1280,
    customHeight: Number(options.customHeight) || 720,
    fps: Number(options.fps) || 30,
    background: '#10131c',
    media: [],
    clips: [],
    tracks: {
      video: { locked: false, muted: false, hidden: false },
      image: { locked: false, muted: false, hidden: false },
      text: { locked: false, muted: false, hidden: false },
      music: { locked: false, muted: false, hidden: false },
      narration: { locked: false, muted: false, hidden: false },
      sfx: { locked: false, muted: false, hidden: false }
    },
    settings: { snap: true, masterVolume: 1 },
    playhead: 0
  };
}

export function normalizeProject(project) {
  const base = createProject(project || {});
  const normalized = { ...base, ...deepClone(project || {}) };
  normalized.version = 1;
  normalized.media = Array.isArray(normalized.media) ? normalized.media : [];
  normalized.clips = Array.isArray(normalized.clips) ? normalized.clips : [];
  normalized.tracks = { ...base.tracks, ...(normalized.tracks || {}) };
  for (const key of Object.keys(base.tracks)) normalized.tracks[key] = { ...base.tracks[key], ...(normalized.tracks[key] || {}) };
  normalized.settings = { ...base.settings, ...(normalized.settings || {}) };
  normalized.clips = normalized.clips.filter(clip => clip && clip.id && clip.track && Number.isFinite(clip.start) && Number.isFinite(clip.duration));
  return normalized;
}
