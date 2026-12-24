import { useState } from "react";
import { Eye, EyeOff, BarChart3, FileText, Globe, HeartPulse, History, LayoutDashboard, Megaphone, MessageCircle, Palette, Plus, Search, ShieldCheck, Trash2, Users, Wrench } from "lucide-react";
import { Link } from "react-router-dom";
import { DataTable, PageHeading, SummaryStrip } from "../../components/ui";
import { StatusChip } from "../Records";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ErrorNote, Form, Modal, Tabs, callRpc, dateOf, useAction, useLoad } from "../suite";
import { DesignTab } from "./WebsiteDesign";
import { ColoursTab } from "./WebsiteColours";
import { TrustFaqTab } from "./WebsiteTrust";
import { ChangesTab } from "./WebsiteChanges";
import { AudienceTab } from "./WebsiteAudience";
import { HealthTab } from "./WebsiteHealth";
import { InsightsTab, MaintenanceTab, PagesTab, SeoTab } from "./WebsiteContent";
import { HomepageTab } from "./WebsiteHomepage";

type Banner = { id: string; message: string; link: string | null; active: boolean; starts_at: string | null; ends_at: string | null; sort_order: number; style?: string; audience?: string; cta_label?: string | null; code?: string | null; views?: number; clicks?: number };
const AUD: Record<string, string> = { all: "Everyone", visitors: "Visitors not signed in", signed_in: "Signed-in customers" };
type Day = { day: string; visits: number };

const liveNow = (b: Banner) => b.active && (!b.starts_at || new Date(b.starts_at) <= new Date()) && (!b.ends_at || new Date(b.ends_at) > new Date());

