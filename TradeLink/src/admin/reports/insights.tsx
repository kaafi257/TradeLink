import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { fmtMoney, fmtN, iso, num, pct, TZ, useRpc, type Range } from "./api";
import { Err, Spin } from "./parts";

export type Args = { p_from: string; p_to: string };
type Series = { bucket: string; value: number }[];
const compact = (n: number) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const lbl = (b: string, bucket: string) => (bucket === "month" ? new Date(b + "T00:00").toLocaleString([], { month: "short" }) : new Date(b + "T00:00").toLocaleDateString([], { month: "short", day: "numeric" }));

/** The window of the same length that ends where this one starts, for "vs previous period". */
export function prevArgs(r: Range): Args {
  const len = +r.to - +r.from;
  return { p_from: iso(new Date(+r.from - len)), p_to: iso(r.from) };
}
export function useMetric(metric: string, r: Range, args: Args, fn = "report_series") {
  const extra = fn === "report_series" ? { p_metric: metric } : {};
  const cur = useRpc<Series>(fn, { ...extra, ...args, p_bucket: r.bucket, p_tz: TZ });
  const prv = useRpc<Series>(fn, { ...extra, ...prevArgs(r), p_bucket: r.bucket, p_tz: TZ });
  const cv = useMemo(() => (cur.data || []).map(d => num(d.value)), [cur.data]);
  const pv = useMemo(() => (prv.data || []).map(d => num(d.value)), [prv.data]);
  return { cur, cv, pv, labels: (cur.data || []).map(d => lbl(d.bucket, r.bucket)), sum: cv.reduce((a, b) => a + b, 0), psum: pv.reduce((a, b) => a + b, 0) };
}

export function Spark({ v, color }: { v: number[]; color: string }) {
  if (v.length < 2) return <svg className="ix-spark" viewBox="0 0 100 32" />;
  const max = Math.max(1, ...v), W = 100, H = 32;
  const pts = v.map((y, i) => `${(i / (v.length - 1)) * W},${H - 3 - (y / max) * (H - 6)}`).join(" ");
  return <svg className="ix-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden><polygon points={`0,${H} ${pts} ${W},${H}`} fill={color} opacity=".14" /><polyline points={pts} fill="none" stroke={color} strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
}

export function Delta({ cur, prev }: { cur: number; prev: number }) {
  const d = pct(cur, prev), up = d >= 0;
  return <span className={`ix-delta ${up ? "up" : "down"}`}>{up ? <ArrowUpRight /> : <ArrowDownRight />}{Math.abs(d)}%</span>;
}

/** Large KPI tile in the usual SaaS-dashboard style: label, big number, change vs previous period, sparkline. */
export function Kpi({ label, icon, value, cur, prev, spark, color, onClick }: { label: string; icon: ReactNode; value: string; cur: number; prev: number; spark: number[]; color: string; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag className="ix-kpi" style={{ ["--c" as string]: color }} onClick={onClick}>
      <div className="ix-kpi-top"><span className="ix-kpi-ic">{icon}</span><span className="ix-kpi-l">{label}</span><Delta cur={cur} prev={prev} /></div>
      <b>{value}</b>
      <small>vs {fmtN(prev)} previous period</small>
      <Spark v={spark} color={color} />
    </Tag>
  );
}

