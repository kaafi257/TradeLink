import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowUpRight, BarChart3, Layers, CalendarClock, Gauge, Image as ImageIcon, Plus, PenLine, Settings2, Megaphone, MessageCircle, Send, Share2, Star, Ticket, Users, Zap } from "lucide-react";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { useLoad } from "../suite";
import Marketing from "../pages/Marketing";
import Communication from "../pages/Communication";
import CampaignScenes from "../pages/CampaignScenes";
import BannerSizes from "../pages/BannerSizes";
import SocialMedia from "./SocialMedia";
import ReviewsPage from "../pages/ReviewsPage";
import Audience from "./Audience";
import Broadcast from "./Broadcast";
import FlashSales from "./FlashSales";
import Results from "./Results";
import Today from "./Today";
import Tiers from "./Tiers";
import { GROUPS, useCounts } from "./groups";
import { STATUS, postWhen, type Post } from "./socialShared";
import "../pages/orders.css";
import "../pages/marketing.css";
import "./marketingHub.css";

type View = "overview" | "banner" | "sizes" | "campaigns" | "flash" | "tiers" | "results" | "audience" | "broadcast" | "social" | "reviews" | "messages";
const VIEWS: { id: View; label: string; icon: typeof Gauge; manage?: boolean }[] = [
  { id: "overview", label: "Overview", icon: Gauge },
  { id: "campaigns", label: "Campaigns & coupons", icon: Ticket },
  { id: "banner", label: "Homepage banner", icon: ImageIcon },
  { id: "sizes", label: "Banner sizes", icon: Layers },
  { id: "flash", label: "Flash sales", icon: Zap },
  { id: "tiers", label: "Quantity prices", icon: Layers },
  { id: "results", label: "Results", icon: BarChart3, manage: true },
  { id: "audience", label: "Audience", icon: Users, manage: true },
  { id: "broadcast", label: "Broadcast", icon: Send, manage: true },
  { id: "social", label: "Social media", icon: Share2 },
  { id: "reviews", label: "Reviews", icon: Star },
  { id: "messages", label: "Messages & contact", icon: MessageCircle },
];

const SECTIONS: { title: string; ids: View[] }[] = [
  { title: "Start", ids: ["overview"] },
  { title: "Promote", ids: ["campaigns", "banner", "sizes", "flash", "tiers", "broadcast"] },
  { title: "Social", ids: ["social", "audience"] },
  { title: "Learn", ids: ["results", "reviews"] },
  { title: "Customers", ids: ["messages"] },
];

