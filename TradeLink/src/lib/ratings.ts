import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type Rating = { average: number; reviews: number };
const DEV = "tradelink-device";
const MINE = "tradelink-my-stars";

/** A random id kept in this browser, so one device gives one rating per product. */
export function deviceId(): string {
  try {
    let d = localStorage.getItem(DEV);
    if (!d || d.length < 8) { d = (crypto.randomUUID?.() ?? `${Date.now()}${Math.random()}`.replace(/\W/g, "")).slice(0, 40); localStorage.setItem(DEV, d); }
    return d;
  } catch { return `s${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`; }
}
const readMine = (): Record<string, number> => { try { return JSON.parse(localStorage.getItem(MINE) ?? "{}") ?? {}; } catch { return {}; } };

/** Average stars of published reviews per product, loaded once, plus the stars this browser has given. */
export function useRatings() {
  const [map, setMap] = useState<Map<string, Rating>>(new Map());
  const [mine, setMine] = useState<Record<string, number>>(readMine);
  useEffect(() => {
    if (!supabase) return;
    let live = true;
    void supabase.from("public_product_ratings").select("product_id, average, reviews").then(({ data }) => {
      if (!live || !data) return;
      setMap(new Map(data.map(r => [r.product_id as string, { average: Number(r.average), reviews: Number(r.reviews) }])));
    });
    return () => { live = false; };
  }, []);
  const rate = useCallback(async (id: string, stars: number, name: string, comment: string) => {
    if (!supabase) throw new Error("Not available right now.");
    const { error } = await supabase.rpc("rate_product", { p_product: id, p_rating: stars, p_name: name, p_comment: comment, p_device: deviceId() });
    if (error) throw new Error(error.message);
    const next = { ...readMine(), [id]: stars };
    try { localStorage.setItem(MINE, JSON.stringify(next)); } catch { /* ignore */ }
    setMine(next);
  }, []);
  return { get: (id: string) => map.get(id), mine: (id: string) => mine[id] ?? 0, rate };
}
