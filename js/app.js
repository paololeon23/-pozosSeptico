import {
  APP_NAME,
  APP_VERSION,
  APPS_SCRIPT_URL,
  PASS_MIN,
  formatFechaEs,
  isSesionDni,
  normalizeDni,
  nowParts,
  uuid,
} from "./config.js";
import { calcular, claseNivel, clasePrioridad, formatM3, formatPct, parsePorcentaje } from "./calc.js";
import { login, changePassword, checkNewPassword, rememberAccount } from "./auth.js";
import { bindAppHeight, bindFieldLock, isFieldDevice, preventBounce } from "./device.js";
import { store } from "./store.js";
import { armBackgroundSync, consultaGuardados, flushNow, saveAndSync, startAutoSync, warmServer } from "./sync.js";
import { applyUpdate, watchUpdates } from "./updates.js";
import { buildInspeccionImage, buildMatrizImage, fileNameInspeccion, fileNameMatriz } from "./image.js";
import {
  installUrl,
  isStandalone,
  runInstallPrompt,
  shouldOfferInstall,
} from "./install.js";

const WIFI_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"></path><path d="M2 8.82a15 15 0 0 1 20 0"></path><path d="M5 12.859a10 10 0 0 1 14 0"></path><path d="M8.5 16.429a5 5 0 0 1 7 0"></path></svg>`;
const WIFI_OFF_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h.01"></path><path d="M8.5 16.429a5 5 0 0 1 7 0"></path><path d="m2 2 20 20"></path><path d="M5 12.859a10 10 0 0 1 5.17-2.69"></path><path d="M10.71 5.05A16 16 0 0 1 22.58 9"></path></svg>`;
const ELLIPSIS_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="1"></circle><circle cx="19" cy="12" r="1"></circle><circle cx="5" cy="12" r="1"></circle></svg>`;
const IMG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect><circle cx="9" cy="9" r="2"></circle><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path></svg>`;
const ARROW_SVG = `<svg class="cselect-arrow" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>`;
const MESES_CORTO = ["ENE", "FEB", "MAR", "ABR", "MAY", "JUN", "JUL", "AGO", "SEP", "OCT", "NOV", "DIC"];
const MESES_LARGO = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const FUNDOS = [
  { id: "1", nombre: "Licapa I", fundo: "Fundo 1", etapa: "ETAPA 1" },
  { id: "2", nombre: "Licapa II", fundo: "Fundo 2", etapa: "ETAPA 2" },
];

const busy = new Set();
const PAGE_SIZE = 5;
const DAY_MS = 24 * 60 * 60 * 1000;

const state = {
  view: "boot",
  cfg: null,
  people: new Map(),
  banos: [],
  draft: emptyDraft(),
  online: navigator.onLine,
  sending: 0,
  toast: "",
  authDni: "",
  firstLogin: null,
  fabOpen: false,
  imgUrl: "",
  imgFile: null,
  histPage: 1,
  query: emptyQuery(),
  cal: null,
};

function emptyQuery() {
  return {
    fundo: "",
    n: "",
    codigo: "",
    desde: "",
    hasta: "",
    page: 1,
    rows: [],
    searched: false,
    loading: false,
    error: "",
  };
}

function fundoDeEtapa(etapa) {
  const text = String(etapa || "");
  if (/\b2\b/.test(text) || /ETAPA\s*2/i.test(text) || /Fundo\s*2/i.test(text)) return FUNDOS[1];
  if (/\b1\b/.test(text) || /ETAPA\s*1/i.test(text) || /Fundo\s*1/i.test(text)) return FUNDOS[0];
  return null;
}

function fundoById(id) {
  return FUNDOS.find((row) => row.id === String(id || "")) || null;
}

function emptyDraft(bano = null) {
  const fundo = fundoDeEtapa(bano?.etapa);
  return {
    n: bano?.n || "",
    codigo: bano?.codigo || "",
    fundo: fundo?.id || "",
    etapa: bano?.etapa || "",
    capacidad: bano?.capacidad ?? "",
    tipo: bano?.tipo || "",
    ubicacion: bano?.ubicacion || "",
    porcentaje: "",
    observaciones: "",
  };
}

