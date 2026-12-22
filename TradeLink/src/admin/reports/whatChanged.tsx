import { TrendingDown, TrendingUp, Minus } from "lucide-react";
import { fmtMoney, fmtN, num, pct, useRpc, type Range } from "./api";

type Spec = { label: string; cur: string; prev: string; money?: boolean };
const BY_TAB: Record<string, Spec[]> = {
  overview: [{ label: "Revenue", cur: "revenue", prev: "revenue_prev", money: true }, { label: "Orders", cur: "orders_total", prev: "orders_prev" }, { label: "Inquiries", cur: "quotes_total", prev: "quotes_prev" }, { label: "New customers", cur: "customers_new", prev: "customers_new_prev" }],
  orders: [{ label: "Orders", cur: "orders_total", prev: "orders_prev" }, { label: "Revenue", cur: "revenue", prev: "revenue_prev", money: true }],
  financial: [{ label: "Revenue", cur: "revenue", prev: "revenue_prev", money: true }, { label: "Orders", cur: "orders_total", prev: "orders_prev" }],
  customers: [{ label: "New customers", cur: "customers_new", prev: "customers_new_prev" }, { label: "Orders", cur: "orders_total", prev: "orders_prev" }],
  inquiries: [{ label: "Inquiries", cur: "quotes_total", prev: "quotes_prev" }, { label: "Orders", cur: "orders_total", prev: "orders_prev" }],
  audit: [{ label: "Staff activity", cur: "activity", prev: "activity_prev" }],
};
export const hasChanges = (tab: string) => tab in BY_TAB;

/** One line under the header: how this tab's key numbers moved against the period before. */
export function WhatChanged({ tab, args, r }: { tab: string; args: { p_from: string; p_to: string }; r: Range }) {
  const specs = BY_TAB[tab];
  const { data: o } = useRpc<Record<string, number>>("report_overview", args, !!specs);
  if (!specs || !o) return null;
  return (
    <div className="rp-changed rp-noprint" aria-label="What changed">
      <b>What changed</b><span>{r.label} against the period before</span>
      {specs.map(s => {
        const cur = num(o[s.cur]), prev = num(o[s.prev]), d = pct(cur, prev), flat = cur === prev, up = cur > prev;
        return <i key={s.label} className={flat ? "flat" : up ? "up" : "down"} title={`Before: ${s.money ? fmtMoney(prev) : fmtN(prev)}`}>
          {flat ? <Minus /> : up ? <TrendingUp /> : <TrendingDown />}{s.label} {flat ? "unchanged" : `${up ? "up" : "down"} ${Math.abs(d)}%`}<em>{s.money ? fmtMoney(cur) : fmtN(cur)}</em></i>;
      })}
    </div>
  );
}
