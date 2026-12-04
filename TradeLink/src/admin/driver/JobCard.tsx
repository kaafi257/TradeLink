import { useState, type ReactNode } from "react";
import { Camera, Check, ScanLine, PackageCheck, Clock, Home, MapPin, Car, Package, PhoneCall, Play, Store, X } from "lucide-react";
import { callRpc } from "../suite";
import { distanceKm } from "../../lib/gps";
import { useAdmin } from "../AdminData";
import DriveMode from "./DriveMode";
import { FAIL_KINDS, ProofSheet, ReasonSheet, ScanSheet } from "./Sheets";
import { etb, type Ctx, type Job } from "./types";

const STEP = (j: Job) => (j.status === "in_transit" ? 4 : j.pickedUp ? 3 : j.accepted ? 2 : 1);
const LABEL = ["", "New request", "Accepted", "Picked up", "On the way"];

/** One delivery with its next step as a big button. New requests are answered with Accept or Decline. */
export type CancelReq = { status: string; decision_note: string | null };

export default function JobCard({ j, c, due, req }: { j: Job; c: Ctx; due?: ReactNode; req?: CancelReq }) {
  const [sheet, setSheet] = useState<"" | "reject" | "cancel" | "proof" | "scan">("");
  const [drive, setDrive] = useState(false);
  const { notify } = useAdmin();
  const step = STEP(j);
  // Before pickup the next stop is the supplier; after pickup it is the customer.
  const toCustomer = j.pickedUp || j.status === "in_transit";
  const target = toCustomer ? j.dropoff : j.supplier;
  const km = c.here && target ? distanceKm(c.here[0], c.here[1], target.lat, target.lng) : null;
  const needGps = !c.online || !c.here;
  const run = (fn: () => Promise<unknown>, done: string) => c.act(() => fn().then(() => c.reload()), done);
  // The server checks the customer's code. A wrong code comes back as a message (and is counted); only a right one completes the delivery.
  const finish = async (photo: string, code: string): Promise<string | null> => {
    let message = null as string | null;
    const ok = await c.act(async () => {
      const r = await callRpc<{ ok: boolean; message?: string }>("driver_complete", { p_delivery: j.id, p_photo: photo, p_code: code });
      if (!r?.ok) { message = r?.message ?? "That code was not accepted."; return; }
      c.reload();
    });
    if (!ok) return "Could not confirm. Check your connection and try again.";
    if (message) return message;
    notify("Delivered. Well done!"); setSheet("");
    return null;
  };

  // The supplier's QR holds the pickup code. The server checks it belongs to this driver's accepted delivery, then marks it picked up.
  const scan = async (code: string): Promise<string | null> => {
    let message = null as string | null;
    const ok = await c.act(async () => {
      const r = await callRpc<{ ok: boolean; message?: string }>("driver_scan_pickup", { p_code: code });
      if (!r?.ok) { message = r?.message ?? "That code was not accepted."; return; }
      c.reload();
    });
    if (!ok) return "Could not check the code. Check your connection and try again.";
    if (message) return message;
    notify("Picked up. Start the trip when you are ready."); setSheet("");
    return null;
  };

  const main = step === 2 ? <button type="button" className="dv-big blue" disabled={c.busy} onClick={() => setSheet("scan")}><ScanLine size={18} /> Scan the supplier's QR to pick up</button> : step === 3 ? <button type="button" className="dv-big" disabled={c.busy || needGps} onClick={() => void run(() => callRpc("driver_start", { p_delivery: j.id }), "Trip started.")}><Play size={18} /> {needGps ? "Go online with GPS to start" : "Start trip to customer"}</button> : step === 4 ? <button type="button" className="dv-big" disabled={c.busy} onClick={() => setSheet("proof")}><Camera size={18} /> Delivered · enter code</button> : null;

  return (
    <article className={`dv-card dv-job s${step}`}>
      <div className="dv-job-top"><span className="dv-ref">{j.ref}</span><span className={`dv-pill ${step === 1 ? "warn" : ""}`}>{LABEL[step]}</span></div>
      <div className="dv-steps" aria-hidden>{["Accepted", "Picked up", "On the way"].map((t, n) => <div key={t} className={n + 2 <= step ? "on" : ""}><i /><small>{t}</small></div>)}</div>
      <div className="dv-route">
        <div className="dv-stop"><span className="ic"><Store size={17} /></span><div><b>{j.supplier?.name ?? "Pickup"}</b><small>{j.supplier ? "Pickup point" : "Pickup point not set yet"}</small></div></div>
        <div className="dv-stop"><span className="ic c"><Home size={17} /></span><div><b>{j.customer}</b><small>{j.address}{j.notes ? ` · ${j.notes}` : ""}</small></div></div>
      </div>
      <p className="dv-muted"><Package size={14} style={{ verticalAlign: -2 }} /> {j.items}</p>
      {step <= 2 && c.ready && (c.ready[j.id]
        ? <p className="dv-ready on" role="status"><PackageCheck size={16} /> <span><b>Ready at {c.ready[j.id].supplier ?? "the supplier"}</b>{c.ready[j.id].note ? ` · ${c.ready[j.id].note}` : ""}</span></p>
        : <p className="dv-ready" role="status"><Clock size={16} /> <span>Not marked ready yet. You can still go and ask.</span></p>)}
      <div className="dv-row" style={{ alignItems: "center" }}>
        <span className={`dv-fee ${j.fee != null ? "" : "none"}`}>{j.fee != null ? `Pay ${etb(j.fee)}` : "Pay not set yet"}</span>
        {km != null && <span className="dv-km">{km.toFixed(1)} km away</span>}
      </div>
      {due}

      {step === 1 && (
        <div className="dv-row">
          <button type="button" className="dv-big danger" disabled={c.busy} onClick={() => setSheet("reject")}><X size={18} /> Decline</button>
          <button type="button" className="dv-big" disabled={c.busy} onClick={() => void run(() => callRpc("driver_respond", { p_delivery: j.id, p_accept: true }), "Delivery accepted.")}><Check size={18} /> Accept</button>
        </div>
      )}
      {step >= 2 && (
        <div className="dv-row">
          {target && <button type="button" className="dv-big blue" onClick={() => setDrive(true)}><Car size={18} /> Drive mode</button>}
          {j.phone && <a className="dv-big soft" href={`tel:${j.phone}`}><PhoneCall size={18} /> Call</a>}
        </div>
      )}
      {main}
      {req?.status === "pending" && <p className="dv-ready" role="status"><Clock size={16} /> <span><b>Cancel requested</b> · waiting for the team. You can still finish the delivery.</span></p>}
      {req?.status === "declined" && <p className="dv-ready" role="status"><X size={16} /> <span><b>Cancel declined</b>{req.decision_note ? ` · ${req.decision_note}` : " · please continue the delivery."}</span></p>}
      {step >= 2 && req?.status !== "pending" && <button type="button" className="dv-cannot" disabled={c.busy} onClick={() => setSheet("cancel")}><MapPin size={15} /> Cannot deliver</button>}

      {drive && target && (
        <DriveMode target={target} ref_={j.ref} fee={j.fee} phone={j.phone} here={c.here} hidden={sheet !== ""}
          label={toCustomer ? j.customer : (j.supplier?.name ?? "Pickup")} sub={toCustomer ? j.address : "Pickup point"}
          onClose={() => setDrive(false)} onCannot={() => setSheet("cancel")}>{main}</DriveMode>
      )}
      {sheet === "reject" && <ReasonSheet title="Decline this delivery" hint="Why can't you take it?" cta="Decline delivery" busy={c.busy} onClose={() => setSheet("")}
        onSubmit={r => void run(() => callRpc("driver_respond", { p_delivery: j.id, p_accept: false, p_reason: r }), "Declined. The team will reassign it.").then(() => setSheet(""))} />}
      {sheet === "cancel" && <ReasonSheet title="Ask to cancel" hint="What went wrong? The team will approve or decline." cta="Send cancel request" busy={c.busy} categories={FAIL_KINDS} onClose={() => setSheet("")}
        onSubmit={(r, k) => void run(() => callRpc("driver_request_cancel", { p_delivery: j.id, p_reason: r, p_category: k ?? "other" }), "Request sent. The team will answer.").then(() => setSheet(""))} />}
      {sheet === "scan" && <ScanSheet ref_={j.ref} busy={c.busy} onClose={() => setSheet("")} onCode={scan} />}
      {sheet === "proof" && <ProofSheet ref_={j.ref} busy={c.busy} onClose={() => setSheet("")}
        onSubmit={finish} />}
    </article>
  );
}