function withFundo(draft) {
  const next = { ...emptyDraft(), ...draft };
  const fundo = fundoById(next.fundo) || fundoDeEtapa(next.etapa);
  if (fundo) {
    next.fundo = fundo.id;
    next.etapa = fundo.etapa;
  }
  return next;
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function render(html) {
  document.getElementById("app").innerHTML = html;
}

function session() {
  return store.getSesion();
}

function personName(row) {
  return String(row?.nombreCompleto || row?.nombre || "").trim();
}

function findPerson(dni) {
  return state.people.get(normalizeDni(dni)) || null;
}

function mapCatalog(catalog) {
  const map = new Map();
  const byDni = catalog?.byDni && typeof catalog.byDni === "object" ? catalog.byDni : catalog;
  if (!byDni || typeof byDni !== "object") return map;
  for (const [dni, row] of Object.entries(byDni)) {
    const id = normalizeDni(dni);
    if (!isSesionDni(id) || !row || typeof row !== "object") continue;
    map.set(id, { nombre: String(row.nombre || "").trim(), cargo: String(row.cargo || "").trim() });
  }
  return map;
}

function pendingCount() {
  return store.countCola("inspeccion");
}

function padPend(n) {
  return String(n || 0).padStart(2, "0");
}

function connLabel() {
  if (!state.online) return "Sin internet";
  return state.sending ? "Enviando…" : "En línea";
}

function statusCard() {
  const online = state.online;
  return `<div class="header-status-card ${online ? "is-online" : "is-offline"}" id="header-status-card" aria-live="polite">
    <div class="header-status-ring" aria-hidden="true">
      <span class="header-status-ring-inner">${online ? WIFI_SVG : WIFI_OFF_SVG}</span>
    </div>
    <div class="header-status-body">
      <div class="header-status-pend">Pendientes: <span class="header-status-pend-num">${padPend(pendingCount())}</span></div>
      <div class="header-status-conn">
        <span class="header-status-conn-dot" aria-hidden="true"></span>
        <span class="header-status-conn-text">${connLabel()}</span>
      </div>
    </div>
  </div>`;
}

function appBar({ title, sub = "", back = "" } = {}) {
  const lead = back
    ? `<button class="back-btn" data-act="${esc(back)}" type="button" aria-label="Volver">‹</button>`
    : `<img src="./assets/logo-qberries.png" alt="" width="32" height="32" style="border-radius:8px" />`;
  return `<header class="appbar">
    <div class="header-top-row">
      <div class="appbar-lead">${lead}</div>
      <div class="header-title-wrap">
        <div class="appbar-titles">
          <span class="kicker">Q BERRIES · SSOMA</span>
          <h1>${esc(title || APP_NAME)}</h1>
          ${sub ? `<p>${esc(sub)}</p>` : ""}
        </div>
      </div>
      ${statusCard()}
    </div>
  </header>`;
}

function fechaRing() {
  const t = nowParts();
  const year = Number(t.fecha.slice(0, 4));
  const month = Number(t.fecha.slice(5, 7));
  const day = Number(t.fecha.slice(8, 10));
  const DAY_MS = 86400000;
  const yearStart = Date.UTC(year, 0, 1);
  const days = Math.round((Date.UTC(year + 1, 0, 1) - yearStart) / DAY_MS);
  const dayOfYear = Math.round((Date.UTC(year, month - 1, day) - yearStart) / DAY_MS) + 1;
  const deg = Math.round((dayOfYear / days) * 360);
  const tip = `Estamos en ${MESES_LARGO[month - 1]} — día ${dayOfYear} de ${days} del año`;
  return `<div class="fecha-ring-widget fecha-ring-widget--fab" id="fecha-ring-widget" data-act="toggle-fecha-ring" role="button" tabindex="0" aria-label="Fecha de hoy" title="${esc(tip)}">
    <div class="fecha-ring-circle" aria-hidden="true" style="background: conic-gradient(from 0deg, rgba(29, 78, 137, 0.92) 0deg, rgba(29, 78, 137, 0.92) ${deg}deg, rgba(22, 76, 124, 0.18) ${deg}deg, rgba(22, 76, 124, 0.18) 360deg);"></div>
    <div class="fecha-ring-content">
      <span class="fecha-ring-day">${day}</span>
      <span class="fecha-ring-month">${MESES_CORTO[month - 1]} ${year}</span>
    </div>
    <div class="fecha-ring-popover" id="fecha-ring-popover" role="tooltip" hidden>${esc(tip)}</div>
  </div>`;
}

function optionsFab({ form = false } = {}) {
  if (!session()) return "";
  return `<div class="fab-wrap ${state.fabOpen ? "is-open" : ""}">
    <div class="fab-menu" id="fab-menu" ${state.fabOpen ? "" : "hidden"}>
      <button class="fab-mini fab-mini--setup" data-act="go-setup" type="button">Ajustes</button>
      <button class="fab-mini fab-mini--pass" data-act="go-password" type="button">Contraseña</button>
      <button class="fab-mini fab-mini--danger" data-act="logout" type="button">Salir</button>
    </div>
    ${form ? `<button type="button" class="fab-pdf" id="fab-img-btn" data-act="make-img" aria-label="Generar imagen de la inspección">${IMG_SVG}</button>
    ${fechaRing()}` : ""}
    <button class="fab-options" id="fab-options-btn" data-act="toggle-fab" type="button" aria-label="Opciones rápidas" aria-expanded="${state.fabOpen ? "true" : "false"}">
      ${ELLIPSIS_SVG}
    </button>
  </div>`;
}

function showToast(text) {
  state.toast = text;
  const old = document.querySelector(".toast");
  if (old) old.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2200);
}

function openAlert(html) {
  document.getElementById("alert-host")?.remove();
  const host = document.createElement("div");
  host.id = "alert-host";
  host.innerHTML = html;
  document.body.appendChild(host);
}

