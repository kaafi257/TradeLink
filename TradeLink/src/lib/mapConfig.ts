/**
 * One place for the map services Ashawa Online depends on.
 * The public OpenStreetMap tile server and the public OSRM demo server have no uptime guarantee,
 * so both can be replaced WITHOUT touching code: set these in the Vercel project settings and redeploy.
 *   VITE_MAP_TILE_URL          e.g. https://tiles.example.com/{z}/{x}/{y}.png   (must contain {z}, {x}, {y})
 *   VITE_MAP_TILE_ATTRIBUTION  e.g. &copy; Example Maps, &copy; OpenStreetMap contributors
 *   VITE_ROUTING_URL           e.g. https://routing.example.com   (an OSRM-compatible server, no trailing slash)
 * A new routing host must also be added to connect-src in vercel.json.
 */
const env = import.meta.env as Record<string, string | undefined>;
const clean = (v: string | undefined) => (v ?? "").trim();

const DEFAULT_TILES = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const DEFAULT_ROUTING = "https://router.project-osrm.org";
const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const tileOk = (u: string) => /^https:\/\//i.test(u) && ["{z}", "{x}", "{y}"].every(k => u.includes(k));
const hostOk = (u: string) => /^https:\/\/[^\s/]+(\/[^\s]*)?$/i.test(u);

export const TILE_URL = tileOk(clean(env.VITE_MAP_TILE_URL)) ? clean(env.VITE_MAP_TILE_URL) : DEFAULT_TILES;
export const TILE_ATTRIBUTION = tileOk(clean(env.VITE_MAP_TILE_URL)) && clean(env.VITE_MAP_TILE_ATTRIBUTION) ? clean(env.VITE_MAP_TILE_ATTRIBUTION) : OSM_CREDIT;
export const ROUTING_URL = (hostOk(clean(env.VITE_ROUTING_URL)) ? clean(env.VITE_ROUTING_URL) : DEFAULT_ROUTING).replace(/\/+$/, "");

/** The street-map layer every Ashawa Online map uses. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function baseLayer(L: any, opts: Record<string, unknown> = {}) {
  return L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION, ...opts });
}

const DEFAULT_BACKUP = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png";
const BACKUP_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>';
export const BACKUP_TILE_URL = tileOk(clean(env.VITE_MAP_BACKUP_TILE_URL)) ? clean(env.VITE_MAP_BACKUP_TILE_URL) : DEFAULT_BACKUP;

/** Base map that watches itself: if the first provider's tiles keep failing, it switches to the backup provider.
 *  `onState` reports "backup" (switched), "down" (both failing) or null (fine). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function liveBase(L: any, map: any, opts: Record<string, unknown>, onState: (s: "backup" | "down" | null) => void) {
  let backup = false, ok = 0, bad = 0, layer: any;
  const make = () => {
    const l = backup
      ? L.tileLayer(BACKUP_TILE_URL, { maxZoom: 19, attribution: BACKUP_CREDIT, subdomains: "abcd", ...opts })
      : baseLayer(L, opts);
    l.on("tileload", () => { ok++; bad = 0; onState(backup ? "backup" : null); });
    l.on("tileerror", () => {
      bad++;
      if (bad < 6 || ok > 0 && bad < 12) return;
      if (!backup) { backup = true; ok = 0; bad = 0; map.removeLayer(layer); layer = make(); layer.addTo(map); onState("backup"); }
      else onState("down");
    });
    return l;
  };
  layer = make(); layer.addTo(map);
  return () => { try { map.removeLayer(layer); } catch { /* map already removed */ } };
}

/** OSRM-compatible driving route request for two [lat, lng] points. */
export const routeUrl = (a: [number, number], b: [number, number]) =>
  `${ROUTING_URL}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson&steps=true`;

