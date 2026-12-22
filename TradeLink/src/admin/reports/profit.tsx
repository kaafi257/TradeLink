import { useMemo } from "react";
import { Banknote, Percent, PiggyBank, Truck } from "lucide-react";
import { fmtMoney, fmtN, num, useRpc, type Range } from "./api";
import { HBars, PALETTE } from "./charts";
import { prevArgs } from "./insights";
import { Box, Cards, Err, Note, Spin, type Card } from "./parts";

type Ctx = { r: Range; args: { p_from: string; p_to: string }; go: (t: string) => void };
type Del = { delivery_id: string; driver_id: string | null; driver_name: string | null; fee_charged: number; driver_fee: number | null };
type Fin = { revenue?: number; commissions?: number | null };

/** What Ashawa Online keeps: the commission on supplier products plus the delivery fee left after the driver is paid. */
function useKept(args: { p_from: string; p_to: string }) {
  const fin = useRpc<Fin>("report_financial_summary", args);
  const del = useRpc<Del[]>("report_delivery_margin", args);
  const priced = useMemo(() => (Array.isArray(del.data) ? del.data : []).filter(d => d.driver_fee != null), [del.data]);
  const delivery = priced.reduce((a, d) => a + num(d.fee_charged) - num(d.driver_fee), 0);
  const charged = priced.reduce((a, d) => a + num(d.fee_charged), 0);
  const commission = num(fin.data?.commissions);
  return { fin, del, priced, delivery, charged, commission, total: commission + delivery, sales: num(fin.data?.revenue), unpriced: (Array.isArray(del.data) ? del.data.length : 0) - priced.length, hasComm: fin.data?.commissions != null, loading: (fin.loading && !fin.data) || (del.loading && !del.data), error: fin.error || del.error };
}

export function Profit({ c }: { c: Ctx }) {
  const cur = useKept(c.args), prv = useKept(prevArgs(c.r));
  const byDriver = useMemo(() => {
    const m = new Map<string, { name: string; kept: number; n: number }>();
    for (const d of cur.priced) { const k = d.driver_id ?? "none"; const g = m.get(k) ?? { name: d.driver_name ?? "No driver", kept: 0, n: 0 }; g.kept += num(d.fee_charged) - num(d.driver_fee); g.n += 1; m.set(k, g); }
    return [...m.values()].sort((a, b) => b.kept - a.kept).slice(0, 8);
  }, [cur.priced]);
  if (cur.loading) return <Spin />;
  const rate = cur.sales > 0 ? (cur.total / cur.sales) * 100 : 0;
  const cards: Card[] = [
    { key: "t", icon: <PiggyBank />, label: "Ashawa keeps", value: fmtMoney(cur.total), cur: cur.total, prev: prv.total, note: "Commission + delivery margin" },
    { key: "c", icon: <Percent />, label: "Commission earned", value: cur.hasComm ? fmtMoney(cur.commission) : "—", cur: cur.hasComm ? cur.commission : undefined, prev: cur.hasComm ? prv.commission : undefined, note: cur.hasComm ? "On supplier products" : "Run the commissions update", muted: !cur.hasComm },
    { key: "d", icon: <Truck />, label: "Delivery margin", value: fmtMoney(cur.delivery), cur: cur.delivery, prev: prv.delivery, note: `${fmtN(cur.priced.length)} deliveries with a driver fee` },
    { key: "s", icon: <Banknote />, label: "Completed sales", value: fmtMoney(cur.sales), note: `${rate.toFixed(1)}% kept by Ashawa` },
  ];
  const split = [{ label: "Commission", value: cur.commission, color: PALETTE[0] }, { label: "Delivery margin", value: Math.max(0, cur.delivery), color: PALETTE[1] }].filter(x => x.value > 0);
  return (
    <>
      <Err msg={cur.error} /><Cards cards={cards} />
      <div className="rp-grid2">
        <Box title="Where it comes from" icon={<PiggyBank />}>{split.length ? <HBars data={split} fmt={fmtMoney} /> : <p className="rp-empty">Nothing earned in this period yet.</p>}</Box>
        <Box title="Delivery margin by driver" icon={<Truck />}>{byDriver.length ? <HBars data={byDriver.map((g, i) => ({ label: `${g.name} (${g.n})`, value: Math.round(g.kept), color: PALETTE[i % PALETTE.length] }))} fmt={fmtMoney} /> : <p className="rp-empty">No priced deliveries in this period.</p>}</Box>
      </div>
      <Note>"Ashawa keeps" adds the commission on supplier products to what customers paid for delivery minus what drivers earned. {cur.unpriced > 0 ? `${fmtN(cur.unpriced)} deliver${cur.unpriced === 1 ? "y has" : "ies have"} no driver fee set yet and ${cur.unpriced === 1 ? "is" : "are"} left out. ` : ""}Costs of your own stock, rent and salaries are not recorded here, so this is not a full profit-and-loss statement.</Note>
    </>
  );
}
