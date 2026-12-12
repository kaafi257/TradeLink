import { useState } from "react";
import { Clock, Copy, MessageCircle, Phone, Star, UserPlus, Users } from "lucide-react";
import { waNumber } from "../../lib/contact";
import { shortDate } from "../../lib/format";
import { useAdmin } from "../AdminData";
import { callRpc, ErrorNote, useLoad } from "../suite";

export type Group = "all" | "repeat" | "new_month" | "lapsed";
export const GROUPS: { key: Group; label: string; hint: string; icon: typeof Users }[] = [
  { key: "all", label: "All customers", hint: "Everyone who has ordered", icon: Users },
  { key: "repeat", label: "Repeat buyers", hint: "2 or more orders", icon: Star },
  { key: "new_month", label: "New this month", hint: "First order in the last 30 days", icon: UserPlus },
  { key: "lapsed", label: "Not ordered for 60 days", hint: "Time to bring them back", icon: Clock },
];
export type Person = { name: string; phone: string; orders: number; last_order_at: string };
export type Counts = Record<Group, number>;

/** How many real customers are in each group. */
export const useCounts = () => useLoad(() => callRpc<Counts>("marketing_audience_counts"), []);

/** Group picker with live counts. */
export function GroupPicker({ value, onChange, counts }: { value: Group; onChange: (g: Group) => void; counts?: Counts | null }) {
  return (
    <div className="mh-groups" role="radiogroup" aria-label="Customer group">
      {GROUPS.map(g => (
        <button key={g.key} type="button" role="radio" aria-checked={value === g.key} className={value === g.key ? "on" : ""} onClick={() => onChange(g.key)}>
          <span className="gi"><g.icon size={17} /></span>
          <span className="gt"><b>{g.label}</b><small>{g.hint}</small></span>
          <em>{counts ? counts[g.key] : "–"}</em>
        </button>))}
    </div>
  );
}

/** The people in a group, each with a call link and a WhatsApp link that already holds the message. */
export function People({ group, message }: { group: Group; message?: string }) {
  const { notify } = useAdmin();
  const list = useLoad(() => callRpc<Person[]>("marketing_audience", { p_group: group }), [group]);
  const [all, setAll] = useState(false);
  const rows = list.data ?? [];
  const shown = all ? rows : rows.slice(0, 30);
  const copy = (text: string, done: string) => { try { void navigator.clipboard.writeText(text); notify(done); } catch { notify("Could not copy."); } };
  return (
    <div className="mh-people">
      <ErrorNote text={list.error} />
      {list.loading && <p className="mh-note">Loading…</p>}
      {!list.loading && !rows.length && !list.error && <p className="mh-note">Nobody in this group yet. It fills up from real orders.</p>}
      {rows.length > 0 && <div className="mh-people-top"><span>{rows.length} {rows.length === 1 ? "customer" : "customers"}</span>
        <button type="button" className="mh-btn" onClick={() => copy(rows.map(r => r.phone).join("\n"), "Phone numbers copied.")}><Copy size={14} /> Copy all numbers</button></div>}
      <ul>
        {shown.map(p => (
          <li key={p.phone + p.name}>
            <span className="pa">{p.name.trim().slice(0, 1).toUpperCase() || "?"}</span>
            <span className="pt"><b>{p.name}</b><small>{p.orders} {p.orders === 1 ? "order" : "orders"} · last {shortDate(p.last_order_at)}</small></span>
            <a className="pl call" href={`tel:${p.phone}`} aria-label={`Call ${p.name}`}><Phone size={15} /></a>
            <a className="pl wa" href={`https://wa.me/${waNumber(p.phone)}${message ? `?text=${encodeURIComponent(message)}` : ""}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${p.name}`}><MessageCircle size={15} /></a>
          </li>))}
      </ul>
      {rows.length > 30 && <button type="button" className="mh-btn" onClick={() => setAll(v => !v)}>{all ? "Show fewer" : `Show all ${rows.length}`}</button>}
    </div>
  );
}
