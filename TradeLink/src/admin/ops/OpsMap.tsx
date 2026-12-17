import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { logoUrl } from "../../pages/supplier/files";
import { AGENT_LABEL, effectiveStatus, isLate, isOpen, km as kmBetween, type Agent, type DriverInfo, type Job, type StopMap, type SupplierPlace } from "./ops";
import { styledBase, fetchRoad, MAP_STYLES, type MapStyleKey, type RoadLeg } from "../../lib/mapConfig";
import { Check, CircleDot, Footprints, Layers as LayersIcon, Locate, Maximize } from "lucide-react";

export type Layers = { drivers: boolean; suppliers: boolean; customers: boolean; lateOnly: boolean; hubs?: boolean; zones?: boolean };
/** A city or area drawn as a circle: where its orders go, how many are open, and how many drivers are online. */
export type ZoneShape = { id: string; name: string; kind: "city" | "area"; lat: number; lng: number; radiusKm: number; open: number; waiting: number; drivers: number | null };
export type HubPoint = { id: string; name: string; lat: number | null; lng: number | null; active: boolean; waiting: number };
export type Selection = { kind: "agent" | "job" | "shop"; id: string } | null;

const CITY: [number, number] = [9.5931, 41.8661];

const COLORS = { driver: "#5b9bf0", driverPaused: "#8a968f", driverOffline: "#b8c2bc", supplier: "#0b1f3a", customer: "#2f6fd6", late: "#c0392b", warn: "#6b86ad", toSupplier: "#f28c00", toCustomer: "#8e3fd0" };

function customerIcon(late: boolean, selected: boolean, soon = false) {
  const fill = late ? COLORS.late : soon ? "#e08a00" : COLORS.customer;
  const ring = selected ? `<circle cx="20" cy="15" r="14" fill="none" stroke="#5b9bf0" stroke-width="3"/>` : "";
  return L.divIcon({
    className: "ops-marker", iconSize: [30, 35], iconAnchor: [15, 31],
    html: `<svg width="30" height="35" viewBox="0 0 40 46" aria-hidden="true">${ring}<path d="M20 40s13-11 13-23a13 13 0 10-26 0c0 12 13 23 13 23z" fill="${fill}" stroke="#fff" stroke-width="3"/><path d="M14 16l6-5 6 5v7h-12z" fill="#fff"/></svg>`,
  });
}

const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("") || "?";

