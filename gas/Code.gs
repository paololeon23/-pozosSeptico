/**
 * API · INSPECCIÓN DE POZOS SÉPTICOS — Q Berries
 *
 * SETUP
 * 1) Cree un Google Sheet vacío
 * 2) Extensiones → Apps Script → pegue ESTE archivo
 * 3) Ejecute setupSheets una vez y autorice
 * 4) Implementar → Nueva implementación → Aplicación web
 *    - Ejecutar como: Yo
 *    - Quién tiene acceso: Cualquier persona
 * 5) Copie la URL …/exec en la app (Ajustes) o en data/config.json
 *
 * HOJAS
 *  MATRIZ         Cada registro agrega una fila con las columnas del Excel.
 *  ACCESO-POZOS   DNI | NOMBRE | PASSWORD_HASH | MUST_CHANGE | ACTIVO |
 *                 CREADO_EN | UPDATED_AT | ULTIMO_INGRESO
 *
 * ACCESO
 *  - Primer ingreso: usuario = DNI y contraseña = DNI.
 *    La app pide crear una contraseña nueva.
 *  - Solo ingresan los DNI que estén en ACCESO-POZOS.
 *  - Para dar de alta: escriba DNI y NOMBRE y deje PASSWORD_HASH vacío.
 *  - Para reiniciar: borre PASSWORD_HASH.
 *  - Para bloquear: ACTIVO = FALSE.
 *
 * POST { type: "inspeccion", clientId, payload }
 * POST { action: "verificarAcceso", dni, password }
 * POST { action: "setPassword", dni, currentPassword, password, nombre }
 * GET  ?action=ping
 * GET  ?action=consulta&fundo=1&codigo=&desde=yyyy-mm-dd&hasta=yyyy-mm-dd
 */

var APP_VERSION = "1.1.8";
var HEADER_BG = "#156082";
var HEADER_FG = "#FFFFFF";
var ROW_BG = "#FFFFFF";
var ROW_STRIPE = "#D6E6EE";
var GRID = "#B7C9D3";
var FONT_NAME = "Aptos Narrow";
var TZ = "America/Lima";
var MATRIZ = "MATRIZ";
var ACCESS_SHEET_NAME = "ACCESO-POZOS";
var CACHE_TTL_SEC = 21600;
var HASH_ROUNDS = 300;
var MAX_FAILS = 8;
var FAIL_WINDOW_SEC = 600;

var MATRIZ_COLS = [
  "N°",
  "Codigo de baño",
  "ETAPA",
  "Ubicación",
  "Capacidad (m3)",
  "Volumen acumulado estimado (m³)",
  "Fecha de inspección",
  "Nivel de llenado",
  "Porcentaje de llenado (%)",
  "Prioridad de succión",
  "Capacidad disponible (m3)",
  "Tipo",
  "Observaciones"
];

var ACCESS_COLS = [
  "DNI",
  "NOMBRE",
  "PASSWORD_HASH",
  "MUST_CHANGE",
  "ACTIVO",
  "CREADO_EN",
  "UPDATED_AT",
  "ULTIMO_INGRESO"
];

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var matriz = ensureSheet_(ss, MATRIZ, MATRIZ_COLS);
  if (clean_(matriz.getRange(1, 14).getValue()) !== "client_id") {
    matriz.getRange(1, 14).setValue("client_id");
  }
  matriz.hideColumns(14);
  asegurarFilasMatriz_(matriz);
  formatMatriz_(matriz);
  var access = ensureSheet_(ss, ACCESS_SHEET_NAME, ACCESS_COLS);
  if (access.getMaxRows() > 1) {
    access.getRange(2, 1, access.getMaxRows() - 1, 1).setNumberFormat("@");
  }
  formatAccess_(access);
}

function doGet(e) {
  setupSheets();
  var action = String((e && e.parameter && e.parameter.action) || "ping").trim();
  if (action === "consulta" || action === "inspecciones") return json_(consultaInspecciones_(e));
  return json_({ ok: true, ping: true, version: APP_VERSION, action: action || "ping" });
}

function fechaKey_(value) {
  if (Object.prototype.toString.call(value) === "[object Date]" && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, TZ, "yyyy-MM-dd");
  }
  var s = clean_(value);
  var iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[1] + "-" + iso[2] + "-" + iso[3];
  var dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})/);
  if (dmy) {
    return dmy[3] + "-" + ("0" + dmy[2]).slice(-2) + "-" + ("0" + dmy[1]).slice(-2);
  }
  return "";
}