export default function Website() {
  const { can, search, profile } = useAdmin();
  const [modal, setModal] = useState(false);
  const [tab, setTab] = useState<"overview" | "homepage" | "design" | "colours" | "trust" | "changes" | "audience" | "health" | "insights" | "pages" | "seo" | "maintenance">("overview");
  const { busy, run } = useAction();
  const edit = can("website.manage");
  const banners = useLoad(async () => {
    const { data, error } = await requireSupabase().from("site_banners").select("*").order("sort_order").order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Banner[];
  }, []);
  const traffic = useLoad(() => callRpc<Day[]>("site_traffic", { p_days: 14 }), []);
  const rows = banners.data ?? [];
  const days = traffic.data ?? [];
  const max = Math.max(1, ...days.map(d => Number(d.visits)));
  const total = days.reduce((a, d) => a + Number(d.visits), 0);
  const s = search.toLowerCase();
  const toggle = (b: Banner) => void run(async () => { const { error } = await requireSupabase().from("site_banners").update({ active: !b.active }).eq("id", b.id); if (error) throw error; banners.reload(); }, b.active ? "Banner turned off." : "Banner turned on.");
  const remove = (b: Banner) => { if (!window.confirm("Delete this banner?")) return; void run(async () => { const { error } = await requireSupabase().from("site_banners").delete().eq("id", b.id); if (error) throw error; banners.reload(); }, "Banner deleted."); };

  return (
    <>
      <PageHeading title="Website Management" sub="Banners, traffic, content pages, search details and maintenance mode for the public website." action={edit && tab === "overview" ? <button className="btn green" onClick={() => setModal(true)}><Plus size={16} /> New banner</button> : undefined} />
      <Tabs label="Website sections" value={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview", icon: <Globe /> }, { id: "homepage", label: "Homepage", icon: <LayoutDashboard /> }, { id: "design", label: "Design", icon: <Palette /> }, { id: "colours", label: "Colours", icon: <Palette /> }, { id: "trust", label: "Trust & FAQ", icon: <ShieldCheck /> }, { id: "changes", label: "Changes", icon: <History /> }, { id: "audience", label: "Audience", icon: <Users /> }, { id: "health", label: "Health", icon: <HeartPulse /> }, { id: "insights", label: "Insights", icon: <BarChart3 /> }, { id: "pages", label: "Pages", icon: <FileText /> }, { id: "seo", label: "Search & sharing", icon: <Search /> }, { id: "maintenance", label: "Maintenance", icon: <Wrench /> }]} />
      {tab === "homepage" && <HomepageTab edit={edit} />}
      {tab === "design" && <DesignTab edit={edit} />}
      {tab === "colours" && <ColoursTab owner={profile.role === "owner"} />}
      {tab === "trust" && <TrustFaqTab edit={edit} />}
      {tab === "changes" && <ChangesTab edit={edit} />}
      {tab === "audience" && <AudienceTab edit={edit} />}
      {tab === "health" && <HealthTab go={setTab} />}
      {tab === "insights" && <InsightsTab />}
      {tab === "pages" && <PagesTab edit={edit} />}
      {tab === "seo" && <SeoTab edit={edit} />}
      {tab === "maintenance" && <MaintenanceTab edit={edit} />}
      {tab === "overview" && <>
      <ErrorNote text={banners.error} />
      <SummaryStrip items={[
        { icon: <Megaphone />, tone: "mint", value: rows.filter(liveNow).length, label: "Live banners" },
        { icon: <Globe />, tone: "blue", value: total, label: "Visits, last 14 days" },
      ]} />
      <div className="su-card" style={{ marginBottom: 14 }}>
        <h3><span>Visits per day</span><span className="su-muted">last 14 days</span></h3>
        <ErrorNote text={traffic.error} />
        <div className="su-chart" role="img" aria-label={`${total} visits in the last 14 days`}>{days.map(d => <i key={d.day} title={`${d.day}: ${Number(d.visits)}`} style={{ height: `${Math.max(3, (Number(d.visits) / max) * 100)}%` }} />)}</div>
      </div>
      <DataTable headers={["Message", "Type", "Shows", "Results", "Status", "Actions"]} isEmpty={!rows.length} empty={banners.loading ? "Loading…" : "No banners yet. A live banner appears at the top of the website."}>
        {rows.filter(b => b.message.toLowerCase().includes(s)).map(b => (
          <tr key={b.id}><td><b>{b.message}</b>{b.code && <><br /><small>Code {b.code}</small></>}<br /><small>{b.link || "No link"}</small></td><td>{b.style === "popup" ? "Pop-up" : "Top bar"}<br /><small>{AUD[b.audience ?? "all"]}</small></td><td>{b.starts_at || b.ends_at ? `${dateOf(b.starts_at)} → ${b.ends_at ? dateOf(b.ends_at) : "no end"}` : "Always"}</td>
            <td>{Number(b.views) > 0 || Number(b.clicks) > 0 ? <>{Number(b.views)} seen<br /><small>{Number(b.clicks)} clicked{Number(b.views) > 0 ? ` · ${((Number(b.clicks) / Number(b.views)) * 100).toFixed(1)}%` : ""}</small></> : "—"}</td>
            <td>{liveNow(b) ? <StatusChip tone="good">Live</StatusChip> : <StatusChip tone="muted">{b.active ? "Scheduled / ended" : "Off"}</StatusChip>}</td>
            <td>{edit && <span className="su-row" style={{ flexWrap: "nowrap" }}>
              <button className="su-ico-btn" disabled={busy} onClick={() => toggle(b)}>{b.active ? <EyeOff size={14} /> : <Eye size={14} />}{b.active ? "Turn off" : "Turn on"}</button>
              <button className="su-ico-btn bad" disabled={busy} aria-label="Delete banner" onClick={() => remove(b)}><Trash2 size={14} /></button></span>}</td></tr>
        ))}
      </DataTable>
      </>}
      <p className="su-muted" style={{ marginTop: 12 }}><MessageCircle size={13} /> Phone, WhatsApp and address shown on the website are set in <Link to="/admin/communication">Communication</Link>; products, industries and categories in <Link to="/admin/categories">Categories</Link>.</p>
      {modal && <NewBanner uid={profile.id} onClose={() => setModal(false)} onDone={() => { setModal(false); banners.reload(); }} />}
    </>
  );
}

function NewBanner({ uid, onClose, onDone }: { uid: string; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useAction();
  const [message, setMessage] = useState("");
  const [link, setLink] = useState("");
  const [starts, setStarts] = useState("");
  const [ends, setEnds] = useState("");
  const [style, setStyle] = useState("bar");
  const [audience, setAudience] = useState("all");
  const [cta, setCta] = useState("");
  const [code, setCode] = useState("");
  const submit = async () => {
    const ok = await run(async () => {
      const { error } = await requireSupabase().from("site_banners").insert({
        message: message.trim(), link: link.trim() || null, starts_at: starts ? new Date(starts).toISOString() : null, ends_at: ends ? new Date(ends).toISOString() : null, created_by: uid,
        ...(style === "popup" || audience !== "all" || cta.trim() || code.trim() ? { style, audience, cta_label: cta.trim() || null, code: code.trim() || null } : {}),
      });
      if (error) throw error;
    }, "Banner saved.");
    if (ok) onDone();
  };
  return (
    <Modal title="New banner" kicker="WEBSITE" onClose={onClose}>
      <Form onSubmit={() => void submit()} busy={busy} submit="Save banner">
        <label>Message<input required minLength={3} maxLength={160} value={message} onChange={e => setMessage(e.target.value)} placeholder="Free delivery on orders this week" /></label>
        <div className="two"><label>Where it shows<select value={style} onChange={e => setStyle(e.target.value)}><option value="bar">Top bar of the website</option><option value="popup">Pop-up (once per visitor)</option></select></label>
          <label>Who sees it<select value={audience} onChange={e => setAudience(e.target.value)}>{Object.entries(AUD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
        {style === "popup" && <div className="two"><label>Discount code (optional)<input maxLength={24} pattern="[A-Za-z0-9_\-]{2,24}" title="Letters, numbers, - and _" value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="WELCOME10" /></label>
          <label>Button text (optional)<input maxLength={30} value={cta} onChange={e => setCta(e.target.value)} placeholder="Shop now" /></label></div>}
        <label>Link (optional)<input value={link} pattern="(/|https://).*" title="Start with / or https://" onChange={e => setLink(e.target.value)} placeholder="/industry/…  or  https://…" /></label>
        <div className="two"><label>Starts (optional)<input type="datetime-local" value={starts} onChange={e => setStarts(e.target.value)} /></label><label>Ends (optional)<input type="datetime-local" value={ends} onChange={e => setEnds(e.target.value)} /></label></div>
      </Form>
    </Modal>
  );
}
