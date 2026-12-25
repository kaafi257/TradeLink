import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, ClipboardList, Hourglass, Package, PackageCheck, Plus, Truck, UserRound, Wallet } from "lucide-react";
import { requireSupabase } from "../../lib/supabase";
import { useSupplier } from "./context";
import { Qr, usePickups } from "./Pickups";
import { Spinner, dateOf, money, qty, useLoad } from "./ops";

type Dash = {
  products_total: number; products_active: number; products_pending: number; orders_new: number; orders_accepted: number; orders_awaiting_delivery: number;
  orders_completed: number; sales_total: number; sales_open: number; series: { day: string; value: number }[];
  low_stock: { id: string; name: string; available: number; level: number }[];
  recent: { id: string; po_number: string; store_name: string; status: string; total_amount: number; created_at: string }[];
};
/** The last 30 days as one soft line. */
function Spark({ data }: { data: number[] }) {
  const w = 300, h = 64, max = Math.max(1, ...data);
  const pts = data.length > 1 ? data : [0, 0];
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * w, h - 6 - (v / max) * (h - 14)] as const);
  const line = xy.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");
  return (
    <svg className="sa-spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="sa-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fc0ff" stopOpacity=".5" /><stop offset="1" stopColor="#8fc0ff" stopOpacity="0" /></linearGradient></defs>
      <path d={`${line} L${w} ${h} L0 ${h}Z`} fill="url(#sa-g)" />
      <path d={line} fill="none" stroke="#bfe0ff" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n).toLocaleString());
const TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } })();

