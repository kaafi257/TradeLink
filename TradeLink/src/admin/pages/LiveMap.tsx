import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Ban, Box, SlidersHorizontal, Clock, History, Moon, Sun, Eye, EyeOff, List, MapPin, Maximize2, Minimize2, MapPinOff, RefreshCw, ShoppingBag, Truck, Warehouse, X } from "lucide-react";
import { PageHeading } from "../../components/ui";
import CityBar, { type CityRow } from "../ops/CityBar";
import { townAt } from "../../lib/cityGuess";
import { usePlaces, useOpsData, effectiveStatus, isLate, isOpen, secondsSince, AGENT_LABEL, JOB_LABEL } from "../ops/ops";
import OpsMap, { type Layers, type Selection } from "../ops/OpsMap";
import { DetailPanel } from "../ops/parts";
import { useHubs } from "../ops/HubsPanel";

import SupplierLocationModal from "../ops/SupplierLocationModal";
import LogisticsBoard from "../ops/LogisticsBoard";
import { AssignOrderModal, BulkCancelModal, MapSearch, NO_FILTER, SuggestPanel, type Filters } from "../ops/MapDispatch";
import { ReplayBar, useTrail, useZones } from "../ops/mapExtras";
import { dwellText, isOrderJob, likelyLate, nearestDrivers, orderAsJob, useDwell, useWaitingOrders } from "../ops/dispatch";
import { ReassignModal } from "../ops/FailedTools";
import { useAdmin } from "../AdminData";
import type { DeliveryRow } from "../../lib/supabase";
import { Modal, callRpc, useAction, useLoad } from "../suite";
import type { Job, SupplierPlace } from "../ops/ops";
const ORDER_ID = (id: string) => id.slice(2);
import "../ops/ops.css";

/** True while the screen is wide enough for the desktop command-centre layout. */
function useWide(q = "(min-width: 1101px)") {
  const [on, setOn] = useState(() => typeof window !== "undefined" && !!window.matchMedia?.(q).matches);
  useEffect(() => {
    const m = window.matchMedia?.(q); if (!m) return;
    const f = () => setOn(m.matches); f(); m.addEventListener("change", f);
    return () => m.removeEventListener("change", f);
  }, [q]);
  return on;
}

