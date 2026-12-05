import { useMemo, useState } from "react";
import { Building2, Layers, Package, Percent, Receipt, Wallet } from "lucide-react";
import { DataTable, SummaryStrip } from "../../components/ui";
import { requireSupabase } from "../../lib/supabase";
import { ErrorNote, Tabs, useLoad } from "../suite";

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

  const rows = useMemo(() => {
    const p = PERIODS.find(x => x[0] === period)?.[2] ?? null;
    if (p == null) return data?.rows ?? [];
    const now = new Date();
    const since = p === "month" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : p === 1 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : Date.now() - p * 864e5;
    return (data?.rows ?? []).filter(r => new Date(r.created_at).getTime() >= since);
  }, [data, period]);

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

  const share = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : "—");
  return (
    <>
      <SummaryStrip items={[
        { icon: <Wallet />, tone: "mint", value: etb(total), label: "Commission earned" },
        { icon: <Receipt />, tone: "blue", value: rows.length, label: "Sales" },
        { icon: <Percent />, tone: "gold", value: base > 0 ? `${((total / base) * 100).toFixed(1)}%` : "—", label: "Average rate" },
      ]} />
      <div className="su-row" role="group" aria-label="Period" style={{ flexWrap: "wrap", gap: 8, margin: "4px 0 10px" }}>
        {PERIODS.map(([id, label]) => <button key={id} type="button" className={`su-ico-btn${period === id ? " good" : ""}`} aria-pressed={period === id} onClick={() => { setPeriod(id); setMore(1); }}>{label}</button>)}
      </div>
      <Tabs label="Where commission came from" value={view} onChange={v => { setView(v); setMore(1); }} tabs={[
        { id: "supplier", label: "Suppliers", icon: <Building2 /> }, { id: "category", label: "Categories", icon: <Layers /> },
        { id: "product", label: "Products", icon: <Package /> }, { id: "sales", label: "Each sale", icon: <Receipt /> }]} />
      <ErrorNote text={error} />
      {view !== "sales" ? (
        <DataTable headers={[view === "supplier" ? "Supplier" : view === "category" ? "Category" : "Product", "Sales", "Units", "Supplier sales", "Commission", "Share"]} isEmpty={!groups.length} empty={loading ? "Loading…" : "No commission in this period yet."}>
          {groups.map(g => <tr key={g.key}><td><b>{g.name}</b></td><td>{g.sales}</td><td>{new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(g.units)}</td><td>{etb(g.base)}</td><td><b>{etb(g.commission)}</b></td><td>{share(g.commission)}</td></tr>)}
        </DataTable>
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
