import { useMemo, useState } from "react";
import { BarChart3, CalendarClock, CheckCircle2, ChevronDown, Gift, Megaphone, Pause, Copy, Pencil, Play, Plus, Power, Square, Star, Ticket, Trash2, Undo2, XCircle, Zap } from "lucide-react";
import { CampaignForm, CouponForm, KIND_ICON } from "../../components/promo/PromoUI";
import { KIND_LABEL, STATUS_LABEL, couponOffer, couponStatus, etb, offerSub, offerText, rpc, windowText, type Coupon, type CouponResult, type Promo, type PromoLift, type PromoResult, type PromoStatus } from "../../lib/promo";
import { requireSupabase } from "../../lib/supabase";
import { isVideoUrl } from "../../lib/promoMedia";
import { useAdmin } from "../AdminData";
import CampaignScenes from "./CampaignScenes";
import { ErrorNote, Modal, callRpc, useAction, useLoad } from "../suite";
import { shortDate } from "../../lib/format";
import "./orders.css";
import "./marketing.css";

type Supplier = { id: string; name: string };
type Tab = "campaigns" | "approvals" | "coupons" | "featured" | "analytics" | "banner";

export default function Marketing({ embedded = false }: { embedded?: boolean }) {
  const { can, categories, products, search } = useAdmin();
  const edit = can("marketing.manage");
  const [tab, setTab] = useState<Tab>("campaigns");
  const [promoForm, setPromoForm] = useState<Promo | null | "new">(null);
  const [couponForm, setCouponForm] = useState<Coupon | null | "new">(null);
  const [reject, setReject] = useState<{ kind: "promo" | "coupon"; id: string; name: string } | null>(null);
  const [reason, setReason] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "timeline">("list");
  const { busy, run } = useAction();

  const promos = useLoad(async () => {
    await callRpc("expire_promotions");                      // starts, ends or pauses whatever is due
    const { data, error } = await requireSupabase().from("promotions").select("*, promotion_items(product_id)").order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Promo[];
  }, []);
  const coupons = useLoad(async () => {
    const { data, error } = await requireSupabase().from("coupons").select("*").order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Coupon[];
  }, []);
  const pres = useLoad(() => callRpc<PromoResult[]>("promotion_results"), []);
  const lifts = useLoad(() => callRpc<PromoLift[]>("promotion_lift").catch(() => [] as PromoLift[]), []);
  const cres = useLoad(() => callRpc<CouponResult[]>("coupon_results"), []);
  const sups = useLoad(async () => {
    const { data, error } = await requireSupabase().from("suppliers").select("id,name").eq("status", "approved").eq("active", true).order("name");
    if (error) throw error;
    return (data ?? []) as Supplier[];
  }, []);
  const feat = useLoad(async () => {
    const { data, error } = await requireSupabase().from("featured_items").select("kind,ref_id");
    if (error) throw error;
    return (data ?? []) as { kind: "product" | "supplier"; ref_id: string }[];
  }, []);
  const reloadAll = () => { promos.reload(); coupons.reload(); pres.reload(); cres.reload(); };

  const rows = promos.data ?? [];
  const crow = coupons.data ?? [];
  const supName = (id: string | null) => sups.data?.find(s => s.id === id)?.name;
  const pr = new Map((pres.data ?? []).map(r => [r.promotion_id, r]));
  const cr = new Map((cres.data ?? []).map(r => [r.coupon_id, r]));
  const s = search.toLowerCase();
  const scopeText = (p: Promo) => p.scope === "all" ? "All retail products" : p.scope === "category" ? `Category: ${categories.find(c => c.id === p.category_id)?.name ?? "removed"}`
    : p.scope === "store" ? `Store: ${supName(p.supplier_id) ?? "supplier"}` : `Product: ${products.find(x => x.id === p.product_id)?.name ?? "removed"}`;
  const pendingPromos = rows.filter(r => r.status === "pending");
  const pendingCoupons = crow.filter(c => c.approval === "pending");
  const productOpts = useMemo(() => products.filter(p => p.active).map(p => ({ id: p.id, name: p.name, retail: Number(p.retail_price) > 0 && p.audience !== "b2b" })), [products]);
  const act = (id: string, action: string, done: string, note?: string) => run(async () => { await rpc("promotion_action", { p_id: id, p_action: action, p_note: note ?? null }); reloadAll(); }, done);
  const cact = (id: string, action: string, done: string, note?: string) => run(async () => { await rpc("coupon_action", { p_id: id, p_action: action, p_note: note ?? null }); reloadAll(); }, done);


  const promoActions = (r: Promo) => {
    if (!edit) return null;
    const mine = r.owner === "store";
    return (
      <>
        {r.status === "draft" && mine && <>
          <button className="ord-b" onClick={() => setPromoForm(r)}><Pencil size={14} /> Edit</button>
          <button className="ord-b main" disabled={busy} onClick={() => void act(r.id, "start", r.starts_at && new Date(r.starts_at) > new Date() ? "Scheduled. It will start by itself." : "Promotion started.")}><Play size={14} /> {r.starts_at && new Date(r.starts_at) > new Date() ? "Schedule" : "Start"}</button>
          <button className="ord-b" disabled={busy} aria-label="Delete draft" onClick={() => void act(r.id, "delete", "Draft deleted.")}><Trash2 size={14} /></button>
        </>}
        {mine && <button className="ord-b" aria-label={`Duplicate ${r.name}`} title="Duplicate" onClick={() => setPromoForm({ ...r, id: "", name: `${r.name} (copy)`, starts_at: null, ends_at: null, started_at: null, media_url: null, status: "draft" })}><Copy size={14} /></button>}
        {r.status === "draft" && !mine && <small className="su-muted">Supplier is still editing.</small>}
        {r.status === "pending" && <>
          <button className="ord-b main" disabled={busy} onClick={() => void act(r.id, "approve", "Approved.")}><CheckCircle2 size={14} /> Approve</button>
          <button className="ord-b" disabled={busy} onClick={() => { setReason(""); setReject({ kind: "promo", id: r.id, name: r.name }); }}><XCircle size={14} /> Reject</button>
        </>}
        {r.status === "scheduled" && <button className="ord-b" disabled={busy} onClick={() => void act(r.id, "cancel", "Scheduled campaign cancelled.")}><Undo2 size={14} /> Cancel</button>}
        {r.status === "active" && <>
          <button className="ord-b" disabled={busy} onClick={() => void act(r.id, "pause", "Paused. Earlier prices are back.")}><Pause size={14} /> Pause</button>
          <button className="ord-b" disabled={busy} onClick={() => void act(r.id, "end", "Ended. Earlier prices are back.")}><Square size={14} /> End</button>
        </>}
        {r.status === "paused" && <>
          <button className="ord-b main" disabled={busy} onClick={() => void act(r.id, "resume", "Resumed.")}><Play size={14} /> Resume</button>
          <button className="ord-b" disabled={busy} onClick={() => void act(r.id, "end", "Ended.")}><Square size={14} /> End</button>
        </>}
      </>
    );
  };

  const couponActions = (c: Coupon) => {
    if (!edit) return null;
    return (
      <>
        {c.approval === "pending" && <>
          <button className="ord-b main" disabled={busy} onClick={() => void cact(c.id, "approve", "Coupon approved.")}><CheckCircle2 size={14} /> Approve</button>
          <button className="ord-b" disabled={busy} onClick={() => { setReason(""); setReject({ kind: "coupon", id: c.id, name: c.code }); }}><XCircle size={14} /> Reject</button>
        </>}
        {c.approval === "approved" && <button className="ord-b" disabled={busy} onClick={() => void cact(c.id, c.active ? "pause" : "resume", c.active ? "Coupon paused." : "Coupon is live again.")}><Power size={14} /> {c.active ? "Pause" : "Resume"}</button>}
        {c.owner === "store" && !(cr.get(c.id)?.uses) && <button className="ord-b" onClick={() => setCouponForm(c)}><Pencil size={14} /> Edit</button>}
        {c.owner === "store" && <button className="ord-b" aria-label={`Duplicate ${c.code}`} title="Duplicate" onClick={() => setCouponForm({ ...c, id: "", code: "" })}><Copy size={14} /></button>}
        {!(cr.get(c.id)?.uses) && (c.owner === "store" || c.approval !== "pending") && <button className="ord-b" disabled={busy} aria-label="Delete coupon" onClick={() => void cact(c.id, "delete", "Coupon deleted.")}><Trash2 size={14} /></button>}
      </>
    );
  };

  const revenue = (pres.data ?? []).reduce((a, r) => a + Number(r.revenue), 0);
  const topResults = rows.filter(r => pr.get(r.id)).map(r => ({ r, res: pr.get(r.id)! })).sort((a, b) => Number(b.res.revenue) - Number(a.res.revenue)).slice(0, 8);
  const maxRev = Math.max(1, ...topResults.map(x => Number(x.res.revenue)));
  const err = promos.error || coupons.error;

  const DOT: Record<PromoStatus, string> = { draft: "grey", pending: "amber", scheduled: "blue", active: "green", paused: "amber", expired: "grey" };
  const pct = (from: string | null, to: string | null) => {
    if (!from || !to) return null;
    const a = new Date(from).getTime(), z = new Date(to).getTime(), n = Date.now();
    return z <= a ? null : Math.max(0, Math.min(100, ((n - a) / (z - a)) * 100));
  };
  const soon = (r: Promo) => {
    if (r.status !== "active" || !r.ends_at) return "";
    const ms = new Date(r.ends_at).getTime() - Date.now();
    if (ms <= 0 || ms > 48 * 3600e3) return "";
    return ms < 3600e3 ? "Ends in under an hour" : ms < 24 * 3600e3 ? `Ends in ${Math.round(ms / 3600e3)} h` : "Ends tomorrow";
  };
  const day = (v: string) => new Date(v).toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" });
  /** The short time note on the right of a campaign: what is next for it. */
  const tag = (r: Promo): { text: string; tone: string } => {
    if (r.status === "active") {
      if (soon(r)) return { text: soon(r), tone: "hot" };
      if (!r.ends_at) return { text: "No end date", tone: "" };
      const d = Math.ceil((new Date(r.ends_at).getTime() - Date.now()) / 86400e3);
      return { text: `${d} day${d === 1 ? "" : "s"} left`, tone: "" };
    }
    if (r.status === "scheduled") return { text: r.starts_at ? `Starts ${day(r.starts_at)}` : "Scheduled", tone: "blue" };
    if (r.status === "paused") return { text: "Paused", tone: "warn" };
    if (r.status === "pending") return { text: "Waiting", tone: "warn" };
    if (r.status === "expired") return { text: r.ends_at ? `Ended ${shortDate(r.ends_at)}` : "Ended", tone: "" };
    return { text: "Draft", tone: "" };
  };
  const badgeOf = (kind: string, type: string | null | undefined, percent: number | null | undefined, amount: number | null | undefined, buy?: number | null, get?: number | null): [string, string] =>
    kind === "bogo" ? [`${buy ?? "?"}+${get ?? "?"}`, "FREE"] : type === "percent" ? [`${Number(percent ?? 0)}%`, "OFF"] : [`${Number(amount ?? 0)}`, "ETB OFF"];
  const toneOf = (st: PromoStatus, kind?: string) => (st === "scheduled" ? "blue" : st === "pending" || st === "paused" ? "amber" : st === "draft" || st === "expired" ? "grey" : kind === "bogo" ? "green" : "navy");

  const campaignRow = (r: Promo) => {
    const res = pr.get(r.id), isOpen = open === r.id;
    const live = r.status === "active" || r.status === "expired" || r.status === "paused";
    const owner = r.owner === "supplier" && r.scope !== "store" ? supName(r.supplier_id) ?? "Supplier" : "Ashawa Online";
    const count = r.promotion_items?.length ?? 0;
    const prog = r.status === "active" ? pct(r.started_at ?? r.starts_at, r.ends_at) : null;
    const [big, small] = badgeOf(r.kind, r.discount_type, r.percent, r.amount, r.buy_qty, r.get_qty);
    const tg = tag(r);
    return (
      <article key={r.id} className={`ob-card s-${r.status}`}>
        <div className={`ob-badge ${toneOf(r.status, r.kind)}`}><b>{big}</b><span>{small}</span></div>
        <div className="ob-main">
          <div className="ob-t"><h3>{r.name}</h3><span className={`ob-tag ${tg.tone}`}>{tg.text}</span></div>
          <p className="ob-sc">{scopeText(r)} · {KIND_LABEL[r.kind]}{r.status !== "draft" || r.media_url || r.show_banner ? ` · ${isVideoUrl(r.media_url) || !r.media_url ? "Top slide" : "Picture banner"}${r.show_banner ? " · Featured" : ""}` : ""}</p>
          {prog !== null && <div className="ob-bar" role="img" aria-label={`${Math.round(prog)}% of the campaign time has passed`}><i style={{ width: `${prog}%` }} /></div>}
          {live && res && <p className="ob-stats"><span><b>{Number(res.units)}</b> units</span><span><b>{etb(res.revenue)}</b></span></p>}
          <div className="ob-foot">
            <button className="ob-more" onClick={() => setOpen(isOpen ? null : r.id)} aria-expanded={isOpen}>{isOpen ? "Less" : "Details"}<ChevronDown size={14} /></button>
            <div className="ob-acts">{promoActions(r)}</div>
          </div>
          {isOpen && (
            <dl className="ob-dl">
              <div><dt>Offer</dt><dd>{offerText(r)}{offerSub(r) ? ` · ${offerSub(r)}` : ""}</dd></div>
              <div><dt>When</dt><dd>{windowText(r)}</dd></div>
              <div><dt>Created by</dt><dd>{owner}</dd></div>
              <div><dt>Products</dt><dd>{count || "—"}</dd></div>
              <div><dt>Created</dt><dd>{shortDate(r.created_at)}</dd></div>
              {live && res && r.kind === "bogo" && <div><dt>Free units</dt><dd>{Number(res.free_units)}</dd></div>}
              {r.review_note && <div className="wide"><dt>{r.status === "draft" ? "Changes requested" : "Review note"}</dt><dd>{r.review_note}</dd></div>}
              {r.note && <div className="wide"><dt>Note</dt><dd>{r.note}</dd></div>}
            </dl>)}
        </div>
      </article>
    );
  };

  const couponRow = (c: Coupon) => {
    const x = cr.get(c.id), used = Number(x?.uses ?? 0), st = couponStatus(c, used), isOpen = open === c.id;
    const rules = [c.min_order ? `Min order ${etb(c.min_order)}` : "", c.max_discount ? `Max ${etb(c.max_discount)} off` : "", c.audience === "new" ? "New customers" : c.audience === "returning" ? "Returning customers" : "", (c.per_customer ?? 1) > 1 ? `${c.per_customer} uses each` : ""].filter(Boolean).join(" · ");
    const owner = c.owner === "supplier" ? supName(c.supplier_id) ?? "Supplier" : "Ashawa Online";
    const [big, small] = badgeOf("coupon", c.discount_type, c.percent, c.amount);
    return (
      <article key={c.id} className={`ob-card s-${st}`}>
        <div className={`ob-badge ${toneOf(st)}`}><b>{big}</b><span>{small}</span></div>
        <div className="ob-main">
          <div className="ob-t"><h3 className="ob-code">{c.code}</h3><span className={`ob-tag ${st === "active" ? "" : st === "scheduled" ? "blue" : st === "pending" || st === "paused" ? "warn" : ""}`}>{STATUS_LABEL[st]}</span></div>
          <p className="ob-sc">{[c.name, rules].filter(Boolean).join(" · ") || "No limits"}</p>
          {c.max_uses ? <div className="ob-bar" role="img" aria-label={`${used} of ${c.max_uses} uses`}><i style={{ width: `${Math.min(100, (used / c.max_uses) * 100)}%` }} /></div> : null}
          <p className="ob-stats"><span><b>{used}</b>{c.max_uses ? ` of ${c.max_uses}` : ""} used</span>{x && used > 0 && <span><b>{etb(x.discount)}</b> given</span>}</p>
          <div className="ob-foot">
            <button className="ob-more" onClick={() => setOpen(isOpen ? null : c.id)} aria-expanded={isOpen}>{isOpen ? "Less" : "Details"}<ChevronDown size={14} /></button>
            <div className="ob-acts">{couponActions(c)}</div>
          </div>
          {isOpen && (
            <dl className="ob-dl">
              <div><dt>When</dt><dd>{windowText(c)}</dd></div>
              <div><dt>Created by</dt><dd>{owner}</dd></div>
              <div><dt>Created</dt><dd>{shortDate(c.created_at)}</dd></div>
              <div><dt>Uses per customer</dt><dd>{c.per_customer ?? 1}</dd></div>
              <div><dt>Uses left</dt><dd>{c.max_uses ? Math.max(0, c.max_uses - used) : "Unlimited"}</dd></div>
              <div><dt>Became orders</dt><dd>{Number(x?.orders ?? 0)}{used > 0 ? ` (${Math.round((Number(x?.orders ?? 0) / used) * 100)}%)` : ""}</dd></div>
              <div><dt>Revenue</dt><dd>{etb(x?.revenue ?? 0)}</dd></div>
              {c.review_note && <div className="wide"><dt>{c.approval === "draft" ? "Changes requested" : "Review note"}</dt><dd>{c.review_note}</dd></div>}
            </dl>)}
        </div>
      </article>
    );
  };

  const GROUPS: [string, PromoStatus[]][] = [["Live now", ["active", "paused"]], ["Starting soon", ["scheduled"]], ["Waiting for approval", ["pending"]], ["Drafts", ["draft"]], ["Ended", ["expired"]]];
  const TABS: [Tab, string, number?][] = [["campaigns", "Campaigns", rows.length], ["approvals", "Approvals", pendingPromos.length + pendingCoupons.length], ["coupons", "Coupons", crow.length], ["featured", "Featured"], ["analytics", "Analytics"], ["banner", "Homepage banner"]];
  const found = rows.filter(r => `${r.name} ${supName(r.supplier_id) ?? ""}`.toLowerCase().includes(s));
  const couponShown = crow.filter(c => `${c.code} ${c.name ?? ""}`.toLowerCase().includes(s));

  return (
    <div className="ord mkt ob">
      <header className="ob-head">
        {embedded ? <span /> : <div><span className="ob-eyebrow">Marketing</span><h1>Promotions</h1></div>}
        {edit && (tab === "campaigns" || tab === "coupons") && <button className="ob-new" onClick={() => (tab === "campaigns" ? setPromoForm("new") : setCouponForm("new"))}><Plus size={16} /> New</button>}
      </header>
      <ErrorNote text={err} />
      <nav className="ob-tabs" aria-label="Marketing views">
        {TABS.map(([k, label, n]) => <button key={k} className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}{n !== undefined && <span>{n}</span>}</button>)}
      </nav>

      {tab === "banner" && <CampaignScenes canEdit={edit} />}

      {pendingPromos.length + pendingCoupons.length > 0 && (tab === "campaigns" || tab === "coupons") && (
        <div className="ob-wait" role="status"><b>{pendingPromos.length + pendingCoupons.length}</b>
          <span><strong>Waiting for you</strong><small>{pendingPromos.length > 0 && `${pendingPromos.length} campaign${pendingPromos.length === 1 ? "" : "s"}`}{pendingPromos.length > 0 && pendingCoupons.length > 0 && " and "}{pendingCoupons.length > 0 && `${pendingCoupons.length} coupon${pendingCoupons.length === 1 ? "" : "s"}`}</small></span>
          <button className="ord-b main" onClick={() => setTab("approvals")}>Review</button>
        </div>)}

      {tab === "campaigns" && <>
        <div className="mk-views" role="group" aria-label="View"><button className={view === "list" ? "on" : ""} onClick={() => setView("list")}>List</button><button className={view === "timeline" ? "on" : ""} onClick={() => setView("timeline")}>Timeline</button></div>
        {view === "timeline" ? <Timeline rows={found.length ? found : rows} /> : found.length === 0 ? <div className="ord-empty"><Megaphone size={26} /><b>{promos.loading ? "Loading…" : rows.length ? "No campaign matches" : "No campaigns yet"}</b>{!rows.length && !promos.loading && <small>Create your first sale, flash sale or Buy X Get Y.</small>}</div> : GROUPS.map(([title, sts]) => {
          const list = found.filter(r => sts.includes(r.status)); if (!list.length) return null;
          return <section key={title} className="ob-group"><h2>{title} <span>{list.length}</span></h2><div className="ob-list">{list.map(campaignRow)}</div></section>;
        })}
        <p className="su-muted" style={{ marginTop: 14 }}>Sales put the discounted price on each product, so the storefront shows it and quotes use it. Buy X Get Y adds free units when a request is priced. A product can be in only one promotion at a time. Wholesale prices are never changed.</p>
      </>}

      {tab === "approvals" && <>
        {pendingPromos.length + pendingCoupons.length === 0 ? <div className="ord-empty"><CheckCircle2 size={26} /><b>Nothing is waiting for approval</b></div> : <>
          {pendingPromos.length > 0 && <div className="ob-list">{pendingPromos.map(campaignRow)}</div>}
          {pendingCoupons.length > 0 && <div className="ob-list" style={{ marginTop: pendingPromos.length ? 14 : 0 }}>{pendingCoupons.map(couponRow)}</div>}
        </>}
        <p className="su-muted" style={{ marginTop: 14 }}>Approving checks again that the campaign does not overlap another one. A campaign with a future start time becomes Scheduled; otherwise it goes live now.</p>
      </>}

      {tab === "coupons" && <>
        {couponShown.length === 0 ? <div className="ord-empty"><Ticket size={26} /><b>{coupons.loading ? "Loading…" : crow.length ? "No coupon matches" : "No coupons yet"}</b></div> : (
          <div className="ob-list">{couponShown.map(couponRow)}</div>
        )}
        <p className="su-muted" style={{ marginTop: 14 }}>Customers type a code on the request form. The discount comes off when the request is priced and shows on the quote, order and sale. Orders, discount and revenue count only paid sales.</p>
      </>}

      {tab === "featured" && <Featured edit={edit} products={products.filter(p => p.active).map(p => ({ id: p.id, name: p.name }))} suppliers={sups.data ?? []} on={feat.data ?? []} search={s} onChange={feat.reload} />}

      {tab === "analytics" && <>
        <div className="an-kpis">
          <div><span className="an-ic blue"><Megaphone size={16} /></span><b>{rows.filter(r => r.started_at).length}</b><small>Campaigns run</small></div>
          <div><span className="an-ic green"><BarChart3 size={16} /></span><b>{etb(revenue)}</b><small>Revenue from promoted products</small></div>
          <div><span className="an-ic gold"><Zap size={16} /></span><b>{(pres.data ?? []).reduce((a, r) => a + Number(r.units), 0)}</b><small>Units sold on promotion</small></div>
          <div><span className="an-ic red"><Gift size={16} /></span><b>{(pres.data ?? []).reduce((a, r) => a + Number(r.free_units), 0)}</b><small>Free units given</small></div>
        </div>

        <section className="an-sec"><h2>Revenue by campaign</h2>
          {topResults.length === 0 ? <p className="an-empty">Results appear here once a campaign has run and its products have paid sales.</p> : <div className="an-card">{topResults.map(({ r, res }) => (
            <div className="an-row" key={r.id}>
              <div className="an-l"><b>{r.name}</b><small>{Number(res.units)} units · {Number(res.orders)} orders</small></div>
              <b className="an-v">{etb(res.revenue)}</b>
              <div className="an-bar"><i style={{ width: `${Math.max(3, (Number(res.revenue) / maxRev) * 100)}%` }} /></div>
            </div>))}</div>}
        </section>

        <section className="an-sec"><h2>Before and during</h2>
          {(lifts.data ?? []).length === 0 ? <p className="an-empty">Appears after a campaign has run.</p> : <div className="an-card">{(lifts.data ?? []).map(l => {
            const r = rows.find(x => x.id === l.promotion_id); if (!r) return null;
            const b = Number(l.before_revenue), d = Number(l.during_revenue), pct = b > 0 ? Math.round(((d - b) / b) * 100) : null;
            return (
              <div className="an-row lift" key={l.promotion_id}>
                <div className="an-l"><b>{r.name}</b><small>{Number(l.run_days)} days · {Number(l.before_units)} to {Number(l.during_units)} units</small></div>
                <div className="an-cmp"><small>{etb(b)}</small><b>{etb(d)}</b></div>
                <em className={`an-pill ${pct === null ? "" : pct >= 0 ? "up" : "down"}`}>{pct === null ? (d > 0 ? "New" : "—") : `${pct > 0 ? "+" : ""}${pct}%`}</em>
              </div>); })}</div>}
          <p className="an-note">Paid sales of the campaign's products while it was live, against the same number of days just before it started. Seasons and holidays also move sales.</p>
        </section>

        <section className="an-sec"><h2>Coupons</h2>
          {crow.length === 0 ? <p className="an-empty">No coupons yet.</p> : <div className="an-card">{crow.map(c => { const x = cr.get(c.id), req = Number(x?.uses ?? 0), ord = Number(x?.orders ?? 0); return (
            <div className="an-row" key={c.id}>
              <div className="an-l"><b className="an-code">{c.code}</b><small>{req} requests · {ord} orders</small></div>
              <b className="an-v">{etb(x?.discount ?? 0)} <small>given</small></b>
              <div className="an-bar"><i style={{ width: `${req > 0 ? Math.max(3, Math.min(100, (ord / req) * 100)) : 0}%` }} /></div>
            </div>); })}</div>}
          <p className="an-note">The bar shows how many requests with the code became orders.</p>
        </section>
      </>}

      {promoForm && <Modal title={promoForm === "new" || !promoForm.id ? "New campaign" : "Edit campaign"} kicker="MARKETING" onClose={() => setPromoForm(null)}>
        <CampaignForm role="admin" initial={promoForm === "new" ? null : promoForm} products={productOpts} categories={categories.map(c => ({ id: c.id, name: c.name }))} suppliers={sups.data ?? []}
          onCancel={() => setPromoForm(null)} onDone={() => { setPromoForm(null); reloadAll(); }} />
      </Modal>}
      {couponForm && <Modal title={couponForm === "new" || !couponForm.id ? "New coupon" : "Edit coupon"} kicker="MARKETING" onClose={() => setCouponForm(null)}>
        <CouponForm role="admin" initial={couponForm === "new" ? null : couponForm} onCancel={() => setCouponForm(null)} onDone={() => { setCouponForm(null); reloadAll(); }} />
      </Modal>}
      {reject && <Modal title={`Reject ${reject.name}`} kicker="APPROVALS" onClose={() => setReject(null)}>
        <form className="pm-form" onSubmit={e => { e.preventDefault(); const r = reject; void (r.kind === "promo" ? act : cact)(r.id, "reject", "Sent back to the supplier.", reason).then(ok => { if (ok) setReject(null); }); }}>
          <label>Reason the supplier will see<textarea required rows={3} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. The discount is too deep for this product" /></label>
          <div className="pm-foot"><button type="button" className="ord-b" onClick={() => setReject(null)}>Cancel</button><button className="ord-b main" disabled={busy || !reason.trim()}>Send back</button></div>
        </form>
      </Modal>}
    </div>
  );
}

