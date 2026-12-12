import { useEffect, useState } from "react";
import { CheckCheck, Clock, Copy, Globe, Headset, Inbox, Lock, MessageSquare, Package, Phone, Plus, Search, UserCheck } from "lucide-react";
import { PageHeading, SummaryStrip } from "../../components/ui";
import { StatusChip, type Tone } from "../Records";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ErrorNote, Form, Modal, callRpc, dateOf, label, useAction, useLoad } from "../suite";

type Ticket = { id: string; ref: string; customer_name: string; phone: string | null; email: string | null; subject: string; category: string; priority: string; status: string; order_id: string | null; assigned_to: string | null; customer_id?: string | null; created_at: string; updated_at: string };
type Msg = { id: string; kind: string; body: string; author_id: string | null; created_at: string };
const ST: Record<string, Tone> = { open: "warn", pending: "info", resolved: "good", closed: "muted" };
const PR: Record<string, Tone> = { low: "muted", normal: "info", high: "warn", urgent: "bad" };
const QUICK = ["Thanks, we are checking now.", "Please send your phone number.", "This is fixed. Anything else?"];
const RANK: Record<string, number> = { urgent: 0, high: 1, normal: 2, low: 3 };
const waitText = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "just now";
  if (m < 60) return `${m} min`;
  if (m < 1440) return `${Math.floor(m / 60)} h`;
  return `${Math.floor(m / 1440)} d`;
};
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join("").toUpperCase() || "?";
function useWide() {
  const q = "(min-width:1101px)";
  const [w, setW] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setW(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return w;
}

export default function Support() {
  const { can, search, profile } = useAdmin();
  const wide = useWide();
  const [showDone, setShowDone] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [modal, setModal] = useState(false);
  const list = useLoad(async () => {
    const { data, error } = await requireSupabase().from("support_tickets").select("*").order("updated_at", { ascending: false }).limit(300);
    if (error) throw error;
    return (data ?? []) as Ticket[];
  }, []);
  // New customer requests and replies arrive from the website, so the list refreshes by itself.
  const reloadList = list.reload;
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) reloadList(); }, 30000);
    return () => window.clearInterval(id);
  }, [reloadList]);
  const rows = list.data ?? [];
  const web = rows.filter(r => r.customer_id && r.status === "open").length;
  const n = (st: string) => rows.filter(r => r.status === st).length;
  const s = search.toLowerCase();
  const match = (r: Ticket) => `${r.ref} ${r.customer_name} ${r.subject}`.toLowerCase().includes(s);
  const waiting = rows.filter(r => r.status === "open" && match(r)).sort((a, b) => RANK[a.priority] - RANK[b.priority] || new Date(a.updated_at).getTime() - new Date(b.updated_at).getTime());
  const answered = rows.filter(r => r.status === "pending" && match(r));
  const done = rows.filter(r => ["resolved", "closed"].includes(r.status) && match(r));
  const edit = can("support.manage");
  const oldest = rows.filter(r => r.status === "open").map(r => r.updated_at).sort()[0];
  const current = rows.find(r => r.id === sel) ?? null;
  const pick = (t: Ticket) => { setSel(t.id); setModalOpen(true); };
  const row = (t: Ticket) => (
    <button key={t.id} type="button" className={`sq-row${sel === t.id ? " sel" : ""}`} onClick={() => pick(t)}>
      <span className={`sq-av ${t.priority}`}>{initials(t.customer_name)}</span>
      <span className="sq-t"><b>{t.subject} · {t.ref}</b><small>{t.customer_name} · {t.customer_id ? "Website · " : ""}{label(t.priority)}</small></span>
      <span className={`sq-tag ${t.status === "open" ? (t.priority === "urgent" ? "r" : "") : t.status === "pending" ? "" : "g"}`}>{t.status === "open" ? <><Clock size={12} /> {waitText(t.updated_at)}</> : t.status === "pending" ? "Answered" : label(t.status)}</span>
    </button>
  );

  return (
    <>
      <PageHeading title="Customer Support" sub={web ? `${web} new from the website. Reply to the longest-waiting customers first.` : "Reply to the longest-waiting customers first."} action={edit ? <button className="btn green" onClick={() => setModal(true)}><Plus size={16} /> New ticket</button> : undefined} />
      <ErrorNote text={list.error} />
      <SummaryStrip items={[
        { icon: <Inbox />, tone: "red", value: n("open"), label: "Open" },
        { icon: <MessageSquare />, tone: "blue", value: n("pending"), label: "Answered" },
        { icon: <Clock />, tone: "gold", value: oldest ? waitText(oldest) : "—", label: "Longest wait" },
        { icon: <CheckCheck />, tone: "mint", value: n("resolved") + n("closed"), label: "Resolved" },
      ]} />
      <div className="sq-grid">
        <div className="sq-card">
          <h3><span>Reply first</span><span className={`sq-tag ${waiting.length ? "r" : "g"}`}>{waiting.length} waiting</span></h3>
          {list.loading && <p className="su-muted">Loading…</p>}
          {!list.loading && !waiting.length && <p className="su-muted"><CheckCheck size={15} /> Nobody is waiting for a reply.</p>}
          {waiting.map(row)}
          <h3 className="sq-sub"><span>Answered, waiting for customer</span><span className="sq-tag">{answered.length}</span></h3>
          {!answered.length && !list.loading && <p className="su-muted">None right now.</p>}
          {answered.map(row)}
          <button type="button" className="sq-more" onClick={() => setShowDone(v => !v)}>{showDone ? "Hide resolved" : `Show resolved (${done.length})`}</button>
          {showDone && done.map(row)}
        </div>
        {wide && (current ? <TicketPanel key={current.id} t={current} uid={profile.id} canEdit={edit} onChanged={() => list.reload()} split /> : <div className="sq-card sq-empty" style={{ gridColumn: "span 2" }}><Search size={26} /><span>Pick a ticket to read and reply.</span></div>)}
      </div>
      {modal && <NewTicket uid={profile.id} onClose={() => setModal(false)} onDone={() => { setModal(false); list.reload(); }} />}
      {!wide && modalOpen && current && <Modal title={current.subject} kicker={`${current.ref} · ${label(current.category)}`.toUpperCase()} onClose={() => { setModalOpen(false); list.reload(); }}><TicketPanel t={current} uid={profile.id} canEdit={edit} onChanged={() => list.reload()} bare /></Modal>}
    </>
  );
}

