import { useState } from "react";
import { Coins, Trash2 } from "lucide-react";
import { callRpc, ErrorNote, useAction, useLoad } from "../suite";
import type { City } from "./cities";

type FeeRule = { id: string; cityId: string; zoneId: string | null; base: number; perKm: number; min: number | null; max: number | null; road: number; active: boolean };
type PayRule = { id: string; cityId: string; zoneId: string | null; base: number; perKm: number; road: number; active: boolean; pct?: number | null; min?: number | null; max?: number | null };
type Pricing = { canEdit: boolean; flat: { fee: number; freeOver: number | null }; fee: FeeRule[]; pay: PayRule[] };
const num = (v: string) => (v.trim() === "" ? null : Number(v));

/** A flat extra for every additional supplier on one order (migration 0072). 0 = off. Free delivery stays free. */
function ExtraPickup({ canEdit }: { canEdit: boolean }) {
  const cur = useLoad(() => callRpc<number>("ops_extra_pickup_fee").catch(() => null), []);
  const { busy, run } = useAction();
  const [v, setV] = useState<string | null>(null);
  if (cur.data == null) return null;
  const val = v ?? String(cur.data);
  return (
    <article className="cty-card">
      <header><b>Extra pickups</b></header>
      <p className="ops-empty" style={{ margin: "0 0 8px" }}>When one order has items from several suppliers, add this to the delivery fee for each supplier after the first. Set 0 to turn it off.</p>
      <div className="prc-fields"><label>Extra fee per added supplier (ETB)<input inputMode="decimal" disabled={!canEdit} value={val} onChange={e => setV(e.target.value)} placeholder="0" /></label></div>
      {canEdit && <div className="prc-act"><button type="button" className="drs-btn" disabled={busy || val.trim() === "" || Number.isNaN(Number(val))} onClick={() => void run(() => callRpc("ops_set_extra_pickup_fee", { p_fee: Number(val) }).then(() => { setV(null); cur.reload(); }), "Saved.")}>Save</button></div>}
    </article>
  );
}

/** What the driver earns by default, as a share of the delivery fee. City or zone rules below override it. */
function DriverShare({ canEdit }: { canEdit: boolean }) {
  const cur = useLoad(() => callRpc<number | null>("ops_driver_pay_pct").then(v => ({ ok: true as const, v })).catch(() => ({ ok: false as const, v: null })), []);
  const { busy, run } = useAction();
  const [v, setV] = useState<string | null>(null);
  if (!cur.data?.ok) return null;
  const val = v ?? (cur.data.v == null ? "" : String(cur.data.v));
  const n = Number(val);
  const bad = val.trim() !== "" && (Number.isNaN(n) || n < 0 || n > 100);
  return (
    <article className="cty-card">
      <header><b>Default driver share</b></header>
      <p className="ops-empty" style={{ margin: "0 0 8px" }}>The driver earns this percent of the delivery fee the customer pays. He sees the amount on his screen as soon as the delivery is assigned. A city or zone rule below wins over this. Empty = off.</p>
      <div className="prc-fields"><label>Driver share (%)<input inputMode="decimal" disabled={!canEdit} value={val} onChange={e => setV(e.target.value)} placeholder="e.g. 70" /></label></div>
      {val.trim() !== "" && !bad && <p className="ops-empty" style={{ margin: "6px 0 0" }}>Example: delivery fee 200 ETB, driver earns {Math.round(200 * n) / 100} ETB.</p>}
      {canEdit && <div className="prc-act"><button type="button" className="drs-btn" disabled={busy || bad} onClick={() => void run(() => callRpc("ops_set_driver_pay_pct", { p_pct: val.trim() === "" ? null : n }).then(() => { setV(null); cur.reload(); }), "Saved.")}>Save</button></div>}
    </article>
  );
}

const feeAt = (r: FeeRule, km: number) => { const raw = r.base + r.perKm * km * r.road; return Math.round(Math.min(Math.max(raw, r.min ?? 0), r.max ?? Math.max(raw, r.min ?? 0)) * 100) / 100; };
const payAt = (r: PayRule, km: number, fee: number) => {
  if (r.pct != null) { let v = (fee * r.pct) / 100; if (r.min != null) v = Math.max(v, r.min); if (r.max != null) v = Math.min(v, r.max); return Math.round(v * 100) / 100; }
  return Math.round((r.base + r.perKm * km * r.road) * 100) / 100;
};
const KMS = [1, 3, 8];

