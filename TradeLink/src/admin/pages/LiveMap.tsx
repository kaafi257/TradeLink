import { useEffect, useMemo, useRef, useState } from "react";
import { Maximize2, Minimize2, RefreshCw } from "lucide-react";
import { PageHeading } from "../../components/ui";
import { usePlaces, useOpsData, effectiveStatus, isLate, isOpen, secondsSince } from "../ops/ops";
import OpsMap, { type Layers, type Selection } from "../ops/OpsMap";
import { DetailPanel } from "../ops/parts";
import SupplierLocationModal from "../ops/SupplierLocationModal";
import type { SupplierPlace } from "../ops/ops";
import "../ops/ops.css";

export default function LiveMap({ embedded = false }: { embedded?: boolean }) {
  const { snapshot, unpinned, loading, error, refreshedAt, now, reload } = useOpsData();
  const [layers, setLayers] = useState<Layers>({ drivers: true, suppliers: true, customers: true, lateOnly: false });
  const [selection, setSelection] = useState<Selection>(null);
  const pl = usePlaces();
  const [editShop, setEditShop] = useState<SupplierPlace | null>(null);
  const { agents, jobs } = snapshot;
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
    drivers: agents.filter(a => a.status !== "offline").length,
    suppliers: new Set([...pl.suppliers.filter(x => x.lat != null).map(x => x.name), ...jobs.filter(isOpen).map(j => j.supplier.name)]).size,
    customers: jobs.filter(isOpen).length,
    late: jobs.filter(j => isLate(j, now)).length,
    paused: agents.filter(a => effectiveStatus(a, now) === "paused").length,
  }), [agents, jobs, now, pl.suppliers]);

  const toggle = (k: keyof Layers) => setLayers(l => ({ ...l, [k]: !l[k] }));
  const pill = (k: keyof Layers, label: string, n: number, cls: string) => (
    <button key={k} type="button" className={`ops-pill ${layers[k] ? "on" : ""}`} aria-pressed={layers[k]} onClick={() => toggle(k)}>
      <i className={cls} />{label} <em>{n}</em>
    </button>
  );
  const age = secondsSince(new Date(refreshedAt).toISOString(), now) ?? 0;

  return (
    <>
      {!embedded && (
      <PageHeading title="Live map" sub="Every driver, supplier pickup and waiting customer on one street map."
        action={<button type="button" className="btn outline" onClick={reload}><RefreshCw size={15} /> Refresh</button>} />
      )}
      {embedded && <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 10 }}><button type="button" className="btn outline" onClick={reload}><RefreshCw size={15} /> Refresh</button></div>}
      {error && <div className="ops-banner" role="alert">{error}</div>}
      {!error && !loading && jobs.length === 0 && agents.every(a => a.status === "offline") && pl.suppliers.every(x => x.lat == null) && (
        <div className="ops-banner" role="status">No active deliveries or online drivers right now.{unpinned.length > 0 && <> {unpinned.length} delivery{unpinned.length > 1 ? " needs" : "ies need"} map pins (open Deliveries).</>}</div>
      )}
      {!error && unpinned.length > 0 && jobs.length > 0 && <div className="ops-banner" role="status">{unpinned.length} active deliver{unpinned.length > 1 ? "ies are" : "y is"} not on the map yet. Add pins in Deliveries.</div>}
      <div className="ops-wrap">
        <div className={`ops-stage${full ? " full" : ""}`} ref={stage}>
          <OpsMap agents={agents} jobs={jobs} layers={layers} selection={selection} now={now} places={pl.suppliers} driverInfo={pl.drivers} photos={pl.photos} onSelect={setSelection} />
          <button type="button" className="ops-fs-btn" onClick={toggleFull} aria-label={full ? "Exit full screen" : "Full screen map"} title={full ? "Exit full screen" : "Full screen"}>{full ? <Minimize2 size={20} /> : <Maximize2 size={20} />}</button>
          {full && selection && <div className="ops-fs-detail"><DetailPanel selection={selection} agents={agents} jobs={jobs} now={now} places={pl.suppliers} driverInfo={pl.drivers} photos={pl.photos} onChangeShop={setEditShop} /></div>}
          <div className="ops-toolbar">
            {pill("drivers", "Drivers", counts.drivers, "dot-driver")}
            {pill("suppliers", "Suppliers", counts.suppliers, "dot-supplier")}
            {pill("customers", "Customers", counts.customers, "dot-customer")}
            {pill("lateOnly", "Late only", counts.late, "dot-late")}
          </div>
          <div className="ops-fresh" role="status"><span className="live" />{`Updated ${age} s ago`}{counts.paused > 0 && <b> · {counts.paused} paused</b>}</div>
          <div className="ops-key">
            <b>Key</b>
            <span><s className="k-solid" />Delivering</span>
            <span><s className="k-pick" />Driver heading to pickup</span>
            <span><s className="k-wait" />Waiting for a driver</span>
            <span><s className="k-late" />Late</span>
            <span><u className="k-paused" />Location paused</span>
          </div>
        </div>
        <aside className="ops-side"><DetailPanel selection={selection} agents={agents} jobs={jobs} now={now} places={pl.suppliers} driverInfo={pl.drivers} photos={pl.photos} onChangeShop={setEditShop} /></aside>
      </div>
      {editShop && <SupplierLocationModal place={editShop} onClose={() => setEditShop(null)} onDone={() => { setEditShop(null); pl.reload(); }} />}
      <p className="ops-note">Routes are straight lines between points, not driving routes. Distances are estimates. Map data from OpenStreetMap contributors.</p>
    </>
  );
}
