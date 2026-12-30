import { APP_NAME, formatFechaEs } from "./config.js";
import { claseNivel, clasePrioridad, formatM3, formatPct } from "./calc.js";

const W = 1080;
const PAD = 56;
const LOGO = "./assets/logo-qberries.png";

const FILL = {
  "lvl-lleno": { bg: "#fee2e2", fg: "#991b1b" },
  "lvl-casi": { bg: "#ffedd5", fg: "#9a3412" },
  "lvl-llenar": { bg: "#fef3c7", fg: "#92400e" },
  "lvl-medio": { bg: "#fef9c3", fg: "#854d0e" },
  "lvl-bajo": { bg: "#dcfce7", fg: "#166534" },
  "lvl-vacio": { bg: "#dbeafe", fg: "#1b4f72" },
  "pri-alta": { bg: "#fee2e2", fg: "#991b1b" },
  "pri-media": { bg: "#fef3c7", fg: "#92400e" },
  "pri-baja": { bg: "#dcfce7", fg: "#166534" },
};

function fundoNombre(etapa) {
  const text = String(etapa || "");
  if (/2/.test(text)) return "Licapa II";
  if (/1/.test(text)) return "Licapa I";
  return text;
}

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth ? img : null);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function loadAsset(path) {
  try {
    const hit = typeof caches !== "undefined" ? await caches.match(path, { ignoreSearch: true }) : null;
    const res = hit || (await fetch(path));
    if (res.ok) {
      const url = URL.createObjectURL(await res.blob());
      const img = await loadImage(url);
      if (img) return img;
      URL.revokeObjectURL(url);
    }
  } catch { /* sin logo */ }
  return loadImage(path);
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text || "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= maxWidth) line = next;
    else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function paintPill(ctx, text, kind, x, y) {
  const tone = FILL[kind] || { bg: "#eef2ef", fg: "#334155" };
  ctx.font = "700 28px sans-serif";
  const w = ctx.measureText(text).width + 36;
  roundRect(ctx, x, y, w, 48, 24);
  ctx.fillStyle = tone.bg;
  ctx.fill();
  ctx.fillStyle = tone.fg;
  ctx.fillText(text, x + 18, y + 33);
  return w;
}

function row(ctx, label, value, y, maxW) {
  ctx.fillStyle = "#64748b";
  ctx.font = "700 24px sans-serif";
  ctx.fillText(label, PAD, y);
  ctx.fillStyle = "#111111";
  ctx.font = "800 34px sans-serif";
  const lines = wrapLines(ctx, value || "—", maxW);
  let yy = y + 40;
  for (const line of lines) {
    ctx.fillText(line, PAD, yy);
    yy += 42;
  }
  return yy + 18;
}

function box(ctx, label, value, kind, x, y, w, h) {
  const tone = FILL[kind] || { bg: "#f8fafc", fg: "#111111" };
  roundRect(ctx, x, y, w, h, 22);
  ctx.fillStyle = tone.bg;
  ctx.fill();
  ctx.fillStyle = kind ? tone.fg : "#64748b";
  ctx.font = "800 20px sans-serif";
  ctx.fillText(label, x + 20, y + 34);
  ctx.fillStyle = kind ? tone.fg : "#111111";
  ctx.font = "800 36px sans-serif";
  const lines = wrapLines(ctx, value || "—", w - 40);
  ctx.fillText(lines[0], x + 20, y + 82);
}

async function canvasToPng(canvas) {
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((out) => (out ? resolve(out) : reject(new Error("png"))), "image/png");
  });
  return { blob, dataUrl: canvas.toDataURL("image/png") };
}

