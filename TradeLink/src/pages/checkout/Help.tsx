import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, ChevronRight, CircleHelp, CreditCard, Headset, MessageSquarePlus, Package, Phone, Send, ShoppingBag, Truck, UserRound } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { useContact } from "../../lib/contact";
import { myOrders, type OrderView } from "../../lib/checkout";
import { requireSupabase } from "../../lib/supabase";
import { CoShell, when } from "./parts";
import "./help.css";

type Topic = "order" | "payment" | "delivery" | "product" | "account" | "other";
const TOPICS: { key: Topic; label: string; icon: typeof Package; ask: string }[] = [
  { key: "order", label: "Order", icon: Package, ask: "What is wrong with your order?" },
  { key: "payment", label: "Payment", icon: CreditCard, ask: "What happened with your payment?" },
  { key: "delivery", label: "Delivery", icon: Truck, ask: "What is the problem with the delivery?" },
  { key: "product", label: "Product", icon: ShoppingBag, ask: "Which product, and what is the problem?" },
  { key: "account", label: "Account", icon: UserRound, ask: "What do you need help with on your account?" },
  { key: "other", label: "Other", icon: CircleHelp, ask: "Tell us how we can help." },
];
type Ticket = { id: string; ref: string; subject: string; category: Topic; status: "open" | "pending" | "resolved" | "closed"; updated_at: string; order_number: string | null; last_body: string | null; last_kind: "reply" | "customer" | null; unread: boolean };
type Msg = { id: string; kind: "reply" | "customer"; body: string; created_at: string };
type Thread = { ticket: { id: string; ref: string; subject: string; category: Topic; status: Ticket["status"]; order_number: string | null }; messages: Msg[] };

const statusLabel = (t: Pick<Ticket, "status" | "last_kind">) => t.status === "closed" ? "Closed" : t.status === "resolved" ? "Solved" : t.last_kind === "reply" ? "Answered" : "Waiting";
const msg = (e: unknown, fallback: string) => e instanceof Error && e.message ? e.message : fallback;

export default function Help() {
  const { session, loading } = useAuth();
  const contact = useContact();
  const [params, setParams] = useSearchParams();
  const open = params.get("t");
  const [topic, setTopic] = useState<Topic | null>(params.get("order") ? "order" : null);
  const [orders, setOrders] = useState<OrderView[]>([]);
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [error, setError] = useState("");
  const preOrder = params.get("order") ?? "";

  const loadTickets = useCallback(async () => {
    try {
      const { data, error: e } = await requireSupabase().rpc("support_my_tickets");
      if (e) throw e;
      setTickets((data as Ticket[]) ?? []); setError("");
    } catch (e) { setTickets([]); setError(msg(e, "We could not load your conversations.")); }
  }, []);
  useEffect(() => {
    if (!session) return;
    void loadTickets();
    myOrders().then(setOrders).catch(() => setOrders([]));
  }, [session, loadTickets]);

  if (loading) return <CoShell back={{ to: "/", label: "Back to shop" }}><p className="co-note">Loading…</p></CoShell>;
  if (!session) {
    return (
      <CoShell back={{ to: "/", label: "Back to shop" }}>
        <div className="co-card hc-gate">
          <Headset size={34} aria-hidden="true" />
          <h1>Help</h1>
          <p className="co-note">Sign in to write to us and follow your answers.</p>
          <Link className="btn green" to="/account">Sign in</Link>
          {contact.phone && <a className="btn outline" href={`tel:${contact.phone}`}><Phone size={16} /> Call {contact.phone}</a>}
        </div>
      </CoShell>);
  }

  const goHome = () => { setTopic(null); setParams({}); void loadTickets(); };
  const openThread = (id: string) => { setTopic(null); setParams({ t: id }); };

  return (
    <CoShell back={{ to: "/account", label: "My orders" }}>
      {open ? <ThreadView id={open} onBack={goHome} />
        : topic ? <Compose topic={topic} orders={orders} pre={preOrder} onBack={goHome} onSent={openThread} />
        : (
          <div className="hc">
            <h1 className="co-h1">What do you need help with?</h1>
            <div className="hc-tiles">
              {TOPICS.map(t => <button key={t.key} type="button" className="hc-tile" onClick={() => setTopic(t.key)}><span className="hc-ic"><t.icon size={22} aria-hidden="true" /></span>{t.label}</button>)}
            </div>
            {orders[0] && (
              <section className="co-card hc-card" aria-label="Your latest order">
                <h2>Your latest order</h2>
                <button type="button" className="hc-order" onClick={() => { setParams({ order: orders[0].order_number }); setTopic("order"); }}>
                  <span className="hc-ic"><Package size={20} aria-hidden="true" /></span>
                  <span className="hc-grow"><b className="mono">{orders[0].order_number}</b><small>{orders[0].delivery_status ? orders[0].delivery_status.replace(/_/g, " ") : orders[0].status}</small></span>
                  <span className="hc-pick">Ask about it</span>
                </button>
              </section>)}
            {contact.phone && (
              <a className="co-card hc-card hc-call" href={`tel:${contact.phone}`}>
                <span className="hc-ic green"><Phone size={20} aria-hidden="true" /></span>
                <span className="hc-grow"><b>Call us</b><small>{contact.hours || contact.phone}</small></span>
                <ChevronRight size={18} aria-hidden="true" />
              </a>)}
            <h2 className="co-sech">My conversations</h2>
            {error && <p className="co-err" role="alert">{error}</p>}
            {tickets && !tickets.length && !error && <p className="co-note">Nothing yet. Pick a topic above and write to us.</p>}
            <div className="hc-list">
              {(tickets ?? []).map(t => (
                <button key={t.id} type="button" className="hc-row" onClick={() => openThread(t.id)}>
                  <span className="hc-ic"><MessageSquarePlus size={20} aria-hidden="true" /></span>
                  <span className="hc-grow"><b>{t.subject}</b><small>{t.last_kind === "reply" ? "Support: " : "You: "}{t.last_body}</small></span>
                  {t.unread && <i className="hc-dot" aria-label="New reply" />}
                  <span className={`hc-chip ${t.last_kind === "reply" && t.status !== "closed" ? "ok" : ""}`}>{statusLabel(t)}</span>
                </button>))}
            </div>
          </div>)}
    </CoShell>
  );
}