export default function Dashboard() {
  const nav = useNavigate();
  const { supplier } = useSupplier();
  const { data: d, error, loading } = useLoad(async () => {
    const { data, error } = await requireSupabase().rpc("supplier_dashboard", { p_tz: TZ });
    if (error) throw error; return data as Dash;
  });
  // Marketplace sales of this supplier's products with Ashawa Online's commission taken off, and what Ashawa Online has paid out (rows are visible to this supplier only).
  const { data: earn } = useLoad(async () => {
    const db = requireSupabase();
    const [c, p] = await Promise.all([
      db.from("sale_commissions").select("product_name, quantity, rate, supplier_amount, commission, supplier_earning, created_at").limit(20000),
      db.from("supplier_payouts").select("amount, paid_at").limit(2000),
    ]);
    if (c.error) return null;   // before the commissions update the card is simply not shown
    const rows = (c.data ?? []) as { product_name: string; quantity: number; rate: number; supplier_amount: number; commission: number; supplier_earning: number; created_at: string }[];
    const pays = p.error ? [] : ((p.data ?? []) as { amount: number; paid_at: string }[]);
    const since = Date.now() - 30 * 864e5;
    const last = rows.filter(r => new Date(r.created_at).getTime() >= since);
    const totalEarned = rows.reduce((a, r) => a + Number(r.supplier_earning), 0), totalPaid = pays.reduce((a, r) => a + Number(r.amount), 0);
    // The last 7 days (today included), earned vs paid out per day.
    const key = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (6 - i)); return { k: key(d), label: d.toLocaleDateString([], { weekday: "short" }).slice(0, 3), earned: 0, paid: 0 }; });
    for (const r of rows) { const x = days.find(d => d.k === key(new Date(r.created_at))); if (x) x.earned += Number(r.supplier_earning); }
    for (const r of pays) { const x = days.find(d => d.k === key(new Date(r.paid_at))); if (x) x.paid += Number(r.amount); }
    const gross = last.reduce((a, r) => a + Number(r.supplier_amount), 0), commission = last.reduce((a, r) => a + Number(r.commission), 0);
    const recent = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5);
    const rate = gross > 0 ? (commission / gross) * 100 : Number(recent[0]?.rate ?? 0);
    return { gross, rate, recent, earning: last.reduce((a, r) => a + Number(r.supplier_earning), 0), commission, units: last.reduce((a, r) => a + Number(r.quantity), 0), totalEarned, totalPaid, toPay: Math.max(0, totalEarned - totalPaid), days };
  });
  const { data: pk } = usePickups();
  const pts = useMemo(() => (d?.series ?? []).map(x => ({ label: new Date(x.day + "T00:00").toLocaleDateString([], { month: "short", day: "numeric" }), value: Number(x.value) })), [d]);
  if (loading) return <Spinner />;
  if (!d) return <p className="sp-note err" role="alert">{error}</p>;
  const attn = [
    d.orders_new > 0 && { Icon: Hourglass, text: `${d.orders_new} new ${d.orders_new === 1 ? "order" : "orders"} waiting for you`, to: "/supplier/orders" },
    d.products_pending > 0 && { Icon: Package, text: `${d.products_pending} ${d.products_pending === 1 ? "product" : "products"} awaiting approval`, to: "/supplier/products" },
  ].filter(Boolean) as { Icon: typeof Package; text: string; to: string }[];
  const maxDay = Math.max(1, ...(earn?.days ?? []).flatMap(x => [x.earned, x.paid]));
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const flow = [
    { label: "New", n: d.orders_new, Icon: Hourglass }, { label: "Packing", n: d.orders_accepted, Icon: PackageCheck }, { label: "With driver", n: d.orders_awaiting_delivery, Icon: Truck }, { label: "Paid", n: d.orders_completed, Icon: Wallet },
  ];
  const pct = (n: number) => `${Number(n.toFixed(1))}%`;
  const hero = earn ? { label: "You earn · last 30 days", value: earn.earning, chips: [`${Math.round(earn.units)} sold`, `After ${pct(earn.rate)} commission`] } : { label: "Sales · 30 days", value: d.sales_total, chips: [`${money(d.sales_open)} open`] };
  const acts = [
    { label: "Add", Icon: Plus, to: "/supplier/products", main: true }, { label: "Orders", Icon: ClipboardList, to: "/supplier/orders" },
    { label: "Payments", Icon: Wallet, to: "/supplier/payments" }, { label: "Profile", Icon: UserRound, to: "/supplier/profile" },
  ];
  const eta = (st: string) => (st === "dispatched" ? "On the way" : st === "delivered" ? "Delivered" : st === "cancelled" || st === "rejected" ? "Closed" : st === "accepted" || st === "preparing" ? "Packing" : st === "ready_for_pickup" ? "Ready" : "New");
  return (
    <div className="sd sa">
      <section className="sa-hero" aria-label="Earnings">
        <div className="sa-hero-top">
          <span className="sa-logo" aria-hidden="true">{(supplier?.name ?? "S").trim()[0]?.toUpperCase()}</span>
          <div><small>{hello}</small><h2>{supplier?.name ?? "Welcome"}</h2></div>
          {earn && <span className="sa-hero-rate">{pct(earn.rate)} fee</span>}
        </div>
        <small className="sa-hero-label">{hero.label}</small>
        <p><b>{Number(hero.value).toLocaleString(undefined, { maximumFractionDigits: 0 })}</b><span>ETB</span></p>
        <div className="sa-bars30" aria-hidden="true">
          {(() => { const last = pts.slice(-14); const mx = Math.max(1, ...last.map(x => x.value)); return last.map((x, i) => <i key={i} className={x.value === mx && x.value > 0 ? "pk" : ""} style={{ height: `${Math.max(8, (x.value / mx) * 100)}%` }} />); })()}
        </div>
        <div className="sa-hero-stats">
          {earn ? (
            <>
              <div><b>{Math.round(earn.units)}</b><small>Sold</small></div>
              <div><b>{short(earn.commission)}</b><small>Commission</small></div>
              <div><b>{d.products_active}</b><small>Live products</small></div>
            </>
          ) : hero.chips.map(c => <div key={c}><b>{c}</b></div>)}
        </div>
      </section>
      {earn && (
        <>
          <section className="sa-card sa-calc" aria-label="How your earnings are worked out">
            <div className="sa-head"><h3>How you earn</h3><span className="sa-rate">{pct(earn.rate)} commission</span></div>
            <div className="sa-split" role="img" aria-label={`You keep ${money(earn.earning)} and Ashawa Online takes ${money(earn.commission)}`}>
              <i className="k" style={{ flexGrow: Math.max(earn.earning, 0.0001) }} /><i className="c" style={{ flexGrow: Math.max(earn.commission, 0) }} />
            </div>
            <dl className="sa-eq">
              <div><dt>Your sales</dt><dd>{money(earn.gross)}</dd></div>
              <div className="c"><dt>Ashawa Online commission</dt><dd>− {money(earn.commission)}</dd></div>
              <div className="n"><dt>You earn</dt><dd>{money(earn.earning)}</dd></div>
            </dl>
            <p className="sa-foot">The commission is taken from your price on each sale, at the rate set for your shop. Last 30 days.</p>
          </section>
          <div className="sa-tiles" aria-label="Payment summary">
            <div><b>{short(earn.totalPaid)}</b><small>Paid out</small></div>
            <div><b>{short(earn.toPay)}</b><small>To be paid</small></div>
            <div><b>{d.orders_new + d.orders_accepted + d.orders_awaiting_delivery}</b><small>Open orders</small></div>
          </div>
          <section className="sa-card sa-pay" aria-label="Payments, last 7 days">
            <div className="sa-head"><h3>Payments</h3><button className="sp-link" onClick={() => nav("/supplier/payments")}>Last 7 days</button></div>
            <div className="sa-bars" role="img" aria-label="Earned and paid out per day for the last 7 days">
              {earn.days.map(x => (
                <div key={x.label + x.k}>
                  <span className="cols"><i style={{ height: `${Math.max(x.earned ? 6 : 2, (x.earned / maxDay) * 100)}%` }} title={`Earned ${money(x.earned)}`} /><i className="w" style={{ height: `${Math.max(x.paid ? 6 : 2, (x.paid / maxDay) * 100)}%` }} title={`Paid out ${money(x.paid)}`} /></span>
                  <small>{x.label}</small>
                </div>))}
            </div>
            <div className="sa-leg"><span><b />Earned</span><span><b className="w" />Paid out</span></div>
          </section>
        </>)}
      {earn && earn.recent.length > 0 && (
        <section className="sa-card" aria-label="Latest sales">
          <div className="sa-head"><h3>Latest sales</h3><button className="sp-link" onClick={() => nav("/supplier/payments")}>Payments</button></div>
          <ul className="sa-sales">{earn.recent.map((r, i) => (
            <li key={i}>
              <span className="tx"><b>{r.product_name}</b><small>{qty(r.quantity)} sold · {dateOf(r.created_at)}</small></span>
              <span className="am"><b>+ {money(r.supplier_earning)}</b><em>− {money(r.commission)} ({pct(Number(r.rate))})</em></span>
            </li>))}
          </ul>
        </section>)}
      <nav className="sa-acts" aria-label="Shortcuts">
        {acts.map(a => <button key={a.label} type="button" className={a.main ? "main" : ""} onClick={() => nav(a.to)}><span><a.Icon size={24} /></span>{a.label}</button>)}
      </nav>
      {attn.length > 0 && <div className="sd-attn" role="status">{attn.map(a => <button key={a.text} onClick={() => nav(a.to)}><a.Icon size={16} />{a.text}</button>)}</div>}
      {pk && pk.length > 0 && (
        <section className="sd-ready" aria-label="Ready for the driver">
          <h3><Truck size={18} /> Ready for the driver <span>{pk.length}</span></h3>
          {pk.slice(0, 3).map(p => (
            <button key={p.id} className="sd-ready-card" onClick={() => nav("/supplier/orders")}>
              {p.code ? <span className="q"><Qr text={`TL:${p.code}`} /></span> : <span className="q"><Truck size={28} /></span>}
              <span className="g"><b>{p.ref}</b><small>{p.driver ? `${p.driver} is coming` : "Driver not chosen yet"}</small>{p.code && <code>{p.code.slice(0, 4)} {p.code.slice(4)}</code>}</span>
              <ChevronRight size={20} />
            </button>))}
        </section>)}
      <section className="sa-card">
        <div className="sa-head"><h3>Orders</h3><button className="sp-link" onClick={() => nav("/supplier/orders")}>All</button></div>
        <div className="sa-flow">{flow.map(f => <button type="button" key={f.label} className={f.n ? "on" : ""} onClick={() => nav("/supplier/orders")}><b>{f.n}</b><small>{f.label === "With driver" ? "Driver" : f.label}</small></button>)}</div>
        {d.recent.length === 0 ? <p className="sa-none"><Package size={22} />No orders yet</p> : (
          <ul className="sa-list">{d.recent.slice(0, 3).map(o => (
            <li key={o.id}><button onClick={() => nav("/supplier/orders")}>
              <span className="ic"><Truck size={20} /></span>
              <span className="tx"><b>{o.po_number}</b><small>{dateOf(o.created_at)}</small></span>
              <span className="am"><b>{money(o.total_amount)}</b><em>{eta(o.status)}</em></span>
            </button></li>))}
          </ul>)}
      </section>
    </div>
  );
}
