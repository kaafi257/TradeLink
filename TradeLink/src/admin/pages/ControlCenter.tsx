import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Box, Building2, UserRoundCog, Globe, LayoutGrid, Shirt, ShieldCheck, ShoppingBag, Truck, type LucideIcon } from "lucide-react";
import { requireSupabase, supabase } from "../../lib/supabase";
import { useSiteControls, type SiteKey } from "../../lib/siteControls";
import { listAccounts, startActAs, type Account } from "../../lib/viewAs";
import { useAdmin } from "../AdminData";
import "./control.css";

type Counts = { suppliers: number | null; pendingSuppliers: number | null; online: number | null; slides: number | null; promos: number | null };
const none: Counts = { suppliers: null, pendingSuppliers: null, online: null, slides: null, promos: null };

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
  const { products, industries, categories, orders, quotes, staff, deliveries, newQuoteCount, loading } = useAdmin();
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
    ]).then(([s, p, o, sl, pr]) => { if (!off) setC({ suppliers: n(s), pendingSuppliers: n(p), online: n(o), slides: n(sl), promos: n(pr) }); });
    return () => { off = true; };
  }, []);

  const fashionIds = new Set(industries.filter(i => i.storefront === "fashion").map(i => i.id));
  const fashionCats = new Set(categories.filter(k => fashionIds.has(k.industry_id)).map(k => k.id));
  const clothing = products.filter(p => p.category_id && fashionCats.has(p.category_id)).length;
  const otherIndustries = industries.filter(i => i.storefront !== "fashion");
  const openOrders = orders.filter(o => !["delivered", "completed", "cancelled"].includes(o.status)).length;
  const active = deliveries.filter(d => ["assigned", "in_transit"].includes(d.status)).length;
  const team = staff.filter(m => m.active).length;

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
      <ActAs />
      <div className="cc-grid">{sites.map(s => <Card key={s.key} s={s} on={s.sw ? map[s.sw]?.enabled !== false : true} busy={busy === s.sw} toggle={() => s.sw && void flip(s.sw, s.name, map[s.sw]?.enabled !== false)} />)}</div>
    </div>
  );
}
