import DriverTracker from "./DriverTracker";
import { SplitDrops, SupplierProgress, useTrackOrder } from "./SplitTracker";
import OrderCode from "./OrderCode";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { Check, ChevronRight, Copy, FileUp, Hash, Landmark, Loader2, Printer, Search, Truck, Wallet, BadgeCheck, StickyNote } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { METHOD_LABEL, fetchOrderCourier, isTransfer, loadIdentity, myOrders, submitProof, trackOrder, uploadProof, type OrderCourier, type OrderView } from "../../lib/checkout";
import { CoShell, StatusBanner, StatusPill, etb, when } from "./parts";

const phoneKey = (n: string) => `tl-order-phone-${n}`;
const readPhone = (n: string) => { try { return sessionStorage.getItem(phoneKey(n)) || loadIdentity()?.phone || ""; } catch { return loadIdentity()?.phone ?? ""; } };

function Copy1({ text, label }: { text: string; label: string }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="co-copy" aria-label={`Copy ${label}`} onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setOk(true); window.setTimeout(() => setOk(false), 1500); }); }}>{ok ? <Check size={15} /> : <Copy size={15} />}</button>;
}

export default function Order() {
  const { number = "" } = useParams();
  const { session, loading: authLoading } = useAuth();
  const [order, setOrder] = useState<OrderView | null>(null);
  const [phone, setPhone] = useState(() => readPhone(number));
  const [state, setState] = useState<"loading" | "ask" | "ready">("loading");
  const [error, setError] = useState("");
  const phoneRef = useRef(phone);
  phoneRef.current = phone;
  // Orders with several suppliers or several drivers (migration 0072). Stays null on single-supplier orders and until the update is run.
  const tracked = useTrackOrder(number, phone, state === "ready");
  const split = (tracked?.drops.length ?? 0) > 1;
  // Only the signed-in person matters, not the session object: it is replaced on every silent token refresh (for example when the
  // phone returns from the file picker), and reloading then would blank the page and lose the chosen receipt.
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const userId = session?.user?.id ?? "";

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState("loading");
    try {
      let o: OrderView | undefined;
      if (phoneRef.current) o = await trackOrder(number, phoneRef.current);
      else if (sessionRef.current) o = (await myOrders()).find(x => x.order_number === number);
      if (o && Array.isArray(o.items)) { setOrder(o); setState("ready"); setError(""); } else if (!quiet) setState("ask");
    } catch (e) {
      if (!quiet) { setState("ask"); if (phoneRef.current) setError(e instanceof Error ? e.message : "We could not find that order."); }
    }
  }, [number]);

  useEffect(() => { if (!authLoading) void load(); }, [authLoading, load, userId]);
  // Courier orders (cities we send to with a partner courier company) show the courier and tracking number instead of the driver code.
  const [courier, setCourier] = useState<OrderCourier>(null);
  useEffect(() => { if (order && phone) void fetchOrderCourier(order.order_number, phone).then(setCourier).catch(() => setCourier(null)); }, [order?.order_number, order?.status, phone]); // eslint-disable-line react-hooks/exhaustive-deps
  // While we wait for the bank or the delivery, the page refreshes itself so the customer sees the confirmation.
  const waiting = order?.payment && ["pending", "submitted", "processing"].includes(order.payment.status);
  useEffect(() => { if (!waiting) return; const t = window.setInterval(() => void load(true), 30000); return () => window.clearInterval(t); }, [waiting, load]);

  const ask = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const p = String(new FormData(e.currentTarget).get("phone") ?? "");
    try { sessionStorage.setItem(phoneKey(number), p); } catch { /* storage unavailable */ }
    setPhone(p); phoneRef.current = p; void load();
  };

  if (state === "loading") return <CoShell><p className="co-note"><Loader2 className="co-spin" /> Loading your order…</p></CoShell>;
  if (state === "ask" || !order) return (
    <CoShell back={{ to: "/", label: "Back to shop" }}>
      <div className="co-empty">
        <Search /><h1>Find your order</h1>
        <p>Enter the phone number you used for order <b>{number}</b>.</p>
        <form className="co-find" onSubmit={ask}>
          <label>Phone<input name="phone" type="tel" inputMode="tel" required maxLength={20} placeholder="+251 …" autoComplete="tel" /></label>
          {error && <p className="co-err" role="alert">{error}</p>}
          <button className="btn green" type="submit">Show my order</button>
        </form>
      </div>
    </CoShell>
  );

  const p = order.payment;
  return (
    <CoShell back={{ to: "/account", label: "My orders" }}>
      <div className="co-ohead"><h1 className="co-h1">{order.order_number}</h1>{p && <StatusPill status={p.status} />}</div>
      {p && isTransfer(p.method) && order.status !== "cancelled" && <Steps payment={p} delivery={order.delivery_status} />}
      {p && !["pending", "submitted", "processing"].includes(p.status) && <StatusBanner payment={p} />}
      {p && order.status !== "cancelled" && Number(order.paid) > 0 && Number(order.paid) < Number(order.total) && ["pending", "submitted"].includes(p.status) && (
        <div className="co-banner info" role="status">
          <span className="co-banner-ic"><Wallet size={18} /></span>
          <div><b>{etb(order.paid)} received</b><p>{p.method === "cod" ? `The balance of ${etb(p.amount)} is paid to the driver when your order arrives.` : `Please send the balance of ${etb(p.amount)}.`}</p></div>
        </div>)}

      {p?.bank && isTransfer(p.method) && ["pending", "failed"].includes(p.status) && <BankCard order={order} />}
      {p && isTransfer(p.method) && ["pending", "submitted", "failed"].includes(p.status) && order.status !== "cancelled" && (
        <ProofForm order={order} phone={phone} onDone={o => setOrder(o)} />
      )}

      <details className="co-card co-fold">
        <summary><span className="co-ic"><Wallet size={18} /></span><b>{p ? METHOD_LABEL[p.method] : "Payment"}</b>{p && <em>{etb(p.amount)}</em>}<ChevronRight size={18} aria-hidden="true" /></summary>
        {p ? <dl className="co-facts">
          <div><dt>Status</dt><dd><StatusPill status={p.status} /></dd></div>
          <div><dt>Reference</dt><dd className="mono">{p.reference} <Copy1 text={p.reference} label="payment reference" /></dd></div>
          {p.customer_txn_ref && <div><dt>Your reference</dt><dd className="mono">{p.customer_txn_ref}</dd></div>}
          {p.paid_at && <div><dt>Paid on</dt><dd>{when(p.paid_at)}</dd></div>}
        </dl> : <p className="co-note">No payment is recorded for this order yet.</p>}
        {order.payments.length > 1 && (
          <details className="co-hist"><summary>Earlier attempts ({order.payments.length - 1})</summary>
            {order.payments.slice(1).map(x => <p key={x.reference}><span className="mono">{x.reference}</span> · {METHOD_LABEL[x.method]} · {etb(x.amount)} · <StatusPill status={x.status} /></p>)}
          </details>)}
      </details>

      <details className="co-card co-fold">
        <summary><span className="co-ic"><Truck size={18} /></span><b>{order.items.length} {order.items.length === 1 ? "item" : "items"}</b><em>{etb(order.total)}</em><ChevronRight size={18} aria-hidden="true" /></summary>
        {order.items.map(i => <div className="co-rline" key={i.name}><span>{i.name} <small>× {i.quantity} {i.unit}</small></span><b>{etb(i.line_total)}</b></div>)}
        <div className="co-rline"><span>Delivery</span><b>{Number(order.delivery_fee) > 0 ? etb(order.delivery_fee) : "Free"}</b></div>
        <div className="co-rline sum"><span>Total</span><b>{etb(order.total)}</b></div>
        <p className="co-note"><Truck size={15} /> {order.delivery_location} · <b>{order.delivery_status ? order.delivery_status.replace(/_/g, " ") : order.status === "cancelled" ? "cancelled" : "not dispatched yet"}</b></p>
      </details>

      {tracked && <SupplierProgress t={tracked} />}
      {split && tracked && <SplitDrops t={tracked} />}
      {courier && order.status !== "cancelled" && <CourierCard c={courier} />}
      {!split && !courier && order.status !== "cancelled" && <OrderCode number={order.order_number} phone={phone} deliveryStatus={order.delivery_status} />}
      {!split && !courier && order.delivery_status && phone && <DriverTracker number={order.order_number} phone={phone} />}

      {p?.status === "paid" && <button type="button" className="btn outline co-print" onClick={() => window.print()}><Printer size={16} /> Download receipt</button>}
      {p?.status === "paid" && <Receipt order={order} />}
      <p className="co-note">Questions? Quote your order number <b>{order.order_number}</b>. <Link to="/">Continue shopping</Link></p>
    </CoShell>
  );
}

