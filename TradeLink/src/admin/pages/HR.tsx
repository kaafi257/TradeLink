import { useEffect, useState } from "react";
import { BadgeCheck, Building2, ClipboardList, History, Plus, UserPlus, Users } from "lucide-react";
import { initialsOf } from "../Records";
import { ErrorNote, Form, Modal, Tabs, callRpc, dateOf, useAction, useLoad } from "../suite";
import { useAdmin } from "../AdminData";
import "./payments.css";

type Dept = { id: string; name: string; description: string | null; active: boolean; positions: number; people: number };
type Pos = { id: string; department_id: string; department: string; title: string; description: string | null; active: boolean; people: number };
type Emp = {
  id: string; number: string; name: string; phone: string | null; email: string | null; department_id: string | null; department: string | null; position_id: string | null; position: string | null;
  manager_id: string | null; manager: string | null; joining_date: string | null; status: string; profile_id: string | null; account_role: string | null; account_active: boolean | null;
};
type Account = { id: string; name: string; email: string; role: string };
type Overview = { departments: Dept[]; positions: Pos[]; employees: Emp[]; accounts: Account[] };
type Detail = Emp & {
  status_reason: string | null; ended_on: string | null; emergency_name: string | null; emergency_phone: string | null;
  history: { at: string; effective_from: string; status: string; reason: string | null; department: string | null; position: string | null; manager: string | null; by: string | null }[];
  audit: { at: string; by: string | null; summary: string }[];
};
type AuditRow = { at: string; by: string | null; action: string; summary: string };

const STATUS: Record<string, string> = { draft: "Draft", invited: "Invited", active: "Active", suspended: "Suspended", on_leave: "On leave", resigned: "Resigned", terminated: "Terminated", archived: "Archived" };
const PILL: Record<string, string> = { draft: "warn", invited: "info", active: "good", suspended: "warn", on_leave: "info", resigned: "bad", terminated: "bad", archived: "bad" };
const CURRENT = ["active", "suspended", "on_leave"];
const at = (iso: string) => new Date(iso).toLocaleString();

