import { useMemo, useState } from "react";
import { CalendarRange } from "lucide-react";
import { fmtMoney, fmtN, num, pct, TZ, useRpc } from "./api";
import { CompareChart } from "./insights";
import { Spin } from "./parts";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const METRICS: { key: string; label: string; money: boolean }[] = [{ key: "revenue", label: "Revenue", money: true }, { key: "orders", label: "Orders", money: false }, { key: "new_customers", label: "New customers", money: false }];
type Series = { bucket: string; value: number }[];

function useYear(metric: string, year: number) {
  const args = useMemo(() => ({ p_metric: metric, p_from: new Date(year, 0, 1).toISOString(), p_to: new Date(year + 1, 0, 1).toISOString(), p_bucket: "month", p_tz: TZ }), [metric, year]);
  const q = useRpc<Series>("report_series", args);
  const months = useMemo(() => {
    const a = new Array(12).fill(0);
    for (const d of Array.isArray(q.data) ? q.data : []) { const m = Number(String(d.bucket).slice(5, 7)) - 1; if (m >= 0 && m < 12) a[m] += num(d.value); }
    return a as number[];
  }, [q.data]);
  return { months, loading: q.loading && !q.data, error: q.error };
}

/** This year against last year, month by month. */
export function YearOnYear() {
  const [mk, setMk] = useState("revenue");
  const m = METRICS.find(x => x.key === mk)!, now = new Date(), yr = now.getFullYear(), upto = now.getMonth();
  const cur = useYear(mk, yr), prv = useYear(mk, yr - 1);
  const fmt = m.money ? fmtMoney : fmtN;
  const sum = (a: number[]) => a.slice(0, upto + 1).reduce((x, y) => x + y, 0);
  const ytd = sum(cur.months), ytdPrev = sum(prv.months), d = pct(ytd, ytdPrev);
  return (
    <section className="ix-panel wide rp-noprint">
      <header><div><CalendarRange /><span><b>Year on year</b><small>{yr} against {yr - 1}, month by month</small></span></div>
        <div className="range-tabs" role="tablist" aria-label="Measure">{METRICS.map(x => <button key={x.key} className={mk === x.key ? "on" : ""} onClick={() => setMk(x.key)}>{x.label}</button>)}</div></header>
      <div className="ix-body">
        {cur.loading || prv.loading ? <Spin /> : (
          <>
            <p className="rp-yoy">So far this year ({MONTHS[0]}–{MONTHS[upto]}): <b>{fmt(ytd)}</b> against <b>{fmt(ytdPrev)}</b> in the same months of {yr - 1}{ytdPrev > 0 ? <> · <em className={d >= 0 ? "up" : "down"}>{d >= 0 ? "up" : "down"} {Math.abs(d)}%</em></> : null}</p>
            <p className="ix-key rp-yoy-key"><i />{yr}<i className="p" />{yr - 1}</p>
            <CompareChart cur={cur.months} prev={prv.months} labels={MONTHS} fmt={fmt} />
            <div className="rp-scroll"><table className="rp-tbl"><thead><tr><th>Month</th><th>{yr}</th><th>{yr - 1}</th><th>Change</th></tr></thead>
              <tbody>{MONTHS.map((n, i) => { const a = cur.months[i], b = prv.months[i], p = pct(a, b); return <tr key={n}><td data-label="Month">{n}</td><td data-label={String(yr)}>{i <= upto || a ? fmt(a) : "—"}</td><td data-label={String(yr - 1)}>{fmt(b)}</td><td data-label="Change">{i > upto && !a ? "—" : b > 0 ? <span className={`rp-chg ${p >= 0 ? "up" : "down"}`}>{p >= 0 ? "+" : "−"}{Math.abs(p)}%</span> : "—"}</td></tr>; })}</tbody></table></div>
          </>
        )}
      </div>
    </section>
  );
}
