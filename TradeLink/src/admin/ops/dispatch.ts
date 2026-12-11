import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { effectiveStatus, km, LATE_AFTER_MIN, type Agent, type Job, type StopMap } from "./ops";

/* ---------- Orders that still need a driver (migration 0076, optional) ---------- */

export type WaitingOrder = {
  orderId: string; ref: string; customer: string; area: string; readyAt: string; lat: number | null; lng: number | null; needsCity: boolean;
  suppliers: { name: string; lat: number | null; lng: number | null }[];
  drivers: { agentId: string; profileId: string; name: string }[];
};
export const ORDER_PREFIX = "o:";
export const isOrderJob = (id: string) => id.startsWith(ORDER_PREFIX);

/** Ready orders that have no delivery yet. Without migration 0076 this stays empty and the map works as before. */
export function useWaitingOrders(pollMs = 15_000) {
  const [orders, setOrders] = useState<WaitingOrder[]>([]);
  const [profiles, setProfiles] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    if (!supabase) return;
    const { data, error } = await supabase.rpc("ops_map_dispatch");
    if (error || !data) return;
    setOrders((data.orders ?? []) as WaitingOrder[]);
    const m: Record<string, string> = {};
    for (const a of (data.agents ?? []) as { agentId: string; profileId: string }[]) m[a.agentId] = a.profileId;
    setProfiles(m);
  }, []);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), pollMs); return () => window.clearInterval(t); }, [load, pollMs]);
  return { orders, profiles, reload: load };
}

/** An order without a delivery shown like a waiting shipment: pickup point, customer point, "Needs a driver". Only orders with both points can be drawn. */
export function orderAsJob(o: WaitingOrder): Job | null {
  const s = o.suppliers.find(x => x.lat != null && x.lng != null);
  if (!s || o.lat == null || o.lng == null) return null;
  return {
    id: ORDER_PREFIX + o.orderId, ref: o.ref, status: "waiting", agentId: null, items: "", fee: 0, distanceKm: null,
    readyAt: o.readyAt, promisedAt: null,
    supplier: { name: o.suppliers.length > 1 ? `${s.name} +${o.suppliers.length - 1}` : s.name, lat: s.lat as number, lng: s.lng as number },
    customer: { name: o.customer, area: o.area, lat: o.lat, lng: o.lng },
  };
}

/* ---------- 1. Nearest driver ---------- */

export type Suggestion = { agent: Agent; km: number };
/** Free drivers with a fresh location, nearest first. `allowed` (agent ids) applies the city rule when known. */
export function nearestDrivers(from: { lat: number; lng: number }, agents: Agent[], now: number, allowed?: Set<string> | null, take = 3): Suggestion[] {
  return agents
    .filter(a => a.lat != null && a.lng != null && a.status === "free" && effectiveStatus(a, now) === "free" && (!allowed || allowed.has(a.id)))
    .map(a => ({ agent: a, km: km(from.lat, from.lng, a.lat as number, a.lng as number) }))
    .sort((x, y) => x.km - y.km).slice(0, take);
}

/* ---------- 2. Arrived / dwell ---------- */
export const ARRIVED_M = 80;
export type Dwell = { where: "pickup" | "drop"; minutes: number; name: string };

/** Which drivers are standing at their next stop, and for how long. The clock starts when this page first sees them there. */
export function useDwell(agents: Agent[], jobs: Job[], stops: StopMap, now: number): Record<string, Dwell> {
  const since = useRef(new Map<string, number>());
  return useMemo(() => {
    const out: Record<string, Dwell> = {}; const seen = new Set<string>();
    for (const a of agents) {
      if (a.lat == null || a.lng == null || !a.jobId) continue;
      const j = jobs.find(x => x.id === a.jobId); if (!j) continue;
      const st = stops[j.id];
      let target: { lat: number; lng: number; where: "pickup" | "drop"; name: string; key: string } | null = null;
      if (st?.length) {
        const nx = st.find(s => s.status === "pending" && s.lat != null && s.lng != null);
        if (nx) target = { lat: nx.lat as number, lng: nx.lng as number, where: nx.kind === "dropoff" ? "drop" : "pickup", name: nx.label, key: `${j.id}:${nx.seq}` };
      } else if (j.status === "assigned") target = { lat: j.supplier.lat, lng: j.supplier.lng, where: "pickup", name: j.supplier.name, key: `${j.id}:p` };
      else if (j.status === "picked_up") target = { lat: j.customer.lat, lng: j.customer.lng, where: "drop", name: j.customer.name, key: `${j.id}:d` };
      if (!target || km(a.lat, a.lng, target.lat, target.lng) * 1000 > ARRIVED_M) continue;
      const k = `${a.id}:${target.key}`; seen.add(k);
      if (!since.current.has(k)) since.current.set(k, now);
      out[a.id] = { where: target.where, minutes: Math.floor((now - (since.current.get(k) as number)) / 60000), name: target.name };
    }
    for (const k of [...since.current.keys()]) if (!seen.has(k)) since.current.delete(k);
    return out;
  }, [agents, jobs, stops, now]);
}
export const dwellText = (d: Dwell) => `At ${d.where}${d.minutes >= 1 ? `, ${d.minutes} min` : ""}`;

/* ---------- 3. Late prediction ---------- */
export const ROAD_FACTOR = 1.3;
export const CITY_KMH = 20;

/** Estimated minutes left on the road (straight distance x 1.3 at city speed). Null when there is no driver position to measure from. */
export function minutesLeft(j: Job, a: Agent | undefined): number | null {
  if (!a || a.lat == null || a.lng == null) return null;
  let d = 0;
  if (j.status === "assigned") d = km(a.lat, a.lng, j.supplier.lat, j.supplier.lng) + km(j.supplier.lat, j.supplier.lng, j.customer.lat, j.customer.lng);
  else if (j.status === "picked_up") d = km(a.lat, a.lng, j.customer.lat, j.customer.lng);
  else return null;
  return Math.round((d * ROAD_FACTOR / CITY_KMH) * 60);
}
export const deadlineOf = (j: Job) => (j.promisedAt ? new Date(j.promisedAt).getTime() : new Date(j.readyAt).getTime() + LATE_AFTER_MIN * 60000);
/** Open shipments that are not late yet but will be by the estimate. Returns job id -> minutes over. */
export function likelyLate(jobs: Job[], agents: Agent[], now: number): Record<string, number> {
  const out: Record<string, number> = {};
  for (const j of jobs) {
    if (j.status !== "assigned" && j.status !== "picked_up") continue;
    const dl = deadlineOf(j); if (now > dl) continue;
    const left = minutesLeft(j, agents.find(x => x.id === j.agentId));
    if (left == null) continue;
    const over = Math.round((now + left * 60000 - dl) / 60000);
    if (over > 0) out[j.id] = over;
  }
  return out;
}
