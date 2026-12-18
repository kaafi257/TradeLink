import { useState } from "react";
import { MapPinned, ChevronDown, X } from "lucide-react";
import LocationPicker, { type PickedLocation } from "./location/LocationPicker";
import { cityIdAt } from "../lib/cityGuess";
import type { CityOption } from "../lib/checkout";

export type CityChoice = { city: string; zone: string; /** Town picked outside our delivery cities (another country): sent by courier. */ place?: string };
const COUNTRY: Record<string, string> = { ET: "Ethiopia", DJ: "Djibouti", SO: "Somalia" };

// Same town, different spellings (checkout cities are typed by staff, the picker list comes from a dataset).
const ALIAS: Record<string, string> = { jijiga: "jigjiga", nazret: "adama", adamananazret: "adama", dese: "dessie", hargeysa: "hargeisa", gonder: "gondar", awassa: "hawassa", debremarkos: "debremarkos", mekele: "mekelle" };
const nk = (x: string) => { const k = x.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\(.*?\)/g, "").replace(/[^a-z]/g, ""); return ALIAS[k] ?? k; };
/** Which delivery city a picked place belongs to: by name first, then by GPS position. "" when we do not deliver there. */
function matchCity(cities: CityOption[], loc: PickedLocation): string {
  const k = nk(loc.city);
  const hit = cities.find(c => nk(c.name) === k) ?? cities.find(c => k.length > 3 && (nk(c.name).includes(k) || k.includes(nk(c.name))) && nk(c.name).length > 3);
  if (hit) return hit.id;
  return loc.lat != null && loc.lon != null ? cityIdAt(cities, loc.lat, loc.lon) : "";
}

/** City (and area, when the city has areas) for delivery. Shows nothing when no city has been set up yet, so checkout never blocks. */
export default function CityPicker({ cities, value, onChange, bare = false }: { cities: CityOption[]; value: CityChoice; onChange: (v: CityChoice) => void; bare?: boolean }) {
  const zones = cities.find(c => c.id === value.city)?.zones ?? [];
  // Icon-only look used by checkout: the field name is the placeholder and the accessible label.
  const [open, setOpen] = useState(false);
  const [miss, setMiss] = useState("");
  const chosen = cities.find(c => c.id === value.city);
  const pick = (loc: PickedLocation) => {
    const id = matchCity(cities, loc);
    if (!id) {
      // A town in another country is sent by courier: use the courier city set up for that country (or any courier city).
      const cc = loc.country && loc.country !== "ET" ? COUNTRY[loc.country] ?? loc.country : "";
      const cour = cities.filter(c => c.mode === "courier");
      const fb = cc ? (cour.find(c => nk(c.name) === nk(cc)) ?? cour.find(c => (c.couriers?.length ?? 0) > 0) ?? cour[0]) : undefined;
      if (fb) { setMiss(""); setOpen(false); onChange({ city: fb.id, zone: "", place: [loc.city, cc].filter(Boolean).join(", ") }); return; }
      setMiss(loc.city); return;
    }
    setMiss(""); setOpen(false); onChange({ city: id, zone: "" });
  };
  if (!cities.length) return null;
  if (bare) return (
    <>
      <div className="co-f wide co-cityf"><MapPinned size={20} aria-hidden="true" />
        <button type="button" className="co-citybtn" aria-label="City" aria-haspopup="dialog" onClick={() => { setMiss(""); setOpen(true); }}>
          <span className={chosen ? "" : "ph"}>{chosen ? (value.place || chosen.name) : "City"}</span><ChevronDown size={18} aria-hidden="true" />
        </button>
        {/* keeps the browser's own "required" check working */}
        <input className="co-sr" tabIndex={-1} aria-hidden="true" required value={value.city} onChange={() => {}} name="city" />
      </div>
      {open && (
        <div className="lf-sheet" role="dialog" aria-modal="true" aria-label="Choose your city" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="lf-card">
            <button type="button" className="lf-x" aria-label="Close" onClick={() => setOpen(false)}><X size={20} /></button>
            <h3><MapPinned size={16} /> Choose your city</h3>
            <div className="lf-serve"><small>We deliver to</small>
              {cities.map(c => <button type="button" key={c.id} className={c.id === value.city ? "on" : ""} onClick={() => { setMiss(""); setOpen(false); onChange({ city: c.id, zone: "" }); }}>{c.name}</button>)}
            </div>
            {miss && <p className="lf-miss">We don't deliver to {miss} yet. Please choose one of the cities above.</p>}
            <LocationPicker remember={false} onChange={pick} />
          </div>
        </div>
      )}
      {zones.length > 0 && (
        <div className="co-f wide"><MapPinned size={20} aria-hidden="true" />
          <select name="zone" aria-label="Area" required value={value.zone} onChange={e => onChange({ ...value, zone: e.target.value })}>
            <option value="" disabled>Area</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </div>
      )}
    </>
  );
  return (
    <>
      <label>
        <span className="cp-l"><MapPinned size={14} aria-hidden="true" /> City</span>
        <select name="city" required value={value.city} onChange={e => onChange({ city: e.target.value, zone: "" })}>
          <option value="" disabled>Choose your city</option>
          {cities.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </label>
      {zones.length > 0 && (
        <label>
          <span className="cp-l">Area</span>
          <select name="zone" required value={value.zone} onChange={e => onChange({ ...value, zone: e.target.value })}>
            <option value="" disabled>Choose your area</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        </label>
      )}
    </>
  );
}
