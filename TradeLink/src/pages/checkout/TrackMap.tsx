import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { baseLayer, fetchRoad } from "../../lib/mapConfig";

const dot = (c: string) => L.divIcon({ className: "", iconSize: [24, 24], iconAnchor: [12, 12], html: `<div style="width:24px;height:24px;border-radius:50%;background:${c};border:3px solid #ffffff;box-shadow:0 2px 8px #0b131555"></div>` });
type LL = [number, number];
const straightKm = (a: LL, b: LL) => { const r = Math.PI / 180, h = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };

/** The customer's map: the driver glides along the road to the drop point, with the time and distance left. */
export default function TrackMap({ driver, drop }: { driver: [number, number]; drop: [number, number] | null }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const drv = useRef<any>(null);
  const routeG = useRef<any>(null);
  const raf = useRef(0);
  const fitted = useRef(false);
  const [eta, setEta] = useState<{ km: number; min: number | null } | null>(null);

  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, { center: driver, zoom: 15, zoomControl: true });
    baseLayer(L).addTo(m);
    routeG.current = L.layerGroup().addTo(m); map.current = m;
    drv.current = L.marker(driver, { icon: dot("#0b1315"), zIndexOffset: 500 }).bindTooltip("Driver").addTo(m);
    setTimeout(() => m.invalidateSize(), 50);
    return () => { cancelAnimationFrame(raf.current); m.remove(); map.current = null; drv.current = null; fitted.current = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Glide the driver dot to each new position instead of jumping.
  useEffect(() => {
    const mk = drv.current; if (!mk) return;
    cancelAnimationFrame(raf.current);
    const from = mk.getLatLng(); const a: LL = [from.lat, from.lng];
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { mk.setLatLng(driver); return; }
    const t0 = performance.now();
    const step = (t: number) => { const k = Math.min(1, (t - t0) / 1200), e = 1 - (1 - k) ** 3; mk.setLatLng([a[0] + (driver[0] - a[0]) * e, a[1] + (driver[1] - a[1]) * e]); if (k < 1) raf.current = requestAnimationFrame(step); };
    raf.current = requestAnimationFrame(step);
  }, [driver[0], driver[1]]);

  // Drop point, road route and time left. Falls back to a straight dotted line when the routing service does not answer.
  useEffect(() => {
    const g = routeG.current, m = map.current; if (!g || !m) return;
    const ac = new AbortController();
    g.clearLayers();
    if (!drop) { setEta(null); return; }
    L.marker(drop, { icon: dot("#6a9b95") }).bindTooltip("You").addTo(g);
    const fit = () => { if (!fitted.current) { fitted.current = true; m.fitBounds([driver, drop], { padding: [30, 30], maxZoom: 16 }); } };
    void fetchRoad(driver, drop, ac.signal).then(leg => {
      if (ac.signal.aborted) return;
      if (leg) {
        L.polyline(leg.line, { color: "#ffffff", weight: 9, opacity: 0.9 }).addTo(g);
        const pl = L.polyline(leg.line, { color: "#6a9b95", weight: 5, opacity: 0.95 }).addTo(g);
        setEta({ km: leg.km, min: leg.min });
        if (!fitted.current) { fitted.current = true; m.fitBounds(pl.getBounds().extend(driver).extend(drop), { padding: [30, 30], maxZoom: 16 }); }
      } else {
        L.polyline([driver, drop], { color: "#6a9b95", weight: 4, opacity: 0.7, dashArray: "2 8" }).addTo(g);
        setEta({ km: straightKm(driver, drop) * 1.3, min: null }); fit();
      }
    });
    return () => ac.abort();
    // The route is re-requested only when the driver has moved about 100 m (the routing helper rounds positions).
  }, [drop?.[0], drop?.[1], driver[0].toFixed(3), driver[1].toFixed(3)]);

  return (
    <div style={{ position: "relative" }}>
      <div ref={host} style={{ height: 280, borderRadius: 14, overflow: "hidden", border: "1px solid #e2ece5" }} aria-label="Map showing your driver" />
      {eta && (
        <div role="status" style={{ position: "absolute", left: 10, bottom: 10, zIndex: 500, background: "#ffffff", borderRadius: 12, padding: "7px 12px", font: "700 13px 'DM Sans',sans-serif", color: "#0b1315", boxShadow: "0 2px 10px #0b131540" }}>
          {eta.min != null ? `About ${eta.min} min` : "Nearby"} · {eta.km < 1 ? `${Math.round(eta.km * 1000)} m` : `${eta.km.toFixed(1)} km`} away
        </div>)}
    </div>
  );
}
