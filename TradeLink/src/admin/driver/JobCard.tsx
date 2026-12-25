import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Building2, Camera, Check, Copy, ScanLine, PackageCheck, Clock, Home, MapPin, Car, Package, PhoneCall, Play, Store, Warehouse, X } from "lucide-react";
import { callRpc } from "../suite";
import { distanceKm } from "../../lib/gps";
import { useAdmin } from "../AdminData";
import { MENU_ON } from "../nav";
import DriveMode from "./DriveMode";
import { FAIL_KINDS, ProofSheet, ReasonSheet, ScanSheet } from "./Sheets";
import { etb, type Ctx, type Job } from "./types";

type StopRow = { seq: number; kind: "pickup" | "dropoff" | "hub"; label: string; lat: number | null; lng: number | null; status: string; packages: number | null; packagesPicked: number | null; ready: boolean | null };

/** The ordered stops of this delivery (migration 0072). Without it the card shows one pickup and one drop, as before. */
function useStops(id: string, version: string) {
  const [stops, setStops] = useState<StopRow[]>([]);
  const load = useCallback(async () => {
    try { const r = await callRpc<StopRow[]>("delivery_stop_list", { p_delivery: id }); setStops(Array.isArray(r) ? r : []); } catch { setStops([]); }
  }, [id]);
  useEffect(() => { void load(); }, [load, version]);
  return { stops, refresh: load };
}

const STEP = (j: Job) => (j.status === "in_transit" ? 4 : j.pickedUp ? 3 : j.accepted ? 2 : 1);
const AUTO = "sl-auto-drive:";
let autoDriving = false; // only one card opens drive mode on its own at a time
const LABEL = ["", "New request", "Accepted", "Picked up", "On the way"];

/** One delivery with its next step as a big button. New requests are answered with Accept or Decline. */
export type CancelReq = { status: string; decision_note: string | null };

