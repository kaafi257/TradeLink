import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Activity as ActivityIcon, AlertTriangle, Ban, CalendarClock, Clock, KeyRound, Lock, Snowflake, LockOpen, Megaphone, ArrowUpRight, Box, Building2, FileQuestion, HandCoins, Percent, RotateCcw, UserRoundCog, Globe, LayoutGrid, Settings as SettingsIcon, Shirt, ShieldCheck, ShoppingBag, Truck, Wallet, type LucideIcon } from "lucide-react";
import { requireSupabase, supabase } from "../../lib/supabase";
import { useSiteControls, type SiteKey } from "../../lib/siteControls";
import { listAccounts, startActAs, type Account } from "../../lib/viewAs";
import { useAdmin } from "../AdminData";
import { PERMISSIONS } from "../../lib/supabase";
import { activityIcon, ago } from "../Records";
import "./control.css";

type Counts = { suppliers: number | null; pendingSuppliers: number | null; online: number | null; slides: number | null; promos: number | null; payments: number | null; returns: number | null };
const none: Counts = { suppliers: null, pendingSuppliers: null, online: null, slides: null, promos: null, payments: null, returns: null };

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

const AUD: [string, string][] = [["suppliers", "All suppliers"], ["drivers", "All drivers"], ["staff", "All staff"]];
type Sent = { id: string; audience: string; title: string; sent_count: number; created_at: string };

/** Send one notice to every supplier, driver or staff member. Customers have no notification inbox, so they are not listed. */
function Broadcast() {
  const { notify } = useAdmin();
  const [aud, setAud] = useState("suppliers");
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Sent[] | null>(null);
  const load = () => { const db = supabase; if (!db) return; void db.from("broadcasts").select("id, audience, title, sent_count, created_at").order("created_at", { ascending: false }).limit(5).then(r => setSent(r.error ? [] : (r.data ?? []) as Sent[])); };
  useEffect(load, []);
  const send = async () => {
    if (!title.trim()) { notify("Write a title first."); return; }
    if (!window.confirm(`Send this notice to ${AUD.find(a => a[0] === aud)?.[1].toLowerCase()}? It cannot be taken back.`)) return;
    setBusy(true);
    const { data, error } = await requireSupabase().rpc("send_broadcast", { p_audience: aud, p_title: title.trim(), p_body: body.trim() || null, p_link: null });
    setBusy(false);
    if (error) { notify(error.message); return; }
    notify(`Sent to ${Number(data)} ${Number(data) === 1 ? "person" : "people"}.`); setTitle(""); setBody(""); load();
  };
  return (
    <section className="cc-card cc-bc" aria-label="Broadcast">
      <header><span className="cc-ic"><Megaphone size={20} /></span><h3>Broadcast a notice</h3></header>
      <div className="cc-tabs" role="tablist">{AUD.map(([k, l]) => <button key={k} role="tab" aria-selected={aud === k} className={aud === k ? "on" : ""} onClick={() => setAud(k)}>{l}</button>)}</div>
      <input className="cc-q" placeholder="Title" aria-label="Title" maxLength={120} value={title} onChange={e => setTitle(e.target.value)} />
      <textarea className="cc-q cc-ta" placeholder="Message (optional)" aria-label="Message" maxLength={600} rows={3} value={body} onChange={e => setBody(e.target.value)} />
      <button className="cc-open" disabled={busy || !title.trim()} onClick={() => void send()}>{busy ? "Sending…" : "Send notice"}</button>
      {sent && sent.length > 0 && <ul className="cc-feed">{sent.map(x => <li key={x.id}><span className="ic"><Megaphone size={15} /></span><span className="tx"><b>{x.title}</b><small>To {x.audience} · {x.sent_count} reached</small></span><time>{ago(x.created_at)}</time></li>)}</ul>}
    </section>
  );
}

