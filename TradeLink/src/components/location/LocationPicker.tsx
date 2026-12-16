import { useState, useMemo, useEffect } from "react";
import "./location-picker.css";
import raw from "./cities.json";

type City = { n: string; c: string; r: string; lat: number; lon: number; p: number; a: string };
type Data = { countries: { code: string; name: string }[]; cities: City[] };
const data = raw as Data;

export type PickedLocation = {
  city: string; region: string; country: string;
  lat: number | null; lon: number | null;
  source: "auto" | "manual" | "custom";
};

const POPULAR = ["Addis Ababa", "Dire Dawa", "Djibouti", "Mogadishu", "Hargeisa", "Adama (Nazret)"];
const KEY = "suqlink.location";
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const dist = (a: number, b: number, c: number, d: number) => {
  const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos(((a + c) / 2) * r);
  return Math.hypot(x, y) * 6371; // km
};
const flag: Record<string, string> = { ET: "🇪🇹", DJ: "🇩🇯", SO: "🇸🇴" };

/** <LocationPicker onChange={(loc) => ...} />
 *  loc = { city, region, country, lat, lon, source: "auto" | "manual" | "custom" } */
export default function LocationPicker({ onChange, remember = true }: { onChange?: (loc: PickedLocation) => void; remember?: boolean }) {
  const [country, setCountry] = useState("ALL");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [custom, setCustom] = useState(false);
  const [selected, setSelected] = useState<PickedLocation | null>(() => {
    if (!remember) return null;
    try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; }
  });

  const choose = (loc: PickedLocation) => {
    setSelected(loc);
    if (remember) try { localStorage.setItem(KEY, JSON.stringify(loc)); } catch {}
    onChange?.(loc);
  };
  const toLoc = (c: City, source: PickedLocation["source"]): PickedLocation => ({ city: c.n, region: c.r, country: c.c, lat: c.lat, lon: c.lon, source });

  useEffect(() => { if (selected) onChange?.(selected); /* restore on mount */ }, []); // eslint-disable-line

  const results = useMemo(() => {
    const t = norm(q.trim());
    const list = data.cities.filter(
      (c) => (country === "ALL" || c.c === country) && (!t || norm(c.n + " " + (c.a || "") + " " + c.r).includes(t))
    );
    if (t) return [["Results", list.sort((a, b) => b.p - a.p)]] as [string, City[]][];
    const g: Record<string, City[]> = {};
    list.forEach((c) => ((g[c.r] ||= []).push(c)));
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b));
  }, [q, country]);

  const detect = () => {
    if (!navigator.geolocation) return setStatus("Location is not supported on this device. Please choose manually.");
    setStatus("Detecting your location…");
    navigator.geolocation.getCurrentPosition(
      ({ coords: { latitude: la, longitude: lo } }) => {
        let best = null as City | null, bd = 1e9;
        data.cities.forEach((c) => { const d = dist(la, lo, c.lat, c.lon); if (d < bd) { bd = d; best = c; } });
        if (best && bd <= 80) { choose(toLoc(best, "auto")); setStatus(`Detected: ${best.n} (${Math.round(bd)} km away)`); }
        else {
          choose({ city: "My current location", region: "", country: "", lat: la, lon: lo, source: "auto" });
          setStatus("You are outside the listed areas. Saved your GPS position.");
        }
      },
      (e: GeolocationPositionError) => setStatus(e.code === 1 ? "Permission denied. Please choose your city manually." : "Could not detect location. Please choose manually."),
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 }
    );
  };

  return (
    <div className="lp">
      <button className="lp-auto" onClick={detect}>📍 Use my current location</button>
      {status && <p className="lp-status">{status}</p>}
      <div className="lp-or">or choose manually</div>

      <div className="lp-tabs">
        {([["ALL", "All"], ...data.countries.map((c) => [c.code, `${flag[c.code]} ${c.name}`])] as string[][]).map(([k, l]) => (
          <button key={k} className={country === k ? "on" : ""} onClick={() => setCountry(k)}>{l}</button>
        ))}
      </div>
      <input className="lp-search" placeholder="Search city or town…" value={q} onChange={(e) => setQ(e.target.value)} />

      {!q && (
        <div className="lp-pop">
          {POPULAR.map((n) => { const c = data.cities.find((x) => x.n === n); return c && (
            <button key={n} onClick={() => choose(toLoc(c, "manual"))}>{n}</button>); })}
        </div>
      )}

      <div className="lp-list">
        {results.map(([region, cs]) => (
          <div key={region}>
            <div className="lp-region">{region}</div>
            {cs.map((c) => (
              <button key={c.n + c.c} className={"lp-item" + (selected?.city === c.n ? " sel" : "")} onClick={() => choose(toLoc(c, "manual"))}>
                <span>{c.n}</span><small>{flag[c.c]} {q ? c.r : ""}</small>
              </button>
            ))}
          </div>
        ))}
        {!results.length && <p className="lp-status">No match for “{q}”.</p>}
      </div>

      {custom ? (
        <form className="lp-custom" onSubmit={(e) => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem("t") as HTMLInputElement).value.trim();
          if (v) { choose({ city: v, region: "", country: country === "ALL" ? "" : country, lat: null, lon: null, source: "custom" }); setCustom(false); } }}>
          <input name="t" defaultValue={q} placeholder="Type your town / village" autoFocus />
          <button>Save</button>
        </form>
      ) : (
        <button className="lp-link" onClick={() => setCustom(true)}>My town isn’t listed</button>
      )}
      {selected && <p className="lp-sel">Selected: <b>{selected.city}</b>{selected.region ? `, ${selected.region}` : ""}</p>}
    </div>
  );
}