/** Staff & HR, phase 1: employee records, departments and positions. Owner only. The database checks the owner again on every action. */
export default function HR() {
  const { search, notify } = useAdmin();
  const { busy, run } = useAction();
  const load = useLoad(() => callRpc<Overview>("hr_overview"));
  const [tab, setTab] = useState<"employees" | "departments" | "positions" | "activity">("employees");
  const [filter, setFilter] = useState("all");
  const [empForm, setEmpForm] = useState<{ emp: Emp | null } | null>(null);
  const [depForm, setDepForm] = useState<{ dep: Dept | null } | null>(null);
  const [posForm, setPosForm] = useState<{ pos: Pos | null } | null>(null);
  const [view, setView] = useState<string | null>(null);
  const [change, setChange] = useState<{ emp: Emp; to: string } | null>(null);
  const o = load.data;
  const s = search.toLowerCase();
  const done = () => { setEmpForm(null); setDepForm(null); setPosForm(null); setChange(null); load.reload(); };

  if (!o) return <div className="pm sop"><ErrorNote text={load.error} />{!load.error && <p className="su-muted">Loading…</p>}</div>;

  const count = (st: string[]) => o.employees.filter(e => st.includes(e.status)).length;
  const emps = o.employees.filter(e => (filter === "all" || e.status === filter) && `${e.name} ${e.number} ${e.department ?? ""} ${e.position ?? ""}`.toLowerCase().includes(s));
  const statuses = Array.from(new Set(o.employees.map(e => e.status)));

  return (
    <div className="pm sop">
      <section className="pm-hero" aria-label="Staff and HR overview">
        <div className="pm-hero-top">
          <div><small>Staff &amp; HR</small><h1>Employees</h1><p>Employee records, departments and positions. Only the owner can change them.</p></div>
          {tab === "employees" && <button className="pm-hero-btn" onClick={() => setEmpForm({ emp: null })}><UserPlus size={16} /> Add employee</button>}
          {tab === "departments" && <button className="pm-hero-btn" onClick={() => setDepForm({ dep: null })}><Plus size={16} /> Add department</button>}
          {tab === "positions" && <button className="pm-hero-btn" disabled={!o.departments.some(d => d.active)} onClick={() => setPosForm({ pos: null })}><Plus size={16} /> Add position</button>}
        </div>
        <div className="pm-kpis">
          <div className="pm-kpi out"><span><Users /></span><small>Current employees</small><b>{count(CURRENT)}</b></div>
          <div className="pm-kpi in"><span><BadgeCheck /></span><small>Active</small><b>{count(["active"])}</b></div>
          <div className="pm-kpi wait"><span><ClipboardList /></span><small>Waiting to be activated</small><b>{count(["draft", "invited"])}</b></div>
          <div className="pm-kpi owe"><span><Building2 /></span><small>Departments</small><b>{o.departments.filter(d => d.active).length}</b></div>
        </div>
      </section>
      <ErrorNote text={load.error} />
      <Tabs label="HR views" value={tab} onChange={setTab} tabs={[
        { id: "employees", label: "Employees", icon: <Users />, count: o.employees.length },
        { id: "departments", label: "Departments", icon: <Building2 />, count: o.departments.length },
        { id: "positions", label: "Positions", icon: <ClipboardList />, count: o.positions.length },
        { id: "activity", label: "Activity", icon: <History /> },
      ]} />

      {tab === "employees" && <>
        <div className="pm-filters" role="tablist" aria-label="Filter by status">
          {[["all", "All", o.employees.length] as const, ...statuses.map(st => [st, STATUS[st] ?? st, count([st])] as const)].map(([id, name, n]) =>
            <button key={id} role="tab" aria-selected={filter === id} className={filter === id ? "on" : ""} onClick={() => setFilter(id)}>{name}<i>{n}</i></button>)}
        </div>
        <div className="pm-list">
          {emps.map(e => (
            <div key={e.id} className="pm-card static so">
              <span className="pm-av">{initialsOf(e.name)}</span>
              <button type="button" className="pm-main" style={{ textAlign: "left", background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit", color: "inherit" }} onClick={() => setView(e.id)}>
                <b>{e.name}</b><small>{e.number} · {e.position ?? "No position yet"}{e.department ? ` · ${e.department}` : ""}</small>
              </button>
              <span className="pm-end"><span className={`pm-pill ${PILL[e.status] ?? "info"}`}>{STATUS[e.status] ?? e.status}</span></span>
              <span className="pm-acts">
                {!["resigned", "terminated", "archived"].includes(e.status) && <button className="pm-go" onClick={() => setEmpForm({ emp: e })}>Edit</button>}
                {["draft", "invited"].includes(e.status) && <button className="pm-go hot" onClick={() => setChange({ emp: e, to: "active" })}>Activate</button>}
                {e.status === "suspended" && <button className="pm-go hot" onClick={() => setChange({ emp: e, to: "active" })}>Resume</button>}
                {e.status === "active" && <button className="pm-go bad" onClick={() => setChange({ emp: e, to: "suspended" })}>Suspend</button>}
                {CURRENT.includes(e.status) && <button className="pm-go bad" onClick={() => setChange({ emp: e, to: "resigned" })}>End employment</button>}
                {["resigned", "terminated"].includes(e.status) && <button className="pm-go" onClick={() => setChange({ emp: e, to: "archived" })}>Archive</button>}
              </span>
            </div>))}
          {!emps.length && <div className="pm-empty"><Users /><b>{o.employees.length ? "Nothing matches" : "No employees yet"}</b>{!o.employees.length && <small>Add the departments and positions first, then register your first employee.</small>}</div>}
        </div>
      </>}

      {tab === "departments" && <>
        {!o.departments.length && <p className="pm-note">No departments yet. You can add the ones suggested in the HR specification with one tap, then change them.
          <button className="pm-go hot" disabled={busy} onClick={() => void run(async () => { await callRpc("hr_add_suggested_structure"); load.reload(); }, "Suggested departments and positions added.")}>Add suggested departments</button></p>}
        <div className="pm-list">
          {o.departments.filter(d => `${d.name} ${d.description ?? ""}`.toLowerCase().includes(s)).map(d => (
            <div key={d.id} className="pm-card static so">
              <span className="pm-av"><Building2 size={18} /></span>
              <span className="pm-main"><b>{d.name}</b><small>{d.positions} position{d.positions === 1 ? "" : "s"} · {d.people} current {d.people === 1 ? "person" : "people"}{d.description ? ` · ${d.description}` : ""}</small></span>
              <span className="pm-end"><span className={`pm-pill ${d.active ? "good" : "bad"}`}>{d.active ? "Active" : "Off"}</span></span>
              <span className="pm-acts"><button className="pm-go" onClick={() => setDepForm({ dep: d })}>Edit</button></span>
            </div>))}
        </div>
      </>}

      {tab === "positions" && (
        <div className="pm-list">
          {o.positions.filter(p => `${p.title} ${p.department}`.toLowerCase().includes(s)).map(p => (
            <div key={p.id} className="pm-card static so">
              <span className="pm-av"><ClipboardList size={18} /></span>
              <span className="pm-main"><b>{p.title}</b><small>{p.department} · {p.people} current {p.people === 1 ? "person" : "people"}</small></span>
              <span className="pm-end"><span className={`pm-pill ${p.active ? "good" : "bad"}`}>{p.active ? "Active" : "Off"}</span></span>
              <span className="pm-acts"><button className="pm-go" onClick={() => setPosForm({ pos: p })}>Edit</button></span>
            </div>))}
          {!o.positions.length && <div className="pm-empty"><ClipboardList /><b>No positions yet</b><small>Add a department first, then its positions.</small></div>}
        </div>)}

      {tab === "activity" && <Activity />}

      {empForm && <EmployeeForm o={o} emp={empForm.emp} busy={busy} onClose={() => setEmpForm(null)}
        onSave={a => void run(() => saveEmployee(empForm.emp, a), empForm.emp ? "Employee updated." : "Employee registered as a draft. Activate when ready.").then(ok => { if (ok) done(); })} />}
      {depForm && <DepartmentForm dep={depForm.dep} busy={busy} onClose={() => setDepForm(null)}
        onSave={a => void run(() => callRpc("hr_save_department", { p_id: depForm.dep?.id ?? null, p_name: a.name, p_description: a.description || null, p_active: a.active }), "Department saved.").then(ok => { if (ok) done(); })} />}
      {posForm && <PositionForm o={o} pos={posForm.pos} busy={busy} onClose={() => setPosForm(null)}
        onSave={a => void run(() => callRpc("hr_save_position", { p_id: posForm.pos?.id ?? null, p_department: a.department, p_title: a.title, p_description: a.description || null, p_active: a.active }), "Position saved.").then(ok => { if (ok) done(); })} />}
      {change && <StatusForm emp={change.emp} to={change.to} busy={busy} onClose={() => setChange(null)}
        onSave={(status, reason) => void run(() => callRpc("hr_set_employee_status", { p_id: change.emp.id, p_status: status, p_reason: reason || null }), "Saved.").then(ok => { if (ok) { notify(`${change.emp.name}: ${STATUS[status].toLowerCase()}.`); done(); } })} />}
      {view && <EmployeeView id={view} onClose={() => setView(null)} />}
    </div>
  );
}

async function saveEmployee(emp: Emp | null, a: EmpValues) {
  const common = { p_name: a.name, p_phone: a.phone || null, p_email: a.email || null, p_department: a.department || null, p_position: a.position || null, p_manager: a.manager || null, p_joining: a.joining || null, p_emergency_name: a.emName || null, p_emergency_phone: a.emPhone || null };
  if (!emp) { await callRpc("hr_register_employee", { ...common, p_profile: a.account || null }); return; }
  await callRpc("hr_update_employee", { p_id: emp.id, ...common, p_reason: a.reason || null, p_effective: a.effective || null });
  if (a.account && !emp.profile_id) await callRpc("hr_link_account", { p_employee: emp.id, p_profile: a.account });
}

type EmpValues = { name: string; phone: string; email: string; department: string; position: string; manager: string; joining: string; account: string; emName: string; emPhone: string; reason: string; effective: string };

function EmployeeForm({ o, emp, busy, onClose, onSave }: { o: Overview; emp: Emp | null; busy: boolean; onClose: () => void; onSave: (a: EmpValues) => void }) {
  const detail = useLoad(() => (emp ? callRpc<Detail>("hr_employee_detail", { p_id: emp.id }) : Promise.resolve(null)), [emp?.id]);
  const [v, setV] = useState<EmpValues>({ name: emp?.name ?? "", phone: emp?.phone ?? "", email: emp?.email ?? "", department: emp?.department_id ?? "", position: emp?.position_id ?? "", manager: emp?.manager_id ?? "",
    joining: emp?.joining_date ?? "", account: "", emName: "", emPhone: "", reason: "", effective: "" });
  const d = detail.data;
  // The emergency contact is private, so it arrives with the detail call and is filled in when it does.
  useEffect(() => { if (d) setV(x => ({ ...x, emName: d.emergency_name ?? "", emPhone: d.emergency_phone ?? "" })); }, [d]);
  const set = (k: keyof EmpValues) => (e: { target: { value: string } }) => setV(x => ({ ...x, [k]: e.target.value, ...(k === "department" ? { position: "" } : {}) }));
  const moved = !!emp && emp.status !== "draft" && (v.department !== (emp.department_id ?? "") || v.position !== (emp.position_id ?? "") || v.manager !== (emp.manager_id ?? ""));
  const positions = o.positions.filter(p => p.department_id === v.department && (p.active || p.id === emp?.position_id));
  const managers = o.employees.filter(e => CURRENT.includes(e.status) && e.id !== emp?.id);
  return (
    <Modal title={emp ? `Edit ${emp.name}` : "Add employee"} kicker={emp ? emp.number : "NEW EMPLOYEE (SAVED AS A DRAFT)"} onClose={onClose}>
      <Form onSubmit={() => onSave(v)} busy={busy || (!!emp && (detail.loading || !!detail.error))} submit={emp ? "Save changes" : "Register employee"}>
        {emp && detail.error && <ErrorNote text={`${detail.error} Close and open this form again before saving, so the emergency contact is not lost.`} />}
        <label>Full name<input required minLength={2} maxLength={120} value={v.name} onChange={set("name")} /></label>
        <label>Phone<input inputMode="tel" maxLength={20} placeholder="+251911000000" value={v.phone} onChange={set("phone")} /></label>
        <label>Email<input type="email" maxLength={160} value={v.email} onChange={set("email")} /></label>
        <label>Department<select value={v.department} onChange={set("department")}><option value="">Choose…</option>{o.departments.filter(d2 => d2.active || d2.id === emp?.department_id).map(d2 => <option key={d2.id} value={d2.id}>{d2.name}</option>)}</select></label>
        <label>Position<select value={v.position} onChange={set("position")} disabled={!v.department}><option value="">Choose…</option>{positions.map(p => <option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
        <label>Reports to<select value={v.manager} onChange={set("manager")}><option value="">The owner / CEO</option>{emp?.manager_id && !managers.some(m => m.id === emp.manager_id) && <option value={emp.manager_id}>{emp.manager ?? "Former manager"} (no longer here)</option>}{managers.map(m => <option key={m.id} value={m.id}>{m.name} · {m.position ?? m.number}</option>)}</select></label>
        <label>Joining date<input type="date" value={v.joining} onChange={set("joining")} /></label>
        {(!emp || !emp.profile_id) && <label>Login account (optional)<select value={v.account} onChange={set("account")}><option value="">None yet</option>{o.accounts.map(a => <option key={a.id} value={a.id}>{a.name} · {a.role}</option>)}</select></label>}
        {emp?.profile_id && <p className="su-muted">Linked login account: {emp.email ?? emp.name} ({emp.account_role}, {emp.account_active ? "on" : "off"}).</p>}
        <label>Emergency contact name<input maxLength={120} value={v.emName} onChange={set("emName")} /></label>
        <label>Emergency contact phone<input inputMode="tel" maxLength={20} value={v.emPhone} onChange={set("emPhone")} /></label>
        {moved && <>
          <label>Why is the department, position or manager changing?<input required minLength={3} maxLength={300} value={v.reason} onChange={set("reason")} /></label>
          <label>Effective from<input type="date" value={v.effective} onChange={set("effective")} /></label>
        </>}
      </Form>
    </Modal>
  );
}

function DepartmentForm({ dep, busy, onClose, onSave }: { dep: Dept | null; busy: boolean; onClose: () => void; onSave: (a: { name: string; description: string; active: boolean }) => void }) {
  const [name, setName] = useState(dep?.name ?? ""); const [description, setDescription] = useState(dep?.description ?? ""); const [active, setActive] = useState(dep?.active ?? true);
  return (
    <Modal title={dep ? `Edit ${dep.name}` : "Add department"} onClose={onClose}>
      <Form onSubmit={() => onSave({ name, description, active })} busy={busy} submit="Save department">
        <label>Name<input required minLength={2} maxLength={80} value={name} onChange={e => setName(e.target.value)} /></label>
        <label>What it does (optional)<input maxLength={300} value={description} onChange={e => setDescription(e.target.value)} /></label>
        <label className="su-check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active</label>
      </Form>
    </Modal>
  );
}

function PositionForm({ o, pos, busy, onClose, onSave }: { o: Overview; pos: Pos | null; busy: boolean; onClose: () => void; onSave: (a: { department: string; title: string; description: string; active: boolean }) => void }) {
  const [department, setDepartment] = useState(pos?.department_id ?? o.departments.find(d => d.active)?.id ?? ""); const [title, setTitle] = useState(pos?.title ?? "");
  const [description, setDescription] = useState(pos?.description ?? ""); const [active, setActive] = useState(pos?.active ?? true);
  return (
    <Modal title={pos ? `Edit ${pos.title}` : "Add position"} onClose={onClose}>
      <Form onSubmit={() => onSave({ department, title, description, active })} busy={busy} submit="Save position">
        <label>Department<select required value={department} onChange={e => setDepartment(e.target.value)}>{o.departments.filter(d => d.active || d.id === pos?.department_id).map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>Title<input required minLength={2} maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label>Responsibilities (optional)<input maxLength={300} value={description} onChange={e => setDescription(e.target.value)} /></label>
        <label className="su-check"><input type="checkbox" checked={active} onChange={e => setActive(e.target.checked)} /> Active</label>
      </Form>
    </Modal>
  );
}

/** Activate, resume, suspend, end or archive. Suspending or ending also switches the linked login off, so it asks for a reason and a confirmation. */
function StatusForm({ emp, to, busy, onClose, onSave }: { emp: Emp; to: string; busy: boolean; onClose: () => void; onSave: (status: string, reason: string) => void }) {
  const [status, setStatus] = useState(to); const [reason, setReason] = useState("");
  const needsReason = ["suspended", "resigned", "terminated"].includes(status);
  const verb = status === "active" ? (emp.status === "suspended" ? "Resume" : "Activate") : status === "suspended" ? "Suspend" : status === "archived" ? "Archive" : "End employment";
  return (
    <Modal title={`${verb}: ${emp.name}`} kicker={emp.number} onClose={onClose}>
      <Form onSubmit={() => { if (!needsReason || window.confirm(`${verb} ${emp.name}?${emp.profile_id ? " Their login account will be switched off." : ""}`)) onSave(status, reason); }} busy={busy} submit={verb}>
        {(status === "resigned" || status === "terminated") && <label>How did it end?<select value={status} onChange={e => setStatus(e.target.value)}><option value="resigned">Resigned</option><option value="terminated">Terminated</option></select></label>}
        {status === "active" && !emp.department_id && <ErrorNote text="Set a department, position and joining date first (Edit)." />}
        {status === "active" && emp.profile_id && <p className="su-muted">Their login account will be switched on.</p>}
        {needsReason && <label>Reason<input required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></label>}
        <p className="su-muted">Records are never deleted. Everything is kept in the history.</p>
      </Form>
    </Modal>
  );
}

function EmployeeView({ id, onClose }: { id: string; onClose: () => void }) {
  const d = useLoad(() => callRpc<Detail>("hr_employee_detail", { p_id: id }), [id]);
  const e = d.data;
  return (
    <Modal title={e?.name ?? "Employee"} kicker={e ? `${e.number} · ${STATUS[e.status] ?? e.status}` : undefined} onClose={onClose}>
      {!e ? (d.error ? <ErrorNote text={d.error} /> : <p className="su-muted">Loading…</p>) : (
        <div className="ord-rv">
          <p className="su-muted">{e.phone ?? "No phone"}{e.email ? ` · ${e.email}` : ""} · Joined {dateOf(e.joining_date)}{e.ended_on ? ` · Ended ${dateOf(e.ended_on)}` : ""}</p>
          {e.status_reason && <div className="info-banner">Reason: {e.status_reason}</div>}
          {(e.emergency_name || e.emergency_phone) && <p className="su-muted">Emergency contact: {e.emergency_name ?? "—"} {e.emergency_phone ?? ""}</p>}
          <h4>Employment history</h4>
          <ul className="ord-rv-log">{e.history.map((h, i) => <li key={i}>{STATUS[h.status] ?? h.status} · {h.position ?? "No position"}{h.department ? `, ${h.department}` : ""}{h.manager ? ` · reports to ${h.manager}` : ""}{h.reason ? ` · ${h.reason}` : ""}<small>Effective {dateOf(h.effective_from)} · recorded {at(h.at)}{h.by ? ` by ${h.by}` : ""}</small></li>)}</ul>
          <h4>Recent actions</h4>
          <ul className="ord-rv-log">{e.audit.length ? e.audit.map((a, i) => <li key={i}>{a.summary}<small>{a.by ?? "System"} · {at(a.at)}</small></li>) : <li>Nothing yet.</li>}</ul>
        </div>)}
    </Modal>
  );
}

function Activity() {
  const l = useLoad(() => callRpc<AuditRow[]>("hr_audit_recent", { p_limit: 100 }));
  return (
    <div className="pm-list">
      <ErrorNote text={l.error} />
      {(l.data ?? []).map((a, i) => <div key={i} className="pm-card static so"><span className="pm-av"><History size={18} /></span><span className="pm-main"><b>{a.summary}</b><small>{a.by ?? "System"} · {at(a.at)}</small></span></div>)}
      {l.data && !l.data.length && <div className="pm-empty"><History /><b>Nothing recorded yet</b></div>}
    </div>
  );
}
