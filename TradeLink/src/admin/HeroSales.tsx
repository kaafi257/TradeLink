import { useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ChartNoAxesCombined } from "lucide-react";
import { Delta } from "./DashWidgets";
import { buildSeries, money, type Range } from "../lib/format";
import type { SalesPoint } from "../lib/supabase";
import "./heroSales.css";

const TABS: [Range, string][] = [["This Month", "This month"], ["Last Month", "Last month"], ["This Year", "This year"]];
const compact = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k` : String(Math.round(v)));
type Pt = { day: string; sales: number };

function Tip({ active, payload, label, year }: { active?: boolean; payload?: { value: number }[]; label?: string; year: boolean }) {
  if (!active || !payload?.length) return null;
  return <div className="hs-tip"><small>{year ? label : `Day ${label}`}</small><b>{money(payload[0].value)}</b></div>;
}

/** Banner sales card: one real total, a clear comparison, a smooth area chart with axes and a hover read-out. Real values only. */
export default function HeroSales({ sales }: { sales: SalesPoint[] }) {
  const [range, setRange] = useState<Range>("This Month");
  const picked = useRef(false);
  const has = (r: Range) => buildSeries(sales, r).some(p => p.sales > 0);
  // A new month starts empty, so open on the latest period that has sales until a tab is chosen.
  useEffect(() => {
    if (picked.current || !sales.length) return;
    if (!has("This Month")) setRange(has("Last Month") ? "Last Month" : "This Year");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales]);

  const year = range === "This Year";
  const full = useMemo(() => buildSeries(sales, range), [sales, range]);
  // The current month is drawn only up to today so the line does not fall to zero on days that have not happened.
  const data: Pt[] = useMemo(() => (range === "This Month" ? full.slice(0, new Date().getDate()) : year ? full.slice(0, new Date().getMonth() + 1) : full), [full, range, year]);
  const total = data.reduce((n, p) => n + p.sales, 0);
  const best = data.reduce((b, p) => (p.sales > b.sales ? p : b), { day: "", sales: 0 });
  const activeDays = data.filter(p => p.sales > 0).length;
  const delta = useMemo(() => {
    if (range !== "This Month") return null;
    const prev = buildSeries(sales, "Last Month").slice(0, new Date().getDate()).reduce((n, p) => n + p.sales, 0);
    return prev > 0 ? ((total - prev) / prev) * 100 : null;
  }, [sales, range, total]);
  const label = range === "This Month" ? "This month" : range === "Last Month" ? "Last month" : "This year";

  return (
    <div className="hs">
      <div className="hs-top">
        <div className="hs-tabs" role="tablist" aria-label="Sales period">
          {TABS.map(([r, t]) => <button key={r} role="tab" aria-selected={range === r} className={range === r ? "on" : ""} onClick={() => { picked.current = true; setRange(r); }}>{t}</button>)}
        </div>
      </div>
      <div className="hs-head">
        <div><small>{label} · sales</small><b>{sales.length ? money(total) : "—"}</b></div>
        {delta !== null && <Delta pct={delta} />}
      </div>
      {total > 0 && (
        <dl className="hs-stats">
          <div><dt>Best {year ? "month" : "day"}</dt><dd>{money(best.sales)}</dd><em>{year ? best.day : `Day ${best.day}`}</em></div>
          <div><dt>Average per {year ? "month" : "day"}</dt><dd>{money(Math.round(total / Math.max(1, activeDays)))}</dd><em>{activeDays} {year ? "months" : "days"} with sales</em></div>
        </dl>
      )}
      <div className="hs-chart">
        {total > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data} margin={{ top: 10, right: 6, left: -14, bottom: 0 }}>
              <defs>
                <linearGradient id="hsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fd0ff" stopOpacity=".5" /><stop offset="1" stopColor="#7fd0ff" stopOpacity="0" /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#ffffff1f" strokeDasharray="3 4" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "#9fb4cd", fontSize: 11 }} interval={year ? 0 : "preserveStartEnd"} minTickGap={18} />
              <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9fb4cd", fontSize: 11 }} tickFormatter={compact} width={46} />
              <Tooltip content={<Tip year={year} />} cursor={{ stroke: "#ffffff55", strokeDasharray: "3 3" }} />
              <Area type="monotone" dataKey="sales" stroke="#9bdcff" strokeWidth={2.4} fill="url(#hsFill)" activeDot={{ r: 5, fill: "#fff", stroke: "#7fd0ff", strokeWidth: 2 }} isAnimationActive={false} />
              {best.sales > 0 && <ReferenceDot x={best.day} y={best.sales} r={4.5} fill="#fff" stroke="#7fd0ff" strokeWidth={2} />}
            </AreaChart>
          </ResponsiveContainer>
        ) : <div className="hs-empty"><ChartNoAxesCombined size={26} /><span>No sales in this period</span></div>}
      </div>
    </div>
  );
}