function fundoDeEtapa_(etapa) {
  var text = clean_(etapa);
  if (/2/.test(text)) return { id: "2", nombre: "Licapa II", etapa: "ETAPA 2" };
  if (/1/.test(text)) return { id: "1", nombre: "Licapa I", etapa: "ETAPA 1" };
  return { id: "", nombre: "", etapa: text };
}

function consultaInspecciones_(e) {
  var p = (e && e.parameter) || {};
  var fundo = clean_(p.fundo);
  var codigo = clean_(p.codigo);
  var desde = fechaKey_(p.desde);
  var hasta = fechaKey_(p.hasta);
  if (!fundo && !codigo && !desde && !hasta) {
    return { ok: false, error: "Elija fundo, código de baño o fechas." };
  }
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATRIZ);
  var last = sh.getLastRow();
  var rows = [];
  if (last >= 2) {
    var width = Math.max(sh.getLastColumn(), MATRIZ_COLS.length);
    var values = sh.getRange(2, 1, last - 1, width).getValues();
    for (var i = values.length - 1; i >= 0; i--) {
      var r = values[i];
      var etapa = clean_(r[2]);
      var rowFundo = fundoDeEtapa_(etapa);
      var rowCodigo = clean_(r[1]);
      var fecha = fechaKey_(r[6]);
      var volumen = r[5];
      var nivel = clean_(r[7]);
      if (volumen === "" && !fecha && !nivel) continue;
      if (fundo && rowFundo.id !== fundo) continue;
      if (codigo && rowCodigo !== codigo) continue;
      if (desde && fecha && fecha < desde) continue;
      if (hasta && fecha && fecha > hasta) continue;
      if ((desde || hasta) && !fecha) continue;
      var pct = Number(r[8]);
      rows.push({
        n: r[0],
        codigo: rowCodigo,
        etapa: etapa,
        fundo: rowFundo.nombre,
        ubicacion: clean_(r[3]),
        capacidad: r[4],
        volumen: volumen,
        fecha_inspeccion: fecha,
        fecha_local: fecha,
        nivel: nivel,
        porcentaje: isFinite(pct) ? pct : "",
        prioridad: clean_(r[9]),
        disponible: r[10],
        tipo: clean_(r[11]),
        observaciones: clean_(r[12]),
        clientId: clean_(r[13]) || ("matriz-" + (i + 2))
      });
    }
  }
  return { ok: true, total: rows.length, rows: rows };
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (err) {
    return json_({ ok: false, error: "lock_timeout" });
  }
  try {
    setupSheets();
    var body = parseBody_(e);
    if (!body) return json_({ ok: false, error: "json_invalido" });
    var action = String(body.action || "").trim();
    if (action === "verificarAcceso" || action === "login") return json_(verificarAcceso_(body));
    if (action === "setPassword" || action === "cambiarPassword") return json_(setPassword_(body));
    if (action === "ping") return json_({ ok: true, ping: true, version: APP_VERSION });
    if (!body || body.type !== "inspeccion") return json_({ ok: false, error: "tipo" });
    var clientId = String(body.clientId || "").trim();
    if (!clientId) return json_({ ok: false, error: "client_id" });
    if (clientIdVisto_(clientId)) return json_({ ok: true, saved: true, duplicate: true });
    var p = body.payload || {};
    var fecha = String(p.fecha_inspeccion || p.fecha_local || "");
    var pct = Number(p.porcentaje);
    agregarMatriz_([
      p.n || "",
      p.codigo || "",
      p.etapa || "",
      p.ubicacion || "",
      num_(p.capacidad),
      num_(p.volumen),
      fechaSheet_(fecha),
      p.nivel || "",
      isFinite(pct) ? pct : "",
      p.prioridad || "",
      num_(p.disponible),
      p.tipo || "",
      p.observaciones || "",
      clientId
    ]);
    CacheService.getScriptCache().put("cid_" + clientId, "1", CACHE_TTL_SEC);
    return json_({ ok: true, saved: true, duplicate: false });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function agregarMatriz_(row) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATRIZ);
  asegurarFilasMatriz_(sh);
  sh.appendRow(row);
  formatMatrizFilas_(sh, sh.getLastRow(), sh.getLastRow());
  applyMatrizRules_(sh);
  asegurarFiltroMatriz_(sh);
  sh.hideColumns(14);
}

