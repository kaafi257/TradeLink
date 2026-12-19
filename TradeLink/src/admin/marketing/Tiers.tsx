import { useMemo, useState } from "react";
import { AlertTriangle, Layers, Plus, Trash2 } from "lucide-react";
import { money } from "../../lib/format";
import { baseUnit } from "../../lib/offers";
import type { Product } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ErrorNote, Form, Modal, callRpc, useAction, useLoad } from "../suite";

type Tier = { product_id: string; min_qty: number; unit_price: number; label: string | null };
type Row = { qty: string; price: string; label: string };

/** "Buy more, save more" and pack deals: a lower price per unit from a quantity. The checkout applies the same rule. */
export default function Tiers({ edit }: { edit: boolean }) {
  const { products, notify } = useAdmin();
  const list = useLoad(() => callRpc<Tier[]>("marketing_tiers"), []);
  const [open, setOpen] = useState<Product | null>(null);
  const [pick, setPick] = useState(false);
  const by = useMemo(() => { const m = new Map<string, Tier[]>(); (list.data ?? []).forEach(t => m.set(t.product_id, [...(m.get(t.product_id) ?? []), t])); return m; }, [list.data]);
  const withTiers = products.filter(p => by.has(p.id));
  const candidates = products.filter(p => p.active && Number(p.retail_price) > 0 && !by.has(p.id));
  return (
    <div className="mh-stack0">
      <ErrorNote text={list.error && "Quantity prices need the database update (0097). " + list.error} />
      <section className="mh-card">
        <header><div><h2>Quantity prices</h2><small>A lower price per unit when a customer buys more. Shown on the product page and used at checkout.</small></div>
          {edit && <button className="mh-btn" onClick={() => setPick(true)}><Plus size={14} /> New</button>}</header>
        {!list.loading && !withTiers.length && !list.error && <p className="mh-note">No quantity prices yet. Add one for a product you sell in bulk, such as rice or oil.</p>}
        <ul className="tr-list">
          {withTiers.map(p => { const ts = by.get(p.id)!; return (
            <li key={p.id}>
              <span className="tr-ic"><Layers size={18} /></span>
              <span className="tr-tx"><b>{p.name}</b><small>{money(baseUnit(p))} each, then {ts.map(t => `${money(Number(t.unit_price))} from ${Number(t.min_qty)}`).join(", ")}</small></span>
              {edit && <button className="mh-btn" onClick={() => setOpen(p)}>Edit</button>}
            </li>); })}
        </ul>
      </section>
      {pick && (
        <Modal title="Choose a product" kicker="QUANTITY PRICE" onClose={() => setPick(false)}>
          <ul className="tr-pick">{candidates.slice(0, 200).map(p => <li key={p.id}><button onClick={() => { setPick(false); setOpen(p); }}><b>{p.name}</b><small>{money(baseUnit(p))} / {p.unit}</small></button></li>)}</ul>
          {!candidates.length && <p className="mh-note">Every product with a retail price already has quantity prices.</p>}
        </Modal>)}
      {open && <Editor p={open} current={by.get(open.id) ?? []} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); list.reload(); notify("Quantity prices saved."); }} />}
    </div>
  );
}

function Editor({ p, current, onClose, onSaved }: { p: Product; current: Tier[]; onClose: () => void; onSaved: () => void }) {
  const { busy, run } = useAction();
  const [rows, setRows] = useState<Row[]>(current.length ? current.map(t => ({ qty: String(Number(t.min_qty)), price: String(Number(t.unit_price)), label: t.label ?? "" })) : [{ qty: "10", price: "", label: "" }]);
  const base = baseUnit(p), floor = Number(p.wholesale_price) || 0;
  const set = (i: number, k: keyof Row, v: string) => setRows(r => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const low = rows.filter(r => Number(r.price) > 0 && floor > 0 && Number(r.price) < floor);
  const submit = async () => {
    const tiers = rows.filter(r => r.qty && r.price).map(r => ({ min_qty: Number(r.qty), unit_price: Number(r.price), label: r.label }));
    const ok = await run(async () => { await callRpc("save_price_tiers", { p_product: p.id, p_tiers: tiers }); }, "");
    if (ok) onSaved();
  };
  return (
    <Modal title={p.name} kicker="QUANTITY PRICES" onClose={onClose}>
      <p className="su-muted">Normal price: <b>{money(base)}</b> per {p.unit}. Each quantity price must be lower than the one before.</p>
      <Form onSubmit={() => void submit()} busy={busy} submit="Save">
        {rows.map((r, i) => (
          <div className="two" key={i}>
            <label>From quantity<input type="number" min="2" step="any" value={r.qty} onChange={e => set(i, "qty", e.target.value)} /></label>
            <label>Price each (ETB)<input type="number" min="0.01" step="0.01" value={r.price} onChange={e => set(i, "price", e.target.value)} /></label>
            <label>Name (optional)<input maxLength={40} value={r.label} placeholder="e.g. Pack of 3" onChange={e => set(i, "label", e.target.value)} /></label>
            <button type="button" className="mh-btn" aria-label="Remove this price" onClick={() => setRows(x => x.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
          </div>))}
        {rows.length < 6 && <button type="button" className="mh-btn" onClick={() => setRows(x => [...x, { qty: "", price: "", label: "" }])}><Plus size={14} /> Add a quantity</button>}
        {low.length > 0 && <p className="tr-warn"><AlertTriangle size={16} /> {low.length === 1 ? "One price is" : "Some prices are"} below the supplier price ({money(floor)}). You would lose Ashawa Online's margin on those orders.</p>}
        {current.length > 0 && <button type="button" className="mh-btn" onClick={() => setRows([])}>Remove all quantity prices</button>}
      </Form>
    </Modal>
  );
}