/** Current period (solid, filled) over the previous period (dashed) on one set of axes. */
export function CompareChart({ cur, prev, labels, fmt = fmtMoney }: { cur: number[]; prev: number[]; labels: string[]; fmt?: (n: number) => string }) {
  const [hi, setHi] = useState<number | null>(null);
  const W = 760, H = 280, L = 46, R = 14, T = 16, B = 28, n = cur.length;
  const raw = Math.max(1, ...cur, ...prev);
  const p = 10 ** Math.floor(Math.log10(raw)), f = raw / p, max = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  const x = (i: number) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / max);
  const line = (a: number[]) => a.slice(0, n).map((v, i) => `${x(i)},${y(v)}`).join(" ");
  const step = Math.max(1, Math.ceil(n / 8));
  return (
    <div className="rp-chart ix-chart">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" onMouseLeave={() => setHi(null)}>
        <defs><linearGradient id="ixg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1479c2" stopOpacity=".28" /><stop offset="1" stopColor="#1479c2" stopOpacity="0" /></linearGradient></defs>
        {[0, 0.25, 0.5, 0.75, 1].map(t => <g key={t}><line x1={L} x2={W - R} y1={y(max * t)} y2={y(max * t)} className="rp-grid" /><text x={L - 6} y={y(max * t) + 3} className="rp-tick" textAnchor="end">{compact(max * t)}</text></g>)}
        {n > 1 && <polygon points={`${x(0)},${H - B} ${line(cur)} ${x(n - 1)},${H - B}`} fill="url(#ixg)" />}
        {prev.length > 1 && <polyline points={line(prev)} className="ix-prev" />}
        {n > 1 && <polyline points={line(cur)} className="rp-line" />}
        {hi != null && <><line x1={x(hi)} x2={x(hi)} y1={T} y2={H - B} className="ix-cross" /><circle cx={x(hi)} cy={y(cur[hi])} r="4.5" className="rp-dot" />{prev[hi] != null && <circle cx={x(hi)} cy={y(prev[hi])} r="3.5" className="ix-pdot" />}</>}
        {labels.map((t, i) => i % step === 0 && <text key={i} x={x(i)} y={H - 8} className="rp-tick" textAnchor="middle">{t}</text>)}
        {cur.map((_, i) => <rect key={i} x={x(i) - (W - L - R) / Math.max(n, 1) / 2} y={0} width={(W - L - R) / Math.max(n, 1)} height={H} fill="transparent" onMouseEnter={() => setHi(i)} onTouchStart={() => setHi(i)} />)}
      </svg>
      {hi != null && <div className="rp-tip"><span>{labels[hi]}</span><b>{fmt(cur[hi])}</b>{prev[hi] != null && <em>prev {fmt(prev[hi])}</em>}</div>}
    </div>
  );
}

export function Panel({ title, sub, icon, children, wide, right }: { title: string; sub?: string; icon?: ReactNode; children: ReactNode; wide?: boolean; right?: ReactNode }) {
  return <section className={`ix-panel${wide ? " wide" : ""}`}><header><div>{icon}<span><b>{title}</b>{sub && <small>{sub}</small>}</span></div>{right}</header><div className="ix-body">{children}</div></section>;
}

/** Loads one insight function; if the SQL file has not been run yet, shows a calm hint instead of an error. */
export function useInsight<T>(fn: string, args: Record<string, unknown>) {
  const q = useRpc<T>(fn, args);
  const missing = /could not find|does not exist|schema cache/i.test(q.error);
  return { ...q, missing };
}
export function Soft({ q, children, upd = "0093" }: { q: { data: unknown; error: string; loading: boolean; missing: boolean }; children: ReactNode; upd?: string }) {
  if (q.missing) return <p className="ix-soft">This report turns on after the latest database update ({upd}) is run.</p>;
  if (q.loading && !q.data) return <Spin />;
  if (q.error) return <Err msg={q.error} />;
  return <>{children}</>;
}

export function TopProducts({ args }: { args: Args }) {
  const q = useInsight<{ name: string; qty: number; revenue: number; orders: number }[]>("report_top_products", { ...args, p_limit: 8 });
  const rows = q.data || [], max = Math.max(1, ...rows.map(r => num(r.revenue)));
  return (
    <Panel title="Top products" sub="By revenue from orders">
      <Soft q={q}>{rows.length ? <ol className="ix-rank">{rows.map((r, i) => <li key={r.name}><i>{i + 1}</i><div><span>{r.name}</span><u style={{ width: `${(num(r.revenue) / max) * 100}%` }} /></div><b>{fmtMoney(r.revenue)}<small>{fmtN(r.qty)} units · {fmtN(r.orders)} orders</small></b></li>)}</ol> : <p className="ix-soft">No product sales in this period.</p>}</Soft>
    </Panel>
  );
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export function Heatmap({ args }: { args: Args }) {
  const q = useInsight<{ dow: number; hour: number; n: number }[]>("report_heatmap", { ...args, p_tz: TZ });
  const [tip, setTip] = useState("");
  const grid = useMemo(() => { const g = Array.from({ length: 7 }, () => Array(24).fill(0) as number[]); (q.data || []).forEach(d => { g[d.dow][d.hour] = num(d.n); }); return g; }, [q.data]);
  const max = Math.max(1, ...grid.flat());
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <Panel title="Busiest times" sub="Orders by weekday and hour" wide right={tip ? <span className="ix-tip">{tip}</span> : undefined}>
      <Soft q={q}>
        <div className="ix-heat">
          <div className="ix-heat-h"><span />{Array.from({ length: 24 }, (_, h) => <em key={h}>{h % 3 === 0 ? h : ""}</em>)}</div>
          {order.map(d => <div key={d} className="ix-heat-r"><span>{DAYS[d]}</span>{grid[d].map((n, h) => <i key={h} style={{ ["--a" as string]: n / max }} className={n ? "has" : ""} onMouseEnter={() => setTip(`${DAYS[d]} ${String(h).padStart(2, "0")}:00 · ${n} order${n === 1 ? "" : "s"}`)} onMouseLeave={() => setTip("")} onClick={() => setTip(`${DAYS[d]} ${String(h).padStart(2, "0")}:00 · ${n} order${n === 1 ? "" : "s"}`)} />)}</div>)}
        </div>
      </Soft>
    </Panel>
  );
}