function asegurarFilasMatriz_(sh) {
  var max = sh.getMaxRows();
  var last = sh.getLastRow();
  if (last < max - 20) return;
  sh.insertRowsAfter(max, 1000);
}

function formatMatriz_(sh) {
  sh.setHiddenGridlines(true);
  sh.setTabColor(HEADER_BG);
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 47);
  var widths = [47, 177, 116, 113, 141, 141, 133, 121, 150, 204, 142, 134, 400];
  for (var c = 0; c < widths.length; c++) sh.setColumnWidth(c + 1, widths[c]);
  var header = sh.getRange(1, 1, 1, 13);
  header.setValues([MATRIZ_COLS]);
  header.setBackground(HEADER_BG)
    .setFontColor(HEADER_FG)
    .setFontFamily(FONT_NAME)
    .setFontSize(12)
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setVerticalAlignment("middle")
    .setWrap(true)
    .setBorder(true, true, true, true, true, true, GRID, SpreadsheetApp.BorderStyle.SOLID);
  var last = sh.getLastRow();
  var props = PropertiesService.getDocumentProperties();
  if (last >= 2 && props.getProperty("matriz_fmt") !== APP_VERSION) {
    formatMatrizFilas_(sh, 2, last);
    props.setProperty("matriz_fmt", APP_VERSION);
  }
  applyMatrizRules_(sh);
  asegurarFiltroMatriz_(sh);
  sh.hideColumns(14);
}

function formatMatrizFilas_(sh, fromRow, toRow) {
  if (toRow < fromRow) return;
  var n = toRow - fromRow + 1;
  var range = sh.getRange(fromRow, 1, n, 13);
  var bgs = [];
  var aligns = [];
  for (var i = 0; i < n; i++) {
    var row = fromRow + i;
    var bg = row % 2 === 0 ? ROW_BG : ROW_STRIPE;
    var bgRow = [];
    var alignRow = [];
    for (var c = 0; c < 13; c++) {
      bgRow.push(bg);
      if (c === 0 || c === 4 || c === 5) alignRow.push("center");
      else if (c === 1 || c === 2 || c === 8) alignRow.push("right");
      else alignRow.push("left");
    }
    bgs.push(bgRow);
    aligns.push(alignRow);
  }
  range.setBackgrounds(bgs)
    .setFontColor("#000000")
    .setFontFamily(FONT_NAME)
    .setFontSize(11)
    .setVerticalAlignment("middle")
    .setHorizontalAlignments(aligns)
    .setBorder(true, true, true, true, true, true, GRID, SpreadsheetApp.BorderStyle.SOLID);
  sh.getRange(fromRow, 7, n, 1).setNumberFormat("dd/mm/yyyy");
  sh.getRange(fromRow, 8, n, 1).setFontWeight("bold");
  sh.getRange(fromRow, 9, n, 1).setNumberFormat("0%");
  sh.setRowHeights(fromRow, n, 21);
}

function asegurarFiltroMatriz_(sh) {
  var last = Math.max(sh.getLastRow(), 2);
  var max = Math.max(sh.getMaxRows(), last);
  var filter = sh.getFilter();
  if (filter) {
    if (filter.getRange().getLastRow() >= last) return;
    filter.remove();
  }
  sh.getRange(1, 1, max, 13).createFilter();
}

function applyMatrizRules_(sh) {
  var rows = Math.max(sh.getMaxRows() - 1, sh.getLastRow() - 1, 1);
  var nivel = sh.getRange(2, 8, rows, 1);
  var prioridad = sh.getRange(2, 10, rows, 1);
  var rules = [
    textRule_(nivel, "VACIO", "#D6EAF8", "#1B4F72", false),
    textRule_(nivel, "BAJO", "#B7E1CD", "#166534", true),
    textRule_(nivel, "MEDIO", "#FFC000", "#000000", true),
    textRule_(nivel, "POR LLENAR", "#FFE699", "#92400E", true),
    textRule_(nivel, "CASI LLENO", "#F4B6B6", "#991B1B", true),
    textRule_(nivel, "LLENO", "#F4B6B6", "#991B1B", true),
    textRule_(prioridad, "BAJA", "#B7E1CD", "#166534", true),
    textRule_(prioridad, "MEDIA", "#FFE699", "#92400E", true),
    textRule_(prioridad, "ALTA", "#F4B6B6", "#991B1B", true)
  ];
  sh.setConditionalFormatRules(rules);
}