type Prof = { id: string; full_name: string; email: string; role: string; active: boolean };
/** Lock or unlock any account (except a super admin). A locked account loses its access (the database treats it as inactive); the reason goes to the Activity Log. */
function LockAccounts() {
  const { notify, staff, reload } = useAdmin();
  const [q, setQ] = useState(""); const [busy, setBusy] = useState("");
  const rows = (staff as Prof[]).filter(p => p.role !== "super_admin" && `${p.full_name} ${p.email}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 12);
  const flip = async (p: Prof) => {
    let reason: string | null = null;
    if (p.active) { reason = window.prompt(`Lock ${p.full_name || p.email}? Write the reason (it is saved in the Activity Log).`); if (reason === null) return; }
    else if (!window.confirm(`Unlock ${p.full_name || p.email}?`)) return;
    setBusy(p.id);
    const { error } = await requireSupabase().rpc("set_account_active", { p_profile: p.id, p_active: !p.active, p_reason: reason });
    setBusy("");
    if (error) { notify(error.message); return; }
    notify(p.active ? "Account locked." : "Account unlocked."); reload();
  };
  return (
    <section className="cc-card" aria-label="Lock accounts">
      <header><span className="cc-ic"><Lock size={20} /></span><h3>Lock or unlock an account</h3></header>
      <input className="cc-q" placeholder="Search name or email" aria-label="Search staff accounts" value={q} onChange={e => setQ(e.target.value)} />
      <ul className="cc-list">
        {rows.length === 0 && <li className="cc-empty">No accounts found</li>}
        {rows.map(p => <li key={p.id}><span><b>{p.full_name || p.email}</b><small>{p.role} · {p.active ? "active" : "locked"}</small></span>
          <button className="cc-open" disabled={!!busy} onClick={() => void flip(p)}>{p.active ? <><Lock size={14} /> Lock</> : <><LockOpen size={14} /> Unlock</>}</button></li>)}
      </ul>
    </section>
  );
}

/** The commission a new supplier starts with. Existing suppliers keep their own rate unless you press Apply. */
function DefaultCommission() {
  const { notify } = useAdmin();
  const [rate, setRate] = useState(""); const [saved, setSaved] = useState<number | null>(null); const [busy, setBusy] = useState("");
  const load = () => { const db = supabase; if (!db) return; void db.from("platform_commission").select("rate").maybeSingle().then(r => { if (!r.error && r.data) { setSaved(Number(r.data.rate)); setRate(String(Number(r.data.rate))); } }); };
  useEffect(load, []);
  const n = Number(rate), ok = rate.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= 100;
  const save = async () => {
    setBusy("save");
    const { error } = await requireSupabase().rpc("set_default_commission", { p_rate: n });
    setBusy(""); if (error) { notify(error.message); return; } notify("Default commission saved."); load();
  };
  const apply = async () => {
    if (!window.confirm(`Give every supplier that has no rate yet a ${saved}% commission? Past sales are not changed. Suppliers that already have a rate keep it.`)) return;
    setBusy("apply");
    const { data, error } = await requireSupabase().rpc("apply_default_commission");
    setBusy(""); if (error) { notify(error.message); return; } notify(`Applied to ${Number(data)} ${Number(data) === 1 ? "supplier" : "suppliers"}.`);
  };
  return (
    <section className="cc-card" aria-label="Default commission">
      <header><span className="cc-ic"><Percent size={20} /></span><h3>Default commission</h3></header>
      <p className="cc-empty">New suppliers start with this rate. Rates for each supplier stay in Commissions.</p>
      <div className="cc-rate"><input className="cc-q" inputMode="decimal" aria-label="Default commission percent" placeholder="0" value={rate} onChange={e => setRate(e.target.value)} /><span>%</span>
        <button className="cc-open" disabled={!ok || !!busy || saved === null} onClick={() => void save()}>{busy === "save" ? "Saving…" : "Save"}</button></div>
      {saved !== null && saved > 0 && <button className="cc-manage" disabled={!!busy} onClick={() => void apply()}>{busy === "apply" ? "Applying…" : `Apply ${saved}% to suppliers with no rate`}</button>}
    </section>
  );
}

type Login = { id: string; full_name: string; email: string; role: string; active: boolean; last_sign_in_at: string | null };
/** Who signed in last, and who has never signed in. */
function Logins() {
  const [rows, setRows] = useState<Login[] | null>(null); const [err, setErr] = useState("");
  useEffect(() => { void requireSupabase().rpc("login_activity").then(r => { if (r.error) setErr(r.error.message); else setRows((r.data ?? []) as Login[]); }); }, []);
  const never = (rows ?? []).filter(r => !r.last_sign_in_at && r.active).length;
  return (
    <section className="cc-card" aria-label="Sign-in history">
      <header><span className="cc-ic"><KeyRound size={20} /></span><h3>Last sign-ins</h3>{rows && never > 0 && <span className="cc-more">{never} never signed in</span>}</header>
      {err ? <p className="cc-empty">{err}</p> : !rows ? <p className="cc-empty">Loading…</p> : (
        <ul className="cc-feed">{rows.slice(0, 10).map(r => <li key={r.id}><span className="ic"><KeyRound size={15} /></span><span className="tx"><b>{r.full_name || r.email}</b><small>{r.role}{r.active ? "" : " · locked"}</small></span><time>{r.last_sign_in_at ? ago(r.last_sign_in_at) : "never"}</time></li>)}</ul>)}
    </section>
  );
}

type Freeze = { key: string; active: boolean; reason: string | null };
const FREEZES: [string, string, string][] = [["orders", "Freeze new orders", "Customers cannot place orders until you switch it off."], ["payouts", "Freeze supplier payouts", "Nobody can record a new payout until you switch it off."]];
/** Emergency stops. Each switch needs a reason and is written to the Activity Log. */
function Freezes() {
  const { notify } = useAdmin();
  const [rows, setRows] = useState<Freeze[] | null>(null); const [busy, setBusy] = useState("");
  const load = () => { const db = supabase; if (!db) return; void db.from("platform_freezes").select("key, active, reason").then(r => setRows(r.error ? [] : (r.data ?? []) as Freeze[])); };
  useEffect(load, []);
  const flip = async (key: string, name: string, on: boolean) => {
    let reason: string | null = null;
    if (!on) { reason = window.prompt(`${name}? Write the reason (saved in the Activity Log).`); if (reason === null) return; }
    else if (!window.confirm(`Switch off "${name}"? Things go back to normal.`)) return;
    setBusy(key);
    const { error } = await requireSupabase().rpc("set_freeze", { p_key: key, p_active: !on, p_reason: reason });
    setBusy(""); if (error) { notify(error.message); return; } notify(on ? "Freeze switched off." : "Frozen."); load();
  };
  return (
    <section className="cc-card" aria-label="Emergency freezes">
      <header><span className="cc-ic"><Snowflake size={20} /></span><h3>Emergency freezes</h3></header>
      {rows === null ? <p className="cc-empty">Loading…</p> : rows.length === 0 ? <p className="cc-empty">Not available yet. Run the 0116 SQL file first.</p> : (
        <ul className="cc-list">{FREEZES.map(([k, name, help]) => { const r = rows.find(x => x.key === k); const on = !!r?.active; return (
          <li key={k} className={on ? "cc-frozen" : ""}><span><b>{name}</b><small>{on ? `On: ${r?.reason ?? ""}` : help}</small></span>
            <button type="button" role="switch" aria-checked={on} aria-label={name} className={`cc-sw${on ? " on" : ""}`} disabled={!!busy} onClick={() => void flip(k, name, on)}><i /></button></li>); })}</ul>)}
    </section>
  );
}

type Blocked = { id: string; kind: string; value: string; reason: string | null };
/** A blocked phone number or email cannot place an order or send a quote request. */
function Blocklist() {
  const { notify } = useAdmin();
  const [rows, setRows] = useState<Blocked[] | null>(null); const [kind, setKind] = useState("phone"); const [val, setVal] = useState(""); const [why, setWhy] = useState(""); const [busy, setBusy] = useState(false);
  const load = () => { const db = supabase; if (!db) return; void db.from("contact_blocklist").select("id, kind, value, reason").order("created_at", { ascending: false }).limit(50).then(r => setRows(r.error ? [] : (r.data ?? []) as Blocked[])); };
  useEffect(load, []);
  const add = async () => {
    setBusy(true);
    const { error } = await requireSupabase().rpc("block_contact", { p_kind: kind, p_value: val, p_reason: why.trim() || null });
    setBusy(false); if (error) { notify(error.message); return; } notify("Blocked."); setVal(""); setWhy(""); load();
  };
  const remove = async (b: Blocked) => {
    if (!window.confirm("Unblock this contact?")) return;
    const { error } = await requireSupabase().rpc("unblock_contact", { p_id: b.id });
    if (error) { notify(error.message); return; } notify("Unblocked."); load();
  };
  return (
    <section className="cc-card" aria-label="Blocklist">
      <header><span className="cc-ic"><Ban size={20} /></span><h3>Blocklist</h3></header>
      <div className="cc-tabs" role="tablist">{[["phone", "Phone"], ["email", "Email"]].map(([k, l]) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{l}</button>)}</div>
      <input className="cc-q" placeholder={kind === "phone" ? "Phone number (any format)" : "Email address"} aria-label="Contact to block" value={val} onChange={e => setVal(e.target.value)} />
      <input className="cc-q" placeholder="Reason (optional)" aria-label="Reason" maxLength={300} value={why} onChange={e => setWhy(e.target.value)} />
      <button className="cc-open" disabled={busy || !val.trim()} onClick={() => void add()}>{busy ? "Blocking…" : "Block"}</button>
      {rows && rows.length > 0 && <ul className="cc-list">{rows.map(b => <li key={b.id}><span><b>{b.value}</b><small>{b.kind}{b.reason ? ` · ${b.reason}` : ""}</small></span><button className="cc-manage" onClick={() => void remove(b)}>Unblock</button></li>)}</ul>}
    </section>
  );
}

type Grant = { id: string; profile_id: string; permission: string; expires_at: string };
const HOURS: [number, string][] = [[1, "1 hour"], [4, "4 hours"], [24, "24 hours"], [72, "3 days"], [168, "7 days"]];
/** Give a staff member extra permissions for a set time. It ends by itself. */
function TempAccess() {
  const { notify, staff } = useAdmin();
  const [who, setWho] = useState(""); const [perms, setPerms] = useState<string[]>([]); const [hours, setHours] = useState(24); const [why, setWhy] = useState(""); const [busy, setBusy] = useState("");
  const [grants, setGrants] = useState<Grant[] | null>(null);
  const load = () => { const db = supabase; if (!db) return; void db.from("temp_access").select("id, profile_id, permission, expires_at").is("revoked_at", null).gt("expires_at", new Date().toISOString()).order("expires_at").then(r => setGrants(r.error ? [] : (r.data ?? []) as Grant[])); };
  useEffect(load, []);
  const people = staff.filter(p => p.active && !["owner", "super_admin"].includes(p.role));
  const nameOf = (id: string) => { const p = staff.find(x => x.id === id); return p?.full_name || p?.email || "Unknown"; };
  const byPerson: [string, Grant[]][] = Object.entries((grants ?? []).reduce<Record<string, Grant[]>>((a, g) => { (a[g.profile_id] ??= []).push(g); return a; }, {}));
  const toggle = (k: string) => setPerms(p => p.includes(k) ? p.filter(x => x !== k) : [...p, k]);
  const give = async () => {
    setBusy("give");
    const { error } = await requireSupabase().rpc("grant_temp_access", { p_profile: who, p_permissions: perms, p_hours: hours, p_reason: why.trim() });
    setBusy(""); if (error) { notify(error.message); return; } notify("Temporary access given."); setPerms([]); setWhy(""); load();
  };
  const end = async (id: string) => {
    if (!window.confirm(`End all temporary access for ${nameOf(id)} now?`)) return;
    setBusy(id);
    const { error } = await requireSupabase().rpc("revoke_temp_access", { p_profile: id });
    setBusy(""); if (error) { notify(error.message); return; } notify("Temporary access ended."); load();
  };
  return (
    <section className="cc-card" aria-label="Temporary access">
      <header><span className="cc-ic"><Clock size={20} /></span><h3>Temporary access</h3></header>
      <select className="cc-q" aria-label="Person" value={who} onChange={e => setWho(e.target.value)}><option value="">Choose a person…</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name || p.email} · {p.role}</option>)}</select>
      <div className="cc-perms" role="group" aria-label="Permissions">{PERMISSIONS.map(p => <label key={p.key} className={perms.includes(p.key) ? "on" : ""}><input type="checkbox" checked={perms.includes(p.key)} onChange={() => toggle(p.key)} />{p.label}</label>)}</div>
      <div className="cc-tabs" role="tablist" aria-label="How long">{HOURS.map(([h, l]) => <button key={h} role="tab" aria-selected={hours === h} className={hours === h ? "on" : ""} onClick={() => setHours(h)}>{l}</button>)}</div>
      <input className="cc-q" placeholder="Reason (required)" aria-label="Reason" maxLength={300} value={why} onChange={e => setWhy(e.target.value)} />
      <button className="cc-open" disabled={!!busy || !who || perms.length === 0 || !why.trim()} onClick={() => void give()}>{busy === "give" ? "Saving…" : "Give access"}</button>
      {byPerson.length > 0 && <ul className="cc-list">{byPerson.map(([id, gs]) => <li key={id}><span><b>{nameOf(id)}</b><small>{gs.length} permission{gs.length === 1 ? "" : "s"} · until {new Date(gs[gs.length - 1].expires_at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</small></span><button className="cc-manage" disabled={!!busy} onClick={() => void end(id)}>End now</button></li>)}</ul>}
    </section>
  );
}

type Sched = { id: string; kind: string; payload: Record<string, unknown>; run_at: string; status: string; error: string | null };
const ACTS: [string, string][] = [["site:marketplace", "Marketplace"], ["site:clothing", "Clothing store"], ["site:supplier", "Supplier portal"], ["site:driver", "Driver app"], ["freeze:orders", "Order freeze"], ["freeze:payouts", "Payout freeze"], ["commission", "Default commission"]];
const when = (iso: string) => new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const describe = (x: Sched) => x.kind === "site_switch" ? `Switch ${String(x.payload.site)} ${x.payload.enabled ? "on" : "off"}` : x.kind === "freeze" ? `${x.payload.active ? "Freeze" : "Unfreeze"} ${String(x.payload.key)}` : `Default commission to ${String(x.payload.rate)}%`;
/** Plan a change for later. A job applies it at the time; if the job is not available it is applied when a super admin opens this page. */
function Scheduled() {
  const { notify } = useAdmin();
  const [rows, setRows] = useState<Sched[] | null>(null); const [act, setAct] = useState("site:marketplace"); const [on, setOn] = useState(false); const [rate, setRate] = useState("");
  const [at, setAt] = useState(""); const [note, setNote] = useState(""); const [busy, setBusy] = useState("");
  const load = () => { const db = supabase; if (!db) return; void db.from("scheduled_changes").select("id, kind, payload, run_at, status, error").order("run_at", { ascending: false }).limit(12).then(r => setRows(r.error ? [] : (r.data ?? []) as Sched[])); };
  useEffect(() => { void requireSupabase().rpc("run_due_changes_now").then(() => load(), () => load()); }, []);
  const [kind, key] = act.split(":");
  const add = async () => {
    const run = new Date(at); if (!at || Number.isNaN(run.getTime())) { notify("Choose a date and time."); return; }
    const payload = kind === "site" ? { site: key, enabled: on } : kind === "freeze" ? { key, active: on } : { rate: Number(rate) };
    setBusy("add");
    const { error } = await requireSupabase().rpc("schedule_change", { p_kind: kind === "site" ? "site_switch" : kind === "freeze" ? "freeze" : "default_commission", p_payload: payload, p_run_at: run.toISOString(), p_note: note.trim() || null });
    setBusy(""); if (error) { notify(error.message); return; } notify("Scheduled."); setNote(""); load();
  };
  const cancel = async (id: string) => { setBusy(id); const { error } = await requireSupabase().rpc("cancel_scheduled_change", { p_id: id }); setBusy(""); if (error) notify(error.message); else load(); };
  const pending = (rows ?? []).filter(r => r.status === "pending"), past = (rows ?? []).filter(r => r.status !== "pending").slice(0, 4);
  return (
    <section className="cc-card" aria-label="Scheduled changes">
      <header><span className="cc-ic"><CalendarClock size={20} /></span><h3>Scheduled changes</h3></header>
      <select className="cc-q" aria-label="What to change" value={act} onChange={e => setAct(e.target.value)}>{ACTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      {kind === "commission"
        ? <input className="cc-q" inputMode="decimal" placeholder="New default rate, %" aria-label="Rate" value={rate} onChange={e => setRate(e.target.value)} />
        : <div className="cc-tabs" role="tablist">{[[true, kind === "site" ? "Switch on" : "Freeze"], [false, kind === "site" ? "Switch off" : "Unfreeze"]].map(([v, l]) => <button key={String(l)} role="tab" aria-selected={on === v} className={on === v ? "on" : ""} onClick={() => setOn(v as boolean)}>{l as string}</button>)}</div>}
      <input className="cc-q" type="datetime-local" aria-label="When" value={at} onChange={e => setAt(e.target.value)} />
      <input className="cc-q" placeholder={kind === "freeze" && on ? "Reason (shown on the freeze)" : "Note (optional)"} aria-label="Note" maxLength={300} value={note} onChange={e => setNote(e.target.value)} />
      <button className="cc-open" disabled={!!busy || !at || (kind === "commission" && !rate.trim()) || (kind === "freeze" && on && !note.trim())} onClick={() => void add()}>{busy === "add" ? "Saving…" : "Schedule"}</button>
      {rows && pending.length > 0 && <ul className="cc-list">{pending.map(x => <li key={x.id}><span><b>{describe(x)}</b><small>{when(x.run_at)}</small></span><button className="cc-manage" disabled={!!busy} onClick={() => void cancel(x.id)}>Cancel</button></li>)}</ul>}
      {rows && past.length > 0 && <ul className="cc-feed">{past.map(x => <li key={x.id}><span className="ic"><CalendarClock size={15} /></span><span className="tx"><b>{describe(x)}</b><small>{x.status}{x.error ? `: ${x.error}` : ""}</small></span><time>{when(x.run_at)}</time></li>)}</ul>}
    </section>
  );
}

/** Super admin only: one place that shows every Ashawa Online site with its real, live numbers. */
export default function ControlCenter(): ReactNode {
  const { products, industries, categories, orders, quotes, staff, deliveries, newQuoteCount, activities, loading } = useAdmin();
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
      db.from("payments").select("id", { count: "exact", head: true }).eq("status", "submitted"),
      db.from("returns_disputes").select("id", { count: "exact", head: true }).not("status", "in", "(rejected,resolved)"),
    ]).then(([s, p, o, sl, pr, pay, ret]) => { if (!off) setC({ suppliers: n(s), pendingSuppliers: n(p), online: n(o), slides: n(sl), promos: n(pr), payments: n(pay), returns: n(ret) }); });
    return () => { off = true; };
  }, []);

  const fashionIds = new Set(industries.filter(i => i.storefront === "fashion").map(i => i.id));
  const fashionCats = new Set(categories.filter(k => fashionIds.has(k.industry_id)).map(k => k.id));
  const clothing = products.filter(p => p.category_id && fashionCats.has(p.category_id)).length;
  const otherIndustries = industries.filter(i => i.storefront !== "fashion");
  const openOrders = orders.filter(o => !["delivered", "completed", "cancelled"].includes(o.status)).length;
  const active = deliveries.filter(d => ["assigned", "in_transit"].includes(d.status)).length;
  const team = staff.filter(m => m.active).length;
  const unassigned = deliveries.filter(d => !d.assigned_to && !["delivered", "cancelled", "failed"].includes(d.status)).length;
  const attention: { Icon: LucideIcon; label: string; n: number | null; to: string }[] = [
    { Icon: Building2, label: "Suppliers waiting for review", n: c.pendingSuppliers, to: "/admin/suppliers" },
    { Icon: Wallet, label: "Payments to verify", n: c.payments, to: "/admin/payments" },
    { Icon: RotateCcw, label: "Open returns and disputes", n: c.returns, to: "/admin/returns" },
    { Icon: Truck, label: "Deliveries without a driver", n: L(unassigned), to: "/admin/deliveries" },
    { Icon: FileQuestion, label: "New quote requests", n: L(newQuoteCount), to: "/admin/quotations" },
  ];
  const todo = attention.filter(a => a.n);
  const roles = Object.entries(staff.filter(m => m.active).reduce<Record<string, number>>((a, m) => { a[m.role] = (a[m.role] ?? 0) + 1; return a; }, {}));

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
      <section className="cc-card cc-attn" aria-label="Needs attention">
        <header><span className="cc-ic"><AlertTriangle size={20} /></span><h3>Needs attention</h3></header>
        {loading && c.payments === null ? <p className="cc-empty">Checking…</p> : todo.length === 0 ? <p className="cc-ok">All clear. Nothing is waiting for you.</p> : (
          <ul className="cc-todo">{todo.map(a => <li key={a.label}><Link to={a.to}><span className="ic"><a.Icon size={18} /></span><b>{a.label}</b><em>{a.n}</em><ArrowUpRight size={16} /></Link></li>)}</ul>)}
      </section>
      <div className="cc-two">
        <section className="cc-card" aria-label="Recent activity">
          <header><span className="cc-ic"><ActivityIcon size={20} /></span><h3>Recent activity</h3><Link className="cc-more" to="/admin/activity">Full log</Link></header>
          {activities.length === 0 ? <p className="cc-empty">{loading ? "Loading…" : "No activity yet"}</p> : (
            <ul className="cc-feed">{activities.slice(0, 10).map(a => <li key={a.id}><span className="ic">{activityIcon(a.description)}</span><span className="tx"><b>{a.description}</b><small>{a.actor_name || "System"}</small></span><time>{ago(a.created_at)}</time></li>)}</ul>)}
        </section>
        <section className="cc-card" aria-label="Quick controls">
          <header><span className="cc-ic"><ShieldCheck size={20} /></span><h3>Quick controls</h3></header>
          <div className="cc-roles">{roles.length === 0 ? <small>{loading ? "Loading…" : "No active staff"}</small> : roles.map(([r, n]) => <span key={r}><b>{n}</b>{r}</span>)}</div>
          <div className="cc-links">
            <Link to="/admin/staff"><HandCoins size={18} />Staff and roles</Link>
            <Link to="/admin/commissions"><Percent size={18} />Commissions</Link>
            <Link to="/admin/activity"><ActivityIcon size={18} />Activity log</Link>
            <Link to="/admin/settings"><SettingsIcon size={18} />Settings</Link>
          </div>
        </section>
      </div>
      <div className="cc-two"><Broadcast /><LockAccounts /></div>
      <div className="cc-two"><DefaultCommission /><Logins /></div>
      <div className="cc-two"><Freezes /><Blocklist /></div>
      <div className="cc-two"><TempAccess /><Scheduled /></div>
      <ActAs />
      <div className="cc-grid">{sites.map(s => <Card key={s.key} s={s} on={s.sw ? map[s.sw]?.enabled !== false : true} busy={busy === s.sw} toggle={() => s.sw && void flip(s.sw, s.name, map[s.sw]?.enabled !== false)} />)}</div>
    </div>
  );
}
