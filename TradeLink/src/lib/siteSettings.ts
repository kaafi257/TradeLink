import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Maintenance = { on?: boolean; message?: string };
export type Seo = { title?: string; description?: string; image?: string };
export type PageDoc = { title?: string; body?: string; published?: boolean };
export type RowText = { title?: string; sub?: string };
export type Homepage = { hidden?: string[]; rows?: Record<string, RowText> };
export type SiteSettings = { maintenance: Maintenance; seo: Seo; pages: Record<string, PageDoc>; homepage: Homepage };

/** Homepage sections the owner can show or hide. Rows can also have their own title and subtitle. */
export const HOME_SECTIONS: { id: string; label: string; note: string; row?: { title: string; sub: string } }[] = [
  { id: "browse", label: "Shop by department", note: "Department pictures under the main banner" },
  { id: "promos", label: "Live promotions", note: "Current offers from suppliers" },
  { id: "banners", label: "Promo banners", note: "Wide banners and the three info boxes" },
  { id: "offers", label: "Best deals", note: "Lowest prices right now", row: { title: "Grab our best deals", sub: "Lowest prices right now" } },
  { id: "featured", label: "Featured picks", note: "Products you starred", row: { title: "Featured picks", sub: "Chosen by TradeLink" } },
  { id: "new-arrivals", label: "New arrivals", note: "Newest products", row: { title: "New arrivals", sub: "" } },
  { id: "wholesale", label: "Wholesale sourcing", note: "Bulk products for businesses", row: { title: "Wholesale sourcing", sub: "Buy in bulk. Minimum order shown." } },
  { id: "rfq", label: "Request a quote banner", note: "Call to action to ask for a quote" },
  { id: "trust", label: "Trust and newsletter", note: "Numbers and the sign-up box" },
];

/** The fixed content pages. The slug is the web address: /p/<slug>. */
export const PAGE_SLUGS: { slug: string; label: string }[] = [
  { slug: "about", label: "About us" },
  { slug: "faq", label: "FAQ" },
  { slug: "delivery", label: "Delivery & returns" },
  { slug: "terms", label: "Terms of service" },
  { slug: "privacy", label: "Privacy policy" },
];

const EMPTY: SiteSettings = { maintenance: {}, seo: {}, pages: {}, homepage: {} };
let cache: SiteSettings | null = null;
let inflight: Promise<SiteSettings> | null = null;

export function loadSiteSettings(force = false): Promise<SiteSettings> {
  if (cache && !force) return Promise.resolve(cache);
  if (!supabase) return Promise.resolve(EMPTY);
  if (inflight && !force) return inflight;
  inflight = Promise.resolve(supabase.from("site_settings").select("key, value")).then(({ data, error }) => {
    const out: SiteSettings = { maintenance: {}, seo: {}, pages: {}, homepage: {} };
    if (!error) for (const r of (data ?? []) as { key: keyof SiteSettings; value: never }[]) (out as unknown as Record<string, unknown>)[r.key] = r.value;
    cache = out; inflight = null; return out;
  }, () => { inflight = null; return EMPTY; });
  return inflight;
}

/** Public site settings (maintenance, search details, content pages). Empty until loaded, and empty if the table does not exist yet. */
export function useSiteSettings(): { settings: SiteSettings; loaded: boolean; reload: () => void } {
  const [settings, set] = useState<SiteSettings>(cache ?? EMPTY);
  const [loaded, setLoaded] = useState(!!cache);
  const reload = () => { void loadSiteSettings(true).then(s => { set(s); setLoaded(true); }); };
  useEffect(() => { let on = true; void loadSiteSettings().then(s => { if (on) { set(s); setLoaded(true); } }); return () => { on = false; }; }, []);
  return { settings, loaded, reload };
}