/** Pay → Confirm → Deliver, so the customer always sees where the order is. */
const COURIER_STEPS: Record<string, string> = { to_hand_over: "We are collecting your order from the supplier.", collected: "Your order is ready and will be handed to the courier.", handed_over: "Handed to the courier company.", in_transit: "On its way to your city.", delivered: "Delivered." };
/** Courier delivery: who has the parcel and the number to follow it with. */
function CourierCard({ c }: { c: NonNullable<OrderCourier> }) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="co-card co-courier-card" aria-label="Courier delivery">
      <h2><Truck size={18} aria-hidden="true" /> {c.kind === "bus" ? "Sent by bus / transport" : "Courier delivery"}</h2>
      <p>{COURIER_STEPS[c.status ?? "to_hand_over"]}</p>
      {c.courier && <p className="co-note">{c.kind === "bus" ? "Transport company" : "Courier"}: <b>{c.courier}</b>{c.courierPhone ? <> · <a href={`tel:${c.courierPhone.replace(/[^\d+]/g, "")}`}>{c.courierPhone}</a></> : null}</p>}
      {c.tracking && <button type="button" className="btn outline" onClick={() => { void navigator.clipboard?.writeText(c.tracking ?? "").then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }).catch(() => undefined); }}><Hash size={15} /> Tracking number {c.tracking} {copied ? "· copied" : <Copy size={14} />}</button>}
    </section>
  );
}