/** What the owner should look at first: missing rates, a loss at some distance, straight-line distances. Read-only, worked out from the saved rates. */
function Attention({ d, cities }: { d: Pricing; cities: City[] }) {
  const extra = useLoad(() => callRpc<number>("ops_extra_pickup_fee").catch(() => 0), []);
  const items: { tone: "warn" | "info"; text: string }[] = [];
  for (const c of cities) {
    const f = d.fee.find(r => r.cityId === c.id && r.zoneId === null && r.active);
    const p = d.pay.find(r => r.cityId === c.id && r.zoneId === null && r.active);
    if (!f) items.push({ tone: "info", text: `${c.name}: no delivery fee rate, so customers pay the flat ${d.flat.fee} ETB.` });
    if (!p) items.push({ tone: "warn", text: `${c.name}: no driver pay rate, so finished deliveries show "pay not set" until someone types the pay.` });
    if (f && p) {
      const bad = KMS.filter(km => feeAt(f, km) < payAt(p, km, feeAt(f, km)));
      if (bad.length) items.push({ tone: "warn", text: `${c.name}: the driver is paid more than the customer pays at ${bad.join(", ")} km, so Ashawa Online loses money.` });
    }
    for (const r of [f, p]) if (r && (r as PayRule).pct == null && r.perKm > 0 && r.road <= 1) { items.push({ tone: "info", text: `${c.name}: road factor is ${r.road}, so distance is a straight line. Real roads are usually 1.2 to 1.4 times longer.` }); break; }
  }
  const fixedPay = cities.filter(c => { const p = d.pay.find(r => r.cityId === c.id && r.zoneId === null && r.active); return p && p.pct == null; });
  if ((extra.data ?? 0) > 0 && fixedPay.length) items.push({ tone: "info", text: `Customers pay ${extra.data} ETB for each extra supplier. In ${fixedPay.map(c => c.name).join(", ")} the driver pay is not a % of the customer fee, so trips with several pickups do not pay the driver more.` });
  if (!items.length) return <p className="prc-ok">Every city has a fee and a driver pay rate, and Ashawa Online keeps something at 1, 3 and 8 km.</p>;
  return (
    <ul className="prc-att" aria-label="Needs attention">
      {items.map((i, k) => <li key={k} className={i.tone}>{i.text}</li>)}
    </ul>
  );
}

/** The customer fee, the driver pay and what is left for Ashawa Online, side by side at three distances. */
function Compare({ fee, pay }: { fee?: FeeRule; pay?: PayRule }) {
  if (!fee || !pay) return null;
  return (
    <div className="prc-cmp" aria-label="Fee, pay and what Ashawa Online keeps">
      {KMS.map(km => { const a = feeAt(fee, km), b = payAt(pay, km, feeAt(fee, km)), k = Math.round((a - b) * 100) / 100; return (
        <div key={km} className={k < 0 ? "neg" : ""}><span>{km} km</span><b>{etb(a)}</b><small>driver {etb(b)} · keeps <i>{etb(k)}</i></small></div>); })}
    </div>
  );
}

type Style = "flat" | "km" | "both" | "pct";
const STYLES: [Style, string][] = [["flat", "One flat fee"], ["km", "Per km"], ["both", "Base + km"]];
const PAY_STYLES: [Style, string][] = [["pct", "% of customer fee"], ["flat", "Fixed amount"], ["km", "Per km"], ["both", "Base + km"]];
const etb = (n: number) => `${new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(n)} ETB`;