export default function LiveMap({ embedded = false }: { embedded?: boolean }) {
  const { snapshot, unpinned, stops, loading, error, refreshedAt, now, reload: reloadSnap } = useOpsData();
  const wo = useWaitingOrders();
  const reload = () => { reloadSnap(); void wo.reload(); };
  const [layers, setLayers] = useState<Layers>({ drivers: true, suppliers: true, customers: true, lateOnly: false, hubs: true, zones: false });
  const [selection, setSelection] = useState<Selection>(null);
  const [tab, setTab] = useState<"active" | "late" | "nopin">("active");
  const [listOpen, setListOpen] = useState(false);
  const wide = useWide();
  // Clear map: hide every panel so only the map and its pins show. Remembered on this computer.
  const [clear, setClear] = useState(() => { try { return localStorage.getItem("tl-map-clear") === "1"; } catch { return false; } });
  const setClearSaved = (v: boolean) => { setClear(v); try { localStorage.setItem("tl-map-clear", v ? "1" : "0"); } catch { /* optional */ } };
  useEffect(() => {
    if (!clear) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setClearSaved(false); };
    window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key);
  }, [clear]);
  const [tilt, setTilt] = useState(() => { try { return localStorage.getItem("tl-map-3d") === "1"; } catch { return false; } });
  const setTiltSaved = (v: boolean) => { setTilt(v); try { localStorage.setItem("tl-map-3d", v ? "1" : "0"); } catch { /* optional */ } };
  const [cancelJob, setCancelJob] = useState<string | null>(null);
  const { deliveries, notify } = useAdmin();
  const [assignRow, setAssignRow] = useState<DeliveryRow | null>(null);
  const assign = (j: { id: string }) => { if (isOrderJob(j.id)) { const jj = jobs.find(x => x.id === j.id); if (jj) setAssignOrder(jj); return; } const d = deliveries.find(x => x.id === j.id); if (d) setAssignRow(d); else notify("Could not find that delivery. Refresh and try again."); };
  const pl = usePlaces();
  const hubList = useHubs().hubs;
  const courierRows = useLoad(() => callRpc<{ id: string; name: string; active: boolean; kind?: string; officeLat: number | null; officeLng: number | null }[]>("ops_couriers").catch(() => []), []).data;
  const courierPts = useMemo(() => (Array.isArray(courierRows) ? courierRows : []).filter(c => c.active && c.officeLat != null && c.officeLng != null).map(c => ({ id: c.id, name: c.name, lat: c.officeLat as number, lng: c.officeLng as number, bus: c.kind === "bus" })), [courierRows]);
  const [editShop, setEditShop] = useState<SupplierPlace | null>(null);
  const { agents } = snapshot;
  // Ready orders that have no delivery yet appear as "Needs a driver" shipments, so they can be given a driver from the map.
  const jobs = useMemo(() => [...snapshot.jobs, ...wo.orders.map(orderAsJob).filter((x): x is NonNullable<typeof x> => !!x)], [snapshot.jobs, wo.orders]);
  const dwell = useDwell(agents, jobs, stops, now);
  const soon = useMemo(() => likelyLate(jobs, agents, now), [jobs, agents, now]);
  const notes = useMemo(() => Object.fromEntries(Object.entries(dwell).map(([k, v]) => [k, dwellText(v)])), [dwell]);
  const [filters, setFilters] = useState<Filters>(NO_FILTER);
  const [menuOpen, setMenuOpen] = useState(false);
  const zones = useZones();
  const [night, setNight] = useState(() => { try { return localStorage.getItem("tl-map-night") === "1"; } catch { return false; } });
  const setNightSaved = (v: boolean) => { setNight(v); try { localStorage.setItem("tl-map-night", v ? "1" : "0"); } catch { /* optional */ } };
  const [replayId, setReplayId] = useState<string | null>(null);
  const [replayIdx, setReplayIdx] = useState(0);
  const trail = useTrail(replayId);
  useEffect(() => setReplayIdx(0), [replayId]);
  const [bulk, setBulk] = useState<"late" | "all" | null>(null);
  const [assignOrder, setAssignOrder] = useState<Job | null>(null);
  // City focus: every pin belongs to the nearest known town, so the map, the counters and the lists can show one city at a time.
  const [city, setCity] = useState<string | null>(null);
  const [cityTouched, setCityTouched] = useState(false);
  const town = (lat: number | null | undefined, lng: number | null | undefined) => townAt(lat, lng)?.name ?? null;
  const jobIn = (j: Job, c: string) => town(j.supplier.lat, j.supplier.lng) === c || town(j.customer.lat, j.customer.lng) === c;
  const cityRows = useMemo(() => {
    const m = new Map<string, CityRow>();
    const row = (n: string) => { let r = m.get(n); if (!r) { r = { name: n, suppliers: 0, drivers: 0, open: 0, late: 0 }; m.set(n, r); } return r; };
    pl.suppliers.forEach(sp => { const t = town(sp.lat, sp.lng); if (t) row(t).suppliers++; });
    agents.forEach(a => { const t = town(a.lat, a.lng); if (t && a.status !== "offline") row(t).drivers++; });
    jobs.filter(isOpen).forEach(j => { new Set([town(j.supplier.lat, j.supplier.lng), town(j.customer.lat, j.customer.lng)]).forEach(t => { if (t) { row(t).open++; if (isLate(j, now)) row(t).late++; } }); });
    return [...m.values()].sort((a, b) => b.suppliers + b.open - (a.suppliers + a.open) || a.name.localeCompare(b.name));
  }, [pl.suppliers, agents, jobs, now]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownPlaces = city ? pl.suppliers.filter(sp => town(sp.lat, sp.lng) === city) : pl.suppliers;
  const cityFocus = useMemo(() => {
    if (!cityTouched) return null;
    const pts = [...pl.suppliers.filter(sp => sp.lat != null && sp.lng != null && (!city || town(sp.lat, sp.lng) === city)).map(sp => [sp.lat!, sp.lng!] as [number, number]),
      ...jobs.filter(isOpen).filter(j => !city || jobIn(j, city)).map(j => [j.supplier.lat, j.supplier.lng] as [number, number])];
    if (!pts.length) return null;
    return { key: `city:${city ?? "all"}:${Date.now()}`, lat: pts.reduce((x, q) => x + q[0], 0) / pts.length, lng: pts.reduce((x, q) => x + q[1], 0) / pts.length, zoom: city ? 13 : 11 };
  }, [city, cityTouched]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownJobs = useMemo(() => jobs.filter(j => (!city || jobIn(j, city)) && (filters.stage === "all" || (filters.stage === "late" ? isLate(j, now) : j.status === filters.stage)) && (!filters.driver || j.agentId === filters.driver)), [jobs, filters, now, city]);
  const shownAgents = useMemo(() => agents.filter(a => (!filters.driver || a.id === filters.driver) && (!city || town(a.lat, a.lng) === city || (!!a.jobId && jobs.some(j => j.id === a.jobId && jobIn(j, city))))), [agents, filters.driver, city, jobs]); // eslint-disable-line react-hooks/exhaustive-deps
  const selJobFull = selection?.kind === "job" ? jobs.find(x => x.id === selection.id) : undefined;
  const sugOn = !!selJobFull && (selJobFull.status === "waiting" || selJobFull.status === "assigned");
  const sugItems = useMemo(() => {
    if (!selJobFull || !sugOn) return [];
    const ord = isOrderJob(selJobFull.id) ? wo.orders.find(o => ORDER_ID(selJobFull.id) === o.orderId) : undefined;
    const allowed = ord ? new Set(ord.drivers.map(d => d.agentId)) : null;
    return nearestDrivers(selJobFull.supplier, agents.filter(a => a.id !== selJobFull.agentId), now, allowed);
  }, [selJobFull, sugOn, agents, now, wo.orders]);
  // Full screen: the browser's own full screen where it exists, otherwise the map simply covers the whole window.
  const stage = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const toggleFull = () => {
    if (!full) { setFull(true); try { void stage.current?.requestFullscreen?.().catch(() => undefined); } catch { /* covers the window instead */ } }
    else setFull(false);
  };
  useEffect(() => {
    if (!full) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setFull(false); };
    const fs = () => { if (!document.fullscreenElement) setFull(false); };
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    window.addEventListener("keydown", key); document.addEventListener("fullscreenchange", fs);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", key); document.removeEventListener("fullscreenchange", fs); try { if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); } catch { /* ignore */ } };
  }, [full]);

  const counts = useMemo(() => ({
    drivers: shownAgents.filter(a => a.status !== "offline").length,
    suppliers: new Set([...shownPlaces.filter(x => x.lat != null).map(x => x.name), ...shownJobs.filter(isOpen).map(j => j.supplier.name)]).size,
    customers: shownJobs.filter(isOpen).length,
    late: shownJobs.filter(j => isLate(j, now)).length,
    paused: shownAgents.filter(a => effectiveStatus(a, now) === "paused").length,
  }), [shownAgents, shownJobs, now, shownPlaces]);

  const toggle = (k: keyof Layers) => setLayers(l => ({ ...l, [k]: !l[k] }));
  // The four counters are also the layer switches: tap one to show or hide it on the map.
  const tile = (k: keyof Layers, label: string, n: number, icon: ReactNode, tone = "") => (
    <button key={k} type="button" className={`lmb-tile ${tone} ${layers[k] ? "on" : "off"}`} aria-pressed={layers[k]} onClick={() => toggle(k)}>
      <span className="lmb-ti">{icon}</span><span><b>{n}</b><small>{label}</small></span>
    </button>
  );
  const openJobs = shownJobs.filter(isOpen);
  const lateJobs = openJobs.filter(j => isLate(j, now));
  const onlineAgents = shownAgents.filter(a => a.status !== "offline");
  // Where the open deliveries are right now. Late ones are counted on their own so they stand out.
  const pipe = [
    { key: "wait", label: "Needs a driver", n: openJobs.filter(j => !isLate(j, now) && j.status === "waiting").length },
    { key: "come", label: "Driver coming", n: openJobs.filter(j => !isLate(j, now) && j.status === "assigned").length },
    { key: "way", label: "On the way", n: openJobs.filter(j => !isLate(j, now) && j.status === "picked_up").length },
    { key: "late", label: "Late", n: lateJobs.length },
  ];
  const agentName = (id: string | null) => agents.find(a => a.id === id)?.name ?? "";
  const isSel = (kind: "agent" | "job", id: string) => selection?.kind === kind && selection.id === id;
  const age = secondsSince(new Date(refreshedAt).toISOString(), now) ?? 0;

  return (
    <>
      {!embedded && (
      <PageHeading title="Live map" sub="Every driver, supplier pickup and waiting customer on one street map."
        action={<button type="button" className="btn outline" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
      )}
      {error && <div className="ops-banner" role="alert">{error}</div>}
      {!error && age > 45 && <div className="ops-banner" role="alert">Live data has not updated for {age} s. What you see may be out of date. Check your connection.</div>}
      {!error && !loading && jobs.length === 0 && agents.every(a => a.status === "offline") && pl.suppliers.every(x => x.lat == null) && (
        <div className="ops-banner" role="status">No active deliveries or online drivers right now.{unpinned.length > 0 && <> {unpinned.length} delivery{unpinned.length > 1 ? " needs" : "ies need"} map pins (open Deliveries).</>}</div>
      )}
      <button type="button" className="lm-menubtn" aria-expanded={menuOpen} onClick={() => setMenuOpen(v => !v)}><SlidersHorizontal size={16} /> Cities, search and filters{(city || filters.stage !== "all" || filters.driver) ? <i aria-label="Filter on" /> : null}<span aria-hidden="true">{menuOpen ? "Hide" : "Show"}</span></button>
      <div className={`lm-top${menuOpen ? " open" : ""}`}>
      <CityBar extra={embedded ? <button type="button" className="lm-refresh" onClick={reload} aria-label="Refresh the map" title="Refresh"><RefreshCw size={16} /></button> : undefined} cities={cityRows} city={city} onCity={c => { setCity(c); setCityTouched(true); setSelection(null); }} suppliers={shownPlaces.filter(x => x.lat != null)} selectedShop={selection?.kind === "shop" ? selection.id : null} onShop={id => setSelection({ kind: "shop", id })}
        totals={{ suppliers: pl.suppliers.filter(x => x.lat != null).length, drivers: agents.filter(a => a.status !== "offline").length, open: jobs.filter(isOpen).length, late: jobs.filter(j => isLate(j, now)).length, noPin: pl.suppliers.filter(x => x.lat == null).length }} />
      {(() => {
        const open = jobs.filter(isOpen);
        const lateN = open.filter(j => isLate(j, now)).length;
        const allN = open.filter(j => j.status === "waiting" || isLate(j, now)).length;
        const cancels = allN > 0 && (
          <span className="lm-cancel">
            {lateN > 0 && <button type="button" onClick={() => setBulk("late")}><Clock size={14} /> Cancel late ({lateN})</button>}
            <button type="button" onClick={() => setBulk("all")}><Ban size={14} /> Cancel late and no-driver ({allN})</button>
          </span>);
        return <MapSearch agents={agents} jobs={jobs} filters={filters} onFilters={setFilters} now={now} onPick={h => setSelection({ kind: h.kind, id: h.id })} extra={cancels || undefined} />;
      })()}
      </div>
      <div className="lmb-wrap">
        <div className={`ops-stage lmb-stage${full ? " full" : ""}${clear ? " clear" : ""}`} ref={stage}>
          <OpsMap agents={shownAgents} jobs={shownJobs} notes={notes} soon={soon} zones={zones} night={night} replay={replayId && trail.pts && trail.pts.length > 1 ? { points: trail.pts, idx: replayIdx } : null} suggest={sugOn && selJobFull ? { from: selJobFull.supplier, items: sugItems.map(x => ({ id: x.agent.id, km: x.km })) } : null} layers={layers} selection={selection} now={now} places={shownPlaces} driverInfo={pl.drivers} photos={pl.photos} onSelect={setSelection} tilt={tilt} stops={stops} hubs={hubList} couriers={courierPts} focus={cityFocus} />
          <div className="lmb-tiles">
        <span className="lmb-title">Live map</span>
        <span className="lmb-live" role="status"><i />{`Updated ${age} s ago`}{counts.paused > 0 && <b> · {counts.paused} paused</b>}</span>
        {tile("drivers", "Drivers", counts.drivers, <Truck size={20} />)}
        {tile("suppliers", "Suppliers", counts.suppliers, <ShoppingBag size={20} />)}
        {tile("customers", "Customers", counts.customers, <MapPin size={20} />)}
        {zones.length > 0 && tile("zones", "Zones", zones.filter(z => z.kind === "city").length, <MapPin size={20} />)}
        {hubList.some(h => h.active) && tile("hubs", "Hubs", hubList.filter(h => h.active).length, <Warehouse size={20} />)}
        {tile("lateOnly", "Late", counts.late, <Clock size={20} />, "late")}
      </div>
          <button type="button" className="lmb-listbtn" aria-label="Show the list" aria-expanded={listOpen} onClick={() => setListOpen(v => !v)}><List size={20} />{lateJobs.length + unpinned.length > 0 && <em>{lateJobs.length + unpinned.length}</em>}</button>
        <aside className={`lmb-list${listOpen ? " open" : ""}`} aria-label="Deliveries list" hidden={!listOpen}>
          <button type="button" className="lmb-close" aria-label="Close list" onClick={() => setListOpen(false)}><X size={18} /></button>
          <div className="lmb-seg" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "active"} className={tab === "active" ? "on" : ""} onClick={() => setTab("active")}>Active</button>
            <button type="button" role="tab" aria-selected={tab === "late"} className={tab === "late" ? "on" : ""} onClick={() => setTab("late")}>Late{lateJobs.length > 0 && <em>{lateJobs.length}</em>}</button>
            <button type="button" role="tab" aria-selected={tab === "nopin"} className={tab === "nopin" ? "on" : ""} onClick={() => setTab("nopin")}>No pin{unpinned.length > 0 && <em>{unpinned.length}</em>}</button>
          </div>
          <div className="lmb-rows">
            {tab === "active" && onlineAgents.map(a => (
              <button type="button" key={a.id} className={`lmb-row${isSel("agent", a.id) ? " sel" : ""}`} onClick={() => { setSelection({ kind: "agent", id: a.id }); setListOpen(false); }}>
                <span className="lmb-rc"><Truck size={20} /></span><span className="lmb-rt"><b>{a.name}</b><small>{AGENT_LABEL[effectiveStatus(a, now)]}</small></span>
              </button>))}
            {(tab === "active" ? openJobs : tab === "late" ? lateJobs : []).map(j => (
              <button type="button" key={j.id} className={`lmb-row${isSel("job", j.id) ? " sel" : ""}`} onClick={() => { setSelection({ kind: "job", id: j.id }); setListOpen(false); }}>
                <span className={`lmb-rc ${j.agentId ? "" : "b"}`}>{j.agentId ? <Truck size={20} /> : <ShoppingBag size={20} />}</span>
                <span className="lmb-rt"><b>{j.customer.name}</b><small>{j.ref} · {j.agentId ? agentName(j.agentId) || JOB_LABEL[j.status] : JOB_LABEL[j.status]}</small></span>
                {isLate(j, now) ? <span className="lmb-tag late">Late</span> : <span className="lmb-tag">{JOB_LABEL[j.status]}</span>}
              </button>))}
            {tab === "nopin" && unpinned.map(u => (
              <div key={u.id} className="lmb-row static">
                <span className="lmb-rc g"><MapPinOff size={20} /></span><span className="lmb-rt"><b>{u.customer}</b><small>{u.ref}{u.area ? ` · ${u.area}` : ""}</small></span>
              </div>))}
            {tab === "nopin" && unpinned.length > 0 && <p className="lmb-hint">Add pins in the Deliveries tab.</p>}
            {((tab === "active" && !onlineAgents.length && !openJobs.length) || (tab === "late" && !lateJobs.length) || (tab === "nopin" && !unpinned.length)) && <p className="lmb-empty">{loading ? "Loading…" : "Nothing here"}</p>}
          </div>
        </aside>
          <button type="button" className="ops-fs-btn lmb-clearbtn" onClick={() => setClearSaved(!clear)} aria-pressed={clear} aria-label={clear ? "Show panels" : "Clear map"} title={clear ? "Show panels (Esc)" : "Clear map: hide all panels"}>{clear ? <Eye size={20} /> : <EyeOff size={20} />}</button>
          <button type="button" className={`ops-fs-btn lmb-night${night ? " on" : ""}`} onClick={() => setNightSaved(!night)} aria-pressed={night} aria-label={night ? "Switch to day map" : "Switch to night map"} title={night ? "Day map" : "Night map"}>{night ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button type="button" className={`ops-fs-btn lmb-3d${tilt ? " on" : ""}`} onClick={() => setTiltSaved(!tilt)} aria-pressed={tilt} aria-label={tilt ? "Switch to flat 2D map" : "Switch to 3D map"} title={tilt ? "2D map" : "3D map"}><Box size={18} /><b>{tilt ? "2D" : "3D"}</b></button>
          <button type="button" className="ops-fs-btn" onClick={toggleFull} aria-label={full ? "Exit full screen" : "Full screen map"} title={full ? "Exit full screen" : "Full screen"}>{full ? <Minimize2 size={20} /> : <Maximize2 size={20} />}</button>
          {selection && <div className="ops-fs-detail lmb-detail"><div className="lmb-dclose"><button type="button" aria-label="Close details" title="Close" onClick={() => setSelection(null)}><X size={18} /></button></div>{selection.kind === "job" && (() => { const j = jobs.find(x => x.id === selection.id); return j && (j.status === "waiting" || j.status === "assigned") ? <>{sugOn && <SuggestPanel job={j} items={sugItems} profiles={wo.profiles} onDone={reload} onMore={() => assign(j)} />}<button type="button" className="lmb-cancel" onClick={() => assign(j)}><Truck size={16} /> {j.agentId ? "Change driver" : "Assign driver"}</button>{!isOrderJob(j.id) && <button type="button" className="lmb-cancel" onClick={() => setReplayId(j.id)}><History size={16} /> Replay route</button>}{!isOrderJob(j.id) && <button type="button" className="lmb-cancel" onClick={() => setCancelJob(j.id)}><Ban size={16} /> Cancel order</button>}</> : null; })()}<DetailPanel selection={selection} agents={agents} jobs={jobs} now={now} places={pl.suppliers} driverInfo={pl.drivers} photos={pl.photos} onChangeShop={setEditShop} stops={stops} /></div>}
          {replayId && <ReplayBar title={jobs.find(x => x.id === replayId)?.ref ?? "Delivery"} pts={trail.pts} err={trail.err} idx={replayIdx} setIdx={setReplayIdx} onClose={() => setReplayId(null)} />}
          <div className="lmb-pipe" aria-label="Open deliveries by stage">
            <h3>Deliveries now<small>{openJobs.length} open</small></h3>
            <div className="lmb-pbar">{pipe.map(p => p.n > 0 && <i key={p.key} className={p.key} style={{ flexGrow: p.n }} title={`${p.label}: ${p.n}`} />)}{openJobs.length === 0 && <i className="none" style={{ flexGrow: 1 }} />}</div>
            <div className="lmb-plegend">{pipe.map(p => <span key={p.key}><s className={p.key} /><b>{p.n}</b>{p.label}</span>)}</div>
          </div>
          <div className="ops-fresh" role="status"><span className="live" />{`Updated ${age} s ago`}{counts.paused > 0 && <b> · {counts.paused} paused</b>}</div>
          <div className="ops-key">
            <span><s className="k-sup" />To supplier</span>
            <span><s className="k-cus" />To customer</span>
            <span><s className="k-late" />Late</span>
            <span><u className="k-paused" />Paused</span>
          </div>
        </div>
      </div>
      <LogisticsBoard agents={shownAgents} jobs={shownJobs} dwell={dwell} soon={soon} stops={stops} unpinned={unpinned} now={now} selection={selection} onSelect={s => { setSelection(s); stage.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }} onAssign={assign} onCancel={setCancelJob} />
      {bulk && (() => { const bad = jobs.filter(j => isOpen(j) && (bulk === "late" ? isLate(j, now) : j.status === "waiting" || isLate(j, now))); const can = bad; return <BulkCancelModal jobs={can} skipped={0} orderOf={(j: Job) => isOrderJob(j.id) ? j.id.slice(2) : (deliveries.find(d => d.id === j.id)?.order_id ?? null)} onClose={() => setBulk(null)} onDone={() => { setBulk(null); setSelection(null); reload(); }} />; })()}
      {assignOrder && <AssignOrderModal job={assignOrder} onClose={() => setAssignOrder(null)} onDone={() => { setAssignOrder(null); reload(); }} />}
      {assignRow && <ReassignModal d={assignRow} onClose={() => setAssignRow(null)} onDone={() => { setAssignRow(null); reload(); }} />}
      {cancelJob && <CancelModal job={jobs.find(x => x.id === cancelJob)} id={cancelJob} onClose={() => setCancelJob(null)} onDone={() => { setCancelJob(null); setSelection(null); reload(); }} />}
      {editShop && <SupplierLocationModal place={editShop} onClose={() => setEditShop(null)} onDone={() => { setEditShop(null); pl.reload(); }} />}
      <p className="ops-note">Routes are straight lines between points, not driving routes. Distances are estimates. Map data from OpenStreetMap contributors.</p>
    </>
  );
}

/** Cancel an order from the map. The server only allows it before the driver picks the goods up. */
function CancelModal({ job, id, onClose, onDone }: { job?: { ref: string; customer: { name: string } }; id: string; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const [why, setWhy] = useState("");
  return (
    <Modal title={job?.ref ?? "Order"} kicker="CANCEL ORDER" onClose={onClose}>
      <div className="su-form">
        <label>Why is it cancelled?<textarea rows={3} maxLength={300} value={why} onChange={e => setWhy(e.target.value)} /></label>
        <p className="co-note">Only possible before the driver picks it up. Refunds and stock are handled separately.</p>
        <button type="button" className="btn red" disabled={busy || why.trim().length < 5} onClick={() => void run(() => callRpc("ops_cancel_delivery", { p_delivery: id, p_reason: why.trim() }), "Order cancelled.").then(ok => { if (ok) onDone(); })}>{busy ? "Cancelling…" : "Cancel order"}</button>
      </div>
    </Modal>
  );
}
