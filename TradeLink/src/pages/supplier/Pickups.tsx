import { Truck, BadgeCheck, UserRound, ScanLine, Package } from "lucide-react";
import { qrPath } from "../../lib/qr";
import { requireSupabase } from "../../lib/supabase";
import { useLoad } from "./ops";

type Pickup = { id: string; ref: string; status: string; createdAt: string; driver: string | null; readyAt: string | null; readyNote: string | null; items: string; code: string | null; shop: string | null; total: number; lines: Line[] };
type Line = { name: string; size: string | null; qty: number; unit: string; price: number; total: number; image?: string | null; sku?: string | null; brand?: string | null; category?: string | null; about?: string | null };
const etb = (n: number) => `${Number(n).toLocaleString(undefined, { maximumFractionDigits: 2 })} ETB`;
const num = (n: number) => Number(n).toLocaleString(undefined, { maximumFractionDigits: 3 });

function Qr({ text }: { text: string }) {
  const { d, size } = qrPath(text);
  return <svg className="sp-qr" viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label={`QR code ${text}`} shapeRendering="crispEdges"><rect x="-2" y="-2" width={size + 4} height={size + 4} fill="#fff" /><path d={d} fill="#0b1f3a" /></svg>;
}

/** Orders waiting for a driver or for the pickup. Each card shows the supplier's own items in full detail (picture, size, code, quantity, price, total) and a QR plus an 8-digit code the driver scans or types.
 *  No "ready" button: the card is there as soon as payment is approved and a driver is assigned.
 *  Only the order number and the supplier's own items are shown: never the customer's name, phone or address. */
export default function Pickups() {
  const { data, error } = useLoad(async () => {
    const { data, error } = await requireSupabase().rpc("supplier_pickups");
    if (error) throw error;
    return (data ?? []) as Pickup[];
  });
  // Before the database update is run, or for a supplier with nothing to hand over, this card stays hidden.
  if (error || !data?.length) return null;
  return (
    <section className="sp-card" aria-label="Deliveries waiting for pickup">
      <h3><Truck size={16} style={{ verticalAlign: -3 }} /> Waiting for the driver <small>{data.length}</small></h3>
      <ul className="sp-pickups">
        {data.map(p => (
          <li key={p.id} className="sp-pcard">
            <div className="sp-pc-head">
              <small>{p.shop ?? "Your shop"} · Pickup order</small>
              <b>{p.ref}</b>
              <span className="sp-pc-chips"><span className="ok"><BadgeCheck size={14} /> Payment approved</span></span>
              <span className="sp-pc-drv"><UserRound size={14} /> {p.driver ? `Driver: ${p.driver}` : "No driver yet"}</span>
            </div>
            <div className="sp-pc-lines">
              {p.lines?.length ? p.lines.map((l, i) => (
                <div key={i} className="sp-pc-line">
                  <span className="sp-pc-img">{l.image ? <img src={l.image} alt="" loading="lazy" /> : <Package size={22} />}</span>
                  <div>
                    <b>{l.name}</b>
                    <span className="sp-pc-tags">{l.size ? <em>{l.size}</em> : null}{l.brand ? <em>{l.brand}</em> : null}{l.category ? <em>{l.category}</em> : null}</span>
                    {l.sku ? <small>Product code {l.sku}</small> : null}
                    {l.about ? <small className="sp-pc-about">{l.about}</small> : null}
                    <small className="sp-pc-qty">{num(l.qty)} {l.unit} × {etb(l.price)}</small>
                  </div>
                  <strong>{etb(l.total)}</strong>
                </div>
              )) : <p className="sp-pk-items">{p.items}</p>}
              <div className="sp-pc-total"><span>Total for you</span><b>{etb(p.total)}</b></div>
            </div>
            {p.code ? (
              <div className="sp-pc-qr">
                <Qr text={`TL:${p.code}`} />
                <p><ScanLine size={15} /> The driver scans this code, or types the number</p>
                <code aria-label="Pickup number">{p.code.slice(0, 4)} {p.code.slice(4)}</code>
              </div>
            ) : <p className="sp-muted sp-pc-wait">{p.driver ? "The QR code is not ready yet. Ask the TradeLink team to finish the update." : "The QR code appears when a driver is assigned."}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
