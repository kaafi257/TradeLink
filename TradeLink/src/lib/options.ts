import { useEffect, useState } from "react";
import { supabase, type ProductOption } from "./supabase";

const LADDER = ["xxxs", "xxs", "xs", "s", "m", "l", "xl", "xxl", "2xl", "xxxl", "3xl", "4xl", "5xl"];
/** Sizes in the order people expect: numbers small to large (36, 37, 38 ...), letters as XS, S, M, L, XL, XXL, anything else last. */
export function sortSizes(list: string[]): string[] {
  const key = (z: string): [number, number, string] => {
    const t = z.trim().toLowerCase(), n = parseFloat(t.replace(",", "."));
    if (/^\d+([.,]\d+)?$/.test(t) || (!isNaN(n) && /^\d/.test(t))) return [0, n, t];
    const i = LADDER.indexOf(t.replace(/\s+/g, ""));
    return i >= 0 ? [1, i, t] : [2, 0, t];
  };
  return [...list].sort((a, b) => { const x = key(a), y = key(b); return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]); });
}

/** The sizes and colours a product comes in, as the owner set them in the product form. */
export type SizePrice = { price: number; sale: number | null };
export type Variants = { sizes: string[]; colors: { label: string; hex: string }[]; prices?: Record<string, SizePrice> };

/** The product as the customer sees it once a size is chosen: that size's own price replaces the product price. */
export type Sized<P> = P & { _sz?: true };
export function sizeProduct<P extends { retail_price?: number | null; sale_price?: number | null }>(p: P, v: Variants | undefined, size: string | undefined): Sized<P> {
  const sp = size && v?.prices ? v.prices[size.toLowerCase()] : undefined;
  return sp ? { ...p, retail_price: sp.price, sale_price: sp.sale, _sz: true } : p;
}
/** True when sizes of this product cost different amounts. */
export const hasSizePrices = (v: Variants | undefined) => !!v?.prices && Object.keys(v.prices).length > 0;
/** The lowest price of the product over its sizes (for "from 800 ETB"). */
export function fromPrice(v: Variants | undefined): number | null {
  if (!hasSizePrices(v)) return null;
  const list = Object.values(v!.prices!).map(x => (x.sale && x.sale < x.price ? x.sale : x.price));
  return Math.min(...list);
}
export type Pick = { size?: string; color?: string };

let cache: Map<string, Variants> | null = null;
let inflight: Promise<Map<string, Variants>> | null = null;

async function load(): Promise<Map<string, Variants>> {
  const m = new Map<string, Variants>();
  if (!supabase) return m;
  const rows: ProductOption[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    let r: { data: unknown[] | null; error: unknown } = await supabase.from("public_product_options").select("product_id,kind,label,color_hex,sort_order,price,sale_price").order("sort_order").range(from, from + 999);
    // Before migration 0119 has run those two columns do not exist: ask again without them.
    if (r.error) r = await supabase.from("public_product_options").select("product_id,kind,label,color_hex,sort_order").order("sort_order").range(from, from + 999);
    if (r.error) break; // the options table may not exist yet: the shop then simply shows no sizes or colours
    rows.push(...((r.data ?? []) as ProductOption[]));
    if ((r.data ?? []).length < 1000) break;
  }
  for (const o of rows) {
    const v = m.get(o.product_id) ?? { sizes: [], colors: [] };
    if (o.kind === "size") { v.sizes.push(o.label); if (o.price && Number(o.price) > 0) (v.prices ??= {})[o.label.toLowerCase()] = { price: Number(o.price), sale: o.sale_price && Number(o.sale_price) > 0 ? Number(o.sale_price) : null }; } else v.colors.push({ label: o.label, hex: /^#[0-9a-fA-F]{6}$/.test(o.color_hex ?? "") ? o.color_hex! : "#111111" });
    m.set(o.product_id, v);
  }
  m.forEach(v => { v.sizes = sortSizes(v.sizes); });
  return m;
}

/** Sizes and colours for every product that has any, loaded once and kept for the visit. */
export function useOptionMap(): Map<string, Variants> {
  const [map, setMap] = useState<Map<string, Variants>>(cache ?? new Map());
  useEffect(() => {
    if (cache) return;
    let on = true;
    (inflight ??= load().then(m => (cache = m))).then(m => { if (on) setMap(m); }).catch(() => { inflight = null; });
    return () => { on = false; };
  }, []);
  return map;
}

/** "Size M, Colour Black", or an empty string when nothing was chosen. */
export const pickText = (p: Pick | undefined) => [p?.size && `Size ${p.size}`, p?.color && `Colour ${p.color}`].filter(Boolean).join(", ");

/** The size and colour each customer chose, read back from an order's notes. Checkout writes one line per product: "Nick Shoes: Size 42, Colour Black". */
export function picksFromNotes(notes: string | null | undefined): Map<string, Pick[]> {
  const out = new Map<string, Pick[]>();
  for (const raw of (notes ?? "").split("\n")) {
    const at = raw.lastIndexOf(": ");
    if (at < 1) continue;
    const text = raw.slice(at + 2);
    const size = /(?:^|, )Size ([^,]+)/.exec(text)?.[1]?.trim(), color = /(?:^|, )Colour (.+?)(?:, (?:Size|Colour) |$)/.exec(text)?.[1]?.trim();
    if (!size && !color) continue;
    const name = raw.slice(0, at).trim();
    out.set(name, [...(out.get(name) ?? []), { size, color }]);
  }
  return out;
}
