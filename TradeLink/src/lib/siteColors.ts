import { useEffect, useState } from "react";
import type React from "react";
import { HEX, previewDrafts } from "./siteSettings";

/** The colours the owner can set. `key` is the saved name, `vars` are the existing shop tokens it drives. */
export type ColorGroup = "brand" | "backgrounds" | "text" | "status" | "elements";
export type ColorField = { key: string; label: string; group: ColorGroup; def: string; vars: string[]; live?: boolean; optional?: boolean };
/* `optional` colours only apply once the owner changes them from the default, so the shop keeps its own per-category colours until then. */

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
  { key: "addBtn", live: true, label: "Add to request button (product cards)", group: "elements", def: "#111111", vars: [] },
  { key: "railBtn", live: true, label: "Add button on phone shelves", group: "elements", def: "#1479C2", vars: [] },
  { key: "popupBtn", live: true, label: "Add to request button (popup)", group: "elements", def: "#2563EB", vars: [] },
  { key: "addBtnText", live: true, label: "Add button text and icon", group: "elements", def: "#FFFFFF", vars: [] },
  { key: "stars", live: true, label: "Rating stars", group: "elements", def: "#F5A524", vars: [] },
  { key: "heart", live: true, label: "Saved heart", group: "elements", def: "#E0334C", vars: [] },
  { key: "pill", live: true, label: "Request pill background", group: "elements", def: "#08467A", vars: [] },
  { key: "footerLink", live: true, label: "Footer links", group: "text", def: "#FFFFFF", vars: [] },
  { key: "badge", live: true, label: "New badge background", group: "elements", def: "#0B1F3A", vars: [] },
  { key: "badgeText", live: true, label: "New badge text", group: "elements", def: "#FFFFFF", vars: [] },
  { key: "catTint", live: true, optional: true, label: "Category tiles: background (default keeps each category's own colour)", group: "elements", def: "#EAF1FD", vars: [] },
  { key: "catIcon", live: true, optional: true, label: "Category tiles: icon (default keeps each category's own colour)", group: "elements", def: "#2563EB", vars: [] },
  { key: "catAccent", live: true, optional: true, label: "Category tiles: border and glow (default keeps each category's own colour)", group: "elements", def: "#2563EB", vars: [] },
  { key: "photoBg", live: true, optional: true, label: "Photo backdrop: cards and popup (default keeps the soft blue and blurred photo)", group: "backgrounds", def: "#F1F5FB", vars: [] },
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
    if (f.optional && v.toLowerCase() === f.def.toLowerCase()) continue;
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

