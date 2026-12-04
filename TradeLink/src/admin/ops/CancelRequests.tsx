import { useState } from "react";
import { Check, Clock, X } from "lucide-react";
import { Modal, callRpc, useAction, useLoad } from "../suite";
import { failLabel } from "./FailedTools";
import "./cancel-requests.css";

export type CancelRequest = { id: string; delivery_id: string; order_number: string; customer_name: string; driver_name: string | null; category: string; reason: string; delivery_status: string; created_at: string };
const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? "now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} d ago`; };

/** Cancel requests from drivers. Approve fails the delivery (the order goes back to Ready); Decline lets the driver continue. */
export function useCancelRequests(enabled: boolean, refreshKey: number) {
  return useLoad(() => (enabled ? callRpc<CancelRequest[]>("ops_cancel_requests").catch(() => [] as CancelRequest[]) : Promise.resolve([] as CancelRequest[])), [enabled, refreshKey]);
}

export default function CancelRequests({ rows, onChanged }: { rows: CancelRequest[]; onChanged: () => void }) {
  const [open, setOpen] = useState<{ r: CancelRequest; approve: boolean } | null>(null);
  if (!rows.length) return null;
  return (
    <section className="cr" aria-label="Driver cancel requests">
      <h3><Clock size={16} /> Driver cancel requests <span className="cr-n">{rows.length}</span></h3>
      <ul>
        {rows.map(r => (
          <li key={r.id}>
            <div className="cr-main"><b>{r.order_number}</b><span>{r.driver_name ?? "Driver"} · {failLabel(r.category) || r.category} · {ago(r.created_at)}</span><p>{r.reason}</p></div>
            <div className="cr-act">
              <button type="button" className="cr-no" aria-label={`Decline cancel for ${r.order_number}`} onClick={() => setOpen({ r, approve: false })}><X size={18} /> Decline</button>
              <button type="button" className="cr-yes" aria-label={`Approve cancel for ${r.order_number}`} onClick={() => setOpen({ r, approve: true })}><Check size={18} /> Approve</button>
            </div>
          </li>
        ))}
      </ul>
      {open && <DecideModal r={open.r} approve={open.approve} onClose={() => setOpen(null)} onDone={() => { setOpen(null); onChanged(); }} />}
    </section>
  );
}

function DecideModal({ r, approve, onClose, onDone }: { r: CancelRequest; approve: boolean; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const [note, setNote] = useState("");
  return (
    <Modal title={`${approve ? "Approve" : "Decline"} · ${r.order_number}`} kicker="DRIVER CANCEL REQUEST" onClose={onClose}>
      <p className="su-muted">{r.driver_name ?? "The driver"} says: “{r.reason}”</p>
      <p className="su-muted">{approve ? "The delivery will be marked Failed and the order goes back to Ready so you can reassign it or retry." : "The delivery continues and the driver is told to carry on."}</p>
      <label className="cr-note">Note for the driver (optional)<input maxLength={300} value={note} onChange={e => setNote(e.target.value)} /></label>
      <button type="button" className={`btn ${approve ? "green" : "outline"}`} disabled={busy}
        onClick={() => void run(() => callRpc("ops_decide_cancel_request", { p_request: r.id, p_approve: approve, p_note: note }), approve ? "Cancellation approved. The delivery is now failed." : "Declined. The driver continues.").then(ok => { if (ok) onDone(); })}>
        {approve ? "Approve cancellation" : "Decline request"}
      </button>
    </Modal>
  );
}
