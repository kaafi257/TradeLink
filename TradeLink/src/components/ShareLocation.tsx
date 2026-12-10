import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Check, Crosshair, Loader2 } from "lucide-react";
import { getBestFix, type Fix } from "../lib/gps";
import "./ShareLocation.css";

const PinAdjust = lazy(() => import("./PinAdjust"));

/**
 * Asks for the device GPS, waits for an accurate reading, then lets the person drag the pin onto the exact spot.
 * Without `confirm`, every change is reported through onFix. With `confirm`, a Save button sends the final spot.
 */
export default function ShareLocation({ fix, onFix, onDraft, confirm, label, doneLabel, maxAccuracy = 60, className = "", compact = false, iconOnly = false, center }: {
  fix: Fix | null; onFix: (f: Fix) => void; onDraft?: (f: Fix) => void; confirm?: (f: Fix) => void | Promise<void>; label: string; doneLabel: string; maxAccuracy?: number; className?: string; compact?: boolean; iconOnly?: boolean; center?: { lat: number; lng: number } | null;
}) {
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState<number | null>(null);
  const [err, setErr] = useState("");
  const [draft, setDraft] = useState<Fix | null>(null);
  const [byHand, setByHand] = useState(false);
  const rough = !!draft && !busy && draft.accuracy > maxAccuracy && !byHand;
  const handle = useRef<{ stop?: () => void }>({});
  // Chats and social apps open links in a built-in browser that blocks GPS.
  const inApp = typeof navigator !== "undefined" && /FBAN|FBAV|Instagram|Telegram|Line\/|MicroMessenger|TikTok|; wv\)/i.test(navigator.userAgent);
  // When the phone cannot find the person, the map still opens so the pin can be placed by hand.
  const byMap = () => { const f: Fix = { lat: center?.lat ?? 9.0108, lng: center?.lng ?? 38.7613, accuracy: 9999 }; setErr(""); setDraft(f); setByHand(false); onDraft?.(f); };
  // Load the map code in the background so it opens the moment the first reading arrives.
  useEffect(() => { const id = window.setTimeout(() => void import("./PinAdjust"), 800); return () => window.clearTimeout(id); }, []);

  const go = async () => {
    setBusy(true); setErr(""); setSeen(null); setByHand(false);
    try {
      const f = await getBestFix({ targetM: 15, maxMs: 45000, onProgress: setSeen, handle: handle.current, onFix: x => { setDraft(x); onDraft?.(x); } });
      setDraft(f);
      // A reading that is accurate enough is used straight away. A rough one is only a starting point: the person must place the pin by hand.
      if (f.accuracy <= maxAccuracy && !confirm) onFix(f);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not get your location."); } finally { setBusy(false); }
  };
  const moved = (p: { lat: number; lng: number }) => {
    const f: Fix = { lat: p.lat, lng: p.lng, accuracy: 5 };   // placed by hand on the map: exact to the pin
    handle.current.stop?.();                                    // the person took over: stop the GPS from moving the pin
    setByHand(true); setDraft(f); if (!confirm) onFix(f);
  };
  const save = async () => { if (!draft || rough) return; setBusy(true); try { await confirm!(draft); setDraft(null); setByHand(false); } finally { setBusy(false); } };
  const ready = !!draft && !rough;

  return (
    <div className={`gps-share ${ready ? "ok" : ""} ${className}`}>
      <button type="button" className={iconOnly ? "gps-icon" : undefined} aria-label={iconOnly ? (ready && !confirm ? doneLabel : label) : undefined} onClick={() => void go()} disabled={busy}>
        {busy ? <Loader2 size={iconOnly ? 20 : 16} className="gps-spin" /> : ready && !confirm ? <Check size={iconOnly ? 20 : 16} /> : <Crosshair size={iconOnly ? 20 : 16} />}
        {!iconOnly && (busy ? (seen != null ? `Improving accuracy… about ${seen} m` : "Finding your location…") : ready && !confirm ? doneLabel : rough ? "Try again for exact GPS" : label)}
      </button>
      {iconOnly && busy && <small>{seen != null ? `About ${seen} m…` : "Finding you…"}</small>}
      {!draft && !busy && !compact && <small>For the best result choose <b>Precise</b> location when your phone asks, turn on GPS, and stand outside or by a window.</small>}
      {err && <small className="gps-err" role="alert">{err}</small>}
      {!draft && !busy && (err || inApp) && (
        <>
          {inApp && <small className="gps-err">This page is open inside another app, which can block your location. Open it in Chrome or Safari for GPS.</small>}
          <button type="button" className="gps-map-btn" onClick={byMap}>Choose on the map instead</button>
        </>
      )}
      {draft && (
        <>
          {rough
            ? <small className="gps-err">{draft.accuracy >= 5000 ? "Move the map to your area." : `Your phone could only find you within about ${draft.accuracy} m, so this is not exact.`} Zoom in and drag the pin onto the exact spot (your shop door or where you want the delivery). For automatic exact GPS: turn Location on, set Precise location to ON for this site (Chrome: lock icon, Permissions), go outside, then tap the button again.</small>
            : <small>{byHand ? "Pin placed by hand." : `GPS accuracy about ${draft.accuracy} m.`} Drag the pin if it is not on the exact spot{confirm ? ", then press Save" : ""}.</small>}
          <Suspense fallback={<small>Loading map…</small>}><PinAdjust lat={draft.lat} lng={draft.lng} radius={byHand ? 0 : draft.accuracy} onMove={moved} /></Suspense>
          {confirm && <button type="button" onClick={() => void save()} disabled={busy || rough}><Check size={16} /> {rough ? "Place the pin first" : "Save this location"}</button>}
        </>
      )}
    </div>
  );
}