function textRule_(range, text, bg, fg, bold) {
  var rule = SpreadsheetApp.newConditionalFormatRule()
    .whenTextEqualTo(text)
    .setBackground(bg)
    .setFontColor(fg)
    .setRanges([range]);
  if (bold) rule.setBold(true);
  return rule.build();
}

function formatAccess_(sh) {
  sh.setFrozenRows(1);
  sh.setRowHeight(1, 32);
  var header = sh.getRange(1, 1, 1, ACCESS_COLS.length);
  header.setBackground(HEADER_BG)
    .setFontColor(HEADER_FG)
    .setFontFamily(FONT_NAME)
    .setFontSize(11)
    .setFontWeight("bold")
    .setHorizontalAlignment("center")
    .setVerticalAlignment("middle")
    .setWrap(true);
}

function fechaSheet_(value) {
  var key = fechaKey_(value);
  if (!key) return value || "";
  var parts = key.split("-");
  return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
}

function clientIdVisto_(clientId) {
  if (CacheService.getScriptCache().get("cid_" + clientId)) return true;
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(MATRIZ);
  var last = sh.getLastRow();
  if (last < 2 || sh.getLastColumn() < 14) return false;
  var ids = sh.getRange(2, 14, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === clientId) return true;
  }
  return false;
}

function ensureSheet_(ss, name, cols) {
  var sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var first = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var empty = first.every(function (v) { return v === "" || v == null; });
  if (empty) {
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
  } else {
    var have = {};
    for (var i = 0; i < first.length; i++) {
      var key = clean_(first[i]).toLowerCase();
      if (key) have[key] = true;
    }
    var width = first.length;
    for (var j = 0; j < cols.length; j++) {
      if (have[cols[j].toLowerCase()]) continue;
      width += 1;
      sh.getRange(1, width).setValue(cols[j]);
    }
  }
  sh.setFrozenRows(1);
  return sh;
}

function findUser_(dni) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ACCESS_SHEET_NAME);
  var last = sh.getLastRow();
  if (last < 2) return null;
  var width = Math.max(sh.getLastColumn(), ACCESS_COLS.length);
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (onlyDni_(ids[i][0]) !== dni) continue;
    var vals = sh.getRange(i + 2, 1, 1, width).getValues()[0];
    var hash = clean_(vals[2]);
    return {
      row: i + 2,
      dni: dni,
      nombre: clean_(vals[1]).toUpperCase(),
      hash: hash,
      mustChange: !hash || flag_(vals[3], false),
      activo: flag_(vals[4], true),
      creado: clean_(vals[5])
    };
  }
  return null;
}

function writeUser_(user) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ACCESS_SHEET_NAME);
  var stamp = limaNow_();
  sh.getRange(user.row, 1, 1, ACCESS_COLS.length).setValues([[
    user.dni,
    user.nombre || "",
    user.hash || "",
    user.mustChange ? "TRUE" : "FALSE",
    user.activo === false ? "FALSE" : "TRUE",
    user.creado || stamp,
    stamp,
    user.ingreso || ""
  ]]);
}

function userOut_(user, extra) {
  var out = {
    ok: true,
    dni: user.dni,
    nombre: user.nombre || "",
    mustChange: !!user.mustChange
  };
  for (var k in extra || {}) out[k] = extra[k];
  return out;
}

function fail_(message, code) {
  return { ok: false, error: message, code: code || "ERROR" };
}

function verificarAcceso_(body) {
  var dni = onlyDni_(body.dni);
  var pass = clean_(body.password || body.pin);
  if (dni.length !== 8) return fail_("DNI inválido", "DNI");
  if (!pass) return fail_("Ingrese la contraseña", "PASS");
  if (tooManyFails_(dni)) return fail_("Demasiados intentos. Espere 10 minutos.", "LOCKED");
  var user = findUser_(dni);
  if (!user) return fail_("Usuario no registrado. Solicite su alta al administrador.", "NO_USER");
  if (!user.activo) return fail_("Usuario desactivado. Contacte al administrador.", "INACTIVE");
  if (!checkUserPass_(user, pass)) return wrongPass_(dni);
  clearFails_(dni);
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ACCESS_SHEET_NAME).getRange(user.row, 8).setValue(limaNow_());
  return userOut_(user, { firstLogin: !user.hash });
}

