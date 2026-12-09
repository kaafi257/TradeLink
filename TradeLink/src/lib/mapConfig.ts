/**
 * One place for the map services TradeLink depends on.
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

/** The street-map layer every TradeLink map uses. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function baseLayer(L: any, opts: Record<string, unknown> = {}) {
  return L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION, ...opts });
}

/** OSRM-compatible driving route request for two [lat, lng] points. */
export const routeUrl = (a: [number, number], b: [number, number]) =>
  `${ROUTING_URL}/route/v1/driving/${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson&steps=true`;
