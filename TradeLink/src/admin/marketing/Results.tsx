import { ShoppingBag, Ticket, Wallet } from "lucide-react";
import { money } from "../../lib/format";
import { ErrorNote, callRpc, useLoad } from "../suite";

type PR = { id: string; name: string; status: string; percent: number | null; orders: number; units: number; sales: number };
type CR = { id: string; code: string; name: string | null; percent: number; active: boolean; orders: number; sales: number; discount: number };

/** What each offer and coupon really brought in. Straight from orders that were not cancelled. */
export default function Results() {
  const d = useLoad(() => callRpc<{ promotions: PR[]; coupons: CR[] }>("marketing_results"), []);
  const promos = d.data?.promotions ?? [];
  const coupons = d.data?.coupons ?? [];
  const sales = promos.reduce((n, p) => n + Number(p.sales), 0);
  const orders = promos.reduce((n, p) => n + p.orders, 0) + coupons.reduce((n, c) => n + c.orders, 0);
  const given = coupons.reduce((n, c) => n + Number(c.discount), 0);
  const max = Math.max(1, ...promos.map(p => Number(p.sales)));
  const cmax = Math.max(1, ...coupons.map(c => Number(c.sales)));
  return (
    <div className="mh-stack0">
      <ErrorNote text={d.error} />
      <div className="mh-tiles">
        <div className="mh-tile static"><span><Wallet size={18} /></span><small>Sales from offers</small><b>{d.loading ? "–" : money(sales)}</b><em>products sold while an offer ran</em></div>
        <div className="mh-tile static"><span><ShoppingBag size={18} /></span><small>Orders</small><b>{d.loading ? "–" : orders}</b><em>offers and coupons together</em></div>
        <div className="mh-tile static"><span><Ticket size={18} /></span><small>Coupon discounts given</small><b>{d.loading ? "–" : money(given)}</b><em>taken off orders</em></div>
      </div>
      <section className="mh-card">
        <header><div><h2>Campaigns</h2><small>Orders that bought a campaign product while it was running</small></div></header>
        {!d.loading && !promos.length && <p className="mh-note">No campaign has run yet.</p>}
        <ul className="mh-bars">
          {promos.map(p => <li key={p.id}><span className="bn"><b>{p.name}</b><small>{p.orders} {p.orders === 1 ? "order" : "orders"} · {Number(p.units)} sold · {p.status === "active" ? "live" : p.status}</small></span><span className="bb"><i style={{ width: `${Math.max(2, (Number(p.sales) / max) * 100)}%` }} /></span><b className="bv">{money(Number(p.sales))}</b></li>)}
        </ul>
      </section>
      <section className="mh-card">
        <header><div><h2>Coupons</h2><small>Orders that used each code</small></div></header>
        {!d.loading && !coupons.length && <p className="mh-note">No coupons yet.</p>}
        <ul className="mh-bars">
          {coupons.map(c => <li key={c.id}><span className="bn"><b>{c.code}{c.name ? ` · ${c.name}` : ""}</b><small>{c.orders} {c.orders === 1 ? "order" : "orders"} · {money(Number(c.discount))} discount · {c.active ? "on" : "off"}</small></span><span className="bb"><i style={{ width: `${Math.max(2, (Number(c.sales) / cmax) * 100)}%` }} /></span><b className="bv">{money(Number(c.sales))}</b></li>)}
        </ul>
      </section>
    </div>
  );
}
