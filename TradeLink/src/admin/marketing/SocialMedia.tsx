import { useMemo, useState } from "react";
import { CalendarDays, Check, Copy, ExternalLink, Pencil, Plus, Send, Trash2, Users } from "lucide-react";
import { NETWORKS, type SocialKey } from "../../lib/socials";
import { loadContact } from "../../lib/contact";
import { requireSupabase } from "../../lib/supabase";
import { ErrorNote, Form, Modal, useAction, useLoad } from "../suite";
import { useAdmin } from "../AdminData";
import { SHARE, STATUS, type Post, postWhen, shareUrl } from "./socialShared";

const inputDate = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v)) || 0));

/** Social pages (links, followers) and the post calendar. Posting itself happens on each network; this plans, tracks and shares. */
export default function SocialMedia({ edit }: { edit: boolean }) {
  const { notify, search } = useAdmin();
  const { busy, run } = useAction();
  const [form, setForm] = useState<Post | "new" | null>(null);
  const [filter, setFilter] = useState<"coming" | "ideas" | "posted" | "all">("coming");
  const [pages, setPages] = useState<Record<string, { followers: string; note: string }> | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});
  const posts = useLoad(async () => {
    const { data, error } = await requireSupabase().from("social_posts").select("*").order("scheduled_at", { ascending: true, nullsFirst: false });
    if (error) throw error;
    return (data ?? []) as Post[];
  });
  const accounts = useLoad(async () => {
    const [a, c] = await Promise.all([requireSupabase().from("social_accounts").select("*"), requireSupabase().from("contact_settings").select("socials").maybeSingle()]);
    if (a.error) throw a.error;
    const s = (c.data?.socials && typeof c.data.socials === "object" ? c.data.socials : {}) as Record<string, string>;
    setLinks(s);
    return (a.data ?? []) as { network: string; followers: number | null; note: string }[];
  });
  const rows = posts.data ?? [];
  const now = Date.now();
  const q = search.toLowerCase();
  const shown = useMemo(() => rows.filter(p => `${p.title} ${p.caption}`.toLowerCase().includes(q)).filter(p =>
    filter === "all" ? true : filter === "ideas" ? p.status === "idea" : filter === "posted" ? p.status === "posted" : p.status === "planned"), [rows, q, filter]);
  const late = rows.filter(p => p.status === "planned" && p.scheduled_at && new Date(p.scheduled_at).getTime() < now).length;
  const total = (k: "followers") => (accounts.data ?? []).reduce((n, a) => n + (a[k] ?? 0), 0);

  const savePost = (f: FormData, id?: string) => run(async () => {
    const nets = f.getAll("net").map(String);
    const when = String(f.get("when") || "");
    const status = String(f.get("status")) as Post["status"];
    if (status === "planned" && !when) throw new Error("Pick the date and time this post should go out.");
    const row = {
      title: String(f.get("title") || "").trim(), caption: String(f.get("caption") || "").trim(), networks: nets,
      scheduled_at: when ? new Date(when).toISOString() : null, status,
      image_url: String(f.get("image") || "").trim() || null, link: String(f.get("link") || "").trim() || null,
      reach: num(String(f.get("reach") || "")), likes: num(String(f.get("likes") || "")), clicks: num(String(f.get("clicks") || "")),
      posted_at: status === "posted" ? new Date().toISOString() : null,
    };
    if (!row.title) throw new Error("Give the post a short title.");
    for (const u of [row.image_url, row.link]) if (u && !/^https?:\/\//i.test(u)) throw new Error("Links must start with https://");
    const t = requireSupabase().from("social_posts");
    const { error } = id ? await t.update(row).eq("id", id) : await t.insert(row);
    if (error) throw error;
    setForm(null); posts.reload();
  }, "Post saved");
  const setStatus = (p: Post, status: Post["status"]) => run(async () => {
    const { error } = await requireSupabase().from("social_posts").update({ status, posted_at: status === "posted" ? new Date().toISOString() : null }).eq("id", p.id);
    if (error) throw error; posts.reload();
  }, status === "posted" ? "Marked as posted" : "Updated");
  const remove = (p: Post) => { if (!window.confirm(`Delete "${p.title}"?`)) return; void run(async () => { const { error } = await requireSupabase().from("social_posts").delete().eq("id", p.id); if (error) throw error; posts.reload(); }, "Deleted"); };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); notify("Copied"); } catch { notify("Could not copy. Select the text and copy it."); } };

  const editPages = () => {
    const m: Record<string, { followers: string; note: string }> = {};
    for (const n of NETWORKS) { const a = accounts.data?.find(x => x.network === n.key); m[n.key] = { followers: a?.followers == null ? "" : String(a.followers), note: a?.note ?? "" }; }
    setPages(m);
  };
  const savePages = () => run(async () => {
    if (!pages) return;
    const body = Object.entries(pages).map(([network, v]) => ({ network, followers: num(v.followers), note: v.note.trim().slice(0, 300), updated_at: new Date().toISOString() }));
    const { error } = await requireSupabase().from("social_accounts").upsert(body, { onConflict: "network" });
    if (error) throw error;
    await loadContact(); setPages(null); accounts.reload();
  }, "Pages saved");

  return (
    <div className="mh-stack">
      <ErrorNote text={posts.error || accounts.error} />
      <section className="mh-card" aria-label="Social pages">
        <header><div><h2>Social pages</h2><small>{total("followers").toLocaleString()} followers in total (as you enter them)</small></div>
          {edit && <button className="mh-btn" onClick={editPages}><Pencil size={15} /> Update followers</button>}</header>
        <div className="mh-pages">
          {NETWORKS.map(n => {
            const a = accounts.data?.find(x => x.network === n.key); const url = links[n.key];
            const used = rows.filter(p => p.networks.includes(n.key) && p.status === "posted").length;
            return (
              <article key={n.key} className={url ? "" : "off"}>
                <span className={`sn sn-${n.key}`}>{n.icon(22)}</span>
                <div><b>{n.label}</b><small>{url ? (a?.followers != null ? `${a.followers.toLocaleString()} followers · ${used} posted` : `${used} posted`) : "Link not added yet"}</small>{a?.note && <em>{a.note}</em>}</div>
                {url ? <a className="mh-ic" href={url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${n.label}`}><ExternalLink size={16} /></a> : <span className="mh-ic ghost"><Users size={16} /></span>}
              </article>);
          })}
        </div>
        <p className="mh-note">Page links are set in the Messages tab (Social media) and appear as icons on the website.</p>
      </section>

      <section className="mh-card" aria-label="Post calendar">
        <header><div><h2>Post calendar</h2><small>{late > 0 ? <b className="warn">{late} planned {late === 1 ? "post is" : "posts are"} overdue</b> : "Plan posts, share them in one tap, then mark them posted"}</small></div>
          {edit && <button className="mh-btn main" onClick={() => setForm("new")}><Plus size={15} /> New post</button>}</header>
        <div className="mh-seg" role="group" aria-label="Show">
          {([["coming", "Planned"], ["ideas", "Ideas"], ["posted", "Posted"], ["all", "All"]] as const).map(([k, l]) => <button key={k} aria-pressed={filter === k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>)}
        </div>
        {shown.length === 0 ? <div className="mh-empty"><CalendarDays size={26} /><b>{posts.loading ? "Loading…" : "No posts here"}</b><small>{posts.loading ? "" : "Add the posts you plan to publish so nothing is forgotten."}</small></div> : (
          <div className="mh-posts">
            {shown.map(p => {
              const st = STATUS[p.status]; const over = p.status === "planned" && p.scheduled_at && new Date(p.scheduled_at).getTime() < now;
              return (
                <article key={p.id} className={`mh-post ${p.status}`}>
                  {p.image_url ? <img src={p.image_url} alt="" loading="lazy" /> : <span className="ph"><CalendarDays size={20} /></span>}
                  <div className="body">
                    <div className="top"><b>{p.title}</b><span className={`chip ${st.tone}${over ? " bad" : ""}`}>{over ? "Overdue" : st.label}</span></div>
                    <small>{postWhen(p.scheduled_at)}{p.networks.length > 0 && ` · ${p.networks.map(k => NETWORKS.find(n => n.key === k)?.label ?? k).join(", ")}`}</small>
                    {p.caption && <p>{p.caption}</p>}
                    {p.status === "posted" && (p.reach != null || p.likes != null || p.clicks != null) && <small className="res">{[p.reach != null && `${p.reach.toLocaleString()} reached`, p.likes != null && `${p.likes.toLocaleString()} likes`, p.clicks != null && `${p.clicks.toLocaleString()} clicks`].filter(Boolean).join(" · ")}</small>}
                    <div className="acts">
                      <button onClick={() => copy([p.caption, p.link].filter(Boolean).join("\n\n") || p.title)}><Copy size={14} /> Copy</button>
                      {SHARE.map(s => <a key={s.key} href={shareUrl(s.key, p)} target="_blank" rel="noopener noreferrer"><Send size={14} /> {s.label}</a>)}
                      {edit && p.status !== "posted" && <button className="ok" disabled={busy} onClick={() => setStatus(p, "posted")}><Check size={14} /> Mark posted</button>}
                      {edit && <button onClick={() => setForm(p)}><Pencil size={14} /> Edit</button>}
                      {edit && <button className="del" onClick={() => remove(p)} aria-label="Delete"><Trash2 size={14} /></button>}
                    </div>
                  </div>
                </article>);
            })}
          </div>)}
      </section>

      {form && (
        <Modal title={form === "new" ? "New post" : "Edit post"} kicker="Social media" onClose={() => setForm(null)}>
          <form className="su-form mh-form" onSubmit={e => { e.preventDefault(); void savePost(new FormData(e.currentTarget), form === "new" ? undefined : form.id); }}>
              <label>Title<input name="title" maxLength={120} defaultValue={form === "new" ? "" : form.title} placeholder="e.g. Weekend sunflower oil offer" required /></label>
              <label>Caption<textarea name="caption" rows={5} maxLength={2200} defaultValue={form === "new" ? "" : form.caption} placeholder="The text you will post" /></label>
              <fieldset><legend>Where</legend><div className="mh-checks">
                {[...NETWORKS.map(n => ({ key: n.key as string, label: n.label })), { key: "telegram", label: "Telegram" }, { key: "whatsapp", label: "WhatsApp" }].map(n =>
                  <label key={n.key}><input type="checkbox" name="net" value={n.key} defaultChecked={form !== "new" && form.networks.includes(n.key as SocialKey)} /> {n.label}</label>)}
              </div></fieldset>
              <div className="mh-two">
                <label>Status<select name="status" defaultValue={form === "new" ? "idea" : form.status}>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
                <label>Date and time<input type="datetime-local" name="when" defaultValue={form === "new" ? "" : inputDate(form.scheduled_at)} /></label>
              </div>
              <label>Picture link (optional)<input name="image" type="url" maxLength={500} defaultValue={form === "new" ? "" : form.image_url ?? ""} placeholder="https://…" /></label>
              <label>Link in the post (optional)<input name="link" type="url" maxLength={500} defaultValue={form === "new" ? "" : form.link ?? ""} placeholder="https://tradelink-wholesale.vercel.app" /></label>
              <fieldset><legend>Results after posting (optional)</legend><div className="mh-three">
                <label>Reached<input name="reach" inputMode="numeric" defaultValue={form === "new" ? "" : form.reach ?? ""} /></label>
                <label>Likes<input name="likes" inputMode="numeric" defaultValue={form === "new" ? "" : form.likes ?? ""} /></label>
                <label>Clicks<input name="clicks" inputMode="numeric" defaultValue={form === "new" ? "" : form.clicks ?? ""} /></label>
              </div></fieldset>
              <div className="su-row end"><button className="btn green" disabled={busy}>{busy ? "Saving…" : "Save post"}</button></div>
          </form>
        </Modal>)}

      {pages && (
        <Modal title="Update followers" kicker="Social pages" onClose={() => setPages(null)}>
          <Form submit="Save" busy={busy} onSubmit={() => void savePages()}>
            <div className="mh-form">
              {NETWORKS.map(n => (
                <div key={n.key} className="mh-two">
                  <label>{n.label} followers<input inputMode="numeric" value={pages[n.key]?.followers ?? ""} onChange={e => setPages({ ...pages, [n.key]: { ...pages[n.key], followers: e.target.value.replace(/\D/g, "") } })} /></label>
                  <label>Note<input maxLength={300} value={pages[n.key]?.note ?? ""} onChange={e => setPages({ ...pages, [n.key]: { ...pages[n.key], note: e.target.value } })} placeholder="e.g. posts daily at 6pm" /></label>
                </div>))}
            </div>
          </Form>
        </Modal>)}
    </div>
  );
}
