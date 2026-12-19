import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";

type Pop = { id: string; message: string; link: string | null; cta_label: string | null; code: string | null; audience: string };
const seenKey = (id: string) => `tl-popup-${id}`;
const wasSeen = (id: string) => { try { return localStorage.getItem(seenKey(id)) === "1"; } catch { return false; } };
const markSeen = (id: string) => { try { localStorage.setItem(seenKey(id), "1"); } catch { /* optional */ } };

/** A promo pop-up written in Website Management. Shown once per visitor, a few seconds after the page opens. */
export function BannerPopup() {
  const { session } = useAuth();
  const [pop, setPop] = useState<Pop | null>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!supabase) return;
    let timer = 0; let dead = false;
    void supabase.from("site_banners").select("id, message, link, cta_label, code, audience").eq("style", "popup").order("sort_order").order("created_at", { ascending: false }).limit(5)
      .then(({ data, error }) => {
        if (dead || error || !data) return;
        const next = (data as Pop[]).find(b => !wasSeen(b.id) && (b.audience === "all" || (b.audience === "signed_in") === !!session));
        if (next) timer = window.setTimeout(() => { markSeen(next.id); setPop(next); void supabase!.rpc("banner_hit", { p_id: next.id, p_kind: "view" }).then(() => undefined, () => undefined); }, 4000);
      });
    return () => { dead = true; window.clearTimeout(timer); };
  }, [session]);
  useEffect(() => {
    if (!pop) return;
    const on = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", on); return () => window.removeEventListener("keydown", on);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pop) return null;
  const close = () => { markSeen(pop.id); setPop(null); };
  const copy = async () => { try { await navigator.clipboard.writeText(pop.code ?? ""); setCopied(true); } catch { /* the code stays visible to copy by hand */ } };
  const use = () => { void supabase?.rpc("banner_hit", { p_id: pop.id, p_kind: "click" }).then(() => undefined, () => undefined); markSeen(pop.id); };
  return (
    <div role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) close(); }} style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(10,25,45,.55)", display: "grid", placeItems: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-label="Special offer" style={{ position: "relative", width: "min(420px,100%)", background: "#fff", borderRadius: 18, padding: "28px 24px 24px", textAlign: "center", boxShadow: "0 24px 60px -20px rgba(0,0,0,.5)" }}>
        <button type="button" onClick={close} aria-label="Close" style={{ position: "absolute", top: 10, right: 10, width: 34, height: 34, borderRadius: 99, border: 0, background: "#f1f3f6", cursor: "pointer", display: "grid", placeItems: "center" }}><X size={18} /></button>
        <p style={{ margin: "6px 0 14px", fontSize: 19, fontWeight: 700, lineHeight: 1.35, color: "#0b2a4a" }}>{pop.message}</p>
        {pop.code && (
          <button type="button" onClick={() => void copy()} aria-label={`Copy code ${pop.code}`} style={{ display: "inline-flex", alignItems: "center", gap: 10, margin: "0 auto 14px", padding: "10px 16px", border: "2px dashed #0b2a4a", borderRadius: 12, background: "#f6f8fb", font: "700 18px ui-monospace,monospace", letterSpacing: ".08em", color: "#0b2a4a", cursor: "pointer" }}>
            {pop.code}{copied ? <Check size={17} /> : <Copy size={17} />}
          </button>)}
        <div style={{ display: "grid", gap: 8 }}>
          {pop.link && <a href={pop.link} onClick={use} style={{ display: "block", padding: "13px 16px", borderRadius: 12, background: "#0b2a4a", color: "#fff", fontWeight: 700, textDecoration: "none" }}>{pop.cta_label || "Shop now"}</a>}
          <button type="button" onClick={close} style={{ border: 0, background: "none", color: "#68788c", font: "inherit", cursor: "pointer", padding: 6 }}>No thanks</button>
        </div>
      </div>
    </div>
  );
}
