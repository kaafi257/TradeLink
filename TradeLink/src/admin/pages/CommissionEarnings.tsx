import { useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, Building2, ChevronsUpDown, Layers, Package, Receipt } from "lucide-react";
import { DataTable } from "../../components/ui";
import { requireSupabase } from "../../lib/supabase";
import { ErrorNote, Tabs, useLoad } from "../suite";
import "./commissionEarnings.css";

type Row = {
  id: string; created_at: string; product_id: string | null; product_name: string; quantity: number; supplier_amount: number; rate: number; commission: number;
  supplier_earning: number; supplier_id: string; suppliers: { name: string } | null; orders: { order_number: string } | null; products: { category_id: string | null } | null;
};
type Group = { key: string; name: string; sales: number; units: number; base: number; commission: number };
const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)} ETB`;
const PERIODS: [string, string, number | "month" | null][] = [["all", "All time", null], ["month", "This month", "month"], ["30", "30 days", 30], ["7", "7 days", 7], ["1", "Today", 1]];

/** Where TradeLink's commission came from: totals, by supplier / category / product, and every sale. Read-only; staff see all rows through RLS. */
export default function CommissionEarnings() {
  const [period, setPeriod] = useState("all"), [view, setView] = useState<"supplier" | "category" | "product" | "sales">("supplier"), [more, setMore] = useState(1);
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

  const { rows, prev, since } = useMemo(() => {
    const all = data?.rows ?? [];
    const p = PERIODS.find(x => x[0] === period)?.[2] ?? null;
    if (p == null) return { rows: all, prev: null as Row[] | null, since: 0 };
    const now = new Date();
    const since = p === "month" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : p === 1 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : Date.now() - p * 864e5;
    const len = (p === "month" ? Date.now() : Date.now()) - since;
    const before = p === "month" ? new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime() : since - len;
    const end = p === "month" ? since : since;
    return { rows: all.filter(r => new Date(r.created_at).getTime() >= since), prev: all.filter(r => { const t = new Date(r.created_at).getTime(); return t >= before && t < end; }), since };
  }, [data, period]);
  void since;

  const total = rows.reduce((a, r) => a + Number(r.commission), 0);
  const base = rows.reduce((a, r) => a + Number(r.supplier_amount), 0);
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
    return [...m.values()].sort((a, b) => b.commission - a.commission);
  }, [rows, view, data]);

  const prevTotal = prev ? prev.reduce((a, r) => a + Number(r.commission), 0) : null;
  const delta = prevTotal != null && prevTotal > 0 ? ((total - prevTotal) / prevTotal) * 100 : null;
  const bars = useMemo(() => {
    if (!rows.length) return [] as { label: string; value: number }[];
    const times = rows.map(r => new Date(r.created_at).getTime());
    const span = (Math.max(...times) - Math.min(...times)) / 864e5;
    const monthly = span > 62, m = new Map<string, number>();
    for (const r of rows) { const d = new Date(r.created_at); const k = monthly ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : d.toISOString().slice(0, 10); m.set(k, (m.get(k) ?? 0) + Number(r.commission)); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-31).map(([k, value]) => ({ label: monthly ? new Date(k + "-01T00:00").toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : new Date(k + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }), value }));
  }, [rows]);
  const [hi, setHi] = useState<number | null>(null);
  const bmax = Math.max(1, ...bars.map(b => b.value));
  const [sort, setSort] = useState<"name" | "sales" | "commission">("commission");
  const sorted = useMemo(() => [...groups].sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : sort === "sales" ? b.sales - a.sales : b.commission - a.commission)), [groups, sort]);
  const share = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");
  return (
    <>
      <section className="ce-hero">
        <div className="ce-hero-main">
          <small>Commission earned</small>
          <b>{etb(total)}</b>
          {delta != null && <span className={`ce-delta ${delta >= 0 ? "up" : "down"}`}>{delta >= 0 ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{Math.abs(delta).toFixed(0)}% vs previous period</span>}
        </div>
        <div className="ce-hero-stats">
          <div><small>Sales</small><b>{rows.length}</b></div>
          <div><small>Supplier sales</small><b>{etb(base)}</b></div>
          <div><small>Average rate</small><b>{base > 0 ? `${((total / base) * 100).toFixed(1)}%` : "—"}</b></div>
        </div>
      </section>
      <div className="ce-seg" role="group" aria-label="Period">
        {PERIODS.map(([id, label]) => <button key={id} type="button" className={period === id ? "on" : ""} aria-pressed={period === id} onClick={() => { setPeriod(id); setMore(1); }}>{label}</button>)}
      </div>
      {bars.length > 0 && (
        <section className="ce-card" aria-label="Commission over time">
          <div className="ce-card-head"><h3>Commission over time</h3><span>{hi != null ? <><b>{etb(bars[hi].value)}</b> · {bars[hi].label}</> : "Tap a bar for details"}</span></div>
          <div className="ce-bars" onMouseLeave={() => setHi(null)}>
            {bars.map((b, i) => <button key={b.label} type="button" aria-label={`${b.label}: ${etb(b.value)}`} className={i === hi ? "on" : ""} onMouseEnter={() => setHi(i)} onClick={() => setHi(i)} style={{ height: `${Math.max(b.value ? 6 : 2, (b.value / bmax) * 100)}%` }} />)}
          </div>
          <div className="ce-axis"><span>{bars[0].label}</span><span>{bars[bars.length - 1].label}</span></div>
        </section>)}
      <Tabs label="Where commission came from" value={view} onChange={v => { setView(v); setMore(1); }} tabs={[
        { id: "supplier", label: "Suppliers", icon: <Building2 /> }, { id: "category", label: "Categories", icon: <Layers /> },
        { id: "product", label: "Products", icon: <Package /> }, { id: "sales", label: "Each sale", icon: <Receipt /> }]} />
      <ErrorNote text={error} />
      {view !== "sales" ? (
        <div className="table-panel"><div className="table-scroll">
          <table className="ce-table">
            <thead><tr>
              <th><button type="button" onClick={() => setSort("name")}>{view === "supplier" ? "Supplier" : view === "category" ? "Category" : "Product"}<ChevronsUpDown size={13} /></button></th>
              <th><button type="button" onClick={() => setSort("sales")}>Sales<ChevronsUpDown size={13} /></button></th><th>Units</th><th>Supplier sales</th>
              <th><button type="button" onClick={() => setSort("commission")}>Commission<ChevronsUpDown size={13} /></button></th><th>Share</th>
            </tr></thead>
            <tbody>
              {sorted.length === 0 ? <tr><td colSpan={6} className="ce-empty">{loading ? "Loading…" : "No commission in this period yet."}</td></tr> : sorted.map(g => (
                <tr key={g.key}><td><b>{g.name}</b></td><td>{g.sales}</td><td>{new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(g.units)}</td><td>{etb(g.base)}</td><td><b>{etb(g.commission)}</b></td>
                  <td><span className="ce-share"><i style={{ width: `${total > 0 ? Math.max(3, (g.commission / total) * 100) : 0}%` }} /><em>{share(g.commission)}</em></span></td></tr>))}
            </tbody>
          </table>
        </div></div>
      ) : (
        <>
          <DataTable headers={["Date", "Order", "Product", "Supplier", "Qty", "Supplier sale", "Rate", "Commission"]} isEmpty={!rows.length} empty={loading ? "Loading…" : "No sales in this period yet."}>
            {rows.slice(0, 100 * more).map(r => <tr key={r.id}><td>{new Date(r.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</td><td>{r.orders?.order_number ?? "—"}</td><td><b>{r.product_name}</b></td><td>{r.suppliers?.name ?? "—"}</td><td>{Number(r.quantity)}</td><td>{etb(Number(r.supplier_amount))}</td><td>{Number(r.rate)}%</td><td><b>{etb(Number(r.commission))}</b></td></tr>)}
          </DataTable>
          {rows.length > 100 * more && <button type="button" className="su-ico-btn" onClick={() => setMore(m => m + 1)}>Show more ({rows.length - 100 * more} left)</button>}
        </>
      )}
    </>
  );
}
