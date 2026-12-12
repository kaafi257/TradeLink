import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronRight, Clock, Copy, Eye, EyeOff, Factory, KeyRound, Mail, Power, Search, ShieldCheck, UserPlus, Users, Wand2 } from "lucide-react";
import { initialsOf } from "../Records";
import { Modal, Tabs } from "../suite";
import { NAV, allowed } from "../nav";
import "./payments.css";
import "./staffPro.css";
import { requireSupabase, type Profile, type Role, type Supplier } from "../../lib/supabase";
import { useAdmin } from "../AdminData";

/** supabase-js hides the function's own message behind "non-2xx status code"; dig the real reason out. */
async function inviteError(error: unknown): Promise<string> {
  const e = error as { name?: string; message?: string; context?: unknown };
  if (e?.context instanceof Response) {
    try { const body = await e.context.clone().json(); if (body?.error) return String(body.error); } catch { /* not JSON */ }
    if (e.context.status === 404) return "The invite-staff function is not deployed yet. Deploy it with: supabase functions deploy invite-staff";
    if (e.context.status === 401) return "Your session has expired. Sign in again and retry.";
  }
  if (e?.name === "FunctionsFetchError") return "Could not reach the invite-staff function. Check that it is deployed and your connection is working.";
  return e?.message || "Could not send invitation";
}

const roleName = (r: string) => (r === "dispatcher" ? "Delivery manager" : r === "marketing" ? "Marketing manager" : r === "super_admin" ? "Super admin" : r);
/** What each role is for, in plain words, with a colour so people are recognised at a glance. */
const ROLE_INFO: Record<string, { label: string; hint: string; color: string }> = {
  super_admin: { label: "Super admin", hint: "Platform-level control, including owners.", color: "#7a3fd0" },
  owner: { label: "Owner", hint: "Full control of the business, settings and people.", color: "#0b1f3a" },
  manager: { label: "Manager", hint: "Runs daily operations across orders, products and the team.", color: "#1b6fc4" },
  sales: { label: "Sales", hint: "Handles orders, quotations and customers.", color: "#12a06b" },
  inventory: { label: "Inventory", hint: "Keeps products and stock accurate.", color: "#e08a00" },
  delivery: { label: "Driver", hint: "Uses the driver app to pick up and deliver orders.", color: "#2f8fd8" },
  dispatcher: { label: "Delivery manager", hint: "Assigns drivers and follows every delivery live.", color: "#0f8f8f" },
  marketing: { label: "Marketing manager", hint: "Runs campaigns, coupons, social media and promotion.", color: "#c2417a" },
  finance: { label: "Finance", hint: "Sees payments, payouts and money reports.", color: "#b0551e" },
  staff: { label: "Staff", hint: "Basic access to the pages shared with all staff.", color: "#6b7a90" },
};
const info = (r: string) => ROLE_INFO[r] ?? { label: r, hint: "", color: "#6b7a90" };
const makePassword = () => { const c = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789"; const a = new Uint32Array(12); crypto.getRandomValues(a); return Array.from(a, n => c[n % c.length]).join(""); };
const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } };

const ALL_ROLES: Role[] = ["manager", "sales", "inventory", "delivery", "dispatcher", "marketing", "finance", "staff"];

