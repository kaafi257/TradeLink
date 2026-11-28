import { useState } from "react";
import { PackageCheck, Undo2, Truck } from "lucide-react";
import { errorText, requireSupabase } from "../../lib/supabase";
import { Pill, dateTime, useLoad } from "./ops";

type Pickup = { id: string; ref: string; status: string; createdAt: string; driver: string | null; readyAt: string | null; readyNote: string | null; items: string };

/** Customer deliveries waiting for this supplier's goods. The supplier taps one button when the goods are ready for the driver.
 *  Only the order number and the supplier's own items are shown: never the customer's name, phone or address. */
export default function Pickups() {
  const { data, error, reload } = useLoad(async () => {
    const { data, error } = await requireSupabase().rpc("supplier_pickups");
    if (error) throw error;
    return (data ?? []) as Pickup[];
  });
  const [busy, setBusy] = useState(""), [err, setErr] = useState(""), [note, setNote] = useState<Record<string, string>>({});
  // Before the database update (migration 0045) is run, or for a supplier with nothing to hand over, this card stays hidden.
  if (error || !data?.length) return null;
  const set = async (p: Pickup, ready: boolean) => {
    setBusy(p.id); setErr("");
    const { error } = await requireSupabase().rpc("supplier_set_ready", { p_delivery: p.id, p_ready: ready, p_note: ready ? (note[p.id] ?? "").trim() || null : null });
    setBusy("");
    if (error) setErr(errorText(error, "Could not update this delivery")); else void reload();
  };
  return (
    <section className="sp-card" aria-label="Deliveries waiting for pickup">
      <h3><Truck size={16} style={{ verticalAlign: -3 }} /> Waiting for the driver <small>{data.length}</small></h3>
      {err && <p className="sp-note err" role="alert">{err}</p>}
      <ul className="sp-pickups">
        {data.map(p => (
          <li key={p.id}>
            <div className="sp-pk-top"><b>{p.ref}</b>{p.readyAt ? <Pill s="ready_for_pickup" label="Ready" /> : <Pill s="new" label="Not ready" />}<small>{p.driver ? `Driver: ${p.driver}` : "No driver yet"}</small></div>
            <p className="sp-pk-items">{p.items}</p>
            {p.readyAt ? <small className="sp-muted">Ready since {dateTime(p.readyAt)}{p.readyNote ? ` · ${p.readyNote}` : ""}</small> : (
              <input aria-label={`Note for ${p.ref}`} placeholder="Note for the driver (optional)" maxLength={200} value={note[p.id] ?? ""} onChange={e => setNote(n => ({ ...n, [p.id]: e.target.value }))} />
            )}
            {p.readyAt
              ? <button type="button" className="sp-btn line sm" disabled={busy === p.id} onClick={() => void set(p, false)}><Undo2 size={15} /> Not ready after all</button>
              : <button type="button" className="sp-btn primary sm" disabled={busy === p.id} onClick={() => void set(p, true)}><PackageCheck size={16} /> {busy === p.id ? "Saving…" : "Ready for pickup"}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
