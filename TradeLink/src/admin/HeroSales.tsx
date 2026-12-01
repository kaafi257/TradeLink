import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarClock, CalendarDays, CalendarRange, ChartArea, ChartColumn, ChartLine, ChartNoAxesCombined, TrendingUp } from "lucide-react";
import { buildSeries, money, type Range } from "../lib/format";
import type { SalesPoint } from "../lib/supabase";
import "./heroSales.css";

type Kind = "area" | "bars" | "line" | "total";
const PERIODS: [Range, string, ReactNode][] = [["This Month", "This month", <CalendarDays size={16} />], ["Last Month", "Last month", <CalendarClock size={16} />], ["This Year", "This year", <CalendarRange size={16} />]];
const KINDS: [Kind, string, ReactNode][] = [["area", "Area", <ChartArea size={16} />], ["bars", "Bars", <ChartColumn size={16} />], ["line", "Line", <ChartLine size={16} />], ["total", "Running total", <TrendingUp size={16} />]];
const compact = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(v >= 1e5 ? 0 : 1)}k` : String(Math.round(v)));
const KEY = "tl-hero-chart";
const load = (): { kind: Kind } => { try { const v = JSON.parse(localStorage.getItem(KEY) || "{}"); return { kind: KINDS.some(k => k[0] === v.kind) ? v.kind : "area" }; } catch { return { kind: "area" }; } };

function Tip({ active, payload, label, year, total }: { active?: boolean; payload?: { payload: { sales: number; run: number } }[]; label?: string; year: boolean; total: boolean }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return <div className="hs-tip"><small>{year ? label : `Day ${label}`}</small><b>{money(total ? p.run : p.sales)}</b></div>;
}

/** Banner sales chart: nothing but the chart. Icon buttons switch the period and the chart style. Real values only. */
export default function HeroSales({ sales }: { sales: SalesPoint[] }) {
  const [range, setRange] = useState<Range>("This Month");
  const [kind, setKind] = useState<Kind>(() => load().kind);
  const picked = useRef(false);
  const has = (r: Range) => buildSeries(sales, r).some(p => p.sales > 0);
  // A new month starts empty, so open on the latest period that has sales until a period is chosen.
  useEffect(() => {
    if (picked.current || !sales.length) return;
    if (!has("This Month")) setRange(has("Last Month") ? "Last Month" : "This Year");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sales]);
  const chooseKind = (k: Kind) => { setKind(k); try { localStorage.setItem(KEY, JSON.stringify({ kind: k })); } catch { /* storage blocked */ } };

  const year = range === "This Year";
  const full = useMemo(() => buildSeries(sales, range), [sales, range]);
  // The current period is drawn only up to today so lines never fall to zero for days that have not happened.
  const data = useMemo(() => {
    const cut = range === "This Month" ? full.slice(0, new Date().getDate()) : year ? full.slice(0, new Date().getMonth() + 1) : full;
    let run = 0;
    return cut.map(p => ({ ...p, run: (run += p.sales) }));
  }, [full, range, year]);
  const total = data.length ? data[data.length - 1].run : 0;
  const best = data.reduce((b, p) => (p.sales > b.sales ? p : b), { day: "", sales: 0, run: 0 });
  const isTotal = kind === "total";
  const yKey = isTotal ? "run" : "sales";

  return (
    <div className="hs">
      <div className="hs-bar">
        <div className="hs-seg" role="tablist" aria-label="Sales period">
          {PERIODS.map(([r, t, ic]) => <button key={r} role="tab" aria-selected={range === r} aria-label={t} title={t} className={range === r ? "on" : ""} onClick={() => { picked.current = true; setRange(r); }}>{ic}</button>)}
        </div>
        <div className="hs-seg" role="tablist" aria-label="Chart style">
          {KINDS.map(([k, t, ic]) => <button key={k} role="tab" aria-selected={kind === k} aria-label={t} title={t} className={kind === k ? "on" : ""} onClick={() => chooseKind(k)}>{ic}</button>)}
        </div>
      </div>
      <div className="hs-chart">
        {total > 0 ? (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 12, right: 6, left: -14, bottom: 0 }} barCategoryGap="22%">
              <defs>
                <linearGradient id="hsFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fd0ff" stopOpacity=".5" /><stop offset="1" stopColor="#7fd0ff" stopOpacity="0" /></linearGradient>
                <linearGradient id="hsBar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9bdcff" /><stop offset="1" stopColor="#4f9be0" /></linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke="#ffffff1f" strokeDasharray="3 4" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "#9fb4cd", fontSize: 11 }} interval={year ? 0 : "preserveStartEnd"} minTickGap={18} />
              <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9fb4cd", fontSize: 11 }} tickFormatter={compact} width={46} />
              <Tooltip content={<Tip year={year} total={isTotal} />} cursor={kind === "bars" ? { fill: "#ffffff12" } : { stroke: "#ffffff55", strokeDasharray: "3 3" }} />
              {(kind === "area" || isTotal) && <Area type="monotone" dataKey={yKey} stroke="#9bdcff" strokeWidth={2.4} fill="url(#hsFill)" activeDot={{ r: 5, fill: "#fff", stroke: "#7fd0ff", strokeWidth: 2 }} isAnimationActive={false} />}
              {kind === "bars" && <Bar dataKey="sales" fill="url(#hsBar)" radius={[5, 5, 0, 0]} isAnimationActive={false} />}
              {kind === "line" && <Line type="monotone" dataKey="sales" stroke="#9bdcff" strokeWidth={2.6} dot={{ r: 2.6, fill: "#9bdcff", strokeWidth: 0 }} activeDot={{ r: 5.5, fill: "#fff", stroke: "#7fd0ff", strokeWidth: 2 }} isAnimationActive={false} />}
              {!isTotal && best.sales > 0 && <ReferenceDot x={best.day} y={best.sales} r={4.5} fill="#fff" stroke="#7fd0ff" strokeWidth={2} />}
            </ComposedChart>
          </ResponsiveContainer>
        ) : <div className="hs-empty"><ChartNoAxesCombined size={28} /></div>}
      </div>
    </div>
  );
}
