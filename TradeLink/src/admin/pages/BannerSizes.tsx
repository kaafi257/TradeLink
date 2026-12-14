import { useState } from "react";
import { Save } from "lucide-react";
import { photoUrl, requireSupabase } from "../../lib/supabase";
import type { BannerFit, BannerLook, BannerSize } from "../../lib/bannerDisplay";
import { ErrorNote, useAction, useLoad } from "../suite";
import "./bannerSizes.css";

type Item = { key: string; title: string; kind: string; src: string | null };
const HEIGHT: Record<BannerSize, number> = { small: 150, medium: 230, large: 340 };

/** One row per homepage promotion panel: its picture, and its own size and fit. */
export default function BannerSizes() {
  const q = useLoad(async () => {
    const db = requireSupabase();
    const [scenes, promos, look] = await Promise.all([
      db.from("campaign_slides").select("id,title,image_url,active").order("sort_order"),
      db.from("promotions").select("id,name,banner_text,media_url,status").not("media_url", "is", null),
      db.from("banner_display").select("banner_key,size,fit"),
    ]);
    if (scenes.error) throw scenes.error;
    if (promos.error) throw promos.error;
    const items: Item[] = [
      ...((scenes.data ?? []) as { id: string; title: string; image_url: string | null }[]).filter(s => s.image_url).map(s => ({ key: `scene-${s.id}`, title: s.title || "Banner scene", kind: "Banner scene", src: photoUrl(s.image_url) })),
      ...((promos.data ?? []) as { id: string; name: string; banner_text: string | null; media_url: string | null }[]).map(p => ({ key: `promo-${p.id}`, title: p.banner_text || p.name, kind: "Promotion", src: p.media_url })),
    ];
    const saved: Record<string, BannerLook> = {};
    for (const x of (look.data ?? []) as { banner_key: string; size: BannerSize; fit: BannerFit }[]) saved[x.banner_key] = { size: x.size, fit: x.fit };
    return { items, saved, missing: !!look.error };
  }, []);
  const [draft, setDraft] = useState<Record<string, BannerLook>>({});
  const { busy, run } = useAction();
  const data = q.data;
  if (q.error) return <ErrorNote text={q.error} />;
  if (!data) return <p>Loading…</p>;
  const cur = (k: string): BannerLook => draft[k] ?? data.saved[k] ?? { size: "medium", fit: "whole" };
  const save = (k: string) => run(async () => {
    const v = cur(k);
    const { error } = await requireSupabase().from("banner_display").upsert({ banner_key: k, size: v.size, fit: v.fit, updated_at: new Date().toISOString() });
    if (error) throw error;
    data.saved[k] = v; setDraft(d => { const n = { ...d }; delete n[k]; return n; });
  }, "Saved. The homepage shows it now.");
  return (
    <div className="bs">
      <h1>Banner sizes</h1>
      <p className="bs-sub">Each promotion panel on the homepage has its own picture size and fit.</p>
      {data.missing && <ErrorNote text="The database update (0103) has not been run yet, so sizes cannot be saved." />}
      {data.items.length === 0 && <p>No promotion panels with a picture yet.</p>}
      <ul>
        {data.items.map(it => {
          const v = cur(it.key);
          return (
            <li key={it.key}>
              <div className="bs-pv" style={{ height: HEIGHT[v.size] / 2 }}>{it.src && <img src={it.src} alt="" style={{ objectFit: v.fit === "fill" ? "cover" : "contain" }} />}</div>
              <div className="bs-ct">
                <b>{it.title}</b><small>{it.kind}</small>
                <label>Size<select value={v.size} onChange={e => setDraft(d => ({ ...d, [it.key]: { ...v, size: e.target.value as BannerSize } }))}><option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
                <label>Fit<select value={v.fit} onChange={e => setDraft(d => ({ ...d, [it.key]: { ...v, fit: e.target.value as BannerFit } }))}><option value="whole">Show the whole picture</option><option value="fill">Fill and crop</option></select></label>
                <button className="btn" disabled={!!busy || data.missing} onClick={() => void save(it.key)}><Save size={15} /> Save</button>
              </div>
            </li>);
        })}
      </ul>
    </div>
  );
}
