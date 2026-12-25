import { Truck, UserRound, ScanLine, Package, Wallet, ChevronDown, Check, Minus, Plus } from "lucide-react";
import { qrPath } from "../../lib/qr";
import { useState } from "react";
import { photoUrl, requireSupabase } from "../../lib/supabase";
import { ProductPhoto } from "../../components/ProductPhoto";
import { useLoad } from "./ops";
import { picksFromNotes } from "../../lib/options";

export type Pkg = { id: string; n: number; code: string; pickedUp: boolean };
export type Pickup = { id: string; fid?: string; packages?: Pkg[]; ref: string; status: string; createdAt: string; driver: string | null; readyAt: string | null; readyNote: string | null; items: string; code: string | null; shop: string | null; total: number; lines: Line[] };
type Line = { name: string; size: string | null; qty: number; unit: string; price: number; total: number; image?: string | null; sku?: string | null; brand?: string | null; category?: string | null; about?: string | null; lineName?: string | null; choice?: string | null };
const etb = (n: number) => `${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB`;
/** The customer's size and colour for a line: from the note line the database returns, or the "(36)" on a priced size. */
function choiceOf(l: Line): { size?: string; color?: string } {
  const p = picksFromNotes(`x: ${l.choice ?? ""}`).get("x")?.[0];
  const m = l.lineName && l.lineName.startsWith(`${l.name} (`) && l.lineName.endsWith(")") ? l.lineName.slice(l.name.length + 2, -1).trim() : undefined;
  return { size: p?.size ?? m, color: p?.color };
}
const num = (n: number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });

export function Qr({ text }: { text: string }) {
  const { d, size } = qrPath(text);
  return <svg className="sp-qr" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={`QR code ${text}`} shapeRendering="crispEdges"><rect x="-2" y="-2" width={size + 4} height={size + 4} fill="#fff" /><path d={d} fill="#0b1f3a" /></svg>;
}

/** Orders waiting for a driver or for the pickup. Each card shows the supplier's own items in full detail (picture, size, code, quantity, price, total) and a QR plus an 8-digit code the driver scans or types.
 *  No "ready" button: the card is there as soon as payment is approved and a driver is assigned.
 *  Only the order number and the supplier's own items are shown: never the customer's name, phone or address. */
export function usePickups() {
  return useLoad(async () => {
    const db = requireSupabase();
    // Several suppliers on one order (migration 0072): each supplier sees only its own part, with one QR per package.
    const f = await db.rpc("supplier_fulfilments");
    if (!f.error) {
      return ((f.data ?? []) as (Omit<Pickup, "code" | "id"> & { id: string })[]).map(x => ({ ...x, fid: x.id, code: x.packages?.[0]?.code ?? null })) as Pickup[];
    }
    const { data, error } = await db.rpc("supplier_pickups");
    if (error) throw error;
    return (data ?? []) as Pickup[];
  });
}

/** How many boxes, and "ready for pickup". Every package gets its own QR label, shown on this screen for the driver to scan. */
function PackageTools({ p, reload }: { p: Pickup; reload: () => void }) {
  const have = p.packages?.length || 1;
  const [n, setN] = useState(have);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ready = p.status === "ready";
  const save = async (isReady: boolean) => {
    setBusy(true); setErr("");
    try {
      const { error } = await requireSupabase().rpc("supplier_set_fulfilment_ready", { p_fulfilment: p.fid, p_ready: isReady, p_packages: n, p_note: null, p_pickup: null });
      if (error) throw error;
      reload();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); }
    finally { setBusy(false); }
  };
  return (
    <div className="sp-pkgtools">
      <div className="sp-pkgn"><span>Packages</span>
        <div><button type="button" aria-label="Fewer packages" disabled={busy || n <= 1} onClick={() => setN(v => Math.max(1, v - 1))}><Minus size={16} /></button><b>{n}</b><button type="button" aria-label="More packages" disabled={busy || n >= 50} onClick={() => setN(v => Math.min(50, v + 1))}><Plus size={16} /></button></div>
      </div>
      {n !== have && <button type="button" className="sp-pkgbtn" disabled={busy} onClick={() => void save(ready)}>Update labels</button>}
      <button type="button" className={`sp-pkgbtn${ready ? " on" : ""}`} disabled={busy} onClick={() => void save(!ready)}>{ready ? <><Check size={15} /> Ready. Tap to undo</> : "Ready for pickup"}</button>
      {err && <small className="sp-pkgerr" role="alert">{err}</small>}
    </div>
  );
}

