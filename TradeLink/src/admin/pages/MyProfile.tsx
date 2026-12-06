import { BadgeCheck, History } from "lucide-react";
import { PageHeading } from "../../components/ui";
import { ErrorNote, callRpc, dateOf, useLoad } from "../suite";
import "./payments.css";

type Mine = {
  number: string; name: string; phone: string | null; email: string | null; status: string; joining_date: string | null; ended_on: string | null;
  department: string | null; position: string | null; manager: string | null; emergency_name: string | null; emergency_phone: string | null;
  history: { effective_from: string; status: string; department: string | null; position: string | null; manager: string | null }[];
};
const STATUS: Record<string, string> = { draft: "Draft", invited: "Invited", active: "Active", suspended: "Suspended", on_leave: "On leave", resigned: "Resigned", terminated: "Terminated", archived: "Archived" };

/** A signed-in employee's own record, read only. The database returns only the record linked to this login. */
export default function MyProfile() {
  const q = useLoad(() => callRpc<Mine | null>("hr_my_profile"));
  const m = q.data;
  const row = (label: string, value: string | null | undefined) => <div className="su-kv"><span>{label}</span><b>{value || "—"}</b></div>;
  return (
    <>
      <PageHeading title="My profile" sub="Your employee details. To change anything, ask the owner." />
      <ErrorNote text={q.error ? `${q.error} ${q.error.toLowerCase().includes("function") ? "Ask the owner to run the 0065 database update." : ""}` : ""} />
      {q.loading && <p className="su-muted">Loading…</p>}
      {!q.loading && !q.error && !m && <div className="su-card"><h3><span>No employee record yet</span></h3><p>Your login is not linked to an employee record. The owner can register you in Staff &amp; HR.</p></div>}
      {m && <>
        <div className="su-card"><h3><span><BadgeCheck size={16} /> {m.name}</span><span className={`status ${m.status === "active" ? "good" : "warn"}`}>{STATUS[m.status] ?? m.status}</span></h3>
          <div className="su-grid2">
            {row("Employee number", m.number)}{row("Position", m.position)}{row("Department", m.department)}{row("Reports to", m.manager ?? "Owner / CEO")}
            {row("Joined", m.joining_date ? dateOf(m.joining_date) : null)}{m.ended_on && row("Left on", dateOf(m.ended_on))}{row("Phone", m.phone)}{row("Email", m.email)}
            {row("Emergency contact", [m.emergency_name, m.emergency_phone].filter(Boolean).join(" · "))}
          </div>
        </div>
        <div className="su-card"><h3><span><History size={16} /> My history</span></h3>
          {m.history.length === 0 ? <p className="su-muted">Nothing yet.</p> : <ul className="su-list">{m.history.map((h, i) => (
            <li key={i}><b>{STATUS[h.status] ?? h.status}</b> · {[h.position, h.department].filter(Boolean).join(", ") || "—"}{h.manager ? ` · reports to ${h.manager}` : ""}<br /><small className="su-muted">From {dateOf(h.effective_from)}</small></li>))}</ul>}
        </div>
      </>}
    </>
  );
}