/** Featured products and stores: the public homepage shows these first. */
function Featured({ edit, products, suppliers, on, search, onChange }: { edit: boolean; products: { id: string; name: string }[]; suppliers: Supplier[]; on: { kind: string; ref_id: string }[]; search: string; onChange: () => void }) {
  const { busy, run } = useAction();
  const [q, setQ] = useState("");
  const isOn = (kind: string, id: string) => on.some(x => x.kind === kind && x.ref_id === id);
  const toggle = (kind: "product" | "supplier", id: string, next: boolean) => run(async () => { await rpc("set_featured", { p_kind: kind, p_id: id, p_on: next }); onChange(); }, next ? "Featured on the homepage." : "Removed from featured.");
  const term = (q || search).toLowerCase();
  const prods = products.filter(p => p.name.toLowerCase().includes(term)).sort((a, b) => Number(isOn("product", b.id)) - Number(isOn("product", a.id))).slice(0, 40);
  const row = (kind: "product" | "supplier", id: string, name: string) => { const f = isOn(kind, id); return (
    <li key={id} className={f ? "on" : ""}><span>{name}</span><button disabled={!edit || busy} aria-pressed={f} aria-label={f ? `Remove ${name} from featured` : `Feature ${name}`} onClick={() => void toggle(kind, id, !f)}><Star size={17} fill={f ? "currentColor" : "none"} /></button></li>
  ); };
  return (
    <div className="pm-feat">
      <section className="pm-panel"><h3>Featured stores <small>{on.filter(x => x.kind === "supplier").length} chosen</small></h3>
        {suppliers.length === 0 ? <p className="su-muted">No approved suppliers yet.</p> : <ul>{suppliers.map(s => row("supplier", s.id, s.name))}</ul>}</section>
      <section className="pm-panel"><h3>Featured products <small>{on.filter(x => x.kind === "product").length} chosen</small></h3>
        <input className="pm-find" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a product" aria-label="Find a product" />
        <ul>{prods.map(p => row("product", p.id, p.name))}</ul>
        {prods.length === 0 && <p className="su-muted">No product matches.</p>}</section>
    </div>
  );
}