/** A small location pin with the photo, logo or initials inside, so every pin says who it is. The name shows when selected or hovered. */
function badgeIcon(o: { img: string | null; text: string; label: string; ring: string; selected: boolean; square?: boolean; tick?: boolean; heading?: number }) {
  const inner = o.img ? `<img src="${esc(o.img)}" alt="" />` : `<b>${esc(o.text)}</b>`;
  return L.divIcon({
    className: "ops-marker", iconSize: [30, 38], iconAnchor: [15, 36],
    html: `<div class="ops-pin ${o.selected ? "sel" : ""} ${o.square ? "shop" : ""}" style="--c:${o.ring}"><span class="ops-ph">${inner}</span>${o.tick ? '<i class="ops-tick">✓</i>' : ""}${o.heading != null ? `<i class="ops-hd" style="transform:rotate(${Math.round(o.heading)}deg)"></i>` : ""}<em>${esc(o.label)}</em></div>`,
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
  /** Courier and bus company offices to draw (drop-off points of courier orders). */
  couriers?: { id: string; name: string; lat: number; lng: number; bus?: boolean }[];
  /** Collection hubs to draw. */
  hubs?: HubPoint[];
  /** Stops of every open delivery (several suppliers on one trip are drawn as numbered pickups). */
  stops?: StopMap;
  /** Short status lines for drivers (for example "At pickup, 12 min"), by driver id. */
  notes?: Record<string, string>;
  /** Shipments that are not late yet but will be, by job id (minutes over). */
  soon?: Record<string, number>;
  /** Nearest-driver suggestion: dashed lines from the pickup to each suggested driver. */
  suggest?: { from: { lat: number; lng: number }; items: { id: string; km: number }[] } | null;
  /** Fly the map here when the key changes. */
  focus?: { key: string; lat: number; lng: number; zoom?: number } | null;
  /** Cities and areas to draw when the Zones layer is on. */
  zones?: ZoneShape[];
  /** Dark map for night shifts. */
  night?: boolean;
  /** Drawn replay of a finished or running delivery: the route so far and where the driver was. */
  replay?: { points: [number, number, number][]; idx: number } | null;
};

type LL = [number, number];
const bearing = (a: LL, b: LL) => { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r); return (Math.atan2(y, x) / r + 360) % 360; };
const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
/** Slides a marker to its new place instead of jumping. */
function glide(mk: any, to: LL, st: { raf: number }) {
  cancelAnimationFrame(st.raf);
  const from = mk.getLatLng(); const a: LL = [from.lat, from.lng];
  if (reduced() || (Math.abs(a[0] - to[0]) < 1e-7 && Math.abs(a[1] - to[1]) < 1e-7)) { mk.setLatLng(to); return; }
  const t0 = performance.now(), D = 900;
  const step = (t: number) => { const k = Math.min(1, (t - t0) / D), e = 1 - (1 - k) ** 3; mk.setLatLng([a[0] + (to[0] - a[0]) * e, a[1] + (to[1] - a[1]) * e]); if (k < 1) st.raf = requestAnimationFrame(step); };
  st.raf = requestAnimationFrame(step);
}
type Item = { key: string; ll: LL; sel: boolean; late: boolean; icon: () => any; title: string; onClick: () => void };
type RoadState = { jobId: string; legs: { to: "sup" | "cus"; line: LL[] | null }[]; km: number; min: number } | null;

/** A real street map (OpenStreetMap tiles) with every driver, supplier pickup and waiting customer on it.
 *  Pins are updated in place (no redraw every second), drivers glide and show their heading and a short trail, nearby pins group into counts,
 *  the selected shipment is drawn on real roads with distance and time, and the base map is muted so the pins stand out. */
export default function OpsMap({ agents, jobs, layers, selection, now, places, driverInfo, photos, onSelect, tilt = false, stops = {}, hubs = [], couriers = [], notes = {}, soon = {}, suggest = null, focus = null, zones = [], night = false, replay = null }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const group = useRef<any>(null);      // routes, stop badges, hubs (rebuilt only when the data really changes)
  const clusterG = useRef<any>(null);   // supplier and customer pins, grouped by zoom
  const driverG = useRef<any>(null);
  const trailG = useRef<any>(null);
  const roadG = useRef<any>(null);
  const meG = useRef<any>(null);
  const fitted = useRef(false);
  const staticPts = useRef<LL[]>([]);
  const driverPts = useRef<LL[]>([]);
  const items = useRef<Item[]>([]);
  const dm = useRef(new Map<string, { mk: any; pos: LL; head: number; sig: string; st: { raf: number } }>());
  const trails = useRef(new Map<string, { pts: LL[]; line: any }>());
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const live = useRef({ agents, jobs, layers, selection, now, places, driverInfo, photos, stops, hubs, couriers, notes, soon });
  live.current = { agents, jobs, layers, selection, now, places, driverInfo, photos, stops, hubs, couriers, notes, soon };
  const [road, setRoad] = useState<RoadState>(null);
  const [tileState, setTileState] = useState<"backup" | "down" | null>(null);
  const [look, setLook] = useState<MapStyleKey>(() => { try { const v = localStorage.getItem("tl-map-style") as MapStyleKey | null; return v && MAP_STYLES.some(x => x.key === v) ? v : "streets"; } catch { return "streets"; } });
  const [lookOpen, setLookOpen] = useState(false);
  const baseOff = useRef<(() => void) | null>(null);
  const [radiusOn, setRadiusOn] = useState(false);
  const [radiusAt, setRadiusAt] = useState<LL | null>(null);
  const [follow, setFollow] = useState(false);
  const followRef = useRef(false); followRef.current = follow;
  const allPts = () => [...staticPts.current, ...driverPts.current];
  const maybeFit = () => {
    const m = map.current; const pts = allPts();
    if (m && !fitted.current && pts.length) { m.fitBounds(pts, { padding: [60, 60], maxZoom: 16 }); fitted.current = true; }
  };

  // Pins that are close together at this zoom become one count bubble. The selected pin is never hidden inside a group.
  const renderItems = () => {
    const m = map.current, g = clusterG.current;
    if (!m || !g) return;
    g.clearLayers();
    const z = m.getZoom();
    const groups: { c: [number, number]; list: Item[] }[] = [];
    for (const it of items.current) {
      if (it.sel || z >= 17) { groups.push({ c: [0, 0], list: [it] }); continue; }
      const p = m.project(it.ll, z);
      const hit = groups.find(gr => gr.list.length && !gr.list[0].sel && Math.hypot(gr.c[0] - p.x, gr.c[1] - p.y) < 34);
      if (hit) hit.list.push(it); else groups.push({ c: [p.x, p.y], list: [it] });
    }
    for (const gr of groups) {
      if (gr.list.length === 1) {
        const it = gr.list[0];
        const mk = L.marker(it.ll, { icon: it.icon(), title: it.title, keyboard: true, zIndexOffset: it.sel ? 800 : 0 }).addTo(g);
        mk.on("click", it.onClick);
      } else {
        const late = gr.list.some(x => x.late);
        const ll = L.latLngBounds(gr.list.map(x => x.ll)).getCenter();
        const mk = L.marker(ll, { icon: L.divIcon({ className: "ops-marker", iconSize: [38, 38], iconAnchor: [19, 19], html: `<div class="ops-cl${late ? " late" : ""}"><b>${gr.list.length}</b></div>` }), title: `${gr.list.length} places here. Tap to zoom in.`, keyboard: true }).addTo(g);
        mk.on("click", () => m.fitBounds(L.latLngBounds(gr.list.map(x => x.ll)), { padding: [70, 70], maxZoom: 18 }));
      }
    }
  };
  const renderRef = useRef(renderItems); renderRef.current = renderItems;

  useEffect(() => {
    if (!host.current || map.current) return;
    const m = L.map(host.current, { center: CITY, zoom: 12, zoomControl: false, attributionControl: true, zoomSnap: 1, zoomDelta: 1, wheelPxPerZoomLevel: 90 });
    L.control.zoom({ position: "bottomright" }).addTo(m);
    group.current = L.layerGroup().addTo(m); clusterG.current = L.layerGroup().addTo(m);
    trailG.current = L.layerGroup().addTo(m); roadG.current = L.layerGroup().addTo(m); driverG.current = L.layerGroup().addTo(m); meG.current = L.layerGroup().addTo(m);
    map.current = m;
    const labels = () => host.current?.classList.toggle("z-labels", m.getZoom() >= 15);
    labels();
    m.on("zoomend", () => { labels(); renderRef.current(); });
    m.on("dragstart", () => setFollow(false));
    const resize = new ResizeObserver(() => m.invalidateSize());
    resize.observe(host.current);
    const dmap = dm.current, tr = trails.current;
    return () => {
      resize.disconnect(); dmap.forEach(v => cancelAnimationFrame(v.st.raf)); dmap.clear(); tr.clear();
      m.remove(); map.current = null; group.current = clusterG.current = trailG.current = roadG.current = driverG.current = meG.current = null; fitted.current = false;
    };
  }, []);

  // The base map look (Streets, Satellite, ...). Swapped in place, so pins and routes stay exactly where they are.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    baseOff.current?.();
    baseOff.current = styledBase(L, m, look, { keepBuffer: 6, updateWhenIdle: false }, setTileState);
    try { localStorage.setItem("tl-map-style", look); } catch { /* private mode */ }
    return () => { baseOff.current?.(); baseOff.current = null; };
  }, [look]);

  // Day/night and the map look are set on the map element directly. Putting them in the JSX className would make React overwrite
  // the classes Leaflet put on that same element, which blanked the map until a refresh.
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const dark = night && (look === "streets" || look === "detail" || look === "light");
    el.classList.toggle("night", dark);
    for (const x of MAP_STYLES) el.classList.toggle(`look-${x.key}`, x.key === look);
  }, [night, look]);

  // ---- Shipments, suppliers, customers, hubs and routes. Redrawn only when something visible changes (not every second). ----
  const open = useMemo(() => jobs.filter(isOpen), [jobs]);
  const selJob = selection?.kind === "job" ? open.find(j => j.id === selection.id) : selection?.kind === "agent" ? open.find(j => j.agentId === selection.id) : undefined;
  const roadOn = !!(road && selJob && road.jobId === selJob.id && road.legs.length && road.legs.every(l => l.line));
  const r4 = (n: number | null) => (n == null ? 0 : Math.round(n * 1e4) / 1e4);
  const sig = JSON.stringify([
    layers, selection, roadOn,
    open.map(j => [j.id, j.status, j.agentId, isLate(j, now), soon[j.id] ?? 0, j.supplier.lat, j.supplier.lng, j.customer.lat, j.customer.lng, j.supplier.name, j.customer.name, j.customer.area, (stops[j.id] ?? []).map(x => [x.kind, x.status, x.lat, x.lng])]),
    places.map(x => [x.id, x.lat, x.lng, x.status, x.active, x.name, x.logo]),
    hubs.map(h => [h.id, h.lat, h.lng, h.active, h.waiting, h.name]),
    couriers.map(c => [c.id, c.lat, c.lng, c.name, c.bus]),
    open.filter(j => j.agentId).map(j => { const a = agents.find(x => x.id === j.agentId); return [j.id, r4(a?.lat ?? null), r4(a?.lng ?? null), a ? effectiveStatus(a, now) === "paused" : false]; }),
  ]);
  useEffect(() => {
    const m = map.current, g = group.current;
    if (!m || !g) return;
    const { agents, jobs, layers, selection, now, places, stops, hubs, couriers, soon } = live.current;
    g.clearLayers();
    const pts: LL[] = [];
    const its: Item[] = [];
    const byId = new Map(agents.map(a => [a.id, a]));
    const open = jobs.filter(isOpen);
    const picked = (jid: string, aid: string | null) => selection?.kind === "job" ? selection.id === jid : selection?.kind === "agent" ? selection.id === aid : false;

    // Routes first, so markers sit on top of them. The selected shipment is drawn on real roads once they arrive (see below).
    for (const j of open) {
      const a = j.agentId ? byId.get(j.agentId) : undefined;
      const late = isLate(j, now);
      const stale = a ? effectiveStatus(a, now) === "paused" : false;
      const hot = picked(j.id, j.agentId);
      if (hot && roadOn) continue;
      const toSupplier = { color: COLORS.toSupplier, weight: hot ? 3 : 2, opacity: hot ? 1 : 0.9 };
      const toCustomer = { color: late ? COLORS.late : COLORS.toCustomer, weight: hot ? 3 : 2, opacity: hot ? 1 : 0.9 };
      const trip = (stops[j.id] ?? []).filter(x => x.status !== "skipped");
      const pickups = trip.filter(x => x.kind === "pickup");
      const hubStop = trip.find(x => x.kind === "hub" && x.lat != null && x.lng != null);
      if (hubStop && pickups.length <= 1) {
        const hp: LL = [hubStop.lat as number, hubStop.lng as number];
        const from: LL | null = a?.lat != null && a.lng != null ? [a.lat, a.lng] : null;
        const sp = pickups.find(x => x.status === "pending" && x.lat != null && x.lng != null);
        let cur = from;
        if (sp) { const q: LL = [sp.lat as number, sp.lng as number]; if (cur) L.polyline([cur, q], toSupplier).addTo(g); cur = q; }
        if (cur) L.polyline([cur, hp], { ...toCustomer, dashArray: "4 5" }).addTo(g);
        continue;
      }
      if (pickups.length > 1) {
        const dropPt: LL = [j.customer.lat, j.customer.lng];
        const todo = pickups.filter(x => x.status === "pending" && x.lat != null && x.lng != null);
        const path: LL[] = [];
        if (a?.lat != null && a.lng != null) path.push([a.lat, a.lng]);
        for (const x of todo) path.push([x.lat as number, x.lng as number]);
        for (let i = 1; i < path.length; i++) {
          L.polyline([path[i - 1], path[i]], { ...toSupplier, ...(i === 1 && path.length > 1 && a?.lat != null ? {} : { dashArray: "4 5", weight: hot ? 2.5 : 1.5 }) }).addTo(g);
        }
        const last = path[path.length - 1] ?? (a?.lat != null && a.lng != null ? [a.lat, a.lng] as LL : null);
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

    // Collection hubs.
    if (layers.hubs !== false) {
      for (const h of hubs) {
        if (h.lat == null || h.lng == null || !h.active) continue;
        const mk = L.marker([h.lat, h.lng], { icon: badgeIcon({ img: null, text: "H", label: h.waiting > 0 ? `${h.name} · ${h.waiting} waiting` : h.name, ring: "#0c7a4d", selected: false, square: true }), title: `Hub: ${h.name}`, keyboard: true, zIndexOffset: 300 }).addTo(g);
        void mk; pts.push([h.lat, h.lng]);
      }
    }

    // Courier and bus company offices.
    if (layers.hubs !== false) {
      for (const c of couriers) {
        L.marker([c.lat, c.lng], { icon: badgeIcon({ img: null, text: c.bus ? "B" : "C", label: c.name, ring: "#b45309", selected: false, square: true }), title: `${c.bus ? "Bus company" : "Courier"} office: ${c.name}`, keyboard: true, zIndexOffset: 300 }).addTo(g);
        pts.push([c.lat, c.lng]);
      }
    }

    const shopNames = new Set<string>();
    if (layers.suppliers && !layers.lateOnly) {
      for (const sp of places) {
        if (sp.lat == null || sp.lng == null) continue;
        shopNames.add(sp.name);
        const ring = sp.status === "approved" && sp.active ? COLORS.supplier : COLORS.driverPaused;
        const sel = selection?.kind === "shop" && selection.id === sp.id;
        its.push({ key: `s${sp.id}`, ll: [sp.lat, sp.lng], sel, late: false, title: sp.name, onClick: () => onSelectRef.current({ kind: "shop", id: sp.id }), icon: () => badgeIcon({ img: logoUrl(sp.logo), text: initials(sp.name), label: sp.name, ring, selected: sel, square: true }) });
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
        its.push({ key: `p${j.id}`, ll: [j.supplier.lat, j.supplier.lng], sel, late: false, title: j.supplier.name, onClick: () => onSelectRef.current({ kind: "job", id: j.id }), icon: () => badgeIcon({ img: null, text: initials(j.supplier.name), label: j.supplier.name, ring: COLORS.supplier, selected: sel, square: true }) });
        pts.push([j.supplier.lat, j.supplier.lng]);
      }
    }
    if (layers.customers) {
      for (const j of open) {
        const late = isLate(j, now);
        if (layers.lateOnly && !late) continue;
        const sel = selection?.kind === "job" && selection.id === j.id;
        its.push({ key: `c${j.id}`, ll: [j.customer.lat, j.customer.lng], sel, late, title: `${j.customer.name}, ${j.customer.area}`, onClick: () => onSelectRef.current({ kind: "job", id: j.id }), icon: () => customerIcon(late, sel, !late && !!soon[j.id]) });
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
    staticPts.current = pts;
    items.current = its;
    renderRef.current();
    maybeFit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig]);

  // ---- Drivers: updated in place, glide to the new position, show heading and a short trail. ----
  const dsig = JSON.stringify([
    layers.drivers, layers.lateOnly, selection?.kind === "agent" ? selection.id : null,
    agents.map(a => [a.id, a.name, a.status, a.lat, a.lng, a.vehicle, effectiveStatus(a, now), a.jobId, notes[a.id] ?? "", layers.lateOnly && a.jobId ? isLate(jobs.find(j => j.id === a.jobId) ?? ({ status: "delivered" } as never), now) : 0, !!photos[a.id], driverInfo.find(d => d.id === a.id)?.verified ?? false]),
  ]);
  useEffect(() => {
    const m = map.current, g = driverG.current, tg = trailG.current;
    if (!m || !g || !tg) return;
    const { agents, jobs, layers, selection, now, driverInfo, photos, notes } = live.current;
    const want = new Set<string>(); const pts: LL[] = [];
    if (layers.drivers) {
      for (const a of agents) {
        if (a.lat == null || a.lng == null || a.status === "offline") continue;
        if (layers.lateOnly) { const job = jobs.find(j => j.id === a.jobId); if (!job || !isLate(job, now)) continue; }
        want.add(a.id);
        const pos: LL = [a.lat, a.lng];
        const sel = selection?.kind === "agent" && selection.id === a.id;
        const info = driverInfo.find(d => d.id === a.id);
        const st = effectiveStatus(a, now);
        const ring = st === "paused" ? COLORS.driverPaused : COLORS.driver;
        let cur = dm.current.get(a.id);
        const moved = cur ? kmBetween(cur.pos[0], cur.pos[1], pos[0], pos[1]) * 1000 : 0;
        const head = cur ? (moved > 6 ? bearing(cur.pos, pos) : cur.head) : -1;
        const isel = `${sel}|${ring}|${a.name}|${st}|${notes[a.id] ?? ""}|${!!photos[a.id]}|${!!info?.verified}|${head < 0 ? -1 : Math.round(head / 15)}`;
        const mkIcon = () => badgeIcon({ img: photos[a.id] ?? null, text: initials(a.name), label: `${a.name.split(" ")[0]} · ${notes[a.id] ?? AGENT_LABEL[st]}`, ring, selected: sel, tick: !!info?.verified, heading: head >= 0 && st !== "paused" && a.status !== "free" ? head : undefined });
        if (!cur) {
          const mk = L.marker(pos, { icon: mkIcon(), title: `${a.name}, ${a.vehicle}`, keyboard: true, zIndexOffset: 1000 }).addTo(g);
          mk.on("click", () => onSelectRef.current({ kind: "agent", id: a.id }));
          cur = { mk, pos, head, sig: isel, st: { raf: 0 } }; dm.current.set(a.id, cur);
        } else {
          if (cur.sig !== isel) { cur.mk.setIcon(mkIcon()); cur.sig = isel; }
          if (moved > 0.5) glide(cur.mk, pos, cur.st);
          cur.pos = pos; cur.head = head;
        }
        pts.push(pos);
        // Trail: the last few minutes of the driver's path.
        let t = trails.current.get(a.id);
        if (!t) { t = { pts: [pos], line: L.polyline([pos], { color: ring, weight: 2, opacity: 0.45, dashArray: "2 6", interactive: false }).addTo(tg) }; trails.current.set(a.id, t); }
        else { const last = t.pts[t.pts.length - 1]; if (kmBetween(last[0], last[1], pos[0], pos[1]) * 1000 > 8) { t.pts.push(pos); if (t.pts.length > 16) t.pts.shift(); t.line.setLatLngs(t.pts); } t.line.setStyle({ color: ring }); }
        if (followRef.current && sel) m.panTo(pos, { animate: !reduced(), duration: 0.8 });
      }
    }
    dm.current.forEach((v, id) => { if (!want.has(id)) { cancelAnimationFrame(v.st.raf); g.removeLayer(v.mk); dm.current.delete(id); } });
    trails.current.forEach((v, id) => { if (!want.has(id)) { tg.removeLayer(v.line); trails.current.delete(id); } });
    driverPts.current = pts;
    maybeFit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dsig]);

  // ---- Real roads for the selected shipment only (cached; falls back to the straight lines when the router is unavailable). ----
  const roadPath = useMemo(() => {
    if (!selJob) return null;
    const a = selJob.agentId ? agents.find(x => x.id === selJob.agentId) : undefined;
    const trip = (stops[selJob.id] ?? []).filter(x => x.status !== "skipped");
    const pend = trip.filter(x => x.kind === "pickup" && x.status === "pending" && x.lat != null && x.lng != null).map(x => [x.lat as number, x.lng as number] as LL);
    const hub = trip.find(x => x.kind === "hub" && x.lat != null && x.lng != null);
    const end: LL = hub ? [hub.lat as number, hub.lng as number] : [selJob.customer.lat, selJob.customer.lng];
    const ups: LL[] = selJob.status === "picked_up" ? [] : pend.length ? pend : trip.some(x => x.kind === "pickup") ? [] : [[selJob.supplier.lat, selJob.supplier.lng]];
    const start: LL | null = a?.lat != null && a.lng != null ? [a.lat, a.lng] : ups.length ? null : null;
    const seq: { ll: LL; to: "sup" | "cus" }[] = [...ups.map(ll => ({ ll, to: "sup" as const })), { ll: end, to: "cus" as const }];
    const from: LL | null = start ?? (selJob.status === "waiting" ? [selJob.supplier.lat, selJob.supplier.lng] : null);
    if (!from) return null;
    const legs: { a: LL; b: LL; to: "sup" | "cus" }[] = [];
    let prev = from;
    const list = selJob.status === "waiting" ? seq.filter(x => x.to === "cus") : seq;
    for (const x of list) { legs.push({ a: prev, b: x.ll, to: x.to }); prev = x.ll; }
    return { id: selJob.id, legs };
  }, [selJob, agents, stops]);
  const roadKey = roadPath ? JSON.stringify([roadPath.id, roadPath.legs.map(l => [l.a[0].toFixed(3), l.a[1].toFixed(3), l.b[0].toFixed(3), l.b[1].toFixed(3), l.to])]) : "";
  useEffect(() => {
    if (!roadPath || !roadPath.legs.length) { setRoad(null); return; }
    const ac = new AbortController();
    void Promise.all(roadPath.legs.slice(0, 5).map(l => fetchRoad(l.a, l.b, ac.signal))).then((res: (RoadLeg | null)[]) => {
      if (ac.signal.aborted) return;
      const ok = res.every(Boolean);
      setRoad(ok ? { jobId: roadPath.id, legs: roadPath.legs.slice(0, 5).map((l, i) => ({ to: l.to, line: res[i]!.line })), km: res.reduce((s, r) => s + (r?.km ?? 0), 0), min: res.reduce((s, r) => s + (r?.min ?? 0), 0) } : null);
    });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roadKey]);
  useEffect(() => {
    const g = roadG.current; if (!g) return;
    g.clearLayers();
    if (!roadOn || !road) return;
    const j = jobs.find(x => x.id === road.jobId); const late = j ? isLate(j, now) : false;
    road.legs.forEach(l => { if (l.line) L.polyline(l.line, { color: l.to === "sup" ? COLORS.toSupplier : late ? COLORS.late : COLORS.toCustomer, weight: 4, opacity: 0.95, lineCap: "round", lineJoin: "round" }).addTo(g); });
    const last = road.legs[road.legs.length - 1]?.line; if (last && last.length) {
      const mid = last[Math.floor(last.length / 2)];
      L.marker(mid, { interactive: false, icon: L.divIcon({ className: "ops-marker", iconSize: [0, 0], html: `<div class="ops-eta${late ? " late" : ""}">${road.km.toFixed(1)} km · about ${road.min} min</div>` }) }).addTo(g);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [road, roadOn, selection]);

  const locate = () => {
    const m = map.current; if (!m || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(p => {
      meG.current?.clearLayers();
      const ll: LL = [p.coords.latitude, p.coords.longitude];
      L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: "#2f6fd6", fillOpacity: 1 }).addTo(meG.current);
      L.circle(ll, { radius: Math.min(p.coords.accuracy, 500), color: "#2f6fd6", weight: 1, fillOpacity: 0.08 }).addTo(meG.current);
      m.setView(ll, Math.max(m.getZoom(), 15));
    }, () => undefined, { enableHighAccuracy: true, timeout: 12000 });
  };
  const fitAll = () => { const pts = allPts(); if (map.current && pts.length) map.current.fitBounds(pts, { padding: [60, 60], maxZoom: 16 }); };

  // Nearest-driver suggestion: dashed lines from the pickup to each suggested driver, with the distance.
  const suggSig = JSON.stringify([suggest, suggest ? agents.filter(a => suggest.items.some(i => i.id === a.id)).map(a => [a.id, r4(a.lat), r4(a.lng)]) : 0]);
  const suggG = useRef<any>(null);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (!suggG.current) suggG.current = L.layerGroup().addTo(m);
    const g = suggG.current; g.clearLayers();
    if (!suggest) return;
    L.circleMarker([suggest.from.lat, suggest.from.lng], { radius: 7, color: "#fff", weight: 3, fillColor: "#e08a00", fillOpacity: 1 }).addTo(g);
    suggest.items.forEach((it, i) => {
      const a = live.current.agents.find(x => x.id === it.id); if (!a || a.lat == null || a.lng == null) return;
      L.polyline([[suggest.from.lat, suggest.from.lng], [a.lat, a.lng]], { color: "#e08a00", weight: i === 0 ? 4 : 2.5, opacity: i === 0 ? 0.95 : 0.6, dashArray: "6 7", interactive: false }).addTo(g);
      L.circleMarker([a.lat, a.lng], { radius: 17, color: "#e08a00", weight: i === 0 ? 3 : 2, fillOpacity: 0, interactive: false }).addTo(g)
        .bindTooltip(`${i + 1}. ${it.km.toFixed(1)} km`, { permanent: true, direction: "top", className: "ops-sug", offset: [0, -14] });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggSig]);

  // City and area overlay: red = orders waiting and no driver online, amber = busy, green = covered.
  const zoneG = useRef<any>(null);
  const zoneSig = JSON.stringify([layers.zones, zones]);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (!zoneG.current) { m.createPane("zones"); m.getPane("zones").style.zIndex = "250"; zoneG.current = L.layerGroup().addTo(m); }
    const g = zoneG.current; g.clearLayers();
    if (!layers.zones) return;
    for (const z of zones) {
      const none = z.drivers === 0 && (z.open > 0 || z.waiting > 0);
      const busy = z.waiting > 0 || (z.drivers != null && z.drivers > 0 && z.open > z.drivers * 2);
      const c = none ? "#c0392b" : busy ? "#e08a00" : "#1f8f5f";
      const circle = L.circle([z.lat, z.lng], { radius: z.radiusKm * 1000, pane: "zones", color: c, weight: z.kind === "city" ? 2 : 1.5, dashArray: z.kind === "area" ? "4 6" : undefined, fillColor: c, fillOpacity: z.kind === "city" ? 0.07 : 0.1, interactive: true }).addTo(g);
      circle.bindTooltip(`<b>${esc(z.name)}</b><br>${z.open} open · ${z.waiting} need a driver${z.drivers != null ? ` · ${z.drivers} driver${z.drivers === 1 ? "" : "s"} online` : ""}`, { sticky: true, className: "ops-zt" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoneSig]);

  // Radius tool: tap the map to see which drivers are within 1, 3 and 5 km.
  const radG = useRef<any>(null);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (!radG.current) radG.current = L.layerGroup().addTo(m);
    const g = radG.current; g.clearLayers();
    if (!radiusOn) return;
    const click = (e: any) => setRadiusAt([e.latlng.lat, e.latlng.lng]);
    m.on("click", click); m.getContainer().style.cursor = "crosshair";
    if (radiusAt) { L.circleMarker(radiusAt, { radius: 6, color: "#fff", weight: 3, fillColor: "#0b1f3a", fillOpacity: 1, interactive: false }).addTo(g); [1, 3, 5].forEach(r => L.circle(radiusAt, { radius: r * 1000, color: "#0b1f3a", weight: 1.5, dashArray: "5 6", fillOpacity: 0.03, interactive: false }).addTo(g)); }
    return () => { m.off("click", click); m.getContainer().style.cursor = ""; };
  }, [radiusOn, radiusAt]);
  const inRadius = useMemo(() => {
    if (!radiusOn || !radiusAt) return null;
    const rows = agents.filter(a => a.lat != null && a.lng != null && a.status !== "offline").map(a => ({ a, d: kmBetween(radiusAt[0], radiusAt[1], a.lat as number, a.lng as number) })).sort((x, y) => x.d - y.d);
    return [1, 3, 5].map(r => ({ r, list: rows.filter(x => x.d <= r) }));
  }, [radiusOn, radiusAt, agents]);

  // Delivery replay: route driven so far and the driver's position at the chosen moment.
  const repG = useRef<any>(null);
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (!repG.current) repG.current = L.layerGroup().addTo(m);
    const g = repG.current; g.clearLayers();
    if (!replay || !replay.points.length) return;
    const pts = replay.points.slice(0, replay.idx + 1).map(p => [p[0], p[1]] as LL);
    L.polyline(replay.points.map(p => [p[0], p[1]] as LL), { color: "#8a968f", weight: 3, opacity: 0.5, dashArray: "3 7", interactive: false }).addTo(g);
    L.polyline(pts, { color: "#5b9bf0", weight: 5, opacity: 0.9, interactive: false }).addTo(g);
    const cur = pts[pts.length - 1];
    L.circleMarker(cur, { radius: 9, color: "#fff", weight: 3, fillColor: "#5b9bf0", fillOpacity: 1, interactive: false }).addTo(g);
    if (replay.idx === 0) m.fitBounds(replay.points.map(p => [p[0], p[1]] as LL), { padding: [80, 80], maxZoom: 16 });
  }, [replay]);

  // Search results and the like fly the map to a point.
  useEffect(() => {
    const m = map.current; if (!m || !focus) return;
    m.setView([focus.lat, focus.lng], focus.zoom ?? Math.max(m.getZoom(), 15));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.key]);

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
      if (allPts().length) { m.fitBounds(allPts(), { padding: [60, 60], maxZoom: 16, animate: false }); if (tilt) m.setZoom(Math.min(17, m.getZoom() + 1), { animate: false }); }
    }, 80);
    return () => clearTimeout(t);
  }, [tilt]);

  return (
    <div className={`ops-map-wrap${tilt ? " tilt" : ""}`}>
      <div ref={host} className="ops-map" role="application" aria-label="Live map of drivers, suppliers and customers" />
      {tilt && <div className="ops-sky" aria-hidden="true" />}
      {tileState && <div className="ops-tilenote" role="status">{tileState === "backup" ? "The main map provider is not answering. Using the backup map." : "Map pictures are not loading. Pins and data still work."}</div>}
      {inRadius && (
        <div className="ops-rad" role="status">
          {inRadius.map(x => <div key={x.r}><b>{x.r} km</b><span>{x.list.length === 0 ? "no drivers" : x.list.slice(0, 3).map(y => `${y.a.name.split(" ")[0]} ${y.d.toFixed(1)}`).join(", ") + (x.list.length > 3 ? ` +${x.list.length - 3}` : "")}</span></div>)}
        </div>)}
      {radiusOn && !radiusAt && <div className="ops-rad hint" role="status">Tap the map to measure from that point</div>}
      <div className="ops-tools" role="group" aria-label="Map tools">
        <button type="button" className={lookOpen ? "on" : ""} aria-expanded={lookOpen} onClick={() => setLookOpen(v => !v)} aria-label="Map style" title="Map style"><LayersIcon size={18} /></button>
        <button type="button" onClick={fitAll} aria-label="Fit everything on screen" title="Fit all"><Maximize size={18} /></button>
        {selection?.kind === "agent" && <button type="button" className={follow ? "on" : ""} aria-pressed={follow} onClick={() => setFollow(v => !v)} aria-label={follow ? "Stop following the driver" : "Follow this driver"} title="Follow driver"><Footprints size={18} /></button>}
        <button type="button" className={radiusOn ? "on" : ""} aria-pressed={radiusOn} onClick={() => { setRadiusOn(v => !v); setRadiusAt(null); }} aria-label="Radius tool: drivers near a point" title="Radius: drivers within 1, 3, 5 km"><CircleDot size={18} /></button>
        <button type="button" onClick={locate} aria-label="Show my location" title="My location"><Locate size={18} /></button>
      </div>
      {lookOpen && (
        <div className="ops-looks" role="menu" aria-label="Map style">
          <header>Map style</header>
          {MAP_STYLES.map(x => <button key={x.key} role="menuitemradio" aria-checked={look === x.key} className={look === x.key ? "on" : ""} onClick={() => { setLook(x.key); setLookOpen(false); }}><i style={{ background: x.swatch }} /><span><b>{x.label}</b><small>{x.hint}</small></span>{look === x.key && <Check size={16} />}</button>)}
        </div>)}
      {tilt && (
        <div className="ops-zoom3d" role="group" aria-label="Map zoom">
          <button type="button" aria-label="Zoom in" onClick={() => map.current?.zoomIn()}>+</button>
          <button type="button" aria-label="Zoom out" onClick={() => map.current?.zoomOut()}>−</button>
        </div>)}
    </div>
  );
}