function Row({ kind, cityId, zoneId, title, rule, canEdit, onDone }: { kind: "fee" | "pay"; cityId: string; zoneId: string | null; title: string; rule: FeeRule | PayRule | undefined; canEdit: boolean; onDone: () => void }) {
  const { busy, run } = useAction();
  const f = rule as FeeRule | undefined;
  const pr = rule as PayRule | undefined;
  const [style, setStyle] = useState<Style>(kind === "pay" && pr?.pct != null ? "pct" : rule ? (rule.perKm === 0 ? "flat" : rule.base === 0 ? "km" : "both") : kind === "pay" ? "pct" : "both");
  const [v, setV] = useState({ base: rule ? String(rule.base) : "", perKm: rule ? String(rule.perKm) : "", min: String(f?.min ?? pr?.min ?? ""), max: String(f?.max ?? pr?.max ?? ""), road: String(rule?.road ?? "1"), pct: pr?.pct != null ? String(pr.pct) : "" });
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV(x => ({ ...x, [k]: e.target.value }));
  const fee = kind === "fee";
  // Only the boxes that belong to the chosen style count; the others are ignored.
  const pct = style === "pct";
  const shown = (pct ? ["pct", "min", "max"] : ["base", "perKm", ...(fee && style !== "flat" ? ["min", "max"] : []), ...(style !== "flat" ? ["road"] : [])] as (keyof typeof v)[]).filter(k => pct || (!(k === "base" && style === "km") && !(k === "perKm" && style === "flat"))) as (keyof typeof v)[];
  const bad = shown.some(k => v[k].trim() !== "" && Number.isNaN(Number(v[k])));
  const need = pct ? v.pct.trim() === "" : style === "flat" ? v.base.trim() === "" : style === "km" ? v.perKm.trim() === "" : v.base.trim() === "" && v.perKm.trim() === "";
  const eff = { pctV: num(v.pct) ?? 0, pmin: pct ? num(v.min) : null, pmax: pct ? num(v.max) : null, base: pct ? 0 : style === "km" ? 0 : num(v.base) ?? 0, perKm: pct || style === "flat" ? 0 : num(v.perKm) ?? 0, min: fee && style !== "flat" ? num(v.min) : null, max: fee && style !== "flat" ? num(v.max) : null, road: pct || style === "flat" ? 1 : num(v.road) ?? 1 };
  const save = (active: boolean) => void run(() => (fee
    ? callRpc("ops_save_fee_rule", { p_city: cityId, p_zone: zoneId, p_base: eff.base, p_per_km: eff.perKm, p_min: eff.min, p_max: eff.max, p_road: eff.road, p_active: active })
    : callRpc("ops_save_pay_rule", { p_city: cityId, p_zone: zoneId, p_base: eff.base, p_per_km: eff.perKm, p_road: eff.road, p_active: active, ...(pct ? { p_pct: eff.pctV, p_min: eff.pmin, p_max: eff.pmax } : {}) })).then(onDone), "Saved.");
  const remove = () => void run(() => callRpc("ops_delete_rule", { p_kind: kind, p_id: rule!.id }).then(onDone), "Rate removed.");
  const label: Record<string, string> = { pct: "Driver gets (% of customer fee)", base: style === "flat" ? (fee ? "Flat fee" : "Flat pay") : fee ? "Base fee" : "Base pay", perKm: "Price per km", min: pct ? "Lowest pay (optional)" : "Lowest fee", max: pct ? "Highest pay (optional)" : "Highest fee", road: "Road factor" };
  const ex = (km: number) => { const raw = eff.base + eff.perKm * km * eff.road; const lo = eff.min ?? 0; const out = Math.min(Math.max(raw, lo), eff.max ?? Math.max(raw, lo)); return { out, note: raw < lo ? "lowest" : eff.max != null && raw > eff.max ? "highest" : "" }; };
  const ready = !need && !bad;
  return (
    <div className={`prc-row ${rule && !rule.active ? "off" : ""}`}>
      <b>{title}</b>
      {canEdit && <div className="prc-style" role="group" aria-label="How do you charge?">{(fee ? STYLES : PAY_STYLES).map(([k, t]) => <button key={k} type="button" className={style === k ? "on" : ""} aria-pressed={style === k} onClick={() => setStyle(k)}>{t}</button>)}</div>}
      <div className="prc-fields">
        {shown.map(k => <label key={k}>{label[k]}<input inputMode="decimal" disabled={!canEdit} value={v[k]} onChange={set(k)} placeholder={k === "pct" ? "e.g. 70" : k === "min" || k === "max" ? "none" : k === "road" ? "1" : k === "perKm" ? "e.g. 10" : "e.g. 50"} title={k === "road" ? "1 = straight line; 1.3 = add 30% for winding roads" : undefined} /></label>)}
      </div>
      {ready && pct && <div className="prc-exs">{[50, 100, 200].map(c => { let o = (c * eff.pctV) / 100; if (eff.pmin != null) o = Math.max(o, eff.pmin); if (eff.pmax != null) o = Math.min(o, eff.pmax); return <div key={c} className="prc-ex"><span>Customer pays {c} ETB</span><b>Driver gets {etb(o)}</b></div>; })}</div>}
      {ready && !pct && (style === "flat"
        ? <div className="prc-ex"><span>Every delivery costs</span><b>{etb(eff.base)}</b></div>
        : <div className="prc-exs">{[1, 3, 8].map(km => { const r = ex(km); return <div key={km} className={`prc-ex ${r.note ? "cap" : ""}`}><span>{km} km</span><b>{etb(r.out)}{r.note ? ` (${r.note})` : ""}</b></div>; })}</div>)}
      {canEdit && !rule && !ready && <small className="ops-empty" style={{ display: "block", margin: 0 }}>{style === "flat" ? "Type the flat fee, then tap Set rate." : style === "km" ? "Type the price per km, then tap Set rate." : "Type a base fee and/or a price per km, then tap Set rate."}</small>}
      {canEdit && (
        <div className="prc-act">
          <button type="button" className="drs-btn" disabled={busy || !ready} onClick={() => save(true)}>{rule ? "Save" : "Set rate"}</button>
          {rule && <button type="button" className={`ops-pill ${rule.active ? "on" : ""}`} aria-pressed={rule.active} disabled={busy} onClick={() => save(!rule.active)}>{rule.active ? "On" : "Off"}</button>}
          {rule && <button type="button" className="ops-pill" disabled={busy} onClick={remove} aria-label={`Remove ${title}`}><Trash2 size={14} /></button>}
        </div>
      )}
      {!rule && !canEdit && <small>Not set</small>}
    </div>
  );
}

