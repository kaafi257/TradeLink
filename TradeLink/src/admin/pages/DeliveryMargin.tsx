import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, Download, Percent, Receipt, Search, Trophy, Truck, UserRound, Wallet } from "lucide-react";
import { ErrorNote, Tabs, callRpc, useLoad } from "../suite";
import "./commissionEarnings.css";

type Row = { delivery_id: string; delivered_at: string; order_number: string | null; driver_id: string | null; driver_name: string | null; fee_charged: number; driver_fee: number | null };
const nf = (n: number, d = 2) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(n);
const etb = (n: number) => `${nf(n)} ETB`;
const short = (n: number) => (Math.abs(n) >= 1e6 ? `${nf(n / 1e6, 1)}M` : Math.abs(n) >= 1e4 ? `${nf(n / 1e3, 1)}K` : nf(n, 0));
const PERIODS: [string, string, number | "month" | null][] = [["all", "All time", null], ["month", "This month", "month"], ["30", "30 days", 30], ["7", "7 days", 7], ["1", "Today", 1]];
const priced = (rows: Row[]) => rows.filter(r => r.driver_fee != null);
const keptOf = (rows: Row[]) => priced(rows).reduce((a, r) => a + Number(r.fee_charged) - Number(r.driver_fee), 0);

function Delta({ now, before }: { now: number; before: number | null }) {
  if (before == null || before === 0) return null;
  const d = ((now - before) / Math.abs(before)) * 100;
  return <span className={`ce-d ${d >= 0 ? "up" : "down"}`}>{d >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}{Math.abs(d).toFixed(0)}%</span>;
}

