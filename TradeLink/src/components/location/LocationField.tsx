import { useState } from "react";
import { MapPin, X } from "lucide-react";
import LocationPicker, { type PickedLocation } from "./LocationPicker";

const COUNTRY: Record<string, string> = { ET: "Ethiopia", DJ: "Djibouti", SO: "Somalia" };

/** Compact form field: tap to open the Ethiopia/Djibouti/Somalia picker (auto-detect or manual).
 *  Submits as a plain text input named `name`, e.g. "Dire Dawa, Ethiopia", so existing forms and APIs keep working. */
export default function LocationField({ name = "location", label = "City", defaultValue = "", onPick }: {
  name?: string; label?: string; defaultValue?: string; onPick?: (loc: PickedLocation) => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const pick = (loc: PickedLocation) => {
    const c = COUNTRY[loc.country];
    setValue(c ? `${loc.city}, ${c}` : loc.city);
    onPick?.(loc);
    setOpen(false);
  };
  return (
    <label>{label}
      <input name={name} required minLength={2} maxLength={80} value={value} placeholder="Tap to choose your city" autoComplete="off"
        inputMode="none" onChange={() => {}} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={e => { if (e.key !== "Tab") e.preventDefault(); }} />
      {open && (
        <div className="lf-sheet" role="dialog" aria-modal="true" aria-label="Choose location" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="lf-card">
            <button type="button" className="lf-x" aria-label="Close" onClick={() => setOpen(false)}><X size={20} /></button>
            <h3><MapPin size={16} /> Choose your location</h3>
            <LocationPicker remember={false} onChange={pick} />
          </div>
        </div>
      )}
    </label>
  );
}
