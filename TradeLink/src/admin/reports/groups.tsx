import { useMemo, useState, type ReactNode } from "react";
import { Crown, Download, FileSpreadsheet, MessageCircleQuestion, Moon, Repeat, Sparkles } from "lucide-react";
import { fmtDate, fmtMoney, fmtN, num, useRpc, type Range } from "./api";
import { Err, Note, Spin } from "./parts";
import { exportCSV, exportXLSX, type Col } from "./exporters";

type Ctx = { r: Range; args: { p_from: string; p_to: string }; go: (t: string) => void };
type Cust = { customer_key: string; name: string; phone: string | null; email: string | null; type: string; quotes: number; orders: number; spent: number; first_seen: string | null; last_seen: string | null };
const DAY = 864e5;
const ago = (v: string | null) => (v ? Math.max(0, Math.floor((Date.now() - +new Date(v)) / DAY)) : null);

type Group = { key: string; label: string; icon: ReactNode; note: string; test: (c: Cust, vip: number) => boolean };
const GROUPS: Group[] = [
  { key: "new", label: "New buyers", icon: <Sparkles />, note: "First seen in the last 30 days", test: c => (ago(c.first_seen) ?? 999) <= 30 },
  { key: "repeat", label: "Repeat buyers", icon: <Repeat />, note: "Ordered 2 or more times", test: c => num(c.orders) >= 2 },
  { key: "vip", label: "Big spenders", icon: <Crown />, note: "Top 10% by money spent", test: (c, vip) => num(c.spent) > 0 && num(c.spent) >= vip },
  { key: "dormant", label: "Gone quiet", icon: <Moon />, note: "Ordered before, nothing for 30+ days", test: c => num(c.orders) > 0 && (ago(c.last_seen) ?? 0) > 30 },
  { key: "lead", label: "Asked, never ordered", icon: <MessageCircleQuestion />, note: "Sent an inquiry but has no order", test: c => num(c.quotes) > 0 && num(c.orders) === 0 },
];
const COLS: Col[] = [
  { key: "name", label: "Customer" }, { key: "phone", label: "Phone", get: r => String(r.phone || "") }, { key: "email", label: "Email", get: r => String(r.email || "") },
  { key: "type", label: "Type", get: r => (r.type === "business" ? "Wholesale" : "Retail") }, { key: "orders", label: "Orders", get: r => num(r.orders) }, { key: "spent", label: "Spent (ETB)", get: r => num(r.spent) },
  { key: "last_seen", label: "Last activity", get: r => fmtDate(r.last_seen) },
];

/** Ready-made customer groups, worked out from each customer's whole history (not just the chosen period). */
export function Groups({ c }: { c: Ctx }) {
  const all = useMemo(() => ({ p_from: "2000-01-01T00:00:00Z", p_to: new Date(Date.now() + DAY).toISOString(), p_type: null, p_search: null, p_limit: 10000, p_offset: 0 }), []);
  const { data, error, loading } = useRpc<Cust[]>("report_customers", all);
  const [sel, setSel] = useState("dormant");
  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const vip = useMemo(() => { const s = rows.map(r => num(r.spent)).filter(v => v > 0).sort((a, b) => b - a); return s.length ? s[Math.max(0, Math.ceil(s.length * 0.1) - 1)] : Infinity; }, [rows]);
  const sets = useMemo(() => Object.fromEntries(GROUPS.map(g => [g.key, rows.filter(r => g.test(r, vip))])) as Record<string, Cust[]>, [rows, vip]);
  if (loading && !data) return <Spin />;
  const g = GROUPS.find(x => x.key === sel)!, list = sets[sel] || [];
  const shown = [...list].sort((a, b) => num(b.spent) - num(a.spent)).slice(0, 50);
  return (
    <>
      <Err msg={error} />
      <div className="ix-kpis auto">{GROUPS.map(x => (
        <button key={x.key} type="button" className={`ix-kpi sm${sel === x.key ? " rp-on" : ""}`} onClick={() => setSel(x.key)}>
          <div className="ix-kpi-top"><span className="ix-kpi-ic">{x.icon}</span><span className="ix-kpi-l">{x.label}</span></div><b>{fmtN(sets[x.key]?.length)}</b><small>{x.note}</small>
        </button>))}</div>
      <section className="panel rp-table">
        <div className="panel-head"><div><b>{g.label}</b><span className="rp-count">{fmtN(list.length)}</span></div>
          <div className="rp-tools"><button className="rp-btn" disabled={!list.length} onClick={() => exportXLSX(g.label, COLS, list as unknown as Record<string, unknown>[])}><FileSpreadsheet /><span>Excel</span></button>
            <button className="rp-btn" disabled={!list.length} onClick={() => exportCSV(g.label, COLS, list as unknown as Record<string, unknown>[])}><Download /><span>CSV</span></button></div></div>
        <div className="rp-scroll"><table className="rp-tbl"><thead><tr><th>Customer</th><th>Type</th><th>Orders</th><th>Spent</th><th>Last activity</th></tr></thead>
          <tbody>{shown.map(r => <tr key={r.customer_key}><td data-label="Customer">{r.name}</td><td data-label="Type">{r.type === "business" ? "Wholesale" : "Retail"}</td><td data-label="Orders">{fmtN(r.orders)}</td><td data-label="Spent">{fmtMoney(r.spent)}</td><td data-label="Last activity">{fmtDate(r.last_seen)}</td></tr>)}
            {!shown.length && <tr><td colSpan={5} className="rp-empty">Nobody in this group right now.</td></tr>}</tbody></table></div>
        {list.length > shown.length && <p className="rp-note" style={{ margin: "10px 16px" }}>Showing the top 50 by spending. Download the file to get all {fmtN(list.length)}.</p>}
      </section>
      <Note>Groups use each customer's whole history, whatever period is chosen above. Download a group, then use it in Marketing to reach those customers. Phone numbers are masked unless you hold the sensitive-data permission.</Note>
    </>
  );
}
