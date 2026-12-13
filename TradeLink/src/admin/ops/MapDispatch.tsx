import { useMemo, useState, type ReactNode } from "react";
import { Clock, Search, Truck, X, Zap } from "lucide-react";
import { Modal, callRpc, useAction, useLoad } from "../suite";
import { byAvailability, type Candidates, assignable } from "./cities";
import { effectiveStatus, type Agent, type Job } from "./ops";
import { isOrderJob, ORDER_PREFIX, type Suggestion } from "./dispatch";

/** The nearest free drivers for the selected shipment, each with a one-tap Assign. */
export function SuggestPanel({ job, items, profiles, onDone, onMore }: { job: Job; items: Suggestion[]; profiles: Record<string, string>; onDone: () => void; onMore: () => void }) {
  const { busy, run } = useAction();
  const give = (a: Agent) => {
    const who = profiles[a.id];
    if (!who) { onMore(); return; }
    const call = isOrderJob(job.id)
      ? () => callRpc("assign_delivery", { p_order: job.id.slice(ORDER_PREFIX.length), p_assignee: who, p_scheduled: null, p_notes: "" })
      : () => callRpc("ops_reassign_delivery", { p_delivery: job.id, p_assignee: who, p_scheduled: null, p_notes: "" });
    void run(call, `Given to ${a.name}.`).then(ok => { if (ok) onDone(); });
  };
  return (
    <div className="mdp-sug" aria-label="Nearest free drivers">
      <h4><Zap size={14} /> Nearest free drivers <small>to {job.supplier.name}</small></h4>
      {items.length === 0 && <p className="mdp-none">No free driver with a live location right now.</p>}
      {items.map((s, i) => (
        <div key={s.agent.id} className="mdp-row">
          <span className="mdp-n">{i + 1}</span>
          <span className="mdp-t"><b>{s.agent.name}</b><small>{s.km.toFixed(1)} km away · {s.agent.vehicle}</small></span>
          <button type="button" className="mdp-go" disabled={busy} onClick={() => give(s.agent)}>{profiles[s.agent.id] ? "Assign" : "Choose"}</button>
        </div>
      ))}
      <button type="button" className="mdp-more" onClick={onMore}>Choose another driver</button>
    </div>
  );
}

/** Picks a driver for an order that has no delivery yet (same list as the Orders screen, city rule applied by the server). */
export function AssignOrderModal({ job, onClose, onDone }: { job: Job; onClose: () => void; onDone: () => void }) {
  const orderId = job.id.slice(ORDER_PREFIX.length);
  const { busy, run } = useAction();
  const [who, setWho] = useState("");
  const [notes, setNotes] = useState("");
  const cands = useLoad(() => callRpc<Candidates>("ops_assign_candidates", { p_order: orderId }), [orderId]);
  const rows = [...assignable(cands.data?.drivers ?? [])].sort(byAvailability);
  return (
    <Modal title={job.ref} kicker="ASSIGN DRIVER" onClose={onClose}>
      <div className="su-form">
        {cands.data?.cityName && <p className="asg-note"><span>Drivers who serve <b>{cands.data.cityName}</b>.</span></p>}
        <div className="asg-list" role="radiogroup" aria-label="Driver">
          {rows.map(c => (
            <button key={c.profileId} type="button" role="radio" aria-checked={who === c.profileId} className={`asg-row ${who === c.profileId ? "on" : ""}`} onClick={() => setWho(c.profileId)}>
              <Truck size={18} aria-hidden="true" />
              <span className="grow"><b>{c.name}</b><small>{c.role !== "delivery" ? "Office staff" : <><i className={`drs-dot ${c.online ? "on" : ""}`} /> {c.online ? "Online" : "Offline"} · {c.openJobs} open job{c.openJobs === 1 ? "" : "s"}</>}</small></span>
            </button>
          ))}
        </div>
        {!rows.length && !cands.loading && <p className="form-error" role="alert">No driver is available for this city.</p>}
        <label>Notes<textarea rows={2} maxLength={500} value={notes} onChange={e => setNotes(e.target.value)} /></label>
        <button type="button" className="btn green" disabled={busy || !who} onClick={() => void run(() => callRpc("assign_delivery", { p_order: orderId, p_assignee: who, p_scheduled: null, p_notes: notes }), "Delivery assigned.").then(ok => { if (ok) onDone(); })}>{busy ? "Saving…" : "Assign"}</button>
      </div>
    </Modal>
  );
}