export async function buildInspeccionImage(p = {}) {
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = 1680;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, canvas.height);

  const logo = await loadAsset(LOGO);
  if (logo) ctx.drawImage(logo, PAD, 40, 86, 86);
  ctx.fillStyle = "#e31e24";
  ctx.font = "800 22px sans-serif";
  ctx.fillText("Q BERRIES · SSOMA", logo ? PAD + 104 : PAD, 72);
  ctx.fillStyle = "#1f3d2a";
  ctx.font = "800 40px sans-serif";
  ctx.fillText(APP_NAME, logo ? PAD + 104 : PAD, 118);

  ctx.fillStyle = "#eef2ef";
  ctx.fillRect(0, 156, W, 8);

  let y = 210;
  y = row(ctx, "CODIGO DE BAÑO", p.codigo, y, W - PAD * 2);
  y = row(ctx, "FUNDO", p.fundo || p.etapa, y, W - PAD * 2);
  y = row(ctx, "TIPO", p.tipo, y, W - PAD * 2);
  y = row(ctx, "CAPACIDAD (m3)", `${formatM3(p.capacidad)} m³`, y, W - PAD * 2);
  y = row(ctx, "PORCENTAJE DE LLENADO (%)", formatPct(p.porcentaje), y, W - PAD * 2);

  const gap = 20;
  const colW = (W - PAD * 2 - gap) / 2;
  const boxH = 112;
  box(ctx, "NIVEL DE LLENADO", p.nivel, claseNivel(p.nivel), PAD, y, colW, boxH);
  box(ctx, "VOLUMEN ACUMULADO ESTIMADO (m³)", `${formatM3(p.volumen)} m³`, "", PAD + colW + gap, y, colW, boxH);
  y += boxH + gap;
  box(ctx, "PRIORIDAD DE SUCCIÓN", p.prioridad, clasePrioridad(p.prioridad), PAD, y, colW, boxH);
  box(ctx, "CAPACIDAD DISPONIBLE (m3)", formatM3(p.disponible), "", PAD + colW + gap, y, colW, boxH);
  y += boxH + 36;

  const pct = p.porcentaje == null ? 0 : Math.max(0, Math.min(100, Math.round(Number(p.porcentaje) * 100)));
  roundRect(ctx, PAD, y, W - PAD * 2, 18, 9);
  ctx.fillStyle = "#eef2ef";
  ctx.fill();
  const tone = FILL[claseNivel(p.nivel)] || { fg: "#3d8f3f" };
  if (pct > 0) {
    roundRect(ctx, PAD, y, Math.max(18, ((W - PAD * 2) * pct) / 100), 18, 9);
    ctx.fillStyle = tone.fg;
    ctx.fill();
  }
  y += 56;

  y = row(ctx, "OBSERVACIONES", p.observaciones || "Sin observaciones", y, W - PAD * 2);
  y = row(ctx, "INSPECTOR", [p.inspector_nombre, p.inspector_dni].filter(Boolean).join(" · ") || "—", y, W - PAD * 2);
  y = row(ctx, "FECHA DE INSPECCIÓN", formatFechaEs(p.fecha_inspeccion || p.fecha_local), y, W - PAD * 2);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 20px sans-serif";
  ctx.fillText("Generada en el celular · Q Berries", PAD, Math.min(canvas.height - 36, y + 24));

  const used = Math.min(canvas.height, Math.max(1480, y + 80));
  if (used < canvas.height) {
    const cut = document.createElement("canvas");
    cut.width = W;
    cut.height = used;
    const cutCtx = cut.getContext("2d");
    cutCtx.fillStyle = "#ffffff";
    cutCtx.fillRect(0, 0, W, used);
    cutCtx.drawImage(canvas, 0, 0);
    return canvasToPng(cut);
  }
  return canvasToPng(canvas);
}

export async function buildMatrizImage(banos = [], estado = {}) {
  const rowH = 128;
  const head = 190;
  const foot = 80;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = head + banos.length * rowH + foot;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const logo = await loadAsset(LOGO);
  if (logo) ctx.drawImage(logo, PAD, 36, 72, 72);
  ctx.fillStyle = "#e31e24";
  ctx.font = "800 20px sans-serif";
  ctx.fillText("Q BERRIES · SSOMA", logo ? PAD + 88 : PAD, 64);
  ctx.fillStyle = "#1f3d2a";
  ctx.font = "800 36px sans-serif";
  ctx.fillText("Estado de pozos sépticos", logo ? PAD + 88 : PAD, 108);
  ctx.fillStyle = "#64748b";
  ctx.font = "700 22px sans-serif";
  const listos = banos.filter((b) => estado[b.codigo]).length;
  ctx.fillText(`${listos} de ${banos.length} inspeccionados · ${formatFechaEs(new Date().toISOString())}`, PAD, 154);

  banos.forEach((bano, i) => {
    const y = head + i * rowH;
    const last = estado[bano.codigo];
    ctx.fillStyle = i % 2 ? "#f8fafc" : "#ffffff";
    ctx.fillRect(0, y, W, rowH);
    ctx.fillStyle = "#111111";
    ctx.font = "800 28px sans-serif";
    ctx.fillText(String(bano.codigo || ""), PAD, y + 38);
    ctx.fillStyle = "#64748b";
    ctx.font = "700 20px sans-serif";
    ctx.fillText(`${fundoNombre(bano.etapa)} · ${formatM3(bano.capacidad)} m³ · ${bano.tipo}`, PAD, y + 66);
    if (last) {
      paintPill(ctx, last.nivel || "—", claseNivel(last.nivel), PAD, y + 74);
      ctx.font = "800 30px sans-serif";
      ctx.fillStyle = "#111111";
      ctx.textAlign = "right";
      ctx.fillText(formatPct(last.porcentaje), W - PAD, y + 46);
      ctx.font = "700 20px sans-serif";
      ctx.fillStyle = "#64748b";
      ctx.fillText(`${formatM3(last.volumen)} m³ · ${last.prioridad || ""}`, W - PAD, y + 104);
      ctx.textAlign = "left";
    } else {
      ctx.fillStyle = "#94a3b8";
      ctx.font = "700 22px sans-serif";
      ctx.textAlign = "right";
      ctx.fillText("Sin inspección", W - PAD, y + 70);
      ctx.textAlign = "left";
    }
  });

  ctx.fillStyle = "#94a3b8";
  ctx.font = "700 20px sans-serif";
  ctx.fillText("Generada en el celular · Q Berries", PAD, canvas.height - 32);
  return canvasToPng(canvas);
}

export function fileNameInspeccion(p = {}) {
  const code = String(p.codigo || "bano")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\-]+/g, "-")
    .replace(/-+/g, "-");
  const fecha = String(p.fecha_inspeccion || p.fecha_local || "").slice(0, 10) || "inspeccion";
  return `pozo-${code}-${fecha}.png`;
}

export function fileNameMatriz() {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `pozos-qb-${stamp}.png`;
}
