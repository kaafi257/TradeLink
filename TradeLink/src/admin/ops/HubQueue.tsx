import { useMemo, useState } from "react";
import { CheckCircle2, Clock, Truck, Warehouse } from "lucide-react";
import { errorText } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { callRpc, Modal, useLoad } from "../suite";
import { byAvailability, type Candidates, assignable } from "./cities";
import "./splitAssign.css";

type Q = { orderId: string; number: string; customer: string; hub: string; cityId: string | null; complete: boolean; busy: boolean; parts: { supplier: string; status: string }[] };

function Dispatch({ q, onClose, onDone }: { q: Q; onClose: () => void; onDone: () => void }) {
  const { notify } = useAdmin();
  const cands = useLoad(() => callRpc<Candidates>("ops_assign_candidates", { p_order: q.orderId }), [q.orderId]);
  const drivers = useMemo(() => [...assignable(cands.data?.drivers ?? [])].sort(byAvailability), [cands.data]);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const who = pick || drivers[0]?.profileId || "";
  const go = async () => {
    setBusy(true);
    try { await callRpc("ops_hub_dispatch", { p_order: q.orderId, p_driver: who, p_scheduled: null }); notify("Driver assigned. They will collect everything at the hub."); onDone(); }
    catch (e) { notify(errorText(e, "Could not assign the driver.")); }
    finally { setBusy(false); }
  };
  return (
    <Modal kicker={q.number} title={`Send from ${q.hub}`} onClose={onClose}>
      <div className="sa2">
        <p className="sa2-note"><Warehouse size={16} /> <span>All goods are at <b>{q.hub}</b>. Choose the driver who takes them to <b>{q.customer}</b>. The customer gets one delivery code.</span></p>
        {cands.data?.needsCity && <p className="sa2-warn"><span>This order has no city yet. Set it first with Assign delivery.</span></p>}
        <ul className="sa2-list"><li><div><b>Driver</b></div>
          <select aria-label="Driver" value={who} onChange={e => setPick(e.target.value)} disabled={cands.loading}>
            <option value="" disabled>Choose a driver…</option>
            {drivers.map(d => <option key={d.profileId} value={d.profileId}>{d.name} · {d.online ? "Online" : "Offline"} · {d.openJobs} {d.openJobs === 1 ? "job" : "jobs"}</option>)}
          </select></li></ul>
        <div className="sa2-act"><button type="button" className="btn outline" onClick={onClose}>Cancel</button><button type="button" className="btn green" disabled={busy || !who} onClick={() => void go()}>{busy ? "Assigning…" : "Assign"}</button></div>
      </div>
    </Modal>
  );
}

/** Orders whose goods are being gathered at a hub. Hidden when there are none or migration 0073 has not been run. */
export default function HubQueue({ onChanged }: { onChanged: () => void }) {
  const list = useLoad(() => callRpc<Q[]>("ops_hub_queue").catch(() => [] as Q[]), []);
  const [pick, setPick] = useState<Q | null>(null);
  const rows = list.data ?? [];
  if (!rows.length) return null;
  return (
    <section className="hq" aria-label="Orders at a hub">
      <h3><Warehouse size={16} /> At a hub <i>{rows.length}</i></h3>
      {rows.map(r => (
        <div key={r.orderId} className="hq-card">
          <div className="hq-main"><b>{r.number} <em>{r.customer}</em></b><small>{r.hub}</small>
            <span className="hq-parts">{r.parts.map(p => <span key={p.supplier} className={p.status === "at_hub" ? "ok" : ""}>{p.status === "at_hub" ? <CheckCircle2 size={13} /> : <Clock size={13} />} {p.supplier}</span>)}</span></div>
          <button type="button" className="btn green" disabled={!r.complete || r.busy} onClick={() => setPick(r)}><Truck size={15} /> {r.busy ? "Driver assigned" : r.complete ? "Send to customer" : "Waiting for suppliers"}</button>
        </div>))}
      {pick && <Dispatch q={pick} onClose={() => setPick(null)} onDone={() => { setPick(null); list.reload(); onChanged(); }} />}
    </section>
  );
}
