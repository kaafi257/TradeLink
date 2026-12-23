import { HEX } from "./siteSettings";
import { COLOR_FIELDS, defaultColors, type Colors } from "./siteColors";
import { contrast, readabilityIssues, type ReadIssue } from "./colourContrast";

/** Accepts "abc", "#abc", "AABBCC" or "#aabbcc" and returns "#AABBCC", or "" when it is not a colour. */
export function normHex(s: string): string {
  let t = (s ?? "").trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(t)) t = t.split("").map(c => c + c).join("");
  return /^[0-9a-fA-F]{6}$/.test(t) ? `#${t.toUpperCase()}` : "";
}

type HSL = { h: number; s: number; l: number };
export function toHsl(hex: string): HSL {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
  let h = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h = (h * 60 + 360) % 360;
  }
  return { h, s, l };
}
export function fromHsl({ h, s, l }: HSL): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const to = (v: number) => Math.round(Math.min(1, Math.max(0, v + m)) * 255).toString(16).padStart(2, "0");
  return `#${to(r)}${to(g)}${to(b)}`.toUpperCase();
}

/** Moves one colour lighter or darker until it reaches the wanted contrast with the colour behind it. Returns the original when it already passes or cannot pass. */
export function nudgeToContrast(fg: string, bg: string, min: number): string {
  if (contrast(fg, bg) >= min) return fg;
  const base = toHsl(fg);
  for (const dir of [contrast("#000000", bg) >= contrast("#FFFFFF", bg) ? -1 : 1, contrast("#000000", bg) >= contrast("#FFFFFF", bg) ? 1 : -1]) {
    for (let i = 1; i <= 100; i++) {
      const l = base.l + dir * i * 0.01;
      if (l < 0 || l > 1) break;
      const c = fromHsl({ ...base, l });
      if (contrast(c, bg) >= min) return c;
    }
  }
  return fg;
}

/** The one colour change that would fix a single unreadable pair, or null when no nearby colour reaches the wanted contrast. */
export function suggestFix(v: Colors, i: ReadIssue): { key: string; to: string } | null {
  const key = i.fgKey ?? i.bgKey;
  const to = i.fgKey ? nudgeToContrast(v[i.fgKey], v[i.bgKey], i.min) : nudgeToContrast(v[i.bgKey], i.fg, i.min);
  return to.toUpperCase() === (v[key] ?? "").toUpperCase() ? null : { key, to };
}

/** Fixes every unreadable pair by nudging the text colour (or, for white text on a bar, the bar colour) just far enough. Colours that already pass are untouched. */
export function autoFixReadability(v: Colors): Colors {
  const out = { ...v };
  for (let round = 0; round < 3; round++) {
    const issues = readabilityIssues(out);
    if (!issues.length) break;
    for (const i of issues) {
      const key = i.fgKey ?? i.bgKey;
      const next = i.fgKey ? nudgeToContrast(out[i.fgKey], out[i.bgKey], i.min) : nudgeToContrast(out[i.bgKey], i.fg, i.min);
      out[key] = next;
    }
  }
  return out;
}

export type PaletteStyle = "classic" | "soft" | "deep";
export const PALETTE_STYLES: { id: PaletteStyle; name: string; note: string }[] = [
  { id: "classic", name: "Classic", note: "Balanced and clean" },
  { id: "soft", name: "Soft", note: "Lighter, friendly" },
  { id: "deep", name: "Deep", note: "Dark, premium bars" },
];

