import { useEffect, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { Building2, ClipboardList, PackageCheck, ShieldCheck } from "lucide-react";
import { useAdmin } from "../AdminData";
import { requireSupabase } from "../../lib/supabase";
import Suppliers from "./Suppliers";
import SupplierOps from "./SupplierOps";
import Verification from "./Verification";
import "./supplierHub.css";

type Tab = "suppliers" | "verification" | "products" | "orders";
type Counts = Partial<Record<Tab, number>>;

/** Waiting items for each section, so the person sees what needs a decision before opening anything. */
function useCounts(tab: Tab, staff: boolean, canVerify: boolean): Counts {
  const [c, setC] = useState<Counts>({});
  useEffect(() => {
    let live = true;
    (async () => {
      const db = requireSupabase();
      const n = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { const r = await q; return r.error ? 0 : r.count ?? 0; };
      const head = { count: "exact" as const, head: true };
      const [pending, all, verified, products, orders] = await Promise.all([
        n(db.from("suppliers").select("id", head).eq("status", "pending")),
        canVerify ? n(db.from("suppliers").select("id", head)) : 0,
        canVerify ? n(db.from("supplier_checks").select("supplier_id", head).not("verified_at", "is", null)) : 0,
        staff ? n(db.from("supplier_products").select("id", head).eq("status", "pending")) : 0,
        staff ? n(db.from("purchase_orders").select("id", head).not("status", "in", "(delivered,cancelled,rejected)")) : 0,
      ]);
      if (live) setC({ suppliers: pending, verification: Math.max(0, all - verified), products, orders });
    })().catch(() => undefined);
    return () => { live = false; };
  }, [tab, staff, canVerify]);
  return c;
}

/** One home for everything about suppliers, in the order the work happens: applications, identity checks, product approvals, purchase orders. */
export default function SupplierHub() {
  const { profile, can } = useAdmin();
  const [params, setParams] = useSearchParams();
  const staff = profile.role === "owner" || profile.role === "manager";
  const tabs = [
    { id: "suppliers" as Tab, label: "Suppliers", hint: "Applications and directory", Icon: Building2, show: ["owner", "manager", "inventory"].includes(profile.role), todo: "to approve" },
    { id: "verification" as Tab, label: "Verification", hint: "Check documents and identity", Icon: ShieldCheck, show: can("verification.manage"), todo: "to verify" },
    { id: "products" as Tab, label: "Products", hint: "Approve what they sell", Icon: PackageCheck, show: staff, todo: "to approve" },
    { id: "orders" as Tab, label: "Orders", hint: "Purchase orders for stores", Icon: ClipboardList, show: staff, todo: "open" },
  ].filter(t => t.show);
  const raw = params.get("tab");
  const want = (raw === "operations" ? "products" : raw) as Tab | null;   // old links used "operations"
  const tab = tabs.find(t => t.id === want)?.id ?? tabs[0]?.id ?? "suppliers";
  const counts = useCounts(tab, staff, can("verification.manage"));
  if (!tabs.length) return <Navigate to="/admin" replace />;   // no section of this page is open to this role
  return (
    <div className="sh">
      <nav className="sh-tabs" role="tablist" aria-label="Supplier sections">
        {tabs.map(t => {
          const n = counts[t.id] ?? 0;
          return (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setParams(t.id === "suppliers" ? {} : { tab: t.id }, { replace: true })}>
              <span><t.Icon size={18} /></span>
              <b>{t.label}{n > 0 && <i className={t.id === "orders" ? "calm" : ""}>{n}</i>}</b>
              <small>{n > 0 ? `${n} ${t.todo}` : t.hint}</small>
            </button>);
        })}
      </nav>
      {tab === "suppliers" && <Suppliers />}
      {tab === "verification" && <Verification />}
      {tab === "products" && <SupplierOps view="products" />}
      {tab === "orders" && <SupplierOps view="orders" />}
    </div>
  );
}
