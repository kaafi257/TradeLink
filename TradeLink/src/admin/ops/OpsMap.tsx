import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { logoUrl } from "../../pages/supplier/files";
import { AGENT_LABEL, effectiveStatus, isLate, isOpen, type Agent, type DriverInfo, type Job, type StopMap, type SupplierPlace } from "./ops";
import { baseLayer } from "../../lib/mapConfig";

export type Layers = { drivers: boolean; suppliers: boolean; customers: boolean; lateOnly: boolean };
export type Selection = { kind: "agent" | "job" | "shop"; id: string } | null;

const CITY: [number, number] = [9.5931, 41.8661];

const COLORS = { driver: "#5b9bf0", driverPaused: "#8a968f", driverOffline: "#b8c2bc", supplier: "#0b1f3a", customer: "#2f6fd6", late: "#c0392b", warn: "#6b86ad", toSupplier: "#f28c00", toCustomer: "#8e3fd0" };

function customerIcon(late: boolean, selected: boolean) {
  const fill = late ? COLORS.late : COLORS.customer;
  const ring = selected ? `<circle cx="20" cy="15" r="14" fill="none" stroke="#5b9bf0" stroke-width="3"/>` : "";
  return L.divIcon({
    className: "ops-marker", iconSize: [30, 35], iconAnchor: [15, 31],
    html: `<svg width="30" height="35" viewBox="0 0 40 46" aria-hidden="true">${ring}<path d="M20 40s13-11 13-23a13 13 0 10-26 0c0 12 13 23 13 23z" fill="${fill}" stroke="#fff" stroke-width="3"/><path d="M14 16l6-5 6 5v7h-12z" fill="#fff"/></svg>`,
  });
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?";

/** A small location pin with the photo, logo or initials inside, so every pin says who it is. The name shows when selected or hovered. */
function badgeIcon(o: { img: string | null; text: string; label: string; ring: string; selected: boolean; square?: boolean; tick?: boolean }) {
  const inner = o.img ? `<img src="${esc(o.img)}" alt="" />` : `<b>${esc(o.text)}</b>`;
  return L.divIcon({
    className: "ops-marker", iconSize: [30, 38], iconAnchor: [15, 36],
    html: `<div class="ops-pin ${o.selected ? "sel" : ""} ${o.square ? "shop" : ""}" style="--c:${o.ring}"><span class="ops-ph">${inner}</span>${o.tick ? '<i class="ops-tick">✓</i>' : ""}<em>${esc(o.label)}</em></div>`,
  });
}

/** A numbered pickup badge for trips that collect from several suppliers. */
function stopIcon(n: number, label: string, done: boolean, selected: boolean) {
  return L.divIcon({
    className: "ops-marker", iconSize: [26, 26], iconAnchor: [13, 13],
    html: `<div class="ops-stop${done ? " done" : ""}${selected ? " sel" : ""}"><b>${n}</b><em>${esc(label)}</em></div>`,
  });
}

type Props = {
  agents: Agent[]; jobs: Job[]; layers: Layers; selection: Selection; now: number;
  places: SupplierPlace[]; driverInfo: DriverInfo[]; photos: Record<string, string>;
  onSelect: (s: Selection) => void;
  /** Tilted 3D-style view. */
  tilt?: boolean;
  /** Stops of every open delivery (several suppliers on one trip are drawn as numbered pickups). */
  stops?: StopMap;
};

/** A real street map (OpenStreetMap tiles) with every driver, supplier pickup and waiting customer on it. */
export default function OpsMap({ agents, jobs, layers, selection, now, places, driverInfo, photos, onSelect, tilt = false, stops = {} }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const group = useRef<any>(null);
  const fitted = useRef(false);
  const points = useRef<[number, number][]>([]);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!host.current || map.current) return;
    const m = L.map(host.current, { center: CITY, zoom: 12, zoomControl: false, attributionControl: true, zoomSnap: 1, zoomDelta: 1, wheelPxPerZoomLevel: 90 });
    L.control.zoom({ position: "bottomright" }).addTo(m);
    baseLayer(L, { keepBuffer: 6, updateWhenIdle: false }).addTo(m);
    group.current = L.layerGroup().addTo(m);
    map.current = m;
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(host.current);
    return () => { resize.disconnect(); m.remove(); map.current = null; group.current = null; fitted.current = false; };
  }, []);

  useEffect(() => {
    const m = map.current, g = group.current;
    if (!m || !g) return;
    g.clearLayers();
    const pts: [number, number][] = [];
    const byId = new Map(agents.map(a => [a.id, a]));
    const open = jobs.filter(isOpen);
    const picked = (jid: string, aid: string | null) => selection?.kind === "job" ? selection.id === jid : selection?.kind === "agent" ? selection.id === aid : false;

    // Routes first, so markers sit on top of them.
    for (const j of open) {
      const a = j.agentId ? byId.get(j.agentId) : undefined;
      const late = isLate(j, now);
      const stale = a ? effectiveStatus(a, now) === "paused" : false;
      const hot = picked(j.id, j.agentId);
      // First leg (to the supplier) is blue, second leg (to the customer) is green; red when the delivery is late.
      const toSupplier = { color: COLORS.toSupplier, weight: hot ? 3 : 2, opacity: hot ? 1 : 0.9 };
      const toCustomer = { color: late ? COLORS.late : COLORS.toCustomer, weight: hot ? 3 : 2, opacity: hot ? 1 : 0.9 };
      // A trip with several pickups is drawn through its stops in driving order: driver, pickup 1, pickup 2, then the customer.
      const trip = (stops[j.id] ?? []).filter(x => x.status !== "skipped");
      const pickups = trip.filter(x => x.kind === "pickup");
      const hubStop = trip.find(x => x.kind === "hub" && x.lat != null && x.lng != null);
      if (hubStop && pickups.length <= 1) {
        const hp: [number, number] = [hubStop.lat as number, hubStop.lng as number];
        const from: [number, number] | null = a?.lat != null && a.lng != null ? [a.lat, a.lng] : null;
        const sp = pickups.find(x => x.status === "pending" && x.lat != null && x.lng != null);
        let cur = from;
        if (sp) { const q: [number, number] = [sp.lat as number, sp.lng as number]; if (cur) L.polyline([cur, q], toSupplier).addTo(g); cur = q; }
        if (cur) L.polyline([cur, hp], { ...toCustomer, dashArray: "4 5" }).addTo(g);
        L.circleMarker(hp, { radius: 7, color: "#0b1f3a", weight: 2, fillColor: "#fff", fillOpacity: 1 }).bindTooltip(hubStop.label).addTo(g);
        continue;
      }
      if (pickups.length > 1) {
        const dropPt: [number, number] = [j.customer.lat, j.customer.lng];
        const todo = pickups.filter(x => x.status === "pending" && x.lat != null && x.lng != null);
        const path: [number, number][] = [];
        if (a?.lat != null && a.lng != null) path.push([a.lat, a.lng]);
        for (const x of todo) path.push([x.lat as number, x.lng as number]);
        for (let i = 1; i < path.length; i++) {
          L.polyline([path[i - 1], path[i]], { ...toSupplier, ...(i === 1 && path.length > 1 && a?.lat != null ? {} : { dashArray: "4 5", weight: hot ? 2.5 : 1.5 }) }).addTo(g);
        }
        const last = path[path.length - 1] ?? (a?.lat != null && a.lng != null ? [a.lat, a.lng] as [number, number] : null);
        if (last) L.polyline([last, dropPt], { ...toCustomer, dashArray: "4 5", ...(stale ? { color: COLORS.driverPaused } : {}) }).addTo(g);
        continue;
      }
      if (j.status === "picked_up" && a?.lat != null && a.lng != null) {
        L.polyline([[a.lat, a.lng], [j.customer.lat, j.customer.lng]], { ...toCustomer, ...(stale ? { color: COLORS.driverPaused } : {}) }).addTo(g);
      } else if (j.status === "assigned" && a?.lat != null && a.lng != null) {
        L.polyline([[a.lat, a.lng], [j.supplier.lat, j.supplier.lng]], toSupplier).addTo(g);
        L.polyline([[j.supplier.lat, j.supplier.lng], [j.customer.lat, j.customer.lng]], { ...toCustomer, dashArray: "4 5", weight: hot ? 2.5 : 1.5, opacity: 0.8 }).addTo(g);
      } else if (j.status === "waiting") {
        L.polyline([[j.supplier.lat, j.supplier.lng], [j.customer.lat, j.customer.lng]], { ...toCustomer, dashArray: "4 5", weight: hot ? 2.5 : 1.5, opacity: 0.9 }).addTo(g);
      }
    }

    const shopNames = new Set<string>();
    if (layers.suppliers && !layers.lateOnly) {
      for (const sp of places) {
        if (sp.lat == null || sp.lng == null) continue;
        shopNames.add(sp.name);
        const ring = sp.status === "approved" && sp.active ? COLORS.supplier : COLORS.driverPaused;
        const sel = selection?.kind === "shop" && selection.id === sp.id;
        const mk = L.marker([sp.lat, sp.lng], { icon: badgeIcon({ img: logoUrl(sp.logo), text: initials(sp.name), label: sp.name, ring, selected: sel, square: true }), title: sp.name, keyboard: true }).addTo(g);
        mk.on("click", () => onSelectRef.current({ kind: "shop", id: sp.id }));
        pts.push([sp.lat, sp.lng]);
      }
    }
    if (layers.suppliers) {
      const seen = new Set<string>();
      for (const j of open) {
        if (layers.lateOnly && !isLate(j, now)) continue;
        if (shopNames.has(j.supplier.name)) continue;
        const key = `${j.supplier.lat},${j.supplier.lng}`;
        const sel = selection?.kind === "job" && selection.id === j.id;
        if (seen.has(key) && !sel) continue;
        seen.add(key);
        const mk = L.marker([j.supplier.lat, j.supplier.lng], { icon: badgeIcon({ img: null, text: initials(j.supplier.name), label: j.supplier.name, ring: COLORS.supplier, selected: sel, square: true }), title: j.supplier.name, keyboard: true }).addTo(g);
        mk.on("click", () => onSelectRef.current({ kind: "job", id: j.id }));
        pts.push([j.supplier.lat, j.supplier.lng]);
      }
    }
    if (layers.customers) {
      for (const j of open) {
        const late = isLate(j, now);
        if (layers.lateOnly && !late) continue;
        const sel = selection?.kind === "job" && selection.id === j.id;
        const mk = L.marker([j.customer.lat, j.customer.lng], { icon: customerIcon(late, sel), title: `${j.customer.name}, ${j.customer.area}`, keyboard: true }).addTo(g);
        mk.on("click", () => onSelectRef.current({ kind: "job", id: j.id }));
        pts.push([j.customer.lat, j.customer.lng]);
      }
    }
    if (layers.suppliers) {
      for (const j of open) {
        if (layers.lateOnly && !isLate(j, now)) continue;
        const pickups = (stops[j.id] ?? []).filter(x => x.kind === "pickup" && x.status !== "skipped");
        if (pickups.length < 2) continue;
        const sel = (selection?.kind === "job" && selection.id === j.id);
        pickups.forEach((x, i) => {
          if (x.lat == null || x.lng == null) return;
          const mk = L.marker([x.lat, x.lng], { icon: stopIcon(i + 1, x.label, x.status === "done", sel), title: `Pickup ${i + 1}: ${x.label}`, keyboard: true, zIndexOffset: 500 }).addTo(g);
          mk.on("click", () => onSelectRef.current({ kind: "job", id: j.id }));
          pts.push([x.lat, x.lng]);
        });
      }
    }
    if (layers.drivers) {
      for (const a of agents) {
        if (a.lat == null || a.lng == null || a.status === "offline") continue;
        if (layers.lateOnly) { const job = jobs.find(j => j.id === a.jobId); if (!job || !isLate(job, now)) continue; }
        const sel = selection?.kind === "agent" && selection.id === a.id;
        const info = driverInfo.find(d => d.id === a.id);
        const st = effectiveStatus(a, now);
        const ring = st === "paused" ? COLORS.driverPaused : COLORS.driver;
        const icon = badgeIcon({ img: photos[a.id] ?? null, text: initials(a.name), label: `${a.name.split(" ")[0]} · ${AGENT_LABEL[st]}`, ring, selected: sel, tick: !!info?.verified });
        const mk = L.marker([a.lat, a.lng], { icon, title: `${a.name}, ${a.vehicle}`, keyboard: true, zIndexOffset: 1000 }).addTo(g);
        mk.on("click", () => onSelectRef.current({ kind: "agent", id: a.id }));
        pts.push([a.lat, a.lng]);
      }
    }

    points.current = pts;
    if (!fitted.current && pts.length) { m.fitBounds(pts, { padding: [60, 60], maxZoom: 14 }); fitted.current = true; }
  }, [agents, jobs, layers, selection, now, places, driverInfo, photos, stops]);

  // Selecting something from the list brings it into view.
  useEffect(() => {
    const m = map.current;
    if (!m || !selection) return;
    if (selection.kind === "agent") { const a = agents.find(x => x.id === selection.id); if (a?.lat != null && a.lng != null) m.panTo([a.lat, a.lng]); }
    else if (selection.kind === "shop") { const sp = places.find(x => x.id === selection.id); if (sp?.lat != null && sp.lng != null) m.setView([sp.lat, sp.lng], Math.max(m.getZoom(), 15)); }
    else { const j = jobs.find(x => x.id === selection.id); if (j) m.fitBounds([[j.supplier.lat, j.supplier.lng], [j.customer.lat, j.customer.lng]], { padding: [90, 90], maxZoom: 15 }); }
    // Only when the selection itself changes, not on every refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection?.kind, selection?.id]);

  // Re-measure after the tilt changes so tiles fill the tilted plane.
  // In 3D the map is drawn larger than the screen (so tiles stay sharp when tilted), so it is fitted to the markers again.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    // A tilted map skews the pointer maths, so pinch and wheel zoom around the centre instead of the finger. Flat map: normal behaviour.
    const zoomAt = tilt ? "center" : true;
    for (const k of ["touchZoom", "scrollWheelZoom"] as const) { m[k].disable(); m.options[k] = zoomAt; m[k].enable(); }
    const t = setTimeout(() => {
      m.invalidateSize();
      if (points.current.length) { m.fitBounds(points.current, { padding: [60, 60], maxZoom: 16, animate: false }); if (tilt) m.setZoom(Math.min(17, m.getZoom() + 1), { animate: false }); }
    }, 80);
    return () => clearTimeout(t);
  }, [tilt]);

  return (
    <div className={`ops-map-wrap${tilt ? " tilt" : ""}`}>
      <div ref={host} className="ops-map" role="application" aria-label="Live map of drivers, suppliers and customers" />
      {tilt && <div className="ops-sky" aria-hidden="true" />}
      {tilt && (
        <div className="ops-zoom3d" role="group" aria-label="Map zoom">
          <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>−</button>
        </div>)}
    </div>
  );
}
