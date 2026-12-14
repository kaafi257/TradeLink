import { useMemo, useState } from "react";
import { Check, Package, PackageCheck, Plus, Settings2, Truck, Users } from "lucide-react";
import { Form, Modal, callRpc, useAction, useLoad } from "../suite";
import "./courier.css";

type Status = "to_hand_over" | "collected" | "handed_over" | "in_transit" | "delivered";
type Pickup = { supplier: string; location: string | null; lat: number | null; lng: number | null; items: { name: string; qty: number; unit: string }[] };
type Perf = { name: string; orders: number; delivered: number; in_transit: number; avg_days: number; fees: number; cost: number };
type Row = { id: string; order_number: string; customer_name: string; phone: string; address: string; city: string | null; total_amount: number; amount_paid: number; status: string; courier_id: string | null; courier_name: string | null; courier_office?: string | null; driver_id?: string | null; driver_name?: string | null; tracking: string | null; courier_status: Status | null; note: string | null; paid: boolean; created_at: string; pickups?: Pickup[] };
type CityRow = { id: string; name: string; mode: "own" | "courier"; fee: number; note: string | null };
type Courier = { id: string; name: string; phone: string | null; note: string | null; active: boolean; cityIds?: string[]; office?: string | null; officeLat?: number | null; officeLng?: number | null };
type Driver = { id: string; name: string; role: string; runs: number };
/** Reads a position from a Google Maps link or from "lat, lng" typed or pasted by staff. */
const parsePos = (t: string): [number, number] | null => { const m = t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || t.match(/[?&](?:q|ll|query|destination)=(-?\d+\.\d+)(?:,|%2C)(-?\d+\.\d+)/) || t.match(/^\s*(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)\s*$/); return m ? [Number(m[1]), Number(m[2])] : null; };
const etb = (n: number) => `ETB ${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const LABEL: Record<Status, string> = { to_hand_over: "To collect", collected: "Ready to hand over", handed_over: "Handed over", in_transit: "In transit", delivered: "Delivered" };

/** Orders going to cities we serve with partner courier companies: hand over, track, close. Plus the setup for cities and couriers. */
export default function CourierTab() {
  const rows = useLoad(() => callRpc<Row[]>("ops_courier_orders"), []);
  const couriers = useLoad(() => callRpc<Courier[]>("ops_couriers").catch(() => [] as Courier[]), []);
  const [tab, setTab] = useState<"to_collect" | "collected" | "with" | "delivered" | "couriers">("to_collect");
  const [open, setOpen] = useState<Row | null>(null);
  const perf = useLoad(() => { const to = new Date(Date.now() + 864e5), from = new Date(Date.now() - 90 * 864e5); return callRpc<Perf[]>("report_courier_breakdown", { p_from: from.toISOString(), p_to: to.toISOString() }).catch(() => [] as Perf[]); }, []);
  const [setup, setSetup] = useState(false);
  const all = rows.data ?? [];
  const inTab = (r: Row, k: typeof tab) => k === "couriers" ? false : k === "to_collect" ? (r.courier_status ?? "to_hand_over") === "to_hand_over" : k === "collected" ? r.courier_status === "collected" : k === "delivered" ? r.courier_status === "delivered" : r.courier_status === "handed_over" || r.courier_status === "in_transit";
  const list = useMemo(() => all.filter(r => inTab(r, tab)), [all, tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = (k: typeof tab) => all.filter(r => inTab(r, k)).length;
  const reload = () => { rows.reload(); couriers.reload(); };
  return (
    <div className="cr">
      <header className="cr-head">
        <div><b>Courier delivery</b><small>Orders for cities served by partner courier companies. The courier fee is already in the order total.</small></div>
        <button type="button" className="btn outline" onClick={() => setSetup(true)}><Settings2 size={15} /> Cities and couriers</button>
      </header>
      <div className="cr-tabs" role="tablist">
        {([["to_collect", "To collect", <Package size={15} key="a" />], ["collected", "Ready to hand over", <Check size={15} key="d" />], ["with", "With courier", <Truck size={15} key="b" />], ["delivered", "Delivered", <PackageCheck size={15} key="c" />], ["couriers", "Couriers", <Users size={15} key="e" />]] as const).map(([k, l, ic]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{ic}{l}{k !== "couriers" && <i>{n(k)}</i>}</button>))}
      </div>
      {rows.error && <p className="cr-err" role="alert">{/could not find|does not exist/i.test(rows.error) ? "Courier delivery turns on after the latest database update (0097) is run." : rows.error}</p>}
      {tab === "couriers" && (
        <div className="cr-list">
          {(couriers.data ?? []).map(c => { const p = (perf.data ?? []).find(x => x.name === c.name); const margin = p ? Number(p.fees) - Number(p.cost) : 0; return (
            <div key={c.id} className="cr-co">
              <span className="cr-ic"><Truck size={18} /></span>
              <span className="cr-main"><b>{c.name} {!c.active && <em>(off)</em>}</b><small>{c.phone || "No phone"}{c.note ? ` · ${c.note}` : ""}</small>
                <small>{p ? `${p.orders} orders · ${p.delivered} delivered · ${p.in_transit} on the way${Number(p.avg_days) ? ` · ${p.avg_days} days avg` : ""}` : "No orders in the last 90 days"}</small></span>
              <span className="cr-end"><b>{p && Number(p.cost) ? etb(margin) : "—"}</b><small>{p && Number(p.cost) ? "kept after cost" : "last 90 days"}</small></span>
            </div>); })}
          {!(couriers.data ?? []).length && <p className="cr-empty">No couriers yet. Add one in “Cities and couriers”.</p>}
          <p className="cr-empty">Full courier numbers are in Reports → Couriers.</p>
        </div>)}
      {tab !== "couriers" && <div className="cr-list">
        {list.map(r => (
          <button key={r.id} type="button" className="cr-card" onClick={() => setOpen(r)}>
            <span className="cr-ic"><Truck size={18} /></span>
            <span className="cr-main"><b>{r.order_number} <em>{r.customer_name}</em></b><small>{r.city ?? "—"} · {r.address}</small>
              {r.driver_name && <small>Driver: {r.driver_name}</small>}
              {r.tracking && <small>{r.courier_name} · tracking {r.tracking}</small>}</span>
            <span className="cr-end"><b>{etb(r.total_amount)}</b><span className={`cr-pill ${r.paid ? "ok" : "wait"}`}>{r.paid ? LABEL[r.courier_status ?? "to_hand_over"] : "Awaiting payment"}</span></span>
          </button>))}
        {!list.length && !rows.error && <p className="cr-empty">{rows.loading ? "Loading…" : tab === "to_collect" ? "No courier orders waiting. Orders from courier cities appear here once they are placed; collect the goods from the supplier, then hand them to the courier." : "Nothing here."}</p>}
      </div>}
      {open && <HandOver row={open} couriers={(couriers.data ?? []).filter(c => c.active || c.id === open.courier_id)} onClose={() => setOpen(null)} onDone={() => { setOpen(null); reload(); }} />}
      {setup && <Setup onClose={() => setSetup(false)} onChanged={reload} />}
    </div>
  );
}

function HandOver({ row, couriers, onClose, onDone }: { row: Row; couriers: Courier[]; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const [courier, setCourier] = useState(row.courier_id ?? "");
  const [tracking, setTracking] = useState(row.tracking ?? "");
  const [note, setNote] = useState(row.note ?? "");
  const [cost, setCost] = useState("");
  const drivers = useLoad(() => callRpc<Driver[]>("ops_courier_drivers").catch(() => [] as Driver[]), []);
  const [driver, setDriver] = useState(row.driver_id ?? "");
  const cur = row.courier_status ?? "to_hand_over";
  const save = (st: Status, msg: string) => void run(() => callRpc("ops_courier_update", { p_order: row.id, p_courier: courier || null, p_tracking: tracking, p_status: st, p_note: note, ...(cost.trim() === "" ? {} : { p_cost: Number(cost) }) }), msg).then(ok => { if (ok) onDone(); });
  return (
    <Modal title={`${row.order_number} · ${etb(row.total_amount)}`} kicker="COURIER DELIVERY" onClose={onClose}>
      <div className="su-form cr-form">
        <p className="cr-to"><b>{row.customer_name}</b> · <a href={`tel:${row.phone.replace(/[^\d+]/g, "")}`}>{row.phone}</a><br />{row.city ? `${row.city}: ` : ""}{row.address}</p>
        {(row.pickups ?? []).length > 0 && (
          <div className="cr-pick" aria-label="Collect from">
            <b>Collect from</b>
            {(row.pickups ?? []).map(g => (
              <div key={g.supplier} className="cr-pg">
                <p><b>{g.supplier}</b>{g.location ? <small> · {g.location}</small> : null}{g.lat != null && g.lng != null ? <> <a href={`https://www.google.com/maps?q=${g.lat},${g.lng}`} target="_blank" rel="noopener noreferrer">Open map</a></> : null}</p>
                <ul>{g.items.map(i => <li key={i.name}>{Number(i.qty)} {i.unit} · {i.name}</li>)}</ul>
              </div>))}
          </div>)}
        {!row.paid && <p className="cr-warn">Not fully paid yet ({etb(row.amount_paid)} of {etb(row.total_amount)}). Verify the payment before handing it over.</p>}
        {cur === "to_hand_over" && (
          <div className="cr-drv">
            <label>Driver who will carry it to the courier office
              <select value={driver} onChange={e => setDriver(e.target.value)}><option value="">No driver yet</option>{(drivers.data ?? []).map(d => <option key={d.id} value={d.id}>{d.name}{d.runs ? ` · ${d.runs} courier run${d.runs > 1 ? "s" : ""}` : ""}</option>)}</select>
            </label>
            <button type="button" className="btn green" disabled={busy || (driver || "") === (row.driver_id ?? "") || (!!driver && (!courier || !row.paid))} onClick={() => void run(async () => { if (courier && courier !== row.courier_id) await callRpc("ops_courier_update", { p_order: row.id, p_courier: courier, p_tracking: tracking, p_status: cur, p_note: note }); await callRpc("ops_courier_assign", { p_order: row.id, p_driver: driver || null }); }, driver ? "Driver assigned. They will see it in their app." : "Driver removed.").then(ok => { if (ok) onDone(); })}>{driver ? (row.driver_id ? "Change driver" : "Assign driver") : "Remove driver"}</button>
            {driver && (!courier || !row.paid) && <small className="cr-hint">Choose the courier company and verify the full payment first.</small>}
          </div>)}
        {cur !== "to_hand_over" && row.driver_name && <p className="cr-to">Driver: <b>{row.driver_name}</b>{row.courier_office ? <><br />Courier office: {row.courier_office}</> : null}</p>}
        <label>Courier company
          <select value={courier} onChange={e => setCourier(e.target.value)}><option value="">Choose…</option>{couriers.map(c => <option key={c.id} value={c.id}>{c.name}{c.active ? "" : " (inactive)"}</option>)}</select>
        </label>
        {!couriers.length && <p className="cr-warn">Add a courier company first in “Cities and couriers”.</p>}
        <label>Tracking or waybill number<input value={tracking} maxLength={60} onChange={e => setTracking(e.target.value)} placeholder="Given by the courier" /></label>
        <label>What the courier charged you, ETB (optional)<input type="number" inputMode="decimal" min="0" step="0.01" value={cost} onChange={e => setCost(e.target.value)} placeholder="For your courier cost report" /></label>
        <label>Note (optional)<input value={note} maxLength={300} onChange={e => setNote(e.target.value)} /></label>
        <div className="cr-actions">
          {cur === "to_hand_over" && <button type="button" className="btn green" disabled={busy} onClick={() => save("collected", "Marked as collected.")}><Check size={15} /> Collected from supplier</button>}
          {cur === "collected" && <button type="button" className="btn green" disabled={busy || !courier || !row.paid} onClick={() => save("handed_over", "Handed to the courier.")}><Check size={15} /> Handed to courier</button>}
          {cur === "collected" && <button type="button" className="btn outline" disabled={busy} onClick={() => save("to_hand_over", "Moved back to To collect.")}>Not collected yet</button>}
          {cur === "handed_over" && <button type="button" className="btn green" disabled={busy} onClick={() => save("in_transit", "Marked in transit.")}>Mark in transit</button>}
          {(cur === "handed_over" || cur === "in_transit") && <button type="button" className="btn green" disabled={busy} onClick={() => save("delivered", "Marked delivered. The order is completed.")}><PackageCheck size={15} /> Delivered</button>}
          {(cur === "handed_over" || cur === "in_transit") && <button type="button" className="btn outline" disabled={busy || !courier} onClick={() => save(cur, "Saved.")}>Save changes</button>}
        </div>
      </div>
    </Modal>
  );
}

