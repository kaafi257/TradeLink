import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Clock, Image as ImageIcon, ShieldCheck, Tag, Ticket } from "lucide-react";
import { money } from "../../lib/format";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { callRpc, useLoad } from "../suite";

type View = "overview" | "banner" | "campaigns" | "flash" | "results" | "audience" | "broadcast" | "social" | "reviews" | "messages";
type Promo = { id: string; name: string; status: string; kind: string | null; percent: number | null; starts_at: string | null; ends_at: string | null; created_at: string };
type Item = { promotion_id: string; product_id: string; applied_price: number };
type Coupon = { id: string; code: string; name: string | null; percent: number; active: boolean; starts_at: string | null; ends_at: string | null; max_uses: number | null; min_order: number | null; per_customer: number | null; audience: string | null; created_at: string };
type Slide = { id: string; title: string; active: boolean; starts_at: string | null; ends_at: string | null };
type Res = { promotions: { id: string; name: string; orders: number; sales: number }[]; coupons: { id: string; code: string; orders: number; sales: number }[] };

const DAY = 864e5, WIN = 10;
const shortDay = (t: number) => new Date(t).toLocaleDateString("en-GB", { weekday: "short", day: "numeric" });
const dm = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const inHours = (iso: string, now: number) => { const h = Math.max(0, Math.round((new Date(iso).getTime() - now) / 36e5)); return h >= 48 ? `${Math.round(h / 24)} days` : `${h} h`; };

