import { useEffect, useState } from "react";
import { Boxes, CheckCircle2, PackageX, RotateCcw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { errorText } from "../../lib/supabase";
import { money } from "../../lib/format";
import { useAdmin } from "../AdminData";
import { AssignModal } from "../workflowModals";
import { InlineAssign } from "./OrderInline";
import AssignPanel from "./AssignPanel";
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
export default function AssignQueue({ rows: raw, loading, reload, split = false, focus }: { rows: ToAssign[]; loading: boolean; reload: () => void; split?: boolean; focus?: string }) {
  const { orders, notify, reload: reloadAdmin } = useAdmin();
  const navigate = useNavigate();
  const [busy, setBusy] = useState("");
  const [more, setMore] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  // Newest order first, so the order you just confirmed is on top (the list used to start with the oldest).
  const when = (id: string) => { const o = orders.find(x => x.id === id) as { created_at?: string } | undefined; return o?.created_at ? Date.parse(o.created_at) : 0; };
  const rows = [...raw].sort((a, b) => when(b.order_id) - when(a.order_id));
  // The order whose payment was just verified is picked for you.
  useEffect(() => { const hit = focus ? raw.find(r => r.order_number === focus) : undefined; if (hit) setSel(hit.order_id); }, [focus, raw.length]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const current = rows.find(r => r.order_id === sel) ?? rows[0];
  const curOrder = current ? orders.find(o => o.id === current.order_id) : undefined;

  if (split) return (
    <div className="pf-split">
      <section className="pf-list" aria-label="Orders waiting for a driver">
        <header><h2>Orders</h2><small>{rows.length} waiting</small></header>
        <div className="pf-scroll">
          {rows.map(r => {
            const ready = r.status === "ready";
            return (
              <button key={r.order_id} type="button" className={`pf-row${current?.order_id === r.order_id ? " on" : ""}`} aria-pressed={current?.order_id === r.order_id} onClick={() => setSel(r.order_id)}>
                <span className="top"><b>{r.order_number}</b><b>{money(Number(r.total_amount))}</b></span>
                <small>{r.customer_name} · {r.delivery_location || "No address"}</small>
                <span className={`pm-pill ${ready ? (Number(r.amount_paid) > 0 ? "good" : "info") : "bad"}`}>{ready ? (Number(r.amount_paid) > 0 ? "Paid · ready" : "Cash on delivery") : r.held_reason ? "Not enough stock" : "Sale not finished yet"}</span>
              </button>);
          })}
        </div>
      </section>
      {current && current.status === "ready" && curOrder ? <AssignPanel key={current.order_id} order={curOrder} onDone={done} onMore={() => setMore(current.order_id)} />
        : current && (
          <section className="pf-pane" aria-label={`Order ${current.order_number}`}>
            <header><h2>{current.order_number}</h2><small>{current.customer_name}</small></header>
            <p className="pf-hint">{current.held_reason ?? "The sale for this paid order is not finished yet."}</p>
            {current.held_reason && <button className="pf-link" onClick={() => navigate("/admin/products")}><Boxes size={15} /> Add stock</button>}
            <button className="pf-confirm" disabled={busy === current.order_id} onClick={() => void finish(current)}>{current.held_reason ? "Try again" : "Finish order"}</button>
          </section>)}
      {modalOrder && <AssignModal order={modalOrder} onClose={() => { setMore(null); done(); }} />}
    </div>
  );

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