/** Ashawa Online's delivery margin: what the customer paid for delivery, minus what the driver earned. Deliveries with no driver fee set yet are listed but not counted as margin. */
export default function DeliveryMargin() {
  const [period, setPeriod] = useState("all"), [view, setView] = useState<"driver" | "delivery">("driver"), [more, setMore] = useState(1);
  const [q, setQ] = useState(""), [hi, setHi] = useState<number | null>(null);
  const { data, error, loading } = useLoad(() => callRpc<Row[]>("report_delivery_margin", { p_from: "2000-01-01T00:00:00Z", p_to: new Date(Date.now() + 864e5).toISOString() }), []);

  const { rows, prev } = useMemo(() => {
    const all = data ?? [];
    const p = PERIODS.find(x => x[0] === period)?.[2] ?? null;
    if (p == null) return { rows: all, prev: null as Row[] | null };
    const now = new Date(), day = 864e5;
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const since = p === "month" ? new Date(now.getFullYear(), now.getMonth(), 1).getTime() : p === 1 ? midnight : Date.now() - p * day;
    const before = p === "month" ? new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime() : p === 1 ? midnight - day : since - p * day;
    const t = (r: Row) => new Date(r.delivered_at).getTime();
    return { rows: all.filter(r => t(r) >= since), prev: all.filter(r => t(r) >= before && t(r) < since) };
  }, [data, period]);

  const ok = priced(rows);
  const charged = ok.reduce((a, r) => a + Number(r.fee_charged), 0);
  const paid = ok.reduce((a, r) => a + Number(r.driver_fee), 0);
  const kept = charged - paid;
  const unpriced = rows.length - ok.length;
  const keepPct = charged > 0 ? (kept / charged) * 100 : 0;
  const prevOk = prev ? priced(prev) : null;
  const prevKept = prev ? keptOf(prev) : null;
  const perDelivery = ok.length ? kept / ok.length : 0;

  const drivers = useMemo(() => {
    const m = new Map<string, { name: string; n: number; charged: number; paid: number }>();
    for (const r of ok) {
      const k = r.driver_id ?? "none"; const g = m.get(k) ?? { name: r.driver_name ?? "No driver", n: 0, charged: 0, paid: 0 };
      g.n += 1; g.charged += Number(r.fee_charged); g.paid += Number(r.driver_fee); m.set(k, g);
    }
    return [...m.entries()].map(([k, g]) => ({ key: k, ...g, kept: g.charged - g.paid })).sort((a, b) => b.kept - a.kept);
  }, [ok]);
  const shown = drivers.filter(g => !q.trim() || g.name.toLowerCase().includes(q.trim().toLowerCase()));
  const maxKept = Math.max(1, ...drivers.map(g => Math.abs(g.kept)));

  const bars = useMemo(() => {
    if (!ok.length) return [] as { label: string; value: number }[];
    const times = ok.map(r => new Date(r.delivered_at).getTime());
    const monthly = (Math.max(...times) - Math.min(...times)) / 864e5 > 62, m = new Map<string, number>();
    for (const r of ok) { const d = new Date(r.delivered_at); const k = monthly ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}` : d.toISOString().slice(0, 10); m.set(k, (m.get(k) ?? 0) + Number(r.fee_charged) - Number(r.driver_fee)); }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(-31).map(([k, value]) => ({ label: monthly ? new Date(k + "-01T00:00").toLocaleDateString(undefined, { month: "short", year: "2-digit" }) : new Date(k + "T00:00").toLocaleDateString(undefined, { month: "short", day: "numeric" }), value }));
  }, [ok]);
  const lo = Math.min(0, ...bars.map(b => b.value)), hiV = Math.max(1, ...bars.map(b => b.value)), span = hiV - lo || 1;
  const W = 600, H = 150, step = bars.length > 1 ? W / (bars.length - 1) : W;
  const pt = (i: number) => [bars.length > 1 ? i * step : W / 2, H - 8 - ((bars[i].value - lo) / span) * (H - 24)] as const;
  const line = bars.map((_, i) => pt(i).join(",")).join(" ");
  const area = bars.length ? `M${pt(0)[0]},${H} L${line.replace(/ /g, " L")} L${pt(bars.length - 1)[0]},${H}Z` : "";
  const best = bars.length ? bars.reduce((a, b) => (b.value > a.value ? b : a)) : null;
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setHi(Math.max(0, Math.min(bars.length - 1, Math.round(((e.clientX - r.left) / r.width) * (bars.length - 1)))));
  };
  const csv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = view === "delivery"
      ? [["Date", "Order", "Driver", "Customer paid", "Driver earned", "Ashawa Online keeps"], ...rows.map(r => [r.delivered_at.slice(0, 10), r.order_number ?? "", r.driver_name ?? "", r.fee_charged, r.driver_fee ?? "not set", r.driver_fee == null ? "" : Number(r.fee_charged) - Number(r.driver_fee)])]
      : [["Driver", "Deliveries", "Customers paid", "Driver earned", "Ashawa Online keeps"], ...shown.map(g => [g.name, g.n, g.charged, g.paid, g.kept])];
    const url = URL.createObjectURL(new Blob([lines.map(l => l.map(esc).join(",")).join("\n")], { type: "text/csv" }));
    const a = document.createElement("a"); a.href = url; a.download = `delivery-margin-${view}-${period}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const medal = (i: number) => (i === 0 ? "gold" : i === 1 ? "silver" : i === 2 ? "bronze" : "");
  const msg = /function|schema cache|not allowed/i.test(error) ? "The delivery report is not switched on yet. Run the 0059 database update, then reload." : error;

  return (
    <div className="ce">
      <section className="ce-hero">
        <div className="ce-hero-top">
          <div>
            <small><Truck size={14} /> Ashawa Online keeps from delivery</small>
            <b>{etb(kept)}</b>
            <p><Delta now={kept} before={prevKept} />{prevKept != null && <em>{prevKept !== 0 ? `vs ${etb(prevKept)} before` : "no priced deliveries in the period before"}</em>}</p>
          </div>
          <div className="ce-seg" role="group" aria-label="Period">
            {PERIODS.map(([id, label]) => <button key={id} type="button" className={period === id ? "on" : ""} aria-pressed={period === id} onClick={() => { setPeriod(id); setMore(1); setHi(null); }}>{label}</button>)}
          </div>
        </div>
        <div className="ce-kpis">
          <div><i><Truck size={16} /></i><small>Deliveries</small><b>{nf(ok.length, 0)}</b><Delta now={ok.length} before={prevOk ? prevOk.length : null} /></div>
          <div><i><Receipt size={16} /></i><small>Customers paid</small><b>{short(charged)} <u>ETB</u></b><Delta now={charged} before={prevOk ? prevOk.reduce((a, r) => a + Number(r.fee_charged), 0) : null} /></div>
          <div><i><UserRound size={16} /></i><small>Paid to drivers</small><b>{short(paid)} <u>ETB</u></b><Delta now={paid} before={prevOk ? prevOk.reduce((a, r) => a + Number(r.driver_fee), 0) : null} /></div>
          <div><i><Percent size={16} /></i><small>Ashawa Online share</small><b>{charged > 0 ? `${keepPct.toFixed(0)}%` : "—"}</b><span style={{ fontSize: 11.5, color: "#b9cbef" }}>{ok.length ? `${short(perDelivery)} ETB per delivery` : ""}</span></div>
        </div>
      </section>

      {unpriced > 0 && <div className="ce-warn"><AlertTriangle size={16} /><span><b>{unpriced}</b> delivered {unpriced === 1 ? "delivery has" : "deliveries have"} no driver pay set yet, so {unpriced === 1 ? "it is" : "they are"} left out of the totals. Set the pay on the Deliveries page.</span></div>}

      {bars.length > 0 && (
        <section className="ce-card" aria-label="Delivery margin over time">
          <div className="ce-card-head">
            <h3>Kept from delivery over time</h3>
            <span className="ce-read">{hi != null ? <><b>{etb(bars[hi].value)}</b> · {bars[hi].label}</> : "Slide your finger over the chart"}</span>
          </div>
          <div className="ce-chart" onPointerMove={scrub} onPointerDown={scrub} onPointerLeave={() => setHi(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Delivery margin trend">
              {[0.25, 0.5, 0.75].map(f => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="ce-grid" />)}
              <path d={area} className="ce-area" /><polyline points={line} className="ce-line" vectorEffect="non-scaling-stroke" />
            </svg>
            {hi != null && <><i className="ce-cursor" style={{ left: `${bars.length > 1 ? (hi / (bars.length - 1)) * 100 : 50}%` }} /><i className="ce-dot" style={{ left: `${bars.length > 1 ? (hi / (bars.length - 1)) * 100 : 50}%`, top: `${(pt(hi)[1] / H) * 100}%` }} /></>}
          </div>
          <div className="ce-axis"><span>{bars[0].label}</span><span>{bars[bars.length - 1].label}</span></div>
          <div className="ce-insights">
            {best && <div><Trophy size={15} /><span>Best period<b>{best.label} · {etb(best.value)}</b></span></div>}
            <div><Wallet size={15} /><span>Average per delivery<b>{etb(perDelivery)}</b></span></div>
            {drivers[0] && <div><UserRound size={15} /><span>Top earner for Ashawa Online<b>{drivers[0].name} · {etb(drivers[0].kept)}</b></span></div>}
          </div>
        </section>)}

      <Tabs label="Delivery margin views" value={view} onChange={v => { setView(v); setMore(1); setQ(""); }} tabs={[{ id: "driver", label: "By driver", icon: <UserRound /> }, { id: "delivery", label: "Each delivery", icon: <Receipt /> }]} />
      <ErrorNote text={msg} />
      <div className="ce-tools">
        {view === "driver" && <label className="ce-search"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search drivers" aria-label="Search drivers" /></label>}
        <button type="button" className="ce-export" onClick={csv} disabled={!rows.length}><Download size={15} />Export</button>
      </div>

      {view === "driver" ? (
        <ol className="ce-rank">
          {shown.length === 0 ? <li className="ce-empty">{loading ? "Loading…" : q ? "No driver matches your search." : "No delivered deliveries in this period yet."}</li> : shown.map((g, i) => (
            <li key={g.key} className={medal(q ? 9 : i)}>
              <span className="ce-no">{!q && i < 3 ? <Trophy size={14} /> : i + 1}</span>
              <div className="ce-who"><b>{g.name}</b><small>{g.n} deliver{g.n === 1 ? "y" : "ies"} · customers paid {etb(g.charged)} · driver earned {etb(g.paid)}</small></div>
              <div className="ce-amt"><b>{etb(g.kept)}</b><span>{g.charged > 0 ? `${((g.kept / g.charged) * 100).toFixed(0)}% kept` : "—"}</span></div>
              <div className="ce-bar"><i style={{ width: `${Math.max(2, (Math.max(0, g.kept) / maxKept) * 100)}%` }} /></div>
            </li>))}
        </ol>
      ) : (
        <>
          <ul className="ce-sales">
            {rows.length === 0 ? <li className="ce-empty">{loading ? "Loading…" : "No delivered deliveries in this period yet."}</li> : rows.slice(0, 100 * more).map(r => (
              <li key={r.delivery_id}>
                <div className="ce-s-main"><b>{r.order_number ?? "Delivery"}</b><small>{r.driver_name ?? "No driver"}</small></div>
                {r.driver_fee == null ? <em className="ce-nopay">Driver pay not set</em> : <b className="ce-s-amt">+{etb(Number(r.fee_charged) - Number(r.driver_fee))}</b>}
                <div className="ce-s-meta"><span>{new Date(r.delivered_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}</span><span>Customer paid {etb(Number(r.fee_charged))}</span><span>Driver {r.driver_fee == null ? "—" : etb(Number(r.driver_fee))}</span></div>
              </li>))}
          </ul>
          {rows.length > 100 * more && <button type="button" className="ce-more" onClick={() => setMore(m => m + 1)}>Show more ({rows.length - 100 * more} left)</button>}
        </>
      )}
    </div>
  );
}
