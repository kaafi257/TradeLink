import { useEffect, useState, type CSSProperties } from "react";
import { Building2, Check, Globe, Lock, ShieldCheck, Table2, UserCog, Warehouse } from "lucide-react";
import { PageHeading } from "../../components/ui";
import { PERMISSIONS, errorText, requireSupabase, type Role } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { Tabs } from "../suite";
import MenuPreview from "./MenuPreview";
import { MENU_ON } from "../nav";
import "./settingsPro.css";

const ROLES: Role[] = ["manager", "sales", "inventory", "delivery", "dispatcher", "marketing", "finance", "staff"];
const ROLE: Record<string, { label: string; hint: string; color: string }> = {
  manager: { label: "Manager", hint: "Runs daily operations across orders, products and the team.", color: "#1b6fc4" },
  sales: { label: "Sales", hint: "Handles orders, quotations and customers.", color: "#12a06b" },
  inventory: { label: "Inventory", hint: "Keeps products and stock accurate.", color: "#e08a00" },
  delivery: { label: "Driver", hint: "Uses the driver app to pick up and deliver orders.", color: "#2f8fd8" },
  dispatcher: { label: "Delivery manager", hint: "Assigns drivers and follows every delivery live.", color: "#0f8f8f" },
  marketing: { label: "Marketing manager", hint: "Runs campaigns, coupons, social media and promotion.", color: "#c2417a" },
  finance: { label: "Finance", hint: "Sees payments, payouts and money reports.", color: "#b0551e" },
  staff: { label: "Staff", hint: "Basic access to the pages shared with all staff.", color: "#6b7a90" },
};
/** Permissions grouped by the kind of work, so a long list reads as a few short ones. */
const GROUPS: { title: string; keys: string[] }[] = [
  { title: "Quotations and orders", keys: ["quotes.price", "quotes.convert", "orders.cancel", "sales.record"] },
  { title: "Deliveries", keys: ["deliveries.assign", "deliveries.update"] },
  { title: "Products and stock", keys: ["products.edit", "stock.adjust", "catalogue.manage"] },
  { title: "Suppliers", keys: ["verification.manage"] },
  { title: "Money", keys: ["payments.verify", "payments.view", "payments.manage", "commissions.manage"] },
  { title: "Customers and website", keys: ["support.manage", "returns.manage", "reviews.moderate", "marketing.manage", "website.manage"] },
  { title: "Reports", keys: ["reports.view", "reports.sensitive"] },
  { title: "Staff menu: pages shown", keys: ["menu.todo", "menu.reports", "menu.activity", "menu.products", "menu.categories", "menu.suppliers", "menu.quotations", "menu.orders", "menu.deliveries", "menu.inventory", "menu.sales", "menu.customers", "menu.communication", "menu.staff", "menu.settings"] },
  { title: "Driver app", keys: ["driver.earn", "driver.drive", "driver.report"] },
];
const isMenuKey = (k: string) => k.startsWith("menu.") || k.startsWith("driver.");

