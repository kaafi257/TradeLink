import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, Save } from "lucide-react";
import { photoUrl, requireSupabase } from "../../lib/supabase";
import { heightOf, type BannerFit, type BannerLook, type BannerSize } from "../../lib/bannerDisplay";
import { ErrorNote, useAction, useLoad } from "../suite";
import "./bannerSizes.css";

type Ticker = { moving: boolean; speed: "slow" | "normal" | "fast" };

/** The top announcement bar: scroll it like a ticker, on or off, and how fast. Saves as soon as it is changed. */
function TickerCard({ canEdit }: { canEdit: boolean }) {
  const q = useLoad(async () => {
    const r = await requireSupabase().from("announcement_bar").select("moving,speed").eq("id", 1).maybeSingle();
    return { t: (r.data ?? { moving: false, speed: "normal" }) as Ticker, missing: !!r.error };
  }, []);
  const { busy, run } = useAction();
  const [t, setT] = useState<Ticker | null>(null);
  const cur = t ?? q.data?.t ?? { moving: false, speed: "normal" as const };
  const put = (next: Ticker) => { setT(next); void run(async () => { const { error } = await requireSupabase().from("announcement_bar").upsert({ id: 1, moving: next.moving, speed: next.speed, updated_at: new Date().toISOString() }); if (error) throw error; }, next.moving ? "The announcement bar now moves." : "The announcement bar is still."); };
  return (
    <section className="bs-ann" aria-label="Announcement bar">
      <div><b>Moving announcement bar</b><p>The strip at the very top of the website scrolls its message like a ticker. It pauses when someone touches it.</p></div>
      {q.data?.missing && <ErrorNote text="The database update 0105 has not been run yet, so this cannot be saved." />}
      {canEdit && <div className="bs-ann-ct">
        <div className="bs-seg" role="radiogroup" aria-label="Moving"><button type="button" role="radio" aria-checked={cur.moving} className={cur.moving ? "on" : ""} disabled={!!busy || !!q.data?.missing} onClick={() => put({ ...cur, moving: true })}>On</button><button type="button" role="radio" aria-checked={!cur.moving} className={!cur.moving ? "on" : ""} disabled={!!busy || !!q.data?.missing} onClick={() => put({ ...cur, moving: false })}>Off</button></div>
        {cur.moving && <div className="bs-seg" role="radiogroup" aria-label="Speed">{(["slow", "normal", "fast"] as const).map(sp => <button key={sp} type="button" role="radio" aria-checked={cur.speed === sp} className={cur.speed === sp ? "on" : ""} disabled={!!busy} onClick={() => put({ ...cur, speed: sp })}>{sp[0].toUpperCase() + sp.slice(1)}</button>)}</div>}
      </div>}
    </section>
  );
}

type Item = { key: string; title: string; kind: string; src: string | null };
type Row = { banner_key: string; size: BannerSize; fit: BannerFit; hidden?: boolean; sort?: number; height?: number | null };
const DEFAULT: BannerLook = { size: "medium", fit: "whole", hidden: false, height: null };
const SIZES: { id: BannerSize; label: string }[] = [{ id: "small", label: "Small" }, { id: "medium", label: "Medium" }, { id: "large", label: "Large" }, { id: "custom", label: "Custom" }];

