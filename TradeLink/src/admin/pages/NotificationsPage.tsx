import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CheckCheck, Inbox } from "lucide-react";
import { ago, kindOf, safeLink, useNotifications, type Notice } from "../notify";
import "../notifications.css";

const day = (iso: string) => {
  const d = new Date(iso), t = new Date(), y = new Date(Date.now() - 864e5);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  return same(d, t) ? "Today" : same(d, y) ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
};

/** Everything that happened, newest first. Tap a line to go straight to that order, payment, delivery or quote. */
export default function NotificationsPage() {
  const nav = useNavigate();
  const feed = useNotifications(200);
  const [only, setOnly] = useState<"all" | "unread">("all");
  const [type, setType] = useState("");
  const labels = useMemo(() => [...new Set(feed.items.map(n => kindOf(n.kind).label))], [feed.items]);
  const rows = feed.items.filter(n => (only === "all" || !n.read_at) && (!type || kindOf(n.kind).label === type));
  const groups = useMemo(() => {
    const m = new Map<string, Notice[]>();
    for (const n of rows) { const g = day(n.created_at); m.set(g, [...(m.get(g) ?? []), n]); }
    return [...m.entries()];
  }, [rows]);
  const tap = (n: Notice) => { void feed.markRead([n.id]); nav(safeLink(n.link)); };
  return (
    <div className="ncp">
      <div className="ncp-head">
        <div><h1>Notifications</h1><p>{feed.unread > 0 ? `${feed.unread} unread` : "You are all caught up"}</p></div>
        {feed.unread > 0 && <button type="button" className="ncp-all" onClick={() => void feed.markRead()}><CheckCheck size={16} /> Mark all read</button>}
      </div>
      <div className="ncp-filters">
        <div className="ncp-seg" role="group" aria-label="Show">
          {(["all", "unread"] as const).map(o => <button key={o} type="button" className={only === o ? "on" : ""} aria-pressed={only === o} onClick={() => setOnly(o)}>{o === "all" ? "All" : `Unread${feed.unread ? ` (${feed.unread})` : ""}`}</button>)}
        </div>
        {labels.length > 1 && (
          <div className="ncp-seg" role="group" aria-label="Type">
            <button type="button" className={type === "" ? "on" : ""} aria-pressed={type === ""} onClick={() => setType("")}>Everything</button>
            {labels.map(l => <button key={l} type="button" className={type === l ? "on" : ""} aria-pressed={type === l} onClick={() => setType(l)}>{l}</button>)}
          </div>)}
      </div>
      {rows.length === 0 && <div className="ncp-empty"><Inbox /><b>{feed.loading ? "Loading…" : "Nothing here"}</b><small>{feed.loading ? "" : "New orders, transfers to verify, quote requests and delivery problems show up here."}</small></div>}
      {groups.map(([g, list]) => (
        <section key={g} className="ncp-day" aria-label={g}>
          <h2>{g}</h2>
          <div className="nc-list big">
            {list.map(n => {
              const k = kindOf(n.kind);
              return (
                <button key={n.id} type="button" className={`nc-row ${k.tone}${n.read_at ? "" : " unread"}`} onClick={() => tap(n)}>
                  <span className="nc-ic"><k.Icon size={18} /></span>
                  <em><strong>{n.title}</strong>{n.body && <small>{n.body}</small>}<time dateTime={n.created_at}>{ago(n.created_at)} · {k.label}</time></em>
                  {!n.read_at && <i className="nc-dot" aria-label="Unread" />}
                </button>);
            })}
          </div>
        </section>))}
    </div>
  );
}