/** Customer delivery fee (base + per km) and driver pay per city and area. Only the owner can change rates; nothing is set until the owner enters it. */
export default function PricingPanel({ cities }: { cities: City[] }) {
  const p = useLoad(() => callRpc<Pricing>("ops_pricing"), []);
  const [kind, setKind] = useState<"fee" | "pay">("fee");
  const d = p.data;
  const find = (c: string, z: string | null) => (kind === "fee" ? d?.fee : d?.pay)?.find(r => r.cityId === c && r.zoneId === z);
  return (
    <section className="cty" aria-label="Delivery prices">
      <ErrorNote text={p.error} />
      <div className="prc-head">
        <span className="dv-seg" role="group" aria-label="Which rates">
          <button type="button" className={kind === "fee" ? "on" : ""} aria-pressed={kind === "fee"} onClick={() => setKind("fee")}>Customer delivery fee</button>
          <button type="button" className={kind === "pay" ? "on" : ""} aria-pressed={kind === "pay"} onClick={() => setKind("pay")}>Driver pay</button>
        </span>
      </div>
      {d && kind === "fee" && <p className="ops-empty"><Coins size={15} /> Cities without a rate keep today's flat fee of {d.flat.fee} ETB{d.flat.freeOver !== null ? `, free over ${d.flat.freeOver} ETB` : ""}. Distance is measured in a straight line from the shop to the customer, times the road factor.</p>}
      {d && kind === "pay" && <p className="ops-empty">Pay is added automatically when a delivery is completed, only if no pay was typed on that delivery. "% of customer fee" gives the driver that share of what the customer paid for delivery. Without a rate, the job stays "pay not set".</p>}
      {d && !d.canEdit && <p className="ops-empty">Only the owner can change these rates.</p>}
      {d && <Attention d={d} cities={cities} />}
      {kind === "fee" && <ExtraPickup canEdit={!!d?.canEdit} />}
      {kind === "pay" && <DriverShare canEdit={!!d?.canEdit} />}
      {cities.length === 0 && <p className="ops-empty">Add a city first (Cities and areas).</p>}
      {cities.map(c => (
        <article key={c.id} className="cty-card">
          <header><b>{c.name}</b></header>
          <Compare fee={d?.fee.find(r => r.cityId === c.id && r.zoneId === null && r.active)} pay={d?.pay.find(r => r.cityId === c.id && r.zoneId === null && r.active)} />
          <Row key={`${kind}-${c.id}-${find(c.id, null)?.id ?? "x"}`} kind={kind} cityId={c.id} zoneId={null} title="Whole city" rule={find(c.id, null)} canEdit={!!d?.canEdit} onDone={p.reload} />
          {c.zones.length > 0 && (
            <details className="prc-areas">
              <summary>Areas ({c.zones.length}) <small>{c.zones.filter(z => find(c.id, z.id)).length} with their own rate, the rest use the whole-city rate</small></summary>
              {c.zones.map(z => <Row key={`${kind}-${z.id}-${find(c.id, z.id)?.id ?? "x"}`} kind={kind} cityId={c.id} zoneId={z.id} title={`Area: ${z.name}`} rule={find(c.id, z.id)} canEdit={!!d?.canEdit} onDone={p.reload} />)}
            </details>
          )}
        </article>
      ))}
    </section>
  );
}