/** The top of Marketing: what needs you today, one calendar of everything that is running, real results, coupon rules and a margin check. */
export default function Today({ go, edit }: { go: (v: View) => void; edit: boolean }) {
  const { products } = useAdmin();
  const d = useLoad(async () => {
    const db = requireSupabase();
    const [pr, co, red, sl] = await Promise.all([
      db.from("promotions").select("id,name,status,kind,percent,starts_at,ends_at,created_at").in("status", ["active", "scheduled", "pending", "paused"]).limit(80),
      db.from("coupons").select("id,code,name,percent,active,starts_at,ends_at,max_uses,min_order,per_customer,audience,created_at").limit(80),
      db.from("coupon_redemptions").select("coupon_id").limit(5000),
      db.from("campaign_slides").select("id,title,active,starts_at,ends_at").limit(40),
    ]);
    const promos = (pr.data ?? []) as Promo[];
    const items = promos.length ? (((await db.from("promotion_items").select("promotion_id,product_id,applied_price").in("promotion_id", promos.map(p => p.id))).data ?? []) as Item[]) : [];
    const used: Record<string, number> = {};
    ((red.data ?? []) as { coupon_id: string }[]).forEach(r => { used[r.coupon_id] = (used[r.coupon_id] ?? 0) + 1; });
    const res = edit ? await callRpc<Res>("marketing_results").catch(() => null) : null;
    return { promos, items, coupons: (co.data ?? []) as Coupon[], used, slides: (sl.data ?? []) as Slide[], res };
  }, []);
  const now = Date.now();
  const x = d.data;

  const cards = useMemo(() => {
    if (!x) return [];
    const ending = x.promos.filter(p => p.status === "active" && p.ends_at && new Date(p.ends_at).getTime() - now > 0 && new Date(p.ends_at).getTime() - now < 2 * DAY).sort((a, b) => +new Date(a.ends_at!) - +new Date(b.ends_at!))[0];
    const unused = x.coupons.find(c => c.active && !(x.used[c.id] ?? 0) && now - new Date(c.created_at).getTime() > 7 * DAY && (!c.ends_at || new Date(c.ends_at).getTime() > now));
    const offered = new Set(x.items.filter(i => x.promos.find(p => p.id === i.promotion_id)?.status === "active").map(i => i.product_id));
    const bare = products.filter(p => p.active && !offered.has(p.id));
    const dead = x.slides.filter(s => s.active && s.ends_at && new Date(s.ends_at).getTime() <= now);
    return [
      { k: "end", icon: <Clock />, need: !!ending, t: ending ? `Ends in ${inHours(ending.ends_at!, now)}` : "No offer ending soon", s: ending?.name ?? "Nothing runs out in the next 2 days", b: "Extend", to: "campaigns" as View },
      { k: "cou", icon: <Ticket />, need: !!unused, t: unused ? "Coupon not used" : "Coupons are being used", s: unused ? unused.code : "No idle coupon", b: "Promote", to: "broadcast" as View },
      { k: "bare", icon: <Tag />, need: bare.length > 0 && products.length > 0, t: bare.length ? `${bare.length} products` : "Every product has an offer", s: bare.length ? `No offer running, e.g. ${bare[0].name}` : "Nothing is left out", b: "Add offer", to: "campaigns" as View },
      { k: "ban", icon: <ImageIcon />, need: dead.length > 0, t: dead.length ? "Banner expired" : "Banners are current", s: dead.length ? dead[0].title : "No expired banner", b: "Replace", to: "banner" as View },
    ];
  }, [x, products, now]);

  // Calendar: yesterday plus the next 8 days
  const t0 = new Date(); t0.setHours(0, 0, 0, 0); const start = t0.getTime() - DAY, end = start + WIN * DAY;
  const col = (t: number) => Math.min(WIN - 1, Math.max(0, Math.floor((t - start) / DAY)));
  const tpl = { gridTemplateColumns: `82px repeat(${WIN}, minmax(0,1fr))` };
  type Bar = { label: string; s: number; e: number; cls: string };
  const rows = useMemo(() => {
    if (!x) return [] as { name: string; bars: Bar[][] }[];
    const bar = (label: string, a: string | null, b: string | null, cls: string): Bar | null => {
      const A = a ? new Date(a).getTime() : start, B = b ? new Date(b).getTime() : end;
      if (B < start || A >= end) return null;
      return { label, s: col(Math.max(A, start)), e: col(Math.min(B, end - 1)), cls };
    };
    const lanes = (bars: (Bar | null)[]) => { const out: Bar[][] = []; bars.filter(Boolean).forEach(b => { const l = out.find(r => r.every(o => o.e < b!.s || o.s > b!.e)); if (l) l.push(b!); else out.push([b!]); }); return out; };
    return [
      { name: "Offers", bars: lanes(x.promos.filter(p => p.status !== "paused").map(p => bar(p.name, p.starts_at ?? p.created_at, p.ends_at, p.status === "active" ? "on" : "soon"))) },
      { name: "Coupons", bars: lanes(x.coupons.filter(c => c.active).map(c => bar(c.code, c.starts_at, c.ends_at, "cou"))) },
      { name: "Banners", bars: lanes(x.slides.filter(s => s.active).map(s => bar(s.title, s.starts_at, s.ends_at, s.ends_at && new Date(s.ends_at).getTime() <= now ? "dead" : "ban"))) },
    ];
  }, [x]); // eslint-disable-line react-hooks/exhaustive-deps

  // Margin check: an offer price below the price the supplier gets
  const low = useMemo(() => {
    if (!x) return [];
    const by = new Map(products.map(p => [p.id, p]));
    const out: { id: string; name: string; under: number; product: string }[] = [];
    x.promos.filter(p => p.status !== "paused").forEach(p => {
      let worst = 0, who = "";
      x.items.filter(i => i.promotion_id === p.id).forEach(i => { const pr = by.get(i.product_id); const gap = pr ? Number(pr.wholesale_price) - Number(i.applied_price) : 0; if (gap > worst) { worst = gap; who = pr!.name; } });
      if (worst > 0) out.push({ id: p.id, name: p.name, under: worst, product: who });
    });
    return out;
  }, [x, products]);

  const res = x?.res;
  const top = [...(res?.promotions ?? [])].sort((a, b) => Number(b.sales) - Number(a.sales)).slice(0, 4);
  const maxS = Math.max(1, ...top.map(p => Number(p.sales)));
  const coupons = (x?.coupons ?? []).filter(c => c.active).slice(0, 2);
  const rules = (c: Coupon) => [
    c.audience === "new" ? "First order only" : c.audience === "returning" ? "Returning customers" : null,
    Number(c.min_order) > 0 ? `Min ${money(Number(c.min_order))}` : null,
    c.per_customer ? `${c.per_customer} per phone` : null,
    c.ends_at ? `Ends ${dm(c.ends_at)}` : null,
  ].filter(Boolean) as string[];

  return (
    <div className="mt">
      <div className="mt-cards">
        {cards.map(c => (
          <div key={c.k} className={`mt-card${c.need ? " need" : ""}`}>
            <span className="mt-ic">{c.need ? c.icon : <CheckCircle2 />}</span>
            <span className="mt-tx"><b>{c.t}</b><small>{c.s}</small></span>
            {c.need && edit && <button className="mt-btn" onClick={() => go(c.to)}>{c.b}</button>}
          </div>))}
        {d.loading && !cards.length && [0, 1, 2, 3].map(i => <div key={i} className="mt-card"><span className="mt-ic" /><span className="mt-tx"><b>…</b></span></div>)}
      </div>

      <section className="mt-panel" aria-label="Calendar of offers, coupons and banners">
        <div className="mt-cal">
          <div className="mt-line" style={tpl}><span />{Array.from({ length: WIN }, (_, i) => <small key={i} className={`mt-day${start + i * DAY === t0.getTime() ? " today" : ""}`}>{shortDay(start + i * DAY)}</small>)}</div>
          {rows.map(r => (r.bars.length ? r.bars : [[]]).map((lane, li) => (
            <div key={`${r.name}${li}`} className="mt-line" style={tpl}>
              <b className="mt-rn" style={{ gridRow: 1, gridColumn: 1 }}>{li === 0 ? r.name : ""}</b>
              {lane.length === 0 && <span className="mt-empty" style={{ gridRow: 1, gridColumn: `2 / ${WIN + 2}` }}>Nothing in these days</span>}
              {lane.map((b, bi) => <span key={bi} className={`mt-bar ${b.cls}`} style={{ gridRow: 1, gridColumn: `${b.s + 2} / ${b.e + 3}` }} title={b.label}>{b.label}</span>)}
            </div>)))}
        </div>
      </section>

      <div className="mt-three">
        <section className="mt-panel"><h3>Results <small>from real orders</small></h3>
          {!edit ? <p className="mh-note">Only staff who run promotions see results.</p> : d.loading ? <p className="mh-note">Loading…</p> : !res ? <p className="mh-note">Results need the marketing database update (0088).</p> : top.length === 0 ? <p className="mh-note">No campaign has run yet.</p> :
            <ul className="mt-res">{top.map(p => <li key={p.id}><span><b>{p.name}</b><small>{p.orders} {p.orders === 1 ? "order" : "orders"}</small></span><i><u style={{ width: `${Math.max(3, (Number(p.sales) / maxS) * 100)}%` }} /></i><em>{money(Number(p.sales))}</em></li>)}</ul>}
        </section>
        <section className="mt-panel"><h3>Coupon rules</h3>
          {coupons.length === 0 ? <p className="mh-note">{d.loading ? "Loading…" : "No live coupon."}</p> : coupons.map(c => { const u = x?.used[c.id] ?? 0, pct = c.max_uses ? Math.min(100, Math.round((u / c.max_uses) * 100)) : 0; return (
            <div key={c.id} className="mt-coupon"><div><b>{c.code}</b><small>{Number(c.percent)}% off</small></div>
              <div className="mt-chips">{rules(c).map(t => <span key={t}>{t}</span>)}</div>
              <div className="mt-used"><i><u style={{ width: `${c.max_uses ? pct : Math.min(100, u)}%` }} /></i><small>{c.max_uses ? `Used ${u} of ${c.max_uses}` : `Used ${u} times`}</small></div></div>); })}
        </section>
        <section className={`mt-panel mt-guard${low.length ? " bad" : ""}`}>
          {low.length ? <>
            <h3><AlertTriangle size={18} /> Below supplier price</h3>
            {low.slice(0, 3).map(l => <p key={l.id}><b>{l.name}</b><small>{l.product} sells {money(l.under)} under what the supplier gets, per unit</small></p>)}
            {edit && <button className="mt-btn dark" onClick={() => go("campaigns")}>Fix</button>}
          </> : <>
            <h3><ShieldCheck size={18} /> Margin check on</h3>
            <p><small>{d.loading ? "Checking…" : "No offer sells below the supplier price. This page warns you if one does."}</small></p>
          </>}
        </section>
      </div>
    </div>
  );
}