/** Every homepage promotion panel in one list: its order, whether it shows, and its own picture size and fit, with a phone preview of the result. */
export default function BannerSizes({ canEdit = true }: { canEdit?: boolean }) {
  const q = useLoad(async () => {
    const db = requireSupabase();
    const [scenes, promos] = await Promise.all([
      db.from("campaign_slides").select("id,title,image_url,active").order("sort_order"),
      db.from("promotions").select("id,name,banner_text,media_url,status").not("media_url", "is", null),
    ]);
    if (scenes.error) throw scenes.error;
    if (promos.error) throw promos.error;
    let look = await db.from("banner_display").select("banner_key,size,fit,hidden,sort,height");
    let extra = true;
    if (look.error) { extra = false; look = await db.from("banner_display").select("banner_key,size,fit") as typeof look; }
    const items: Item[] = [
      ...((scenes.data ?? []) as { id: string; title: string; image_url: string | null }[]).filter(s => s.image_url).map(s => ({ key: `scene-${s.id}`, title: s.title || "Banner scene", kind: "Banner scene", src: photoUrl(s.image_url) })),
      ...((promos.data ?? []) as { id: string; name: string; banner_text: string | null; media_url: string | null }[]).map(p => ({ key: `promo-${p.id}`, title: p.banner_text || p.name, kind: "Promotion", src: p.media_url })),
    ];
    const saved: Record<string, BannerLook> = {};
    for (const x of (look.data ?? []) as Row[]) saved[x.banner_key] = { size: x.size, fit: x.fit, hidden: !!x.hidden, sort: x.sort ?? 0, height: x.height ?? null };
    items.sort((a, b) => (saved[a.key]?.sort ?? 0) - (saved[b.key]?.sort ?? 0));
    return { items, saved, tableMissing: !!look.error, extraMissing: !look.error && !extra };
  }, []);
  const { busy, run } = useAction();
  const [draft, setDraft] = useState<Record<string, BannerLook>>({});
  const [order, setOrder] = useState<string[] | null>(null);
  const data = q.data;
  const keys = useMemo(() => order ?? data?.items.map(i => i.key) ?? [], [order, data]);
  if (q.error) return <ErrorNote text={q.error} />;
  if (!data) return <p>Loading…</p>;
  const byKey = new Map<string, Item>(data.items.map(i => [i.key, i] as [string, Item]));
  const cur = (k: string): BannerLook => ({ ...DEFAULT, ...(data.saved[k] ?? {}), ...(draft[k] ?? {}) });
  const set = (k: string, patch: Partial<BannerLook>) => setDraft(d => ({ ...d, [k]: { ...cur(k), ...patch } }));
  const move = (i: number, by: number) => { const a = [...keys]; const j = i + by; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setOrder(a); };
  const dirty = order !== null || Object.keys(draft).length > 0;
  const blocked = data.tableMissing || data.extraMissing;
  const save = () => run(async () => {
    const rows = keys.map((k, i) => { const v = cur(k); return { banner_key: k, size: v.size, fit: v.fit, hidden: !!v.hidden, sort: i, height: v.size === "custom" ? heightOf(v) : null, updated_at: new Date().toISOString() }; });
    const { error } = await requireSupabase().from("banner_display").upsert(rows);
    if (error) throw error;
    for (const r of rows) data.saved[r.banner_key] = { size: r.size, fit: r.fit, hidden: r.hidden, sort: r.sort, height: r.height };
    setDraft({}); setOrder(null);
  }, "Saved. The homepage shows it now.");
  const shownKeys = keys.filter(k => !cur(k).hidden && byKey.get(k)?.src);
  return (
    <div className="bs">
      <header className="bs-head">
        <div><h2>Banner sizes</h2><p>Order, show or hide, and size each homepage promotion panel. The phone preview shows exactly what customers get.</p></div>
        {canEdit && <div className="bs-actions">
          <button className="btn outline" disabled={!dirty || !!busy} onClick={() => { setDraft({}); setOrder(null); }}><RotateCcw size={15} /> Undo changes</button>
          <button className="btn" disabled={!dirty || !!busy || blocked} onClick={() => void save()}><Save size={15} /> Save changes</button>
        </div>}
      </header>
      <TickerCard canEdit={canEdit} />
      {data.tableMissing && <ErrorNote text="The database update 0103 has not been run yet, so changes cannot be saved." />}
      {data.extraMissing && <ErrorNote text="The database update 0104 has not been run yet. Size and fit save, but hiding, order and custom height need it." />}
      {data.items.length === 0 && <p>No promotion panels with a picture yet. Add a picture to a promotion or a banner scene first.</p>}
      <div className="bs-grid">
        <ul className="bs-list">
          {keys.map((k, i) => {
            const it = byKey.get(k); if (!it) return null;
            const v = cur(k);
            return (
              <li key={k} className={v.hidden ? "off" : ""}>
                <div className="bs-pv" style={{ height: heightOf(v) / 2.4 }}>{it.src && <img src={it.src} alt="" style={{ objectFit: v.fit === "fill" ? "cover" : "contain" }} />}{v.hidden && <span className="bs-badge">Hidden</span>}</div>
                <div className="bs-ct">
                  <div className="bs-top"><b>{i + 1}. {it.title}</b><small>{it.kind}</small></div>
                  {canEdit && <>
                    <div className="bs-seg" role="radiogroup" aria-label="Size">{SIZES.map(s => <button key={s.id} type="button" role="radio" aria-checked={v.size === s.id} className={v.size === s.id ? "on" : ""} onClick={() => set(k, { size: s.id, height: s.id === "custom" ? (v.height ?? 230) : null })}>{s.label}</button>)}</div>
                    {v.size === "custom" && <label className="bs-num">Height<input type="number" inputMode="numeric" min={100} max={600} step={10} value={v.height ?? 230} onChange={e => set(k, { height: Number(e.target.value) })} /><span>px (100 to 600)</span></label>}
                    <div className="bs-seg" role="radiogroup" aria-label="Fit"><button type="button" role="radio" aria-checked={v.fit === "whole"} className={v.fit === "whole" ? "on" : ""} onClick={() => set(k, { fit: "whole" })}>Whole picture</button><button type="button" role="radio" aria-checked={v.fit === "fill"} className={v.fit === "fill" ? "on" : ""} onClick={() => set(k, { fit: "fill" })}>Fill and crop</button></div>
                    <div className="bs-row">
                      <button type="button" className="btn outline" onClick={() => set(k, { hidden: !v.hidden })}>{v.hidden ? <><Eye size={15} /> Show on homepage</> : <><EyeOff size={15} /> Hide</>}</button>
                      <button type="button" className="btn outline" aria-label="Move earlier" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                      <button type="button" className="btn outline" aria-label="Move later" disabled={i === keys.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
                    </div>
                  </>}
                </div>
              </li>);
          })}
        </ul>
        <aside className="bs-phone" aria-label="Phone preview">
          <small>Phone preview</small>
          <div className="bs-frame"><div className="bs-scr">
            {shownKeys.length === 0 ? <p>Nothing shown.</p> : shownKeys.map(k => { const v = cur(k); const it = byKey.get(k)!; return <div key={k} className="bs-card" style={{ height: heightOf(v) }}><img src={it.src ?? ""} alt="" style={{ objectFit: v.fit === "fill" ? "cover" : "contain", background: v.fit === "whole" ? "#eef3f8" : undefined }} /></div>; })}
          </div></div>
        </aside>
      </div>
    </div>
  );
}