function NewTicket({ uid, onClose, onDone }: { uid: string; onClose: () => void; onDone: () => void }) {
  const { orders } = useAdmin();
  const { busy, run } = useAction();
  const [f, setF] = useState({ customer_name: "", phone: "", subject: "", category: "other", priority: "normal", order_id: "", body: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async () => {
    const ok = await run(async () => {
      const sb = requireSupabase();
      const { data, error } = await sb.from("support_tickets").insert({ customer_name: f.customer_name.trim(), phone: f.phone.trim() || null, subject: f.subject.trim(), category: f.category, priority: f.priority, order_id: f.order_id || null, created_by: uid }).select("id").single();
      if (error) throw error;
      if (f.body.trim()) { const m = await sb.from("support_messages").insert({ ticket_id: data.id, kind: "customer", body: f.body.trim(), author_id: uid }); if (m.error) throw m.error; }
    }, "Ticket created.");
    if (ok) onDone();
  };
  return (
    <Modal title="New support ticket" kicker="CUSTOMER SUPPORT" onClose={onClose}>
      <Form onSubmit={() => void submit()} busy={busy} submit="Create ticket">
        <div className="two"><label>Customer name<input required minLength={2} maxLength={80} value={f.customer_name} onChange={set("customer_name")} /></label><label>Phone<input maxLength={40} value={f.phone} onChange={set("phone")} /></label></div>
        <label>Subject<input required minLength={3} maxLength={140} value={f.subject} onChange={set("subject")} /></label>
        <div className="two">
          <label>Topic<select value={f.category} onChange={set("category")}>{["order", "payment", "delivery", "product", "account", "other"].map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Priority<select value={f.priority} onChange={set("priority")}>{["low", "normal", "high", "urgent"].map(x => <option key={x} value={x}>{label(x)}</option>)}</select></label>
        </div>
        <label>Related order (optional)<select value={f.order_id} onChange={set("order_id")}><option value="">None</option>{orders.map(o => <option key={o.id} value={o.id}>{o.order_number} · {o.customer_name}</option>)}</select></label>
        <label>What the customer said<textarea maxLength={2000} value={f.body} onChange={set("body")} /></label>
      </Form>
    </Modal>
  );
}

function TicketPanel({ t, uid, canEdit, onChanged, bare, split }: { t: Ticket; uid: string; canEdit: boolean; onChanged: () => void; bare?: boolean; split?: boolean }) {
  const { staff, orders, notify } = useAdmin();
  const { busy, run } = useAction();
  const [status, setStatus] = useState(t.status);
  const [assignee, setAssignee] = useState(t.assigned_to ?? "");
  const [body, setBody] = useState("");
  const [note, setNote] = useState(false);
  const thread = useLoad(async () => {
    const { data, error } = await requireSupabase().from("support_messages").select("*").eq("ticket_id", t.id).order("created_at");
    if (error) throw error;
    return (data ?? []) as Msg[];
  }, [t.id]);
  useEffect(() => { setStatus(t.status); }, [t.status]);
  const reloadThread = thread.reload;
  useEffect(() => {
    const id = window.setInterval(() => { if (!document.hidden) reloadThread(); }, 15000);
    return () => window.clearInterval(id);
  }, [reloadThread]);
  const order = t.order_id ? orders.find(o => o.id === t.order_id) : undefined;
  const who = (id: string | null) => staff.find(x => x.id === id)?.full_name || "Staff";
  const send = async () => {
    const ok = await run(async () => { const { error } = await requireSupabase().from("support_messages").insert({ ticket_id: t.id, kind: note ? "note" : "reply", body: body.trim(), author_id: uid }); if (error) throw error; }, note ? "Note saved." : "Reply saved.");
    if (ok) { setBody(""); thread.reload(); if (!note && t.status === "open") setStatus("pending"); onChanged(); }
  };
  const save = () => void run(async () => { const { error } = await requireSupabase().from("support_tickets").update({ status, assigned_to: assignee || null }).eq("id", t.id); if (error) throw error; onChanged(); }, "Ticket updated.");
  const copy = () => { try { void navigator.clipboard.writeText(t.phone ?? ""); notify("Phone copied."); } catch { notify("Could not copy."); } };
  const details = (
    <>
      <div className="sq-lbl">Customer</div>
      <div className="sq-who">
        <span className="sq-av big">{initials(t.customer_name)}</span>
        <span className="sq-t"><b>{t.customer_name}</b><small>{t.email ?? "No email"} · opened {dateOf(t.created_at)}</small></span>
      </div>
      {t.customer_id && <p className="su-muted sq-web"><Globe size={14} /> Sent from the website Help page. Your replies appear there and the customer is notified.</p>}
      {t.phone && <div className="su-row"><a className="btn outline" href={`tel:${t.phone}`} aria-label="Call customer"><Phone size={15} /> {t.phone}</a><button type="button" className="btn outline" onClick={copy} aria-label="Copy phone"><Copy size={15} /></button></div>}
      {order && <><div className="sq-lbl">Order</div><div className="sq-order"><Package size={16} /><span className="sq-t"><b>{order.order_number}</b><small>{label(order.status)}</small></span></div></>}
      {canEdit && <>
        <div className="sq-lbl">Ticket</div>
        <select aria-label="Ticket status" value={status} onChange={e => setStatus(e.target.value)} className="status-select info">{["open", "pending", "resolved", "closed"].map(x => <option key={x} value={x}>{label(x)}</option>)}</select>
        <select aria-label="Assigned to" value={assignee} onChange={e => setAssignee(e.target.value)} className="status-select info"><option value="">Unassigned</option>{staff.filter(x => x.active && x.role !== "supplier").map(x => <option key={x.id} value={x.id}>{x.full_name || x.email}</option>)}</select>
        <div className="su-row"><button type="button" className="btn outline" onClick={() => setAssignee(uid)} aria-label="Assign to me"><UserCheck size={15} /> Assign to me</button><button className="btn green" disabled={busy} onClick={save}><Headset size={15} /> Save</button></div>
      </>}
    </>
  );
  const convo = (
    <>
      <ErrorNote text={thread.error} />
      <div className="su-thread sq-thread">
        {(thread.data ?? []).map(m => <div key={m.id} className={`su-msg${m.kind === "note" ? " note" : ""}${m.kind === "reply" ? " mine" : ""}`}><small>{m.kind === "customer" ? t.customer_name : who(m.author_id)}{m.kind === "note" ? " · internal note" : ""} · {dateOf(m.created_at)}</small>{m.body}</div>)}
        {!thread.loading && !(thread.data ?? []).length && <p className="su-muted">No messages yet.</p>}
      </div>
      {canEdit && <>
        <div className="sq-chips">{QUICK.map(q => <button key={q} type="button" className="sq-chip" onClick={() => setBody(b => (b ? `${b} ${q}` : q))}>{q}</button>)}</div>
        <Form onSubmit={() => void send()} busy={busy} submit={note ? "Add note" : "Send reply"}>
          <textarea aria-label={note ? "Internal note" : "Reply"} placeholder={note ? "Internal note (the customer does not see it)" : t.customer_id ? "Write a reply (the customer sees it in their Help page)…" : "Write a reply…"} required maxLength={2000} value={body} onChange={e => setBody(e.target.value)} />
          <label className="su-check" style={{ fontWeight: 500 }}><input type="checkbox" checked={note} onChange={e => setNote(e.target.checked)} /><Lock size={15} />Save as internal note</label>
        </Form>
      </>}
    </>
  );
  const head = <h3><span>{t.subject} · {t.ref}</span><span className={`sq-tag ${t.priority === "urgent" ? "r" : ""}`}>{label(t.priority)}</span></h3>;
  if (split) return <><div className="sq-card sq-convo">{head}{convo}</div><div className="sq-card sq-side">{details}</div></>;
  return <div className="sq-pane">{!bare && head}{details}{convo}</div>;
}