export default function SettingsPage() {
  const { profile, notify, reload } = useAdmin();
  const [granted, setGranted] = useState<Set<string> | null>(null);
  const [tab, setTab] = useState<"access" | "compare" | "general">("access");
  const [role, setRole] = useState<Role>("manager");
  const [busy, setBusy] = useState<string | null>(null);
  const isOwner = profile.role === "owner";
  const key = (r: string, p: string) => `${r}|${p}`;

  const load = async () => {
    const { data, error } = await requireSupabase().from("role_permissions").select("role, permission");
    if (error) { notify(errorText(error, "Could not load permissions")); return; }
    setGranted(new Set((data ?? []).map(r => key(r.role as string, r.permission as string))));
  };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The switch moves at once; if the database refuses, it moves back and says why.
  const toggle = async (r: Role, permission: string, on: boolean) => {
    const k = key(r, permission);
    setBusy(k);
    setGranted(g => { const n = new Set(g ?? []); if (on) n.add(k); else n.delete(k); return n; });
    try {
      const t = requireSupabase().from("role_permissions");
      const { error } = on ? await t.insert({ role: r, permission }) : await t.delete().eq("role", r).eq("permission", permission);
      if (error) throw error;
      await reload();
    } catch (e) { notify(errorText(e, "Could not change the permission")); await load(); }
    finally { setBusy(null); }
  };

  const label = new Map(PERMISSIONS.map(p => [p.key, p.label]));
  const listed = new Set(GROUPS.flatMap(g => g.keys));
  const groups = [...GROUPS.map(g => ({ ...g, keys: g.keys.filter(k => label.has(k)) })), { title: "Other", keys: PERMISSIONS.map(p => p.key).filter(k => !listed.has(k)) }].filter(g => g.keys.length);
  const count = (r: string) => PERMISSIONS.filter(p => granted?.has(key(r, p.key))).length;
  const ri = ROLE[role];
  const menuReady = !!granted && [...granted].some(k => k.endsWith(`|${MENU_ON}`));
  const has = (p: string) => !!granted?.has(key(role, p));

  return (
    <div className="stp">
      <PageHeading title="Settings" sub="Business details, and what each role is allowed to do." />
      <Tabs label="Settings sections" value={tab} onChange={setTab} tabs={[
        { id: "access", label: "Roles & access", icon: <UserCog /> },
        { id: "compare", label: "Compare roles", icon: <Table2 /> },
        { id: "general", label: "Business", icon: <Building2 /> },
      ]} />

      {tab !== "general" && (
        <p className={`stp-lock ${isOwner ? "" : "on"}`}>
          {isOwner ? <><ShieldCheck size={16} /> You are the owner. Changes save as soon as you switch them.</> : <><Lock size={16} /> Only the owner can change permissions. You can see what each role is allowed to do.</>}
        </p>
      )}

      {tab === "access" && (
        <div className="stp-wrap">
          <div className="stp-roles" role="tablist" aria-label="Choose a role">
            {ROLES.map(r => (
              <button key={r} role="tab" aria-selected={role === r} className={role === r ? "on" : ""} style={{ "--rc": ROLE[r].color } as CSSProperties} onClick={() => setRole(r)}>
                <i /><b>{ROLE[r].label}</b><small>{granted ? `${count(r)} of ${PERMISSIONS.length}` : "…"}</small>
              </button>))}
          </div>
          <section className="stp-panel" style={{ "--rc": ri.color } as CSSProperties}>
            <header><span className="stp-dot" /><div><h3>{ri.label}</h3><p>{ri.hint} Switch a page on and it appears in this role's menu at once; switch it off and it disappears.</p></div></header>
            {granted && !menuReady && <p className="stp-lock on"><Lock size={16} /> Menu switches turn on after migration 0079 is run in Supabase. Until then every role keeps its usual pages.</p>}
            {groups.filter(g => role === "delivery" ? g.title !== "Staff menu: pages shown" || false : g.title !== "Driver app").map(g => (
              <fieldset key={g.title} className="stp-group">
                <legend>{g.title}</legend>
                {g.keys.map(k => {
                  const on = granted?.has(key(role, k)) ?? false;
                  return (
                    <label key={k} className={`stp-row${on ? " on" : ""}`}>
                      <span>{label.get(k) ?? k}</span>
                      <input type="checkbox" role="switch" checked={on} disabled={!isOwner || granted === null || busy === key(role, k) || (isMenuKey(k) && !menuReady)} onChange={e => void toggle(role, k, e.target.checked)} />
                      <em aria-hidden="true">{on && <Check size={13} />}</em>
                    </label>);
                })}
              </fieldset>))}
          </section>
          <MenuPreview role={role} has={has} label={ri.label.toLowerCase()} />
        </div>
      )}

      {tab === "compare" && (
        <div className="table-panel">
          <div className="table-scroll"><table className="rt rt-m">
            <thead><tr><th>Action</th>{ROLES.map(r => <th key={r}>{ROLE[r].label}</th>)}</tr></thead>
            <tbody>{PERMISSIONS.map(p => (
              <tr key={p.key}><td data-label="Action">{p.label}</td>{ROLES.map(r => (
                <td key={r} data-label={ROLE[r].label}><input type="checkbox" aria-label={`${ROLE[r].label}: ${p.label}`} disabled={!isOwner || granted === null || (isMenuKey(p.key) && !menuReady)} checked={granted?.has(key(r, p.key)) ?? false} onChange={e => void toggle(r, p.key, e.target.checked)} /></td>
              ))}</tr>
            ))}</tbody>
          </table></div>
        </div>
      )}

      {tab === "general" && (
        <div className="settings-grid">
          <div className="setting-card"><span className="sc-ico"><Building2 /></span><div><h3>Business</h3><p>Ashawa Online Food Wholesale</p></div></div>
          <div className="setting-card"><span className="sc-ico"><Globe /></span><div><h3>Region</h3><p>ETB · English</p></div></div>
          <div className="setting-card"><span className="sc-ico"><Warehouse /></span><div><h3>Warehouse</h3><p>Central</p></div></div>
          <div className="setting-card"><span className="sc-ico"><ShieldCheck /></span><div><h3>Security</h3><p>Role-based access</p></div></div>
        </div>
      )}
    </div>
  );
}