export default function Pickups() {
  const { data, error, reload } = usePickups();
  const [zoom, setZoom] = useState<{ src: string; name: string } | null>(null);
  // Before the database update is run, or for a supplier with nothing to hand over, this card stays hidden.
  if (error || !data?.length) return null;
  return (
    <section className="sp-card" aria-label="Deliveries waiting for pickup">
      <h3><Truck size={16} style={{ verticalAlign: -3 }} /> Waiting for the driver <small>{data.length}</small></h3>
      <ul className="sp-pickups">
        {data.map(p => (
          <li key={p.id} className="sp-pcard sp-pc2">
            <div className="sp-pc2-hero">
              <small>{p.packages && p.packages.length > 1 ? `Show these ${p.packages.length} labels to the driver` : "Show this to the driver"}</small>
              {p.packages?.length ? (
                <div className={`sp-pkgs${p.packages.length > 1 ? " many" : ""}`}>
                  {p.packages.map(k => (
                    <div key={k.id} className={`sp-pkg${k.pickedUp ? " done" : ""}`}>
                      {p.packages!.length > 1 && <small>Package {k.n} of {p.packages!.length}{k.pickedUp ? " · scanned" : ""}</small>}
                      <div className="sp-pc2-qr"><Qr text={`TL:${k.code}`} /></div>
                      <code aria-label="Pickup number">{k.code.slice(0, 4)} {k.code.slice(4)}</code>
                    </div>))}
                </div>
              ) : p.code ? (
                <>
                  <div className="sp-pc2-qr"><Qr text={`TL:${p.code}`} /></div>
                  <code aria-label="Pickup number">{p.code.slice(0, 4)} {p.code.slice(4)}</code>
                </>
              ) : <p className="sp-pc2-wait">{p.driver ? "The code is not ready yet. Ask the Ashawa Online team." : "The code appears when a driver is assigned."}</p>}
              {(p.packages?.length || p.code) && <span className="sp-pc2-tip"><ScanLine size={15} /> The driver scans each label or types the number</span>}
            </div>
            <div className="sp-pc2-info">
              <div className="sp-pc2-row"><span className="ic"><UserRound size={20} /></span><div><small>Order {p.ref}</small><b>{p.driver ? p.driver : "Driver not chosen yet"}</b></div></div>
              <div className="sp-pc2-row"><span className="ic g"><Wallet size={20} /></span><div><small>You get paid</small><b>{etb(p.total)}</b></div></div>
              {p.fid && <PackageTools key={`${p.fid}:${p.packages?.length ?? 0}:${p.status}`} p={p} reload={reload} />}
              <details className="sp-pc2-items">
                <summary><span>Items · {p.lines?.length || 1}</span><ChevronDown size={18} /></summary>
                {p.lines?.length ? p.lines.map((l, i) => (
                  <div key={i} className="sp-pc-line">
                    <button type="button" className="sp-pc-img big" aria-label={`View ${l.name} picture`} onClick={() => l.image && setZoom({ src: photoUrl(l.image) ?? "", name: l.name })}><ProductPhoto value={l.image} alt={l.name} size={28} /></button>
                    <div>
                      <b>{l.name}</b>
                      {(() => { const c = choiceOf(l); return c.size || c.color ? <span className="sp-pc-pick" aria-label="Customer's choice">{c.size && <span><i>Size</i><b>{c.size}</b></span>}{c.color && <span><i>Colour</i><b>{c.color}</b></span>}</span> : null; })()}
                      <span className="sp-pc-tags">{l.size ? <em>{l.size}</em> : null}{l.brand ? <em>{l.brand}</em> : null}</span>
                      {l.sku ? <small>Product code {l.sku}</small> : null}
                      <small className="sp-pc-qty">{choiceOf(l).size || choiceOf(l).color ? `×${num(l.qty)} · ${etb(l.price)} each` : `${num(l.qty)} ${l.unit} × ${etb(l.price)}`}</small>
                    </div>
                    <strong>{etb(l.total)}</strong>
                  </div>
                )) : <p className="sp-pk-items">{p.items}</p>}
              </details>
            </div>
          </li>
        ))}
      </ul>
      {zoom && (
        <div className="sp-zoom" role="dialog" aria-modal="true" aria-label={zoom.name} onClick={() => setZoom(null)}>
          <img src={zoom.src} alt={zoom.name} />
          <span>{zoom.name} · tap to close</span>
        </div>)}
    </section>
  );
}
