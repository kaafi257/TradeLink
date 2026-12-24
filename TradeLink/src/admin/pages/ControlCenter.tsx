import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity as ActivityIcon, AlertTriangle, ArrowUpRight, Box, Building2, FileQuestion, HandCoins, Percent, RotateCcw, UserRoundCog, Globe, LayoutGrid, Settings as SettingsIcon, Shirt, ShieldCheck, ShoppingBag, Truck, Wallet, type LucideIcon } from "lucide-react";
import { requireSupabase, supabase } from "../../lib/supabase";
import { useSiteControls, type SiteKey } from "../../lib/siteControls";
import { listAccounts, startActAs, type Account } from "../../lib/viewAs";
import { useAdmin } from "../AdminData";
import { activityIcon, ago } from "../Records";
import "./control.css";

type Counts = { suppliers: number | null; pendingSuppliers: number | null; online: number | null; slides: number | null; promos: number | null; payments: number | null; returns: number | null };
const none: Counts = { suppliers: null, pendingSuppliers: null, online: null, slides: null, promos: null, payments: null, returns: null };

type Stat = [label: string, value: number | null | undefined, hot?: boolean];
type Site = { key: string; sw?: SiteKey; name: string; icon: LucideIcon; stats: Stat[]; open: string; manage: string; external?: boolean };

function Card({ s, on, busy, toggle }: { s: Site; on: boolean; busy: boolean; toggle: () => void }) {
  const Icon = s.icon;
  return (
    <article className="cc-card">
      <header><span className="cc-ic"><Icon size={20} /></span><h3>{s.name}</h3>
        {s.sw && <button type="button" role="switch" aria-checked={on} aria-label={`${s.name} is ${on ? "on" : "off"}`} className={`cc-sw${on ? " on" : ""}`} disabled={busy} onClick={toggle}><i /></button>}
      </header>
      <dl>{s.stats.map(([l, v, hot]) => (
        <div key={l} className={hot && v ? "hot" : ""}><dd>{v === null || v === undefined ? "–" : v.toLocaleString()}</dd><dt>{l}</dt></div>
      ))}</dl>
      <footer>
        <a className="cc-open" href={s.open} target="_blank" rel="noreferrer" aria-label={`Open ${s.name} site`}>Open site <ArrowUpRight size={15} /></a>
        <Link className="cc-manage" to={s.manage}>Manage</Link>
      </footer>
    </article>
  );
}

type Who = "suppliers" | "drivers" | "customers";
const WHO: [Who, string][] = [["suppliers", "Supplier"], ["drivers", "Driver"], ["customers", "Customer"]];

