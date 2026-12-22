import { useMemo, useState } from "react";
import { ArrowRightLeft, TrendingDown, TrendingUp } from "lucide-react";
import { fmtMoney, fmtN, iso, num, pct, rangeFor, useRpc, type Preset } from "./api";
import { Box, Err, Note, Spin } from "./parts";

type Side = { preset: Preset; cf: string; ct: string };
const OPTIONS: [Preset, string][] = [["today", "Today"], ["yesterday", "Yesterday"], ["week", "Last 7 days"], ["last30", "Last 30 days"], ["month", "This month"], ["lastmonth", "Last month"], ["quarter", "This quarter"], ["year", "This year"], ["custom", "Custom dates"]];

function useSide(s: Side) {
  const r = useMemo(() => rangeFor(s.preset, s.cf, s.ct), [s.preset, s.cf, s.ct]);
  const args = useMemo(() => ({ p_from: iso(r.from), p_to: iso(r.to) }), [r]);
  const o = useRpc<Record<string, number>>("report_overview", args);
  const f = useRpc<Record<string, number>>("report_financial_summary", args);
  const days = Math.max(1, Math.round((+r.to - +r.from) / 864e5));
  return { r, days, o: o.data, f: f.data, loading: (o.loading && !o.data) || (f.loading && !f.data), error: o.error || f.error };
}

function Picker({ title, side, set }: { title: string; side: Side; set: (s: Side) => void }) {
  return (
    <div className="rp-cmp-pick"><b>{title}</b>
      <select className="rp-sel" value={side.preset} onChange={e => set({ ...side, preset: e.target.value as Preset })} aria-label={`${title} period`}>{OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {side.preset === "custom" && <div className="rp-custom"><input type="date" value={side.cf} max={side.ct || undefined} onChange={e => set({ ...side, cf: e.target.value })} aria-label={`${title} from`} /><span>→</span><input type="date" value={side.ct} min={side.cf || undefined} onChange={e => set({ ...side, ct: e.target.value })} aria-label={`${title} to`} /></div>}
    </div>
  );
}

type Row = { label: string; a: number; b: number; money?: boolean; perDay?: boolean };
export function Compare() {
  const [A, setA] = useState<Side>({ preset: "month", cf: "", ct: "" });
  const [B, setB] = useState<Side>({ preset: "lastmonth", cf: "", ct: "" });
  const a = useSide(A), b = useSide(B);
  const rows: Row[] = a.o && b.o ? [
    { label: "Revenue (orders)", a: num(a.o.revenue), b: num(b.o.revenue), money: true },
    { label: "Orders", a: num(a.o.orders_total), b: num(b.o.orders_total) },
    { label: "Average order value", a: num(a.o.orders_total) ? num(a.o.revenue) / num(a.o.orders_total) : 0, b: num(b.o.orders_total) ? num(b.o.revenue) / num(b.o.orders_total) : 0, money: true },
    { label: "Inquiries", a: num(a.o.quotes_total), b: num(b.o.quotes_total) },
    { label: "New customers", a: num(a.o.customers_new), b: num(b.o.customers_new) },
    ...(a.f && b.f ? [
      { label: "Completed sales", a: num(a.f.revenue), b: num(b.f.revenue), money: true },
      { label: "Collected", a: num(a.f.collected), b: num(b.f.collected), money: true },
      { label: "Outstanding", a: num(a.f.outstanding), b: num(b.f.outstanding), money: true },
      ...(a.f.commissions != null && b.f.commissions != null ? [{ label: "Commissions", a: num(a.f.commissions), b: num(b.f.commissions), money: true }] : []),
    ] : []),
    { label: "Revenue per day", a: num(a.o.revenue) / a.days, b: num(b.o.revenue) / b.days, money: true, perDay: true },
    { label: "Orders per day", a: num(a.o.orders_total) / a.days, b: num(b.o.orders_total) / b.days, perDay: true },
  ] : [];
  const fmt = (r: Row, v: number) => (r.perDay && !r.money ? v.toFixed(1) : r.money ? fmtMoney(v) : fmtN(v));
  return (
    <>
      <Box title="Compare two periods" icon={<ArrowRightLeft />}>
        <div className="rp-cmp-top">
          <Picker title="Period A" side={A} set={setA} />
          <button type="button" className="rp-swap" onClick={() => { setA(B); setB(A); }} aria-label="Swap the two periods"><ArrowRightLeft /></button>
          <Picker title="Period B" side={B} set={setB} />
        </div>
        <p className="rp-cmp-lbl"><span>A · {a.r.label} ({a.days} day{a.days === 1 ? "" : "s"})</span><span>B · {b.r.label} ({b.days} day{b.days === 1 ? "" : "s"})</span></p>
        <Err msg={a.error || b.error} />
        {(a.loading || b.loading) && !rows.length ? <Spin /> : (
          <div className="rp-scroll"><table className="rp-tbl rp-cmp"><thead><tr><th>Measure</th><th>A</th><th>B</th><th>Change (A vs B)</th></tr></thead>
            <tbody>{rows.map(r => {
              const d = r.a - r.b, p = pct(r.a, r.b), up = d >= 0, inverse = r.label === "Outstanding";
              const good = d === 0 ? null : inverse ? !up : up, max = Math.max(r.a, r.b, 1);
              return <tr key={r.label}><td data-label="Measure">{r.label}<span className="rp-pair"><i style={{ width: `${(r.a / max) * 100}%` }} /><i className="b" style={{ width: `${(r.b / max) * 100}%` }} /></span></td>
                <td data-label="A"><b>{fmt(r, r.a)}</b></td><td data-label="B">{fmt(r, r.b)}</td>
                <td data-label="Change"><span className={`rp-chg ${good == null ? "" : good ? "up" : "down"}`}>{d === 0 ? "No change" : <>{up ? <TrendingUp /> : <TrendingDown />}{up ? "+" : "−"}{fmt(r, Math.abs(d))} · {Math.abs(p)}%</>}</span></td></tr>;
            })}</tbody></table></div>
        )}
      </Box>
      <Note>Periods of different lengths are fairly compared by the "per day" rows. A rise in Outstanding is shown in red because more money is still owed.</Note>
    </>
  );
}
