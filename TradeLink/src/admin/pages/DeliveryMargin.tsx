import { useMemo, useState } from "react";
import { Receipt, UserRound } from "lucide-react";
import { DataTable } from "../../components/ui";
import { ErrorNote, Tabs, callRpc, useLoad } from "../suite";
import "./commissionEarnings.css";

type Row = { delivery_id: string; delivered_at: string; order_number: string | null; driver_id: string | null; driver_name: string | null; fee_charged: number; driver_fee: number | null };
const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)} ETB`;
const PERIODS: [string, string, number | "month" | null][] = [["all", "All time", null], ["month", "This month", "month"], ["30", "30 days", 30], ["7", "7 days", 7], ["1", "Today", 1]];

/** TradeLink's delivery margin: what the customer paid for delivery, minus what the driver earned. Deliveries with no driver fee set yet are listed but not counted as margin. */
export default function DeliveryMargin() {
  const [period, setPeriod] = useState("all"), [view, setView] = useState<"driver" | "delivery">("driver"), [more, setMore] = useState(1);
  const { data, error, loading } = useLoad(() => callRpc<Row[]>("report_delivery_margin", { p_from: "2000-01-01T00:00:00Z", p_to: new Date(Date.now() + 864e5).toISOString() }), []);
  const rows = useMemo(() => {
    const all = data ?? [];
    const p = PERIODS.find(x => x[0] === period)?.[2] ?? null;
    if (p == null) return all;
    const now = new Date();
    const since = p === "month" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : p === 1 ? new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() : Date.now() - p * 864e5;
    return all.filter(r => new Date(r.delivered_at).getTime() >= since);
  }, [data, period]);
  const priced = rows.filter(r => r.driver_fee != null);
  const charged = priced.reduce((a, r) => a + Number(r.fee_charged), 0);
  const paid = priced.reduce((a, r) => a + Number(r.driver_fee), 0);
  const kept = charged - paid;
  const unpriced = rows.length - priced.length;
  const drivers = useMemo(() => {
    const m = new Map<string, { name: string; n: number; charged: number; paid: number }>();
    for (const r of priced) {
      const k = r.driver_id ?? "none"; const g = m.get(k) ?? { name: r.driver_name ?? "No driver", n: 0, charged: 0, paid: 0 };
      g.n += 1; g.charged += Number(r.fee_charged); g.paid += Number(r.driver_fee); m.set(k, g);
    }
    return [...m.entries()].map(([k, g]) => ({ key: k, ...g, kept: g.charged - g.paid })).sort((a, b) => b.kept - a.kept);
  }, [priced]);
  const msg = /function|schema cache|not allowed/i.test(error) ? "The delivery report is not switched on yet. Run the 0059 database update, then reload." : error;
  return (
    <>
      <section className="ce-hero">
        <div className="ce-hero-main"><small>TradeLink keeps from delivery</small><b>{etb(kept)}</b></div>
        <div className="ce-hero-stats">
          <div><small>Deliveries</small><b>{priced.length}</b></div>
          <div><small>Customers paid</small><b>{etb(charged)}</b></div>
          <div><small>Paid to drivers</small><b>{etb(paid)}</b></div>
        </div>
      </section>
      <div className="ce-seg" role="group" aria-label="Period">
        {PERIODS.map(([id, label]) => <button key={id} type="button" className={period === id ? "on" : ""} aria-pressed={period === id} onClick={() => { setPeriod(id); setMore(1); }}>{label}</button>)}
      </div>
      {unpriced > 0 && <p className="info-banner">{unpriced} delivered {unpriced === 1 ? "delivery has" : "deliveries have"} no driver pay set yet, so {unpriced === 1 ? "it is" : "they are"} left out of the totals.</p>}
      <Tabs label="Delivery margin views" value={view} onChange={v => { setView(v); setMore(1); }} tabs={[{ id: "driver", label: "By driver", icon: <UserRound /> }, { id: "delivery", label: "Each delivery", icon: <Receipt /> }]} />
      <ErrorNote text={msg} />
      {view === "driver" ? (
        <DataTable headers={["Driver", "Deliveries", "Customers paid", "Driver earned", "TradeLink keeps"]} isEmpty={!drivers.length} empty={loading ? "Loading…" : "No delivered deliveries in this period yet."}>
          {drivers.map(g => <tr key={g.key}><td><b>{g.name}</b></td><td>{g.n}</td><td>{etb(g.charged)}</td><td>{etb(g.paid)}</td><td><b>{etb(g.kept)}</b></td></tr>)}
        </DataTable>
      ) : (
        <>
          <DataTable headers={["Date", "Order", "Driver", "Customer paid", "Driver earned", "TradeLink keeps"]} isEmpty={!rows.length} empty={loading ? "Loading…" : "No delivered deliveries in this period yet."}>
            {rows.slice(0, 100 * more).map(r => <tr key={r.delivery_id}><td>{new Date(r.delivered_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</td><td>{r.order_number ?? "—"}</td><td>{r.driver_name ?? "—"}</td><td>{etb(Number(r.fee_charged))}</td><td>{r.driver_fee == null ? "Not set" : etb(Number(r.driver_fee))}</td><td><b>{r.driver_fee == null ? "—" : etb(Number(r.fee_charged) - Number(r.driver_fee))}</b></td></tr>)}
          </DataTable>
          {rows.length > 100 * more && <button type="button" className="su-ico-btn" onClick={() => setMore(m => m + 1)}>Show more ({rows.length - 100 * more} left)</button>}
        </>
      )}
    </>
  );
}
