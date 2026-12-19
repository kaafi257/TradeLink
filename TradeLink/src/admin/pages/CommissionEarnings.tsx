import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Building2, Download, Layers, Package, Percent, Receipt, Search, Trophy, TrendingUp, Wallet } from "lucide-react";
import { requireSupabase } from "../../lib/supabase";
import { ErrorNote, Tabs, useLoad } from "../suite";
import "./commissionEarnings.css";

type Row = {
  id: string; created_at: string; product_id: string | null; product_name: string; quantity: number; supplier_amount: number; rate: number; commission: number;
  supplier_earning: number; supplier_id: string; suppliers: { name: string } | null; orders: { order_number: string } | null; products: { category_id: string | null } | null;
};
type Group = { key: string; name: string; sales: number; units: number; base: number; commission: number };
type View = "supplier" | "category" | "product" | "sales";
type Sort = "commission" | "sales" | "name";
const nf = (n: number, d = 2) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(n);
const etb = (n: number) => `${nf(n)} ETB`;
const short = (n: number) => (n >= 1e6 ? `${nf(n / 1e6, 1)}M` : n >= 1e4 ? `${nf(n / 1e3, 1)}K` : nf(n, 0));
const PERIODS: [string, string, number | "month" | null][] = [["all", "All time", null], ["month", "This month", "month"], ["30", "30 days", 30], ["7", "7 days", 7], ["1", "Today", 1]];
const sum = (rows: Row[], k: "commission" | "supplier_amount") => rows.reduce((a, r) => a + Number(r[k]), 0);

function Delta({ now, before, points }: { now: number; before: number | null; points?: boolean }) {
  if (before == null) return null;
  if (points) { const d = now - before; if (!isFinite(d)) return null; return <span className={`ce-d ${d >= 0 ? "up" : "down"}`}>{d >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(d).toFixed(1)} pts</span>; }
  if (before <= 0) return null;
  const d = ((now - before) / before) * 100;
  return <span className={`ce-d ${d >= 0 ? "up" : "down"}`}>{d >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(d).toFixed(0)}%</span>;
}

