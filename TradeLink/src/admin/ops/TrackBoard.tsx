import { useEffect, useRef, type ReactNode } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Check, MapPinned, Package, Phone, PhoneCall, Truck } from "lucide-react";
import { baseLayer } from "../../lib/mapConfig";
import type { DeliveryRow } from "../../lib/supabase";
import { AGENT_LABEL, effectiveStatus, km, lastSeenText, type Agent, type Job } from "./ops";
import "./trackboard.css";

export type Prog = { accepted: boolean; pickedUp: boolean } | undefined;
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "–";
const short = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");

/** How far along a delivery is, from what the database really knows (never a guess about distance). */
export function progressOf(d: DeliveryRow, p: Prog): number {
  if (d.status === "delivered") return 100;
  if (d.status === "in_transit") return 72;
  if (d.status === "assigned") return p?.pickedUp ? 60 : p?.accepted ? 38 : 22;
  if (d.status === "failed") return 55;
  return 6;
}

export function RouteTrack({ pct, failed }: { pct: number; failed?: boolean }) {
  return (
    <div className={`tb-track ${failed ? "bad" : ""}`} role="img" aria-label={`Delivery ${pct}% of the way`}>
      <i className="a" /><u style={{ flexGrow: Math.max(pct, 1) }} /><s><Truck size={16} /></s><u className="d" style={{ flexGrow: Math.max(100 - pct, 1) }} /><i className="b" />
    </div>
  );
}

export function DeliveryTile({ d, job, agent, driverName, pct, tone, statusLabel, chips, actions, selected, onSelect, onMap, now, custPhone }: {
  d: DeliveryRow; job?: Job; agent?: Agent; driverName: string; pct: number; tone: "good" | "bad" | "info"; statusLabel: string; chips: string[]; actions: ReactNode;
  selected: boolean; onSelect: () => void; onMap: () => void; now: number; custPhone?: string | null;
}) {
  const from = job?.supplier.name ?? "Pickup";
  const to = d.orders?.delivery_location || job?.customer.area || "Customer";
  const hasDriver = !!d.assigned_to;
  const st = agent ? effectiveStatus(agent, now) : null;
  return (
    <article data-dl={d.id} className={`tb-tile ${selected ? "sel" : ""} ${tone}`} aria-current={selected ? "true" : undefined}>
      <button type="button" className="tb-main" onClick={onSelect}>
        <div className="tb-head"><span className="tb-ic"><Package size={16} /></span><b>{d.orders?.order_number ?? d.order_id.slice(0, 8)}</b><span className={`tb-pill ${tone}`}>{statusLabel}</span></div>
        <RouteTrack pct={pct} failed={d.status === "failed"} />
        <div className="tb-adr"><span>{from}</span><span>{to}</span></div>
        {d.orders?.customer_name && <div className="tb-cust">{d.orders.customer_name}</div>}
      </button>
      {chips.length > 0 && <div className="tb-chips">{chips.map(c => <span key={c}>{c}</span>)}</div>}
      <div className="tb-drv">
        <span className={`tb-av ${hasDriver ? "" : "g"}`}>{hasDriver ? initials(driverName) : "–"}</span>
        <div className="tb-who"><b>{hasDriver ? driverName : "No driver yet"}</b><small>{agent ? `${agent.vehicle} · ${st === "offline" ? AGENT_LABEL.offline : lastSeenText(agent.updatedAt, now)}` : hasDriver ? "Driver" : d.status === "failed" ? "Needs a new driver" : "Waiting to be assigned"}</small></div>
        {agent?.phone && <a className="tb-ib" href={`tel:${agent.phone}`} aria-label={`Call driver ${driverName}`} title="Call the driver"><Phone size={15} /></a>}
        {custPhone && <a className="tb-ib tb-cu" href={`tel:${custPhone}`} aria-label={`Call customer ${d.orders?.customer_name ?? ""}`} title="Call the customer"><PhoneCall size={15} /></a>}
        <button type="button" className="tb-ib tb-mapbtn" onClick={onMap} aria-label="Show on map" title="Show on map"><MapPinned size={15} /></button>
      </div>
      <div className="tb-acts">{actions}</div>
    </article>
  );
}

