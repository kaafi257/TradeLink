import { useDeepLink } from "../deeplink";
import { useMemo, useState } from "react";
import { phoneKey } from "../../lib/customers";
import { ChevronDown, Search, ShoppingCart } from "lucide-react";
import { money, shortDate } from "../../lib/format";
import { errorText, requireSupabase, type OrderRow } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { AssignModal, SaleModal } from "../workflowModals";
import { CheckPaymentModal, InlineAssign, type SubmittedPayment } from "./OrderInline";
import { callRpc, dayRange, useLoad } from "../suite";
import "./orders.css";

const STATUS: Record<string, { label: string; dot: string }> = {
  pending: { label: "Pending", dot: "grey" },
  confirmed: { label: "To sell", dot: "sky" },
  ready: { label: "Ready", dot: "teal" },
  dispatched: { label: "On the way", dot: "indigo" },
  completed: { label: "Done", dot: "green" },
  cancelled: { label: "Cancelled", dot: "grey" },
};
const initials = (n: string) => (n || "?").trim().split(/\s+/).slice(0, 2).map(w => w[0]).join("").toUpperCase();
const TABS: [string, string][] = [["todo", "To do"], ["dispatched", "On the way"], ["completed", "Done"], ["all", "All"], ["cancelled", "Cancelled"]];

export default function Orders() {
  const { orders, deliveries, search, can, notify, reload } = useAdmin();
  const [sale, setSale] = useState<OrderRow | null>(null);
  const [assign, setAssign] = useState<OrderRow | null>(null);
  const [tab, setTab] = useState("todo");
  const [check, setCheck] = useState<OrderRow | null>(null);
  const canVerify = can("payments.verify");
  const subs = useLoad(() => (canVerify ? callRpc<SubmittedPayment[]>("payment_list", { p_search: null, p_method: null, p_status: "submitted", ...dayRange(365), p_limit: 300 }) : Promise.resolve([] as SubmittedPayment[])), [canVerify, orders.length]);
  const waiting = (o: OrderRow) => (subs.data ?? []).find(p => p.order_number === o.order_number);
  const todo = (o: OrderRow) => (o.status === "confirmed") || (o.status === "ready" && !deliveries.some(d => d.order_id === o.id && d.status !== "failed")) || (o.status === "pending" && !!waiting(o));
  const match = (o: OrderRow, k: string) => (k === "all" ? true : k === "todo" ? todo(o) : o.status === k);
  const [open, setOpen] = useState<string | null>(null);
  useDeepLink(orders.length > 0, id => { if (!orders.some(o => o.id === id)) return false; setTab("all"); setOpen(id); return true; });
  const s = search.toLowerCase();
  const perPerson = useMemo(() => { const m = new Map<string, number>(); for (const o of orders) m.set(phoneKey(o.phone), (m.get(phoneKey(o.phone)) ?? 0) + 1); return m; }, [orders]);
  const count = (k: string) => orders.filter(o => match(o, k)).length;
  const rows = orders.filter(o => match(o, tab) && `${o.order_number} ${o.customer_name} ${o.phone} ${o.delivery_location}`.toLowerCase().includes(s));

  const cancel = async (o: OrderRow) => {
    if (!window.confirm(`Cancel order ${o.order_number}? This cannot be undone.`)) return;
    try {
      const { error } = await requireSupabase().rpc("cancel_order", { p_order: o.id });
      if (error) throw error;
      notify("Order cancelled.");
      await reload();
    } catch (e) { notify(errorText(e, "Could not cancel the order")); }
  };

  return (
    <div className="ord">
      <header className="ord-h"><h1>Orders</h1><p>Check the payment, record the sale and assign a driver, all from this list.</p></header>
      <nav className="ord-tabs" aria-label="Order status">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}<span>{count(k)}</span></button>)}
      </nav>
      {rows.length === 0 ? (
        <div className="ord-empty"><ShoppingCart size={26} /><b>{orders.length ? "No orders match" : "No orders yet"}</b>{search && <small><Search size={13} /> Search: {search}</small>}</div>
      ) : (
        <div className="ord-table" role="table" aria-label="Orders">
          <div className="ord-row head" role="row"><span>Order</span><span>Customer</span><span>Date</span><span className="r">Total</span><span>Status</span><span /></div>
          {rows.map(o => {
            const hasDelivery = deliveries.some(d => d.order_id === o.id && d.status !== "failed");
            const items = o.order_items ?? [];
            const total = Number(o.total_amount), paid = Number(o.amount_paid), due = Math.max(0, total - paid);
            const st = STATUS[o.status] ?? { label: o.status, dot: "grey" };
            const isOpen = open === o.id;
            const pay = o.status === "pending" || o.status === "confirmed" ? waiting(o) : undefined;
            const canSell = o.status === "confirmed" && can("sales.record");
            const canCancel = o.status === "confirmed" && can("orders.cancel");
            const canDeliver = o.status === "ready" && !hasDelivery && can("deliveries.assign");
            return (
              <div key={o.id} data-dl={o.id} className={`ord-item${isOpen ? " open" : ""}`} role="rowgroup">
                <div className="ord-row" role="row">
                  <button className="ord-no" onClick={() => setOpen(isOpen ? null : o.id)} aria-expanded={isOpen} aria-label={`Details of ${o.order_number}`}><ChevronDown size={15} />{o.order_number}</button>
                  <span className="ord-cu who"><i className="ord-av">{initials(o.customer_name)}</i><span><b>{o.customer_name}{(perPerson.get(phoneKey(o.phone)) ?? 0) > 1 && <em className="ord-rep">{perPerson.get(phoneKey(o.phone))} orders</em>}</b><small>{[items.length ? `${items.length} ${items.length === 1 ? "item" : "items"}` : "", o.delivery_location].filter(Boolean).join(" · ")}</small></span></span>
                  <span className="ord-dt">{shortDate(o.created_at)}</span>
                  <span className="ord-am r"><b>{money(total)}</b>{total > 0 && o.status !== "cancelled" && <small className={due > 0 ? "due" : "ok"}>{due > 0 ? `${money(due)} unpaid` : "Paid"}</small>}</span>
                  <span className={`ord-st ${st.dot}`}><i />{st.label}</span>
                  <span className="ord-ac">
                    {canSell && !pay && <button className="ord-b main" onClick={() => setSale(o)}>Record sale</button>}
                    {pay && canVerify && <button className="ord-b main" onClick={() => setCheck(o)}>Check payment</button>}
                    {canDeliver && <InlineAssign order={o} onDone={() => void reload()} onMore={() => setAssign(o)} />}
                    {canCancel && <button className="ord-b" onClick={() => void cancel(o)}>Cancel</button>}
                  </span>
                </div>
                {isOpen && (
                  <dl className="ord-more">
                    <div><dt>Phone</dt><dd>{o.phone || "—"}</dd></div>
                    <div><dt>Address</dt><dd>{o.delivery_location || "—"}</dd></div>
                    <div><dt>Paid</dt><dd>{money(paid)}</dd></div>
                    <div className="wide"><dt>Items</dt><dd>{items.map(it => `${it.quantity} ${it.unit} ${it.product_name}`).join(", ") || "—"}</dd></div>
                  </dl>)}
              </div>);
          })}
        </div>)}
      {check && waiting(check) && <CheckPaymentModal order={check} payment={waiting(check)!} onClose={() => setCheck(null)} onDone={() => { setCheck(null); subs.reload(); void reload(); }} />}
      {sale && <SaleModal order={sale} onClose={() => setSale(null)} />}
      {assign && <AssignModal order={assign} onClose={() => setAssign(null)} />}
    </div>
  );
}
