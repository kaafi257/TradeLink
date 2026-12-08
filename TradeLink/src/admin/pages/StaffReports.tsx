import { useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, CheckCheck, FileText, Inbox, Lock, Send } from "lucide-react";
import { PageHeading } from "../../components/ui";
import { ErrorNote, Form, Modal, Tabs, callRpc, dateOf, useAction, useLoad } from "../suite";

type Item = { id: string; ref: string; kind: string; title: string; status: string; created_at: string; updated_at: string; person: string; replies: number };
type Thread = { id: string; ref: string; kind: string; title: string; body: string; status: string; created_at: string; from: string; to: string; mine: boolean; can_manage: boolean; messages: { id: number; body: string; created_at: string; name: string; mine: boolean }[] };

const KINDS = [
  { id: "daily", label: "Daily report", icon: FileText },
  { id: "problem", label: "Problem", icon: AlertTriangle },
  { id: "request", label: "Request", icon: CalendarDays },
  { id: "complaint", label: "Complaint", icon: Lock },
] as const;
const KIND_LABEL: Record<string, string> = { daily: "Daily report", problem: "Problem", request: "Request", complaint: "Complaint" };
const STATUS_LABEL: Record<string, string> = { new: "New", seen: "Seen", answered: "Answered", done: "Done" };
const STATUS_CLASS: Record<string, string> = { new: "r", seen: "", answered: "", done: "g" };
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]).join("").toUpperCase() || "?";
const missing = (e: string) => (e && e.toLowerCase().includes("function") ? `${e} Ask the owner to run the 0072 database update.` : e);

function useWide() {
  const q = "(min-width:1101px)";
  const [w, setW] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setW(m.matches); f(); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return w;
}

