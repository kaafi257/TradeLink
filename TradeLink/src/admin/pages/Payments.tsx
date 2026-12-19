import { useMemo, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Banknote, CheckCircle2, Clock, HandCoins, Inbox, Package, Percent, Receipt, Truck, Wallet, ChevronRight } from "lucide-react";
import { money } from "../../lib/format";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ErrorNote, Form, Modal, Tabs, callRpc, dateOf, dayRange, label, useAction, useLoad } from "../suite";
import { useSearchParams } from "react-router-dom";
import CustomerPayments from "./CustomerPayments";
import CommissionRates from "./CommissionRates";
import "./payments.css";
import "./paymentsHub.css";
import PayoutReceipt, { type PayoutRec } from "../../components/PayoutReceipt";

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2).replace(/\.?0+$/, "")}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, "")}K` : new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n)) + " ETB";
type Summary = { received: number; outstanding: number; sales: number; paid_out: number; by_method: { method: string; amount: number }[] };
type Received = { sale_id: string; receipt_number: string; customer_name: string; total_amount: number; amount_paid: number; outstanding: number; payment_method: string | null; sold_at: string };
type Balance = { supplier_id: string; supplier_name: string; earned: number; paid: number; balance: number; verified: boolean; last_paid: string | null };
type Payout = { id: string; amount: number; method: string; reference: string | null; note: string | null; paid_at: string; suppliers: { name: string } | null };
type SupplierSale = { id: string; created_at: string; product_name: string; quantity: number; selling_unit_price: number; supplier_amount: number; commission: number; supplier_earning: number; rate: number; suppliers: { name: string } | null; orders: { order_number: string; customer_name: string } | null };
type Tab = "customer" | "received" | "supsales" | "balances" | "history" | "commissions";

export default function Payments() {
  const { can, search, notify } = useAdmin();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get("side") === "commissions" && can("commissions.manage") ? "commissions" : params.get("side") === "out" ? "balances" : "customer");
  const [days, setDays] = useState(30);
  const [assignSignal, setAssignSignal] = useState(0);
  const goAssign = () => { setTab("customer"); setAssignSignal(n => n + 1); };
  const [pay, setPay] = useState<Balance | null>(null);
  const range = useMemo(() => dayRange(days), [days]);
  const sum = useLoad(() => callRpc<Summary>("payments_summary", range), [days]);
  const rec = useLoad(() => callRpc<Received[]>("payments_received", { ...range, p_limit: 500 }), [days]);
  const bal = useLoad(() => callRpc<Balance[]>("payout_balances"), []);
  const his = useLoad(async () => {
    const { data, error } = await requireSupabase().from("supplier_payouts").select("id, amount, method, reference, note, paid_at, suppliers(name)").order("paid_at", { ascending: false }).limit(300);
    if (error) throw error;
    return (data ?? []) as unknown as Payout[];
  }, []);
  const ssl = useLoad(async () => {
    const { data, error } = await requireSupabase().from("sale_commissions").select("id, created_at, product_name, quantity, selling_unit_price, supplier_amount, commission, supplier_earning, rate, suppliers(name), orders(order_number, customer_name)").gte("created_at", range.p_from).lt("created_at", range.p_to).order("created_at", { ascending: false }).limit(500);
    if (error) throw error;
    return (data ?? []) as unknown as SupplierSale[];
  }, [days]);
  const cstats = useLoad(() => callRpc<{ awaiting_verification: number; cod_to_collect: number; refunded: number; by_status?: Record<string, { count: number }> }>("payment_stats"), []);
  const [rcpt, setRcpt] = useState<PayoutRec | null>(null);
  const toAssign = useLoad(() => callRpc<unknown[]>("payments_to_assign").then(r => r.length).catch(() => 0), []);
  const s = search.toLowerCase();
  const owed = (bal.data ?? []).reduce((a, b) => a + Number(b.balance), 0);
  const canPay = can("payments.manage");
  const refreshAll = () => { sum.reload(); bal.reload(); his.reload(); };

  const need = cstats.data;
  const side = tab === "customer" || tab === "received" ? "in" : tab === "commissions" ? "com" : "out";
  const showCom = can("commissions.manage");
  const dueSuppliers = (bal.data ?? []).filter(b => Number(b.balance) > 0).length;
  const mix = sum.data?.by_method ?? [];
  const mixTotal = mix.reduce((a, m) => a + Number(m.amount), 0);
  const today = new Date().toDateString();
  const paidToday = (rec.data ?? []).filter(r => Number(r.outstanding) <= 0 && new Date(r.sold_at).toDateString() === today).length;
  const initial = (n: string) => (n.trim()[0] ?? "?").toUpperCase();

  return (
    <div className="pm pmx">
      <div className="pmx-head">
        <span />
        <select aria-label="Period" value={days} onChange={e => setDays(Number(e.target.value))}>
          <option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={365}>Last 12 months</option>
        </select>
      </div>
      <ErrorNote text={sum.error} />

      <section className="pmx-steps" aria-label="Where money stands">
        {([
          { k: "verify", icon: <Clock />, n: need?.awaiting_verification ?? 0, l: "To verify", go: () => setTab("customer"), extra: "" },
          { k: "paid", icon: <CheckCircle2 />, n: Number(need?.by_status?.paid?.count ?? 0), l: "Paid", go: () => setTab("customer"), extra: paidToday > 0 ? `+${paidToday} today` : "" },
          { k: "assign", icon: <Truck />, n: toAssign.data ?? 0, l: "Assign", go: goAssign, extra: "" },
          { k: "due", icon: <Wallet />, n: dueSuppliers, l: "Payouts due", go: () => setTab("balances"), extra: "" },
        ]).map((t, i) => (
          <span key={t.k} className="pmx-stepwrap">
            <button className={`pmx-step ${t.k}${t.n > 0 && t.k !== "paid" ? " hot" : ""}`} onClick={t.go}><span className="pmx-sic">{t.icon}</span><span><b>{t.n}</b><small>{t.l}</small>{t.extra && <em>{t.extra}</em>}</span></button>
            {i < 3 && <span className="pmx-arrow" aria-hidden="true">›</span>}
          </span>))}
      </section>

      {(toAssign.data ?? 0) > 0 && (
        <button className="pmx-now" onClick={goAssign}><span className="pmx-sic"><Truck /></span><b>{toAssign.data}</b><span className="pmx-go">Assign drivers<ChevronRight size={18} /></span></button>)}

      <section className="pmx-viz">
        <div className="pmx-card">
          <div className="pmx-ch"><span>Money in</span><small>{days === 365 ? "12 months" : `${days} days`}</small></div>
          <div className="pmx-big" title={money(Number(sum.data?.received ?? 0))}><b>{compact(Number(sum.data?.received ?? 0))}</b></div>
          <Spark rows={rec.data ?? []} from={range.p_from} to={range.p_to} />
        </div>
        <div className="pmx-card">
          <div className="pmx-ch"><span>By method</span></div>
          {mixTotal > 0 ? (
            <div className="pmx-donutrow">
              <Donut parts={mix.map(m => Number(m.amount))} />
              <ul>{mix.map((m, i) => <li key={m.method}><i className={`c${i % 4}`} />{label(m.method)}<b>{Math.round((Number(m.amount) / mixTotal) * 100)}%</b></li>)}</ul>
            </div>) : <div className="pmx-none"><Inbox /></div>}
        </div>
      </section>

      <section className={`pmx-sides${showCom ? " three" : ""}`} role="tablist" aria-label="Money in or money out">
        <button role="tab" aria-selected={side === "in"} className={`pmx-side in${side === "in" ? " on" : ""}`} onClick={() => setTab("customer")}><span className="pmx-ic"><ArrowDownToLine /></span><b>Money in</b></button>
        <button role="tab" aria-selected={side === "out"} className={`pmx-side out${side === "out" ? " on" : ""}`} onClick={() => setTab("balances")}><span className="pmx-ic"><ArrowUpFromLine /></span><b>Money out</b></button>
        {showCom && <button role="tab" aria-selected={side === "com"} className={`pmx-side com${side === "com" ? " on" : ""}`} onClick={() => setTab("commissions")}><span className="pmx-ic"><Percent /></span><b>Commissions</b></button>}
      </section>

      {side === "com" ? null : side === "in" ? (
        <Tabs label="Money in views" value={tab} onChange={setTab} tabs={[
          { id: "customer", label: "Customer payments", icon: <Banknote />, count: need?.awaiting_verification },
          { id: "received", label: "Sales received", icon: <Receipt /> },
        ]} />
      ) : (
        <Tabs label="Money out views" value={tab} onChange={setTab} tabs={[
          { id: "balances", label: "Pay suppliers", icon: <Wallet />, count: dueSuppliers },
          { id: "supsales", label: "Supplier sales", icon: <Package /> },
          { id: "history", label: "Payout history", icon: <HandCoins /> },
        ]} />
      )}

      {tab === "commissions" && <CommissionRates embedded />}

      {tab === "customer" && <CustomerPayments onChanged={cstats.reload} days={days} assignSignal={assignSignal} />}

      {tab === "received" && <>
        <ErrorNote text={rec.error} />
        <div className="pm-list">
          {(rec.data ?? []).filter(r => `${r.receipt_number} ${r.customer_name}`.toLowerCase().includes(s)).map(r => {
            const pct = Number(r.total_amount) > 0 ? Math.min(100, (Number(r.amount_paid) / Number(r.total_amount)) * 100) : 100;
            return (
              <div key={r.sale_id} className="pm-card static">
                <span className="pm-ic in"><Receipt /></span>
                <span className="pm-main"><b>{r.receipt_number} <em>{r.customer_name}</em></b><small>{r.payment_method ? label(r.payment_method) : "No method"} · {dateOf(r.sold_at)}</small>
                  <span className="pm-meter" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span></span>
                <span className="pm-end"><b>{money(Number(r.total_amount))}</b>
                  {Number(r.outstanding) > 0 ? <span className="pm-pill warn">Owes {money(Number(r.outstanding))}</span> : <span className="pm-pill good">Paid</span>}</span>
              </div>);
          })}
          {!(rec.data ?? []).length && <div className="pm-empty"><Inbox /><b>{rec.loading ? "Loading…" : "No sales payments in this period"}</b></div>}
        </div>
      </>}

      {tab === "supsales" && <>
        <ErrorNote text={ssl.error} />
        <p className="pm-note"><Package size={16} /> Every customer purchase of a supplier's item: who sold it, when, and what the supplier earns after Ashawa Online's commission.</p>
        <div className="pm-list">
          {(ssl.data ?? []).filter(r => `${r.suppliers?.name ?? ""} ${r.product_name} ${r.orders?.order_number ?? ""} ${r.orders?.customer_name ?? ""}`.toLowerCase().includes(s)).map(r => (
            <div key={r.id} className="pm-card static">
              <span className="pm-av">{initial(r.suppliers?.name ?? "?")}</span>
              <span className="pm-main"><b>{r.product_name} <em>× {Number(r.quantity)}</em></b>
                <small>{r.suppliers?.name ?? "Supplier"} · {r.orders?.order_number ?? "Order"} · {r.orders?.customer_name ?? ""} · {dateOf(r.created_at)}</small>
                <small>Sold for {money(Number(r.quantity) * Number(r.selling_unit_price))} · Ashawa Online {money(Number(r.commission))} ({Number(r.rate)}%)</small></span>
              <span className="pm-end"><small>Supplier earns</small><b>{money(Number(r.supplier_earning))}</b></span>
            </div>))}
          {!(ssl.data ?? []).length && <div className="pm-empty"><Inbox /><b>{ssl.loading ? "Loading…" : "No supplier items sold in this period"}</b><small>{ssl.loading ? "" : "They appear here when you record the sale of an order."}</small></div>}
        </div>
      </>}

      {tab === "balances" && <>
        <ErrorNote text={bal.error} />
        <p className="pm-note"><Wallet size={16} /> A supplier earns the supplier price minus Ashawa Online's commission on each sale. Suppliers must be verified before they can be paid.</p>
        <div className="pm-list">
          {(bal.data ?? []).filter(b => b.supplier_name.toLowerCase().includes(s)).map(b => {
            const pct = Number(b.earned) > 0 ? Math.min(100, (Number(b.paid) / Number(b.earned)) * 100) : 0;
            return (
              <div key={b.supplier_id} className="pm-card static sup">
                <span className="pm-av">{initial(b.supplier_name)}</span>
                <span className="pm-main"><b>{b.supplier_name} {b.verified ? <span className="pm-pill good">Verified</span> : <span className="pm-pill warn">Not verified</span>}</b>
                  <small>Earned {money(Number(b.earned))} · Paid {money(Number(b.paid))} · Last payout {dateOf(b.last_paid)}</small>
                  <span className="pm-meter" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span></span>
                <span className="pm-end"><small>{Number(b.earned) > 0 ? "Balance owed" : "No sales yet"}</small><b>{money(Number(b.balance))}</b>
                  {canPay && Number(b.balance) > 0 && <span className="pm-go hot" role="button" tabIndex={0} onClick={() => b.verified ? setPay(b) : notify("Verify this supplier first, in Supplier Verification.")}
                    onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLElement).click(); }}>Pay</span>}</span>
              </div>);
          })}
          {!(bal.data ?? []).length && <div className="pm-empty"><Inbox /><b>{bal.loading ? "Loading…" : "No approved suppliers yet"}</b><small>{bal.loading ? "" : "Approved suppliers appear here, with what they have earned from sales."}</small></div>}
        </div>
      </>}

      {tab === "history" && <>
        <ErrorNote text={his.error} />
        <div className="pm-list">
          {(his.data ?? []).filter(p => `${p.suppliers?.name ?? ""} ${p.reference ?? ""}`.toLowerCase().includes(s)).map(p => (
            <div key={p.id} className="pm-card static">
              <span className="pm-ic out"><ArrowUpFromLine /></span>
              <span className="pm-main"><b>{p.suppliers?.name ?? "Supplier"}</b><small>{dateOf(p.paid_at)} · {label(p.method)}{p.reference ? ` · ${p.reference}` : ""}{p.note ? ` · ${p.note}` : ""}</small></span>
              <span className="pm-end"><b>{money(Number(p.amount))}</b><span className="pm-go" role="button" tabIndex={0} onClick={() => setRcpt({ id: p.id, supplier_name: p.suppliers?.name ?? "Supplier", amount: Number(p.amount), method: p.method, reference: p.reference, note: p.note, paid_at: p.paid_at })} onKeyDown={e => { if (e.key === "Enter") (e.target as HTMLElement).click(); }}>Receipt</span></span>
            </div>))}
          {!(his.data ?? []).length && <div className="pm-empty"><Inbox /><b>{his.loading ? "Loading…" : "No payouts recorded yet"}</b></div>}
        </div>
      </>}

      {pay && <PayModal b={pay} onClose={() => setPay(null)} onDone={r => { setPay(null); refreshAll(); setRcpt(r); }} />}
      {rcpt && <PayoutReceipt r={rcpt} onClose={() => setRcpt(null)} />}
    </div>
  );
}

function PayModal({ b, onClose, onDone }: { b: Balance; onClose: () => void; onDone: (r: PayoutRec) => void }) {
  const { busy, run } = useAction();
  const [amount, setAmount] = useState(String(Number(b.balance)));
  const [method, setMethod] = useState("bank_transfer");
  const [ref, setRef] = useState("");
  const [note, setNote] = useState("");
  const submit = async () => {
    let id = "";
    const ok = await run(async () => { id = await callRpc<string>("record_payout", { p_supplier: b.supplier_id, p_amount: Number(amount), p_method: method, p_reference: ref, p_note: note }); }, "Payout recorded. The supplier has been notified.");
    if (ok) onDone({ id, supplier_name: b.supplier_name, amount: Number(amount), method, reference: ref.trim() || null, note: note.trim() || null, paid_at: new Date().toISOString() });
  };
  return (
    <Modal title={`Pay ${b.supplier_name}`} kicker="RECORD PAYOUT" onClose={onClose}>
      <p className="su-muted">Balance owed: <b>{money(Number(b.balance))}</b>. Record the payment after you have sent the money; it cannot be edited afterwards.</p>
      <Form onSubmit={() => void submit()} busy={busy} submit="Record payout">
        <div className="two">
          <label>Amount (ETB)<input type="number" min="0.01" step="0.01" max={Number(b.balance)} required value={amount} onChange={e => setAmount(e.target.value)} /></label>
          <label>Method<select value={method} onChange={e => setMethod(e.target.value)}><option value="bank_transfer">Bank transfer</option><option value="mobile_money">Mobile money</option><option value="cash">Cash</option></select></label>
        </div>
        <label>Reference (optional)<input maxLength={80} value={ref} onChange={e => setRef(e.target.value)} placeholder="Transaction number" /></label>
        <label>Note (optional)<input maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>
      </Form>
    </Modal>
  );
}

function Spark({ rows, from, to }: { rows: Received[]; from: string; to: string }) {
  const N = 12, t0 = new Date(from).getTime(), t1 = new Date(to).getTime(), span = Math.max(1, t1 - t0);
  const v = Array<number>(N).fill(0);
  rows.forEach(r => { const i = Math.min(N - 1, Math.max(0, Math.floor(((new Date(r.sold_at).getTime() - t0) / span) * N))); v[i] += Number(r.amount_paid); });
  const max = Math.max(...v, 1), W = 520, H = 90, peak = v.indexOf(Math.max(...v));
  const when = (i: number) => new Date(t0 + (span * (i + 0.5)) / N).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const d = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  const pts = v.map((x, i) => `${i === 0 ? "M" : "L"}${(i * W) / (N - 1)},${H - 6 - (x / max) * (H - 14)}`).join(" ");
  return (
    <>
      <svg className="pmx-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Money in over the period">
        <path d={`${pts} L${W},${H} L0,${H} Z`} fill="#1479c21f" />
        <path d={pts} fill="none" stroke="#1479c2" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {v.map((x, i) => <rect key={i} x={(i * W) / (N - 1) - W / (N * 2)} y="0" width={W / N} height={H} fill="transparent"><title>{`${when(i)} · ${money(x)}`}</title></rect>)}
      </svg>
      <div className="pmx-axis"><span>{d(t0)}</span>{max > 1 && <em>Best: {compact(v[peak])} · {when(peak)}</em>}<span>{d(t1 - 1)}</span></div>
    </>);
}

function Donut({ parts }: { parts: number[] }) {
  const total = parts.reduce((a, b) => a + b, 0) || 1, r = 56, c = 2 * Math.PI * r, cols = ["#1479c2", "#0b2a4a", "#12a76a", "#7a5fd1"];
  let off = 0;
  return (
    <svg width="112" height="112" viewBox="0 0 150 150" role="img" aria-label="Share by payment method">
      <circle cx="75" cy="75" r={r} fill="none" stroke="#e6eefa" strokeWidth="22" />
      <g transform="rotate(-90 75 75)">
        {parts.map((p, i) => { const d = (p / total) * c, el = <circle key={i} cx="75" cy="75" r={r} fill="none" stroke={cols[i % 4]} strokeWidth="22" strokeDasharray={`${d} ${c - d}`} strokeDashoffset={-off} />; off += d; return el; })}
      </g>
    </svg>);
}
