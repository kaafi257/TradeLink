import { HEX } from "./siteSettings";
import type { Colors } from "./siteColors";

/** WCAG relative luminance and contrast ratio of two 6-digit hex colours. */
function lum(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255]
    .map(v => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; })
    .reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

/** Text or icon colour, the colour behind it, and the lowest ratio that is comfortable to read (4.5 for main text, 4 for secondary text, 3 for icons). */
const PAIRS: { label: string; fg: string; bg: string; min: number }[] = [
  { label: "Body text on the page", fg: "body", bg: "background", min: 4.5 },
  { label: "Body text on product cards", fg: "body", bg: "card", min: 4.5 },
  { label: "Main heading on the page", fg: "heading", bg: "background", min: 4.5 },
  { label: "Main heading on sections", fg: "heading", bg: "section", min: 4.5 },
  { label: "Secondary text on the page", fg: "secondaryText", bg: "background", min: 4 },
  { label: "Secondary text on product cards", fg: "secondaryText", bg: "card", min: 4 },
  { label: "Price on product cards", fg: "price", bg: "card", min: 4.5 },
  { label: "Text in the product popup", fg: "body", bg: "popupBg", min: 4.5 },
  { label: "Price in the product popup", fg: "price", bg: "popupBg", min: 4.5 },
  { label: "Button text", fg: "buttonText", bg: "buttonBg", min: 4.5 },
  { label: "New badge text", fg: "badgeText", bg: "badge", min: 4.5 },
  { label: "Icons on the header", fg: "icon", bg: "header", min: 3 },
  { label: "Text on the top bar", fg: "#FFFFFF", bg: "topbar", min: 4.5 },
  { label: "Text on the footer", fg: "#FFFFFF", bg: "footer", min: 4.5 },
  { label: "Footer links", fg: "footerLink", bg: "footer", min: 4.5 },
  { label: "Add button on product cards", fg: "addBtnText", bg: "addBtn", min: 4.5 },
  { label: "Add button on phone shelves", fg: "addBtnText", bg: "railBtn", min: 3 },
  { label: "Add button in the popup", fg: "addBtnText", bg: "popupBtn", min: 4.5 },
  { label: "Text on the request pill", fg: "#FFFFFF", bg: "pill", min: 4.5 },
];

export type ReadIssue = { label: string; fg: string; bg: string; ratio: number; min: number; fgKey?: string; bgKey: string };

/** Pairs that are too close to read. Only pairs where both colours are valid hex codes are checked. */
export function readabilityIssues(v: Colors): ReadIssue[] {
  const out: ReadIssue[] = [];
  for (const p of PAIRS) {
    const fg = p.fg.startsWith("#") ? p.fg : v[p.fg], bg = v[p.bg];
    if (!HEX.test(fg ?? "") || !HEX.test(bg ?? "")) continue;
    const ratio = contrast(fg, bg);
    if (ratio < p.min) out.push({ label: p.label, fg, bg, ratio, min: p.min, fgKey: p.fg.startsWith("#") ? undefined : p.fg, bgKey: p.bg });
  }
  return out;
}