export type RoadLeg = { line: [number, number][]; km: number; min: number };
const roadCache = new Map<string, { at: number; leg: RoadLeg | null }>();
const r3 = (p: [number, number]) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
/** One driving leg between two [lat, lng] points. Cached for 5 minutes (a failure for 1 minute) so the routing server is not hammered. null when unavailable. */
export async function fetchRoad(a: [number, number], b: [number, number], signal?: AbortSignal): Promise<RoadLeg | null> {
  const key = `${r3(a)}|${r3(b)}`, hit = roadCache.get(key), now = Date.now();
  if (hit && now - hit.at < (hit.leg ? 300_000 : 60_000)) return hit.leg;
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 8000);
  signal?.addEventListener("abort", () => ac.abort(), { once: true });
  try {
    const r = await fetch(`${ROUTING_URL}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson`, { signal: ac.signal });
    const rt = r.ok ? (await r.json())?.routes?.[0] : null;
    const leg: RoadLeg | null = rt?.geometry?.coordinates?.length ? { line: rt.geometry.coordinates.map((c: [number, number]) => [c[1], c[0]] as [number, number]), km: rt.distance / 1000, min: Math.max(1, Math.round(rt.duration / 60)) } : null;
    if (!signal?.aborted) roadCache.set(key, { at: now, leg });
    return leg;
  } catch { if (!signal?.aborted) roadCache.set(key, { at: now, leg: null }); return null; }
  finally { clearTimeout(t); }
}

/** Map looks the admin can switch between. All free, no key. Streets keeps the self-healing provider above. */
export type MapStyleKey = "streets" | "detail" | "satellite" | "hybrid" | "terrain" | "light" | "dark";
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
const ESRI_CREDIT = "Imagery &copy; Esri, Maxar, Earthstar Geographics";
const CARTO_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener noreferrer">CARTO</a>';
export const MAP_STYLES: { key: MapStyleKey; label: string; hint: string; swatch: string }[] = [
  { key: "streets", label: "Streets", hint: "Standard map", swatch: "linear-gradient(135deg,#f2efe9 0 45%,#fff 45% 55%,#aad3df 55%)" },
  { key: "detail", label: "Detailed", hint: "Clear roads and buildings", swatch: "linear-gradient(135deg,#f6e9d4 0 40%,#fff 40% 52%,#d9b99a 52% 70%,#bcd9a2 70%)" },
  { key: "satellite", label: "Satellite", hint: "Aerial photos", swatch: "linear-gradient(135deg,#3b4a2e,#6b6a4a 50%,#2b3b4b)" },
  { key: "hybrid", label: "Hybrid", hint: "Satellite with names", swatch: "linear-gradient(135deg,#3b4a2e,#6b6a4a 50%,#2b3b4b)" },
  { key: "terrain", label: "Terrain", hint: "Hills and contours", swatch: "linear-gradient(135deg,#e8f0d8,#c9d9a8 50%,#b9a98a)" },
  { key: "light", label: "Light", hint: "Calm, pins stand out", swatch: "linear-gradient(135deg,#f5f5f3,#e4e6e8)" },
  { key: "dark", label: "Dark", hint: "Night shifts", swatch: "linear-gradient(135deg,#1c2430,#2c3a4d)" },
];
/** Puts the chosen look on the map and returns a function that removes it again. `onState` only reports for Streets. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function styledBase(L: any, map: any, style: MapStyleKey, opts: Record<string, unknown>, onState: (s: "backup" | "down" | null) => void) {
  if (style === "streets") return liveBase(L, map, opts, onState);
  onState(null);
  const mk = (url: string, o: Record<string, unknown>) => L.tileLayer(url, { maxZoom: 19, ...opts, ...o });
  const layers: unknown[] = [];
  if (style === "detail") layers.push(mk("https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png", { subdomains: "abc", attribution: '&copy; OpenStreetMap contributors, Tiles: <a href="https://www.hotosm.org" target="_blank" rel="noopener noreferrer">HOT</a>' }));
  else if (style === "satellite" || style === "hybrid") {
    layers.push(mk(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, { attribution: ESRI_CREDIT }));
    if (style === "hybrid") {
      layers.push(mk(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`, { attribution: "" }));
      layers.push(mk(`${ESRI}/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}`, { attribution: "", opacity: 0.85 }));
    }
  } else if (style === "terrain") layers.push(mk("https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png", { subdomains: "abc", maxZoom: 17, attribution: '&copy; OpenStreetMap, SRTM | <a href="https://opentopomap.org" target="_blank" rel="noopener noreferrer">OpenTopoMap</a>' }));
  else layers.push(mk(`https://{s}.basemaps.cartocdn.com/${style === "dark" ? "dark_all" : "light_all"}/{z}/{x}/{y}.png`, { subdomains: "abcd", attribution: CARTO_CREDIT }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  layers.forEach((l: any) => l.addTo(map));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return () => layers.forEach((l: any) => { try { map.removeLayer(l); } catch { /* map already removed */ } });
}
