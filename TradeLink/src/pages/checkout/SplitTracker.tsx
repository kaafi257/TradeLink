import { lazy, Suspense, useEffect, useState } from "react";
import { BadgeCheck, Bike, Check, Copy, KeyRound, Lock, PackageCheck, Store } from "lucide-react";
import { supabase } from "../../lib/supabase";

const TrackMap = lazy(() => import("./TrackMap"));

export type TrackedOrder = {
  suppliers: { name: string; status: string; packages: number; packagesPicked: number; deliveryId: string | null }[];
  drops: { id: string; status: string; stage: string; driverName: string | null; vehicle: string | null; verified: boolean; lat: number | null; lng: number | null; updatedAt: string | null; code: string | null; suppliers: string[] }[];
  drop: { lat: number | null; lng: number | null } | null;
};

/** One call for the whole order (migration 0072): each supplier's progress and each driver's drop. Null until the database update is run. */
export function useTrackOrder(number: string, phone: string, active: boolean) {
  const [t, setT] = useState<TrackedOrder | null>(null);
  useEffect(() => {
    if (!supabase || !phone || !active) return;
    let stop = false;
    const load = async () => {
      const { data, error } = await supabase!.rpc("track_order_split", { p_number: number, p_phone: phone });
      if (!stop && !error && data) setT(data as TrackedOrder);
    };
    void load();
    const id = window.setInterval(() => void load(), 10000);
    return () => { stop = true; window.clearInterval(id); };
  }, [number, phone, active]);
  return t;
}

const SUP: Record<string, string> = { preparing: "Preparing", ready: "Ready for the driver", picked_up: "Collected", at_hub: "At the Ashawa Online hub", delivered: "Delivered" };
const STAGE: Record<string, string> = { assigned: "Driver assigned", accepted: "Driver accepted", picked_up: "Collected, starting soon", on_the_way: "On the way", delivered: "Delivered" };

/** Which supplier is where. Shown whenever an order has more than one supplier. */
export function SupplierProgress({ t }: { t: TrackedOrder }) {
  if (t.suppliers.length < 2) return null;
  return (
    <section className="co-card" aria-label="Supplier progress">
      <h2><Store size={18} style={{ verticalAlign: -3 }} /> Your order comes from {t.suppliers.length} suppliers</h2>
      <ul className="co-sup">
        {t.suppliers.map(s => (
          <li key={s.name} className={s.status === "delivered" ? "done" : s.status === "picked_up" || s.status === "at_hub" ? "mid" : ""}>
            <span className="dot">{s.status === "delivered" || s.status === "picked_up" || s.status === "at_hub" ? <Check size={14} /> : null}</span>
            <div><b>{s.name}</b><small>{SUP[s.status] ?? s.status}{s.packages > 1 ? ` · ${s.packagesPicked}/${s.packages} packages` : ""}</small></div>
          </li>))}
      </ul>
    </section>
  );
}

/** An order split between drivers: each driver has their own progress, live map and 6-digit code. Give each code only to that driver. */
export function SplitDrops({ t }: { t: TrackedOrder }) {
  const [copied, setCopied] = useState("");
  return (
    <>
      {t.drops.map((d, i) => {
        const fresh = d.updatedAt ? Date.now() - new Date(d.updatedAt).getTime() < 120000 : false;
        const onWay = d.stage === "on_the_way";
        return (
          <section key={d.id} className="co-card" aria-label={`Delivery ${i + 1}`}>
            <h2><Bike size={18} style={{ verticalAlign: -3 }} /> Delivery {i + 1} of {t.drops.length}</h2>
            <p className="co-note" style={{ marginTop: 0 }}>{d.suppliers.length ? `From ${d.suppliers.join(" and ")}. ` : ""}{d.driverName ?? "Your driver"}{d.vehicle ? ` by ${d.vehicle.toLowerCase()}` : ""}. {d.verified && <span><BadgeCheck size={14} style={{ verticalAlign: -2 }} /> Verified</span>}</p>
            <p className="co-split-stage"><b>{STAGE[d.stage] ?? d.stage}</b></p>
            {onWay && d.lat != null && d.lng != null && fresh && (
              <Suspense fallback={<p className="co-note">Loading map…</p>}><TrackMap driver={[d.lat, d.lng]} drop={t.drop?.lat != null && t.drop.lng != null ? [t.drop.lat, t.drop.lng] : null} /></Suspense>)}
            {onWay && !(d.lat != null && fresh) && <p className="co-note">This driver's live location is not available right now.</p>}
            {onWay && d.code && (
              <div className="co-code">
                <h2 style={{ fontSize: 15 }}><KeyRound size={16} style={{ verticalAlign: -3 }} /> Code for this delivery</h2>
                <div className="co-code-row">
                  <div className="co-digits" aria-label={`Code ${d.code.split("").join(" ")}`}>{d.code.split("").map((x, k) => <span key={k}>{x}</span>)}</div>
                  <button type="button" className="co-copy" aria-label="Copy the code" onClick={() => { void navigator.clipboard?.writeText(d.code ?? "").then(() => { setCopied(d.id); window.setTimeout(() => setCopied(""), 1500); }); }}><Copy size={16} />{copied === d.id ? " Copied" : ""}</button>
                </div>
                <p className="co-note"><Lock size={14} aria-hidden="true" /> Give it to this driver only after you receive these items.</p>
              </div>)}
            {d.stage === "delivered" && <p className="co-note"><PackageCheck size={15} /> Delivered. Thank you!</p>}
          </section>);
      })}
    </>
  );
}
