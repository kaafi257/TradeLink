import { useEffect, useState } from "react";
import { Building2, Check, Copy, MapPin, Navigation, PackageCheck, Phone, Store } from "lucide-react";
import { callRpc, useAction, useLoad } from "../suite";
import { useAdmin } from "../AdminData";
import { etb } from "./types";

type Pick = { supplier: string; location: string | null; lat: number | null; lng: number | null; items: { name: string; qty: number; unit: string }[] };
type Run = { id: string; ref: string; customer: string; phone: string; city: string | null; step: "to_hand_over" | "collected"; tracking: string | null; total_amount: number; pickups: Pick[]; courier: { name: string; phone: string | null; office: string | null; lat: number | null; lng: number | null } };
const go = (lat: number | null, lng: number | null, text: string | null) => lat != null && lng != null ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving` : text ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(text)}` : "";

/** Courier runs given to this driver: collect from the supplier, then take the goods to the courier office and register the customer there. */
export default function CourierRuns({ count }: { count?: (n: number) => void }) {
  const runs = useLoad(async () => { const r = await callRpc<Run[]>("driver_courier_jobs").catch(() => [] as Run[]); count?.(r.length); return r; }, []);
  useEffect(() => { const t = window.setInterval(() => runs.reload(), 15000); return () => window.clearInterval(t); }, [runs.reload]); // eslint-disable-line react-hooks/exhaustive-deps
  const { notify } = useAdmin();
  const { busy, run } = useAction();
  const [track, setTrack] = useState<Record<string, string>>({});
  const copy = (t: string, what: string) => { try { void navigator.clipboard.writeText(t); notify(`${what} copied.`); } catch { notify(t); } };
  const list = runs.data ?? [];
  if (!list.length) return null;
  const step = (r: Run, s: "collected" | "dropped", msg: string) => void run(() => callRpc("driver_courier_step", { p_order: r.id, p_step: s, p_tracking: s === "dropped" ? track[r.id] ?? null : null }), msg).then(ok => { if (ok) runs.reload(); });
  return (
    <>
      {list.map(r => {
        const collect = r.step === "to_hand_over";
        return (
          <div className="dv-card dv-cr" key={r.id}>
            <div className="dv-job-top"><span className="dv-ref">{r.ref} · Courier run</span><span className={`dv-pill ${collect ? "warn" : ""}`}>{collect ? "1 · Collect" : "2 · Drop at courier"}</span></div>
            {collect ? <>
              <p className="dv-muted">Collect these goods from the supplier, then take them to {r.courier.name}.</p>
              {r.pickups.map(g => (
                <div className="dv-cr-box" key={g.supplier}>
                  <b><Store size={16} /> {g.supplier}</b>
                  {g.location && <small><MapPin size={13} /> {g.location}</small>}
                  <ul>{g.items.map(i => <li key={i.name}>{Number(i.qty)} {i.unit} · {i.name}</li>)}</ul>
                  {go(g.lat, g.lng, g.location) && <a className="dv-big soft" href={go(g.lat, g.lng, g.location)} target="_blank" rel="noopener noreferrer"><Navigation size={18} /> Navigate to supplier</a>}
                </div>))}
              <button type="button" className="dv-big" disabled={busy} onClick={() => step(r, "collected", "Marked as collected.")}><Check size={18} /> I collected the goods</button>
            </> : <>
              <div className="dv-cr-box">
                <b><Building2 size={16} /> {r.courier.name} office</b>
                <small><MapPin size={13} /> {r.courier.office || "The office address has not been added yet. Call the office."}</small>
                {r.courier.phone && <a className="dv-cr-link" href={`tel:${r.courier.phone.replace(/[^\d+]/g, "")}`}><Phone size={14} /> {r.courier.phone}</a>}
                {go(r.courier.lat, r.courier.lng, r.courier.office) && <a className="dv-big soft" href={go(r.courier.lat, r.courier.lng, r.courier.office)} target="_blank" rel="noopener noreferrer"><Navigation size={18} /> Navigate to courier office</a>}
              </div>
              <div className="dv-cr-box">
                <b>Register this customer at the courier</b>
                <div className="dv-cr-row"><span><small>Full name</small><strong>{r.customer}</strong></span><button type="button" aria-label="Copy name" onClick={() => copy(r.customer, "Name")}><Copy size={16} /></button></div>
                <div className="dv-cr-row"><span><small>Phone</small><strong>{r.phone}</strong></span><button type="button" aria-label="Copy phone" onClick={() => copy(r.phone, "Phone")}><Copy size={16} /></button></div>
                <small>{r.city ? `Going to ${r.city}. ` : ""}The courier calls the customer for the address. Order value {etb(r.total_amount)}.</small>
              </div>
              <label className="dv-cr-in">Courier tracking or waybill number (optional)<input value={track[r.id] ?? r.tracking ?? ""} maxLength={60} onChange={e => setTrack(t => ({ ...t, [r.id]: e.target.value }))} placeholder="From the courier receipt" /></label>
              <button type="button" className="dv-big" disabled={busy} onClick={() => step(r, "dropped", "Handed to the courier. Thank you.")}><PackageCheck size={18} /> Dropped at courier office</button>
            </>}
          </div>);
      })}
    </>
  );
}