export default function Staff() {
  const { staff, profile, search, notify, reload } = useAdmin();
  const isOwner = profile.role === "owner";
  // Mirrors the database rule: only an owner can grant or change the manager/owner roles.
  const assignable: Role[] = profile.super ? ["super_admin", "owner", ...ALL_ROLES] : isOwner ? ALL_ROLES : ALL_ROLES.filter(r => r !== "manager");
  const [busy, setBusy] = useState(false);
  const [sups, setSups] = useState<Supplier[]>([]);
  useEffect(() => {
    void requireSupabase().from("suppliers").select("*").not("profile_id", "is", null).order("name").then(({ data }) => setSups((data ?? []) as Supplier[]));
  }, []);
  const s = search.toLowerCase();
  const rows = staff.filter(m => `${m.full_name} ${m.email} ${m.role}`.toLowerCase().includes(s));
  // Only the owner (or a super admin) registers staff, changes a role or switches an account on or off. The database enforces the same rule.
  const canEdit = (m: Profile) => (isOwner || !!profile.super) && m.id !== profile.id && (profile.super ? true : isOwner ? m.role !== "owner" && m.role !== "super_admin" : !["owner", "manager", "super_admin"].includes(m.role));

  const invite = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    try {
      const { data, error } = await requireSupabase().functions.invoke("invite-staff", {
        body: { email: String(f.get("email")).trim(), full_name: String(f.get("full_name")).trim(), role: String(f.get("role")), password: String(f.get("password") ?? ""), redirect_to: `${window.location.origin}/set-password` },
      });
      if (error) throw new Error(await inviteError(error));
      if (data?.error) throw new Error(data.error);
      const typed = String(f.get("password") ?? "");
      notify(typed ? "Account created. Give them the email and password you typed." : "Invitation sent. They will get an email to set their password.");
      if (typed) setMade({ email: String(f.get("email")).trim(), password: typed }); else setAdding(false);
      form.reset();
      await reload();
    } catch (err) { notify(err instanceof Error ? err.message : "Could not send invitation"); }
    finally { setBusy(false); }
  };

  const change = async (m: Profile, patch: Partial<Pick<Profile, "role" | "active">>) => {
    try {
      const { error } = await requireSupabase().from("profiles").update(patch).eq("id", m.id);
      if (error) throw error;
      notify("Staff member updated.");
      await reload();
    } catch (err) { notify(err instanceof Error ? err.message : "Update failed"); }
  };

  const [tab, setTab] = useState<"team" | "roles" | "suppliers">("team");
  const [rf, setRf] = useState("all");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const [manage, setManage] = useState<Profile | null>(null);
  const [made, setMade] = useState<{ email: string; password: string } | null>(null);
  const active = staff.filter(m => m.active).length;
  const roleN = (r: string) => staff.filter(m => m.role === r).length;
  const ql = q.trim().toLowerCase();
  const rowsR = rows.filter(m => (rf === "all" || m.role === rf) && (!ql || `${m.full_name} ${m.email}`.toLowerCase().includes(ql)));
  const supsShown = sups.filter(x => `${x.name} ${x.email ?? ""} ${x.owner_name ?? ""}`.toLowerCase().includes(s));
  const filters = [["all", "All", staff.length], ...ALL_ROLES.filter(r => roleN(r) > 0).map(r => [r, info(r).label, roleN(r)] as const)] as [string, string, number][];
  const editor = isOwner || !!profile.super;
  const shownRoles = [...(profile.super ? ["super_admin"] : []), "owner", ...ALL_ROLES];

  return (
    <div className="pm sop sps">
      <section className="pm-hero" aria-label="Team overview">
        <div className="pm-hero-top">
          <div><small>Team</small><h1>Staff Management</h1><p>{editor ? "Add your team, give each person the right role and switch access on or off." : "The team and their roles. Only the owner can add people or change access."}</p></div>
          {editor && <button className="pm-hero-btn" onClick={() => { setMade(null); setAdding(true); }}><UserPlus size={16} /> Add staff</button>}
        </div>
        <div className="pm-kpis">
          <div className="pm-kpi out"><span><Users /></span><small>Team members</small><b>{staff.length}</b></div>
          <div className="pm-kpi in"><span><Check /></span><small>Active</small><b>{active}</b></div>
          <div className="pm-kpi owe"><span><Power /></span><small>Access off</small><b>{staff.length - active}</b></div>
          <div className="pm-kpi wait"><span><Factory /></span><small>Supplier accounts</small><b>{sups.length}</b></div>
        </div>
      </section>
      <Tabs label="Staff views" value={tab} onChange={setTab} tabs={[
        { id: "team", label: "Team", icon: <Users />, count: staff.length },
        { id: "roles", label: "Roles & access", icon: <KeyRound /> },
        { id: "suppliers", label: "Suppliers", icon: <Factory />, count: sups.length },
      ]} />

      {tab === "team" && <>
        <div className="sps-bar">
          <label className="sps-search"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name or email" aria-label="Search the team" /></label>
        </div>
        <div className="pm-filters" role="tablist" aria-label="Filter by role">
          {filters.map(([id, label, n]) => <button key={id} role="tab" aria-selected={rf === id} className={rf === id ? "on" : ""} onClick={() => setRf(id)}>{label}<i>{n}</i></button>)}
        </div>
        <div className="sps-grid">
          {rowsR.map(m => {
            const ri = info(m.role);
            return (
              <article key={m.id} className={`sps-card${m.active ? "" : " off"}`} style={{ "--rc": ri.color } as React.CSSProperties}>
                <header>
                  <span className="sps-av">{initialsOf(m.full_name || m.email)}<i className={m.active ? "on" : ""} aria-label={m.active ? "Active" : "Access off"} /></span>
                  <span className="sps-who"><b>{m.full_name || "—"}{m.id === profile.id && <em>You</em>}</b><small>{m.email}</small></span>
                </header>
                <div className="sps-meta"><span className="sps-role">{ri.label}</span><span className={`sps-state ${m.active ? "good" : "bad"}`}>{m.active ? "Active" : "Access off"}</span></div>
                <p>{ri.hint}</p>
                <footer>
                  {canEdit(m)
                    ? <button type="button" className="sps-manage" onClick={() => setManage(m)}>Manage access <ChevronRight size={15} /></button>
                    : <span className="sps-lock"><ShieldCheck size={13} /> {m.id === profile.id ? "Your account" : "Protected role"}</span>}
                  <a className="sps-mail" href={`mailto:${m.email}`} aria-label={`Email ${m.email}`}><Mail size={16} /></a>
                </footer>
              </article>);
          })}
        </div>
        {!rowsR.length && <div className="pm-empty"><Users /><b>{staff.length ? "Nothing matches" : "No staff yet"}</b></div>}
      </>}

      {tab === "roles" && (
        <div className="sps-roles">
          <p className="sps-lead">What each role can open. Extra permissions given in Settings are added on top of this.</p>
          {shownRoles.map(r => {
            const ri = info(r);
            const pages = NAV.filter(i => !i.superOnly && allowed(i, r as Role, () => false, r === "super_admin" || r === "owner"));
            return (
              <section key={r} className="sps-rolecard" style={{ "--rc": ri.color } as React.CSSProperties}>
                <header><span className="sps-dot" /><div><b>{ri.label}</b><small>{ri.hint}</small></div><em>{roleN(r)} {roleN(r) === 1 ? "person" : "people"}</em></header>
                <div className="sps-pages">{pages.length ? pages.map(i => <span key={i.path}><i.icon size={13} />{i.label}</span>) : <small>Works from the driver app and shared pages.</small>}</div>
              </section>);
          })}
        </div>)}

      {tab === "suppliers" && (
        <div className="pm-list">
          {supsShown.map(x => {
            const st = x.status ?? "pending";
            return (
              <div key={x.id} className="pm-card static so">
                <span className="pm-av">{initialsOf(x.name)}</span>
                <span className="pm-main"><b>{x.name}</b><small>{x.email || x.owner_name || "—"}</small></span>
                <span className="pm-end"><span className={`pm-pill ${st === "approved" ? "good" : st === "pending" ? "warn" : "bad"}`}>{st === "approved" ? "Approved" : st === "pending" ? "Pending" : st[0].toUpperCase() + st.slice(1)}</span></span>
                <span className="pm-acts"><Link className="pm-go" to="/admin/suppliers?tab=verification"><Clock size={15} /> Review</Link></span>
              </div>);
          })}
          {!supsShown.length && <div className="pm-empty"><Factory /><b>No supplier accounts yet</b></div>}
        </div>)}

      {adding && <AddStaff assignable={assignable} busy={busy} made={made} onClose={() => { setAdding(false); setMade(null); }} onSubmit={invite} />}
      {manage && <ManageStaff m={manage} assignable={assignable} onClose={() => setManage(null)} onChange={async patch => { await change(manage, patch); setManage(null); }} />}
    </div>
  );
}

