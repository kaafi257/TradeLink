import { Navigate, useSearchParams } from "react-router-dom";
import { Building2, PackageCheck, ShieldCheck } from "lucide-react";
import { useAdmin } from "../AdminData";
import Suppliers from "./Suppliers";
import SupplierOps from "./SupplierOps";
import Verification from "./Verification";
import "./supplierHub.css";

type Tab = "suppliers" | "verification" | "operations";

/** One home for everything about suppliers: the directory, identity checks, and their products and purchase orders. */
export default function SupplierHub() {
  const { profile, can } = useAdmin();
  const [params, setParams] = useSearchParams();
  const staff = profile.role === "owner" || profile.role === "manager";
  const tabs = [
    { id: "suppliers" as Tab, label: "Suppliers", hint: "Directory and approvals", Icon: Building2, show: ["owner", "manager", "inventory"].includes(profile.role) },
    { id: "verification" as Tab, label: "Verification", hint: "Documents and identity", Icon: ShieldCheck, show: can("verification.manage") },
    { id: "operations" as Tab, label: "Operations", hint: "Products and purchase orders", Icon: PackageCheck, show: staff },
  ].filter(t => t.show);
  const want = params.get("tab") as Tab | null;
  if (!tabs.length) return <Navigate to="/admin" replace />;   // no section of this page is open to this role
  const tab = tabs.find(t => t.id === want)?.id ?? tabs[0].id;
  return (
    <div className="sh">
      <nav className="sh-tabs" role="tablist" aria-label="Supplier sections">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? "on" : ""} onClick={() => setParams(t.id === "suppliers" ? {} : { tab: t.id }, { replace: true })}>
            <span><t.Icon size={18} /></span><b>{t.label}</b><small>{t.hint}</small>
          </button>
        ))}
      </nav>
      {tab === "suppliers" && <Suppliers />}
      {tab === "verification" && <Verification />}
      {tab === "operations" && <SupplierOps />}
    </div>
  );
}