/** Staff reports: employees send reports to the right person, and that person reads and answers them. The database decides who may see what. */
export default function StaffReports() {
  const wide = useWide();
  const [tab, setTab] = useState<"mine" | "inbox">("mine");
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>("all");
  const mine = useLoad(() => callRpc<Item[]>("report_mine"));
  const inbox = useLoad(() => callRpc<Item[]>("report_inbox"));
  const refresh = () => { mine.reload(); inbox.reload(); };
  const inboxRows = (inbox.data ?? []).filter(r => filter === "all" || (filter === "new" ? r.status === "new" : r.kind === filter));
  const newCount = (inbox.data ?? []).filter(r => r.status === "new").length;

  const row = (r: Item, who: string) => (
    <button key={r.id} type="button" className={`sq-row${open === r.id ? " sel" : ""}`} onClick={() => setOpen(r.id)}>
      <span className="sq-av">{initials(who)}</span>
      <span className="sq-t"><b>{r.title}</b><small>{KIND_LABEL[r.kind]} · {who} · {dateOf(r.created_at)}{r.replies ? ` · ${r.replies} repl${r.replies === 1 ? "y" : "ies"}` : ""}</small></span>
      <span className={`sq-tag ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span>
    </button>
  );

  return (
    <>
      <PageHeading title="Reports" sub="Send a report to the right person, and read the reports from your team." />
      <Tabs label="Report views" value={tab} onChange={t => { setTab(t); setOpen(null); }} tabs={[
        { id: "mine", label: "My reports", icon: <FileText />, count: (mine.data ?? []).length },
        { id: "inbox", label: "Team inbox", icon: <Inbox />, count: newCount },
      ]} />
      <ErrorNote text={missing(tab === "mine" ? mine.error : inbox.error)} />

      {tab === "mine" && (
        <div className="sr-grid">
          <Compose onSent={refresh} />
          <div className="sq-card">
            <h3><span>My reports</span><span className="sq-tag">{(mine.data ?? []).length}</span></h3>
            {mine.loading && <p className="su-muted">Loading…</p>}
            {!mine.loading && !(mine.data ?? []).length && <p className="su-muted">You have not sent a report yet.</p>}
            {(mine.data ?? []).map(r => row(r, r.person))}
          </div>
        </div>
      )}

      {tab === "inbox" && (
        <div className="sr-grid inbox">
          <div className="sq-card">
            <div className="sq-chips">
              {[["all", "All"], ["new", `New ${newCount}`], ["problem", "Problems"], ["request", "Requests"], ["daily", "Daily"], ["complaint", "Complaints"]].map(([id, text]) => (
                <button key={id} type="button" className={`sq-chip${filter === id ? " on" : ""}`} onClick={() => setFilter(id)}>{text}</button>))}
            </div>
            {inbox.loading && <p className="su-muted">Loading…</p>}
            {!inbox.loading && !inboxRows.length && <p className="su-muted"><CheckCheck size={15} /> No reports here.</p>}
            {inboxRows.map(r => row(r, r.person))}
          </div>
          {wide && (open ? <div className="sq-card sr-detail"><ThreadView key={open} id={open} onChanged={refresh} /></div> : <div className="sq-card sq-empty"><Inbox size={26} /><span>Pick a report to read and reply.</span></div>)}
        </div>
      )}

      {open && (tab === "mine" || !wide) && <Modal title="Report" kicker="STAFF REPORT" onClose={() => { setOpen(null); refresh(); }}><ThreadView key={open} id={open} onChanged={refresh} /></Modal>}
    </>
  );
}

function Compose({ onSent }: { onSent: () => void }) {
  const { busy, run } = useAction();
  const [kind, setKind] = useState<string>("daily");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const to = useLoad(() => callRpc<{ to: string; manager: boolean }>("report_target_preview", { p_kind: kind }), [kind]);
  const send = async () => {
    const ok = await run(() => callRpc("report_send", { p_kind: kind, p_title: title, p_body: body }), "Report sent.");
    if (ok) { setTitle(""); setBody(""); onSent(); }
  };
  return (
    <div className="sq-card">
      <h3><span>What do you want to send?</span></h3>
      <div className="sr-tiles">
        {KINDS.map(k => (
          <button key={k.id} type="button" className={`sr-tile${kind === k.id ? " on" : ""}`} onClick={() => setKind(k.id)} aria-pressed={kind === k.id}>
            <i><k.icon size={20} /></i><b>{k.label}</b>
          </button>))}
      </div>
      <p className="sr-to">Goes to <b>{to.data ? to.data.to : "…"}</b>{kind === "complaint" ? " only. Your manager will not see it." : to.data && !to.data.manager ? ". You have no manager set." : "."}</p>
      <Form onSubmit={() => void send()} busy={busy} submit="Send report">
        <label>Title<input required minLength={3} maxLength={120} value={title} onChange={e => setTitle(e.target.value)} placeholder="Short title" /></label>
        <label>Details<textarea required minLength={3} maxLength={2000} rows={5} value={body} onChange={e => setBody(e.target.value)} placeholder="Tell what happened…" /></label>
      </Form>
    </div>
  );
}

function ThreadView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { busy, run } = useAction();
  const [text, setText] = useState("");
  const q = useLoad(() => callRpc<Thread>("report_thread", { p_id: id }), [id]);
  const t = q.data;
  const reply = async () => {
    const ok = await run(() => callRpc("report_reply", { p_id: id, p_body: text }), "Reply sent.");
    if (ok) { setText(""); q.reload(); onChanged(); }
  };
  const done = async () => { const ok = await run(() => callRpc("report_set_status", { p_id: id, p_status: "done" }), "Marked done."); if (ok) { q.reload(); onChanged(); } };
  if (q.error) return <ErrorNote text={missing(q.error)} />;
  if (!t) return <p className="su-muted">Loading…</p>;
  return (
    <div className="sq-pane">
      <h3><span>{t.title}</span><span className={`sq-tag ${STATUS_CLASS[t.status]}`}>{KIND_LABEL[t.kind]} · {STATUS_LABEL[t.status]}</span></h3>
      <p className="su-muted">{t.ref} · From {t.from} to {t.to} · {dateOf(t.created_at)}</p>
      <div className="su-thread sq-thread">
        <div className="su-msg"><small>{t.from} · {dateOf(t.created_at)}</small>{t.body}</div>
        {t.messages.map(m => <div key={m.id} className={`su-msg${m.mine ? " mine" : ""}`}><small>{m.name} · {dateOf(m.created_at)}</small>{m.body}</div>)}
      </div>
      <Form onSubmit={() => void reply()} busy={busy} submit="Reply">
        <textarea aria-label="Reply" required maxLength={2000} rows={3} value={text} onChange={e => setText(e.target.value)} placeholder="Write a reply…" />
      </Form>
      {t.can_manage && t.status !== "done" && <button type="button" className="btn outline" disabled={busy} onClick={() => void done()}><CheckCheck size={15} /> Mark done</button>}
    </div>
  );
}
