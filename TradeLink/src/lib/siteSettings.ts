import type React from "react";
import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Maintenance = { on?: boolean; message?: string };
export type Seo = { title?: string; description?: string; image?: string };
export type PageDoc = { title?: string; body?: string; published?: boolean };
export type RowText = { title?: string; sub?: string };
export type Schedule = { from?: string; until?: string };
/** order = desktop (and phone too unless orderPhone is set). schedule = show only between two dates (YYYY-MM-DD, both optional). */
export type Homepage = { hidden?: string[]; rows?: Record<string, RowText>; order?: string[]; orderPhone?: string[]; schedule?: Record<string, Schedule> };
export type Brand = { logo?: string; favicon?: string; main?: string; accent?: string; soft?: string };
export type HeroText = { title?: string; shop?: string; quote?: string };
export type MenuLink = { label: string; url: string };
export type MenuSet = { hidden?: string[]; labels?: Record<string, string>; custom?: MenuLink[] };
export type FooterSet = { hidden?: string[]; title?: string; custom?: MenuLink[] };
export type FaqItem = { q: string; a: string };
export type Faq = { items?: FaqItem[] };
export type Trust = { on?: string[] };
/** Ready-made trust badges. Each one is tied to something Ashawa Online really does, so nothing can be claimed that is not true. */
export const TRUST_BADGES: { id: string; label: string; note: string }[] = [
  { id: "delivery", label: "Delivery", note: "We arrange delivery" },
  { id: "quotes", label: "Quotes", note: "Every order starts with a written quote" },
  { id: "verified", label: "Verified", note: "Suppliers are reviewed by our team" },
  { id: "phone", label: "Phone support", note: "Needs a phone number in Communication" },
  { id: "wholesale", label: "Wholesale prices", note: "Business buyers get bulk prices" },
];
export const DEFAULT_BADGES = ["delivery", "quotes", "verified"];
export type SiteSettings = { maintenance: Maintenance; seo: Seo; pages: Record<string, PageDoc>; homepage: Homepage; brand: Brand; hero: HeroText; menu: MenuSet; footer: FooterSet; faq: Faq; trust: Trust; colors: Record<string, string> };

export const HEX = /^#[0-9a-fA-F]{6}$/;
/** Only web addresses, site paths, mail and phone links are allowed in menus. Anything else is dropped. */
export const cleanUrl = (u: string) => { const t = u.trim(); return /^(https?:\/\/|\/(?!\/)|mailto:|tel:)/i.test(t) ? t : ""; };
export const emptySettings = (): SiteSettings => ({ maintenance: {}, seo: {}, pages: {}, homepage: {}, brand: {}, hero: {}, menu: {}, footer: {}, faq: {}, trust: {}, colors: {} });

/** Homepage sections the owner can show or hide. Rows can also have their own title and subtitle. */
export const HOME_SECTIONS: { id: string; label: string; note: string; row?: { title: string; sub: string } }[] = [
  { id: "browse", label: "Shop by department", note: "Department pictures under the main banner" },
  { id: "promos", label: "Live promotions", note: "Current offers from suppliers" },
  { id: "banners", label: "Promo banners", note: "Wide banners and the three info boxes" },
  { id: "offers", label: "Best deals", note: "Lowest prices right now", row: { title: "Grab our best deals", sub: "Lowest prices right now" } },
  { id: "featured", label: "Featured picks", note: "Products you starred", row: { title: "Featured picks", sub: "Chosen by Ashawa Online" } },
  { id: "new-arrivals", label: "New arrivals", note: "Newest products", row: { title: "New arrivals", sub: "" } },
  { id: "wholesale", label: "Wholesale sourcing", note: "Bulk products for businesses", row: { title: "Wholesale sourcing", sub: "Buy in bulk. Minimum order shown." } },
  { id: "products", label: "Product list", note: "All products with search and filters. Always showing, but you can move it" },
  { id: "rfq", label: "Request a quote banner", note: "Call to action to ask for a quote" },
  { id: "trust", label: "Trust and newsletter", note: "Numbers and the sign-up box" },
];

