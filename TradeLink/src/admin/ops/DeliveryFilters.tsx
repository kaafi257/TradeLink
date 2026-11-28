import { AlertTriangle, Filter, X } from "lucide-react";
import { FAIL_KINDS } from "./FailedTools";

export type Filters = { status: string; driver: string; city: string; zone: string; reason: string; ready: string; date: string; from: string; to: string; attention: boolean };
export const NO_FILTERS: Filters = { status: "", driver: "", city: "", zone: "", reason: "", ready: "", date: "", from: "", to: "", attention: false };
export const isFiltered = (f: Filters) => !!(f.status || f.driver || f.city || f.zone || f.reason || f.ready || f.date || f.attention);

/** The start and end (as times) of the chosen date filter, or null for "any". A custom range includes the whole last day. */
export const dateRange = (f: Filters): [number | null, number | null] => {
  if (f.date !== "custom") return [dateFrom(f.date), null];
  const a = f.from ? new Date(`${f.from}T00:00:00`).getTime() : null;
  const b = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : null;
  return [a, b];
};

/** The day a date filter starts (local time). */
export const dateFrom = (key: string): number | null => {
  const d = new Date();
  if (key === "today") { d.setHours(0, 0, 0, 0); return d.getTime(); }
  if (key === "7") return Date.now() - 7 * 864e5;
  if (key === "30") return Date.now() - 30 * 864e5;
  return null;
};

/** Compact filter bar for the delivery list. City and "needs attention" appear for owner and manager only. */
export default function DeliveryFilters({ value, onChange, drivers, cities, zones, showReady, showBoss, attentionCount, shown, total }: {
  value: Filters; onChange: (f: Filters) => void; drivers: { id: string; name: string }[]; cities: { id: string; name: string }[]; zones: string[]; showReady: boolean;
  showBoss: boolean; attentionCount: number; shown: number; total: number;
}) {
  const set = (p: Partial<Filters>) => onChange({ ...value, ...p });
  return (
    <div className="dlf" role="search" aria-label="Filter deliveries">
      <Filter size={16} aria-hidden="true" style={{ color: "#5a6f8f" }} />
      <select aria-label="Status" value={value.status} onChange={e => set({ status: e.target.value })}>
        <option value="">All statuses</option><option value="pending">Pending</option><option value="assigned">Assigned</option><option value="in_transit">In transit</option><option value="delivered">Delivered</option><option value="failed">Failed</option>
      </select>
      <select aria-label="Driver" value={value.driver} onChange={e => set({ driver: e.target.value })}>
        <option value="">All drivers</option>{drivers.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
      </select>
      {showBoss && cities.length > 0 && (
        <select aria-label="City" value={value.city} onChange={e => set({ city: e.target.value })}>
          <option value="">All cities</option>{cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      )}
      {showBoss && zones.length > 0 && (
        <select aria-label="Area" value={value.zone} onChange={e => set({ zone: e.target.value })}>
          <option value="">All areas</option>{zones.map(z => <option key={z} value={z}>{z}</option>)}
        </select>
      )}
      {(value.status === "failed" || value.status === "") && (
        <select aria-label="Failure reason" value={value.reason} onChange={e => set({ reason: e.target.value, ...(e.target.value && !value.status ? { status: "failed" } : {}) })}>
          <option value="">Any reason</option>{FAIL_KINDS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      )}
      {showReady && (
        <select aria-label="Supplier ready" value={value.ready} onChange={e => set({ ready: e.target.value })}>
          <option value="">Ready: any</option><option value="yes">Ready at supplier</option><option value="no">Not ready yet</option>
        </select>
      )}
      <select aria-label="Date" value={value.date} onChange={e => set({ date: e.target.value })}>
        <option value="">Any date</option><option value="today">Today</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="custom">Pick dates…</option>
      </select>
      {value.date === "custom" && <>
        <input type="date" aria-label="From date" value={value.from} max={value.to || undefined} onChange={e => set({ from: e.target.value })} />
        <input type="date" aria-label="To date" value={value.to} min={value.from || undefined} onChange={e => set({ to: e.target.value })} />
      </>}
      {showBoss && (
        <button type="button" className={`ops-pill ${value.attention ? "on" : ""}`} aria-pressed={value.attention} onClick={() => set({ attention: !value.attention })}>
          <AlertTriangle size={15} /> Needs attention{attentionCount ? <em>{attentionCount}</em> : null}
        </button>
      )}
      {isFiltered(value) && <button type="button" className="dlf-clear" onClick={() => onChange(NO_FILTERS)}><X size={13} /> Clear</button>}
      <span className="dlf-count" aria-live="polite">{shown === total ? `${total} deliver${total === 1 ? "y" : "ies"}` : `${shown} of ${total}`}</span>
    </div>
  );
}