export function Funnel({ args }: { args: Args }) {
  const q = useInsight<Record<string, number>>("report_funnel", args);
  const d = q.data, steps = d ? [["Inquiries", d.inquiries], ["Answered", d.answered], ["Orders placed", d.orders], ["Completed", d.completed], ["Fully paid", d.paid]] as [string, number][] : [];
  const top = Math.max(1, ...steps.map(s => num(s[1])));
  return (
    <Panel title="Sales funnel" sub="From inquiry to paid order">
      <Soft q={q}><div className="ix-funnel">{steps.map(([l, v], i) => <div key={l}><span>{l}</span><div><u style={{ width: `${Math.max(3, (num(v) / top) * 100)}%`, opacity: 1 - i * 0.14 }} /></div><b>{fmtN(v)}{i > 0 && num(steps[i - 1][1]) > 0 && <small>{Math.round((num(v) / num(steps[i - 1][1])) * 100)}%</small>}</b></div>)}</div></Soft>
    </Panel>
  );
}

export function Locations({ args }: { args: Args }) {
  const q = useInsight<{ name: string; orders: number; revenue: number }[]>("report_locations", { ...args, p_limit: 8 });
  const rows = q.data || [], max = Math.max(1, ...rows.map(r => num(r.revenue)));
  return (
    <Panel title="Top locations" sub="Delivery areas by revenue">
      <Soft q={q}>{rows.length ? <ol className="ix-rank">{rows.map((r, i) => <li key={r.name}><i>{i + 1}</i><div><span>{r.name}</span><u style={{ width: `${(num(r.revenue) / max) * 100}%` }} /></div><b>{fmtMoney(r.revenue)}<small>{fmtN(r.orders)} orders</small></b></li>)}</ol> : <p className="ix-soft">No orders in this period.</p>}</Soft>
    </Panel>
  );
}

export function Delivery({ args }: { args: Args }) {
  const q = useInsight<Record<string, number>>("report_delivery_stats", args);
  const d = q.data;
  const rate = d && num(d.total) ? Math.round((num(d.delivered) / num(d.total)) * 100) : 0;
  const ontime = d && num(d.scheduled_done) ? Math.round((num(d.on_time) / num(d.scheduled_done)) * 100) : null;
  return (
    <Panel title="Delivery performance" sub="Orders placed in the period">
      <Soft q={q}>{d && <div className="ix-del">
        <div className="ix-ring" style={{ ["--p" as string]: rate }}><b>{rate}%</b><small>delivered</small></div>
        <dl><div><dt>Deliveries</dt><dd>{fmtN(d.total)}</dd></div><div><dt>In transit</dt><dd>{fmtN(d.in_transit)}</dd></div><div><dt>Failed</dt><dd>{fmtN(d.failed)}</dd></div><div><dt>Avg. time</dt><dd>{num(d.avg_hours) ? `${num(d.avg_hours) >= 48 ? Math.round(num(d.avg_hours) / 24) + " d" : num(d.avg_hours) + " h"}` : "—"}</dd></div><div><dt>On time</dt><dd>{ontime == null ? "—" : ontime + "%"}</dd></div></dl>
      </div>}</Soft>
    </Panel>
  );
}

export function Payments({ args }: { args: Args }) {
  const q = useInsight<{ name: string; n: number; value: number }[]>("report_payment_methods", args);
  const rows = q.data || [], total = rows.reduce((s, r) => s + num(r.value), 0);
  const cols = ["#1479c2", "#18a36a", "#e9a914", "#6b4fd8", "#d0463a", "#8aa0b8"];
  return (
    <Panel title="Payment methods" sub="Money collected">
      <Soft q={q}>{rows.length ? <>
        <div className="ix-stack">{rows.map((r, i) => <u key={r.name} style={{ width: `${total ? (num(r.value) / total) * 100 : 0}%`, background: cols[i % cols.length] }} />)}</div>
        <ul className="ix-legend">{rows.map((r, i) => <li key={r.name}><i style={{ background: cols[i % cols.length] }} /><span>{r.name.replace(/_/g, " ")}</span><b>{fmtMoney(r.value)}</b><small>{total ? Math.round((num(r.value) / total) * 100) : 0}%</small></li>)}</ul></> : <p className="ix-soft">No payments in this period.</p>}</Soft>
    </Panel>
  );
}

