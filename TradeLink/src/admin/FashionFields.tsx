import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { ArrowLeft, ArrowRight, ImagePlus, X } from "lucide-react";
import { requireSupabase, type ProductImage, type ProductOption } from "../lib/supabase";
import type { Resolved } from "../lib/variantPresets";
import VariantEditor from "../components/VariantEditor";
import { IMAGE_ACCEPT, checkImage, removeProductImage, uploadProductImage } from "../lib/upload";

const MAX_EXTRA = 7; // the main image plus up to 7 more = 8 photos in the gallery
type Photo = { key: string; id?: string; url: string; file?: File };
type Color = { label: string; hex: string };

/**
 * Extra photos, sizes and colours for a product (tables from migration 0006).
 * `ready` stays false when those tables do not exist yet, so the normal product form keeps working before the migration.
 */
export function useFashionEditor(productId: string | null, notify: (m: string) => void) {
  const [ready, setReady] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [colors, setColors] = useState<Color[]>([]);
  // What each size costs, as typed (empty = the product price). Keys are the lower-case size names.
  const [prices, setPrices] = useState<Record<string, { price: string; sale: string }>>({});
  const [byProduct, setByProduct] = useState(false);
  const original = useRef<Photo[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      const s = requireSupabase();
      const probe = await s.from("product_options").select("id").limit(1);
      if (!live || probe.error) return;
      setReady(true);
      if (!productId) return;
      const [im, op] = await Promise.all([
        s.from("product_images").select("*").eq("product_id", productId).order("sort_order"),
        s.from("product_options").select("*").eq("product_id", productId).order("sort_order"),
      ]);
      if (!live) return;
      const ph = ((im.data ?? []) as ProductImage[]).map(r => ({ key: r.id, id: r.id, url: r.url }));
      original.current = ph; setPhotos(ph);
      const opts = (op.data ?? []) as ProductOption[];
      setSizes(opts.filter(o => o.kind === "size").map(o => o.label));
      const pr: Record<string, { price: string; sale: string }> = {};
      for (const o of opts) if (o.kind === "size" && o.price) pr[o.label.toLowerCase()] = { price: String(o.price), sale: o.sale_price ? String(o.sale_price) : "" };
      setPrices(pr); setByProduct(Object.keys(pr).length > 0);
      setColors(opts.filter(o => o.kind === "color").map(o => ({ label: o.label, hex: o.color_hex || "#111111" })));
    })();
    return () => { live = false; };
  }, [productId]);

  const addPhotos = (files: FileList | null) => {
    if (!files) return;
    const next: Photo[] = [];
    for (const f of Array.from(files)) {
      const problem = checkImage(f);
      if (problem) { notify(problem); continue; }
      next.push({ key: crypto.randomUUID(), url: URL.createObjectURL(f), file: f });
    }
    setPhotos(p => [...p, ...next].slice(0, MAX_EXTRA));
  };
  const removePhoto = (key: string) => setPhotos(p => p.filter(x => x.key !== key));
  const movePhoto = (key: string, d: number) => setPhotos(p => { const i = p.findIndex(x => x.key === key), j = i + d; if (i < 0 || j < 0 || j >= p.length) return p; const c = [...p]; [c[i], c[j]] = [c[j]!, c[i]!]; return c; });

  /** Saves photos and options for a product that already exists. Throws on failure. */
  const save = async (id: string) => {
    if (!ready) return;
    const s = requireSupabase();
    const keepIds = new Set(photos.filter(p => p.id).map(p => p.id!));
    const gone = original.current.filter(p => p.id && !keepIds.has(p.id));
    if (gone.length) {
      const { error } = await s.from("product_images").delete().in("id", gone.map(g => g.id!));
      if (error) throw error;
      gone.forEach(g => void removeProductImage(g.url));
    }
    for (const [i, p] of photos.entries()) {
      if (p.id) { await s.from("product_images").update({ sort_order: (i + 1) * 10 }).eq("id", p.id); continue; }
      const url = await uploadProductImage(p.file!);
      const { error } = await s.from("product_images").insert({ product_id: id, url, sort_order: (i + 1) * 10 });
      if (error) { void removeProductImage(url); throw error; }
    }
    // Options have nothing depending on them, so they are simply replaced.
    const del = await s.from("product_options").delete().eq("product_id", id);
    if (del.error) throw del.error;
    const rows = [
      ...sizes.map((label, i) => {
        const pr = byProduct ? prices[label.toLowerCase()] : undefined, price = Number(pr?.price) || 0, sale = Number(pr?.sale) || 0;
        // The price columns come with migration 0119, so they are only sent when a size really has a price.
        return { product_id: id, kind: "size", label, color_hex: null, sort_order: (i + 1) * 10, ...(price > 0 ? { price, sale_price: sale > 0 && sale < price ? sale : null } : {}) };
      }),
      ...colors.map((c, i) => ({ product_id: id, kind: "color", label: c.label, color_hex: c.hex, sort_order: (i + 1) * 10 })),
    ];
    if (rows.length) { const ins = await s.from("product_options").insert(rows); if (ins.error) throw ins.error; }
  };

  /** The lowest size price, when every size has one (this becomes the "from" price of the product). */
  const lowestPrice = (): number | null => {
    if (!byProduct || sizes.length === 0) return null;
    const list = sizes.map(z => Number(prices[z.toLowerCase()]?.price) || 0);
    return list.every(v => v > 0) ? Math.min(...list) : null;
  };
  const priceProblem = (): string | null => {
    if (!byProduct || sizes.length === 0) return null;
    for (const z of sizes) {
      const p = prices[z.toLowerCase()], v = Number(p?.price) || 0, s = Number(p?.sale) || 0;
      if (!(v > 0)) return `Type a price for size ${z}, or switch off "Price depends on size".`;
      if (s && !(s < v)) return `The sale price of size ${z} must be lower than its price.`;
    }
    return null;
  };

  return { ready, photos, addPhotos, removePhoto, movePhoto, sizes, setSizes, colors, setColors, prices, setPrices, byProduct, setByProduct, lowestPrice, priceProblem, save };
}

