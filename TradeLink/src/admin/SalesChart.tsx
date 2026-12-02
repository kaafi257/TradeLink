import { useMemo } from "react";
import { CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money } from "../lib/format";

type Pt = { day: string; sales: number };
type Row = { day: string; sales: number | null; prev: number | null };
type TipProps = { active?: boolean; payload?: { payload?: Row }[]; label?: string; year: boolean; nowName: string; prevName: string };

function Tip({ active, payload, label, year, nowName, prevName }: TipProps) {
  const r = payload?.[0]?.payload;
  if (!active || !r) return null;
  return (
    <div className="sc-tip2">
      <small>{year ? label : `Day ${label}`}</small>
      {r.sales !== null && <b><i className="a" />{money(r.sales)}<em>{nowName}</em></b>}
      {r.prev !== null && <span><i className="b" />{money(r.prev)}<em>{prevName}</em></span>}
    </div>
  );
}

const compact = (v: number) => (v >= 1_000_000 ? `${+(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `${+(v / 1000).toFixed(v >= 10000 ? 0 : 1)}K` : String(v));

/** Clean line chart: the chosen period as a solid line, the period before it as a dotted line, and the best day pinned with a dark label. Real values only. */
export default function SalesChart({ data, prev, year, nowName, prevName }: { data: Pt[]; prev?: Pt[]; year: boolean; nowName: string; prevName: string }) {
  const { rows, peak } = useMemo(() => {
    const n = Math.max(data.length, prev?.length ?? 0);
    const rows: Row[] = Array.from({ length: n }, (_, i) => ({ day: data[i]?.day ?? prev?.[i]?.day ?? String(i + 1), sales: data[i] ? data[i].sales : null, prev: prev?.[i] ? prev[i].sales : null }));
    const peak = data.reduce((b, d) => (d.sales > b.sales ? d : b), { day: "", sales: 0 });
    return { rows, peak };
  }, [data, prev]);
  return (
    <ResponsiveContainer width="100%" height="100%">
      <ComposedChart data={rows} margin={{ top: 34, right: 18, left: 0, bottom: 0 }}>
        <CartesianGrid stroke="#0b234214" vertical={false} strokeDasharray="3 5" />
        <XAxis dataKey="day" tick={{ fontSize: 11.5, fill: "#6b7c8f" }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={22} tickMargin={10} />
        <YAxis width={44} tick={{ fontSize: 11.5, fill: "#6b7c8f" }} axisLine={false} tickLine={false} tickFormatter={compact} />
        <Tooltip content={<Tip year={year} nowName={nowName} prevName={prevName} />} cursor={{ stroke: "#0b234255", strokeDasharray: "3 3" }} />
        {prev && <Line className="sc-prev" type="monotone" dataKey="prev" stroke="#9fb0c4" strokeWidth={1.8} strokeDasharray="2 5" strokeLinecap="round" dot={false} activeDot={{ r: 4, fill: "#fff", stroke: "#9fb0c4", strokeWidth: 2 }} isAnimationActive={false} connectNulls />}
        <Line className="sc-main" type="monotone" dataKey="sales" stroke="#0b2342" strokeWidth={2.4} dot={false} activeDot={{ r: 5, fill: "#fff", stroke: "#0b2342", strokeWidth: 2.5 }} isAnimationActive={false} />
        {peak.sales > 0 && (
          <ReferenceDot x={peak.day} y={peak.sales} r={0} shape={(p: { cx?: number; cy?: number }) => {
            const cx = p.cx ?? 0, cy = p.cy ?? 0, label = money(peak.sales), w = Math.max(84, label.length * 7.4 + 20);
            return (
              <g className="sc-peak" pointerEvents="none">
                <rect x={Math.max(cx - w / 2, 48)} y={cy - 38} width={w} height={26} rx={8} fill="#0b2342" />
                <path d={`M${cx - 5} ${cy - 12} L${cx} ${cy - 6} L${cx + 5} ${cy - 12} Z`} fill="#0b2342" />
                <text x={Math.max(cx, 48 + w / 2)} y={cy - 21} textAnchor="middle" dominantBaseline="middle" fill="#fff" fontSize="12.5" fontWeight="700">{label}</text>
                <circle cx={cx} cy={cy} r={5} fill="#0b2342" stroke="#fff" strokeWidth={2} />
              </g>
            );
          }} />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}