function Steps({ payment, delivery }: { payment: NonNullable<OrderView["payment"]>; delivery: string | null }) {
  const at = delivery === "in_transit" || delivery === "delivered" || payment.status === "paid" ? 2 : ["submitted", "processing"].includes(payment.status) ? 1 : 0;
  const icons = [<Wallet key="a" size={16} />, <BadgeCheck key="b" size={16} />, <Truck key="c" size={16} />];
  const names = ["Pay", "Confirm", "Deliver"];
  return (
    <div className="co-card co-steps" role="img" aria-label={`Step ${at + 1} of 3: ${names[at]}`}>
      <div className="co-stl">{icons.map((ic, i) => <span key={i} style={{ display: "contents" }}><span className={`co-dot${i <= at ? " on" : ""}`}>{ic}</span>{i < 2 && <span className={`co-ln${i < at ? " on" : ""}`} />}</span>)}</div>
      <div className="co-stn">{names.map(n => <span key={n}>{n}</span>)}</div>
    </div>
  );
}

function BankCard({ order }: { order: OrderView }) {
  const b = order.payment!.bank!;
  const pay = order.payment!;
  const rows: { icon: ReactNode; k: string; v: string; copy?: string; big?: boolean; sub?: string }[] = [
    { icon: <Landmark size={20} />, k: "Pay to", v: b.bank_name, sub: b.account_name },
    { icon: <Hash size={20} />, k: "Account", v: b.account_number, copy: b.account_number },
    { icon: <Wallet size={20} />, k: "Amount", v: etb(pay.amount), copy: String(pay.amount), big: true },
    { icon: <StickyNote size={20} />, k: "Payment note", v: pay.reference, copy: pay.reference },
  ];
  return (
    <section className="co-card co-bank" aria-label="Send the payment">
      {rows.map(r => (
        <div className="co-kv" key={r.k}>
          <span className="co-ic">{r.icon}</span>
          <div><small>{r.k}</small><b className={r.big ? "big" : undefined}>{r.v}</b>{r.sub && <small>{r.sub}</small>}</div>
          {r.copy && <Copy1 text={r.copy} label={r.k} />}
        </div>
      ))}
      {b.note && <p className="co-note">{b.note}</p>}
    </section>
  );
}

function ProofForm({ order, phone, onDone }: { order: OrderView; phone: string; onDone: (o: OrderView) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (busy) return;
    const txn = String(new FormData(e.currentTarget).get("txn") ?? "").trim();
    setBusy(true); setError("");
    try {
      if (!file) throw new Error("Attach your payment receipt (photo, screenshot or PDF).");
      const stored = await uploadProof(file, order.order_number, phone);
      onDone(await submitProof(order.order_number, phone, txn, stored));
    } catch (err) { setError(err instanceof Error ? err.message : "Could not send your details."); }
    setBusy(false);
  };
  return (
    <section className="co-card" aria-label="Send payment details">
      <form className="co-proof" onSubmit={submit}>
        <label className={`co-drop${file ? " has" : ""}`}>
          <FileUp size={24} aria-hidden="true" />
          <span>{file ? file.name : "Receipt"}</span>
          {file && <em>{(file.size / 1048576).toFixed(1)} MB</em>}
          <input type="file" aria-label="Payment receipt (photo, screenshot or PDF)" accept="image/*,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} />
        </label>
        <input className="co-ref" name="txn" aria-label="Transaction reference (optional)" maxLength={40} autoComplete="off" placeholder="Reference (optional)" />
        {error && <p className="co-err" role="alert">{error}</p>}
        <button className="btn green" type="submit" disabled={busy}>{busy ? "Sending…" : "Send payment"}</button>
      </form>
    </section>
  );
}

/** Printed only: the page's print stylesheet hides everything else. */
function Receipt({ order }: { order: OrderView }) {
  const p = order.payment!;
  return (
    <section className="co-receipt" aria-hidden="true">
      <h2>Ashawa Online — Payment receipt</h2>
      <p>Order {order.order_number} · {order.customer_name}</p>
      <table><tbody>
        {order.items.map(i => <tr key={i.name}><td>{i.name} × {i.quantity} {i.unit}</td><td>{etb(i.line_total)}</td></tr>)}
        <tr><td>Delivery</td><td>{Number(order.delivery_fee) > 0 ? etb(order.delivery_fee) : "Free"}</td></tr>
        <tr><th>Total paid</th><th>{etb(p.amount)}</th></tr>
      </tbody></table>
      <p>Method: {METHOD_LABEL[p.method]}<br />Payment reference: {p.reference}{p.customer_txn_ref ? <><br />Transfer reference: {p.customer_txn_ref}</> : null}<br />Paid on: {when(p.paid_at)}</p>
    </section>
  );
}
