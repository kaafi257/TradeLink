import "./orders.css";
import { useState } from "react";
import { Truck } from "lucide-react";
import { errorText, type OrderRow } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { byAvailability, type Candidates, assignable } from "../ops/cities";
import { Modal, callRpc, useAction, useLoad } from "../suite";
import PaymentVerify from "./PaymentVerify";
import OrderItems from "../OrderItems";
import SplitAssign, { useOrderParts } from "../ops/SplitAssign";

export type SubmittedPayment = { id: string; order_number: string; amount: number };

/** Check a submitted transfer without leaving the Orders list. Same check as Customer payments. */
export function CheckPaymentModal({ order, payment, onClose, onDone }: { order: OrderRow; payment: SubmittedPayment; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const act = (fn: () => Promise<unknown>, msg: string) => void run(fn, msg).then(ok => { if (ok) onDone(); });
  return (
    <Modal kicker={order.order_number} title={`Check payment from ${order.customer_name}`} onClose={onClose}>
      <OrderItems orderNumber={order.order_number} />
      <PaymentVerify paymentId={payment.id} amount={Number(payment.amount)} busy={busy} act={act} />
    </Modal>
  );
}

/** Pick a driver and assign, right on the order card. Falls back to the full dialog when a city must be chosen first. */
export function InlineAssign({ order, onDone, onMore }: { order: OrderRow; onDone: () => void; onMore: () => void }) {
  const { notify } = useAdmin();
  const cands = useLoad(() => callRpc<Candidates>("ops_assign_candidates", { p_order: order.id }), [order.id]);
  const [who, setWho] = useState("");
  const [busy, setBusy] = useState(false);
  const { parts } = useOrderParts(order.id);
  const [plan, setPlan] = useState(false);
  const several = !!parts && parts.fulfilments.filter(f => f.status !== "cancelled").length > 1 && parts.deliveries.length === 0;
  const drivers = [...assignable(cands.data?.drivers ?? [])].sort(byAvailability);
  const needsMore = (!!cands.error && !cands.data) || !!cands.data?.needsCity;
  const pick = who || drivers[0]?.profileId || "";
  const go = async () => {
    setBusy(true);
    try { await callRpc("assign_delivery", { p_order: order.id, p_assignee: pick, p_scheduled: null, p_notes: "" }); notify("Delivery assigned."); onDone(); }
    catch (e) { notify(errorText(e, "Could not assign the delivery.")); }
    finally { setBusy(false); }
  };
  if (several && !cands.data?.needsCity) return (
    <>
      <button className="ord-b main" onClick={() => setPlan(true)}><Truck size={14} aria-hidden="true" /> Plan pickups ({parts!.fulfilments.length} suppliers)</button>
      {plan && <SplitAssign order={order} parts={parts!} onClose={() => setPlan(false)} onDone={() => { setPlan(false); onDone(); }} />}
    </>
  );
  if (needsMore || (!cands.loading && drivers.length === 0)) return <button className="ord-b main" onClick={onMore}>Assign delivery</button>;
  return (
    <span className="ord-asg">
      <select aria-label={`Driver for ${order.order_number}`} value={pick} onChange={e => setWho(e.target.value)} disabled={cands.loading}>
        {drivers.map(d => <option key={d.profileId} value={d.profileId}>{d.name} · {d.online ? "Online" : "Offline"} · {d.openJobs} {d.openJobs === 1 ? "job" : "jobs"}</option>)}
      </select>
      <button className="ord-b main" disabled={busy || !pick} onClick={() => void go()}><Truck size={14} aria-hidden="true" /> {busy ? "Assigning…" : "Assign"}</button>
    </span>
  );
}
