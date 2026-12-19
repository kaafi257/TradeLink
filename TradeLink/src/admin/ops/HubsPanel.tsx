import { useState } from "react";
import { Crosshair, MapPin, Pencil, Plus, Warehouse } from "lucide-react";
import { getBestFix } from "../../lib/gps";
import { callRpc, ErrorNote, Form, Modal, useAction, useLoad } from "../suite";

export type Hub = { id: string; name: string; address: string | null; lat: number | null; lng: number | null; active: boolean; waiting: number };

/** Hubs the office can choose in "Plan pickups". Returns [] when migration 0073 has not been run. */
export function useHubs() {
  const q = useLoad(() => callRpc<Hub[]>("ops_hubs").catch(() => [] as Hub[]), []);
  return { hubs: q.data ?? [], reload: q.reload, loading: q.loading };
}

function HubForm({ hub, onClose, onDone }: { hub: Hub | null; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const [name, setName] = useState(hub?.name ?? "");
  const [address, setAddress] = useState(hub?.address ?? "");
  const [lat, setLat] = useState(hub?.lat != null ? String(hub.lat) : "");
  const [lng, setLng] = useState(hub?.lng != null ? String(hub.lng) : "");
  const [active, setActive] = useState(hub?.active ?? true);
  const [gps, setGps] = useState("");
  const locate = async () => {
    setGps("Finding your exact place…");
    try { const f = await getBestFix({ targetM: 15, maxMs: 30000, onProgress: m => setGps(`Getting more exact… about ${Math.round(m)} m`) }); setLat(f.lat.toFixed(6)); setLng(f.lng.toFixed(6)); setGps(`Saved your place (about ${Math.round(f.accuracy)} m).`); }
    catch { setGps("Could not get your location. Allow location, or type the numbers."); }
  };
  const numOrNull = (s: string) => (s.trim() === "" ? null : Number(s));
  return (
    <Modal kicker="COLLECTION HUB" title={hub ? hub.name : "New hub"} onClose={onClose}>
      <Form busy={busy} submit="Save hub" onSubmit={() => void run(() => callRpc("ops_save_hub", { p_id: hub?.id ?? null, p_name: name, p_address: address, p_lat: numOrNull(lat), p_lng: numOrNull(lng), p_active: active }), "Hub saved.").then(ok => { if (ok) onDone(); })}>
        <label>Name<input required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} placeholder="Example: Bole hub" /></label>
        <label>Address (optional)<input maxLength={200} value={address} onChange={e => setAddress(e.target.value)} /></label>
        <button type="button" className="btn outline" onClick={() => void locate()}><Crosshair size={15} /> Use my exact location</button>
        {gps && <p className="ops-empty" aria-live="polite">{gps}</p>}
        <label>Latitude<input inputMode="decimal" value={lat} onChange={e => setLat(e.target.value)} /></label>
        <label>Longitude<input inputMode="decimal" value={lng} onChange={e => setLng(e.target.value)} /></label>
        <label className="hub-on"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active (can be chosen for new orders)</label>
      </Form>
    </Modal>
  );
}

/** Create, change and switch off collection hubs. */
export default function HubsPanel() {
  const { hubs, reload, loading } = useHubs();
  const [edit, setEdit] = useState<Hub | "new" | null>(null);
  return (
    <section className="cty" aria-label="Collection hubs">
      <p className="ops-empty">A hub is a Ashawa Online place where several suppliers drop their goods. One driver then takes everything to the customer.</p>
      {!loading && hubs.length === 0 && <p className="ops-empty">No hubs yet. If you just ran migration 0073, add the first one.</p>}
      {hubs.map(h => (
        <article key={h.id} className="cty-card">
          <header>
            <b><Warehouse size={15} /> {h.name}{!h.active && <em> · off</em>}</b>
            <small>{h.address || (h.lat != null ? <><MapPin size={12} /> {h.lat.toFixed(4)}, {h.lng?.toFixed(4)}</> : "No location yet")}{h.waiting > 0 ? ` · ${h.waiting} order${h.waiting === 1 ? "" : "s"} waiting` : ""}</small>
            <button type="button" className="btn outline" onClick={() => setEdit(h)}><Pencil size={14} /> Edit</button>
          </header>
        </article>))}
      <button type="button" className="btn" onClick={() => setEdit("new")}><Plus size={15} /> Add a hub</button>
      <ErrorNote text="" />
      {edit && <HubForm hub={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </section>
  );
}