export type Filters = { stage: "all" | "waiting" | "assigned" | "picked_up" | "late"; driver: string };
export const NO_FILTER: Filters = { stage: "all", driver: "" };
export const filtersOn = (f: Filters) => f.stage !== "all" || !!f.driver;

type Hit = { key: string; title: string; sub: string; lat: number; lng: number; pick: { kind: "agent" | "job"; id: string } };

/** Search by order number, customer, supplier, driver or area; filter by stage and driver. */
export function MapSearch({ agents, jobs, filters, onFilters, onPick, now, extra }: { extra?: ReactNode; agents: Agent[]; jobs: Job[]; filters: Filters; onFilters: (f: Filters) => void; onPick: (h: { kind: "agent" | "job"; id: string; lat: number; lng: number }) => void; now: number }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const hits = useMemo<Hit[]>(() => {
    const t = q.trim().toLowerCase(); if (t.length < 2) return [];
    const out: Hit[] = [];
    for (const j of jobs) {
      if ([j.ref, j.customer.name, j.customer.area, j.supplier.name].some(x => x?.toLowerCase().includes(t)))
        out.push({ key: "j" + j.id, title: `${j.ref} · ${j.customer.name}`, sub: `${j.supplier.name} → ${j.customer.area || "customer"}`, lat: j.customer.lat, lng: j.customer.lng, pick: { kind: "job", id: j.id } });
    }
    for (const a of agents) {
      if (a.lat != null && a.lng != null && [a.name, a.phone ?? "", a.vehicle].some(x => x.toLowerCase().includes(t)))
        out.push({ key: "a" + a.id, title: a.name, sub: `Driver · ${effectiveStatus(a, now) === "free" ? "free" : effectiveStatus(a, now).replace("_", " ")}`, lat: a.lat, lng: a.lng, pick: { kind: "agent", id: a.id } });
    }
    return out.slice(0, 8);
  }, [q, jobs, agents, now]);
  const stages: [Filters["stage"], string][] = [["all", "All"], ["waiting", "Needs a driver"], ["assigned", "Driver coming"], ["picked_up", "On the way"], ["late", "Late"]];
  return (
    <div className="mdp-bar">
      <div className="mdp-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={q} placeholder="Find order, customer, supplier or driver" aria-label="Search the map" onFocus={() => setOpen(true)} onChange={e => { setQ(e.target.value); setOpen(true); }} />
        {q && <button type="button" aria-label="Clear search" onClick={() => { setQ(""); setOpen(false); }}><X size={14} /></button>}
        {open && hits.length > 0 && (
          <ul className="mdp-hits" role="listbox">
            {hits.map(h => (
              <li key={h.key}><button type="button" role="option" aria-selected="false" onClick={() => { onPick({ ...h.pick, lat: h.lat, lng: h.lng }); setOpen(false); }}><b>{h.title}</b><small>{h.sub}</small></button></li>
            ))}
          </ul>
        )}
        {open && q.trim().length >= 2 && hits.length === 0 && <div className="mdp-hits mdp-nohit">Nothing found</div>}
      </div>
      <div className="mdp-chips" role="group" aria-label="Show shipments">
        {stages.map(([k, l]) => <button key={k} type="button" className={filters.stage === k ? "on" : ""} aria-pressed={filters.stage === k} onClick={() => onFilters({ ...filters, stage: k })}>{k === "late" && <Clock size={12} />}{l}</button>)}
      </div>
      <select value={filters.driver} aria-label="Driver" onChange={e => onFilters({ ...filters, driver: e.target.value })}>
        <option value="">All drivers</option>
        {agents.filter(a => a.status !== "offline").map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>
      {(filters.stage !== "all" || filters.driver) && <button type="button" className="mdp-reset" onClick={() => onFilters(NO_FILTER)}>Clear</button>}
      {extra}
    </div>
  );
}

/** Cancels every late or driverless order that has not been picked up yet, after the manager reviews the list. The server still checks each one. */
export function BulkCancelModal({ jobs, skipped, orderOf, onClose, onDone }: { jobs: Job[]; skipped: number; orderOf: (j: Job) => string | null; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(jobs.map(j => j.id)));
  const [why, setWhy] = useState("");
  const [sure, setSure] = useState(false);
  const [report, setReport] = useState<string[] | null>(null);
  const chosen = jobs.filter(j => picked.has(j.id));
  const go = () => void run(async () => {
    const bad: string[] = [];
    for (const j of chosen) {
      const order = orderOf(j);
      try {
        // Newest path (migration 0078) cancels any open order, even one already picked up. Older databases fall back to the earlier rules.
        if (order) {
          try { await callRpc("ops_force_cancel", { p_order: order, p_reason: why.trim() }); continue; }
          catch (e) { if (!/ops_force_cancel|schema cache|does not exist|could not find/i.test((e as { message?: string })?.message ?? "")) throw e; }
        }
        if (isOrderJob(j.id)) await callRpc("cancel_order", { p_order: j.id.slice(ORDER_PREFIX.length) });
        else await callRpc("ops_cancel_delivery", { p_delivery: j.id, p_reason: why.trim() });
      } catch (e) { bad.push(`${j.ref}: ${(e as { message?: string })?.message ?? "could not cancel"}`); }
    }
    setReport(bad);
    if (!bad.length) onDone();
  }, undefined);
  return (
    <Modal title={`Cancel ${chosen.length} order${chosen.length === 1 ? "" : "s"}`} kicker="CANCEL LATE AND NO-DRIVER ORDERS" onClose={report && report.length ? onDone : onClose}>
      <div className="su-form">
        <div className="asg-list" role="group" aria-label="Orders to cancel">
          {jobs.map(j => (
            <label key={j.id} className="asg-row" style={{ cursor: "pointer" }}>
              <input type="checkbox" checked={picked.has(j.id)} onChange={() => setPicked(p => { const n = new Set(p); if (n.has(j.id)) n.delete(j.id); else n.add(j.id); return n; })} />
              <span className="grow"><b>{j.ref} · {j.customer.name}</b><small>{j.status === "waiting" ? "Needs a driver" : j.status === "picked_up" ? "Already picked up, late" : "Driver assigned, late"} · {j.supplier.name}</small></span>
            </label>
          ))}
        </div>
        {skipped > 0 && <p className="co-note">{skipped} order{skipped === 1 ? "" : "s"} not shown cannot be cancelled here.</p>}
        <label>Why are they cancelled?<textarea rows={2} maxLength={300} value={why} onChange={e => setWhy(e.target.value)} /></label>
        <label style={{ display: "flex", gap: 8, alignItems: "center" }}><input type="checkbox" checked={sure} onChange={e => setSure(e.target.checked)} /> I understand this cannot be undone. Refunds and stock are handled separately.</label>
        {(!sure || why.trim().length < 5) && <p className="co-note">To cancel: write a reason (5 or more characters) and tick the box above the button.</p>}
        {report && report.length > 0 && <div className="form-error" role="alert">{report.map(r => <div key={r}>{r}</div>)}</div>}
        <button type="button" className="btn red" disabled={busy || !sure || why.trim().length < 5 || chosen.length === 0} onClick={go}>{busy ? "Cancelling…" : `Cancel ${chosen.length} order${chosen.length === 1 ? "" : "s"}`}</button>
      </div>
    </Modal>
  );
}