function Setup({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const cities = useLoad(() => callRpc<CityRow[]>("ops_cities_delivery").catch(() => [] as CityRow[]), []);
  const couriers = useLoad(() => callRpc<Courier[]>("ops_couriers").catch(() => [] as Courier[]), []);
  const { busy, run } = useAction();
  const [edit, setEdit] = useState<Record<string, { mode: "own" | "courier"; fee: string; note: string }>>({});
  const [nc, setNc] = useState({ name: "", phone: "", note: "" });
  const [off, setOff] = useState<Record<string, { addr: string; pin: string }>>({});
  const courierCities = (cities.data ?? []).filter(c => c.mode === "courier");
  // An empty list means "every courier city". Toggling one city off turns the list into the remaining ones.
  const toggleCity = (c: Courier, id: string, all: string[]) => { const cur = (c.cityIds ?? []).length ? c.cityIds! : all; const next = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id]; if (next.length === 0) return cur; return next.length === all.length ? [] : next; };
  const val = (c: CityRow) => edit[c.id] ?? { mode: c.mode, fee: String(c.fee ?? 0), note: c.note ?? "" };
  const set = (c: CityRow, p: Partial<{ mode: "own" | "courier"; fee: string; note: string }>) => setEdit(e => ({ ...e, [c.id]: { ...val(c), ...p } }));
  return (
    <Modal title="Cities and couriers" kicker="COURIER DELIVERY" onClose={onClose}>
      <div className="cr-setup">
        <h3>How each city is delivered</h3>
        <p className="cr-hint">“Own delivery” uses your drivers and the customer’s map pin. “Courier” asks the customer for an address and adds one courier fee to the order total.</p>
        {(cities.data ?? []).map(c => {
          const v = val(c);
          return (
            <div key={c.id} className="cr-city">
              <b>{c.name}</b>
              <div className="cr-seg" role="radiogroup" aria-label={`Delivery mode for ${c.name}`}>
                <button type="button" className={v.mode === "own" ? "on" : ""} onClick={() => set(c, { mode: "own" })}>Own delivery</button>
                <button type="button" className={v.mode === "courier" ? "on" : ""} onClick={() => set(c, { mode: "courier" })}>Courier</button>
              </div>
              {v.mode === "courier" && <div className="cr-fee"><label>Courier fee (ETB)<input type="number" min="0" step="1" value={v.fee} onChange={e => set(c, { fee: e.target.value })} /></label><label>Note for customers (optional)<input maxLength={160} value={v.note} onChange={e => set(c, { note: e.target.value })} placeholder="e.g. Delivery takes 2 to 4 days" /></label></div>}
              {edit[c.id] && <button type="button" className="btn green" disabled={busy} onClick={() => void run(() => callRpc("ops_city_delivery_save", { p_city: c.id, p_mode: v.mode, p_fee: Number(v.fee || 0), p_note: v.note }), "Saved.").then(ok => { if (ok) { setEdit(e => { const { [c.id]: _x, ...rest } = e; void _x; return rest; }); cities.reload(); onChanged(); } })}>Save {c.name}</button>}
            </div>);
        })}
        {!cities.loading && !(cities.data ?? []).length && <p className="cr-hint">No cities yet. Add cities under Settings first (or run the courier update 0097).</p>}

        <h3>Courier companies</h3>
        {(couriers.data ?? []).map(c => (
          <div key={c.id} className="cr-courier"><b>{c.name}</b><small>{c.phone ?? "No phone"}{c.note ? ` · ${c.note}` : ""}</small>
            <div className="cr-chips" aria-label={`Cities served by ${c.name}`}>{courierCities.length === 0 ? <small>Set a city to Courier first.</small> : <>
              <small>Serves:</small>
              {courierCities.map(ct => { const on = (c.cityIds ?? []).length === 0 || (c.cityIds ?? []).includes(ct.id); return <button key={ct.id} type="button" disabled={busy} className={on ? "on" : ""} aria-pressed={on} onClick={() => void run(() => callRpc("ops_courier_save", { p_id: c.id, p_name: c.name, p_phone: c.phone, p_note: c.note, p_active: c.active, p_cities: toggleCity(c, ct.id, courierCities.map(x => x.id)) }), "Saved.").then(ok => { if (ok) { couriers.reload(); onChanged(); } })}>{ct.name}</button>; })}</>}</div>
            <div className="cr-office">
              <label>Office where our driver drops goods<input maxLength={300} value={(off[c.id] ?? { addr: c.office ?? "" }).addr} onChange={e => setOff(o => ({ ...o, [c.id]: { addr: e.target.value, pin: o[c.id]?.pin ?? "" } }))} placeholder="Street, area, landmark" /></label>
              <label>Map link or “lat, lng” (optional)<input value={off[c.id]?.pin ?? (c.officeLat != null && c.officeLng != null ? `${c.officeLat}, ${c.officeLng}` : "")} onChange={e => setOff(o => ({ ...o, [c.id]: { addr: o[c.id]?.addr ?? c.office ?? "", pin: e.target.value } }))} placeholder="Paste a Google Maps link" /></label>
              {off[c.id] && <button type="button" className="btn green" disabled={busy} onClick={() => { const v = off[c.id]; const pos = v.pin.trim() ? parsePos(v.pin) : null; if (v.pin.trim() && !pos) { void run(() => Promise.reject(new Error("That map link was not understood. Paste a Google Maps link with the position, or type lat, lng."))); return; } void run(() => callRpc("ops_courier_save", { p_id: c.id, p_name: c.name, p_phone: c.phone, p_note: c.note, p_active: c.active, p_office: v.addr, p_office_lat: pos ? pos[0] : null, p_office_lng: pos ? pos[1] : null }), "Office saved.").then(ok => { if (ok) { setOff(o => { const { [c.id]: _y, ...rest } = o; void _y; return rest; }); couriers.reload(); onChanged(); } }); }}>Save office</button>}
            </div>
            <button type="button" className="btn outline" disabled={busy} onClick={() => void run(() => callRpc("ops_courier_save", { p_id: c.id, p_name: c.name, p_phone: c.phone, p_note: c.note, p_active: !c.active }), c.active ? "Courier turned off." : "Courier turned on.").then(ok => { if (ok) { couriers.reload(); onChanged(); } })}>{c.active ? "Turn off" : "Turn on"}</button></div>))}
        <Form onSubmit={() => void run(() => callRpc("ops_courier_save", { p_id: null, p_name: nc.name, p_phone: nc.phone, p_note: nc.note, p_active: true }), "Courier added.").then(ok => { if (ok) { setNc({ name: "", phone: "", note: "" }); couriers.reload(); onChanged(); } })} busy={busy} submit="Add courier">
          <div className="cr-add"><Plus size={16} />
            <input required minLength={2} maxLength={80} placeholder="Courier company name" value={nc.name} onChange={e => setNc({ ...nc, name: e.target.value })} />
            <input maxLength={40} placeholder="Phone" value={nc.phone} onChange={e => setNc({ ...nc, phone: e.target.value })} />
            <input maxLength={300} placeholder="Note (optional)" value={nc.note} onChange={e => setNc({ ...nc, note: e.target.value })} />
          </div>
        </Form>
      </div>
    </Modal>
  );
}