function RolePick({ roles, value, onChange }: { roles: Role[]; value: string; onChange: (r: Role) => void }) {
  return (
    <div className="sps-picks" role="radiogroup" aria-label="Role">
      {roles.map(r => { const ri = info(r); return (
        <button key={r} type="button" role="radio" aria-checked={value === r} className={value === r ? "on" : ""} style={{ "--rc": ri.color } as React.CSSProperties} onClick={() => onChange(r)}>
          <b>{ri.label}</b><small>{ri.hint}</small>
        </button>); })}
    </div>
  );
}

function AddStaff({ assignable, busy, made, onClose, onSubmit }: { assignable: Role[]; busy: boolean; made: { email: string; password: string } | null; onClose: () => void; onSubmit: (e: FormEvent<HTMLFormElement>) => void }) {
  const [role, setRole] = useState<Role>("staff");
  const [how, setHow] = useState<"invite" | "password">("invite");
  const [pw, setPw] = useState("");
  const [show, setShow] = useState(true);
  const [copied, setCopied] = useState(false);
  return (
    <Modal title="Add a team member" kicker="Staff" onClose={onClose}>
      <form className="sps-form" onSubmit={onSubmit}>
        <div className="sps-two">
          <label>Full name<input name="full_name" required placeholder="Staff member name" autoComplete="off" /></label>
          <label>Email<input name="email" type="email" required placeholder="name@company.com" autoComplete="off" /></label>
        </div>
        <fieldset><legend>Role</legend>
          <input type="hidden" name="role" value={role} />
          <RolePick roles={assignable} value={role} onChange={setRole} />
        </fieldset>
        <fieldset><legend>How do they get in?</legend>
          <div className="sps-how">
            <button type="button" className={how === "invite" ? "on" : ""} onClick={() => { setHow("invite"); setPw(""); }}><Mail size={16} /><b>Email invite</b><small>They set their own password.</small></button>
            <button type="button" className={how === "password" ? "on" : ""} onClick={() => { setHow("password"); if (!pw) setPw(makePassword()); }}><KeyRound size={16} /><b>I set a password</b><small>You give it to them yourself.</small></button>
          </div>
          {how === "password" && (
            <div className="sps-pw">
              <input name="password" type={show ? "text" : "password"} value={pw} onChange={e => setPw(e.target.value)} minLength={8} required autoComplete="off" aria-label="Password" />
              <button type="button" onClick={() => setShow(v => !v)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              <button type="button" onClick={() => setPw(makePassword())}><Wand2 size={15} /> Generate</button>
              <button type="button" onClick={async () => { setCopied(await copy(pw)); window.setTimeout(() => setCopied(false), 1500); }}><Copy size={15} /> {copied ? "Copied" : "Copy"}</button>
            </div>)}
        </fieldset>
        {made && <p className="sps-done"><Check size={15} /> Created. Email <b>{made.email}</b> and the password you typed are ready to share.</p>}
        <div className="sps-actions"><button type="button" className="sps-ghost" onClick={onClose}>Cancel</button><button className="pm-go hot" disabled={busy}>{busy ? "Saving…" : how === "invite" ? "Send invite" : "Create account"}</button></div>
      </form>
    </Modal>
  );
}

function ManageStaff({ m, assignable, onClose, onChange }: { m: Profile; assignable: Role[]; onClose: () => void; onChange: (patch: Partial<Pick<Profile, "role" | "active">>) => Promise<void> }) {
  const [role, setRole] = useState<Role>(m.role);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const roles = assignable.includes(m.role) ? assignable : [m.role, ...assignable];
  const run = async (patch: Partial<Pick<Profile, "role" | "active">>) => { setBusy(true); try { await onChange(patch); } finally { setBusy(false); } };
  return (
    <Modal title={m.full_name || m.email} kicker={m.email} onClose={onClose}>
      <div className="sps-form">
        <fieldset><legend>Role</legend><RolePick roles={roles} value={role} onChange={setRole} /></fieldset>
        <div className="sps-actions">
          <button type="button" className="pm-go hot" disabled={busy || role === m.role} onClick={() => void run({ role })}>Save role</button>
        </div>
        <fieldset className="sps-danger"><legend>Access</legend>
          {!sure
            ? <button type="button" className={`pm-go ${m.active ? "bad" : "hot"}`} onClick={() => (m.active ? setSure(true) : void run({ active: true }))}><Power size={15} /> {m.active ? "Switch access off" : "Switch access on"}</button>
            : <div className="sps-sure"><p>{m.full_name || m.email} will no longer be able to use the admin. You can switch it back on any time.</p><div className="sps-actions"><button type="button" className="sps-ghost" onClick={() => setSure(false)}>Keep access</button><button type="button" className="pm-go bad" disabled={busy} onClick={() => void run({ active: false })}>Yes, switch off</button></div></div>}
        </fieldset>
      </div>
    </Modal>
  );
}
