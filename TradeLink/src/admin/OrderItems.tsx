import { useState } from "react";
import { photoUrl, requireSupabase } from "../lib/supabase";
import { ProductPhoto } from "../components/ProductPhoto";
import { useAdmin } from "./AdminData";
import { useLoad } from "./suite";
import { picksFromNotes, useOptionMap, type Pick } from "../lib/options";
import VariantChips from "../components/VariantChips";
import "./order-items.css";

type Line = { product_id: string | null; product_name: string; quantity: number; unit: string; unit_price: number; line_total: number; products: { image_url: string | null; package_size: string | null } | null };
const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(Number(n) || 0)} ETB`;
const num = (n: number) => new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(Number(n) || 0);

/** What was ordered: picture, name, size, quantity and price of every line. Shown first, so whoever checks a payment sees what the money is for. */
export default function OrderItems({ orderNumber }: { orderNumber: string }) {
  const { orders } = useAdmin();
  const known = orders.find(o => o.order_number === orderNumber)?.id;
  const found = useLoad(async () => {
    if (known) return known;
    const { data } = await requireSupabase().from("orders").select("id").eq("order_number", orderNumber).maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }, [orderNumber, known]);
  const id = known ?? found.data ?? undefined;
  const [zoom, setZoom] = useState<{ src: string; name: string } | null>(null);
  const q = useLoad(async () => {
    if (!id) return [] as Line[];
    const { data, error } = await requireSupabase().from("order_items").select("product_id, product_name, quantity, unit, unit_price, line_total, products(image_url, package_size)").eq("order_id", id).order("product_name");
    if (error) throw error;
    return (data ?? []) as unknown as Line[];
  }, [id]);
  const noted = useLoad(async () => {
    if (!id) return "";
    const { data } = await requireSupabase().from("orders").select("delivery_notes").eq("id", id).maybeSingle();
    return (data?.delivery_notes as string | null) ?? "";
  }, [id]);
  const options = useOptionMap();
  const lines = q.data ?? [];
  // What the customer chose for each product (size, colour), matched to the lines by product name, in order.
  const left = picksFromNotes(noted.data);
  // A priced size is saved on the line itself: "Nick Shoes (36)". The notes file the choice under the plain product name.
  const picks: (Pick | undefined)[] = lines.map(l => {
    const name = l.product_name.trim(), m = /^(.*\S) \((.+)\)$/.exec(name);
    const sizes = options.get(l.product_id ?? "")?.sizes ?? [];
    const inName = m && sizes.some(z => z.trim().toLowerCase() === m[2].trim().toLowerCase()) ? m[2].trim() : undefined;
    const pick = left.get(name)?.shift() ?? (m ? left.get(m[1].trim())?.shift() : undefined);
    const size = pick?.size ?? inName;
    return size || pick?.color ? { size, color: pick?.color } : undefined;
  });
  const hasOpts = (l: Line) => !!(options.get(l.product_id ?? "")?.sizes.length || options.get(l.product_id ?? "")?.colors.length);
  if (q.error) return <p className="oi-load" role="status">The ordered products could not be loaded.</p>;
  if (!q.loading && !lines.length) return null;
  return (
    <section className="oi" aria-label="Ordered products">
      <h4>Ordered products <small>{lines.length}</small></h4>
      {q.loading && <p className="oi-load" role="status">Loading products…</p>}
      <ul>
        {lines.map((l, i) => {
          const src = photoUrl(l.products?.image_url);
          return (
            <li key={i}>
              <button type="button" className="oi-img" aria-label={`Enlarge ${l.product_name}`} onClick={() => src && setZoom({ src, name: l.product_name })}><ProductPhoto value={l.products?.image_url} size={20} /></button>
              <span className="oi-t"><b>{l.product_name}</b>
                <span className="oi-meta"><span className="oi-q">×{num(l.quantity)}</span><small>{[l.products?.package_size, hasOpts(l) ? `${etb(l.unit_price)} each` : `${num(l.quantity)} ${l.unit} × ${etb(l.unit_price)}`].filter(Boolean).join(" · ")}</small></span>
                {(picks[i]?.size || picks[i]?.color) && (
                  <span className="oi-pick" aria-label="Customer's choice">
                    {picks[i]?.size && <span className="oi-sz"><i>Size</i><b>{picks[i]!.size}</b></span>}
                    {picks[i]?.color && <span className="oi-co"><i>Colour</i><span className="sw" style={{ background: options.get(l.product_id ?? "")?.colors.find(c => c.label.toLowerCase() === picks[i]!.color!.toLowerCase())?.hex ?? "#d9e2f3" }} aria-hidden="true" /><b>{picks[i]!.color}</b></span>}
                  </span>)}
                {!(picks[i]?.size || picks[i]?.color) && hasOpts(l) ? (
                  <span className="oi-avail"><small>No choice recorded. Comes in:</small><VariantChips options={options.get(l.product_id ?? "")} /></span>) : null}
              </span>
              <em>{etb(l.line_total)}</em>
            </li>);
        })}
      </ul>
      {zoom && <div className="oi-lb" role="dialog" aria-label={zoom.name} onClick={() => setZoom(null)}><img src={zoom.src} alt={zoom.name} /></div>}
    </section>
  );
}
