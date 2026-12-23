import { useEffect, useState } from "react";
import type React from "react";
import { HEX, previewDrafts } from "./siteSettings";

/** The colours the owner can set. `key` is the saved name, `vars` are the existing shop tokens it drives. */
export type ColorGroup = "brand" | "backgrounds" | "text" | "status" | "elements";
export type ColorField = { key: string; label: string; group: ColorGroup; def: string; vars: string[]; live?: boolean };

export const COLOR_GROUPS: { id: ColorGroup; label: string }[] = [
  { id: "brand", label: "Brand" }, { id: "backgrounds", label: "Backgrounds" }, { id: "text", label: "Text" },
  { id: "status", label: "Status" }, { id: "elements", label: "Elements" },
];

/** Premium White: the default Ashawa palette. Every colour also sets a central --c-<key> variable. */
export const COLOR_FIELDS: ColorField[] = [
  { key: "primary", label: "Primary brand", group: "brand", def: "#102E50", vars: ["--tl-navy", "--lp-navy", "--pm-navy"] },
  { key: "secondary", label: "Secondary brand", group: "brand", def: "#194C78", vars: ["--pm-navy2"] },
  { key: "accent", label: "Accent", group: "brand", def: "#2563EB", vars: ["--tl-blue", "--lp-blue", "--pm-blue", "--deep", "--teal"] },
  { key: "background", label: "Main website background", group: "backgrounds", def: "#F7F8FA", vars: ["--tl-bg", "--bg"] },
  { key: "card", label: "Product card background", group: "backgrounds", def: "#FFFFFF", vars: ["--surface"] },
  { key: "section", label: "Secondary section background", group: "backgrounds", def: "#F0F3F7", vars: ["--surface-2", "--lp-soft", "--pm-tint", "--tint"] },
  { key: "popupBg", live: true, label: "Product popup background", group: "backgrounds", def: "#FFFFFF", vars: [] },
  { key: "header", live: true, label: "Header background", group: "backgrounds", def: "#FFFFFF", vars: [] },
  { key: "topbar", live: true, label: "Top bar background", group: "backgrounds", def: "#0B1F3A", vars: [] },
  { key: "bottombar", live: true, label: "Bottom bar background (phone menu)", group: "backgrounds", def: "#0B2A4A", vars: [] },
  { key: "footer", live: true, label: "Footer background", group: "backgrounds", def: "#102E50", vars: [] },
  { key: "heading", live: true, label: "Main heading", group: "text", def: "#172B45", vars: [] },
  { key: "body", label: "Body text", group: "text", def: "#172B45", vars: ["--tl-text", "--ink", "--pm-ink"] },
  { key: "secondaryText", live: true, label: "Secondary text", group: "text", def: "#64748B", vars: [] },
  { key: "price", live: true, label: "Price text", group: "text", def: "#0B1F3A", vars: [] },
  { key: "muted", label: "Muted text", group: "text", def: "#94A3B8", vars: ["--tl-mute", "--pm-mute", "--muted"] },
  { key: "success", label: "Success", group: "status", def: "#16A34A", vars: ["--tl-green"] },
  { key: "warning", live: true, label: "Warning", group: "status", def: "#F59E0B", vars: [] },
  { key: "error", live: true, label: "Error", group: "status", def: "#DC2626", vars: [] },
  { key: "promo", label: "Discount and promotion", group: "status", def: "#E9A71B", vars: ["--gold"] },
  { key: "buttonBg", live: true, label: "Button background", group: "elements", def: "#102E50", vars: [] },
  { key: "buttonText", live: true, label: "Button text", group: "elements", def: "#FFFFFF", vars: [] },
  { key: "border", label: "Borders", group: "elements", def: "#E8EDF2", vars: ["--tl-line", "--pm-line", "--line"] },
  { key: "inputBg", live: true, label: "Input background", group: "elements", def: "#FFFFFF", vars: [] },
  { key: "badge", live: true, label: "New badge background", group: "elements", def: "#0B1F3A", vars: [] },
  { key: "badgeText", live: true, label: "New badge text", group: "elements", def: "#FFFFFF", vars: [] },
  { key: "icon", live: true, label: "Icons", group: "elements", def: "#172B45", vars: [] },
];

export type Colors = Record<string, string>;
export const defaultColors = (): Colors => Object.fromEntries(COLOR_FIELDS.map(f => [f.key, f.def]));

/**
 * CSS variables for the public shop. Only published, valid colours are used, so with nothing published the shop looks exactly as before.
 * Inline variables sit above the Calm and Comfort theme rules, so published colours apply in every theme.
 */
export function colorVars(c: Colors | undefined): React.CSSProperties | undefined {
  if (!c || !COLOR_FIELDS.some(f => HEX.test(c[f.key] ?? ""))) return undefined;
  const out: Record<string, string> = {};
  for (const f of COLOR_FIELDS) {
    // Once the owner has published colours, any colour not set falls back to the Premium White default.
    const v = HEX.test(c[f.key] ?? "") ? c[f.key] : f.def;
    out[`--c-${f.key}`] = v;
    for (const n of f.vars) out[n] = v;
  }
  return Object.keys(out).length ? (out as React.CSSProperties) : undefined;
}

/** Lets the Colours screen update a preview tab of the shop while the owner edits. Same browser only, and only a tab opened with Preview changes listens. */
const CHANNEL = "sl-colour-preview";
export function sendColourPreview(c: Colors) {
  try { const ch = new BroadcastChannel(CHANNEL); ch.postMessage(c); ch.close(); } catch { /* not supported */ }
}
export function useLiveColours(): Colors | undefined {
  const [live, setLive] = useState<Colors | undefined>();
  useEffect(() => {
    if (!previewDrafts()) return;
    let ch: BroadcastChannel;
    try { ch = new BroadcastChannel(CHANNEL); } catch { return; }
    ch.onmessage = e => { if (e.data && typeof e.data === "object") setLive(e.data as Colors); };
    return () => ch.close();
  }, []);
  return live;
}
