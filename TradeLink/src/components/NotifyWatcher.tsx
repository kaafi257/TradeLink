import { useEffect, useRef } from "react";
import { requireSupabase } from "../lib/supabase";
import { buzz } from "../lib/vibrate";

/** Watches the signed-in person's unread notifications and buzzes when a new one arrives. Used by the admin, driver and supplier apps. Renders nothing. */
export default function NotifyWatcher() {
  const last = useRef<number | null>(null);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      if (document.visibilityState === "hidden") return;
      try {
        const r = await requireSupabase().from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
        if (stop || r.error || r.count == null) return;
        if (last.current !== null && r.count > last.current) buzz();
        last.current = r.count;
      } catch { /* keep the last number */ }
    };
    void check();
    const t = window.setInterval(() => void check(), 15000);
    const f = () => void check();
    window.addEventListener("focus", f); document.addEventListener("visibilitychange", f);
    return () => { stop = true; window.clearInterval(t); window.removeEventListener("focus", f); document.removeEventListener("visibilitychange", f); };
  }, []);
  return null;
}