/** Campaigns as bars on a calendar: three days back to forty days ahead. */
function Timeline({ rows }: { rows: Promo[] }) {
  const day = 86400e3, from = new Date(); from.setHours(0, 0, 0, 0); const t0 = from.getTime() - 3 * day, span = 43 * day;
  const items = rows.map(r => {
    const a = r.starts_at ?? r.started_at, b = r.ends_at;
    if (!a && !b) return null;
    const s = a ? new Date(a).getTime() : t0, e = b ? new Date(b).getTime() : t0 + span;
    if (e < t0 || s > t0 + span || r.status === "draft") return null;
    const l = Math.max(0, ((s - t0) / span) * 100), w = Math.max(1.5, ((Math.min(e, t0 + span) - Math.max(s, t0)) / span) * 100);
    return { r, l, w };
  }).filter(Boolean) as { r: Promo; l: number; w: number }[];
  const ticks = Array.from({ length: 7 }, (_, i) => new Date(t0 + i * 7 * day));
  const now = ((Date.now() - t0) / span) * 100;
  if (items.length === 0) return <div className="ord-empty"><CalendarClock size={26} /><b>Nothing scheduled in this window</b><small>Campaigns with dates show here, from 3 days back to 40 days ahead.</small></div>;
  return (
    <div className="mk-tl" aria-label="Campaign timeline">
      <div className="mk-tl-h">{ticks.map((d, i) => <span key={i} style={{ left: `${((d.getTime() - t0) / span) * 100}%` }}>{d.toLocaleDateString([], { month: "short", day: "numeric" })}</span>)}</div>
      <div className="mk-tl-b"><i className="now" style={{ left: `${now}%` }} />
        {items.map(({ r, l, w }) => <div className="mk-tl-r" key={r.id}><span className={`mk-tl-bar ${r.status}`} style={{ left: `${l}%`, width: `${w}%` }} title={`${r.name}: ${windowText(r)}`}><b>{r.name}</b></span></div>)}
      </div>
    </div>
  );
}