/** Builds a full, harmonious shop palette from one brand colour. Status colours and promotion gold stay as they are. */
export function generatePalette(brand: string, style: PaletteStyle): Colors {
  const b = toHsl(brand), h = b.h, d = defaultColors();
  const sat = Math.min(0.85, Math.max(0.35, b.s));
  const pl = style === "deep" ? 0.15 : style === "soft" ? 0.3 : 0.2;
  const primary = fromHsl({ h, s: sat, l: pl });
  const bar = fromHsl({ h, s: sat, l: style === "deep" ? 0.1 : pl - 0.02 });
  const tint = style === "soft" ? 0.4 : 0.25;
  const ink = fromHsl({ h, s: 0.35, l: 0.14 });
  const out: Colors = {
    ...d,
    primary, secondary: fromHsl({ h, s: sat, l: pl + 0.08 }), accent: nudgeToContrast(brand.toUpperCase(), "#FFFFFF", 4.5),
    background: fromHsl({ h, s: tint, l: 0.975 }), card: "#FFFFFF", section: fromHsl({ h, s: tint, l: 0.945 }),
    popupBg: "#FFFFFF", header: "#FFFFFF", topbar: bar, bottombar: bar, footer: primary,
    heading: ink, body: ink, secondaryText: fromHsl({ h, s: 0.15, l: 0.4 }), price: primary, muted: fromHsl({ h, s: 0.12, l: 0.45 }),
    buttonBg: primary, buttonText: "#FFFFFF", border: fromHsl({ h, s: 0.2, l: 0.9 }), inputBg: "#FFFFFF",
    badge: fromHsl({ h, s: sat, l: pl + 0.04 }), badgeText: "#FFFFFF", icon: ink,
  };
  return out;
}

/** The family of colour-vision views the preview can imitate. These are close approximations, good enough to spot a pair that would blur together. */
export const VISION_MODES: { id: string; name: string; m?: string }[] = [
  { id: "none", name: "Normal vision" },
  { id: "protan", name: "Red-blind (protanopia)", m: "0.152286 1.052583 -0.204868 0 0  0.114503 0.786281 0.099216 0 0  -0.003882 -0.048116 1.051998 0 0  0 0 0 1 0" },
  { id: "deutan", name: "Green-blind (deuteranopia)", m: "0.367322 0.860646 -0.227968 0 0  0.280085 0.672501 0.047413 0 0  -0.011820 0.042940 0.968881 0 0  0 0 0 1 0" },
  { id: "tritan", name: "Blue-blind (tritanopia)", m: "1.255528 -0.076749 -0.178779 0 0  -0.078411 0.930809 0.147602 0 0  0.004733 0.691367 0.303900 0 0  0 0 0 1 0" },
  { id: "grey", name: "Greyscale" },
];

/** Export format: a small JSON file that holds only valid colours. */
export function exportPalette(c: Colors, name = "Ashawa colours"): string {
  const colors: Colors = {};
  for (const f of COLOR_FIELDS) if (HEX.test(c[f.key] ?? "")) colors[f.key] = c[f.key].toUpperCase();
  return JSON.stringify({ app: "ashawa-colours", version: 1, name, colors }, null, 2);
}
/** Reads an exported file (or a plain { key: "#hex" } object). Unknown keys and bad colours are ignored. Returns null when nothing usable is inside. */
export function parsePalette(text: string): { name: string; colors: Colors } | null {
  try {
    const j = JSON.parse(text);
    const src = j && typeof j === "object" && j.colors && typeof j.colors === "object" ? j.colors : j;
    const colors: Colors = {};
    for (const f of COLOR_FIELDS) { const v = normHex(String((src as Record<string, unknown>)?.[f.key] ?? "")); if (v) colors[f.key] = v; }
    if (!Object.keys(colors).length) return null;
    return { name: typeof j?.name === "string" && j.name ? j.name.slice(0, 40) : "Imported colours", colors };
  } catch { return null; }
}

/** Small per-browser stores: the owner's own palettes and a history of what was published. */
export type SavedPalette = { id: string; name: string; at: number; colors: Colors };
const MINE = "ash-colour-mine", HIST = "ash-colour-history";
function read(key: string): SavedPalette[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? "[]"); return Array.isArray(v) ? v.filter(x => x && x.colors && x.id) : []; } catch { return []; }
}
function write(key: string, v: SavedPalette[]) { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } }
export const loadMine = () => read(MINE);
export const saveMine = (v: SavedPalette[]) => write(MINE, v.slice(0, 20));
export const loadHistory = () => read(HIST);
export function pushHistory(colors: Colors) {
  const h = read(HIST);
  if (h[0] && COLOR_FIELDS.every(f => (h[0].colors[f.key] ?? "") === (colors[f.key] ?? ""))) return;
  write(HIST, [{ id: String(Date.now()), name: "Published", at: Date.now(), colors }, ...h].slice(0, 10));
}
