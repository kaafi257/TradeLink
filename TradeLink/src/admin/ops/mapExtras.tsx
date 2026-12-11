import { useCallback, useEffect, useState } from "react";
import { Pause, Play, X } from "lucide-react";
import { supabase } from "../../lib/supabase";
import type { ZoneShape } from "./OpsMap";

type ZoneRow = { id: string; name: string; lat: number; lng: number; radiusKm: number; open: number; waiting: number; drivers: number; areas: { id: string; name: string; lat: number; lng: number; radiusKm: number; open: number; waiting: number }[] };

/** Cities and areas for the map overlay (migration 0077, optional: without it the Zones layer simply has nothing to draw). */
export function useZones(pollMs = 60_000): ZoneShape[] {
  const [rows, setRows] = useState<ZoneShape[]>([]);
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("ops_map_zones");
    if (error || !Array.isArray(data)) return;
    const out: ZoneShape[] = [];
    for (const c of data as ZoneRow[]) {
      out.push({ id: c.id, name: c.name, kind: "city", lat: c.lat, lng: c.lng, radiusKm: c.radiusKm, open: c.open, waiting: c.waiting, drivers: c.drivers });
      for (const a of c.areas ?? []) out.push({ id: a.id, name: `${a.name}, ${c.name}`, kind: "area", lat: a.lat, lng: a.lng, radiusKm: a.radiusKm, open: a.open, waiting: a.waiting, drivers: null });
    }
    setRows(out);
  }, []);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), pollMs); return () => window.clearInterval(t); }, [load, pollMs]);
  return rows;
}

export type TrailPoint = [number, number, number];
/** Saved positions of one delivery, loaded once when replay starts. Returns null while loading, [] when nothing was saved. */
export function useTrail(deliveryId: string | null) {
  const [pts, setPts] = useState<TrailPoint[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setPts(null); setErr("");
    if (!deliveryId || !supabase) return;
    let stop = false;
    void supabase.rpc("ops_delivery_trail", { p_delivery: deliveryId }).then(({ data, error }) => {
      if (stop) return;
      if (error) { setErr(/could not find the function|does not exist/i.test(error.message) ? "Replay is not set up yet. Run migration 0077 in Supabase." : error.message); setPts([]); }
      else setPts((data ?? []) as TrailPoint[]);
    });
    return () => { stop = true; };
  }, [deliveryId]);
  return { pts, err };
}

const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** Play, pause and scrub through a delivery's saved route. */
export function ReplayBar({ title, pts, err, idx, setIdx, onClose }: { title: string; pts: TrailPoint[] | null; err: string; idx: number; setIdx: (n: number) => void; onClose: () => void }) {
  const [play, setPlay] = useState(false);
  const [speed, setSpeed] = useState(4);
  const n = pts?.length ?? 0;
  useEffect(() => {
    if (!play || n < 2) return;
    const t = window.setInterval(() => setIdx(Math.min(n - 1, idx + speed)), 400);
    if (idx >= n - 1) setPlay(false);
    return () => window.clearInterval(t);
  }, [play, idx, n, speed, setIdx]);
  return (
    <div className="rpl" role="group" aria-label="Delivery replay">
      <div className="rpl-h"><b>Replay · {title}</b><button type="button" aria-label="Close replay" onClick={onClose}><X size={16} /></button></div>
      {pts === null && <p>Loading the saved route…</p>}
      {pts && n < 2 && <p>{err || "No saved route for this delivery yet. Routes are saved every 30 seconds while a driver has a delivery."}</p>}
      {pts && n >= 2 && (
        <div className="rpl-c">
          <button type="button" className="rpl-p" aria-label={play ? "Pause" : "Play"} onClick={() => { if (idx >= n - 1) setIdx(0); setPlay(v => !v); }}>{play ? <Pause size={18} /> : <Play size={18} />}</button>
          <input type="range" min={0} max={n - 1} value={idx} aria-label="Moment in the delivery" onChange={e => { setPlay(false); setIdx(Number(e.target.value)); }} />
          <button type="button" className="rpl-s" onClick={() => setSpeed(s => (s === 1 ? 4 : s === 4 ? 16 : 1))} aria-label="Playback speed">{speed}×</button>
          <span className="rpl-t">{clock(pts[Math.min(idx, n - 1)][2])}</span>
        </div>)}
    </div>
  );
}