/** Ready-made colour sets. Each one is applied to the draft only, on top of the Premium White defaults; nothing goes live until the owner publishes. */
export type ColorTheme = { id: string; name: string; colors: Colors };
export const COLOR_THEMES: ColorTheme[] = [
  { id: "market-orange", name: "Market Orange", colors: {
    primary: "#232F3E", secondary: "#37475A", accent: "#C45500", background: "#EAEDED", section: "#E1E5E8", topbar: "#131921", bottombar: "#232F3E", footer: "#232F3E", heading: "#0F1111", body: "#0F1111", secondaryText: "#565959", price: "#B12704", buttonBg: "#FFD814", buttonText: "#0F1111", border: "#D5D9D9", addBtn: "#FFD814", railBtn: "#FFD814", popupBtn: "#FFD814", addBtnText: "#0F1111", pill: "#232F3E", badge: "#CC0C39", badgeText: "#FFFFFF", icon: "#0F1111" } },
  { id: "fresh-grocer", name: "Fresh Grocer", colors: {
    primary: "#0A6B3A", secondary: "#14854A", accent: "#0A8A44", background: "#F4F9F4", section: "#E7F2E8", topbar: "#0A6B3A", bottombar: "#0A6B3A", footer: "#0A4D2A", heading: "#10281B", body: "#10281B", secondaryText: "#4A6355", price: "#0A6B3A", buttonBg: "#0A7A40", buttonText: "#FFFFFF", border: "#D9E8DB", addBtn: "#0A7A40", railBtn: "#0A7A40", popupBtn: "#0A7A40", addBtnText: "#FFFFFF", pill: "#0A6B3A", badge: "#E8A200", badgeText: "#1B1300", icon: "#10281B" } },
  { id: "royal-blue", name: "Royal Blue Retail", colors: {
    primary: "#0B3D91", secondary: "#1E57B8", accent: "#1E57B8", background: "#F3F6FB", section: "#E5ECF7", topbar: "#0B3D91", bottombar: "#0B3D91", footer: "#0A2F73", heading: "#0E1B33", body: "#0E1B33", secondaryText: "#4B5B78", price: "#0B3D91", buttonBg: "#0B3D91", buttonText: "#FFFFFF", border: "#D6DFEE", addBtn: "#0B3D91", railBtn: "#0B3D91", popupBtn: "#0B3D91", addBtnText: "#FFFFFF", pill: "#0B3D91", badge: "#FFC220", badgeText: "#1A1400", icon: "#0E1B33" } },
  { id: "monochrome", name: "Clean Monochrome", colors: {
    primary: "#111111", secondary: "#2B2B2B", accent: "#111111", background: "#FAFAFA", section: "#F0F0F0", topbar: "#111111", bottombar: "#111111", footer: "#111111", heading: "#111111", body: "#1F1F1F", secondaryText: "#5C5C5C", price: "#111111", buttonBg: "#111111", buttonText: "#FFFFFF", border: "#E4E4E4", addBtn: "#111111", railBtn: "#111111", popupBtn: "#111111", addBtnText: "#FFFFFF", pill: "#111111", badge: "#111111", badgeText: "#FFFFFF", icon: "#111111" } },
  { id: "coral-fashion", name: "Coral Fashion", colors: {
    primary: "#2A1F2D", secondary: "#43344A", accent: "#D63B4A", background: "#FFF8F6", section: "#FDECE8", topbar: "#2A1F2D", bottombar: "#2A1F2D", footer: "#2A1F2D", heading: "#2A1F2D", body: "#2A1F2D", secondaryText: "#6E5B66", price: "#C7303F", buttonBg: "#C7303F", buttonText: "#FFFFFF", border: "#F3DDD8", addBtn: "#C7303F", railBtn: "#C7303F", popupBtn: "#C7303F", addBtnText: "#FFFFFF", pill: "#2A1F2D", badge: "#C7303F", badgeText: "#FFFFFF", icon: "#2A1F2D" } },
  { id: "modern-teal", name: "Modern Teal", colors: {
    primary: "#0F4C4A", secondary: "#0F766E", accent: "#0F766E", background: "#F2F8F8", section: "#E2F0F0", topbar: "#0F4C4A", bottombar: "#0F4C4A", footer: "#0B3A38", heading: "#0B2B2A", body: "#0B2B2A", secondaryText: "#46605F", price: "#0F766E", buttonBg: "#0F766E", buttonText: "#FFFFFF", border: "#D3E5E4", addBtn: "#0F766E", railBtn: "#0F766E", popupBtn: "#0F766E", addBtnText: "#FFFFFF", pill: "#0F4C4A", badge: "#F59E0B", badgeText: "#1C1200", icon: "#0B2B2A" } },
  { id: "beauty-plum", name: "Beauty Plum", colors: {
    primary: "#4A1D6B", secondary: "#6B2D96", accent: "#7E3AB5", background: "#FAF7FC", section: "#F1E9F7", topbar: "#4A1D6B", bottombar: "#4A1D6B", footer: "#351350", heading: "#25113A", body: "#25113A", secondaryText: "#66507A", price: "#5B21B6", buttonBg: "#5B21B6", buttonText: "#FFFFFF", border: "#E7DBF0", addBtn: "#5B21B6", railBtn: "#5B21B6", popupBtn: "#5B21B6", addBtnText: "#FFFFFF", pill: "#4A1D6B", badge: "#DB2777", badgeText: "#FFFFFF", icon: "#25113A" } },
  { id: "warm-artisan", name: "Warm Artisan", colors: {
    primary: "#5A3A22", secondary: "#7A5232", accent: "#A0522D", background: "#FBF6EF", section: "#F3E9DA", topbar: "#5A3A22", bottombar: "#5A3A22", footer: "#3F2815", heading: "#2E1D10", body: "#2E1D10", secondaryText: "#6F5A48", price: "#7A3E12", buttonBg: "#7A4A25", buttonText: "#FFFFFF", border: "#E8DAC6", addBtn: "#7A4A25", railBtn: "#7A4A25", popupBtn: "#7A4A25", addBtnText: "#FFFFFF", pill: "#5A3A22", badge: "#A0522D", badgeText: "#FFFFFF", icon: "#2E1D10" } },
  { id: "navy-gold", name: "Navy & Gold", colors: {
    primary: "#0B1F3A", secondary: "#1B3A63", accent: "#A8741A", background: "#F8F6F1", section: "#EFEBE1", topbar: "#0B1F3A", bottombar: "#0B1F3A", footer: "#0B1F3A", heading: "#0B1F3A", body: "#1A2434", secondaryText: "#5A6272", price: "#0B1F3A", buttonBg: "#0B1F3A", buttonText: "#FFFFFF", border: "#E5DFD0", addBtn: "#0B1F3A", railBtn: "#0B1F3A", popupBtn: "#0B1F3A", addBtnText: "#FFFFFF", pill: "#0B1F3A", badge: "#C9A24B", badgeText: "#1A1200", icon: "#0B1F3A" } },
  { id: "bold-red", name: "Bold Red Deals", colors: {
    primary: "#7F1D1D", secondary: "#991B1B", accent: "#C81E1E", background: "#FFF7F7", section: "#FDECEC", topbar: "#7F1D1D", bottombar: "#991B1B", footer: "#5E1414", heading: "#261010", body: "#261010", secondaryText: "#6B4A4A", price: "#C81E1E", buttonBg: "#C81E1E", buttonText: "#FFFFFF", border: "#F3DADA", addBtn: "#C81E1E", railBtn: "#C81E1E", popupBtn: "#C81E1E", addBtnText: "#FFFFFF", pill: "#7F1D1D", badge: "#FACC15", badgeText: "#261400", icon: "#261010" } },
];
