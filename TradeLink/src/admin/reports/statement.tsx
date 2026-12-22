import { useEffect, useMemo, useState } from "react";
import { Building2, Copy, Check, MessageCircle, Printer, Search, Users } from "lucide-react";
import { blank, fmtDate, fmtMoney, fmtN, num, rpc, useRpc, type Range } from "./api";
import { Box, Err, Note, Spin } from "./parts";

type Ctx = { r: Range; args: { p_from: string; p_to: string }; go: (t: string) => void };
type Cust = { customer_key: string; name: string; phone: string | null; orders: number; spent: number };
type Ord = { id: string; order_number: string; customer_name: string; status: string; total: number; paid: number; created_at: string };
type SupC = { supplier_id: string; supplier_name: string; rate: number; commission: number };
type Com = { created_at: string; order_number: string | null; product_name: string; quantity: number; supplier_amount: number; commission: number; supplier_earning: number };

function Doc({ title, who, sub, children, text }: { title: string; who: string; sub: string; children: React.ReactNode; text: string }) {
  const [ok, setOk] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 2000); } catch { /* blocked */ } };
  return (
    <section className="panel rp-doc">
      <div className="rp-doc-head">
        <div><small>{title}</small><h2>{who}</h2><p>{sub}</p></div>
        <div className="rp-share rp-noprint">
          <button type="button" onClick={() => window.print()}><Printer />Print / PDF</button>
          <button type="button" onClick={copy}>{ok ? <Check /> : <Copy />}{ok ? "Copied" : "Copy"}</button>
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><MessageCircle />WhatsApp</a>
        </div>
      </div>
      {children}
    </section>
  );
}

