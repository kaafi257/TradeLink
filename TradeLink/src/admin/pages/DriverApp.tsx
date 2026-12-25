import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Home, Truck, User, Wallet } from "lucide-react";
import { callRpc, ErrorNote, useAction, useLoad } from "../suite";
import { getFix } from "../../lib/gps";
import { useBuzzOnIncrease } from "../../lib/vibrate";
import { useAdmin } from "../AdminData";
import { MENU_ON } from "../nav";
import { EarnTab, HomeTab, JobsTab, ProfileTab } from "../driver/Tabs";
import type { Ctx, Mine, Ready } from "../driver/types";
import "../ops/ops.css";
import "../driver/driver.css";
import "../driver/driverSkin.css";

type Tab = "home" | "jobs" | "earn" | "me";

/** The driver app: Home, Deliveries, Earnings, Profile. Built for one hand: big buttons, one next step per delivery. */
export default function DriverApp() {
  const mine = useLoad(() => callRpc<Mine>("driver_my_jobs"), []);
  // Which of my deliveries the supplier has marked ready. Stays empty until migration 0045 is run; nothing else depends on it.
  const readyMap = useLoad(() => callRpc<{ id: string; note: string | null; supplier: string | null }[]>("delivery_ready_map").catch(() => null), []);
  // A supplier marking an order ready buzzes the phone. Messages from Ashawa Online buzz through NotifyWatcher in the layout.
  useBuzzOnIncrease(readyMap.data?.length ?? 0);
  const { busy, run } = useAction();
  const [tab, setTab] = useState<Tab>("home");
  const [here, setHere] = useState<[number, number] | null>(null);
  const [gps, setGps] = useState("");
  const last = useRef(0);
  const online = !!mine.data?.online;

  // While online the phone shares its position every few seconds. A phone that is standing still sends no new reading, so the last one is
  // sent again every 15 s (and when the app comes back to the screen); otherwise customers and staff see the driver as gone.
  useEffect(() => {
    if (!online) return;
    if (!navigator.geolocation) { setGps("This phone cannot share its location."); return; }
    let latest: { lat: number; lng: number; heading: number | null; acc: number | null; at: number } | null = null;
    const send = () => {
      if (!latest || document.visibilityState === "hidden") return;
      last.current = Date.now();
      void callRpc("agent_report_location", { p_lat: latest.lat, p_lng: latest.lng, p_heading: latest.heading, p_accuracy: latest.acc }).catch(() => {});
    };
    const id = navigator.geolocation.watchPosition(
      pos => {
        setGps(""); setHere([pos.coords.latitude, pos.coords.longitude]);
        const acc = pos.coords.accuracy ?? null;
        // A rough network reading must not replace a good GPS reading from the last half minute.
        if (latest && acc != null && latest.acc != null && acc > 150 && acc > latest.acc * 3 && Date.now() - latest.at < 30000) return;
        latest = { lat: pos.coords.latitude, lng: pos.coords.longitude, heading: pos.coords.heading ?? null, acc, at: Date.now() };
        if (Date.now() - last.current >= 6000) send();
      },
      err => setGps(err.code === 1 ? "Location is off. Turn on GPS and allow location for this site so the team and customers can see you." : "Could not get your location."),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 });
    const beat = window.setInterval(() => { if (latest && Date.now() - last.current >= 14000) send(); }, 5000);
    const vis = () => { if (document.visibilityState === "visible") send(); };
    document.addEventListener("visibilitychange", vis);
    return () => { navigator.geolocation.clearWatch(id); window.clearInterval(beat); document.removeEventListener("visibilitychange", vis); };
  }, [online]);

  useEffect(() => { const t = window.setInterval(() => { mine.reload(); readyMap.reload(); }, 12000); return () => window.clearInterval(t); }, [mine.reload, readyMap.reload]);

  const toggle = useCallback(() => void run(async () => {
    if (!online) { const f = await getFix(); setHere([f.lat, f.lng]); }
    await callRpc("driver_set_online", { p_online: !online });
    if (online) setHere(null);
    mine.reload();
  }), [online, run, mine]);

  const ready: Ready | undefined = readyMap.data ? Object.fromEntries(readyMap.data.map(r => [r.id, { note: r.note, supplier: r.supplier }])) : undefined;
  const ctx: Ctx = { ready, mine: mine.data, online, here, gps, busy, reload: mine.reload, toggle, act: run, go: setTab };
  const offers = (mine.data?.jobs ?? []).filter(j => !j.accepted && j.status === "assigned").length;
  // The owner decides in Settings which tabs a driver sees. Until menu permissions are switched on (migration 0079), every tab shows.
  const { can } = useAdmin();
  const gate = (k: string) => !can(MENU_ON) || can(k);
  const items = ([["home", "Home", Home], ["jobs", "Deliveries", Truck], ["earn", "Earnings", Wallet], ["me", "Profile", User]] as [Tab, string, typeof Home][]).filter(([id]) => id !== "earn" || gate("driver.earn"));
  return (
    <div className="dv">
      <ErrorNote text={mine.error} />
      {tab === "home" && <HomeTab c={ctx} />}
      {tab === "jobs" && <JobsTab c={ctx} />}
      {tab === "earn" && gate("driver.earn") && <EarnTab />}
      {tab === "me" && <ProfileTab c={ctx} />}
      <div className="dv-nav"><nav aria-label="Driver" style={{ "--i": Math.max(0, items.findIndex(([id]) => id === tab)), "--n": items.length } as CSSProperties}>
        <span className="dv-ind" aria-hidden="true" />
        {items.map(([id, label, Icon]) => <button key={id} type="button" className={tab === id ? "on" : ""} onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}><Icon size={22} />{label}{id === "home" && offers > 0 && <span className="dot">{offers}</span>}</button>)}
      </nav></div>
    </div>
  );
}
