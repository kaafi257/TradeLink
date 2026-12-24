import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Tier = { product_id: string; min_qty: number; unit_price: number; label: string | null };
export type FlashProgress = { promotion_id: string; stock_limit: number; sold: number };
export type Extras = { tiers: Tier[]; flash: FlashProgress[] };

let cache: Extras | null = null;
let inflight: Promise<Extras> | null = null;
const load = () => {
  if (!supabase) return Promise.resolve<Extras>({ tiers: [], flash: [] });
  inflight ??= Promise.resolve(supabase.rpc("public_offer_extras")).then(r => {
    const d = (r.data ?? {}) as Partial<Extras>;
    cache = r.error ? { tiers: [], flash: [] } : { tiers: (d.tiers ?? []).map(t => ({ ...t, min_qty: Number(t.min_qty), unit_price: Number(t.unit_price) })), flash: (d.flash ?? []).map(f => ({ ...f, stock_limit: Number(f.stock_limit), sold: Number(f.sold) })) };
    return cache;
  }).catch(() => (cache = { tiers: [], flash: [] })).finally(() => { inflight = null; });
  return inflight;
};

/** Quantity prices and flash-sale progress. Empty until the database update (0097) has been run. */
export function useOfferExtras(): Extras {
  const [x, setX] = useState<Extras>(cache ?? { tiers: [], flash: [] });
  useEffect(() => { let on = true; void load().then(d => { if (on) setX(d); }); return () => { on = false; }; }, []);
  return x;
}

/** The normal one-unit price (sale price when there is one). */
export const baseUnit = (p: { retail_price?: number | null; sale_price?: number | null }) => {
  const r = Number(p.retail_price ?? 0), s = Number(p.sale_price ?? 0);
  return s > 0 && r > 0 && s < r ? s : r;
};

/** The price of one unit when buying `qty`: the lowest of the normal price and the best quantity price reached. Same rule as the checkout function. */
export function unitAt(p: { id: string; retail_price?: number | null; sale_price?: number | null; _sz?: true }, qty: number, tiers: Tier[]) {
  const base = baseUnit(p);
  if (p._sz) return base; // a size with its own price has no quantity price
  const t = tiers.filter(x => x.product_id === p.id && x.min_qty <= qty).sort((a, b) => b.min_qty - a.min_qty)[0];
  return t ? Math.min(base, t.unit_price) : base;
}

export const tiersOf = (id: string, tiers: Tier[]) => tiers.filter(t => t.product_id === id).sort((a, b) => a.min_qty - b.min_qty);
