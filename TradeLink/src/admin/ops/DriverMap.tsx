import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./ops.css";

type Pt = { lat: number; lng: number };
type Job = { id: string; ref: string; status: string; supplier: (Pt & { name: string }) | null; dropoff: Pt | null };
const dot = (c: string, sq = false) => L.divIcon({ className: "", iconSize: [24, 24], iconAnchor: [12, 12], html: `<div style="width:24px;height:24px;border-radius:${sq ? "7px" : "50%"};background:${c};border:3px solid #fff;box-shadow:0 2px 8px #0b1f3a55"></div>` });

/** The driver's own map: where they are, where to pick up (navy square) and where to drop off (blue dot). */
export default function DriverMap({ here, jobs }: { here: [number, number] | null; jobs: Job[] }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const group = useRef<any>(null);
  const fitted = useRef(false);
  // Normal (flat, north-up) or 3D (tilted, turns with the road, follows the driver). Opens in Normal; remembers the last choice.
  const [tilt, setTilt] = useState(() => { try { return localStorage.getItem("tl-map-3d") === "1"; } catch { return false; } });
  const [rot, setRot] = useState(0);
  const prev = useRef<[number, number] | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, { center: [9.5931, 41.8661], zoom: 13 });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(m);
    group.current = L.layerGroup().addTo(m); map.current = m;
    setTimeout(() => m.invalidateSize(), 50);
    return () => { m.remove(); map.current = null; fitted.current = false; };
  }, []);

  useEffect(() => {
    const g = group.current, m = map.current; if (!g || !m) return;
    g.clearLayers();
    const pts: [number, number][] = [];
    if (here) { L.circle(here, { radius: 40, color: "#5b9bf0", weight: 1, fillOpacity: 0.12 }).addTo(g); L.marker(here, { icon: dot("#5b9bf0") }).bindTooltip("You").addTo(g); pts.push(here); }
    for (const j of jobs) {
      if (j.supplier) { const p: [number, number] = [j.supplier.lat, j.supplier.lng]; L.marker(p, { icon: dot("#0b1f3a", true) }).bindTooltip(`Pickup ${j.ref}: ${j.supplier.name}`).addTo(g); pts.push(p); }
      if (here && (j.supplier || j.dropoff)) { const t = j.status === "assigned" && j.supplier ? j.supplier : j.dropoff ?? j.supplier!; L.polyline([here, [t.lat, t.lng]], { color: "#2f6fd6", weight: 4, opacity: 0.8, dashArray: "2 8", lineCap: "round" }).addTo(g); }
      if (j.dropoff) { const p: [number, number] = [j.dropoff.lat, j.dropoff.lng]; L.marker(p, { icon: dot("#2f6fd6") }).bindTooltip(`Drop-off ${j.ref}`).addTo(g); pts.push(p); }
    }
    if (pts.length && !fitted.current) { fitted.current = true; m.fitBounds(pts, { padding: [30, 30], maxZoom: 16 }); }
  }, [here, jobs]);

  useEffect(() => {
    if (!here) return;
    const p = prev.current;
    if (p) {
      const dy = (here[0] - p[0]) * 111320, dx = (here[1] - p[1]) * 111320 * Math.cos((here[0] * Math.PI) / 180);
      if (Math.hypot(dx, dy) > 8) {
        const h = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
        setRot(r => { const d = ((h - (r % 360)) % 360 + 540) % 360 - 180; return r + d; });
        prev.current = here;
      }
    } else prev.current = here;
  }, [here]);
  useEffect(() => {
    const m = map.current; if (!m) return;
    [m.dragging, m.touchZoom, m.doubleClickZoom].forEach(x => (tilt ? x.disable() : x.enable()));
    try { localStorage.setItem("tl-map-3d", tilt ? "1" : "0"); } catch { /* optional */ }
    setTimeout(() => { m.invalidateSize(); if (tilt && here) m.setView(here, Math.max(m.getZoom(), 16), { animate: false }); }, 80);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tilt]);
  useEffect(() => { if (tilt && here && map.current) map.current.setView(here, Math.max(map.current.getZoom(), 16), { animate: true }); }, [here, tilt]);

  const recenter = () => { const m = map.current; if (m && here) m.setView(here, Math.max(m.getZoom(), 16)); };
  return (
    <div className="pp-wrap">
      <button type="button" className="pp-locate" onClick={recenter} aria-label="Centre on my position">◎</button>
      <button type="button" className={`pp-locate pp-tilt${tilt ? " on" : ""}`} onClick={() => setTilt(v => !v)} aria-pressed={tilt} aria-label={tilt ? "Switch to normal flat map" : "Switch to 3D navigation view"}>{tilt ? "3D" : "2D"}</button>
      <div className={`pp-map pp-stage${tilt ? " d3" : ""}`} aria-label="Map with your position, pickup and drop-off">
        <div ref={host} className="pp-inner" style={tilt ? { transform: `perspective(760px) rotateX(56deg) rotateZ(${-rot}deg)` } : undefined} />
        {tilt && <div className="pp-sky" aria-hidden="true" />}
      </div>
    </div>
  );
}
