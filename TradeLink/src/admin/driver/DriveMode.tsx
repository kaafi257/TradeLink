import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { BatteryLow, Box, ChevronUp, Moon, Sun, Volume2, VolumeX, WifiOff, ArrowUp, ArrowUpLeft, ArrowUpRight, Clock, Compass, CornerUpLeft, CornerUpRight, Flag, LocateFixed, MapPin, Minus, PhoneCall, Plus, RotateCw, Route as RouteIcon, X } from "lucide-react";
import { distanceKm } from "../../lib/gps";
import { etb, navUrl, type Pt } from "./types";
import { baseLayer, routeUrl } from "../../lib/mapConfig";

type Ll = [number, number];
type Instr = { text: string; road: string; at: Ll; icon: "straight" | "left" | "right" | "slight-left" | "slight-right" | "uturn" | "round" | "arrive" };
type Route = { line: Ll[]; km: number; min: number; steps: Instr[]; from: Ll; startRoad: string };

/** Plain-language turn text from an OSRM step. */
function describe(type: string, modifier: string | undefined, name: string): Pick<Instr, "text" | "icon"> {
  const on = name ? ` onto ${name}` : "";
  const m = modifier ?? "";
  const dir = m.includes("left") ? "left" : m.includes("right") ? "right" : "";
  const slight = m.includes("slight");
  const sharp = m.includes("sharp");
  if (type === "arrive") return { text: "Arrive at your stop", icon: "arrive" };
  if (type === "roundabout" || type === "rotary" || type === "roundabout turn") return { text: `Take the roundabout${on}`, icon: "round" };
  if (m === "uturn") return { text: "Make a U-turn", icon: "uturn" };
  if (dir) return { text: `${slight ? "Bear" : sharp ? "Sharp" : "Turn"} ${dir}${on}`, icon: slight ? (dir === "left" ? "slight-left" : "slight-right") : dir === "left" ? "left" : "right" };
  return { text: name ? `Continue on ${name}` : "Continue straight", icon: "straight" };
}

async function fetchRoute(a: Ll, b: Ll, signal: AbortSignal): Promise<Route | null> {
  try {
    const url = routeUrl(a, b);
    const r = await fetch(url, { signal });
    if (!r.ok) return null;
    const j = await r.json();
    const rt = j?.routes?.[0];
    if (!rt?.geometry?.coordinates?.length) return null;
    const steps: Instr[] = (rt.legs?.[0]?.steps ?? []).slice(1).map((s: { maneuver: { type: string; modifier?: string; location: [number, number] }; name?: string }) => ({
      ...describe(s.maneuver.type, s.maneuver.modifier, s.name ?? ""), road: s.name ?? "", at: [s.maneuver.location[1], s.maneuver.location[0]] as Ll,
    }));
    return { line: rt.geometry.coordinates.map((c: [number, number]) => [c[1], c[0]] as Ll), km: rt.distance / 1000, min: Math.max(1, Math.round(rt.duration / 60)), steps, from: a, startRoad: rt.legs?.[0]?.steps?.[0]?.name ?? "" };
  } catch { return null; }
}

