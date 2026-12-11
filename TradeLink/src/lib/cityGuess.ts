/** Works out which delivery city a GPS position is in, with no network: the nearest known town within its own radius. */
const TOWNS: { name: string; lat: number; lng: number; km: number }[] = [
  { name: "Addis Ababa", lat: 9.0108, lng: 38.7613, km: 28 },
  { name: "Dire Dawa", lat: 9.5931, lng: 41.8661, km: 20 },
  { name: "Harar", lat: 9.3126, lng: 42.1180, km: 12 },
  { name: "Adama", lat: 8.5400, lng: 39.2700, km: 15 },
  { name: "Bishoftu", lat: 8.7500, lng: 38.9833, km: 10 },
  { name: "Hawassa", lat: 7.0504, lng: 38.4955, km: 14 },
  { name: "Bahir Dar", lat: 11.5936, lng: 37.3908, km: 14 },
  { name: "Gondar", lat: 12.6030, lng: 37.4521, km: 12 },
  { name: "Mekelle", lat: 13.4967, lng: 39.4753, km: 14 },
  { name: "Jimma", lat: 7.6730, lng: 36.8344, km: 12 },
  { name: "Dessie", lat: 11.1300, lng: 39.6333, km: 10 },
  { name: "Jigjiga", lat: 9.3500, lng: 42.8000, km: 12 },
  { name: "Gode", lat: 5.9500, lng: 43.4500, km: 10 },
  { name: "Semera", lat: 11.7900, lng: 41.0100, km: 10 },
  { name: "Asosa", lat: 10.0667, lng: 34.5333, km: 10 },
  { name: "Gambela", lat: 8.2500, lng: 34.5833, km: 10 },
  { name: "Shashamane", lat: 7.2000, lng: 38.6000, km: 10 },
  { name: "Debre Markos", lat: 10.3300, lng: 37.7200, km: 10 },
  { name: "Djibouti", lat: 11.5880, lng: 43.1450, km: 20 },
];
const km = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = 6371, rad = (d: number) => (d * Math.PI) / 180, dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  return 2 * r * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2));
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "").replace(/ababa$/, "ababa");

/** Centre of a known town by name (so a map can open on the customer's own city), or null. */
export function townCenter(name: string | undefined | null): { lat: number; lng: number } | null {
  if (!name) return null; const w = norm(name);
  const t = TOWNS.find(x => norm(x.name) === w) ?? TOWNS.find(x => norm(x.name).includes(w) || w.includes(norm(x.name)));
  return t ? { lat: t.lat, lng: t.lng } : null;
}

/** The id of the delivery city that matches the position, or "" when the position is outside every known town or the city is not set up. */
export function cityIdAt(cities: { id: string; name: string }[], lat: number, lng: number): string {
  let best: { name: string; d: number } | null = null;
  for (const t of TOWNS) { const d = km(lat, lng, t.lat, t.lng); if (d <= t.km && (!best || d < best.d)) best = { name: t.name, d }; }
  if (!best) return "";
  const want = norm(best.name);
  const hit = cities.find(c => norm(c.name) === want) ?? cities.find(c => norm(c.name).includes(want) || want.includes(norm(c.name)));
  return hit?.id ?? "";
}

/** The known town a position belongs to (nearest town inside its own radius), or null. Works offline. */
export function townAt(lat: number | null | undefined, lng: number | null | undefined): { name: string; lat: number; lng: number } | null {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  let best: { t: (typeof TOWNS)[number]; d: number } | null = null;
  for (const t of TOWNS) { const d = km(lat, lng, t.lat, t.lng); if (d <= t.km && (!best || d < best.d)) best = { t, d }; }
  return best ? { name: best.t.name, lat: best.t.lat, lng: best.t.lng } : null;
}
