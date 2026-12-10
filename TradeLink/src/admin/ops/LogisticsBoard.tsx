import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Ban, CheckCircle2, Clock, MapPinOff, PackageOpen, Route, Truck, UserPlus, WifiOff } from "lucide-react";
import {
  JOB_LABEL, effectiveStatus, isLate, isOpen, km, lastSeenText, minutesSince, waitingMinutes,
  type Agent, type Job, type StopMap, type Unpinned,
} from "./ops";
import { AgentTag, JobTag } from "./parts";
import type { Selection } from "./OpsMap";
import { dwellText, isOrderJob, type Dwell } from "./dispatch";
import "./logisticsBoard.css";

type Filter = "all" | "late" | "soon" | "waiting" | "paused" | "offline" | "nopin" | "dwell";
const SHIP_FILTERS: Filter[] = ["late", "soon", "waiting", "nopin"];

/** Where the driver is heading next, from the saved stop order, or the plain supplier / customer pin. */
function nextTarget(j: Job | undefined, stops: StopMap) {
  if (!j) return null;
  const list = stops[j.id] ?? [];
  const pending = list.filter(s => s.status === "pending" && s.lat != null && s.lng != null);
  if (pending.length) { const s = pending[0]; return { label: s.label, lat: s.lat as number, lng: s.lng as number, kind: s.kind }; }
  return j.status === "picked_up" ? { label: j.customer.name, lat: j.customer.lat, lng: j.customer.lng, kind: "dropoff" as const } : { label: j.supplier.name, lat: j.supplier.lat, lng: j.supplier.lng, kind: "pickup" as const };
}
const stopProgress = (j: Job | undefined, stops: StopMap) => {
  const list = (j && stops[j.id]) || [];
  const live = list.filter(s => s.status !== "skipped");
  return live.length ? `${live.filter(s => s.status === "done").length} of ${live.length} stops done` : j ? (j.status === "picked_up" ? "Picked up" : "Not picked up") : "";
};
const lateBy = (j: Job, now: number) => (j.promisedAt ? Math.max(0, Math.round((now - new Date(j.promisedAt).getTime()) / 60000)) : Math.max(0, waitingMinutes(j, now) - 30));
const dur = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim());

