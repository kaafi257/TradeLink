import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export type TickerSpeed = "slow" | "normal" | "fast";
export type Ticker = { moving: boolean; speed: TickerSpeed };

/** Whether the top announcement bar scrolls like a ticker (Marketing & Promotion → Banner sizes). Off until the database update (0105) is run and the switch is turned on. */
export function useTicker(): Ticker {
  const [t, setT] = useState<Ticker>({ moving: false, speed: "normal" });
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("announcement_bar").select("moving,speed").eq("id", 1).maybeSingle().then(r => {
      if (!r.error && r.data) setT({ moving: !!r.data.moving, speed: (r.data.speed as TickerSpeed) ?? "normal" });
    });
  }, []);
  return t;
}
