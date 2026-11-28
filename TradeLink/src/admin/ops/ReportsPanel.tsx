import { useState } from "react";
import { Download } from "lucide-react";
import { callRpc, ErrorNote, useLoad } from "../suite";
import { exportCSV } from "../reports/exporters";
import type { City } from "./cities";
import { failLabel } from "./FailedTools";

type Report = {
  from: string; to: string;
  totals: { delivered: number; failed: number; open: number; failRate: number | null; avgMinutes: number | null; late: number };
  money: { feesCollected: number; driverPayEarned: number; unpriced: number; payoutsPaid: number; cashHolding: number; cashReceived: number; cashDifference: number };
  byCity: { name: string; delivered: number; failed: number }[];
  byDriver: { name: string; delivered: number; failed: number; avgMinutes: number | null; earned: number }[];
  byReason: { kind: string; count: number }[];
  byDay: { day: string; delivered: number; failed: number }[];
};
const etb = (n: number) => `${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB`;
const iso = (d: Date) => d.toLocaleDateString("en-CA");
const mins = (m: number | null) => (m == null ? "—" : m >= 90 ? `${(m / 60).toFixed(1)} h` : `${m} min`);

/** Delivery performance and money for a period: how many were delivered or failed, how fast, why they failed, and what it cost and earned. */
export default function ReportsPanel({ cities }: { cities: City[] }) {
  const [from, setFrom] = useState(() => iso(new Date(Date.now() - 29 * 864e5)));
  const [to, setTo] = useState(() => iso(new Date()));
  const [city, setCity] = useState("");
  const r = useLoad(() => callRpc<Report>("ops_delivery_report", { p_from: from, p_to: to, p_city: city || null }), [from, to, city]);
  const d = r.data;
  const stat = (label: string, value: string, tone = "") => <div className={`ops-stat ${tone}`}><span>{label}</span><b>{value}</b></div>;
  const csv = () => {
    if (!d) return;
    exportCSV(`delivery_report_${from}_${to}`, [{ key: "section", label: "Section" }, { key: "name", label: "Name" }, { key: "delivered", label: "Delivered" }, { key: "failed", label: "Failed" }, { key: "avg", label: "Average time (min)" }, { key: "earned", label: "Driver pay earned (ETB)" }],
      [
        ...d.byCity.map(x => ({ section: "City", name: x.name, delivered: x.delivered, failed: x.failed })),
        ...d.byDriver.map(x => ({ section: "Driver", name: x.name, delivered: x.delivered, failed: x.failed, avg: x.avgMinutes ?? "", earned: x.earned })),
        ...d.byReason.map(x => ({ section: "Failure reason", name: failLabel(x.kind) || x.kind, failed: x.count })),
        ...d.byDay.map(x => ({ section: "Day", name: x.day, delivered: x.delivered, failed: x.failed })),
      ]);
  };
  return (
    <section className="cty" aria-label="Delivery reports">
      <ErrorNote text={r.error} />
      <div className="prc-range">
        <label>From<input type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
        <label>To<input type="date" value={to} min={from} onChange={e => setTo(e.target.value)} /></label>
        {cities.length > 0 && <label>City<select value={city} onChange={e => setCity(e.target.value)}><option value="">All cities</option>{cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
        <button type="button" className="ops-pill" disabled={!d} onClick={csv}><Download size={14} /> Download CSV</button>
      </div>
      {d && <>
        <div className="ops-stats">
          {stat("Delivered", String(d.totals.delivered))}
          {stat("Failed", String(d.totals.failed), d.totals.failed ? "bad" : "")}
          {stat("Failure rate", d.totals.failRate == null ? "—" : `${d.totals.failRate}%`)}
          {stat("Average time", mins(d.totals.avgMinutes))}
          {stat("Late", String(d.totals.late), d.totals.late ? "warn" : "")}
          {stat("Open now", String(d.totals.open))}
        </div>
        <div className="ops-stats">
          {stat("Delivery fees", etb(d.money.feesCollected))}
          {stat("Driver pay earned", etb(d.money.driverPayEarned))}
          {stat("Paid to drivers", etb(d.money.payoutsPaid))}
          {stat("Cash with drivers now", etb(d.money.cashHolding))}
          {stat("Cash received", etb(d.money.cashReceived))}
          {stat("Cash difference", etb(d.money.cashDifference), d.money.cashDifference ? "bad" : "")}
        </div>
        {d.money.unpriced > 0 && <p className="ops-empty warn">{d.money.unpriced} delivered job{d.money.unpriced > 1 ? "s have" : " has"} no driver pay set, so it is not in the earned total.</p>}
        {d.totals.delivered + d.totals.failed === 0 && <p className="ops-empty">No delivered or failed deliveries in this period.</p>}
        {d.byDriver.length > 0 && <article className="cty-card"><header><b>By driver</b></header>
          {d.byDriver.map(x => <div key={x.name} className="rep-row"><span>{x.name}</span><span>{x.delivered} delivered</span><span>{x.failed} failed</span><span>{mins(x.avgMinutes)}</span><b>{etb(x.earned)}</b></div>)}</article>}
        {d.byCity.length > 0 && <article className="cty-card"><header><b>By city</b></header>
          {d.byCity.map(x => <div key={x.name} className="rep-row"><span>{x.name}</span><span>{x.delivered} delivered</span><span>{x.failed} failed</span></div>)}</article>}
        {d.byReason.length > 0 && <article className="cty-card"><header><b>Why deliveries failed</b></header>
          {d.byReason.map(x => <div key={x.kind} className="rep-row"><span>{failLabel(x.kind) || "Other"}</span><b>{x.count}</b></div>)}</article>}
        <p className="ops-empty">Cash held and cash received are for the whole business, not filtered by city. Times are Addis Ababa time. Not-yet-priced jobs are excluded from pay totals.</p>
      </>}
    </section>
  );
}
