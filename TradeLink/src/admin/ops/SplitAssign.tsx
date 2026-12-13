import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, MapPinOff, Route, Store, Truck, Users } from "lucide-react";
import { errorText, type OrderRow } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { Modal, callRpc, useLoad } from "../suite";
import { byAvailability, type Candidates, assignable } from "./cities";
import { useHubs } from "./HubsPanel";
import "./splitAssign.css";

export type OrderParts = {
  order: { id: string; ref: string; status: string } | null;
  fulfilments: { id: string; supplierId: string; supplier: string; status: string; hasPin: boolean; items: string; deliveryId: string | null }[];
  deliveries: { id: string; status: string }[];
};

/** How many suppliers an order has. Null while loading or when migration 0072 has not been run (then the normal one-driver assign is used). */
export function useOrderParts(orderId: string) {
  const q = useLoad(() => callRpc<OrderParts>("ops_order_fulfilments", { p_order: orderId }).catch(() => null), [orderId]);
  return { parts: q.data ?? null, loading: q.loading };
}

/** Plan an order that has several suppliers: choose who collects from each one. The same driver for all = one trip with several stops. */
export default function SplitAssign({ order, parts, onClose, onDone }: { order: OrderRow; parts: OrderParts; onClose: () => void; onDone: () => void }) {
  const { notify } = useAdmin();
  const cands = useLoad(() => callRpc<Candidates>("ops_assign_candidates", { p_order: order.id }), [order.id]);
  const drivers = useMemo(() => [...assignable(cands.data?.drivers ?? [])].sort(byAvailability), [cands.data]);
  const open = parts.fulfilments.filter(f => f.status !== "cancelled");
  const [pick, setPick] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const { hubs } = useHubs();
  const activeHubs = hubs.filter(h => h.active);
  const [hub, setHub] = useState("");
  useEffect(() => { if (drivers[0]) setPick(p => { const n = { ...p }; for (const f of open) if (!n[f.supplierId]) n[f.supplierId] = drivers[0].profileId; return n; }); }, [drivers]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const f of open) { const d = pick[f.supplierId]; if (d) m.set(d, [...(m.get(d) ?? []), f.supplierId]); }
    return m;
  }, [pick, open]);
  const ready = open.length > 0 && open.every(f => pick[f.supplierId]);
  const nameOf = (id: string) => drivers.find(d => d.profileId === id)?.name ?? "Driver";
  const missingPin = open.filter(f => !f.hasPin);

  const go = async () => {
    setBusy(true);
    try {
      const plan = [...groups.entries()].map(([driver, suppliers]) => ({ driver, suppliers }));
      await callRpc("ops_split_assign", hub ? { p_order: order.id, p_plan: plan, p_hub: hub } : { p_order: order.id, p_plan: plan });
      notify(hub ? "Assigned. The drivers will drop the goods at the hub." : plan.length > 1 ? `Assigned to ${plan.length} drivers.` : "Assigned. One driver will collect from every supplier.");
      onDone();
    } catch (e) { notify(errorText(e, "Could not assign the delivery.")); }
    finally { setBusy(false); }
  };

  return (
    <Modal kicker={order.order_number} title={`Plan pickups for ${order.delivery_location}`} onClose={onClose}>
      <div className="sa2">
        <p className="sa2-note"><Store size={16} /> <span><b>{open.length} suppliers</b> are part of this order. Choose who collects from each. Give them all to one driver for a single trip, or split them between drivers.</span></p>
        {cands.data?.needsCity && <p className="sa2-warn"><AlertTriangle size={16} /> <span>This order has no city yet. Use <b>Assign delivery</b> to set the city first, then come back here.</span></p>}
        {missingPin.length > 0 && <p className="sa2-warn"><MapPinOff size={16} /> <span>No map pin for {missingPin.map(f => f.supplier).join(", ")}. The driver will still get the supplier, but the route cannot show it until the shop location is saved.</span></p>}
        <ul className="sa2-list">
          {open.map(f => (
            <li key={f.id}>
              <div><b>{f.supplier}</b><small>{f.items || "—"}</small></div>
              <select aria-label={`Driver for ${f.supplier}`} value={pick[f.supplierId] ?? ""} onChange={e => setPick({ ...pick, [f.supplierId]: e.target.value })} disabled={cands.loading || !!cands.data?.needsCity}>
                <option value="" disabled>Choose a driver…</option>
                {drivers.map(d => <option key={d.profileId} value={d.profileId}>{d.name} · {d.online ? "Online" : "Offline"} · {d.openJobs} {d.openJobs === 1 ? "job" : "jobs"}</option>)}
              </select>
            </li>))}
        </ul>
        {activeHubs.length > 0 && (
          <div className="sa2-hub"><label htmlFor="sa2-hub">Where do the goods go?</label>
            <select id="sa2-hub" value={hub} onChange={e => setHub(e.target.value)}><option value="">Straight to the customer</option>{activeHubs.map(h => <option key={h.id} value={h.id}>Via hub: {h.name}</option>)}</select>
            {hub && <small>Drivers drop everything at the hub. You then choose one driver to take it to the customer.</small>}</div>)}
        {ready && (
          <div className="sa2-sum" aria-live="polite">
            <span><Users size={15} /> {groups.size} {groups.size === 1 ? "driver" : "drivers"}</span>
            <span><Route size={15} /> {open.length} pickup {open.length === 1 ? "stop" : "stops"}</span>
            {[...groups.entries()].map(([d, s]) => <small key={d}><Truck size={13} /> {nameOf(d)}: {s.length} {s.length === 1 ? "supplier" : "suppliers"}</small>)}
            {groups.size > 1 && !hub && <small>The customer gets a separate delivery code for each driver.</small>}
          </div>)}
        <div className="sa2-act"><button type="button" className="btn outline" onClick={onClose}>Cancel</button><button type="button" className="btn green" disabled={busy || !ready || !!cands.data?.needsCity} onClick={() => void go()}>{busy ? "Assigning…" : "Assign"}</button></div>
      </div>
    </Modal>
  );
}
