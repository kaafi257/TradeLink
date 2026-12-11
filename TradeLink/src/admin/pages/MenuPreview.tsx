import { Home, Truck, User, Wallet } from "lucide-react";
import { MENU_ON, NAV, NAV_GROUPS, allowed } from "../nav";
import type { Role } from "../../lib/supabase";

/** What the chosen role will see: the staff side menu, or the driver app's bottom bar. It follows the switches as they move. */
export default function MenuPreview({ role, has, label }: { role: Role; has: (permission: string) => boolean; label: string }) {
  if (role === "delivery") {
    const on = has(MENU_ON);
    const g = (k: string) => !on || has(k);
    const tabs: [string, typeof Home, boolean][] = [["Home", Home, true], ["Deliveries", Truck, true], ["Earnings", Wallet, g("driver.earn")], ["Profile", User, true]];
    const shown = tabs.filter(t => t[2]);
    return (
      <aside className="stp-prev" aria-label={`What a ${label} sees`}>
        <h4>What a {label} sees</h4>
        <div className="stp-phone">
          <div className="stp-screen"><i /><i /><i /></div>
          <nav className="stp-bar" style={{ gridTemplateColumns: `repeat(${shown.length},1fr)` }}>{shown.map(([n, Icon]) => <span key={n}><Icon size={18} />{n}</span>)}</nav>
        </div>
        <ul className="stp-feat">
          <li className={g("driver.drive") ? "on" : ""}>Drive mode (navigation)</li>
          <li className={g("driver.report") ? "on" : ""}>Report a problem</li>
        </ul>
      </aside>
    );
  }
  const shown = NAV.filter(i => allowed(i, role, has, false));
  return (
    <aside className="stp-prev" aria-label={`What a ${label} sees`}>
      <h4>What a {label} sees</h4>
      <nav className="stp-side">
        {NAV_GROUPS.map(gr => {
          const items = shown.filter(i => i.group === gr); if (!items.length) return null;
          return <div key={gr}><p>{gr}</p>{items.map(i => { const Icon = i.icon; return <span key={i.path}><Icon size={15} />{i.label}</span>; })}</div>;
        })}
      </nav>
    </aside>
  );
}
