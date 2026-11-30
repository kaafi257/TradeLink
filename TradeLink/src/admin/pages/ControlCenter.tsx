import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Box, Building2, Globe, LayoutGrid, Shirt, ShieldCheck, ShoppingBag, Truck, type LucideIcon } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import "./control.css";

type Counts = { suppliers: number | null; pendingSuppliers: number | null; online: number | null; slides: number | null; promos: number | null };
const none: Counts = { suppliers: null, pendingSuppliers: null, online: null, slides: null, promos: null };

type Stat = [label: string, value: number | null | undefined, hot?: boolean];
type Site = { key: string; name: string; icon: LucideIcon; stats: Stat[]; open: string; manage: string; external?: boolean };

function Card({ s }: { s: Site }) {
  const Icon = s.icon;
  return (
    <article className="cc-card">
      <header><span className="cc-ic"><Icon size={20} /></span><h3>{s.name}</h3></header>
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

/** Super admin only: one place that shows every TradeLink site with its real, live numbers. */
export default function ControlCenter(): ReactNode {
  const { products, industries, categories, orders, quotes, staff, deliveries, newQuoteCount } = useAdmin();
  const [c, setC] = useState<Counts>(none);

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
    { key: "market", name: "Marketplace", icon: ShoppingBag, open: "/", manage: "/admin/products",
      stats: [["Products", products.length], ["Open orders", openOrders, true], ["New quotes", newQuoteCount, true]] },
    { key: "clothing", name: "Clothing store", icon: Shirt, open: "/clothing", manage: "/admin/products",
      stats: [["Products", clothing], ["Categories", fashionCats.size]] },
    { key: "industry", name: "Industry stores", icon: LayoutGrid, open: "/", manage: "/admin/categories",
      stats: [["Industries", otherIndustries.filter(i => (i as { active?: boolean }).active !== false).length], ["Categories", categories.length - fashionCats.size]] },
    { key: "supplier", name: "Supplier portal", icon: Building2, open: "/supplier", manage: "/admin/suppliers",
      stats: [["Approved", c.suppliers], ["Waiting review", c.pendingSuppliers, true]] },
    { key: "driver", name: "Driver app", icon: Truck, open: "/admin/deliveries", manage: "/admin/deliveries",
      stats: [["Drivers online", c.online], ["On the road", active]] },
    { key: "studio", name: "Website & promotions", icon: Globe, open: "/", manage: "/admin/website",
      stats: [["Home slides", c.slides], ["Live promotions", c.promos]] },
    { key: "admin", name: "Admin", icon: ShieldCheck, open: "/admin", manage: "/admin/staff",
      stats: [["Active staff", team], ["Quotes", quotes.length]] },
  ];

  return (
    <div className="cc">
      <div className="cc-head">
        <span className="cc-ic big"><Box size={22} /></span>
        <div><h2>Control Center</h2><p>Every TradeLink site, live. Open a site or jump into its settings.</p></div>
      </div>
      <div className="cc-grid">{sites.map(s => <Card key={s.key} s={s} />)}</div>
    </div>
  );
}