/** Pick a supplier, driver or customer and work inside their account. Starting and stopping are written to the Activity Log. */
function ActAs() {
  const { notify } = useAdmin();
  const [all, setAll] = useState<Record<Who, Account[]> | null>(null);
  const [who, setWho] = useState<Who>("suppliers");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => { listAccounts().then(setAll).catch(e => notify(e instanceof Error ? e.message : "Could not load accounts")); }, [notify]);
  const rows = (all?.[who] ?? []).filter(a => `${a.name} ${a.email}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 30);
  const go = async (a: Account) => {
    if (!window.confirm(`Act as ${a.name || a.email}? You will work inside their account and what you change is real. Exit any time from the bar at the top.`)) return;
    setBusy(a.id);
    try { await startActAs(a); } catch (e) { setBusy(""); notify(e instanceof Error ? e.message : "Could not open that account"); }
  };
  return (
    <section className="cc-card cc-act">
      <header><span className="cc-ic"><UserRoundCog size={20} /></span><h3>Act as</h3></header>
      <div className="cc-tabs" role="tablist">{WHO.map(([k, l]) => <button key={k} role="tab" aria-selected={who === k} className={who === k ? "on" : ""} onClick={() => setWho(k)}>{l}{all ? ` (${all[k].length})` : ""}</button>)}</div>
      <input className="cc-q" placeholder="Search name or email" aria-label="Search accounts" value={q} onChange={e => setQ(e.target.value)} />
      <ul className="cc-list">
        {!all && <li className="cc-empty">Loading…</li>}
        {all && rows.length === 0 && <li className="cc-empty">No accounts found</li>}
        {rows.map(a => <li key={a.id}><span><b>{a.name || a.email}</b>{a.name && <small>{a.email}</small>}</span><button className="cc-open" disabled={!!busy} onClick={() => void go(a)}>{busy === a.id ? "Opening…" : "Act as"}</button></li>)}
      </ul>
    </section>
  );
}

/** Super admin only: one place that shows every Ashawa Online site with its real, live numbers. */
export default function ControlCenter(): ReactNode {
  const { products, industries, categories, orders, quotes, staff, deliveries, newQuoteCount, activities, loading } = useAdmin();
  const L = <T,>(v: T): T | null => (loading ? null : v);   // show a dash while the data is still loading, never a false zero
  const [c, setC] = useState<Counts>(none);
  const { map, reload } = useSiteControls();
  const { notify } = useAdmin();
  const [busy, setBusy] = useState<string | null>(null);
  const flip = async (k: SiteKey, name: string, on: boolean) => {
    if (on && !window.confirm(`Switch ${name} off? Visitors will see a pause notice until you switch it back on.`)) return;
    setBusy(k);
    const { error } = await requireSupabase().rpc("set_site_enabled", { p_site: k, p_enabled: !on, p_message: null });
    setBusy(null);
    if (error) { notify(error.message); return; }
    await reload(); notify(`${name} is now ${on ? "off" : "on"}`);
  };

  useEffect(() => {
    const db = supabase; if (!db) return;
    let off = false;
    const n = (r: { count: number | null; error: unknown }) => (r.error ? null : r.count ?? 0);
    void Promise.all([
      db.from("suppliers").select("id", { count: "exact", head: true }).eq("status", "approved"),
      db.from("suppliers").select("id", { count: "exact", head: true }).eq("status", "pending"),
      db.from("delivery_agents").select("id", { count: "exact", head: true }).neq("status", "offline"),
      db.from("campaign_slides").select("id", { count: "exact", head: true }).eq("active", true),
      db.from("promotions").select("id", { count: "exact", head: true }).eq("status", "active"),
      db.from("payments").select("id", { count: "exact", head: true }).eq("status", "submitted"),
      db.from("returns_disputes").select("id", { count: "exact", head: true }).not("status", "in", "(rejected,resolved)"),
    ]).then(([s, p, o, sl, pr, pay, ret]) => { if (!off) setC({ suppliers: n(s), pendingSuppliers: n(p), online: n(o), slides: n(sl), promos: n(pr), payments: n(pay), returns: n(ret) }); });
    return () => { off = true; };
  }, []);

  const fashionIds = new Set(industries.filter(i => i.storefront === "fashion").map(i => i.id));
  const fashionCats = new Set(categories.filter(k => fashionIds.has(k.industry_id)).map(k => k.id));
  const clothing = products.filter(p => p.category_id && fashionCats.has(p.category_id)).length;
  const otherIndustries = industries.filter(i => i.storefront !== "fashion");
  const openOrders = orders.filter(o => !["delivered", "completed", "cancelled"].includes(o.status)).length;
  const active = deliveries.filter(d => ["assigned", "in_transit"].includes(d.status)).length;
  const team = staff.filter(m => m.active).length;
  const unassigned = deliveries.filter(d => !d.assigned_to && !["delivered", "cancelled", "failed"].includes(d.status)).length;
  const attention: { Icon: LucideIcon; label: string; n: number | null; to: string }[] = [
    { Icon: Building2, label: "Suppliers waiting for review", n: c.pendingSuppliers, to: "/admin/suppliers" },
    { Icon: Wallet, label: "Payments to verify", n: c.payments, to: "/admin/payments" },
    { Icon: RotateCcw, label: "Open returns and disputes", n: c.returns, to: "/admin/returns" },
    { Icon: Truck, label: "Deliveries without a driver", n: L(unassigned), to: "/admin/deliveries" },
    { Icon: FileQuestion, label: "New quote requests", n: L(newQuoteCount), to: "/admin/quotations" },
  ];
  const todo = attention.filter(a => a.n);
  const roles = Object.entries(staff.filter(m => m.active).reduce<Record<string, number>>((a, m) => { a[m.role] = (a[m.role] ?? 0) + 1; return a; }, {}));

  const sites: Site[] = [
    { key: "market", sw: "marketplace", name: "Marketplace", icon: ShoppingBag, open: "/", manage: "/admin/products",
      stats: [["Products", L(products.length)], ["Open orders", L(openOrders), true], ["New quotes", L(newQuoteCount), true]] },
    { key: "clothing", sw: "clothing", name: "Clothing store", icon: Shirt, open: "/clothing", manage: "/admin/products",
      stats: [["Products", L(clothing)], ["Categories", L(fashionCats.size)]] },
    { key: "industry", name: "Industry stores", icon: LayoutGrid, open: "/", manage: "/admin/categories",
      stats: [["Industries", L(otherIndustries.filter(i => (i as { active?: boolean }).active !== false).length)], ["Categories", L(categories.length - fashionCats.size)]] },
    { key: "supplier", sw: "supplier", name: "Supplier portal", icon: Building2, open: "/supplier", manage: "/admin/suppliers",
      stats: [["Approved", c.suppliers], ["Waiting review", c.pendingSuppliers, true]] },
    { key: "driver", sw: "driver", name: "Driver app", icon: Truck, open: "/admin/deliveries", manage: "/admin/deliveries",
      stats: [["Drivers online", c.online], ["On the road", L(active)]] },
    { key: "studio", name: "Website & promotions", icon: Globe, open: "/", manage: "/admin/website",
      stats: [["Home slides", c.slides], ["Live promotions", c.promos]] },
    { key: "admin", name: "Admin", icon: ShieldCheck, open: "/admin", manage: "/admin/staff",
      stats: [["Active staff", L(team)], ["Quotes", L(quotes.length)]] },
  ];

  return (
    <div className="cc">
      <div className="cc-head">
        <span className="cc-ic big"><Box size={22} /></span>
        <div><h2>Control Center</h2><p>Every Ashawa Online site, live. Open a site or jump into its settings.</p></div>
      </div>
      <section className="cc-card cc-attn" aria-label="Needs attention">
        <header><span className="cc-ic"><AlertTriangle size={20} /></span><h3>Needs attention</h3></header>
        {loading && c.payments === null ? <p className="cc-empty">Checking…</p> : todo.length === 0 ? <p className="cc-ok">All clear. Nothing is waiting for you.</p> : (
          <ul className="cc-todo">{todo.map(a => <li key={a.label}><Link to={a.to}><span className="ic"><a.Icon size={18} /></span><b>{a.label}</b><em>{a.n}</em><ArrowUpRight size={16} /></Link></li>)}</ul>)}
      </section>
      <div className="cc-two">
        <section className="cc-card" aria-label="Recent activity">
          <header><span className="cc-ic"><ActivityIcon size={20} /></span><h3>Recent activity</h3><Link className="cc-more" to="/admin/activity">Full log</Link></header>
          {activities.length === 0 ? <p className="cc-empty">{loading ? "Loading…" : "No activity yet"}</p> : (
            <ul className="cc-feed">{activities.slice(0, 10).map(a => <li key={a.id}><span className="ic">{activityIcon(a.description)}</span><span className="tx"><b>{a.description}</b><small>{a.actor_name || "System"}</small></span><time>{ago(a.created_at)}</time></li>)}</ul>)}
        </section>
        <section className="cc-card" aria-label="Quick controls">
          <header><span className="cc-ic"><ShieldCheck size={20} /></span><h3>Quick controls</h3></header>
          <div className="cc-roles">{roles.length === 0 ? <small>{loading ? "Loading…" : "No active staff"}</small> : roles.map(([r, n]) => <span key={r}><b>{n}</b>{r}</span>)}</div>
          <div className="cc-links">
            <Link to="/admin/staff"><HandCoins size={18} />Staff and roles</Link>
            <Link to="/admin/commissions"><Percent size={18} />Commissions</Link>
            <Link to="/admin/activity"><ActivityIcon size={18} />Activity log</Link>
            <Link to="/admin/settings"><SettingsIcon size={18} />Settings</Link>
          </div>
        </section>
      </div>
      <ActAs />
      <div className="cc-grid">{sites.map(s => <Card key={s.key} s={s} on={s.sw ? map[s.sw]?.enabled !== false : true} busy={busy === s.sw} toggle={() => s.sw && void flip(s.sw, s.name, map[s.sw]?.enabled !== false)} />)}</div>
    </div>
  );
}
