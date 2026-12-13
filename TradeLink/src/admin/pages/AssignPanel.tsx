import { useEffect, useState } from "react";
import OrderItems from "../OrderItems";
import { Truck } from "lucide-react";
import { errorText, type OrderRow } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { byAvailability, type Candidates, assignable } from "../ops/cities";
import { callRpc, useLoad } from "../suite";
import SplitAssign, { useOrderParts } from "../ops/SplitAssign";

/** Right-hand side of Assign driver: the drivers for one order, pick one, confirm. Same checks and same function as the small picker on the order card. */
export default function AssignPanel({ order, onDone, onMore }: { order: OrderRow; onDone: () => void; onMore: () => void }) {
  const { notify } = useAdmin();
  const cands = useLoad(() => callRpc<Candidates>("ops_assign_candidates", { p_order: order.id }), [order.id]);
  const { parts } = useOrderParts(order.id);
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const [plan, setPlan] = useState(false);
  useEffect(() => { setWho(""); }, [order.id]);
  const drivers = [...assignable(cands.data?.drivers ?? [])].sort(byAvailability);
  const several = !!parts && parts.fulfilments.filter(f => f.status !== "cancelled").length > 1 && parts.deliveries.length === 0;
  const needsMore = (!!cands.error && !cands.data) || !!cands.data?.needsCity;
  const pick = who || drivers[0]?.profileId || "";
  const chosen = drivers.find(d => d.profileId === pick);
  const go = async () => {
    setBusy(true);
    try { await callRpc("assign_delivery", { p_order: order.id, p_assignee: pick, p_scheduled: null, p_notes: "" }); notify("Delivery assigned."); onDone(); }
    catch (e) { notify(errorText(e, "Could not assign the delivery.")); }
    finally { setBusy(false); }
  };
  return (
    <section className="pf-pane" aria-label={`Assign ${order.order_number}`}>
      <header><h2>Assign {order.order_number}</h2><small>{order.delivery_location || "No address"}</small></header>
      <OrderItems orderNumber={order.order_number} />
      {cands.loading && <p className="pf-hint" role="status">Loading drivers…</p>}
      {several && !cands.data?.needsCity ? (
        <>
          <p className="pf-hint">This order comes from {parts!.fulfilments.length} suppliers, so each pickup gets its own driver.</p>
          <button className="pf-confirm" onClick={() => setPlan(true)}><Truck size={16} aria-hidden="true" /> Plan pickups</button>
          {plan && <SplitAssign order={order} parts={parts!} onClose={() => setPlan(false)} onDone={() => { setPlan(false); onDone(); }} />}
        </>
      ) : needsMore || (!cands.loading && drivers.length === 0) ? (
        <>
          <p className="pf-hint">{cands.data?.needsCity ? "Choose the city first, then a driver." : "No driver is listed for this order yet."}</p>
          <button className="pf-confirm" onClick={onMore}>Choose city and driver</button>
        </>
      ) : (
        <>
          <ul className="pf-drivers">
            {drivers.map(d => (
              <li key={d.profileId} className={d.profileId === pick ? "on" : ""}>
                <button type="button" aria-pressed={d.profileId === pick} onClick={() => setWho(d.profileId)}>
                  <span className="pf-av" aria-hidden="true">{(d.name.trim()[0] ?? "?").toUpperCase()}</span>
                  <span className="pf-nm"><b>{d.name}</b><small><i className={d.online ? "on" : ""} aria-hidden="true" />{d.online ? "Online" : "Offline"} · {d.openJobs === 0 ? "Free" : `${d.openJobs} active`}</small></span>
                  <span className="pf-pick">{d.profileId === pick ? "Chosen" : "Choose"}</span>
                </button>
              </li>))}
          </ul>
          <button className="pf-confirm" disabled={busy || !pick} onClick={() => void go()}>{busy ? "Assigning…" : chosen ? `Confirm ${chosen.name}` : "Confirm driver"}</button>
          <button className="pf-link" type="button" onClick={onMore}>More options (time, notes, other city)</button>
        </>
      )}
    </section>
  );
}
