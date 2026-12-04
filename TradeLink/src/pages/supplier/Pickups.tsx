import { useState } from "react";
import { PackageCheck, Undo2, Truck, BadgeCheck, UserRound, ScanLine } from "lucide-react";
import { qrPath } from "../../lib/qr";
import { errorText, requireSupabase } from "../../lib/supabase";
import { Pill, dateTime, useLoad } from "./ops";

type Pickup = { id: string; ref: string; status: string; createdAt: string; driver: string | null; readyAt: string | null; readyNote: string | null; items: string; code: string | null; shop: string | null; total: number; lines: Line[] };
type Line = { name: string; size: string | null; qty: number; unit: string; price: number; total: number };
const etb = (n: number) => `${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB`;
const num = (n: number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });

function Qr({ text }: { text: string }) {
  const { d, size } = qrPath(text);
  return <svg className="sp-qr" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={`QR code ${text}`} shapeRendering="crispEdges"><rect x="-2" y="-2" width={size + 4} height={size + 4} fill="#fff" /><path d={d} fill="#0b1f3a" /></svg>;
}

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
          <li key={p.id} className="sp-pcard">
            <div className="sp-pc-head">
              <small>{p.shop ?? "Your shop"} · Pickup order</small>
              <b>{p.ref}</b>
              <span className="sp-pc-chips"><span className="ok"><BadgeCheck size={14} /> Payment approved</span>{p.readyAt ? <span className="rd"><PackageCheck size={14} /> Ready</span> : null}</span>
              <span className="sp-pc-drv"><UserRound size={14} /> {p.driver ? `Driver: ${p.driver}` : "No driver yet"}</span>
            </div>
            <div className="sp-pc-lines">
              {p.lines?.length ? p.lines.map((l, i) => (
                <div key={i} className="sp-pc-line">
                  <div><b>{l.name}</b>{l.size ? <em>{l.size}</em> : null}<small>{num(l.qty)} {l.unit} × {etb(l.price)}</small></div>
                  <strong>{etb(l.total)}</strong>
                </div>
              )) : <p className="sp-pk-items">{p.items}</p>}
              <div className="sp-pc-total"><span>Total for you</span><b>{etb(p.total)}</b></div>
            </div>
            {p.code ? (
              <div className="sp-pc-qr">
                <Qr text={`TL:${p.code}`} />
                <p><ScanLine size={15} /> The driver scans this code</p>
                <code aria-label="Pickup code">{p.code.slice(0, 4)} {p.code.slice(4)}</code>
              </div>
            ) : <p className="sp-muted sp-pc-wait">{p.driver ? "The QR code is not ready yet. Ask the TradeLink team to finish the update." : "The QR code appears when a driver is assigned."}</p>}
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
