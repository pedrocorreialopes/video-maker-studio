// ============================================================
// Video Maker Studio – camada de persistência (IndexedDB)
// Projetos (JSON) + arquivos de mídia (Blob) + preferências (kv)
// ============================================================
const DB_NAME = 'vms-studio';
const DB_VERSION = 1;

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) { reject(new Error('IndexedDB não disponível neste navegador.')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Falha ao abrir o banco local.'));
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    try { result = fn(s); } catch (err) { reject(err); return; }
    t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
    t.onerror = () => reject(t.error || new Error('Erro no banco local.'));
    t.onabort = () => reject(t.error || new Error('Operação cancelada no banco local.'));
  }));
}
const reqWrap = (req) => ({ __req: req });

// ---------- Projetos ----------
export async function listProjects() {
  const rows = await tx('projects', 'readonly', (s) => reqWrap(s.getAll()));
  return (rows || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}
export async function getProject(id) {
  return tx('projects', 'readonly', (s) => reqWrap(s.get(id)));
}
export async function putProject(project) {
  await tx('projects', 'readwrite', (s) => s.put(project));
  return project;
}
export async function deleteProject(id) {
  await tx('projects', 'readwrite', (s) => s.delete(id));
  // Remove mídias que não são usadas por nenhum outro projeto
  const projects = await listProjects();
  const used = new Set();
  projects.forEach((p) => (p.media || []).forEach((m) => used.add(m.id)));
  const ids = await tx('media', 'readonly', (s) => reqWrap(s.getAllKeys()));
  for (const mid of ids || []) {
    if (!used.has(mid)) await tx('media', 'readwrite', (s) => s.delete(mid));
  }
}

// ---------- Mídias (Blobs) ----------
export async function putMediaBlob(id, blob) {
  await tx('media', 'readwrite', (s) => s.put({ id, blob }));
}
export async function getMediaBlob(id) {
  const row = await tx('media', 'readonly', (s) => reqWrap(s.get(id)));
  return row ? row.blob : null;
}
export async function deleteMediaBlob(id) {
  await tx('media', 'readwrite', (s) => s.delete(id));
}

// ---------- kv (preferências, último projeto aberto) ----------
export async function kvGet(key, fallback = null) {
  try {
    const row = await tx('kv', 'readonly', (s) => reqWrap(s.get(key)));
    return row ? row.value : fallback;
  } catch { return fallback; }
}
export async function kvSet(key, value) {
  try { await tx('kv', 'readwrite', (s) => s.put({ key, value })); } catch { /* silencioso */ }
}

/** Solicita armazenamento persistente para proteger os projetos (quando suportado) */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted?.();
      if (!already) await navigator.storage.persist();
    }
  } catch { /* opcional */ }
}