/** One place for everything marketing: offers, coupons, flash sales, results, customer groups, broadcasts, social media, reviews and customer messages. */
export default function MarketingHub() {
  const { can } = useAdmin();
  const [params, setParams] = useSearchParams();
  const edit = can("marketing.manage");
  const shown = VIEWS.filter(v => !v.manage || edit);
  const asked = params.get("view") as View | null;
  const [view, setViewState] = useState<View>(shown.some(v => v.id === asked) ? (asked as View) : "overview");
  const setView = (v: View) => { setViewState(v); const n = new URLSearchParams(params); if (v === "overview") n.delete("view"); else n.set("view", v); setParams(n, { replace: true }); };
  const badge = useLoad(async () => {
    const db = requireSupabase();
    const head = (t: string) => db.from(t).select("id", { count: "exact", head: true });
    const [rev, promo, coup, late] = await Promise.all([
      head("product_reviews").eq("status", "pending"), head("promotions").eq("status", "pending"), head("coupons").eq("approval", "pending"),
      head("social_posts").eq("status", "planned").lt("scheduled_at", new Date().toISOString()),
    ]);
    return { reviews: rev.count ?? 0, campaigns: (promo.count ?? 0) + (coup.count ?? 0), social: late.count ?? 0 } as Record<string, number>;
  });
  const live = useLoad(async () => { const { count } = await requireSupabase().from("promotions").select("id", { count: "exact", head: true }).eq("status", "active"); return count ?? 0; });
  const count = (id: View) => (id === "reviews" ? badge.data?.reviews : id === "campaigns" ? badge.data?.campaigns : id === "social" ? badge.data?.social : 0) ?? 0;
  return (
    <div className="ord mkt ob mh">
      <header className="mh-hero">
        <div><span className="mh-eyebrow">Marketing</span><h1>Marketing &amp; Promotion</h1><p>Offers, social media, customers and messages. All in one place.</p></div>
        <div className="mh-pills">
          <button onClick={() => setView("campaigns")}><b>{live.data ?? "–"}</b><span>live campaigns</span></button>
          <button onClick={() => setView("campaigns")} className={(badge.data?.campaigns ?? 0) > 0 ? "hot" : ""}><b>{badge.data?.campaigns ?? "–"}</b><span>to approve</span></button>
          <button onClick={() => setView("social")} className={(badge.data?.social ?? 0) > 0 ? "hot" : ""}><b>{badge.data?.social ?? "–"}</b><span>posts overdue</span></button>
        </div>
      </header>
      <div className="mh-layout">
        <nav className="mh-side" aria-label="Marketing sections">
          {SECTIONS.map(sec => { const items = sec.ids.map(id => shown.find(v => v.id === id)).filter(Boolean) as typeof shown; if (!items.length) return null;
            return <div key={sec.title} className="mh-sec"><small>{sec.title}</small>
              {items.map(v => <button key={v.id} className={view === v.id ? "on" : ""} aria-current={view === v.id ? "page" : undefined} onClick={() => setView(v.id)}><span className="ic"><v.icon size={16} /></span><span className="lb">{v.label}</span>{count(v.id) > 0 && <i>{count(v.id)}</i>}</button>)}
            </div>; })}
        </nav>
        <div className="mh-body">
          {view === "overview" && <Overview go={setView} edit={edit} />}
          {view === "campaigns" && <Marketing embedded />}
          {view === "banner" && <CampaignScenes canEdit={edit} />}
          {view === "sizes" && <BannerSizes canEdit={edit} />}
          {view === "flash" && <FlashSales edit={edit} openCampaigns={() => setView("campaigns")} />}
          {view === "tiers" && <Tiers edit={edit} />}
          {view === "results" && edit && <Results />}
          {view === "audience" && edit && <Audience />}
          {view === "broadcast" && edit && <Broadcast />}
          {view === "social" && <SocialMedia edit={edit} />}
          {view === "reviews" && <ReviewsPage />}
          {view === "messages" && <Communication />}
        </div>
      </div>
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
  return (
    <div className="mh-stack">
      <Today go={go} edit={edit} />
      <section className="mh-card mh-need">
        <header><div><h2>Needs you</h2><small>Tap to go straight there</small></div></header>
        {todo.length === 0 ? <p className="mh-note">{d.loading ? "Loading…" : "All caught up. Nothing is waiting."}</p> : <div className="mh-todo">{todo.map(t => <button key={t.text} className={t.hot ? "hot" : ""} onClick={() => go(t.view)}><i /><em>{t.text}</em><span>Open <ArrowUpRight size={14} /></span></button>)}</div>}
      </section>
      <section className="mh-card">
        <header><div><h2>Coming up</h2><small>Next social posts</small></div><button className="mh-btn" onClick={() => go("social")}>Open calendar</button></header>
        {planned.length === 0 ? <p className="mh-note">No posts planned. Add one in Social media.</p> : <ul className="mh-next">
          {planned.slice(0, 5).map(p => <li key={p.id}><b>{p.title}</b><small>{postWhen(p.scheduled_at)}</small><span className={`chip ${STATUS[p.status].tone}`}>{STATUS[p.status].label}</span></li>)}
        </ul>}
      </section>
      {edit && <GroupsStrip go={go} />}
      <div className="mh-quick"><span>Quick actions</span>
        <div className="mh-qgrid">
          {edit && <button onClick={() => go("campaigns")}><i style={{ background: "linear-gradient(135deg,#2970ff,#7a5af8)" }}><Plus size={18} /></i><b>New campaign</b><small>Offer or coupon</small></button>}
          {edit && <button onClick={() => go("social")}><i style={{ background: "linear-gradient(135deg,#c2417a,#e8590c)" }}><PenLine size={18} /></i><b>Plan a post</b><small>Social media</small></button>}
          {edit && <button onClick={() => go("broadcast")}><i style={{ background: "linear-gradient(135deg,#0a7a5a,#12a06b)" }}><Send size={18} /></i><b>Send a broadcast</b><small>WhatsApp to customers</small></button>}
          <button onClick={() => go("messages")}><i style={{ background: "linear-gradient(135deg,#0b2a4a,#2b5b8c)" }}><Settings2 size={18} /></i><b>Contact &amp; links</b><small>Phone, social icons</small></button>
        </div>
      </div>
    </div>
  );
}

/** The customer groups, built from real orders, with a shortcut to message each one. */
function GroupsStrip({ go }: { go: (v: View) => void }) {
  const counts = useCounts();
  return (
    <section className="mh-card">
      <header><div><h2>Customer groups</h2><small>Fill themselves from real orders</small></div><button className="mh-btn" onClick={() => go("audience")}>See people</button></header>
      <div className="mt-groups">
        {GROUPS.filter(g => g.key !== "all").map(g => (
          <div key={g.key} className="mt-group"><span className="gi"><g.icon size={18} /></span><b>{counts.data ? counts.data[g.key] : "–"}</b><small>{g.label}</small>
            <button onClick={() => go("broadcast")}>Message</button></div>))}
      </div>
    </section>
  );
}