export function RankList({ rows, money = true, sub }: { rows: { name: string; v: number; note: string }[]; money?: boolean; sub?: string }) {
  const max = Math.max(1, ...rows.map(r => r.v));
  return <ol className="ix-rank">{rows.map((r, i) => <li key={r.name + i}><i>{i + 1}</i><div><span>{r.name}</span><u style={{ width: `${(r.v / max) * 100}%` }} /></div><b>{money ? fmtMoney(r.v) : fmtN(r.v)}<small>{r.note}{sub}</small></b></li>)}</ol>;
}

export function TopCustomers({ args }: { args: Args }) {
  const q = useInsight<{ name: string; orders: number; inquiries: number; spent: number }[]>("report_top_customers", { ...args, p_limit: 8 });
  const rows = q.data || [];
  return <Panel title="Best customers" sub="By amount ordered"><Soft q={q}>{rows.length ? <RankList rows={rows.map(r => ({ name: r.name, v: num(r.spent), note: `${fmtN(r.orders)} orders · ${fmtN(r.inquiries)} inquiries` }))} /> : <p className="ix-soft">No customer activity in this period.</p>}</Soft></Panel>;
}

export function StockAlerts() {
  const q = useInsight<{ name: string; stock: number; reorder: number; unit: string; status: string }[]>("report_stock_alerts", { p_limit: 8 });
  const rows = q.data || [];
  return (
    <Panel title="Needs restocking" sub="Out of stock and below reorder level">
      <Soft q={q}>{rows.length ? <ul className="ix-alerts">{rows.map(r => <li key={r.name}><span className={`ix-dot ${r.status}`} /><span>{r.name}</span><b>{fmtN(r.stock)} {r.unit}</b><small>{r.status === "out" ? "Out" : `reorder at ${fmtN(r.reorder)}`}</small></li>)}</ul> : <p className="ix-soft">Everything is stocked above its reorder level.</p>}</Soft>
    </Panel>
  );
}

export function Receivables({ args }: { args: Args }) {
  const q = useInsight<{ name: string; orders: number; owed: number }[]>("report_receivables", { ...args, p_limit: 8 });
  const rows = q.data || [];
  return <Panel title="Money still owed" sub="Unpaid balance on orders in the period"><Soft q={q}>{rows.length ? <RankList rows={rows.map(r => ({ name: r.name, v: num(r.owed), note: `${fmtN(r.orders)} orders` }))} /> : <p className="ix-soft">No unpaid balances in this period.</p>}</Soft></Panel>;
}

export function OrderSizes({ args }: { args: Args }) {
  const q = useInsight<{ label: string; value: number }[]>("report_order_sizes", args);
  const rows = q.data || [], max = Math.max(1, ...rows.map(r => num(r.value)));
  return (
    <Panel title="Order sizes" sub="How big orders are (ETB)">
      <Soft q={q}>{rows.length ? <div className="ix-cols">{rows.map(r => <div key={r.label}><b>{fmtN(r.value)}</b><u style={{ height: `${Math.max(6, (num(r.value) / max) * 100)}%` }} /><span>{r.label}</span></div>)}</div> : <p className="ix-soft">No orders in this period.</p>}</Soft>
    </Panel>
  );
}

/** Big trend chart (this period vs the previous one) for the top of a tab. */
export function TrendHero({ title, sub, metric, r, args, money, icon, fn }: { title: string; sub: string; metric: string; r: Range; args: Args; money?: boolean; icon?: ReactNode; fn?: string }) {
  const m = useMetric(metric, r, args, fn);
  return (
    <div className="ix-hero-wrap">
      <Panel title={title} sub={sub} icon={icon} right={<span className="ix-key"><i />This period<i className="p" />Previous</span>}>
        {m.cur.loading && !m.cv.length ? <Spin /> : <CompareChart cur={m.cv} prev={m.pv} labels={m.labels} fmt={money ? fmtMoney : fmtN} />}
      </Panel>
    </div>
  );
}