/** Where Ashawa Online's commission came from: a headline, a trend you can scrub, ranked sources and every sale. Read-only; staff see all rows through RLS. */
export default function CommissionEarnings() {
  const [period, setPeriod] = useState("all"), [view, setView] = useState<View>("supplier"), [more, setMore] = useState(1);
  const [sort, setSort] = useState<Sort>("commission"), [q, setQ] = useState(""), [hi, setHi] = useState<number | null>(null);
  const { data, error, loading } = useLoad(async () => {
    const db = requireSupabase();
    const out: Row[] = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await db.from("sale_commissions").select("id, created_at, product_id, product_name, quantity, supplier_amount, rate, commission, supplier_earning, supplier_id, suppliers(name), orders(order_number), products(category_id)").order("created_at", { ascending: false }).range(from, from + 999);
      if (error) throw error;
      out.push(...((data ?? []) as unknown as Row[]));
      if ((data ?? []).length < 1000) break;
    }
    const cats = await db.from("categories").select("id, name");
    return { rows: out, cats: new Map(((cats.data ?? []) as { id: string; name: string }[]).map(c => [c.id, c.name])) };
  }, []);

  const { rows, prev } = useMemo(() => {
    const all = data?.rows ?? [];
    const p = PERIODS.find(x => x[0] === period)?.[2] ?? null;
    if (p == null) return { rows: all, prev: null as Row[] | null };
    const now = new Date(), day = 864e5;
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const since = p === "month" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : p === 1 ? midnight : Date.now() - p * day;
    const before = p === "month" ? new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime() : p === 1 ? midnight - day : since - p * day;
    const t = (r: Row) => new Date(r.created_at).getTime();
    return { rows: all.filter(r => t(r) >= since), prev: all.filter(r => t(r) >= before && t(r) < since) };
  }, [data, period]);

  const total = sum(rows, "commission"), base = sum(rows, "supplier_amount");
  const prevTotal = prev ? sum(prev, "commission") : null, prevBase = prev ? sum(prev, "supplier_amount") : null;
  const rate = base > 0 ? (total / base) * 100 : 0, prevRate = prev && prevBase! > 0 ? (prevTotal! / prevBase!) * 100 : null;
  const perSale = rows.length ? total / rows.length : 0;

  const groups = useMemo(() => {
    if (view === "sales") return [] as Group[];
    const m = new Map<string, Group>();
    for (const r of rows) {
      const [key, name] = view === "supplier" ? [r.supplier_id, r.suppliers?.name ?? "Supplier"]
        : view === "category" ? [r.products?.category_id ?? "none", (r.products?.category_id && data?.cats.get(r.products.category_id)) || "No category"]
        : [r.product_id ?? r.product_name, r.product_name];
      const g = m.get(key) ?? { key, name, sales: 0, units: 0, base: 0, commission: 0 };
      g.sales += 1; g.units += Number(r.quantity); g.base += Number(r.supplier_amount); g.commission += Number(r.commission);
      m.set(key, g);
    }
    return [...m.values()];
  }, [rows, view, data]);
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return groups.filter(g => !needle || g.name.toLowerCase().includes(needle))
      .sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "sales" ? b.sales - a.sales || b.commission - a.commission : b.commission - a.commission));
  }, [groups, q, sort]);
  const top = useMemo(() => [...groups].sort((a, b) => b.commission - a.commission)[0], [groups]);

  const bars = useMemo(() => {
    if (!rows.length) return [] as { label: string; value: number }[];
    const times = rows.map(r => new Date(r.created_at).getTime());
    const monthly = (Math.max(...times) - Math.min(...times)) / 864e5 > 62, m = new Map<string, number>();
    for (const r of rows) { const d = new Date(r.created_at); const k = monthly ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : d.toISOString().slice(0, 10); m.set(k, (m.get(k) ?? 0) + Number(r.commission)); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-31).map(([k, value]) => ({ label: monthly ? new Date(k + "-01T00:00").toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : new Date(k + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }), value }));
  }, [rows]);
  const bmax = Math.max(1, ...bars.map(b => b.value));
  const best = bars.length ? bars.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const avgBar = bars.length ? total / bars.length : 0;
  const W = 600, H = 150, step = bars.length > 1 ? W / (bars.length - 1) : W;
  const pt = (i: number) => [bars.length > 1 ? i * step : W / 2, H - 8 - (bars[i].value / bmax) * (H - 24)] as const;
  const line = bars.map((_, i) => pt(i).join(",")).join(" ");
  const area = bars.length ? `M${pt(0)[0]},${H} L${line.replace(/ /g, " L")} L${pt(bars.length - 1)[0]},${H}Z` : "";
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHi(Math.max(0, Math.min(bars.length - 1, Math.round(((e.clientX - r.left) / r.width) * (bars.length - 1)))));
  };

  const csv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = view === "sales"
      ? [["Date", "Order", "Product", "Supplier", "Qty", "Supplier sale", "Rate %", "Commission"], ...rows.map(r => [r.created_at.slice(0, 10), r.orders?.order_number ?? "", r.product_name, r.suppliers?.name ?? "", r.quantity, r.supplier_amount, r.rate, r.commission])]
      : [[view, "Sales", "Units", "Supplier sales", "Commission", "Share %"], ...shown.map(g => [g.name, g.sales, g.units, g.base, g.commission, total > 0 ? ((g.commission / total) * 100).toFixed(1) : 0])];
    const url = URL.createObjectURL(new Blob([lines.map(l => l.map(esc).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `commission-${view}-${period}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const share = (n: number) => (total > 0 ? (n / total) * 100 : 0);
  const medal = (i: number) => (i === 0 ? "gold" : i === 1 ? "silver" : i === 2 ? "bronze" : "");

  return (
    <div className="ce">
      <section className="ce-hero">
        <div className="ce-hero-top">
          <div>
            <small><Wallet size={14} /> Ashawa Online commission earned</small>
            <b>{etb(total)}</b>
            <p><Delta now={total} before={prevTotal} />{prevTotal != null && <em>{prevTotal > 0 ? `vs ${etb(prevTotal)} before` : "no sales in the period before"}</em>}</p>
          </div>
          <div className="ce-seg" role="group" aria-label="Period">
            {PERIODS.map(([id, label]) => <button key={id} type="button" className={period === id ? "on" : ""} aria-pressed={period === id} onClick={() => { setPeriod(id); setMore(1); setHi(null); }}>{label}</button>)}
          </div>
        </div>
        <div className="ce-kpis">
          <div><i><Receipt size={16} /></i><small>Sales</small><b>{nf(rows.length, 0)}</b><Delta now={rows.length} before={prev ? prev.length : null} /></div>
          <div><i><TrendingUp size={16} /></i><small>Supplier sales</small><b>{short(base)} <u>ETB</u></b><Delta now={base} before={prevBase} /></div>
          <div><i><Percent size={16} /></i><small>Average rate</small><b>{base > 0 ? `${rate.toFixed(1)}%` : "—"}</b>{prevRate != null && base > 0 && <Delta now={rate} before={prevRate} points />}</div>
          <div><i><Wallet size={16} /></i><small>Per sale</small><b>{rows.length ? short(perSale) : "—"} <u>ETB</u></b></div>
        </div>
      </section>

      {bars.length > 0 && (
        <section className="ce-card" aria-label="Commission over time">
          <div className="ce-card-head">
            <h3>Commission over time</h3>
            <span className="ce-read">{hi != null ? <><b>{etb(bars[hi].value)}</b> · {bars[hi].label}</> : "Slide your finger over the chart"}</span>
          </div>
          <div className="ce-chart" onPointerMove={scrub} onPointerDown={scrub} onPointerLeave={() => setHi(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Commission trend">
              {[0.25, 0.5, 0.75].map(f => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="ce-grid" />)}
              <path d={area} className="ce-area" /><polyline points={line} className="ce-line" vectorEffect="non-scaling-stroke" />
            </svg>
            {hi != null && <><i className="ce-cursor" style={{ left: `${bars.length > 1 ? (hi / (bars.length - 1)) * 100 : 50}%` }} /><i className="ce-dot" style={{ left: `${bars.length > 1 ? (hi / (bars.length - 1)) * 100 : 50}%`, top: `${(pt(hi)[1] / H) * 100}%` }} /></>}
          </div>
          <div className="ce-axis"><span>{bars[0].label}</span><span>{bars[bars.length - 1].label}</span></div>
          <div className="ce-insights">
            {best && <div><Trophy size={15} /><span>Best period<b>{best.label} · {etb(best.value)}</b></span></div>}
            <div><TrendingUp size={15} /><span>Average per point<b>{etb(avgBar)}</b></span></div>
            {top && <div><Building2 size={15} /><span>Top {view === "sales" ? "supplier" : view}<b>{top.name} · {share(top.commission).toFixed(0)}%</b></span></div>}
          </div>
        </section>)}

      <Tabs label="Where commission came from" value={view} onChange={v => { setView(v); setMore(1); setQ(""); }} tabs={[
        { id: "supplier", label: "Suppliers", icon: <Building2 /> }, { id: "category", label: "Categories", icon: <Layers /> },
        { id: "product", label: "Products", icon: <Package /> }, { id: "sales", label: "Each sale", icon: <Receipt /> }]} />
      <ErrorNote text={error} />

      <div className="ce-tools">
        {view !== "sales" && <label className="ce-search"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder={`Search ${view === "supplier" ? "suppliers" : view === "category" ? "categories" : "products"}`} aria-label="Search" /></label>}
        {view !== "sales" && <div className="ce-sort" role="group" aria-label="Sort">{([["commission", "Most commission"], ["sales", "Most sales"], ["name", "A–Z"]] as [Sort, string][]).map(([id, l]) => <button key={id} type="button" className={sort === id ? "on" : ""} aria-pressed={sort === id} onClick={() => setSort(id)}>{l}</button>)}</div>}
        <button type="button" className="ce-export" onClick={csv} disabled={!rows.length}><Download size={15} />Export</button>
      </div>

      {view !== "sales" ? (
        <ol className="ce-rank">
          {shown.length === 0 ? <li className="ce-empty">{loading ? "Loading…" : q ? "Nothing matches your search." : "No commission in this period yet."}</li> : shown.map((g, i) => (
            <li key={g.key} className={medal(sort === "commission" && !q ? i : 9)}>
              <span className="ce-no">{sort === "commission" && !q && i < 3 ? <Trophy size={14} /> : i + 1}</span>
              <div className="ce-who"><b>{g.name}</b><small>{g.sales} sale{g.sales === 1 ? "" : "s"} · {nf(g.units, 3)} units · {etb(g.base)} sold</small></div>
              <div className="ce-amt"><b>{etb(g.commission)}</b><span>{share(g.commission).toFixed(1)}%</span></div>
              <div className="ce-bar"><i style={{ width: `${Math.max(2, share(g.commission))}%` }} /></div>
            </li>))}
        </ol>
      ) : (
        <>
          <ul className="ce-sales">
            {rows.length === 0 ? <li className="ce-empty">{loading ? "Loading…" : "No sales in this period yet."}</li> : rows.slice(0, 100 * more).map(r => (
              <li key={r.id}>
                <div className="ce-s-main"><b>{r.product_name}</b><small>{r.suppliers?.name ?? "—"} · {r.orders?.order_number ?? "—"}</small></div>
                <div className="ce-s-meta"><span>{new Date(r.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span><span>Qty {nf(Number(r.quantity), 3)}</span><span>{etb(Number(r.supplier_amount))}</span><em>{Number(r.rate)}%</em></div>
                <b className="ce-s-amt">+{etb(Number(r.commission))}</b>
              </li>))}
          </ul>
          {rows.length > 100 * more && <button type="button" className="ce-more" onClick={() => setMore(m => m + 1)}>Show more ({rows.length - 100 * more} left)</button>}
        </>
      )}
    </div>
  );
}
