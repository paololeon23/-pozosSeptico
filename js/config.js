export const APP_VERSION = "1.1.14";
export const CACHE_NAME = "pozos-qb-v19";
export const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbx3Pe0rbvy4KXIWkjlDd5VnbixTBPc8QB05GZrEYCmMxem4YxB9yyjL8lrKm6a8rWYPfA/exec";
export const APP_NAME = "Inspección de pozos sépticos";
export const FORM_CODE = "SUCCION-BANOS";
export const PASS_MIN = 6;

export const APP_ASSETS = [
  "./",
  "./index.html",
  "./qr.html",
  "./manifest.webmanifest",
  "./sw.js",
  "./css/app.css",
  "./js/app.js",
  "./js/config.js",
  "./js/device.js",
  "./js/store.js",
  "./js/sync.js",
  "./js/calc.js",
  "./js/auth.js",
  "./js/image.js",
  "./js/updates.js",
  "./js/install.js",
  "./js/vendor/qrcode.js",
  "./data/config.json",
  "./data/banos.json",
  "./data/supervisors.json",
  "./assets/logo-qberries.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/apple-touch-icon.png",
];

export const TZ = "America/Lima";

export const STORAGE_KEYS = {
  cola: "cola_pendiente",
  historial: "historial_enviados",
  estado: "estado_banos",
  borrador: "borrador_inspeccion",
  prefs: "preferencias",
  sesion: "sesion_reportante",
  scriptUrl: "apps_script_url",
  cuentas: "cuentas_acceso",
};

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function nowParts(timeZone = TZ) {
  const d = new Date();
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
  const ms = String(d.getMilliseconds()).padStart(3, "0");
  return {
    fecha: `${parts.year}-${parts.month}-${parts.day}`,
    hora: `${parts.hour}:${parts.minute}:${parts.second}.${ms}`,
    iso: d.toISOString(),
    ms: d.getTime(),
    timeZone,
  };
}

export function todayKey(timeZone = TZ) {
  return nowParts(timeZone).fecha;
}

export function formatFechaEs(iso) {
  const s = String(iso || "").slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return s;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function normalizeDni(raw) {
  const text = String(raw || "").trim();
  const eight = text.match(/\d{8}/);
  if (eight) return eight[0];
  return text.replace(/\D/g, "");
}

export function isSesionDni(raw) {
  return /^\d{8}$/.test(normalizeDni(raw));
}