const dot = (bg: string, pulse = false) => L.divIcon({ className: "", iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="dm-dot${pulse ? " pulse" : ""}" style="background:${bg}"></div>` });
const arrow = () => L.divIcon({ className: "", iconSize: [44, 44], iconAnchor: [22, 22], html: `<div class="dm-arrow" id="dm-arrow"><i class="dm-halo"></i><svg width="44" height="44" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 7 L50 53 L32 43 L14 53 Z" fill="#1d6fe8" stroke="#fff" stroke-width="4.5" stroke-linejoin="round"/><path d="M32 7 L32 43 L14 53 Z" fill="#0f55c0"/></svg></div>` });
const destPin = () => L.divIcon({ className: "", iconSize: [36, 36], iconAnchor: [18, 18], html: `<div class="dm-dpin"><i></i><b><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 22V4"/><path d="M5 4h12l-2.5 4L17 12H5"/></svg></b></div>` });
/** Compass bearing in degrees from a to b. */
const bearing = (a: Ll, b: Ll) => { const r = Math.PI / 180, y = Math.sin((b[1] - a[1]) * r) * Math.cos(b[0] * r), x = Math.cos(a[0] * r) * Math.sin(b[0] * r) - Math.sin(a[0] * r) * Math.cos(b[0] * r) * Math.cos((b[1] - a[1]) * r); return (Math.atan2(y, x) / r + 360) % 360; };
const Icon = ({ k }: { k: Instr["icon"] }) => k === "left" ? <CornerUpLeft size={30} /> : k === "right" ? <CornerUpRight size={30} /> : k === "slight-left" ? <ArrowUpLeft size={30} /> : k === "slight-right" ? <ArrowUpRight size={30} /> : k === "uturn" || k === "round" ? <RotateCw size={28} /> : k === "arrive" ? <Flag size={28} /> : <ArrowUp size={30} />;
/** Metres from a point to the nearest part of the route line (flat-earth maths, fine for city distances). */
function offRouteM(p: Ll, line: Ll[]) {
  const kx = 111320 * Math.cos(p[0] * Math.PI / 180), ky = 110540;
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const ax = (line[i][1] - p[1]) * kx, ay = (line[i][0] - p[0]) * ky, bx = (line[i + 1][1] - p[1]) * kx, by = (line[i + 1][0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
/** Index of the route segment the driver is on (flat-earth maths). Used to hide the part of the road already driven. */
function nearestSeg(p: Ll, line: Ll[]) {
  const kx = 111320 * Math.cos(p[0] * Math.PI / 180), ky = 110540;
  let best = Infinity, at = 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const ax = (line[i][1] - p[1]) * kx, ay = (line[i][0] - p[0]) * ky, bx = (line[i + 1][1] - p[1]) * kx, by = (line[i + 1][0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) { best = d; at = i; }
  }
  return best < 60 ? at : -1;
}
const SAVED = "tl-drive-route";
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
const fmtKm = (km: number) => (km < 1 ? `${Math.max(10, Math.round(km * 100) * 10)} m` : `${km.toFixed(1)} km`);

/** Full-screen drive view: live map, road route, next turn, and the next-step button. Stays inside Ashawa Online: no Google Maps needed. */
export default function DriveMode({ target, stopInfo, label, sub, ref_, fee, phone, here, hidden, onClose, onCannot, children }: {
  target: Pt; stopInfo?: string; label: string; sub: string; ref_: string; fee: number | null; phone: string | null; here: Ll | null; hidden: boolean;
  onClose: () => void; onCannot: () => void; children: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const layers = useRef<{ route?: any; casing?: any; dash?: any; me?: any; to?: any }>({});
  const [pos, setPos] = useState<Ll | null>(here);
  const [route, setRoute] = useState<Route | null>(() => {
    try { const v = JSON.parse(localStorage.getItem(SAVED) || "null"); if (v && Math.abs(v.lat - target.lat) < 1e-6 && Math.abs(v.lng - target.lng) < 1e-6 && Date.now() - v.at < 2 * 3600_000) return v.route as Route; } catch { /* ignore */ }
    return null;
  });
  const [offline, setOffline] = useState(false);
  const [follow, setFollow] = useState(true);
  const [idx, setIdx] = useState(0);
  const [gpsErr, setGpsErr] = useState("");
  const [more, setMore] = useState(false);
  const [muted, setMuted] = useState(() => { try { return localStorage.getItem("tl-drive-mute") === "1"; } catch { return false; } });
  const [skin, setSkin] = useState<"auto" | "night" | "day">(() => { try { return (localStorage.getItem("tl-drive-skin") as "auto" | "night" | "day") || "auto"; } catch { return "auto"; } });
  const [clockNow, setClockNow] = useState(Date.now());
  const [rerouting, setRerouting] = useState(false);
  const [bat, setBat] = useState<{ level: number; charging: boolean } | null>(null);
  const routeId = useRef(0);
  const said = useRef(new Set<string>());
  const offCount = useRef(0);
  // 3D view: the map tilts and turns so the road ahead points up, like a car navigation screen. 2D is the flat north-up map.
  const [tilt, setTilt] = useState(() => { try { return localStorage.getItem("tl-drive-3d") !== "0"; } catch { return true; } });
  const [rot, setRot] = useState(0); // travel heading
  const [view, setView] = useState(0); // how far the map is turned; follows the heading unless the driver turns it by hand
  const [auto, setAuto] = useState(true);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const prevPos = useRef<Ll | null>(null);
  const last = useRef<{ at: number; pos: Ll | null }>({ at: 0, pos: null });
  const dest: Ll = [target.lat, target.lng];
  // Auto-hide: while the car is moving the trip details fold away so the road and the next turn stay clear. They come back when the car stops or reaches the stop.
  const [speed, setSpeed] = useState(0); // smoothed, metres per second
  const [moving, setMoving] = useState(false);
  const [peek, setPeek] = useState(false);
  const [autoHide, setAutoHide] = useState(() => { try { return localStorage.getItem("tl-drive-autohide") !== "0"; } catch { return true; } });
  const followRef = useRef(true);
  const shown = useRef<Ll | null>(null);
  const fix = useRef<{ pos: Ll; at: number } | null>(null);
  const mv = useRef<{ now: number; want?: boolean; since: number; zoomAt: number }>({ now: 0, since: 0, zoomAt: 0 });
  const rawSpeed = useRef(0);
  const startZoomed = useRef(false);
  const manualZoom = useRef(false); // the driver chose a zoom by hand: stop auto-zoom until they tap Centre on me
  const zoomBand = useRef(0);

  // Voice directions use the phone's own voice. Muting is remembered.
  const speak = useCallback((t: string) => {
    if (muted || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try { const u = new SpeechSynthesisUtterance(t); u.rate = 1; window.speechSynthesis.cancel(); window.speechSynthesis.speak(u); } catch { /* no voice on this phone */ }
  }, [muted]);
  useEffect(() => () => { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }, []);
  useEffect(() => { try { localStorage.setItem("tl-drive-mute", muted ? "1" : "0"); } catch { /* optional */ } if (muted) { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } } }, [muted]);
  // Battery: below 20% and not charging, ask the phone to do less work.
  useEffect(() => {
    type B = { level: number; charging: boolean; addEventListener: (e: string, f: () => void) => void; removeEventListener: (e: string, f: () => void) => void };
    let b: B | null = null; let dead = false;
    const read = () => { if (b && !dead) setBat({ level: b.level, charging: b.charging }); };
    const nav = navigator as unknown as { getBattery?: () => Promise<B> };
    void nav.getBattery?.().then(x => { b = x; read(); x.addEventListener("levelchange", read); x.addEventListener("chargingchange", read); }).catch(() => undefined);
    return () => { dead = true; b?.removeEventListener("levelchange", read); b?.removeEventListener("chargingchange", read); };
  }, []);
  const lowBat = !!bat && !bat.charging && bat.level <= 0.2;
  const refreshMs = lowBat ? 90_000 : 45_000;
  useEffect(() => { if (lowBat) setTilt(false); }, [lowBat]);
  useEffect(() => { const t = setInterval(() => setClockNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const hour = new Date(clockNow).getHours() + new Date(clockNow).getMinutes() / 60;
  const night = skin === "night" || (skin === "auto" && (hour >= 18.5 || hour < 5.5));
  const cycleSkin = () => setSkin(v => { const n = v === "auto" ? "night" : v === "night" ? "day" : "auto"; try { localStorage.setItem("tl-drive-skin", n); } catch { /* optional */ } return n; });

  // Live position
  useEffect(() => {
    if (!navigator.geolocation) { setGpsErr("This device cannot share its location."); return; }
    const id = navigator.geolocation.watchPosition(
      p => {
        setGpsErr(""); const np: Ll = [p.coords.latitude, p.coords.longitude];
        const t = Date.now();
        let sp = p.coords.speed != null && Number.isFinite(p.coords.speed) ? p.coords.speed : null;
        if (sp == null) sp = fix.current && t > fix.current.at ? (distanceKm(fix.current.pos[0], fix.current.pos[1], np[0], np[1]) * 1000) / ((t - fix.current.at) / 1000) : 0;
        fix.current = { pos: np, at: t }; rawSpeed.current = Math.max(0, sp); setSpeed(v => v * 0.7 + Math.max(0, sp!) * 0.3);
        const h = p.coords.heading != null && Number.isFinite(p.coords.heading) && (p.coords.speed ?? 0) > 1 ? p.coords.heading
          : prevPos.current && distanceKm(prevPos.current[0], prevPos.current[1], np[0], np[1]) * 1000 > 6 ? bearing(prevPos.current, np) : null;
        if (h != null) { setRot(r => { let d = ((h - (r % 360)) % 360 + 540) % 360 - 180; return r + d; }); prevPos.current = np; } else if (!prevPos.current) prevPos.current = np;
        setPos(np);
      },
      e => setGpsErr(e.code === 1 ? "Location is off. Allow location for this site to see your position." : "Finding your location…"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 });
    return () => navigator.geolocation.clearWatch(id);
  }, []);

  // Moving: above about 9 km/h for 3 s. Stopped: below about 3.6 km/h for 4 s. No fix for 6 s counts as stopped.
  useEffect(() => {
    const id = setInterval(() => {
      const t = Date.now(); const sp = fix.current && t - fix.current.at < 6000 ? rawSpeed.current : 0;
      const m = mv.current; const want = sp > 2.5 ? true : sp < 1 ? false : m.now === 1;
      if (want === (m.now === 1)) { m.want = undefined; return; }
      if (m.want !== want) { m.want = want; m.since = t; } else if (t - m.since >= (want ? 3000 : 4000)) { m.now = want ? 1 : 0; m.want = undefined; setMoving(want); if (!want) setPeek(false); }
    }, 1000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => { if (!peek) return; const t = setTimeout(() => setPeek(false), 12000); return () => clearTimeout(t); }, [peek]);
  useEffect(() => { try { localStorage.setItem("tl-drive-autohide", autoHide ? "1" : "0"); } catch { /* optional */ } }, [autoHide]);
  useEffect(() => { followRef.current = follow; }, [follow]);

  // Keep the screen awake while driving
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null; let dead = false;
    const ask = async () => { try { const wl = (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }).wakeLock; if (wl && !dead) lock = await wl.request("screen"); } catch { /* not supported or refused */ } };
    void ask();
    const vis = () => { if (document.visibilityState === "visible") void ask(); };
    document.addEventListener("visibilitychange", vis);
    return () => { dead = true; document.removeEventListener("visibilitychange", vis); void lock?.release().catch(() => undefined); };
  }, []);

  // Page does not scroll behind the drive view; Escape closes it
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", key); };
  }, [onClose]);

  // Map
  useEffect(() => {
    if (!host.current) return;
    const m = L.map(host.current, { center: dest, zoom: 15, zoomControl: false, zoomAnimation: false, markerZoomAnimation: false, zoomSnap: 1, attributionControl: true });
    baseLayer(L, { keepBuffer: 4 }).addTo(m);
    layers.current.to = L.marker(dest, { icon: destPin(), zIndexOffset: 400 }).addTo(m);
    m.on("dragstart", () => setFollow(false));
    map.current = m; setTimeout(() => m.invalidateSize(), 60);
    // The drive view is hidden while the scanner or a sheet is open. When it comes back (or the phone turns) the map must measure
    // itself again, otherwise it only loads pictures for a small area and the far edge of the tilted 3D map stays empty.
    const el = host.current;
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (el.offsetWidth > 0) m.invalidateSize({ animate: false }); }) : null;
    ro?.observe(el);
    return () => { ro?.disconnect(); m.remove(); map.current = null; layers.current = {}; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.lat, target.lng]);

  // Road route: first fix, then every 45 s or when the driver has moved 120 m
  const load = useCallback(async (from: Ll) => {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
    const r = await fetchRoute(from, dest, ac.signal); clearTimeout(t);
    last.current = { at: Date.now(), pos: from };
    if (r) {
      routeId.current++; setRoute(r); setOffline(false); setIdx(0);
      try { const k = Math.max(1, Math.ceil(r.line.length / 400)); localStorage.setItem(SAVED, JSON.stringify({ lat: dest[0], lng: dest[1], at: Date.now(), route: { ...r, line: r.line.filter((_, i) => i % k === 0 || i === r.line.length - 1) } })); } catch { /* optional */ }
    } else setOffline(true);
    return !!r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.lat, target.lng]);
  useEffect(() => {
    if (!pos) return;
    const moved = last.current.pos ? distanceKm(last.current.pos[0], last.current.pos[1], pos[0], pos[1]) * 1000 : Infinity;
    // Off the road for two fixes in a row: ask for a new route at once (not more than once every 8 s).
    if (route && offRouteM(pos, route.line) > 70) offCount.current++; else offCount.current = 0;
    if (offCount.current >= 2 && Date.now() - last.current.at > 8000) { offCount.current = 0; setRerouting(true); void load(pos).then(ok => { setRerouting(false); if (ok) speak("Re-routing. Follow the new route."); }); return; }
    if (moved > (lowBat ? 250 : 120) || Date.now() - last.current.at > refreshMs) void load(pos);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, load]);
  useEffect(() => { const t = setInterval(() => { if (pos && Date.now() - last.current.at > refreshMs) void load(pos); }, 15000); return () => clearInterval(t); }, [pos, load, refreshMs]);

  // Draw the route and the driver
  useEffect(() => {
    const m = map.current; if (!m) return;
    layers.current.route?.remove(); layers.current.casing?.remove(); layers.current.dash?.remove();
    const line: Ll[] = route?.line ?? (pos ? [pos, dest] : []);
    if (line.length > 1) {
      // Green road with a dark edge and a white centre dash, so it looks like a lit lane and not like the blue map roads.
      layers.current.casing = L.polyline(line, { color: "#0a5c3a", weight: tilt ? 12 : 9, opacity: 0.95, lineJoin: "round", lineCap: "round" }).addTo(m);
      layers.current.route = L.polyline(line, { color: "#19c37d", weight: tilt ? 8 : 6, opacity: 1, dashArray: route ? undefined : "2 10", lineCap: "round", lineJoin: "round" }).addTo(m);
      if (route) layers.current.dash = L.polyline(line, { color: "#fff", weight: 2, opacity: 0.9, dashArray: "8 10", lineCap: "butt", lineJoin: "round" }).addTo(m);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, pos === null, tilt]);
  // Only the road still ahead is drawn: the part already driven disappears behind the arrow.
  useEffect(() => {
    if (!route || !pos) return;
    const i = nearestSeg(pos, route.line); if (i < 0) return;
    const ahead: Ll[] = [pos, ...route.line.slice(i + 1)];
    layers.current.casing?.setLatLngs(ahead); layers.current.route?.setLatLngs(ahead); layers.current.dash?.setLatLngs(ahead);
  }, [pos, route, tilt]);
  // The driver glides from one GPS fix to the next (about a second) instead of jumping, and the map stays centred on the driver while following.
  useEffect(() => {
    const m = map.current; if (!m || !pos) return;
    const from: Ll = shown.current ?? pos; const t0 = performance.now(); let raf = 0;
    const frame = (t: number) => {
      const k = Math.min(1, (t - t0) / 900);
      const p: Ll = [from[0] + (pos[0] - from[0]) * k, from[1] + (pos[1] - from[1]) * k];
      shown.current = p;
      if (!layers.current.me) layers.current.me = L.marker(p, { icon: tilt ? arrow() : dot("#1479c2", true), zIndexOffset: 500 }).addTo(m); else layers.current.me.setLatLng(p);
      if (followRef.current) { const z = m.getZoom(); m.setView(p, !startZoomed.current && z < 16 ? 16 : z, { animate: false }); startZoomed.current = true; }
      if (k < 1) raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pos, follow]);
  // 3D: zoom in a little when slow and out when fast, so the next turn is always in view. At most one change every 10 s.
  // Bands with a margin so the zoom does not flip back and forth around a threshold.
  useEffect(() => {
    const m = map.current; if (!m || !tilt) return;
    const cur = zoomBand.current; let nb = cur;
    if (cur === 0 && speed > 9) nb = speed > 18 ? 2 : 1; else if (cur === 1) nb = speed > 18 ? 2 : speed < 6 ? 0 : 1; else if (cur === 2 && speed < 15) nb = speed < 6 ? 0 : 1;
    if (nb === cur) return;
    zoomBand.current = nb;
    if (manualZoom.current || !followRef.current || Date.now() - mv.current.zoomAt < 10000) return;
    mv.current.zoomAt = Date.now(); m.setZoom([17, 16, 15][nb], { animate: false });
  }, [speed, tilt]);
  // Coming back from the scanner or a sheet: measure the map again once it is visible.
  useEffect(() => { if (!hidden) { const t = setTimeout(() => map.current?.invalidateSize({ animate: false }), 50); return () => clearTimeout(t); } }, [hidden]);
  // Switching 2D / 3D: swap the driver icon, lock panning in 3D (the map follows the driver), and let Leaflet measure its new size.
  useEffect(() => {
    const m = map.current; if (!m) return;
    layers.current.me?.setIcon(tilt ? arrow() : dot("#1479c2", true));
    const h = [m.dragging, m.touchZoom, m.doubleClickZoom];
    h.forEach(x => (tilt ? x.disable() : x.enable()));
    if (tilt) setFollow(true);
    setTimeout(() => { m.invalidateSize(); if (pos) m.setView(pos, Math.max(m.getZoom(), 16), { animate: false }); }, 80);
    try { localStorage.setItem("tl-drive-3d", tilt ? "1" : "0"); } catch { /* optional */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tilt]);
  useEffect(() => {
    const a = document.getElementById("dm-arrow"); if (a) a.style.transform = tilt ? `rotate(${rot}deg)` : "none";
  }, [rot, tilt, pos]);
  // Heading-up: the map turns with the car until the driver takes over
  useEffect(() => { if (auto) setView(v => v + ((rot - v) % 360 + 540) % 360 - 180); }, [rot, auto]);
  // Turn the map by hand: twist with two fingers, or slide one finger sideways. 360 degrees, any direction.
  const down = (e: React.PointerEvent) => { if (!tilt) return; (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId); ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
  const moveP = (e: React.PointerEvent) => {
    const m = ptrs.current; const old = m.get(e.pointerId); if (!tilt || !old) return;
    if (m.size >= 2) {
      const [a, b] = [...m.values()]; const other = e.pointerId === [...m.keys()][0] ? b : a;
      const ang = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.atan2(q.y - p.y, q.x - p.x) * 180 / Math.PI;
      const d = ang(other, { x: e.clientX, y: e.clientY }) - ang(other, old);
      const dd = ((d + 540) % 360) - 180; setAuto(false); setView(v => v - dd);
    } else { setAuto(false); setView(v => v - (e.clientX - old.x) * 0.45); }
    m.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const up = (e: React.PointerEvent) => { ptrs.current.delete(e.pointerId); };
  useEffect(() => { if (!pos && map.current) map.current.setView(dest, 15); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // Advance to the next turn once the driver passes one
  useEffect(() => {
    if (!route || !pos) return;
    const s = route.steps[idx]; if (!s || s.icon === "arrive") return;
    if (distanceKm(pos[0], pos[1], s.at[0], s.at[1]) * 1000 < 35) setIdx(i => Math.min(i + 1, route.steps.length - 1));
  }, [pos, route, idx]);

  const next = route?.steps[Math.min(idx, (route?.steps.length ?? 1) - 1)];
  const toTurn = next && pos ? distanceKm(pos[0], pos[1], next.at[0], next.at[1]) : null;
  const after = route && next && next.icon !== "arrive" ? route.steps[idx + 1] : undefined;
  const gap = next && after ? distanceKm(next.at[0], next.at[1], after.at[0], after.at[1]) : null;
  const straight = pos ? distanceKm(pos[0], pos[1], dest[0], dest[1]) : null;
  const km = route ? Math.max(0, route.km) : straight;
  const arrived = straight != null && straight * 1000 <= 80;
  const road = route ? (idx === 0 ? route.startRoad : route.steps[Math.min(idx, route.steps.length) - 1]?.road) : "";

  // Spoken turns: at about 300 m, 100 m and at the turn. Each is said once per route.
  useEffect(() => {
    if (!next || toTurn == null || next.icon === "arrive") return;
    const m = toTurn * 1000;
    const stage = m <= 45 ? 3 : m <= 130 ? 2 : m <= 350 ? 1 : 0;
    if (!stage) return;
    const key = `${routeId.current}:${idx}:${stage}`;
    if (said.current.has(key)) return;
    said.current.add(key);
    speak(stage === 1 ? `In 300 metres, ${next.text}` : stage === 2 ? `In 100 metres, ${next.text}` : next.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toTurn, idx, next]);
  useEffect(() => { if (arrived && !said.current.has(`arr:${target.lat}`)) { said.current.add(`arr:${target.lat}`); speak(`You have arrived at ${label}`); } }, [arrived]);
  const eta = route ? clock(clockNow + route.min * 60000) : null;
  const nearStop = straight != null && straight * 1000 < 60;
  const compact = autoHide && moving && !peek && !nearStop && pos !== null;

  return createPortal(
    <div className={`dm${night ? " dm-night" : ""}${moving ? " moving" : ""}`} role="dialog" aria-label={`Drive to ${label}`} style={hidden ? { display: "none" } : undefined}>
      <div className={`dm-stage${tilt ? " d3" : ""}`} style={{ "--puck": compact ? "64%" : "44%" } as CSSProperties} onPointerDown={down} onPointerMove={moveP} onPointerUp={up} onPointerCancel={up}><div ref={host} className="dm-map" style={tilt ? { transform: `perspective(1800px) rotateX(32deg) rotateZ(${-view}deg)`, transition: auto ? undefined : "none" } : undefined} /></div>
      {tilt && <div className="dm-sky" aria-hidden="true" />}
      <header className="dm-top">
        <button type="button" className="dm-x" onClick={onClose} aria-label="Exit drive mode"><X size={22} /></button>
        <div className="dm-turn" role="status" aria-live="polite">
          {next ? (<><span className="dm-ar"><Icon k={next.icon} /></span>{toTurn != null && next.icon !== "arrive" && <span className="dm-dist">{fmtKm(toTurn)}</span>}<div><b>{next.text}</b></div></>)
            : (<><span className="dm-ar"><RouteIcon size={26} /></span><div><b>{pos ? (offline && !route ? "Head to the red pin" : "Finding the best road…") : gpsErr || "Finding your location…"}</b><small>{offline && pos && !route ? "Road route unavailable. Showing a straight line." : sub}</small></div></>)}
        </div>
      </header>
      <div className="dm-chips" aria-live="polite">
        {pos && <span className="dm-speed" aria-label={`${Math.round(speed * 3.6)} kilometres per hour`}><b>{Math.round(speed * 3.6)}</b><small>km/h</small></span>}
        {after && gap != null && gap < 1.5 && <span className="dm-chip then"><small>Then</small><span className="dm-mini"><Icon k={after.icon} /></span>{after.icon === "arrive" ? "Arrive" : after.text.split(" onto")[0]} · {fmtKm(gap)}</span>}
        {road && <span className="dm-chip">{road}</span>}
        {rerouting && <span className="dm-chip warn">Re-routing…</span>}
        {offline && route && <span className="dm-chip warn"><WifiOff size={13} /> Offline route. Keep going, turns continue.</span>}
        {bat && !bat.charging && bat.level <= 0.2 && <span className={`dm-chip ${bat.level <= 0.1 ? "bad" : "warn"}`}><BatteryLow size={13} /> Battery {Math.round(bat.level * 100)}%{bat.level <= 0.1 ? ". Plug in soon." : ". Saving power."}</span>}
      </div>
      <section className={`dm-panel${compact ? " compact" : ""}`}>
        <div className="dm-ctl">
          <button type="button" className={`dm-cb ${muted ? "" : "on"}`} onClick={() => setMuted(v => !v)} aria-pressed={!muted} aria-label={muted ? "Turn voice directions on" : "Mute voice directions"}>{muted ? <VolumeX size={22} /> : <Volume2 size={22} />}</button>
          <button type="button" className="dm-cb dm-opt" onClick={cycleSkin} aria-label={`Map colours: ${skin}. Tap to change`} title={skin === "auto" ? "Auto day/night" : skin === "night" ? "Night" : "Day"}>{night ? <Moon size={22} /> : <Sun size={22} />}</button>
          <button type="button" className={`dm-cb dm-opt ${tilt ? "on" : ""}`} onClick={() => setTilt(v => !v)} aria-pressed={tilt} aria-label={tilt ? "Switch to flat 2D map" : "Switch to 3D navigation view"}><Box size={22} /></button>
          {tilt && <button type="button" className={`dm-cb dm-opt ${auto ? "on" : ""}`} onClick={() => setAuto(v => !v)} aria-pressed={auto} aria-label={auto ? "Map turns with you. Tap to turn it by hand" : "Tap to turn the map with your direction"}><Compass size={22} style={{ transform: `rotate(${-view}deg)` }} /></button>}
          <button type="button" className="dm-cb dm-opt" onClick={() => { manualZoom.current = true; map.current?.zoomIn(); }} aria-label="Zoom in"><Plus size={22} /></button>
          <button type="button" className="dm-cb dm-opt" onClick={() => { manualZoom.current = true; map.current?.zoomOut(); }} aria-label="Zoom out"><Minus size={22} /></button>
          <button type="button" className={`dm-cb ${follow ? "on" : ""}`} onClick={() => { setFollow(true); setAuto(true); manualZoom.current = false; if (pos) map.current?.setView(pos, 17, { animate: false }); }} aria-label="Centre on me"><LocateFixed size={22} /></button>
        </div>
        {compact && (
          <button type="button" className="dm-mini" onClick={() => setPeek(true)} aria-label="Show trip details">
            <span><b>{route ? `${route.min} min` : "—"}</b> · {km != null ? fmtKm(km) : "—"}</span><ChevronUp size={20} aria-hidden="true" />
          </button>
        )}
        <div className="dm-dest"><span className="dm-pin"><MapPin size={18} /></span><div><b>{label}</b><small>{stopInfo ? `${stopInfo} · ` : ""}{sub}</small></div>
          {phone && <a className="dm-call" href={`tel:${phone}`} aria-label={`Call ${label}`}><PhoneCall size={22} /></a>}</div>
        <div className="dm-boxes">
          <div className="dm-box"><small>Time left</small><b>{route ? `${route.min} min` : "—"}</b>{eta && <em>Arrive {eta}</em>}</div>
          <div className="dm-box"><small>Distance</small><b>{km != null ? fmtKm(km) : "—"}</b></div>
          {fee != null && <div className="dm-box pay"><small>Your pay</small><b>{etb(fee)}</b></div>}
        </div>
        {arrived && (
          <div className="dm-arr" role="status"><b>You have arrived</b>
            {phone && <a href={`tel:${phone}`}><PhoneCall size={18} /> Call</a>}
            <a href={navUrl(target)} target="_blank" rel="noopener noreferrer"><MapPin size={18} /> Maps</a>
          </div>)}
        <div className="dm-main">{children}</div>
        <button type="button" className="dm-more" aria-expanded={more} onClick={() => setMore(v => !v)}>{more ? "Less" : `More · order ${ref_}`}</button>
        {more && (
          <div className="dm-row">
            <button type="button" className="dm-sec warn" onClick={onCannot}>Cannot deliver</button>
            <a className="dm-sec" href={navUrl(target)} target="_blank" rel="noopener noreferrer">Open in Google Maps</a>
            <button type="button" className="dm-sec" aria-pressed={autoHide} onClick={() => setAutoHide(v => !v)}>Hide details while driving: {autoHide ? "On" : "Off"}</button>
          </div>
        )}
      </section>
    </div>, document.body);
}
