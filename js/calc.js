export function parseNumero(raw) {
  const text = String(raw ?? "").trim().replace(",", ".");
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function round3(n) {
  return Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
}

export function formatM3(n) {
  if (n == null || n === "") return "—";
  const v = round3(n);
  return Number.isInteger(v) ? String(v) : String(v);
}

export function formatPct(ratio) {
  if (ratio == null || ratio === "") return "—";
  return `${Math.round(Number(ratio) * 1000) / 10}%`.replace(".0%", "%");
}

export function nivelDe(ratio) {
  if (ratio == null || ratio === "") return "";
  const p = Number(ratio);
  if (!Number.isFinite(p)) return "";
  if (p === 0) return "VACIO";
  if (p <= 0.3) return "BAJO";
  if (p <= 0.5) return "MEDIO";
  if (p <= 0.8) return "POR LLENAR";
  if (p < 1) return "CASI LLENO";
  return "LLENO";
}

export function prioridadDe(nivel) {
  if (!nivel) return "";
  if (nivel === "LLENO" || nivel === "CASI LLENO") return "ALTA";
  if (nivel === "POR LLENAR") return "MEDIA";
  return "BAJA";
}

export function parsePorcentaje(raw) {
  const text = String(raw ?? "").trim().replace("%", "").replace(",", ".");
  if (!text) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

export function calcular(capacidad, porcentajeRaw) {
  const cap = Number(capacidad);
  const pct = parsePorcentaje(porcentajeRaw);
  if (!Number.isFinite(cap) || cap <= 0 || pct == null) {
    return {
      ok: false,
      volumen: null,
      porcentaje: pct,
      nivel: "",
      prioridad: "",
      disponible: null,
    };
  }
  const porcentaje = Math.max(0, pct) / 100;
  const volumen = cap * porcentaje;
  const nivel = nivelDe(porcentaje);
  return {
    ok: true,
    volumen: round3(volumen),
    porcentaje: round3(porcentaje),
    nivel,
    prioridad: prioridadDe(nivel),
    disponible: round3(Math.max(0, cap - volumen)),
  };
}

export function claseNivel(nivel) {
  const key = String(nivel || "").toUpperCase();
  if (key === "LLENO") return "lvl-lleno";
  if (key === "CASI LLENO") return "lvl-casi";
  if (key === "POR LLENAR") return "lvl-llenar";
  if (key === "MEDIO" || key === "MITAD") return "lvl-medio";
  if (key === "BAJO") return "lvl-bajo";
  if (key === "VACIO") return "lvl-vacio";
  return "";
}

export function clasePrioridad(prioridad) {
  const key = String(prioridad || "").toUpperCase();
  if (key === "ALTA") return "pri-alta";
  if (key === "MEDIA") return "pri-media";
  if (key === "BAJA") return "pri-baja";
  return "";
}
