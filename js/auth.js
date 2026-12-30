import { APP_VERSION, APPS_SCRIPT_URL, PASS_MIN, normalizeDni, isSesionDni } from "./config.js";
import { store } from "./store.js";

const AUTH_TIMEOUT_MS = 20000;
const LOCAL_ROUNDS = 120000;

function fail(error, code = "ERROR") {
  return { ok: false, error, code };
}

function bytesToHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function sameHex(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function deriveLocal(pass, saltHex, rounds = LOCAL_ROUNDS) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: hexToBytes(saltHex), iterations: rounds, hash: "SHA-256" },
    key,
    256,
  );
  return bytesToHex(bits);
}

export async function rememberAccount(dniRaw, nombre, password) {
  const dni = normalizeDni(dniRaw);
  const pass = String(password || "").trim();
  if (!isSesionDni(dni) || !pass) return false;
  const salt = bytesToHex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await deriveLocal(pass, salt);
  store.setCuenta(dni, { dni, nombre: String(nombre || "").trim(), salt, hash, rounds: LOCAL_ROUNDS, at: Date.now() });
  return true;
}

export function forgetAccount(dniRaw) {
  const dni = normalizeDni(dniRaw);
  if (dni) store.removeCuenta(dni);
}

async function verifyLocal(dni, password) {
  const acc = store.getCuenta(dni);
  if (!acc?.salt || !acc?.hash) return null;
  const hash = await deriveLocal(password, acc.salt, Number(acc.rounds) || LOCAL_ROUNDS);
  if (!sameHex(hash, String(acc.hash))) return fail("DNI o contraseña incorrectos", "BAD_PASS");
  return { ok: true, dni, nombre: acc.nombre || "", mustChange: false, local: true };
}

function localOrOffline(dni, password, missingUrl) {
  return verifyLocal(dni, password).then((local) => {
    if (local?.ok) return local;
    if (local?.code === "BAD_PASS") return local;
    if (missingUrl) return fail("El primer ingreso necesita la URL de Apps Script.", "NO_URL");
    return fail("El primer ingreso necesita internet. Después entra sin señal.", "OFFLINE");
  });
}

async function callApi(action, data) {
  const url = store.getScriptUrl() || APPS_SCRIPT_URL;
  if (!url) return fail("El primer ingreso necesita la URL de Apps Script.", "NO_URL");
  if (navigator.onLine === false) return fail("Sin internet. Intente cuando tenga señal.", "OFFLINE");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), AUTH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, ...data, clientVersion: APP_VERSION }),
      cache: "no-store",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: ctrl.signal,
    });
    if (!res.ok) return fail("No se pudo conectar con el servidor.", "OFFLINE");
    const json = JSON.parse(await res.text());
    if (json.error === "lock_timeout") return fail("El servidor está ocupado. Intente de nuevo.", "BUSY");
    if (json.error === "peticion_desconocida") return fail("El servicio no está disponible. Intente más tarde.", "OLD_API");
    return json;
  } catch {
    return fail("No se pudo conectar con el servidor.", "OFFLINE");
  } finally {
    clearTimeout(timer);
  }
}

export function checkNewPassword(dni, pass, confirm, current = "") {
  if (pass.length < PASS_MIN) return `La contraseña debe tener al menos ${PASS_MIN} caracteres.`;
  if (pass === dni) return "Elija una contraseña distinta a su DNI.";
  if (current && pass === current) return "La nueva contraseña debe ser distinta a la actual.";
  if (pass !== confirm) return "Las contraseñas no coinciden.";
  return "";
}

export async function login(dniRaw, passRaw) {
  const dni = normalizeDni(dniRaw);
  const password = String(passRaw || "").trim();
  if (!isSesionDni(dni) || !password) return fail("Escriba el DNI de 8 números y la contraseña.", "INPUT");
  const url = store.getScriptUrl() || APPS_SCRIPT_URL;
  const canCall = !!url && navigator.onLine !== false;
  if (!canCall) return localOrOffline(dni, password, !url);
  const json = await callApi("verificarAcceso", { dni, password });
  if (json.ok) {
    if (!json.mustChange) await rememberAccount(dni, json.nombre || "", password);
    return json;
  }
  if (json.code === "NO_USER" || json.code === "INACTIVE") {
    forgetAccount(dni);
    return json;
  }
  if (json.code === "BAD_PASS" || json.code === "LOCKED" || json.code === "DNI" || json.code === "PASS" || json.code === "INPUT") {
    return json;
  }
  return localOrOffline(dni, password, false);
}

export async function changePassword({ dni: dniRaw, current, next, nombre = "" }) {
  const dni = normalizeDni(dniRaw);
  const currentPassword = String(current || "").trim();
  const password = String(next || "").trim();
  if (!isSesionDni(dni)) return fail("Escriba un DNI de 8 números.", "DNI");
  if (!currentPassword) return fail("Ingrese la contraseña actual.", "CURRENT");
  const invalid = checkNewPassword(dni, password, password, currentPassword);
  if (invalid) return fail(invalid, "INPUT");
  const json = await callApi("setPassword", { dni, currentPassword, password, nombre });
  if (json.ok) await rememberAccount(dni, json.nombre || nombre, password);
  return json;
}
