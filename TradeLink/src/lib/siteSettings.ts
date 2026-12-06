import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Maintenance = { on?: boolean; message?: string };
export type Seo = { title?: string; description?: string; image?: string };
export type PageDoc = { title?: string; body?: string; published?: boolean };
export type SiteSettings = { maintenance: Maintenance; seo: Seo; pages: Record<string, PageDoc> };

/** The fixed content pages. The slug is the web address: /p/<slug>. */
export const PAGE_SLUGS: { slug: string; label: string }[] = [
  { slug: "about", label: "About us" },
  { slug: "faq", label: "FAQ" },
  { slug: "delivery", label: "Delivery & returns" },
  { slug: "terms", label: "Terms of service" },
  { slug: "privacy", label: "Privacy policy" },
];

const EMPTY: SiteSettings = { maintenance: {}, seo: {}, pages: {} };
let cache: SiteSettings | null = null;
let inflight: Promise<SiteSettings> | null = null;

export function loadSiteSettings(force = false): Promise<SiteSettings> {
  if (cache && !force) return Promise.resolve(cache);
  if (!supabase) return Promise.resolve(EMPTY);
  if (inflight && !force) return inflight;
  inflight = Promise.resolve(supabase.from("site_settings").select("key, value")).then(({ data, error }) => {
    const out: SiteSettings = { maintenance: {}, seo: {}, pages: {} };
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
