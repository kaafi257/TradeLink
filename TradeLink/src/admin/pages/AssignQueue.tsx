import { useState } from "react";
import { Boxes, CheckCircle2, PackageX, RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { errorText } from "../../lib/supabase";
import { money } from "../../lib/format";
import { useAdmin } from "../AdminData";
import { AssignModal } from "../workflowModals";
import { InlineAssign } from "./OrderInline";
import { callRpc } from "../suite";

export type ToAssign = { order_id: string; order_number: string; customer_name: string; delivery_location: string; total_amount: number; amount_paid: number; status: string; held_reason: string | null };

/** Finishes a paid order (sale, stock, Ready). If the newer automatic function is not installed yet, falls back to the original Record sale function. */
export async function finishPaidOrder(orderId: string, paid: number, total: number): Promise<string> {
  try { return await callRpc<string>("complete_paid_order", { p_order: orderId }); }
  catch (e) {
    const msg = errorText(e, "");
    if (/Not allowed|permission/i.test(msg)) throw e;
    await callRpc("record_sale", { p_order: orderId, p_amount_paid: Math.min(paid, total), p_method: "bank_transfer" });
    return "done";
  }
}

/** Paid orders waiting for a driver. Orders held for stock can be retried; ready orders get a driver picker. */
export default function AssignQueue({ rows, loading, reload }: { rows: ToAssign[]; loading: boolean; reload: () => void }) {
  const { orders, notify, reload: reloadAdmin } = useAdmin();
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [more, setMore] = useState<string | null>(null);
  const done = () => { reload(); void reloadAdmin(); };

  const finish = async (r: ToAssign) => {
    setBusy(r.order_id);
    try {
      const res = await finishPaidOrder(r.order_id, Number(r.amount_paid), Number(r.total_amount));
      notify(res === "low_stock" ? "Still not enough stock for this order." : "Order is ready. Pick a driver.");
      done();
    } catch (e) { notify(errorText(e, "Could not finish the order.")); }
    finally { setBusy(""); }
  };

  if (!rows.length) return <div className="pm-empty"><CheckCircle2 /><b>{loading ? "Loading…" : "Nothing waiting for a driver"}</b><small>{loading ? "" : "Paid and cash-on-delivery orders appear here by themselves, already finished."}</small></div>;
  const modalOrder = orders.find(o => o.id === more);

  return (
    <div className="pm-list">
      {rows.map(r => {
        const order = orders.find(o => o.id === r.order_id);
        const ready = r.status === "ready";
        return (
          <div key={r.order_id} className="pm-card static aq">
            <span className="pm-main">
              <b>{r.order_number} <em>{r.customer_name}</em></b>
              <small>{r.delivery_location || "No address"}</small>
              <span className={`pm-pill ${ready ? "good" : "warn"}`}>{ready ? (Number(r.amount_paid) > 0 ? "Paid · ready" : "Cash on delivery · ready") : r.held_reason ? "Not enough stock" : "Sale not finished yet"}</span>
              {!ready && r.held_reason && <small>{r.held_reason}</small>}
            </span>
            <span className="pm-end"><b>{money(Number(r.amount_paid))}</b></span>
            <span className="aq-act">
              {ready && order && <InlineAssign order={order} onDone={done} onMore={() => setMore(r.order_id)} />}
              {!ready && r.held_reason && <button className="btn outline" onClick={() => navigate("/admin/products")}><Boxes size={15} /> Add stock</button>}
              {!ready && <button className="btn" disabled={busy === r.order_id} onClick={() => void finish(r)}>{r.held_reason ? <><RotateCcw size={15} /> Try again</> : <><PackageX size={15} /> Finish order</>}</button>}
            </span>
          </div>);
      })}
      {modalOrder && <AssignModal order={modalOrder} onClose={() => { setMore(null); done(); }} />}
    </div>
  );
}
