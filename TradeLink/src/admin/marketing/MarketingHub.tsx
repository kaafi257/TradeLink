import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarClock, Gauge, Megaphone, MessageCircle, Share2, Ticket, Users } from "lucide-react";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { useLoad } from "../suite";
import Marketing from "../pages/Marketing";
import Communication from "../pages/Communication";
import SocialMedia from "./SocialMedia";
import { STATUS, postWhen, type Post } from "./socialShared";
import "../pages/orders.css";
import "../pages/marketing.css";
import "./marketingHub.css";

type View = "overview" | "campaigns" | "social" | "messages";
const VIEWS: { id: View; label: string; icon: typeof Gauge }[] = [
  { id: "overview", label: "Overview", icon: Gauge },
  { id: "campaigns", label: "Campaigns & coupons", icon: Ticket },
  { id: "social", label: "Social media", icon: Share2 },
  { id: "messages", label: "Messages & contact", icon: MessageCircle },
];

/** One place for everything marketing: offers, coupons, homepage banner, social pages and posts, and customer messages. */
export default function MarketingHub() {
  const { can } = useAdmin();
  const [params, setParams] = useSearchParams();
  const asked = params.get("view") as View | null;
  const [view, setViewState] = useState<View>(VIEWS.some(v => v.id === asked) ? (asked as View) : "overview");
  const setView = (v: View) => { setViewState(v); const n = new URLSearchParams(params); if (v === "overview") n.delete("view"); else n.set("view", v); setParams(n, { replace: true }); };
  const edit = can("marketing.manage");
  return (
    <div className="ord mkt ob mh">
      <header className="ob-head"><div><span className="ob-eyebrow">Marketing</span><h1>Marketing &amp; Promotion</h1></div></header>
      <nav className="ob-tabs mh-tabs" aria-label="Marketing sections">
        {VIEWS.map(v => <button key={v.id} className={view === v.id ? "on" : ""} aria-pressed={view === v.id} onClick={() => setView(v.id)}><v.icon size={15} />{v.label}</button>)}
      </nav>
      {view === "overview" && <Overview go={setView} edit={edit} />}
      {view === "campaigns" && <Marketing embedded />}
      {view === "social" && <SocialMedia edit={edit} />}
      {view === "messages" && <Communication />}
    </div>
  );
}

function Overview({ go, edit }: { go: (v: View) => void; edit: boolean }) {
  const { newQuoteCount } = useAdmin();
  const d = useLoad(async () => {
    const db = requireSupabase();
    const head = (t: string) => db.from(t).select("id", { count: "exact", head: true });
    const [live, pend, soon, cpend, posts, acc] = await Promise.all([
      head("promotions").eq("status", "active"), head("promotions").eq("status", "pending"), head("promotions").eq("status", "scheduled"),
      head("coupons").eq("approval", "pending"),
      db.from("social_posts").select("id,title,status,scheduled_at,networks,caption,image_url,link,reach,likes,clicks,posted_at,created_at").in("status", ["planned", "idea"]).order("scheduled_at", { ascending: true, nullsFirst: false }).limit(40),
      db.from("social_accounts").select("followers"),
    ]);
    return {
      live: live.count ?? 0, pending: (pend.count ?? 0) + (cpend.count ?? 0), soon: soon.count ?? 0,
      posts: (posts.data ?? []) as Post[], followers: ((acc.data ?? []) as { followers: number | null }[]).reduce((n, a) => n + (a.followers ?? 0), 0),
    };
  });
  const x = d.data; const now = Date.now();
  const planned = (x?.posts ?? []).filter(p => p.status === "planned");
  const overdue = planned.filter(p => p.scheduled_at && new Date(p.scheduled_at).getTime() < now);
  const week = planned.filter(p => p.scheduled_at && new Date(p.scheduled_at).getTime() >= now && new Date(p.scheduled_at).getTime() < now + 7 * 864e5);
  const ideas = (x?.posts ?? []).filter(p => p.status === "idea").length;
  const todo = [
    edit && (x?.pending ?? 0) > 0 && { text: `${x!.pending} ${x!.pending === 1 ? "campaign or coupon is" : "campaigns or coupons are"} waiting for approval`, view: "campaigns" as View, hot: true },
    overdue.length > 0 && { text: `${overdue.length} social ${overdue.length === 1 ? "post is" : "posts are"} overdue`, view: "social" as View, hot: true },
    newQuoteCount > 0 && { text: `${newQuoteCount} new customer ${newQuoteCount === 1 ? "request" : "requests"}`, view: "messages" as View },
    ideas > 0 && { text: `${ideas} post ${ideas === 1 ? "idea" : "ideas"} not planned yet`, view: "social" as View },
  ].filter(Boolean) as { text: string; view: View; hot?: boolean }[];
  const tiles: [string, string | number, string, typeof Gauge, View][] = [
    ["Live campaigns", x?.live ?? "–", `${x?.soon ?? 0} starting soon`, Megaphone, "campaigns"],
    ["Waiting for approval", x?.pending ?? "–", "campaigns and coupons", CalendarClock, "campaigns"],
    ["Posts this week", week.length, `${overdue.length} overdue`, Share2, "social"],
    ["Followers", x ? x.followers.toLocaleString() : "–", "as entered on Social media", Users, "social"],
  ];
  return (
    <div className="mh-stack">
      <div className="mh-tiles">
        {tiles.map(([label, value, sub, Icon, v]) => <button key={label} className="mh-tile" onClick={() => go(v)}><span><Icon size={18} /></span><small>{label}</small><b>{value}</b><em>{sub}</em></button>)}
      </div>
      <section className="mh-card">
        <header><div><h2>Needs you</h2><small>Tap to go straight there</small></div></header>
        {todo.length === 0 ? <p className="mh-note">{d.loading ? "Loading…" : "All caught up. Nothing is waiting."}</p> : <div className="mh-todo">{todo.map(t => <button key={t.text} className={t.hot ? "hot" : ""} onClick={() => go(t.view)}>{t.text}<span>Open</span></button>)}</div>}
      </section>
      <section className="mh-card">
        <header><div><h2>Coming up</h2><small>Next social posts</small></div><button className="mh-btn" onClick={() => go("social")}>Open calendar</button></header>
        {planned.length === 0 ? <p className="mh-note">No posts planned. Add one in Social media.</p> : <ul className="mh-next">
          {planned.slice(0, 5).map(p => <li key={p.id}><b>{p.title}</b><small>{postWhen(p.scheduled_at)}</small><span className={`chip ${STATUS[p.status].tone}`}>{STATUS[p.status].label}</span></li>)}
        </ul>}
      </section>
      <div className="mh-quick"><span>Quick actions</span>
        {edit && <button className="mh-btn main" onClick={() => go("campaigns")}>New campaign or coupon</button>}
        {edit && <button className="mh-btn" onClick={() => go("social")}>Plan a post</button>}
        <button className="mh-btn" onClick={() => go("messages")}>Edit contact &amp; social links</button>
      </div>
    </div>
  );
}
