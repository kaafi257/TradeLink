import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Wrench } from "lucide-react";
import { Brand } from "../components/Brand";
import { useAuth } from "./auth";
import { supabase } from "./supabase";

export type SiteKey = "marketplace" | "clothing" | "supplier" | "driver";
export type SiteControl = { enabled: boolean; message: string | null };
type Map = Partial<Record<SiteKey, SiteControl>>;

/** Reads the on/off switches. If they cannot be read (table missing, offline) every site stays ON. */
export function useSiteControls() {
  const [map, setMap] = useState<Map>({});
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.from("site_controls").select("site_key, enabled, message");
    if (error || !data) return;
    const m: Map = {};
    for (const r of data as { site_key: SiteKey; enabled: boolean; message: string | null }[]) m[r.site_key] = { enabled: r.enabled, message: r.message };
    setMap(m);
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { map, reload: load };
}

/** Shows a short pause notice to visitors while a site is switched off. A super admin always gets through. */
export function SiteGate({ site, children }: { site: SiteKey; children: ReactNode }) {
  const { map } = useSiteControls();
  const { profile } = useAuth();
  const c = map[site];
  if (!c || c.enabled || profile?.super) return <>{children}</>;
  return (
    <div className="loading-screen site-paused" role="status">
      <Brand />
      <Wrench size={28} aria-hidden="true" />
      <p>{c.message || "This part of Ashawa Online is paused for a short while. Please check back soon."}</p>
      <a href="/">Back to home</a>
    </div>
  );
}