export default function LogisticsBoard({ agents, jobs, stops, unpinned, now, selection, onSelect, onAssign, onCancel, dwell = {}, soon = {} }: {
  agents: Agent[]; jobs: Job[]; stops: StopMap; unpinned: Unpinned[]; now: number; selection: Selection;
  dwell?: Record<string, Dwell>; soon?: Record<string, number>;
  onSelect: (s: Selection) => void; onAssign: (job: Job) => void; onCancel: (id: string) => void;
}) {
  const [mode, setMode] = useState<"fleet" | "ship">("fleet");
  const [filter, setFilter] = useState<Filter>("all");

  const open = useMemo(() => jobs.filter(isOpen), [jobs]);
  const late = open.filter(j => isLate(j, now));
  const waiting = open.filter(j => j.status === "waiting");
  const soonJobs = open.filter(j => !isLate(j, now) && soon[j.id]);
  const longStop = agents.filter(a => (dwell[a.id]?.minutes ?? 0) >= 15);
  const stuck = waiting.filter(j => waitingMinutes(j, now) >= 10);
  const onWay = open.filter(j => j.status === "picked_up");
  const jobOf = (a: Agent) => jobs.find(j => j.id === a.jobId) ?? open.find(j => j.agentId === a.id);
  const pausedWorking = agents.filter(a => effectiveStatus(a, now) === "paused" && (a.jobId || open.some(j => j.agentId === a.id)));
  const offlineWorking = agents.filter(a => a.status === "offline" && open.some(j => j.agentId === a.id));
  const live = agents.filter(a => a.status !== "offline");
  const working = live.filter(a => a.status === "delivering" || a.status === "to_pickup");
  const free = live.filter(a => effectiveStatus(a, now) === "free");

  const pick = (m: "fleet" | "ship", f: Filter) => { setMode(m); setFilter(cur => (cur === f ? "all" : f)); };
  const kpi = (label: string, n: number, icon: ReactNode, tone: string, onClick?: () => void, on = false) => (
    <button type="button" className={`lgx-kpi ${tone}${on ? " on" : ""}`} onClick={onClick} disabled={!onClick} aria-pressed={onClick ? on : undefined}>
      <span className="lgx-ki">{icon}</span><span><b>{n}</b><small>{label}</small></span>
    </button>
  );
  const exceptions = [
    { f: "late" as Filter, m: "ship" as const, n: late.length, text: "Late", icon: <Clock size={15} /> },
    { f: "soon" as Filter, m: "ship" as const, n: soonJobs.length, text: "Likely to be late", icon: <Clock size={15} /> },
    { f: "dwell" as Filter, m: "fleet" as const, n: longStop.length, text: "Driver at a stop 15+ min", icon: <Truck size={15} /> },
    { f: "waiting" as Filter, m: "ship" as const, n: stuck.length, text: "No driver for 10+ min", icon: <UserPlus size={15} /> },
    { f: "paused" as Filter, m: "fleet" as const, n: pausedWorking.length, text: "Driver location paused on a job", icon: <AlertTriangle size={15} /> },
    { f: "offline" as Filter, m: "fleet" as const, n: offlineWorking.length, text: "Driver offline with a job", icon: <WifiOff size={15} /> },
    { f: "nopin" as Filter, m: "ship" as const, n: unpinned.length, text: "No map pin", icon: <MapPinOff size={15} /> },
  ];
  const problems = exceptions.reduce((s, e) => s + e.n, 0);

  // Fleet rows: working first, then free, paused, offline.
  const rank = (a: Agent) => ({ delivering: 0, to_pickup: 1, free: 2, paused: 3, offline: 4 }[effectiveStatus(a, now)]);
  let fleet = [...agents].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  if (filter === "paused") fleet = pausedWorking;
  if (filter === "offline") fleet = offlineWorking;
  if (filter === "dwell") fleet = longStop;
  let ships = [...open].sort((a, b) => Number(isLate(b, now)) - Number(isLate(a, now)) || waitingMinutes(b, now) - waitingMinutes(a, now));
  if (filter === "late") ships = late;
  if (filter === "soon") ships = soonJobs;
  if (filter === "waiting") ships = stuck;
  const agentName = (id: string | null) => agents.find(a => a.id === id)?.name ?? "";
  const isSel = (kind: "agent" | "job", id: string) => selection?.kind === kind && selection.id === id;

  return (
    <section className="lgx" aria-label="Logistics overview">
      <div className="lgx-kpis">
        {kpi("Open shipments", open.length, <PackageOpen size={18} />, "", () => pick("ship", "all"), mode === "ship" && filter === "all")}
        {kpi("Need a driver", waiting.length, <UserPlus size={18} />, waiting.length ? "warn" : "", () => pick("ship", "waiting"), filter === "waiting")}
        {kpi("On the way", onWay.length, <Route size={18} />, "ok")}
        {kpi("Late", late.length, <Clock size={18} />, late.length ? "bad" : "", () => pick("ship", "late"), filter === "late")}
        {kpi("Drivers working", working.length, <Truck size={18} />, "")}
        {kpi("Drivers free", free.length, <CheckCircle2 size={18} />, "ok")}
      </div>

      <div className={`lgx-exc${problems ? "" : " clear"}`} role="group" aria-label="Exceptions">
        {problems === 0 && <span className="lgx-fine"><CheckCircle2 size={15} /> No exceptions. Everything is moving.</span>}
        {exceptions.filter(e => e.n > 0).map(e => (
          <button key={e.f} type="button" className={`lgx-chip${filter === e.f ? " on" : ""}`} aria-pressed={filter === e.f} onClick={() => pick(e.m, e.f)}>{e.icon}<b>{e.n}</b>{e.text}</button>))}
      </div>

      <div className="lgx-bar">
        <div className="lgx-seg" role="tablist" aria-label="Table view">
          <button type="button" role="tab" aria-selected={mode === "fleet"} className={mode === "fleet" ? "on" : ""} onClick={() => { setMode("fleet"); if (SHIP_FILTERS.includes(filter)) setFilter("all"); }}>Fleet <em>{agents.length}</em></button>
          <button type="button" role="tab" aria-selected={mode === "ship"} className={mode === "ship" ? "on" : ""} onClick={() => { setMode("ship"); if (filter === "paused" || filter === "offline" || filter === "dwell") setFilter("all"); }}>Shipments <em>{open.length}</em></button>
        </div>
        {filter !== "all" && <button type="button" className="lgx-clear" onClick={() => setFilter("all")}>Show all</button>}
      </div>

      {mode === "fleet" ? (
        <div className="lgx-table" role="table" aria-label="Fleet">
          <div className="lgx-head fleet" role="row"><span>Driver</span><span>Status</span><span>Current job</span><span>Next stop</span><span>Load</span><span>Seen</span></div>
          {fleet.map(a => {
            const j = jobOf(a); const t = nextTarget(j, stops);
            const away = t && a.lat != null && a.lng != null ? km(a.lat, a.lng, t.lat, t.lng) : null;
            const load = open.filter(x => x.agentId === a.id).length;
            return (
              <button type="button" role="row" key={a.id} className={`lgx-row fleet${isSel("agent", a.id) ? " sel" : ""}`} onClick={() => onSelect({ kind: "agent", id: a.id })}>
                <span className="c-main" data-l="Driver"><b>{a.name}</b><small>{a.vehicle}</small></span>
                <span data-l="Status"><AgentTag a={a} now={now} />{dwell[a.id] && <small className="lgx-dw">{dwellText(dwell[a.id])}</small>}</span>
                <span data-l="Current job">{j ? <><b>{j.ref}</b><small>{stopProgress(j, stops)}</small></> : <small>No job</small>}</span>
                <span data-l="Next stop">{t ? <><b>{t.label}</b><small>{t.kind === "dropoff" ? "Customer" : t.kind === "hub" ? "Hub" : "Pickup"}{away != null ? ` · about ${away.toFixed(1)} km` : ""}</small></> : <small>—</small>}</span>
                <span data-l="Load"><b>{load}</b><small>{load === 1 ? "open job" : "open jobs"}</small></span>
                <span data-l="Seen"><small>{lastSeenText(a.updatedAt, now)}</small></span>
              </button>);
          })}
          {fleet.length === 0 && <p className="lgx-empty">{filter === "all" ? "No drivers yet." : "Nothing here. All clear."}</p>}
        </div>
      ) : filter === "nopin" ? (
        <div className="lgx-table" role="table" aria-label="Shipments without a map pin">
          <div className="lgx-head pin" role="row"><span>Order</span><span>Customer</span><span>Area</span></div>
          {unpinned.map(u => <div role="row" key={u.id} className="lgx-row pin static"><span className="c-main" data-l="Order"><b>{u.ref}</b></span><span data-l="Customer">{u.customer}</span><span data-l="Area"><small>{u.area || "—"} · add pins in Deliveries</small></span></div>)}
          {unpinned.length === 0 && <p className="lgx-empty">Every shipment has pins.</p>}
        </div>
      ) : (
        <div className="lgx-table" role="table" aria-label="Shipments">
          <div className="lgx-head ship" role="row"><span>Order</span><span>Route</span><span>Driver</span><span>Stage</span><span>Time</span><span>Action</span></div>
          {ships.map(j => {
            const extra = (stops[j.id] ?? []).filter(s => s.kind === "pickup" && s.status !== "skipped").length;
            const l = isLate(j, now); const w = minutesSince(j.readyAt, now) ?? 0;
            return (
              <div role="row" key={j.id} className={`lgx-row ship${isSel("job", j.id) ? " sel" : ""}${l ? " late" : ""}`}>
                <button type="button" className="lgx-hit" aria-label={`Show ${j.ref} on the map`} onClick={() => onSelect({ kind: "job", id: j.id })} />
                <span className="c-main" data-l="Order"><b>{j.ref}</b><small>{j.items}</small></span>
                <span data-l="Route"><b>{j.supplier.name}{extra > 1 ? ` +${extra - 1}` : ""}</b><small>to {j.customer.name}{j.customer.area ? `, ${j.customer.area}` : ""}{j.distanceKm != null ? ` · about ${j.distanceKm.toFixed(1)} km` : ""}</small></span>
                <span data-l="Driver">{j.agentId ? <b>{agentName(j.agentId) || "Assigned"}</b> : <small>Nobody yet</small>}</span>
                <span data-l="Stage"><JobTag j={j} now={now} /></span>
                <span data-l="Time">{l ? <b className="bad">Late by {dur(lateBy(j, now))}</b> : soon[j.id] ? <b className="soon">May be {dur(soon[j.id])} late</b> : <small>{j.status === "waiting" ? `Waiting ${dur(w)}` : JOB_LABEL[j.status]}</small>}</span>
                <span className="lgx-act" data-l="Action">
                  {(j.status === "waiting" || j.status === "assigned") && <button type="button" className="lgx-b main" onClick={() => onAssign(j)}><UserPlus size={14} /> {j.agentId ? "Change driver" : "Assign"}</button>}
                  {(j.status === "waiting" || j.status === "assigned") && !isOrderJob(j.id) && <button type="button" className="lgx-b" onClick={() => onCancel(j.id)} aria-label={`Cancel ${j.ref}`}><Ban size={14} /></button>}
                </span>
              </div>);
          })}
          {ships.length === 0 && <p className="lgx-empty">{filter === "all" ? "No open shipments." : "Nothing here. All clear."}</p>}
        </div>
      )}
    </section>
  );
}
