import { useEffect, useRef, useState } from "react";
import { Crosshair } from "lucide-react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { getBestFix } from "../../lib/gps";
import { baseLayer } from "../../lib/mapConfig";
import { Modal, callRpc, useAction } from "../suite";
import "./ops.css";

type Pt = [number, number];
const CITY: Pt = [9.5931, 41.8661];
const dot = L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [14, 14], html: '<div style="width:28px;height:28px;border-radius:50%;background:#2f6fd6;border:3px solid #fff;box-shadow:0 2px 8px #0b1f3a66"></div>' });

/** Staff tap the map (or use GPS) to mark the courier or bus company's office, where our driver drops the goods. */
export default function OfficePin({ courier, onClose, onDone }: { courier: { id: string; name: string; phone: string | null; note: string | null; active: boolean; office?: string | null; officeLat?: number | null; officeLng?: number | null }; onClose: () => void; onDone: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markRef = useRef<any>(null);
  const start: Pt | null = courier.officeLat != null && courier.officeLng != null ? [courier.officeLat, courier.officeLng] : null;
  const [pt, setPt] = useState<Pt | null>(start);
  const [addr, setAddr] = useState(courier.office ?? "");
  const [msg, setMsg] = useState("");
  const { busy, run } = useAction();
  const place = (p: Pt) => { const m = mapRef.current; if (!m) return; setPt(p); markRef.current?.remove(); markRef.current = L.marker(p, { icon: dot, draggable: true }).addTo(m); markRef.current.on("dragend", (e: any) => { const l = e.target.getLatLng(); setPt([l.lat, l.lng]); }); };
  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, { center: start ?? CITY, zoom: start ? 17 : 13 });
    baseLayer(L).addTo(m); mapRef.current = m;
    if (start) place(start);
    m.on("click", (e: any) => place([e.latlng.lat, e.latlng.lng]));
    setTimeout(() => m.invalidateSize(), 60);
    return () => { m.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const gps = () => { setMsg("Finding your position…"); getBestFix({ targetM: 15, maxMs: 30000 }).then(f => { place([f.lat, f.lng]); mapRef.current?.setView([f.lat, f.lng], 18); setMsg(`GPS accuracy about ${f.accuracy} m. Drag the pin to adjust.`); }).catch(e => setMsg(e instanceof Error ? e.message : "Could not get your location. Tap the map instead.")); };
  const save = () => run(() => callRpc("ops_courier_save", { p_id: courier.id, p_name: courier.name, p_phone: courier.phone, p_note: courier.note, p_active: courier.active, p_office: addr, p_office_lat: pt?.[0] ?? null, p_office_lng: pt?.[1] ?? null }), "Office location saved.").then(ok => { if (ok) onDone(); });
  return (
    <Modal title={`${courier.name} office`} kicker="LOCATION" onClose={onClose}>
      <button type="button" className="btn outline" onClick={gps} style={{ marginBottom: 10 }}><Crosshair size={15} /> Use my GPS here</button>
      {msg && <p className="su-muted" role="status">{msg}</p>}
      <div ref={host} className="pp-map" aria-label="Tap the map to place the office pin" />
      <p className="su-muted">{pt ? "Pin placed. Drag it or tap the map to move it." : "Tap the map where the office is."}</p>
      <label className="cr-addr">Address or landmark<input maxLength={300} value={addr} onChange={e => setAddr(e.target.value)} placeholder="Street, area, landmark" /></label>
      <button type="button" className="btn green" disabled={busy || !pt} onClick={() => void save()}>{busy ? "Saving…" : "Save location"}</button>
    </Modal>
  );
}
