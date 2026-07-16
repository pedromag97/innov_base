// Fila local ("outbox") de retornos por enviar.
//
// No terreno (45/38/64) há zonas rurais sem sinal. Se um retorno falhasse por
// falta de rede, a equipa perdia o trabalho e voltava ao WhatsApp. Aqui o
// retorno — campos + ficheiros — fica guardado no telemóvel e sobe sozinho
// quando a rede volta.
//
// Porquê IndexedDB e não localStorage: os ficheiros do retorno chegam aos
// 750 MB; o localStorage é síncrono, só guarda strings e tem ~5 MB. O
// IndexedDB guarda Blobs/File nativamente, de forma assíncrona.
//
// Idempotência: cada retorno leva um `uuid`. Se um envio chega ao servidor mas
// a resposta se perde (rede cai a seguir), o reenvio traz o mesmo uuid e o
// servidor devolve o retorno existente em vez de duplicar (ver returns.js).
import { api } from '../api.js';

const DB_NAME = 'fieldbase-outbox';
const STORE = 'returns';
export const OUTBOX_CHANGED = 'fc-outbox-changed';

// Erros de rede/tempo-limite: vale a pena voltar a tentar (é o caso do terreno).
// Outros (400/403/404) não melhoram com repetição — marcam-se como falhados.
const NETWORK_ERR = /rede|network|demasiado|timeout|failed to fetch|load failed/i;
const MAX_ATTEMPTS = 40; // rede que nunca volta não fica a tentar para sempre

let dbPromise = null;
function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('IndexedDB indisponível')); return; }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'uuid' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const asPromise = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

function emitChanged() {
  try { window.dispatchEvent(new Event(OUTBOX_CHANGED)); } catch { /* SSR/none */ }
}

// Suportado? (browsers muito antigos podem não ter IndexedDB.)
export function outboxSupported() {
  return typeof indexedDB !== 'undefined';
}

export async function enqueueReturn(record) {
  const db = await openDb();
  await asPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).put(record));
  emitChanged();
  return record.uuid;
}

export async function listReturns() {
  const db = await openDb();
  const all = await asPromise(db.transaction(STORE, 'readonly').objectStore(STORE).getAll());
  return all.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export async function countReturns() {
  try {
    const db = await openDb();
    return await asPromise(db.transaction(STORE, 'readonly').objectStore(STORE).count());
  } catch { return 0; }
}

export async function removeReturn(uuid) {
  const db = await openDb();
  await asPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).delete(uuid));
  emitChanged();
}

async function patchReturn(uuid, patch) {
  const db = await openDb();
  const rec = await asPromise(db.transaction(STORE, 'readonly').objectStore(STORE).get(uuid));
  if (!rec) return;
  await asPromise(db.transaction(STORE, 'readwrite').objectStore(STORE).put({ ...rec, ...patch }));
  emitChanged();
}

// Repor um retorno falhado para voltar a tentar (botão manual no terreno).
export async function retryReturn(uuid) {
  await patchReturn(uuid, { failed: false, lastError: null });
  return flushOutbox();
}

function buildFormData(rec) {
  const fd = new FormData();
  fd.append('client_uuid', rec.uuid);
  for (const [k, v] of Object.entries(rec.fields || {})) {
    if (v != null && v !== '') fd.append(k, v);
  }
  for (const f of rec.files || []) fd.append('files', f, f.name);
  return fd;
}

// Envia UM retorno (o acabado de guardar), reportando a % — usado no ecrã de
// retorno logo após guardar, para manter o feedback de progresso de sempre.
export async function flushOne(uuid, onProgress) {
  const rec = (await listReturns()).find((r) => r.uuid === uuid);
  if (!rec) return { ok: true };                       // já foi enviado
  if (!navigator.onLine) return { ok: false, offline: true };
  try {
    const response = await api.submitReturn(rec.workId, buildFormData(rec), onProgress);
    await removeReturn(uuid);
    return { ok: true, response };
  } catch (err) {
    const network = NETWORK_ERR.test(err.message || '');
    await patchReturn(uuid, { attempts: (rec.attempts || 0) + 1, lastError: err.message, failed: !network });
    return { ok: false, error: err, network };
  }
}

// Envia toda a fila (chamado ao arrancar, ao voltar a rede e periodicamente).
// Single-flight: nunca corre duas vezes em simultâneo (evita duplicar tentativas).
let flushing = false;
export async function flushOutbox() {
  if (flushing || !navigator.onLine || !outboxSupported()) return;
  flushing = true;
  try {
    for (const rec of await listReturns()) {
      if (rec.failed || (rec.attempts || 0) >= MAX_ATTEMPTS) continue; // não insistir
      try {
        await api.submitReturn(rec.workId, buildFormData(rec));
        await removeReturn(rec.uuid);
      } catch (err) {
        const network = NETWORK_ERR.test(err.message || '');
        const attempts = (rec.attempts || 0) + 1;
        await patchReturn(rec.uuid, { attempts, lastError: err.message, failed: !network || attempts >= MAX_ATTEMPTS });
        if (network) break; // sem rede agora — não adianta tentar os seguintes
      }
    }
  } finally {
    flushing = false;
  }
}
