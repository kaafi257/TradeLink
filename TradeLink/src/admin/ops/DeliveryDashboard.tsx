import { useMemo } from "react";
import { callRpc, useLoad } from "../suite";
import { useAdmin } from "../AdminData";
import { AGENT_LABEL, effectiveStatus, isLate, isOpen, useOpsData } from "./ops";
import { ATTENTION, type ListExtras } from "./cities";
import { failLabel } from "./FailedTools";
import type { Filters } from "./DeliveryFilters";
import "./dashboard.css";

type Report = {
  totals: { delivered: number; failed: number; open: number; failRate: number | null; avgMinutes: number | null; late: number };
  money: { feesCollected: number; payoutsPaid: number; cashHolding: number };
  byDriver: { name: string; delivered: number; failed: number }[];
  byReason: { kind: string; count: number }[];
  byDay: { day: string; delivered: number; failed: number }[];
};
export type DashTab = "list" | "map" | "ops" | "drivers";
const iso = (d: Date) => d.toLocaleDateString("en-CA");
const etb = (n: number) => `${Math.round(Number(n)).toLocaleString()} ETB`;
const mins = (m: number | null) => (m == null ? "—" : m >= 90 ? `${(m / 60).toFixed(1)} h` : `${m} min`);

/** Delivery dashboard for the admin and the Delivery manager. Everything comes from the database: live jobs and drivers, today's and the last 7 days' report. */
export default function DeliveryDashboard({ onOpen }: { onOpen: (tab: DashTab, preset?: Partial<Filters>) => void }) {
  const { deliveries } = useAdmin();
  const { snapshot, unpinned, now } = useOpsData();
  const today = iso(new Date());
  const week = iso(new Date(Date.now() - 6 * 864e5));
  const day = useLoad(() => callRpc<Report>("ops_delivery_report", { p_from: today, p_to: today, p_city: null }).catch(() => null), [today, deliveries.length]);
  const wk = useLoad(() => callRpc<Report>("ops_delivery_report", { p_from: week, p_to: today, p_city: null }).catch(() => null), [week, today, deliveries.length]);
  const extras = useLoad(() => callRpc<ListExtras>("ops_delivery_list").catch(() => null), [deliveries.length]);

  const open = useMemo(() => snapshot.jobs.filter(isOpen), [snapshot.jobs]);
  const need = open.filter(j => j.status === "waiting").length;
  const coming = open.filter(j => j.status === "assigned").length;
  const onWay = open.filter(j => j.status === "picked_up").length;
  const late = open.filter(j => isLate(j, now)).length;
  const td = day.data?.totals;

  const attention = useMemo(() => {
    const byId = new Map(deliveries.map(d => [d.id, d]));
    return (extras.data?.rows ?? []).filter(r => r.attention.length > 0).map(r => ({ r, d: byId.get(r.id) })).filter(x => x.d && ["pending", "assigned", "in_transit", "failed"].includes(x.d.status));
  }, [extras.data, deliveries]);

  const groups = useMemo(() => { const m = new Map<string, number>(); attention.forEach(({ r }) => r.attention.forEach(k => m.set(k, (m.get(k) ?? 0) + 1))); return [...m.entries()].sort((a, b) => b[1] - a[1]); }, [attention]);

  const drivers = useMemo(() => [...snapshot.agents].sort((a, b) => Number(effectiveStatus(a, now) === "offline") - Number(effectiveStatus(b, now) === "offline") || a.name.localeCompare(b.name)), [snapshot.agents, now]);
  const online = drivers.filter(a => effectiveStatus(a, now) !== "offline").length;
  const jobRef = (id: string | null) => (id ? snapshot.jobs.find(j => j.id === id)?.ref : undefined);

  const days = useMemo(() => {
    const map = new Map((wk.data?.byDay ?? []).map(x => [String(x.day).slice(0, 10), x]));
    return Array.from({ length: 7 }, (_, i) => { const k = iso(new Date(Date.now() - (6 - i) * 864e5)); const v = map.get(k); return { k, label: new Date(`${k}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" }), delivered: v?.delivered ?? 0, failed: v?.failed ?? 0 }; });
  }, [wk.data]);
  const peak = Math.max(1, ...days.map(x => x.delivered + x.failed));
  const w = wk.data;
  const onTime = w && w.totals.delivered > 0 ? Math.round(100 * (w.totals.delivered - w.totals.late) / w.totals.delivered) : null;

  const card = (label: string, n: number | string, tone: string, go: () => void) => (
    <button type="button" className={`dd-card ${tone}`} onClick={go}><b>{n}</b><span>{label}</span></button>
  );

  return (
    <div className="dd">
      <section aria-label="Today at a glance" className="dd-cards">
        {card("Need a driver", need, need ? "warn" : "", () => onOpen("list", { status: "pending" }))}
        {card("Driver coming", coming, "", () => onOpen("list", { status: "assigned" }))}
        {card("On the way", onWay, "", () => onOpen("list", { status: "in_transit" }))}
        {card("Delivered today", td ? td.delivered : "—", "good", () => onOpen("list", { status: "delivered" }))}
        {card("Failed today", td ? td.failed : "—", td && td.failed ? "bad" : "", () => onOpen("list", { status: "failed" }))}
        {card("Late", late, late ? "bad" : "", () => onOpen("list", { attention: true }))}
      </section>

      <div className="dd-grid">
        <section className="dd-panel" aria-label="Needs attention">
          <header><h3>Needs attention</h3><span>{attention.length + (unpinned.length && !extras.data ? unpinned.length : 0) || ""}</span></header>
          {attention.length === 0 && <p className="dd-empty">{extras.data ? "Nothing needs attention." : "Attention alerts appear once the delivery migrations are run."}</p>}
          {groups.length > 0 && (
            <ul className="dd-groups" aria-label="Problems by kind">
              {groups.map(([k, n]) => <li key={k}><button type="button" onClick={() => onOpen("list", { attention: true })}><b>{ATTENTION[k] ?? k}</b><span>{n}</span></button></li>)}
            </ul>
          )}
          <ul>
            {attention.slice(0, 3).map(({ r, d }) => (
              <li key={r.id}>
                <div><b>{d!.orders?.order_number ?? "Delivery"}</b><small>{d!.orders?.customer_name}{d!.orders?.delivery_location ? `, ${d!.orders.delivery_location}` : ""}</small></div>
                <em>{r.attention.map(k => ATTENTION[k] ?? k).join(" · ")}</em>
              </li>
            ))}
          </ul>
          {attention.length > 0 && <button type="button" className="dd-link" onClick={() => onOpen("list", { attention: true })}>{attention.length > 3 ? `View all ${attention.length}` : "Open list"}</button>}
        </section>

        <section className="dd-panel" aria-label="Drivers">
          <header><h3>Drivers</h3><span>{online} online</span></header>
          {drivers.length === 0 && <p className="dd-empty">No drivers yet.</p>}
          <ul>
            {drivers.slice(0, 6).map(a => {
              const st = effectiveStatus(a, now);
              return (
                <li key={a.id}>
                  <div><b>{a.name}</b><small>{jobRef(a.jobId) ? `Order ${jobRef(a.jobId)}` : a.vehicle}</small></div>
                  <em className={`st-${st}`}><i />{AGENT_LABEL[st]}</em>
                </li>
              );
            })}
          </ul>
          <button type="button" className="dd-link" onClick={() => onOpen("drivers")}>All drivers</button>
        </section>
      </div>

      <section className="dd-panel" aria-label="Last 7 days">
        <header><h3>Last 7 days</h3><span>{w ? `${w.totals.delivered} delivered` : ""}</span></header>
        <div className="dd-chart" role="img" aria-label="Deliveries per day for the last 7 days">
          {days.map(x => (
            <div key={x.k} className="dd-col" title={`${x.label}: ${x.delivered} delivered, ${x.failed} failed`}>
              <div className="dd-bars"><i className="ok" style={{ height: `${(100 * x.delivered) / peak}%` }} /><i className="no" style={{ height: `${(100 * x.failed) / peak}%` }} /></div>
              <small>{x.label}</small>
            </div>
          ))}
        </div>
        <div className="dd-kpis">
          <div><b>{onTime == null ? "—" : `${onTime}%`}</b><span>On time</span></div>
          <div><b>{w ? mins(w.totals.avgMinutes) : "—"}</b><span>Average time</span></div>
          <div><b>{w?.totals.failRate == null ? "—" : `${w.totals.failRate}%`}</b><span>Failed</span></div>
          <div><b>{w ? etb(w.money.feesCollected) : "—"}</b><span>Delivery fees</span></div>
          <div><b>{w ? etb(w.money.cashHolding) : "—"}</b><span>Cash with drivers</span></div>
        </div>
        {w && w.byReason.length > 0 && <p className="dd-note">Why deliveries failed: {w.byReason.slice(0, 3).map(x => `${failLabel(x.kind) || x.kind} (${x.count})`).join(", ")}</p>}
        {day.data && day.data.byDriver.filter(x => x.delivered > 0).length > 0 && <p className="dd-note">Top today: {day.data.byDriver.filter(x => x.delivered > 0).slice(0, 3).map(x => `${x.name} (${x.delivered})`).join(", ")}</p>}
      </section>
    </div>
  );
}