function Compose({ topic, orders, pre, onBack, onSent }: { topic: Topic; orders: OrderView[]; pre: string; onBack: () => void; onSent: (id: string) => void }) {
  const t = TOPICS.find(x => x.key === topic)!;
  const [order, setOrder] = useState(pre);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || body.trim().length < 2) return;
    setBusy(true); setError("");
    try {
      const { data, error: err } = await requireSupabase().rpc("support_open_ticket", { p_category: topic, p_subject: `${t.label}: ${body.trim().slice(0, 50)}`, p_body: body.trim(), p_order_number: order || null });
      if (err) throw err;
      onSent((data as { id: string }).id);
    } catch (e2) { setError(msg(e2, "We could not send that. Check your connection and try again.")); setBusy(false); }
  };
  return (
    <form className="hc" onSubmit={submit}>
      <button type="button" className="hc-back" onClick={onBack}>← Help</button>
      <h1 className="co-h1"><span className="hc-ic big"><t.icon size={24} aria-hidden="true" /></span> {t.label}</h1>
      {orders.length > 0 && (
        <div className="hc-orders" role="radiogroup" aria-label="About which order">
          <button type="button" role="radio" aria-checked={!order} className={!order ? "on" : ""} onClick={() => setOrder("")}>No order</button>
          {orders.slice(0, 6).map(o => <button key={o.order_number} type="button" role="radio" aria-checked={order === o.order_number} className={`mono ${order === o.order_number ? "on" : ""}`} onClick={() => setOrder(o.order_number)}>{o.order_number}<small>{when(o.created_at)}</small></button>)}
        </div>)}
      <label className="hc-field">{t.ask}
        <textarea value={body} onChange={e => setBody(e.target.value)} rows={6} maxLength={2000} required minLength={2} autoFocus />
      </label>
      {error && <p className="co-err" role="alert">{error}</p>}
      <button className="btn green" type="submit" disabled={busy || body.trim().length < 2}><Send size={16} /> {busy ? "Sending…" : "Send"}</button>
    </form>
  );
}

function ThreadView({ id, onBack }: { id: string; onBack: () => void }) {
  const [data, setData] = useState<Thread | null>(null);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    try {
      const { data: d, error: e } = await requireSupabase().rpc("support_ticket_thread", { p_ticket: id });
      if (e) throw e;
      setData(d as Thread); setError("");
    } catch (e) { setError(msg(e, "We could not load this conversation.")); }
  }, [id]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (!document.hidden) void load(); }, 20000);
    return () => window.clearInterval(t);
  }, [load]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [data?.messages.length]);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const b = text.trim(); if (!b || busy) return;
    setBusy(true); setError("");
    try {
      const { error: err } = await requireSupabase().rpc("support_customer_reply", { p_ticket: id, p_body: b });
      if (err) throw err;
      setText(""); await load();
    } catch (e2) { setError(msg(e2, "We could not send that. Try again.")); }
    setBusy(false);
  };
  const answered = !!data?.messages.some(m => m.kind === "reply");
  const seen = answered || (!!data && data.ticket.status !== "open");
  const closed = data?.ticket.status === "closed";
  return (
    <div className="hc">
      <button type="button" className="hc-back" onClick={onBack}>← Help</button>
      {error && <p className="co-err" role="alert">{error}</p>}
      {!data && !error && <p className="co-note">Loading…</p>}
      {data && (
        <>
          <section className="co-card hc-card">
            <h1 className="hc-title">{data.ticket.subject}</h1>
            <div className="hc-steps" aria-label="Progress">
              <span className="on"><i><Check size={12} /></i>Sent</span><u className={seen ? "on" : ""} />
              <span className={seen ? "on" : ""}><i>{seen ? <Check size={12} /> : 2}</i>Seen</span><u className={answered ? "on" : ""} />
              <span className={answered ? "on" : ""}><i>{answered ? <Check size={12} /> : 3}</i>Answered</span>
            </div>
            <small className="mono hc-ref">{data.ticket.ref}{data.ticket.order_number ? ` · ${data.ticket.order_number}` : ""}</small>
          </section>
          <div className="hc-chat">
            {data.messages.map(m => <div key={m.id} className={`hc-b ${m.kind === "customer" ? "me" : "th"}`}>{m.body}<small>{m.kind === "customer" ? "You" : "Support"} · {when(m.created_at)}</small></div>)}
            <div ref={end} />
          </div>
          {closed ? <p className="co-note">This conversation is closed. <button type="button" className="hc-link" onClick={onBack}>Start a new request</button></p> : (
            <form className="hc-compose" onSubmit={send}>
              <input value={text} onChange={e => setText(e.target.value)} placeholder="Add a message…" maxLength={2000} aria-label="Add a message" />
              <button type="submit" disabled={busy || !text.trim()} aria-label="Send"><Send size={18} /></button>
            </form>)}
        </>)}
    </div>
  );
}