/** The selected delivery on a map (pickup, driver, drop-off) with the driver and a plain activity trail. */
export function TrackPanel({ d, job, agent, driverName, prog, now, modal }: { modal?: boolean; d: DeliveryRow; job?: Job; agent?: Agent; driverName: string; prog: Prog; now: number }) {
  const host = useRef<HTMLDivElement>(null);
  const has = !!job && Number.isFinite(job.supplier.lat) && Number.isFinite(job.customer.lat);
  const dLat = agent?.lat ?? null, dLng = agent?.lng ?? null;
  useEffect(() => {
    if (!host.current || !job) return;
    const m = L.map(host.current, { zoomControl: true, attributionControl: true });
    baseLayer(L).addTo(m);
    const dot = (c: string, s: number, ring = false) => L.divIcon({ className: "", iconSize: [s, s], iconAnchor: [s / 2, s / 2], html: `<div style="width:${s}px;height:${s}px;border-radius:50%;background:${c};border:3px solid #fff;box-shadow:${ring ? "0 0 0 8px #2f6bff33," : ""}0 2px 8px #0b1f4b66"></div>` });
    const pts: [number, number][] = [];
    const add = (lat: number, lng: number, c: string, tip: string, s = 22) => { if (!Number.isFinite(lat) || !Number.isFinite(lng)) return; L.marker([lat, lng], { icon: dot(c, s) }).bindTooltip(tip, { permanent: true, direction: "top", offset: [0, -s / 2], className: "tb-tip" }).addTo(m); pts.push([lat, lng]); };
    add(job.supplier.lat, job.supplier.lng, "#0b1f4b", `Pickup · ${job.supplier.name}`);
    add(job.customer.lat, job.customer.lng, "#2f6bff", `Drop-off · ${job.customer.area || job.customer.name}`);
    const target: [number, number] = job.status === "picked_up" ? [job.customer.lat, job.customer.lng] : [job.supplier.lat, job.supplier.lng];
    if (dLat != null && dLng != null) { add(dLat, dLng, "#12a76a", driverName, 26); L.polyline([[dLat, dLng], target], { color: "#2f6bff", weight: 4, opacity: 0.8, dashArray: "2 8" }).addTo(m); }
    L.polyline([[job.supplier.lat, job.supplier.lng], [job.customer.lat, job.customer.lng]], { color: "#a9c3f3", weight: 5, opacity: 0.9 }).addTo(m);
    if (pts.length) m.fitBounds(pts, { padding: [50, 50], maxZoom: 16 });
    setTimeout(() => m.invalidateSize(), 60);
    return () => { m.remove(); };
  }, [job?.id, job?.status, job?.supplier.lat, job?.supplier.lng, job?.customer.lat, job?.customer.lng, dLat, dLng, driverName]); // eslint-disable-line react-hooks/exhaustive-deps
  const left = job && dLat != null && dLng != null ? km(dLat, dLng, job.status === "picked_up" ? job.customer.lat : job.supplier.lat, job.status === "picked_up" ? job.customer.lng : job.supplier.lng) : null;
  const done = d.status === "delivered", failed = d.status === "failed", moving = d.status === "in_transit";
  const steps: [string, boolean, string][] = [
    ["Driver assigned", !!d.assigned_to, short(d.created_at)],
    ["Driver accepted", !!prog?.accepted || moving || done, ""],
    ["Picked up from the supplier", !!prog?.pickedUp || moving || done, ""],
    ["On the way to the customer", moving || done, ""],
    [failed ? "Delivery failed" : "Delivered", done || failed, short(d.delivered_at)],
  ];
  return (
    <aside className={`tb-panel${modal ? " in" : ""}`} aria-label={`Map for ${d.orders?.order_number ?? "delivery"}`}>
      <div className="tb-map" ref={host} aria-hidden={!has}>{!has && <p className="tb-nomap">{job ? "Map pins are missing for this delivery. Use the pin button on the card to set them." : "The map shows deliveries that are still open."}</p>}</div>
      <div className="tb-fl tb-fl1">
        <div className="tb-row"><span className={`tb-av ${d.assigned_to ? "" : "g"}`}>{d.assigned_to ? initials(driverName) : "–"}</span><div className="tb-who"><b>{d.assigned_to ? driverName : "No driver yet"}</b><small>{agent ? `${agent.vehicle} · ${AGENT_LABEL[effectiveStatus(agent, now)]}` : "Driver"}{left !== null ? ` · about ${left.toFixed(1)} km to go` : ""}</small></div>
          {agent?.phone && <a className="tb-call" href={`tel:${agent.phone}`}><Phone size={14} /> Call</a>}</div>
      </div>
      <div className="tb-fl tb-fl2">
        <div className="tb-row"><b>Activity</b><small>{d.orders?.order_number}</small></div>
        <ol className="tb-tl">{steps.map(([t, on, when]) => <li key={t} className={on ? "on" : ""}><i>{on && <Check size={9} />}</i><span><b>{t}</b>{when && <small>{when}</small>}</span></li>)}</ol>
      </div>
    </aside>
  );
}