function dismissAlert() {
  document.getElementById("alert-host")?.remove();
  if (state.imgUrl) {
    const url = state.imgUrl;
    state.imgUrl = "";
    state.imgFile = null;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

function showAlert(title, text) {
  dismissAlert();
  openAlert(`<div class="modal-back" data-act="dismiss-alert">
    <div class="modal" data-act="stay">
      <h3>${esc(title)}</h3>
      <p>${esc(text)}</p>
      <button class="btn" data-act="dismiss-alert" type="button">Cerrar</button>
    </div>
  </div>`);
}

function lockView() {
  render(`<section class="login-screen">
    <div class="login-card">
      <img class="login-logo" src="./assets/logo-qberries.png" alt="Q Berries" />
      <h1>Ábrala en el celular</h1>
      <p>La inspección de pozos solo se usa desde un celular.</p>
      <p class="qr-link">${esc(installUrl())}</p>
    </div>
  </section>`);
}

function dniInput() {
  return `<div class="field">
    <label for="dni-login">Usuario (DNI)</label>
    <input id="dni-login" name="username" inputmode="numeric" maxlength="8" autocomplete="username" placeholder="8 dígitos" value="${esc(state.authDni)}" />
  </div>`;
}

function passInput(id, label, autocomplete, placeholder = "Contraseña") {
  return `<div class="field">
    <label for="${id}">${esc(label)}</label>
    <input id="${id}" type="password" maxlength="64" autocomplete="${autocomplete}" placeholder="${esc(placeholder)}" />
  </div>`;
}

function nameInput(value = "") {
  return `<div class="field">
    <label for="name-login">Nombres y apellidos</label>
    <input id="name-login" maxlength="120" autocomplete="name" placeholder="Nombre completo" value="${esc(value)}" />
  </div>`;
}

function newPassInputs() {
  return passInput("new-pass", "Nueva contraseña", "new-password", `Mínimo ${PASS_MIN} caracteres`)
    + passInput("confirm-pass", "Repita la nueva contraseña", "new-password", "Repita la contraseña");
}

function authForm(kind, fields, label) {
  return `<form id="auth-form" data-auth="${kind}" autocomplete="on" novalidate>
    ${fields}
    <p class="auth-error" id="auth-error" role="alert" hidden></p>
    <button class="btn" type="submit">${esc(label)}</button>
  </form>`;
}

function loginView() {
  state.view = "login";
  const first = state.firstLogin;
  let body;
  if (first) {
    const known = first.nombre || findPerson(first.dni)?.nombre || "";
    body = `<h2 class="auth-title">Cree su contraseña</h2>
      <p>Es su primer ingreso con el DNI ${esc(first.dni)}. Elija una contraseña personal.</p>
      ${authForm("first", (known ? "" : nameInput()) + newPassInputs(), "Guardar y entrar")}
      <button class="auth-link" data-act="cancel-first" type="button">Volver</button>`;
  } else {
    body = `<p>Ingrese con su DNI y contraseña. La primera vez, su contraseña es su DNI. Después entra sin internet.</p>
      ${authForm("login", dniInput() + passInput("pass-login", "Contraseña", "current-password"), "Entrar")}`;
  }
  render(`<section class="login-screen">
    <div class="login-card">
      <img class="login-logo" src="./assets/logo-qberries.png" alt="Q Berries" />
      <h1>Inspección de pozos</h1>
      ${body}
    </div>
  </section>`);
}

function passwordView() {
  const s = session();
  if (!s) { loginView(); return; }
  state.view = "password";
  render(`<div class="shell">
    ${appBar({ title: "Cambiar contraseña", sub: `DNI ${s.dni}`, back: "to-form" })}
    <div class="scroll">
      <section class="card">
        ${authForm("change", passInput("pass-login", "Contraseña actual", "current-password") + newPassInputs(), "Guardar contraseña")}
      </section>
    </div>
    ${optionsFab()}
  </div>`);
}

function selectValue(text, placeholder, note = "") {
  if (!text) return `<span class="cselect-placeholder">${esc(placeholder)}</span>`;
  return `<span class="cselect-value">${note ? `<small>${esc(note)}</small>` : ""}<span>${esc(text)}</span></span>`;
}

function selectOpt(act, value, on, extra = "") {
  return `<button class="cselect-opt ${on ? "on" : ""}" data-act="${act}" data-val="${esc(value)}" type="button" role="option" aria-selected="${on}">
    <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">${esc(value)}${extra}</span>
  </button>`;
}

function customSelect(id, label, current, options) {
  return `<label id="${id}-label" for="${id}-btn">${esc(label)}</label>
  <div class="cselect" id="${id}-select">
    <button class="cselect-btn" id="${id}-btn" data-act="toggle-select" type="button" aria-labelledby="${id}-label ${id}-current" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}-list">
      <span class="cselect-current" id="${id}-current">${current}</span>
      ${ARROW_SVG}
    </button>
    <div class="cselect-list" id="${id}-list" hidden>
      <div role="listbox" aria-label="${esc(label)}">${options}</div>
    </div>
  </div>`;
}

function setSelectOpen(wrap, open) {
  const list = wrap?.querySelector(".cselect-list");
  const btn = wrap?.querySelector(".cselect-btn");
  if (!list || !btn) return;
  wrap.classList.toggle("open", open);
  list.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (open) {
    const target = list.offsetHeight > window.innerHeight * 0.6 ? wrap : list;
    target.scrollIntoView({ block: target === wrap ? "start" : "nearest", behavior: "smooth" });
  }
}

function closeSelects(except = null) {
  document.querySelectorAll(".cselect.open").forEach((wrap) => {
    if (wrap !== except) setSelectOpen(wrap, false);
  });
}

function closeFab() {
  state.fabOpen = false;
  const wrap = document.querySelector(".fab-wrap");
  const menu = document.getElementById("fab-menu");
  const btn = document.getElementById("fab-options-btn");
  wrap?.classList.remove("is-open");
  if (menu) menu.hidden = true;
  if (btn) btn.setAttribute("aria-expanded", "false");
}

function fundoSelect(d) {
  const fundo = fundoById(d.fundo) || fundoDeEtapa(d.etapa);
  const current = fundo
    ? selectValue(fundo.nombre, "Seleccione", fundo.fundo)
    : selectValue("", "Seleccione el fundo");
  const options = FUNDOS.map((row) => {
    const on = fundo?.id === row.id;
    return `<button class="cselect-opt ${on ? "on" : ""}" data-act="set-fundo" data-val="${esc(row.id)}" type="button" role="option" aria-selected="${on}">
      <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">${esc(row.nombre)}<small>${esc(row.fundo)}</small></span>
    </button>`;
  }).join("");
  return customSelect("fundo", "Fundo", current, options);
}

function banoSelect(d) {
  const fundo = fundoById(d.fundo) || fundoDeEtapa(d.etapa);
  const current = d.codigo
    ? selectValue(d.codigo, "Seleccione")
    : selectValue("", fundo ? "Seleccione el código de baño" : "Primero elija el fundo");
  const list = fundo
    ? state.banos.filter((bano) => (fundoDeEtapa(bano.etapa)?.id || "") === fundo.id)
    : [];
  const options = list.map((bano) => {
    const on = Number(d.n) === Number(bano.n);
    return `<button class="cselect-opt ${on ? "on" : ""}" data-act="set-bano" data-val="${esc(bano.n)}" type="button" role="option" aria-selected="${on}">
      <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">${esc(bano.codigo)}</span>
    </button>`;
  }).join("") || `<p class="empty">${fundo ? "No hay baños para este fundo." : "Primero elija el fundo."}</p>`;
  return customSelect("bano", "Codigo de baño", current, options);
}

function calcView(calc) {
  if (!calc.ok) {
    return `<div class="calc-grid" id="calc-box">
      <div class="calc"><span>Volumen acumulado estimado (m³)</span><b>—</b></div>
      <div class="calc"><span>Nivel de llenado</span><b>—</b></div>
      <div class="calc"><span>Prioridad de succión</span><b>—</b></div>
      <div class="calc"><span>Capacidad disponible (m3)</span><b>—</b></div>
    </div>`;
  }
  return `<div class="calc-grid" id="calc-box">
    <div class="calc"><span>Volumen acumulado estimado (m³)</span><b>${esc(formatM3(calc.volumen))}</b></div>
    <div class="calc ${claseNivel(calc.nivel)}"><span>Nivel de llenado</span><b>${esc(calc.nivel)}</b></div>
    <div class="calc ${clasePrioridad(calc.prioridad)}"><span>Prioridad de succión</span><b>${esc(calc.prioridad)}</b></div>
    <div class="calc"><span>Capacidad disponible (m3)</span><b>${esc(formatM3(calc.disponible))}</b></div>
    <div class="calc wide"><span>Llenado</span><div class="bar ${claseNivel(calc.nivel)}"><i style="width:${Math.max(0, Math.min(100, Math.round(calc.porcentaje * 100)))}%"></i></div></div>
  </div>`;
}

function openForm() {
  if (!session()) { loginView(); return; }
  const saved = store.getDraft();
  state.draft = saved?.fundo || saved?.codigo
    ? withFundo(saved)
    : (state.draft?.fundo || state.draft?.codigo ? withFundo(state.draft) : emptyDraft());
  formView();
}

function formView() {
  if (!session()) { loginView(); return; }
  state.view = "form";
  const d = state.draft;
  d.porcentaje = soloPorcentaje(d.porcentaje);
  const calc = calcular(d.capacidad, d.porcentaje);
  render(`<div class="shell">
    ${appBar({ title: "Inspección de pozos", sub: personName(session()) || "SUCCION-BANOS", back: "go-history" })}
    <div class="scroll" id="form-scroll">
      ${!state.online ? `<p class="card sub">Sin internet. Puede inspeccionar igual. El envío espera la señal.</p>` : ""}
      <section class="card">
        <h2>Datos del baño</h2>
        <p class="sub">Elija el fundo. El código de baño se filtra solo. Capacidad y tipo vienen cargados.</p>
        <div class="field" id="f-fundo">
          ${fundoSelect(d)}
        </div>
        <div class="field" id="f-bano">
          ${banoSelect(d)}
        </div>
        <div class="row2">
          <div class="field"><label>Capacidad (m3)</label><input value="${d.capacidad === "" ? "" : esc(formatM3(d.capacidad))}" readonly /></div>
          <div class="field"><label>Tipo</label><input value="${esc(d.tipo)}" readonly /></div>
        </div>
      </section>
      <div class="section-banner">INSPECCIÓN</div>
      <section class="card">
        <div class="field" id="pct-field">
          <label for="porcentaje">Porcentaje de llenado (%)</label>
          <input id="porcentaje" inputmode="decimal" autocomplete="off" placeholder="Ej. 70" value="${esc(soloPorcentaje(d.porcentaje))}" />
          <p class="hint">Ingrese el llenado en porcentaje. El cálculo se actualiza al escribir.</p>
        </div>
        ${calcView(calc)}
        <div class="field">
          <label for="obs">Observaciones</label>
          <textarea id="obs" maxlength="400" placeholder="Opcional">${esc(d.observaciones)}</textarea>
        </div>
        <button class="btn" data-act="guardar" type="button">Guardar inspección</button>
      </section>
    </div>
    ${optionsFab({ form: true })}
  </div>`);
  preventBounce(document.getElementById("form-scroll"));
  bindFormInputs();
}

function soloPorcentaje(raw) {
  const text = String(raw ?? "").replace(/[^\d.,]/g, "");
  const match = text.match(/^(\d*)([.,]?)(\d*)/);
  return match ? `${match[1]}${match[2]}${match[3]}` : "";
}

function bindFormInputs() {
  const pct = document.getElementById("porcentaje");
  const obs = document.getElementById("obs");
  const refresh = () => {
    if (pct) {
      const clean = soloPorcentaje(pct.value);
      if (clean !== pct.value) pct.value = clean;
    }
    state.draft.porcentaje = pct?.value || "";
    state.draft.observaciones = obs?.value || "";
    store.setDraft(state.draft);
    const calc = calcular(state.draft.capacidad, state.draft.porcentaje);
    if (calc.ok) document.getElementById("pct-field")?.classList.remove("bad");
    const box = document.getElementById("calc-box");
    if (box) box.outerHTML = calcView(calc);
  };
  pct?.addEventListener("input", refresh);
  obs?.addEventListener("input", () => {
    state.draft.observaciones = obs.value;
    store.setDraft(state.draft);
  });
}

function historyRows() {
  const rows = [...store.getCola(), ...store.getHistorial()];
  const seen = new Set();
  const list = [];
  for (const row of rows) {
    if (!row?.clientId || seen.has(row.clientId)) continue;
    seen.add(row.clientId);
    list.push(row);
  }
  return list;
}

function rowTime(row) {
  const stamp = Number(row?.savedAt || row?.createdAt || 0);
  if (stamp) return stamp;
  const fecha = String(row?.payload?.fecha_local || row?.fecha_local || "").slice(0, 10);
  const hora = String(row?.payload?.hora_local || row?.hora_local || "00:00:00").slice(0, 8);
  const parsed = Date.parse(`${fecha}T${hora}`);
  return Number.isFinite(parsed) ? parsed : 0;
}

function recentHistoryRows() {
  const since = Date.now() - DAY_MS;
  return historyRows().filter((row) => rowTime(row) >= since);
}

function pageCount(total) {
  return Math.max(1, Math.ceil(Number(total || 0) / PAGE_SIZE));
}

function pageSlice(list, page) {
  const pages = pageCount(list.length);
  const current = Math.min(Math.max(1, Number(page) || 1), pages);
  const start = (current - 1) * PAGE_SIZE;
  return { page: current, pages, rows: list.slice(start, start + PAGE_SIZE) };
}

function pagerHtml(act, page, pages, total) {
  if (!total) return "";
  return `<div class="pager">
    <button class="btn ghost" data-act="${act}" data-val="-1" type="button" ${page <= 1 ? "disabled" : ""}>Anterior</button>
    <span>${page} / ${pages}</span>
    <button class="btn ghost" data-act="${act}" data-val="1" type="button" ${page >= pages ? "disabled" : ""}>Siguiente</button>
  </div>`;
}

function historyItem(row, pendingLabel) {
  const p = row.payload || row;
  const pending = pendingLabel ?? store.hasCola(row.clientId);
  return `<div class="list-row">
    <div class="list-item">
      <div>
        <b>${esc(p.codigo || "")}</b>
        <span>${esc(p.fundo || fundoDeEtapa(p.etapa)?.nombre || "")}${p.fundo || p.etapa ? " · " : ""}${esc(formatFechaEs(p.fecha_local || p.fecha_inspeccion))} · ${esc(formatPct(p.porcentaje))} · ${esc(p.nivel || "")} · ${esc(p.prioridad || "")}</span>
      </div>
      ${pending === true || pending === false ? `<i class="tag ${pending ? "wait" : "ok"}">${pending ? "Pendiente" : "Enviado"}</i>` : `<i class="tag ok">Guardado</i>`}
    </div>
    <button class="list-pdf img-btn" data-act="record-img" data-id="${esc(row.clientId || p.clientId)}" type="button" aria-label="Ver imagen de ${esc(p.codigo || "esta inspección")}">${IMG_SVG}<span>IMG</span></button>
  </div>`;
}

function queryFundoSelect(q) {
  const fundo = fundoById(q.fundo);
  const current = fundo
    ? selectValue(fundo.nombre, "Seleccione", fundo.fundo)
    : selectValue("", "Todos los fundos");
  const options = [`<button class="cselect-opt ${!fundo ? "on" : ""}" data-act="set-q-fundo" data-val="" type="button" role="option" aria-selected="${!fundo}">
      <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">Todos los fundos</span>
    </button>`].concat(FUNDOS.map((row) => {
    const on = fundo?.id === row.id;
    return `<button class="cselect-opt ${on ? "on" : ""}" data-act="set-q-fundo" data-val="${esc(row.id)}" type="button" role="option" aria-selected="${on}">
      <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">${esc(row.nombre)}<small>${esc(row.fundo)}</small></span>
    </button>`;
  })).join("");
  return customSelect("q-fundo", "Fundo", current, options);
}

function queryBanoSelect(q) {
  const fundo = fundoById(q.fundo);
  const current = q.codigo
    ? selectValue(q.codigo, "Seleccione")
    : selectValue("", "Todos los baños");
  const list = fundo
    ? state.banos.filter((bano) => (fundoDeEtapa(bano.etapa)?.id || "") === fundo.id)
    : state.banos;
  const options = [`<button class="cselect-opt ${!q.codigo ? "on" : ""}" data-act="set-q-bano" data-val="" type="button" role="option" aria-selected="${!q.codigo}">
      <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">Todos los baños</span>
    </button>`].concat(list.map((bano) => {
    const on = Number(q.n) === Number(bano.n) || q.codigo === bano.codigo;
    return `<button class="cselect-opt ${on ? "on" : ""}" data-act="set-q-bano" data-val="${esc(bano.n)}" type="button" role="option" aria-selected="${on}">
      <span class="cselect-check" aria-hidden="true"><svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 8.5 6.5 12 13 4.5"/></svg></span><span class="cselect-text">${esc(bano.codigo)}</span>
    </button>`;
  })).join("");
  return customSelect("q-bano", "Codigo de baño", current, options);
}

function queryResultsHtml() {
  const q = state.query;
  if (q.loading) return `<p class="empty">Buscando en Google Sheets…</p>`;
  if (q.error) return `<p class="empty">${esc(q.error)}</p>`;
  if (!q.searched) return "";
  if (!q.rows.length) return `<p class="empty">No hay registros con esos filtros.</p>`;
  const sliced = pageSlice(q.rows, q.page);
  q.page = sliced.page;
  return `${sliced.rows.map((row) => historyItem({ clientId: row.clientId, payload: row }, null)).join("")}
    ${pagerHtml("query-page", sliced.page, sliced.pages, q.rows.length)}`;
}

function historyView() {
  if (!session()) { loginView(); return; }
  state.view = "history";
  const recent = recentHistoryRows();
  const sliced = pageSlice(recent, state.histPage);
  state.histPage = sliced.page;
  const q = state.query;
  render(`<div class="shell">
    ${appBar({ title: "Historial", sub: "Últimas 24 horas y consulta", back: "to-form" })}
    <div class="scroll">
      <section class="card">
        <h2>Últimas 24 horas</h2>
        <p class="sub">Lo registrado en este celular en el último día.</p>
        ${sliced.rows.length ? sliced.rows.map((row) => historyItem(row)).join("") : `<p class="empty">No hay inspecciones en las últimas 24 horas.</p>`}
        ${pagerHtml("hist-page", sliced.page, sliced.pages, recent.length)}
      </section>
      <section class="card">
        <h2>Consulta de guardados</h2>
        <p class="sub">Busca en Google Sheets por fundo y código de baño, o por fechas.</p>
        <div class="field">${queryFundoSelect(q)}</div>
        <div class="field">${queryBanoSelect(q)}</div>
        <div class="row2 date-row">
          ${dateField("desde", "Desde", q.desde)}
          ${dateField("hasta", "Hasta", q.hasta)}
        </div>
        <button class="btn" data-act="buscar-guardados" type="button">${q.loading ? "Buscando…" : "Buscar"}</button>
        ${queryResultsHtml() ? `<div class="query-results">${queryResultsHtml()}</div>` : ""}
      </section>
    </div>
    ${optionsFab()}
    ${calendarHtml()}
  </div>`);
  preventBounce(document.querySelector(".scroll"));
}

function dateField(id, label, value) {
  const text = value ? formatFechaEs(value) : "Elegir fecha";
  return `<div class="field">
    <label for="q-${id}">${label}</label>
    <button class="date-btn${value ? "" : " is-empty"}" id="q-${id}-btn" data-act="open-date" data-field="${id}" type="button">${esc(text)}</button>
    <input type="hidden" id="q-${id}" value="${esc(value)}" />
  </div>`;
}

function isoDate(year, month, day) {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function openDatePicker(field) {
  collectQueryDates();
  const current = field === "hasta" ? state.query.hasta : state.query.desde;
  const base = /^\d{4}-\d{2}-\d{2}$/.test(current) ? current : nowParts().fecha;
  state.cal = {
    field: field === "hasta" ? "hasta" : "desde",
    year: Number(base.slice(0, 4)),
    month: Number(base.slice(5, 7)) - 1,
  };
  historyView();
}

function shiftCalendar(delta) {
  if (!state.cal) return;
  const next = new Date(state.cal.year, state.cal.month + delta, 1);
  state.cal.year = next.getFullYear();
  state.cal.month = next.getMonth();
  historyView();
}

function pickCalendarDay(iso) {
  if (!state.cal || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return;
  if (state.cal.field === "hasta") state.query.hasta = iso;
  else state.query.desde = iso;
  state.cal = null;
  historyView();
}

function calendarHtml() {
  if (!state.cal) return "";
  const { field, year, month } = state.cal;
  const selected = field === "hasta" ? state.query.hasta : state.query.desde;
  const today = nowParts().fecha;
  const start = (new Date(year, month, 1).getDay() + 6) % 7;
  const total = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < start; i += 1) cells.push(`<span class="cal-empty"></span>`);
  for (let day = 1; day <= total; day += 1) {
    const iso = isoDate(year, month, day);
    const cls = ["cal-day", iso === selected ? "on" : "", iso === today ? "today" : ""].filter(Boolean).join(" ");
    cells.push(`<button class="${cls}" data-act="cal-day" data-val="${iso}" type="button">${day}</button>`);
  }
  return `<div class="modal-back cal-back" data-act="cal-close">
    <div class="modal cal-modal" data-act="stay">
      <div class="cal-head">
        <button class="cal-nav" data-act="cal-prev" type="button" aria-label="Mes anterior">‹</button>
        <b>${esc(MESES_LARGO[month])} ${year}</b>
        <button class="cal-nav" data-act="cal-next" type="button" aria-label="Mes siguiente">›</button>
      </div>
      <p class="cal-for">${field === "hasta" ? "Hasta" : "Desde"}</p>
      <div class="cal-week"><span>L</span><span>M</span><span>X</span><span>J</span><span>V</span><span>S</span><span>D</span></div>
      <div class="cal-grid">${cells.join("")}</div>
      <div class="cal-actions">
        <button class="btn soft" data-act="cal-clear" type="button">Borrar</button>
        <button class="btn" data-act="cal-today" type="button">Hoy</button>
      </div>
    </div>
  </div>`;
}

function collectQueryDates() {
  const desde = document.getElementById("q-desde");
  const hasta = document.getElementById("q-hasta");
  if (desde) state.query.desde = desde.value || "";
  if (hasta) state.query.hasta = hasta.value || "";
}

function pickQueryFundo(id) {
  collectQueryDates();
  const fundo = fundoById(id);
  state.query.fundo = fundo?.id || "";
  if (fundo && state.query.n) {
    const bano = state.banos.find((row) => Number(row.n) === Number(state.query.n));
    if (!bano || fundoDeEtapa(bano.etapa)?.id !== fundo.id) {
      state.query.n = "";
      state.query.codigo = "";
    }
  }
  historyView();
}

function pickQueryBano(n) {
  collectQueryDates();
  if (!n) {
    state.query.n = "";
    state.query.codigo = "";
    historyView();
    return;
  }
  const bano = state.banos.find((row) => Number(row.n) === Number(n));
  if (!bano) return;
  const fundo = fundoDeEtapa(bano.etapa);
  state.query.n = String(bano.n);
  state.query.codigo = bano.codigo;
  if (fundo) state.query.fundo = fundo.id;
  historyView();
}

async function buscarGuardados() {
  collectQueryDates();
  const q = state.query;
  if (!q.fundo && !q.codigo && !q.desde && !q.hasta) {
    showToast("Elija fundo, código de baño o fechas");
    return;
  }
  if (q.desde && q.hasta && q.desde > q.hasta) {
    showToast("La fecha desde no puede ser mayor que hasta");
    return;
  }
  q.loading = true;
  q.error = "";
  q.searched = true;
  q.page = 1;
  historyView();
  const result = await consultaGuardados({
    fundo: q.fundo,
    codigo: q.codigo,
    desde: q.desde,
    hasta: q.hasta,
  });
  q.loading = false;
  if (!result?.ok) {
    q.rows = [];
    q.error = result?.error === "sin_url"
      ? "No hay conexión con Google Sheets."
      : result?.error === "sin_red"
        ? "Sin internet. La consulta necesita señal."
        : (result?.error || "No se pudo consultar.");
  } else {
    q.rows = Array.isArray(result.rows) ? result.rows : [];
    q.error = "";
  }
  if (state.view === "history") historyView();
}

function setupView() {
  if (!session()) { loginView(); return; }
  state.view = "setup";
  render(`<div class="shell">
    ${appBar({ title: "Ajustes", sub: `Versión ${APP_VERSION}`, back: "to-form" })}
    <div class="scroll">
      <section class="card">
        <h2>Envío a Google Sheets</h2>
        <p class="sub">Se guarda en el celular y se sube solo cuando hay señal.</p>
        <button class="btn" data-act="sync-now" type="button">Enviar pendientes</button>
      </section>
      <section class="card">
        <h2>Actualizar app</h2>
        <p class="sub">Descarga la versión más reciente de la aplicación.</p>
        <button class="btn" data-act="update-app" type="button">Actualizar</button>
      </section>
      <section class="card">
        <h2>Borrar caché</h2>
        <p class="sub">Limpia los archivos temporales. Sus inspecciones y su sesión se conservan.</p>
        <button class="btn danger" data-act="clear-cache" type="button">Borrar caché</button>
      </section>
      ${shouldOfferInstall() && !isStandalone() ? `<section class="card"><button class="btn soft" data-act="install-app" type="button">Instalar en el celular</button></section>` : ""}
    </div>
    ${optionsFab()}
  </div>`);
  preventBounce(document.querySelector(".scroll"));
}

function collectDraft() {
  const pct = document.getElementById("porcentaje");
  const obs = document.getElementById("obs");
  if (pct) state.draft.porcentaje = soloPorcentaje(pct.value);
  if (obs) state.draft.observaciones = obs.value;
  return state.draft;
}

function payloadFromDraft(d, calc) {
  const t = nowParts();
  const s = session() || {};
  const fundo = fundoById(d.fundo) || fundoDeEtapa(d.etapa);
  return {
    n: d.n,
    codigo: d.codigo,
    fundo: fundo?.nombre || "",
    etapa: fundo?.etapa || d.etapa,
    ubicacion: d.ubicacion || "",
    capacidad: Number(d.capacidad),
    volumen: calc.volumen,
    fecha_inspeccion: t.fecha,
    fecha_local: t.fecha,
    hora_local: t.hora,
    nivel: calc.nivel,
    porcentaje: calc.porcentaje,
    prioridad: calc.prioridad,
    disponible: calc.disponible,
    tipo: d.tipo,
    observaciones: String(d.observaciones || "").trim(),
    inspector_dni: s.dni || "",
    inspector_nombre: personName(s),
  };
}

function pickFundo(id) {
  const fundo = fundoById(id);
  if (!fundo) return;
  collectDraft();
  const keepBano = (fundoDeEtapa(state.draft.etapa)?.id || state.draft.fundo) === fundo.id && state.draft.codigo;
  state.draft = keepBano
    ? { ...withFundo(state.draft), fundo: fundo.id, etapa: fundo.etapa }
    : { ...emptyDraft(), fundo: fundo.id, etapa: fundo.etapa, porcentaje: state.draft.porcentaje, observaciones: state.draft.observaciones };
  store.setDraft(state.draft);
  document.getElementById("f-fundo")?.classList.remove("bad");
  formView();
}

function pickBano(n) {
  const bano = state.banos.find((row) => Number(row.n) === Number(n));
  if (!bano) return;
  collectDraft();
  const same = Number(state.draft.n) === Number(bano.n);
  state.draft = same
    ? { ...emptyDraft(bano), porcentaje: state.draft.porcentaje, observaciones: state.draft.observaciones }
    : { ...emptyDraft(bano), porcentaje: state.draft.porcentaje, observaciones: "" };
  store.setDraft(state.draft);
  document.getElementById("f-bano")?.classList.remove("bad");
  formView();
}

async function guardar() {
  if (!session()) { loginView(); return; }
  const d = collectDraft();
  if (!d.fundo && !d.etapa) {
    document.getElementById("f-fundo")?.classList.add("bad");
    showToast("Seleccione el fundo");
    return;
  }
  if (!d.codigo) {
    document.getElementById("f-bano")?.classList.add("bad");
    showToast("Seleccione el código de baño");
    return;
  }
  const calc = calcular(d.capacidad, d.porcentaje);
  const field = document.getElementById("pct-field");
  if (!calc.ok) {
    field?.classList.add("bad");
    showToast("Ingrese el porcentaje de llenado");
    return;
  }
  if (parsePorcentaje(d.porcentaje) < 0) {
    field?.classList.add("bad");
    showToast("El porcentaje no puede ser negativo");
    return;
  }
  const payload = payloadFromDraft(d, calc);
  store.setEstadoBano(d.codigo, payload);
  store.clearDraft();
  const record = {
    type: "inspeccion",
    clientId: uuid(),
    createdAt: Date.now(),
    payload,
  };
  state.sending += 1;
  state.draft = emptyDraft();
  formView();
  const result = await saveAndSync(record);
  state.sending = Math.max(0, state.sending - 1);
  if (state.view === "form") formView();
  showToast(result.status === "enviado" ? "Inspección registrada" : "Guardada en el celular");
}

async function showImage(built, name, note, title = "Imagen de la inspección") {
  dismissAlert();
  openAlert(`<div class="modal-back" data-act="stay">
    <div class="modal">
      <h3>Generando imagen…</h3>
      <p>Un momento, por favor.</p>
    </div>
  </div>`);
  try {
    await new Promise((resolve) => setTimeout(resolve, 30));
    const img = await built;
    dismissAlert();
    state.imgUrl = URL.createObjectURL(img.blob);
    let canShare = false;
    try {
      state.imgFile = new File([img.blob], name, { type: "image/png" });
      canShare = !!navigator.canShare?.({ files: [state.imgFile] });
    } catch { /* sin compartir */ }
    openAlert(`<div class="modal-back" data-act="dismiss-alert">
      <div class="modal pdf-modal" data-act="stay">
        <h3>${esc(title)}</h3>
        <p>${esc(note)}</p>
        <div class="pdf-preview">
          <img src="${state.imgUrl}" alt="Vista previa de la imagen" />
        </div>
        <a class="btn" data-act="stay" href="${state.imgUrl}" download="${esc(name)}">Descargar imagen</a>
        <div class="pdf-actions">
          ${canShare ? `<button class="btn soft" data-act="share-img" type="button">Compartir</button>` : ""}
          <button class="btn ghost" data-act="dismiss-alert" type="button">Cerrar</button>
        </div>
      </div>
    </div>`);
  } catch {
    showAlert("Imagen", "No se pudo generar la imagen en este celular.");
  }
}

async function makeFormImage() {
  const d = collectDraft();
  if (!d.fundo && !d.etapa) {
    document.getElementById("f-fundo")?.classList.add("bad");
    showToast("Seleccione el fundo");
    return;
  }
  if (!d.codigo) {
    document.getElementById("f-bano")?.classList.add("bad");
    showToast("Seleccione el código de baño");
    return;
  }
  const calc = calcular(d.capacidad, d.porcentaje);
  if (!calc.ok) {
    document.getElementById("pct-field")?.classList.add("bad");
    showToast("Ingrese el porcentaje de llenado");
    return;
  }
  const payload = payloadFromDraft(d, calc);
  await showImage(buildInspeccionImage(payload), fileNameInspeccion(payload), "Se genera en el celular, con los mismos colores del Excel.");
}

async function openRecordImage(id) {
  const local = historyRows().find((r) => r.clientId === id);
  const remoto = (state.query.rows || []).find((r) => r.clientId === id);
  const p = local?.payload || remoto;
  if (!p) {
    showAlert("Imagen", "No se encontró esta inspección.");
    return;
  }
  await showImage(buildInspeccionImage(p), fileNameInspeccion(p), "Imagen de esta inspección.");
}

async function makeMatrizImage() {
  await showImage(buildMatrizImage(state.banos, store.getEstado()), fileNameMatriz(), "Estado actual de los baños. Se genera en el celular, sin internet.", "Imagen de los baños");
}

async function shareImg() {
  if (!state.imgFile) return;
  try {
    await navigator.share({ files: [state.imgFile], title: state.imgFile.name });
  } catch { /* cancelado */ }
}

async function reloadApp() {
  collectDraft();
  store.setDraft(state.draft);
  await store.whenSaved();
  location.reload();
}

async function updateApp(btn) {
  if (navigator.onLine === false) {
    showAlert("Actualizar", "Necesita internet para actualizar la app.");
    return;
  }
  if (btn) btn.textContent = "Actualizando…";
  try {
    await applyUpdate();
    await reloadApp();
  } catch {
    if (btn) btn.textContent = "Actualizar";
    showAlert("Actualizar", "No se pudo actualizar. Revise su conexión.");
  }
}

async function clearCache() {
  if (navigator.onLine === false) {
    showAlert("Caché", "Necesita internet para borrar la caché y volver a descargar la app.");
    return;
  }
  try {
    const probe = await fetch("./index.html", { cache: "no-store" });
    if (!probe.ok) throw new Error("sin_red");
    const regs = await navigator.serviceWorker?.getRegistrations?.() || [];
    await Promise.all(regs.map((reg) => reg.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.map((key) => caches.delete(key)));
    await reloadApp();
  } catch {
    showAlert("Caché", "No se pudo borrar la caché. Revise su conexión.");
  }
}

async function syncNow() {
  state.sending += 1;
  if (state.view === "form") formView();
  const summary = await flushNow();
  state.sending = Math.max(0, state.sending - 1);
  if (state.view === "form") formView();
  if (state.view === "setup") setupView();
  if (state.view === "history") historyView();
  showToast(summary?.sent ? `Enviadas: ${summary.sent}` : pendingCount() ? "Siguen pendientes" : "Nada pendiente");
}

function authError(text) {
  const el = document.getElementById("auth-error");
  if (!el) return;
  el.textContent = text || "";
  el.hidden = !text;
}

function personFrom(res, fallback = "") {
  const dni = normalizeDni(res.dni);
  const hit = findPerson(dni);
  const nombre = String(res.nombre || fallback || hit?.nombre || "").trim();
  return { dni, nombre, nombreCompleto: nombre, cargo: hit?.cargo || "" };
}

function startFirstLogin(res, fallback = "") {
  const person = personFrom(res, fallback);
  state.firstLogin = { dni: person.dni, nombre: person.nombre };
  state.authDni = person.dni;
  loginView();
}

async function submitAuth(form) {
  const kind = form.dataset.auth;
  const val = (id) => String(document.getElementById(id)?.value || "").trim();
  const dni = kind === "first" ? state.firstLogin.dni
    : state.view === "password" ? session()?.dni || ""
    : val("dni-login").replace(/\D/g, "");
  const pass = val("pass-login");
  const next = val("new-pass");
  const name = val("name-login").toUpperCase();
  authError("");
  if (!isSesionDni(dni)) { authError("Escriba un DNI de 8 números."); return; }
  state.authDni = dni;

  if (kind === "login") {
    const res = await login(dni, pass);
    if (!res.ok) { authError(res.error); return; }
    if (res.mustChange) {
      startFirstLogin(res);
      state.firstLogin.current = pass;
      return;
    }
    finishLogin(personFrom(res), pass);
    return;
  }

  const current = kind === "first" ? state.firstLogin.current : pass;
  if (!current) { authError("Ingrese la contraseña actual."); return; }
  if (document.getElementById("name-login") && name.length < 5) { authError("Escriba su nombre completo."); return; }
  const invalid = checkNewPassword(dni, next, val("confirm-pass"), current);
  if (invalid) { authError(invalid); return; }
  const nombre = state.firstLogin?.nombre || name || findPerson(dni)?.nombre || "";
  const res = await changePassword({ dni, current, next, nombre });
  if (!res.ok) { authError(res.error); return; }
  if (kind === "first") {
    finishLogin(personFrom(res, nombre), next);
    return;
  }
  await rememberAccount(dni, personName(session()), next);
  openForm();
  showAlert("Contraseña", "Su contraseña se actualizó correctamente.");
}

function finishLogin(person, password) {
  state.firstLogin = null;
  state.authDni = "";
  store.setSesion(person);
  if (password) rememberAccount(person.dni, personName(person), password).catch(() => {});
  openForm();
}

async function once(key, btn, job) {
  if (busy.has(key)) return;
  busy.add(key);
  if (btn) btn.disabled = true;
  try {
    await job();
  } finally {
    busy.delete(key);
    if (btn) btn.disabled = false;
  }
}

async function onClick(ev) {
  const btn = ev.target.closest("[data-act]");
  const labelFor = ev.target.closest("label")?.htmlFor;
  closeSelects(ev.target.closest(".cselect") || (labelFor ? document.getElementById(labelFor)?.closest(".cselect") : null));
  if (btn?.dataset.act !== "toggle-fecha-ring") {
    const pop = document.getElementById("fecha-ring-popover");
    if (pop) pop.hidden = true;
  }
  if (!btn) {
    if (!ev.target.closest(".fab-wrap")) closeFab();
    return;
  }
  const act = btn.dataset.act;
  if (act === "stay") { ev.preventDefault(); ev.stopPropagation(); return; }
  if (act === "dismiss-alert") { dismissAlert(); return; }
  if (act !== "toggle-fab") closeFab();
  if (act === "toggle-fab") {
    state.fabOpen = !state.fabOpen;
    const wrap = document.querySelector(".fab-wrap");
    const menu = document.getElementById("fab-menu");
    wrap?.classList.toggle("is-open", state.fabOpen);
    if (menu) menu.hidden = !state.fabOpen;
    btn.setAttribute("aria-expanded", state.fabOpen ? "true" : "false");
    return;
  }
  if (act === "toggle-fecha-ring") {
    const pop = document.getElementById("fecha-ring-popover");
    if (pop) pop.hidden = !pop.hidden;
    return;
  }
  if (act === "toggle-select") {
    setSelectOpen(btn.closest(".cselect"), btn.getAttribute("aria-expanded") !== "true");
    return;
  }
  if (act === "set-fundo") { pickFundo(btn.dataset.val); return; }
  if (act === "set-bano") { pickBano(btn.dataset.val); return; }
  if (act === "set-q-fundo") { pickQueryFundo(btn.dataset.val); return; }
  if (act === "set-q-bano") { pickQueryBano(btn.dataset.val); return; }
  if (act === "open-date") { openDatePicker(btn.dataset.field); return; }
  if (act === "cal-prev") { shiftCalendar(-1); return; }
  if (act === "cal-next") { shiftCalendar(1); return; }
  if (act === "cal-day") { pickCalendarDay(btn.dataset.val); return; }
  if (act === "cal-today") { pickCalendarDay(nowParts().fecha); return; }
  if (act === "cal-clear") {
    if (state.cal?.field === "hasta") state.query.hasta = "";
    else state.query.desde = "";
    state.cal = null;
    historyView();
    return;
  }
  if (act === "cal-close") { state.cal = null; historyView(); return; }
  if (act === "hist-page") {
    state.histPage = Math.max(1, state.histPage + Number(btn.dataset.val || 0));
    historyView();
    return;
  }
  if (act === "query-page") {
    state.query.page = Math.max(1, state.query.page + Number(btn.dataset.val || 0));
    historyView();
    return;
  }
  if (act === "buscar-guardados") { once("consulta", btn, buscarGuardados); return; }
  if (act === "to-form") { openForm(); return; }
  if (act === "go-history") { collectDraft(); store.setDraft(state.draft); historyView(); return; }
  if (act === "go-setup") { collectDraft(); if (state.draft?.codigo) store.setDraft(state.draft); setupView(); return; }
  if (act === "go-password") { passwordView(); return; }
  if (act === "logout") {
    store.clearDraft();
    store.clearSesion();
    state.firstLogin = null;
    state.fabOpen = false;
    loginView();
    return;
  }
  if (act === "cancel-first") {
    if (busy.has("auth")) return;
    state.firstLogin = null;
    loginView();
    return;
  }
  if (act === "guardar") { guardar(); return; }
  if (act === "sync-now") { syncNow(); return; }
  if (act === "update-app") { await once(act, btn, () => updateApp(btn)); return; }
  if (act === "clear-cache") { await once(act, btn, clearCache); return; }
  if (act === "install-app") { runInstallPrompt(); return; }
  if (act === "make-img") { once("img", btn, makeFormImage); return; }
  if (act === "record-img") { once("img", btn, () => openRecordImage(btn.dataset.id)); return; }
  if (act === "make-matriz") { once("img", btn, makeMatrizImage); return; }
  if (act === "share-img") { shareImg(); }
}

function onInput(ev) {
  if (ev.target?.id === "dni-login") {
    const clean = ev.target.value.replace(/\D/g, "").slice(0, 8);
    if (clean !== ev.target.value) ev.target.value = clean;
  }
  if (ev.target?.id === "q-desde") state.query.desde = ev.target.value || "";
  if (ev.target?.id === "q-hasta") state.query.hasta = ev.target.value || "";
}

function onSubmit(ev) {
  const form = ev.target.closest?.("#auth-form");
  if (!form) return;
  ev.preventDefault();
  const btn = form.querySelector('[type="submit"]');
  const label = btn?.textContent || "Entrar";
  if (busy.has("auth")) return;
  if (btn) btn.textContent = "Un momento…";
  once("auth", btn, () => submitAuth(form))
    .catch(() => authError("No se pudo completar. Intente de nuevo."))
    .finally(() => { if (btn) btn.textContent = label; });
}

async function boot() {
  bindAppHeight();
  bindFieldLock();
  if (!isFieldDevice()) {
    lockView();
    return;
  }
  const loading = Promise.all([
    fetch("./data/config.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({})),
    fetch("./data/banos.json", { cache: "no-store" }).then((r) => r.json()).catch(() => []),
    fetch("./data/supervisors.json", { cache: "no-store" }).then((r) => r.json()).catch(() => ({ byDni: {} })),
  ]);
  await store.restore();
  const [cfg, banos, catalog] = await loading;
  state.cfg = cfg;
  state.banos = Array.isArray(banos) ? banos : [];
  state.people = mapCatalog(catalog);
  const scriptUrl = cfg.appsScriptUrl || APPS_SCRIPT_URL;
  if (scriptUrl) store.setScriptUrl(scriptUrl);
  document.addEventListener("click", onClick);
  document.addEventListener("input", onInput);
  document.getElementById("app").addEventListener("submit", onSubmit);
  window.addEventListener("online", () => {
    state.online = true;
    if (state.view === "form") formView();
    if (state.view === "login") loginView();
  });
  window.addEventListener("offline", () => {
    state.online = false;
    if (state.view === "form") formView();
  });
  startAutoSync(() => {
    if (state.view === "form") formView();
    if (state.view === "history") historyView();
  });
  warmServer();
  armBackgroundSync();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
  watchUpdates(() => applyUpdate());
  const s = session();
  if (s) {
    const hit = !s.nombreCompleto ? findPerson(s.dni) : null;
    if (hit) store.setSesion({ ...s, nombre: hit.nombre, nombreCompleto: hit.nombre, cargo: hit.cargo });
    openForm();
    return;
  }
  loginView();
}

boot().catch(() => {
  render(`<section class="lock"><h1>No se pudo abrir</h1><p>Cierre y vuelva a entrar.</p></section>`);
});