function setPassword_(body) {
  var dni = onlyDni_(body.dni);
  var pass = clean_(body.password || body.pin);
  var current = clean_(body.currentPassword || body.currentPin);
  var nombre = clean_(body.nombre).toUpperCase();
  if (dni.length !== 8) return fail_("DNI inválido", "DNI");
  if (pass.length < 6) return fail_("La contraseña debe tener al menos 6 caracteres", "SHORT");
  if (pass.length > 64) return fail_("La contraseña es demasiado larga", "LONG");
  if (pass === dni) return fail_("Elija una contraseña distinta a su DNI", "SAME_DNI");
  if (!current) return fail_("Ingrese la contraseña actual", "CURRENT");
  if (pass === current) return fail_("La nueva contraseña debe ser distinta a la actual", "SAME");
  if (tooManyFails_(dni)) return fail_("Demasiados intentos. Espere 10 minutos.", "LOCKED");
  var user = findUser_(dni);
  if (!user) return fail_("Usuario no registrado. Solicite su alta al administrador.", "NO_USER");
  if (!user.activo) return fail_("Usuario desactivado. Contacte al administrador.", "INACTIVE");
  if (!checkUserPass_(user, current)) return wrongPass_(dni, "Contraseña actual incorrecta");
  clearFails_(dni);
  user.nombre = user.nombre || nombre;
  user.hash = makeHash_(pass);
  user.mustChange = false;
  user.ingreso = limaNow_();
  writeUser_(user);
  return userOut_(user, { updated: true });
}

function checkUserPass_(user, pass) {
  if (!user.hash) return pass === user.dni;
  return verifyHash_(pass, user.hash);
}

function tooManyFails_(dni) {
  return Number(CacheService.getScriptCache().get("fail:" + dni) || 0) >= MAX_FAILS;
}

function wrongPass_(dni, message) {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get("fail:" + dni) || 0) + 1;
  cache.put("fail:" + dni, String(n), FAIL_WINDOW_SEC);
  return fail_(message || "DNI o contraseña incorrectos", "BAD_PASS");
}

function clearFails_(dni) {
  CacheService.getScriptCache().remove("fail:" + dni);
}

function makeHash_(pass) {
  var salt = Utilities.getUuid().replace(/-/g, "");
  return "v1$" + HASH_ROUNDS + "$" + salt + "$" + derive_(pass, salt, HASH_ROUNDS);
}

function verifyHash_(pass, stored) {
  var parts = String(stored).split("$");
  if (parts.length !== 4 || parts[0] !== "v1") return false;
  var rounds = Number(parts[1]);
  if (!(rounds > 0 && rounds <= 5000)) return false;
  return sameText_(derive_(pass, parts[2], rounds), parts[3]);
}

function derive_(pass, salt, rounds) {
  var key = Utilities.newBlob(salt).getBytes();
  var bytes = Utilities.newBlob(pass).getBytes();
  for (var i = 0; i < rounds; i++) {
    bytes = Utilities.computeHmacSha256Signature(bytes, key);
  }
  var out = "";
  for (var j = 0; j < bytes.length; j++) {
    out += ("0" + (bytes[j] & 0xff).toString(16)).slice(-2);
  }
  return out;
}

function sameText_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function parseBody_(e) {
  try {
    return JSON.parse((e && e.postData && e.postData.contents) || "{}");
  } catch (err) {
    return null;
  }
}

function num_(v) {
  var n = Number(v);
  return isFinite(n) ? n : "";
}

function clean_(v) {
  return v == null ? "" : String(v).trim();
}

function onlyDni_(raw) {
  var s = clean_(raw).replace(/\D/g, "");
  if (s.length >= 6 && s.length < 8) s = ("00000000" + s).slice(-8);
  return s.length === 8 ? s : "";
}

function flag_(v, fallback) {
  var s = clean_(v).toUpperCase();
  if (!s) return fallback;
  if (/^(TRUE|VERDADERO|1|SI|SÍ|ON|ACTIVO)$/.test(s)) return true;
  if (/^(FALSE|FALSO|0|NO|OFF|INACTIVO)$/.test(s)) return false;
  return fallback;
}

function limaNow_() {
  return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd HH:mm:ss");
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