export default function JobCard({ j, c, due, req }: { j: Job; c: Ctx; due?: ReactNode; req?: CancelReq }) {
  const [sheet, setSheet] = useState<"" | "reject" | "cancel" | "proof" | "scan">("");
  const [drive, setDrive] = useState(false);
  const [noPoint, setNoPoint] = useState(false);
  const [track, setTrack] = useState("");
  const cur = j.courier ?? null;
  const { notify, can } = useAdmin();
  const mayDrive = !can(MENU_ON) || can("driver.drive");
  const step = STEP(j);
  // Before pickup the next stop is the supplier; after pickup it is the customer.
  const toCustomer = j.pickedUp || j.status === "in_transit";
  const { stops, refresh } = useStops(j.id, `${j.status}:${j.pickedUp}:${j.accepted}`);
  const pickups = stops.filter(x => x.kind === "pickup");
  const multi = pickups.length > 1;
  const nextStop = pickups.find(x => x.status === "pending");
  const nextPt = nextStop && nextStop.lat != null && nextStop.lng != null ? { lat: nextStop.lat, lng: nextStop.lng, name: nextStop.label } : null;
  // A job that ends at a collection hub (migration 0073): the last stop is the hub, not the customer.
  const hub = stops.find(x => x.kind === "hub");
  const hubPt = hub && hub.lat != null && hub.lng != null ? { lat: hub.lat, lng: hub.lng, name: hub.label } : null;
  const target = toCustomer ? (hub ? (hubPt ?? j.dropoff) : j.dropoff) : (multi ? (nextPt ?? j.supplier) : j.supplier);
  // Right after Accept the driver goes straight to the drive-mode map (the flag survives the card moving to "In progress").
  useEffect(() => {
    if (step < 2 || !target || !mayDrive) return;
    let on = false;
    try { on = sessionStorage.getItem(AUTO + j.id) === "1"; if (on) sessionStorage.removeItem(AUTO + j.id); } catch { /* optional */ }
    // Heading to a supplier (accepted, not picked up yet): open drive mode once per pickup point in this session, also for jobs assigned straight to the driver and after a refresh. Closing it keeps it closed.
    if (!on && step === 2 && !toCustomer && !autoDriving) {
      const key = `sl-drove:${j.id}:${multi ? (nextStop?.seq ?? 0) : 0}`;
      try { if (sessionStorage.getItem(key) !== "1") { sessionStorage.setItem(key, "1"); on = true; } } catch { /* optional */ }
    }
    if (on) { autoDriving = true; setDrive(true); }
  }, [step, !!target, mayDrive, j.id, toCustomer, multi, nextStop?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!drive) return; return () => { autoDriving = false; }; }, [drive]);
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

  const copy = (t: string, what: string) => { try { void navigator.clipboard.writeText(t); notify(`${what} copied.`); } catch { notify(t); } };
  const dropAtCourier = async () => {
    const ok = await c.act(async () => { await callRpc("driver_courier_drop", { p_delivery: j.id, p_tracking: track.trim() || null }); c.reload(); });
    if (ok) notify("Left at the courier office. Thank you!");
  };

  const dropAtHub = async () => {
    const ok = await c.act(async () => { await callRpc("driver_hub_drop", { p_delivery: j.id, p_photo: null }); c.reload(); });
    if (ok) notify("Dropped at the hub. Thank you!");
  };

  // The supplier's QR holds the pickup code. The server checks it belongs to this driver's accepted delivery, then marks it picked up.
  const scan = async (code: string): Promise<string | null> => {
    let message = null as string | null;
    let info = null as { supplier?: string; packagesLeft?: number; allPicked?: boolean; again?: boolean } | null;
    const ok = await c.act(async () => {
      const r = await callRpc<{ ok: boolean; message?: string; supplier?: string; packagesLeft?: number; allPicked?: boolean; again?: boolean }>("driver_scan_pickup", { p_code: code });
      if (!r?.ok) { message = r?.message ?? "That code was not accepted."; return; }
      info = r; c.reload();
    });
    if (!ok) return "Could not check the code. Check your connection and try again.";
    if (message) return message;
    void refresh();
    if (info?.again) notify("That package was already scanned.");
    else if (info && info.allPicked === false) notify(info.packagesLeft ? `${info.packagesLeft} more package${info.packagesLeft === 1 ? "" : "s"} at ${info.supplier ?? "this supplier"}.` : `Collected from ${info.supplier ?? "the supplier"}. Next supplier.`);
    else notify("Picked up. Start the trip when you are ready.");
    setSheet("");
    return null;
  };

  const main = step === 2 ? <button type="button" className="dv-big blue" disabled={c.busy} onClick={() => setSheet("scan")}><ScanLine size={18} /> {multi ? "Scan the next package" : "Scan the supplier's QR to pick up"}</button> : step === 3 ? <button type="button" className="dv-big" disabled={c.busy || needGps} onClick={() => void run(() => callRpc("driver_start", { p_delivery: j.id }), "Trip started.")}><Play size={18} /> {needGps ? "Go online with GPS to start" : (hub ? "Start trip to the hub" : cur ? "Start trip to courier office" : "Start trip to customer")}</button> : step === 4 ? (cur ? <button type="button" className="dv-big" disabled={c.busy} onClick={() => void dropAtCourier()}><Check size={18} /> Dropped at courier office</button> : hub ? <button type="button" className="dv-big" disabled={c.busy} onClick={() => void dropAtHub()}><Check size={18} /> I dropped it at the hub</button> : <button type="button" className="dv-big" disabled={c.busy} onClick={() => setSheet("proof")}><Camera size={18} /> Delivered · enter code</button>) : null;

  return (
    <article className={`dv-card dv-job s${step}`}>
      <div className="dv-job-top"><span className="dv-ref">{j.ref}</span><span className={`dv-pill ${step === 1 ? "warn" : ""}`}>{LABEL[step]}</span></div>
      <div className="dv-steps" aria-hidden>{["Accepted", "Picked up", "On the way"].map((t, n) => <div key={t} className={n + 2 <= step ? "on" : ""}><i /><small>{t}</small></div>)}</div>
      <div className="dv-route">
        {multi ? pickups.map((x, i) => (
          <div key={x.seq} className={`dv-stop${x.status === "done" ? " done" : x === nextStop ? " next" : ""}`}>
            <span className="ic">{x.status === "done" ? <Check size={17} /> : <b>{i + 1}</b>}</span>
            <div><b>{x.label}</b><small>{x.status === "done" ? "Collected" : `${x.packagesPicked ?? 0} of ${x.packages ?? 1} package${(x.packages ?? 1) === 1 ? "" : "s"} scanned`}{x.status !== "done" ? (x.ready ? " · ready" : " · not marked ready") : ""}{x.lat == null ? " · no map pin" : ""}</small></div>
          </div>
        )) : (
          <div className="dv-stop"><span className="ic"><Store size={17} /></span><div><b>{j.supplier?.name ?? "Pickup"}</b><small>{j.supplier ? "Pickup point" : "Pickup point not set yet"}</small></div></div>
        )}
        {hub
          ? <div className="dv-stop"><span className="ic c"><Warehouse size={17} /></span><div><b>{hub.label}</b><small>Ashawa Online hub · drop all packages here</small></div></div>
          : cur ? <div className="dv-stop"><span className="ic c"><Building2 size={17} /></span><div><b>{cur.name} office</b><small>{j.address}{cur.phone ? ` · ${cur.phone}` : ""}{j.dropoff ? "" : " · no map pin"}</small></div></div>
          : <div className="dv-stop"><span className="ic c"><Home size={17} /></span><div><b>{j.customer}</b><small>{j.address}{j.notes ? ` · ${j.notes}` : ""}</small></div></div>}
      </div>
      {cur && (
        <div className="dv-cr-box">
          <b>Register this customer at the courier</b>
          <div className="dv-cr-row"><span><small>Full name</small><strong>{j.customer}</strong></span><button type="button" aria-label="Copy name" onClick={() => copy(j.customer, "Name")}><Copy size={16} /></button></div>
          {j.phone && <div className="dv-cr-row"><span><small>Phone</small><strong>{j.phone}</strong></span><button type="button" aria-label="Copy phone" onClick={() => copy(j.phone as string, "Phone")}><Copy size={16} /></button></div>}
          <small>{cur.city ? `Going to ${cur.city}. ` : ""}The courier calls the customer for the address.</small>
          {step === 4 && <label className="dv-cr-in">Courier tracking number (optional)<input value={track} maxLength={60} onChange={e => setTrack(e.target.value)} placeholder="From the courier receipt" /></label>}
        </div>)}
      <p className="dv-muted"><Package size={14} style={{ verticalAlign: -2 }} /> {j.items}</p>
      {step <= 2 && c.ready && (c.ready[j.id]
        ? <p className="dv-ready on" role="status"><PackageCheck size={16} /> <span><b>Ready at {c.ready[j.id].supplier ?? "the supplier"}</b>{c.ready[j.id].note ? ` · ${c.ready[j.id].note}` : ""}</span></p>
        : <p className="dv-ready" role="status"><Clock size={16} /> <span>Not marked ready yet. You can still go and ask.</span></p>)}
      <div className="dv-row" style={{ alignItems: "center" }}>
        <span className={`dv-fee ${j.fee != null ? "" : "none"}`}>{j.fee != null ? `You earn ${etb(j.fee)}` : "Pay not set yet"}</span>
        {km != null && <span className="dv-km">{km.toFixed(1)} km away</span>}
      </div>
      {due}

      {step === 1 && (
        <div className="dv-row">
          <button type="button" className="dv-big danger" disabled={c.busy} onClick={() => setSheet("reject")}><X size={18} /> Decline</button>
          <button type="button" className="dv-big" disabled={c.busy} onClick={() => { try { sessionStorage.setItem(AUTO + j.id, "1"); } catch { /* optional */ } void run(() => callRpc("driver_respond", { p_delivery: j.id, p_accept: true }), "Delivery accepted."); }}><Check size={18} /> Accept</button>
        </div>
      )}
      {step >= 2 && (
        <div className="dv-row">
          {mayDrive && <button type="button" className="dv-big blue" onClick={() => { if (target) setDrive(true); else setNoPoint(n => !n); }}><Car size={18} /> Drive mode</button>}
          {j.phone && <a className="dv-big soft" href={`tel:${j.phone}`}><PhoneCall size={18} /> Call</a>}
        </div>
      )}
      {step >= 2 && noPoint && !target && <p className="dv-ready" role="status"><MapPin size={16} /> <span><b>{toCustomer ? "Delivery point" : "Pickup point"} not set yet.</b> Drive mode opens as soon as the office sets it. You can call to ask.</span></p>}
      {main}
      {req?.status === "pending" && <p className="dv-ready" role="status"><Clock size={16} /> <span><b>Cancel requested</b> · waiting for the team. You can still finish the delivery.</span></p>}
      {req?.status === "declined" && <p className="dv-ready" role="status"><X size={16} /> <span><b>Cancel declined</b>{req.decision_note ? ` · ${req.decision_note}` : " · please continue the delivery."}</span></p>}
      {step >= 2 && req?.status !== "pending" && <button type="button" className="dv-cannot" disabled={c.busy} onClick={() => setSheet("cancel")}><MapPin size={15} /> Cannot deliver</button>}

      {drive && target && (
        <DriveMode target={target} stopInfo={toCustomer ? (hub ? "Hub drop" : cur ? "Courier office" : "Delivery") : multi ? `Pickup ${pickups.filter(x => x.status === "done").length + 1} of ${pickups.length}` : undefined} ref_={j.ref} fee={j.fee} phone={j.phone} here={c.here} hidden={sheet !== ""}
          label={toCustomer ? (hub ? hub.label : cur ? `${cur.name} office` : j.customer) : (multi ? (nextStop?.label ?? "Pickup") : (j.supplier?.name ?? "Pickup"))} sub={toCustomer ? (hub ? "Ashawa Online hub" : cur ? "Courier office" : j.address) : "Pickup point"}
          onClose={() => { autoDriving = false; setDrive(false); }} onCannot={() => setSheet("cancel")}>{main}</DriveMode>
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
