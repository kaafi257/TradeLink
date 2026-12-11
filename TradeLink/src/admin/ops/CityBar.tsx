import type { ReactNode } from "react";
import { Building2, MapPinOff, ShoppingBag, Truck, Clock, Package } from "lucide-react";
import type { SupplierPlace } from "./ops";
import "./citybar.css";

export type CityRow = { name: string; suppliers: number; drivers: number; open: number; late: number };

/** Pick a city to focus the live map on, see that city's numbers and jump to one of its suppliers. */
export default function CityBar({ cities, city, onCity, suppliers, selectedShop, onShop, totals, extra }: {
  extra?: ReactNode;
  cities: CityRow[]; city: string | null; onCity: (c: string | null) => void;
  suppliers: SupplierPlace[]; selectedShop: string | null; onShop: (id: string) => void;
  totals: { suppliers: number; drivers: number; open: number; late: number; noPin: number };
}) {
  if (!cities.length && !totals.noPin && !extra) return null;
  const cur = city ? cities.find(c => c.name === city) : null;
  const n = cur ?? totals;
  return (
    <section className="cb" aria-label="Focus the map on a city">
      <div className="cb-chips" role="group" aria-label="City">
        <button type="button" className={!city ? "on" : ""} aria-pressed={!city} onClick={() => onCity(null)}><Building2 size={15} /> All cities</button>
        {cities.map(c => <button key={c.name} type="button" className={city === c.name ? "on" : ""} aria-pressed={city === c.name} onClick={() => onCity(c.name)}>{c.name}<em>{c.suppliers}</em></button>)}
      </div>
      <div className="cb-sum" role="status" aria-label="Totals">
        <span><ShoppingBag size={16} /><b>{n.suppliers}</b>Suppliers</span>
        <span><Truck size={16} /><b>{n.drivers}</b>Drivers online</span>
        <span><Package size={16} /><b>{n.open}</b>Open deliveries</span>
        <span className={n.late ? "warn" : ""}><Clock size={16} /><b>{n.late}</b>Late</span>
        {totals.noPin > 0 && <span className="muted"><MapPinOff size={16} /><b>{totals.noPin}</b>No map pin yet</span>}
      </div>
      {extra && <div className="cb-extra">{extra}</div>}
      {city && (
        <div className="cb-shops" role="group" aria-label={`Suppliers in ${city}`}>
          {suppliers.length === 0 && <p>No supplier in {city} has a map pin yet.</p>}
          {suppliers.map(s => <button key={s.id} type="button" className={selectedShop === s.id ? "on" : ""} onClick={() => onShop(s.id)}>{s.name}{s.openJobs > 0 && <em>{s.openJobs}</em>}</button>)}
        </div>
      )}
    </section>
  );
}