function CustomerStatement({ c }: { c: Ctx }) {
  const [q, setQ] = useState(""), [sq, setSq] = useState(""), [pick, setPick] = useState<Cust | null>(null);
  const [list, setList] = useState<Cust[]>([]), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const [orders, setOrders] = useState<Ord[] | null>(null);
  useEffect(() => { const t = setTimeout(() => setSq(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  useEffect(() => {
    if (sq.length < 2) { setList([]); return; }
    rpc<Cust[]>("report_customers", { ...c.args, p_type: null, p_search: blank(sq), p_limit: 8, p_offset: 0 }).then(d => setList(d || [])).catch(e => setErr(e instanceof Error ? e.message : "Search failed."));
  }, [sq, c.args]);
  const choose = async (cu: Cust) => {
    setPick(cu); setOrders(null); setBusy(true); setErr("");
    try {
      const all = await rpc<Ord[]>("report_orders", { ...c.args, p_stage: null, p_type: null, p_search: blank(cu.name), p_limit: 1000, p_offset: 0 });
      setOrders((all || []).filter(o => String(o.customer_name || "").trim().toLowerCase() === cu.name.trim().toLowerCase()).sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)));
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not load the orders."); } finally { setBusy(false); }
  };
  const live = (orders || []).filter(o => o.status !== "cancelled");
  const total = live.reduce((a, o) => a + num(o.total), 0), paid = live.reduce((a, o) => a + num(o.paid), 0), owed = Math.max(0, total - paid);
  const text = pick ? `Statement for ${pick.name} · ${c.r.label}\n` + live.map(o => `${fmtDate(o.created_at)} · ${o.order_number} · ${fmtMoney(o.total)} · paid ${fmtMoney(o.paid)}`).join("\n") + `\n\nTotal ${fmtMoney(total)} · Paid ${fmtMoney(paid)} · Balance ${fmtMoney(owed)}` : "";
  return (
    <>
      <div className="rp-pick rp-noprint">
        <label className="rp-search"><Search /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Type a customer name or phone" aria-label="Find a customer" /></label>
        {list.length > 0 && <ul>{list.map(cu => <li key={cu.customer_key}><button type="button" onClick={() => { setQ(""); setList([]); void choose(cu); }}><b>{cu.name}</b><span>{cu.phone || "—"} · {fmtN(cu.orders)} orders · {fmtMoney(cu.spent)}</span></button></li>)}</ul>}
      </div>
      <Err msg={err} />
      {busy && <Spin />}
      {!pick && !busy && <p className="rp-empty">Search for a customer to prepare their statement for {c.r.label.toLowerCase()}.</p>}
      {pick && orders && (
        <Doc title="Customer statement" who={pick.name} sub={`${c.r.label} · ${live.length} order${live.length === 1 ? "" : "s"}`} text={text}>
          <div className="rp-scroll"><table className="rp-tbl"><thead><tr><th>Date</th><th>Order</th><th>Status</th><th>Total</th><th>Paid</th><th>Balance</th></tr></thead>
            <tbody>{orders.map(o => <tr key={o.id} className={o.status === "cancelled" ? "rp-struck" : ""}><td data-label="Date">{fmtDate(o.created_at)}</td><td data-label="Order">{o.order_number}</td><td data-label="Status">{String(o.status).replace(/_/g, " ")}</td><td data-label="Total">{fmtMoney(o.total)}</td><td data-label="Paid">{fmtMoney(o.paid)}</td><td data-label="Balance">{fmtMoney(Math.max(0, num(o.total) - num(o.paid)))}</td></tr>)}
              {!orders.length && <tr><td colSpan={6} className="rp-empty">No orders in this period.</td></tr>}</tbody>
            <tfoot><tr><td colSpan={3}>Total (cancelled orders not counted)</td><td>{fmtMoney(total)}</td><td>{fmtMoney(paid)}</td><td><b>{fmtMoney(owed)}</b></td></tr></tfoot></table></div>
        </Doc>
      )}
    </>
  );
}

function SupplierStatement({ c }: { c: Ctx }) {
  const { data: sups, error, loading } = useRpc<SupC[]>("report_commission_suppliers", c.args);
  const [id, setId] = useState("");
  const [rows, setRows] = useState<Com[] | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const sup = (sups || []).find(s => s.supplier_id === id);
  useEffect(() => {
    if (!id) { setRows(null); return; }
    setBusy(true); setErr("");
    rpc<Com[]>("report_commissions", { ...c.args, p_supplier: id, p_search: null, p_limit: 2000, p_offset: 0 }).then(d => setRows((d || []).slice().sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)))).catch(e => setErr(e instanceof Error ? e.message : "Could not load.")).finally(() => setBusy(false));
  }, [id, c.args]);
  const sales = useMemo(() => (rows || []).reduce((a, r) => a + num(r.supplier_amount), 0), [rows]);
  const comm = useMemo(() => (rows || []).reduce((a, r) => a + num(r.commission), 0), [rows]);
  const earn = useMemo(() => (rows || []).reduce((a, r) => a + num(r.supplier_earning), 0), [rows]);
  const text = sup && rows ? `Statement for ${sup.supplier_name} · ${c.r.label}\nSales at supplier prices ${fmtMoney(sales)}\nAshawa commission ${fmtMoney(comm)}\nSupplier earns ${fmtMoney(earn)}` : "";
  return (
    <>
      <div className="rp-pick rp-noprint">
        <select className="rp-sel" value={id} onChange={e => setId(e.target.value)} aria-label="Supplier"><option value="">{loading ? "Loading suppliers…" : "Choose a supplier"}</option>{(sups || []).map(s => <option key={s.supplier_id} value={s.supplier_id}>{s.supplier_name}</option>)}</select>
      </div>
      <Err msg={error || err} />
      {busy && <Spin />}
      {!id && !loading && <p className="rp-empty">{(sups || []).length ? `Choose a supplier to prepare their statement for ${c.r.label.toLowerCase()}.` : "No supplier sales with commission in this period."}</p>}
      {sup && rows && (
        <Doc title="Supplier statement" who={sup.supplier_name} sub={`${c.r.label} · commission rate ${num(sup.rate)}%`} text={text}>
          <div className="rp-scroll"><table className="rp-tbl"><thead><tr><th>Date</th><th>Order</th><th>Product</th><th>Qty</th><th>Sales</th><th>Commission</th><th>Supplier earns</th></tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i}><td data-label="Date">{fmtDate(r.created_at)}</td><td data-label="Order">{r.order_number || "—"}</td><td data-label="Product">{r.product_name}</td><td data-label="Qty">{fmtN(r.quantity)}</td><td data-label="Sales">{fmtMoney(r.supplier_amount)}</td><td data-label="Commission">{fmtMoney(r.commission)}</td><td data-label="Supplier earns">{fmtMoney(r.supplier_earning)}</td></tr>)}
              {!rows.length && <tr><td colSpan={7} className="rp-empty">No sales in this period.</td></tr>}</tbody>
            <tfoot><tr><td colSpan={4}>Total</td><td>{fmtMoney(sales)}</td><td>{fmtMoney(comm)}</td><td><b>{fmtMoney(earn)}</b></td></tr></tfoot></table></div>
        </Doc>
      )}
    </>
  );
}

export function Statements({ c }: { c: Ctx }) {
  const [mode, setMode] = useState<"customer" | "supplier">("customer");
  return (
    <>
      <Box title="Statements" icon={mode === "customer" ? <Users /> : <Building2 />}>
        <div className="range-tabs rp-noprint" role="tablist" aria-label="Statement type"><button className={mode === "customer" ? "on" : ""} onClick={() => setMode("customer")}>Customer</button><button className={mode === "supplier" ? "on" : ""} onClick={() => setMode("supplier")}>Supplier</button></div>
        {mode === "customer" ? <CustomerStatement c={c} /> : <SupplierStatement c={c} />}
      </Box>
      <Note>Statements cover the period chosen at the top. Use Print / PDF to give one to the customer or supplier.</Note>
    </>
  );
}
