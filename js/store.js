import { STORAGE_KEYS, normalizeDni, isSesionDni } from "./config.js";

const mem = new Map();
const IDB_NAME = "pozos-qb";
const IDB_KV = "kv";
const IDB_VER = 1;

function cloneData(value) {
  if (typeof structuredClone === "function") {
    try { return structuredClone(value); } catch { /* JSON */ }
  }
  return JSON.parse(JSON.stringify(value));
}

function read(key, fallback) {
  try {
    if (mem.has(key)) return cloneData(mem.get(key));
  } catch { /* localStorage */ }
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try { mem.set(key, cloneData(value)); } catch { mem.set(key, value); }
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function openIdb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("no_idb"));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_KV)) db.createObjectStore(IDB_KV);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let kvWriteChain = Promise.resolve();
let dbPromise = null;
const queuedWrites = new Map();

function getDb() {
  if (!dbPromise) {
    dbPromise = openIdb().then((db) => {
      const drop = () => { dbPromise = null; };
      db.onclose = drop;
      db.onversionchange = () => { db.close(); drop(); };
      return db;
    }, (err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

function idbPutKv(key, value) {
  const pending = queuedWrites.has(key);
  queuedWrites.set(key, value);
  if (pending) return kvWriteChain;
  const run = async () => {
    const latest = queuedWrites.get(key);
    queuedWrites.delete(key);
    try {
      const db = await getDb();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(IDB_KV, "readwrite");
        tx.objectStore(IDB_KV).put(latest, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
    } catch {
      dbPromise = null;
    }
  };
  kvWriteChain = kvWriteChain.then(run, run);
  return kvWriteChain;
}

async function idbGetKv(key) {
  try {
    const db = await getDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_KV, "readonly");
      const req = tx.objectStore(IDB_KV).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } catch {
    dbPromise = null;
    return undefined;
  }
}

function persistList(key, list) {
  const snapshot = cloneData(list);
  mem.set(key, snapshot);
  idbPutKv(key, { at: Date.now(), list: snapshot });
  return true;
}

export const store = {
  getCola() {
    const list = mem.get(STORAGE_KEYS.cola);
    return Array.isArray(list) ? cloneData(list) : [];
  },
  hasCola(clientId) {
    const list = mem.get(STORAGE_KEYS.cola);
    return Array.isArray(list) && list.some((r) => r?.clientId === clientId);
  },
  countCola(type) {
    const list = mem.get(STORAGE_KEYS.cola);
    return Array.isArray(list) ? list.filter((r) => !type || r?.type === type).length : 0;
  },
  upsertCola(record) {
    const cola = this.getCola().filter((r) => r.clientId !== record.clientId);
    cola.unshift(record);
    persistList(STORAGE_KEYS.cola, cola);
    return cola;
  },
  removeCola(clientId) {
    persistList(STORAGE_KEYS.cola, this.getCola().filter((r) => r.clientId !== clientId));
  },
  getHistorial() {
    const list = mem.get(STORAGE_KEYS.historial);
    return Array.isArray(list) ? cloneData(list) : [];
  },
  pushHistorial(record) {
    const list = this.getHistorial().filter((r) => r.clientId !== record.clientId);
    list.unshift({ ...record, savedAt: Date.now() });
    persistList(STORAGE_KEYS.historial, list);
  },
  getEstado() {
    const map = mem.get(STORAGE_KEYS.estado);
    return map && typeof map === "object" ? cloneData(map) : {};
  },
  setEstadoBano(codigo, payload) {
    const map = this.getEstado();
    map[codigo] = payload;
    mem.set(STORAGE_KEYS.estado, map);
    idbPutKv(STORAGE_KEYS.estado, map);
    write(STORAGE_KEYS.estado, map);
    return map;
  },
  getDraft() {
    const draft = mem.get(STORAGE_KEYS.borrador);
    return draft && typeof draft === "object" ? cloneData(draft) : null;
  },
  setDraft(data) {
    const snapshot = data && typeof data === "object" ? { ...data, updatedAt: Date.now() } : null;
    mem.set(STORAGE_KEYS.borrador, snapshot);
    idbPutKv(STORAGE_KEYS.borrador, snapshot);
    return snapshot;
  },
  clearDraft() {
    mem.delete(STORAGE_KEYS.borrador);
    idbPutKv(STORAGE_KEYS.borrador, null);
  },
  getPrefs() {
    return read(STORAGE_KEYS.prefs, { scriptUrl: "" });
  },
  setPrefs(patch) {
    write(STORAGE_KEYS.prefs, { ...this.getPrefs(), ...patch });
  },
  getSesion() {
    const local = read(STORAGE_KEYS.sesion, null);
    const dni = normalizeDni(local?.dni || local?.id);
    return isSesionDni(dni) && local?.auth === "server" ? local : null;
  },
  getSesionDni() {
    const local = read(STORAGE_KEYS.sesion, null);
    const fromStore = normalizeDni(local?.dni || local?.id);
    return isSesionDni(fromStore) ? fromStore : "";
  },
  setSesion(s) {
    const dni = normalizeDni(s?.dni || s?.id);
    if (!isSesionDni(dni)) return false;
    const sesion = {
      v: 3,
      dni,
      nombre: String(s.nombre || "").trim(),
      nombreCompleto: String(s.nombreCompleto || s.nombre || "").trim(),
      cargo: String(s.cargo || "").trim(),
      auth: "server",
      at: Date.now(),
    };
    idbPutKv(STORAGE_KEYS.sesion, sesion);
    return write(STORAGE_KEYS.sesion, sesion);
  },
  clearSesion() {
    write(STORAGE_KEYS.sesion, null);
    idbPutKv(STORAGE_KEYS.sesion, null);
  },
  getCuentas() {
    const map = read(STORAGE_KEYS.cuentas, {});
    return map && typeof map === "object" ? map : {};
  },
  getCuenta(dni) {
    return this.getCuentas()[normalizeDni(dni)] || null;
  },
  setCuenta(dni, cuenta) {
    const map = this.getCuentas();
    map[normalizeDni(dni)] = cuenta;
    write(STORAGE_KEYS.cuentas, map);
    idbPutKv(STORAGE_KEYS.cuentas, map);
  },
  removeCuenta(dni) {
    const map = this.getCuentas();
    delete map[normalizeDni(dni)];
    write(STORAGE_KEYS.cuentas, map);
    idbPutKv(STORAGE_KEYS.cuentas, map);
  },
  getScriptUrl() {
    return (this.getPrefs().scriptUrl || localStorage.getItem(STORAGE_KEYS.scriptUrl) || "").trim();
  },
  setScriptUrl(url) {
    const clean = String(url || "").trim();
    this.setPrefs({ scriptUrl: clean });
    try { localStorage.setItem(STORAGE_KEYS.scriptUrl, clean); } catch { /* modo privado */ }
    idbPutKv(STORAGE_KEYS.scriptUrl, clean);
  },
  whenSaved() {
    return kvWriteChain.catch(() => {});
  },
  noteFlush() {
    idbPutKv("page_flush_at", Date.now());
  },
  checkpoint() {
    const cola = mem.get(STORAGE_KEYS.cola);
    if (Array.isArray(cola)) persistList(STORAGE_KEYS.cola, cola);
    const hist = mem.get(STORAGE_KEYS.historial);
    if (Array.isArray(hist)) persistList(STORAGE_KEYS.historial, hist);
    const estado = mem.get(STORAGE_KEYS.estado);
    if (estado) idbPutKv(STORAGE_KEYS.estado, estado);
    const draft = mem.get(STORAGE_KEYS.borrador);
    if (draft) idbPutKv(STORAGE_KEYS.borrador, draft);
  },
  async applyBackgroundConfirms() {
    const box = await idbGetKv("cola_confirmados");
    const items = Array.isArray(box?.items) ? box.items : [];
    if (!items.length) return;
    const seen = new Set();
    for (const item of items) {
      const id = String(item?.clientId || "");
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const row = this.getCola().find((r) => r.clientId === id);
      if (row) {
        this.pushHistorial({ ...row, duplicate: !!item.duplicate, confirmed: true });
        this.removeCola(id);
      }
    }
    const again = await idbGetKv("cola_confirmados");
    const left = (Array.isArray(again?.items) ? again.items : []).filter((item) => item && !seen.has(item.clientId));
    await idbPutKv("cola_confirmados", { at: Date.now(), items: left });
  },
  async restore() {
    if (read(STORAGE_KEYS.sesion, undefined) === undefined) {
      const saved = await idbGetKv(STORAGE_KEYS.sesion);
      if (saved?.dni) write(STORAGE_KEYS.sesion, saved);
    }
    if (read(STORAGE_KEYS.cuentas, undefined) === undefined) {
      const savedCuentas = await idbGetKv(STORAGE_KEYS.cuentas);
      if (savedCuentas && typeof savedCuentas === "object") write(STORAGE_KEYS.cuentas, savedCuentas);
    }
    const cola = await idbGetKv(STORAGE_KEYS.cola);
    const colaList = Array.isArray(cola) ? cola : cola?.list;
    if (Array.isArray(colaList)) mem.set(STORAGE_KEYS.cola, colaList);
    const hist = await idbGetKv(STORAGE_KEYS.historial);
    const histList = Array.isArray(hist) ? hist : hist?.list;
    if (Array.isArray(histList)) mem.set(STORAGE_KEYS.historial, histList);
    const estado = await idbGetKv(STORAGE_KEYS.estado);
    if (estado && typeof estado === "object") {
      mem.set(STORAGE_KEYS.estado, estado);
      write(STORAGE_KEYS.estado, estado);
    } else {
      const local = read(STORAGE_KEYS.estado, {});
      if (local && typeof local === "object") mem.set(STORAGE_KEYS.estado, local);
    }
    const draft = await idbGetKv(STORAGE_KEYS.borrador);
    if (draft && typeof draft === "object") mem.set(STORAGE_KEYS.borrador, draft);
    try { await this.applyBackgroundConfirms(); } catch { /* la cola local sigue */ }
    if (!this.getScriptUrl()) {
      const savedUrl = await idbGetKv(STORAGE_KEYS.scriptUrl);
      if (typeof savedUrl === "string" && savedUrl.trim()) this.setScriptUrl(savedUrl);
    }
  },
};