export function FashionFields({ ed, preset, catName }: { ed: ReturnType<typeof useFashionEditor>; preset?: Resolved; catName?: string }) {
  const fileRef = useRef<HTMLInputElement>(null);
  if (!ed.ready) return null;

  const pick = (e: ChangeEvent<HTMLInputElement>) => { ed.addPhotos(e.target.files); e.target.value = ""; };

  return (
    <>
      <div className="full image-field">
        <span className="image-label">More photos (gallery: main image plus up to 7 more)</span>
        <div className="gallery-edit">
          {ed.photos.map((p, i) => (
            <span className="gallery-thumb" key={p.key}>
              <img src={p.url} alt="" />
              <button type="button" aria-label="Remove photo" onClick={() => ed.removePhoto(p.key)}><X size={14} /></button>
              <span className="gallery-move">
                <button type="button" aria-label="Move earlier" disabled={i === 0} onClick={() => ed.movePhoto(p.key, -1)}><ArrowLeft size={13} /></button>
                <button type="button" aria-label="Move later" disabled={i === ed.photos.length - 1} onClick={() => ed.movePhoto(p.key, 1)}><ArrowRight size={13} /></button>
              </span>
            </span>
          ))}
          {ed.photos.length < MAX_EXTRA && <button type="button" className="gallery-add" onClick={() => fileRef.current?.click()}><ImagePlus /><small>Add photos</small></button>}
          <input ref={fileRef} type="file" accept={IMAGE_ACCEPT} multiple onChange={pick} hidden />
        </div>
        <small>Customers see the main image first, then these in this order. Use the arrows to reorder.</small>
      </div>
      <VariantEditor sizes={ed.sizes} setSizes={ed.setSizes} colors={ed.colors} setColors={ed.setColors} preset={preset} catName={catName} />
      {ed.sizes.length > 0 && (
        <div className="full sz-price">
          <label className="sz-sw"><input type="checkbox" checked={ed.byProduct} onChange={e => ed.setByProduct(e.target.checked)} /> <b>Price depends on size</b></label>
          <small>For products sold in different sizes at different prices, like 1 L, 5 L and 20 L. The shop shows "from" the lowest price and the customer sees each size's own price.</small>
          {ed.byProduct && (
            <div className="sz-rows">
              <div className="sz-h"><span>Size</span><span>Price (ETB)</span><span>Sale price <i>(optional)</i></span></div>
              {ed.sizes.map(z => { const k = z.toLowerCase(), v = ed.prices[k] ?? { price: "", sale: "" };
                const set = (patch: Partial<typeof v>) => ed.setPrices(m => ({ ...m, [k]: { ...v, ...patch } }));
                return (
                  <div className="sz-r" key={z}>
                    <b>{z}</b>
                    <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="0.00" aria-label={`Price of size ${z}`} value={v.price} onChange={e => set({ price: e.target.value })} />
                    <input type="number" inputMode="decimal" min="0" step="0.01" placeholder="none" aria-label={`Sale price of size ${z}`} value={v.sale} onChange={e => set({ sale: e.target.value })} />
                  </div>);
              })}
              {ed.lowestPrice() !== null && <small>The product's own price will be set to the lowest size price ({ed.lowestPrice()} ETB) so cards can show "from".</small>}
            </div>)}
        </div>)}
    </>
  );
}
