import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type BannerSize = "small" | "medium" | "large";
export type BannerFit = "whole" | "fill";
export type BannerLook = { size: BannerSize; fit: BannerFit };

/** Picture size and fit chosen per promotion panel (Admin → Banner sizes). Before the database update (0103) is run, nothing is set and banners look as before. */
export function useBannerDisplay(): Record<string, BannerLook> {
  const [map, setMap] = useState<Record<string, BannerLook>>({});
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("banner_display").select("banner_key,size,fit").then(r => {
      if (r.error || !r.data) return;
      const m: Record<string, BannerLook> = {};
      for (const x of r.data as { banner_key: string; size: BannerSize; fit: BannerFit }[]) m[x.banner_key] = { size: x.size, fit: x.fit };
      setMap(m);
    });
  }, []);
  return map;
}
