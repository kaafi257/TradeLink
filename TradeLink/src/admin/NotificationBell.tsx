import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, CheckCheck, ClipboardList, ShieldCheck, Smartphone } from "lucide-react";
import { requireSupabase } from "../lib/supabase";
import { useAdmin } from "./AdminData";
import { useBuzzOnIncrease } from "../lib/vibrate";
import { ago, kindOf, safeLink, useNotifications, type Notice } from "./notify";
import "./notifications.css";

type Counts = { verify: number; waiting: number };

/** Bell in the top bar. Top: what needs you right now. Below: the latest events. Tap one and you land on that exact order, payment, delivery or quote. */
export default function NotificationBell({ role }: { role: string }) {
  const { newQuoteCount, can } = useAdmin();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [c, setC] = useState<Counts>({ verify: 0, waiting: 0 });
  const box = useRef<HTMLDivElement>(null);
  const feed = useNotifications(30);
  const canPay = can("payments.view") || can("payments.verify") || role === "owner";
  const load = useCallback(async () => {
    if (!canPay) return;
    try {
      const db = requireSupabase();
      const [v, w] = await Promise.all([
        db.from("payments").select("id", { count: "exact", head: true }).eq("status", "submitted"),
        db.from("payments").select("id", { count: "exact", head: true }).eq("status", "pending").neq("method", "cod"),
      ]);
      setC({ verify: v.count ?? 0, waiting: w.count ?? 0 });
    } catch { /* the bell keeps its last numbers */ }
  }, [canPay]);
  useEffect(() => { void load(); const t = window.setInterval(() => void load(), 30000); const f = () => void load(); window.addEventListener("focus", f); return () => { window.clearInterval(t); window.removeEventListener("focus", f); }; }, [load]);
  useEffect(() => {
    if (!open) return;
    const d = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", d); document.addEventListener("keydown", k);
    return () => { document.removeEventListener("mousedown", d); document.removeEventListener("keydown", k); };
  }, [open]);
  const quotes = ["owner", "manager", "sales"].includes(role) || can("quotes.price") ? newQuoteCount : 0;
  const seeVerify = can("payments.verify") || role === "owner";
  const todo = quotes + (seeVerify ? c.verify : 0) + (can("payments.view") || role === "owner" ? c.waiting : 0);
  const total = Math.max(feed.unread, todo);
  useBuzzOnIncrease(total);
  const go = (to: string) => { setOpen(false); nav(to); };
  const tap = (n: Notice) => { void feed.markRead([n.id]); go(safeLink(n.link)); };
  const now = [
    seeVerify && c.verify > 0 && { Icon: ShieldCheck, text: `${c.verify} ${c.verify === 1 ? "transfer" : "transfers"} to verify`, to: "/admin/payments", hot: true },
    (can("payments.view") || role === "owner") && c.waiting > 0 && { Icon: Smartphone, text: `${c.waiting} ${c.waiting === 1 ? "order" : "orders"} waiting for payment`, to: "/admin/payments" },
    quotes > 0 && { Icon: ClipboardList, text: `${quotes} new quote ${quotes === 1 ? "request" : "requests"}`, to: "/admin/quotations" },
  ].filter(Boolean) as { Icon: typeof Bell; text: string; to: string; hot?: boolean }[];
  return (
    <div className="nb" ref={box}>
      <button className="notification-button" title="Notifications" aria-label={`${total} notifications`} aria-expanded={open} onClick={() => { setOpen(o => !o); void load(); void feed.reload(); }}>
        <Bell />{total > 0 && <i>{total > 99 ? "99+" : total}</i>}
      </button>
      {open && (
        <div className="nb-pop nc-pop" role="dialog" aria-label="Notifications">
          <header><b>Notifications</b>{feed.unread > 0 && <button type="button" onClick={() => void feed.markRead()}><CheckCheck size={14} /> Mark all read</button>}</header>
          {now.length > 0 && (
            <section className="nc-now" aria-label="Needs you now">
              <small>Needs you now</small>
              {now.map(i => <button key={i.text} type="button" className={i.hot ? "hot" : ""} onClick={() => go(i.to)}><span><i.Icon size={16} /></span><strong>{i.text}</strong></button>)}
            </section>)}
          <div className="nc-list">
            {feed.items.length === 0 ? <p>{feed.loading ? "Loading…" : "Nothing new right now."}</p> : feed.items.slice(0, 12).map(n => {
              const k = kindOf(n.kind);
              return (
                <button key={n.id} type="button" className={`nc-row ${k.tone}${n.read_at ? "" : " unread"}`} onClick={() => tap(n)}>
                  <span className="nc-ic"><k.Icon size={17} /></span>
                  <em><strong>{n.title}</strong>{n.body && <small>{n.body}</small>}<time dateTime={n.created_at}>{ago(n.created_at)}</time></em>
                  {!n.read_at && <i className="nc-dot" aria-label="Unread" />}
                </button>);
            })}
          </div>
          <footer><button type="button" onClick={() => go("/admin/notifications")}>See all notifications</button></footer>
        </div>)}
    </div>
  );
}
