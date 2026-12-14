import { Banknote, CheckCircle2, Clock, Coins, Package, Truck } from "lucide-react";
import { fmtDateTime, fmtMoney, fmtN, num, type Range } from "./api";
import { Badge, Cards, DataTable, Err, type Card } from "./parts";
import { Panel, RankList, Soft, TrendHero, useInsight, type Args } from "./insights";

type Sum = { orders: number; to_collect: number; collected: number; with_courier: number; delivered: number; stuck: number; value: number; fees: number; cost: number; costed: number; avg_days: number };
type Per = { name: string; orders: number; delivered: number; in_transit: number; avg_days: number; value: number; fees: number; cost: number };
type City = { name: string; orders: number; delivered: number; fees: number };
const UPD = "0100";

/** Courier delivery report: how many orders went by courier, how fast, and what it earned and cost. */
export function Couriers({ c }: { c: { r: Range; args: Args } }) {
  const s = useInsight<Sum>("report_courier_summary", c.args);
  const per = useInsight<Per[]>("report_courier_breakdown", c.args);
  const ci = useInsight<City[]>("report_courier_cities", c.args);
  const d = s.data;
  const rate = d && num(d.orders) ? Math.round((num(d.delivered) / num(d.orders)) * 100) : 0;
  const margin = d ? num(d.fees) - num(d.cost) : 0;
  const cards: Card[] = d ? [
    { key: "o", icon: <Truck />, label: "Courier orders", value: fmtN(d.orders), note: `${fmtMoney(d.value)} order value` },
    { key: "d", icon: <CheckCircle2 />, label: "Delivered", value: fmtN(d.delivered), note: `${rate}% of orders` },
    { key: "t", icon: <Clock />, label: "Average delivery", value: num(d.avg_days) ? `${d.avg_days} days` : "—", note: "Handed over to delivered" },
    { key: "f", icon: <Banknote />, label: "Courier fees charged", value: fmtMoney(d.fees), note: "Paid by customers" },
    { key: "k", icon: <Coins />, label: "Courier cost", value: num(d.costed) ? fmtMoney(d.cost) : "—", note: num(d.costed) ? `${fmtMoney(margin)} ${margin >= 0 ? "kept" : "lost"} after cost` : "Add the cost when handing over" },
    { key: "s", icon: <Package />, label: "Waiting on courier", value: fmtN(num(d.to_collect) + num(d.collected) + num(d.with_courier)), note: num(d.stuck) ? `${fmtN(d.stuck)} over 5 days with courier` : `${fmtN(d.with_courier)} with courier now` },
  ] : [];
  const steps: [string, number][] = d ? [["To collect", d.to_collect], ["Ready to hand over", d.collected], ["With courier", d.with_courier], ["Delivered", d.delivered]] : [];
  const top = Math.max(1, ...steps.map(x => num(x[1])));
  const rows = per.data || [], cities = ci.data || [];
  return (
    <>
      {s.missing ? <Soft q={s} upd={UPD}><></></Soft> : <><Err msg={s.error} /><Cards cards={cards} /></>}
      {!s.missing && <TrendHero title="Courier orders" sub={`${c.r.label} compared with the previous period`} metric="courier" fn="report_courier_series" r={c.r} args={c.args} icon={<Truck />} />}
      {!s.missing && (
        <div className="rp-grid2">
          <Panel title="Where orders are now" sub="Courier orders in this period">
            <div className="ix-funnel">{steps.map(([l, v], i) => <div key={l}><span>{l}</span><div><u style={{ width: `${Math.max(3, (num(v) / top) * 100)}%`, opacity: 1 - i * 0.14 }} /></div><b>{fmtN(v)}</b></div>)}</div>
          </Panel>
          <Panel title="By courier company" sub="Orders handled">
            <Soft q={per} upd={UPD}>{rows.length ? <RankList money={false} rows={rows.map(x => ({ name: x.name, v: num(x.orders), note: `${fmtN(x.delivered)} delivered${num(x.avg_days) ? ` · ${x.avg_days}d avg` : ""}` }))} /> : <p className="ix-soft">No courier orders in this period.</p>}</Soft>
          </Panel>
          <Panel title="By city" sub="Where courier orders go">
            <Soft q={ci} upd={UPD}>{cities.length ? <RankList money={false} rows={cities.map(x => ({ name: x.name, v: num(x.orders), note: `${fmtN(x.delivered)} delivered · ${fmtMoney(x.fees)} fees` }))} /> : <p className="ix-soft">No courier orders in this period.</p>}</Soft>
          </Panel>
          <Panel title="Cost and fees by courier" sub="What you charged vs what the courier cost">
            <Soft q={per} upd={UPD}>{rows.length ? <ul className="cx-money">{rows.map(x => { const m = num(x.fees) - num(x.cost); return <li key={x.name}><span>{x.name}</span><b>{fmtMoney(x.fees)}<small>fees</small></b><b>{num(x.cost) ? fmtMoney(x.cost) : "—"}<small>cost</small></b><b className={num(x.cost) ? (m >= 0 ? "up" : "down") : ""}>{num(x.cost) ? fmtMoney(m) : "—"}<small>kept</small></b></li>; })}</ul> : <p className="ix-soft">No courier orders in this period.</p>}</Soft>
          </Panel>
        </div>)}
      {!s.missing && (
        <DataTable title="Courier orders" fn="report_courier_orders" subtitle={c.r.label} searchHint="Order no., customer, courier or tracking" args={c.args}
          cols={[{ key: "order_number", label: "Order" }, { key: "customer_name", label: "Customer" }, { key: "phone", label: "Phone" }, { key: "city", label: "City" }, { key: "courier", label: "Courier" }, { key: "tracking", label: "Tracking" }, { key: "courier_status", label: "Stage" }, { key: "total", label: "Total (ETB)", get: r => num(r.total) }, { key: "fee", label: "Fee (ETB)", get: r => num(r.fee) }, { key: "cost", label: "Courier cost (ETB)", get: r => (r.cost == null ? "" : num(r.cost)) }, { key: "days", label: "Days", get: r => (r.days == null ? "" : num(r.days)) }, { key: "placed", label: "Placed", get: r => fmtDateTime(r.placed) }]}
          render={{ courier: r => String(r.courier || "—"), tracking: r => String(r.tracking || "—"), courier_status: r => <Badge v={String(r.courier_status || "to_hand_over")} />, total: r => fmtMoney(r.total), fee: r => fmtMoney(r.fee), cost: r => (r.cost == null ? "—" : fmtMoney(r.cost)), days: r => (r.days == null ? "—" : `${r.days}`), placed: r => fmtDateTime(r.placed) }} />)}
    </>
  );
}
