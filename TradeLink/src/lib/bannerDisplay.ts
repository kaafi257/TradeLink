import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type BannerSize = "small" | "medium" | "large" | "custom";
export type BannerFit = "whole" | "fill";
export type BannerLook = { size: BannerSize; fit: BannerFit; hidden?: boolean; sort?: number; height?: number | null };
type Row = { banner_key: string; size: BannerSize; fit: BannerFit; hidden?: boolean; sort?: number; height?: number | null };

export const SIZE_PX: Record<Exclude<BannerSize, "custom">, number> = { small: 150, medium: 230, large: 340 };
/** The picture height, in pixels, a panel is shown at. Medium is the default. */
export const heightOf = (l: Pick<BannerLook, "size" | "height">) => (l.size === "custom" ? Math.min(600, Math.max(100, Number(l.height) || SIZE_PX.medium)) : SIZE_PX[l.size]);

/** What the admin chose for each promotion panel (Marketing & Promotion → Banner sizes). Before the database updates (0103, 0104) are run, nothing is set and banners look as before. */
export function useBannerDisplay(): Record<string, BannerLook> {
  const [map, setMap] = useState<Record<string, BannerLook>>({});
  useEffect(() => {
    const db = supabase;
    if (!db) return;
    void (async () => {
      let r = await db.from("banner_display").select("banner_key,size,fit,hidden,sort,height");
      if (r.error) r = await db.from("banner_display").select("banner_key,size,fit");   // 0104 not run yet
      if (r.error || !r.data) return;
      const m: Record<string, BannerLook> = {};
      for (const x of r.data as Row[]) m[x.banner_key] = { size: x.size, fit: x.fit, hidden: x.hidden, sort: x.sort, height: x.height };
      setMap(m);
    })();
  }, []);
  return map;
}