/** The sections the owner can move up or down. "products" is the full product list: it can be moved but never hidden. Without a saved order the homepage looks exactly as it always has. */
export const HOME_MOVABLE: string[] = ["browse", "banners", "offers", "featured", "new-arrivals", "products", "wholesale", "rfq", "trust"];
const PHONE_DEFAULT = ["browse", "offers", "banners", "featured", "new-arrivals", "products", "wholesale", "rfq", "trust"];
export const defaultHomeOrder = (phone: boolean): string[] => (phone ? PHONE_DEFAULT : HOME_MOVABLE);
/** The order to draw: the saved one (unknown or repeated names dropped, anything missing added at the end), or the default for this screen. */
export function homeOrder(saved: string[] | undefined, phone: boolean, savedPhone?: string[]): string[] {
  const base = defaultHomeOrder(phone);
  if (phone && Array.isArray(savedPhone) && savedPhone.length) saved = savedPhone;
  if (!Array.isArray(saved) || saved.length === 0) return base;
  const seen = new Set<string>(), out: string[] = [];
  for (const id of saved) if (HOME_MOVABLE.includes(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  for (const id of base) if (!seen.has(id)) out.push(id);
  return out;
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** "live" now, "soon" before the start date, "ended" after the end date, "none" when no dates are set. */
export function scheduleState(s: Schedule | undefined, now = today()): "none" | "live" | "soon" | "ended" {
  const f = s?.from?.trim(), u = s?.until?.trim();
  if (!f && !u) return "none";
  if (f && now < f) return "soon";
  if (u && now > u) return "ended";
  return "live";
}

/** Ready-made layouts. Each is a full order of the movable sections. */
export const HOME_LAYOUTS: { id: string; name: string; note: string; order: string[] }[] = [
  { id: "default", name: "Classic", note: "The standard layout", order: HOME_MOVABLE },
  { id: "deals", name: "Deals first", note: "Offers and featured on top", order: ["offers", "banners", "featured", "browse", "new-arrivals", "products", "wholesale", "rfq", "trust"] },
  { id: "browse", name: "Browse first", note: "Shop by department, then products", order: ["browse", "products", "offers", "featured", "new-arrivals", "banners", "wholesale", "rfq", "trust"] },
  { id: "wholesale", name: "Wholesale focus", note: "Business buyers first", order: ["wholesale", "browse", "banners", "offers", "products", "featured", "new-arrivals", "rfq", "trust"] },
];

/** The fixed content pages. The slug is the web address: /p/<slug>. */
export const PAGE_SLUGS: { slug: string; label: string }[] = [
  { slug: "about", label: "About us" },
  { slug: "faq", label: "FAQ" },
  { slug: "delivery", label: "Delivery & returns" },
  { slug: "terms", label: "Terms of service" },
  { slug: "privacy", label: "Privacy policy" },
];

const EMPTY: SiteSettings = emptySettings();
let cache: SiteSettings | null = null;
/** The settings from the last visit: shown at once on refresh, then replaced by the fresh ones. */
const stale: SiteSettings | null = (() => { try { const raw = localStorage.getItem("sl-settings-cache"); return raw ? ({ ...emptySettings(), ...JSON.parse(raw) } as SiteSettings) : null; } catch { return null; } })();
let inflight: Promise<SiteSettings> | null = null;

const PREVIEW_KEY = "tl_preview";
/** Staff preview: drafts chosen in Website Management > Changes, shown only in the tab that was opened for it. */
export function previewDrafts(): Partial<SiteSettings> | null {
  try { const raw = sessionStorage.getItem(PREVIEW_KEY); return raw ? (JSON.parse(raw) as Partial<SiteSettings>) : null; } catch { return null; }
}
export function startPreview(drafts: Record<string, unknown>) { try { sessionStorage.setItem(PREVIEW_KEY, JSON.stringify(drafts)); } catch { /* ignore */ } }
export function stopPreview() { try { sessionStorage.removeItem(PREVIEW_KEY); } catch { /* ignore */ } }

export function loadSiteSettings(force = false): Promise<SiteSettings> {
  if (cache && !force) return Promise.resolve(cache);
  if (!supabase) return Promise.resolve(EMPTY);
  if (inflight && !force) return inflight;
  const read = async () => {
    const out: SiteSettings = emptySettings();
    const { data, error } = await supabase!.from("site_settings").select("key, value");
    if (!error) for (const r of (data ?? []) as { key: keyof SiteSettings; value: never }[]) (out as unknown as Record<string, unknown>)[r.key] = r.value;
    return out;
  };
  inflight = (async () => {
    // Scheduled changes whose time has come go live here. If none exist (or the update is not installed) this does nothing.
    const due = Promise.resolve(supabase!.rpc("site_apply_due")).then(r => Number(r.data) || 0, () => 0);
    let out = await read();
    if ((await due) > 0) out = await read();
    const pv = previewDrafts();
    if (pv) out = { ...out, ...pv } as SiteSettings;
    cache = out; inflight = null;
    if (!pv) { try { localStorage.setItem("sl-settings-cache", JSON.stringify(out)); } catch { /* storage full or blocked */ } }
    return out;
  })().catch(() => { inflight = null; return EMPTY; });
  return inflight;
}

/** Public site settings (maintenance, search details, content pages). Empty until loaded, and empty if the table does not exist yet. */
export function useSiteSettings(): { settings: SiteSettings; loaded: boolean; reload: () => void } {
  const [settings, set] = useState<SiteSettings>(cache ?? stale ?? EMPTY);
  const [loaded, setLoaded] = useState(!!cache);
  const reload = () => { void loadSiteSettings(true).then(s => { set(s); setLoaded(true); }); };
  useEffect(() => { let on = true; void loadSiteSettings().then(s => { if (on) { set(s); setLoaded(true); } }); return () => { on = false; }; }, []);
  return { settings, loaded, reload };
}

/** Brand colours as CSS variables for the public site. Only valid colours are used; nothing set means the usual navy and blue. */
export function brandVars(b: Brand): React.CSSProperties | undefined {
  const v: Record<string, string> = {};
  if (b.main && HEX.test(b.main)) { v["--tl-navy"] = b.main; v["--lp-navy"] = b.main; }
  if (b.accent && HEX.test(b.accent)) { v["--tl-blue"] = b.accent; v["--lp-blue"] = b.accent; }
  if (b.soft && HEX.test(b.soft)) v["--lp-soft"] = b.soft;
  return Object.keys(v).length ? (v as React.CSSProperties) : undefined;
}
