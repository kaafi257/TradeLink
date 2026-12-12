import { useMemo, useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, Copy, CopyPlus, Download, ExternalLink, MoreHorizontal, Kanban, LayoutList, Pencil, Plus, Send, Trash2, TrendingUp, Users } from "lucide-react";
import { NETWORKS } from "../../lib/socials";
import { loadContact } from "../../lib/contact";
import { requireSupabase } from "../../lib/supabase";
import { ErrorNote, Form, Modal, useAction, useLoad } from "../suite";
import { useAdmin } from "../AdminData";
import PostEditor, { type Draft } from "./PostEditor";
import { FLOW, KINDS, SHARE, STATUS, csvOf, dayKey, initials, isOverdue, postWhen, shareUrl, type Member, type Post, type Status } from "./socialShared";

const num = (v: string) => (v.trim() === "" ? null : Math.max(0, Math.round(Number(v)) || 0));
const netIcon = (k: string) => NETWORKS.find(n => n.key === k);
type View = "board" | "calendar" | "list";

/** The social media team's workspace: stages on a board, a month calendar, and a list, with who is responsible for each post. */
export default function SocialMedia({ edit }: { edit: boolean }) {
  const { notify, search } = useAdmin();
  const { busy, run } = useAction();
  const [view, setView] = useState<View>("board");
  const [more, setMore] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ post: Post | null; day?: string } | null>(null);
  const [net, setNet] = useState(""); const [who, setWho] = useState("");
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [pickDay, setPickDay] = useState(() => dayKey(new Date()));
  const [pages, setPages] = useState<Record<string, { followers: string; note: string }> | null>(null);
  const [links, setLinks] = useState<Record<string, string>>({});

  const team = useLoad(async () => { const { data } = await requireSupabase().rpc("marketing_team"); return ((data ?? []) as Member[]); });
  const posts = useLoad(async () => {
    const { data, error } = await requireSupabase().from("social_posts").select("*").order("scheduled_at", { ascending: true, nullsFirst: false });
    if (error) throw error;
    return (data ?? []) as Post[];
  });
  // The studio columns arrive with migration 0088. Until then the page still works with the simpler stages.
  const studio = posts.data ? (posts.data.length === 0 ? team.data !== null && (team.data.length > 0) : "kind" in posts.data[0]!) : false;
  const accounts = useLoad(async () => {
    const [a, c] = await Promise.all([requireSupabase().from("social_accounts").select("*"), requireSupabase().from("contact_settings").select("socials").maybeSingle()]);
    if (a.error) throw a.error;
    setLinks((c.data?.socials && typeof c.data.socials === "object" ? c.data.socials : {}) as Record<string, string>);
    return (a.data ?? []) as { network: string; followers: number | null; note: string }[];
  });
  const promos = useLoad(async () => { const { data } = await requireSupabase().from("promotions").select("id,name").in("status", ["active", "scheduled", "pending", "draft", "paused"]).order("created_at", { ascending: false }).limit(60); return (data ?? []) as { id: string; name: string }[]; });
  const members = team.data ?? [];
  const all = posts.data ?? [];
  const q = search.toLowerCase();
  const rows = useMemo(() => all.filter(p => (!net || p.networks.includes(net)) && (!who || (who === "none" ? !p.assignee : p.assignee === who)) && `${p.title} ${p.caption}`.toLowerCase().includes(q)), [all, net, who, q]);
  const name = (id?: string | null) => members.find(m => m.id === id)?.full_name;
  const now = Date.now(), d30 = now - 30 * 864e5, wk = now + 7 * 864e5;
  const posted30 = all.filter(p => p.status === "posted" && new Date(p.posted_at ?? p.created_at).getTime() >= d30);
  const kpi = {
    week: all.filter(p => p.status === "planned" && p.scheduled_at && new Date(p.scheduled_at).getTime() >= now && new Date(p.scheduled_at).getTime() < wk).length,
    review: all.filter(p => p.status === "review").length, late: all.filter(isOverdue).length, posted: posted30.length,
    reach: posted30.reduce((n, p) => n + (p.reach ?? 0), 0), eng: posted30.reduce((n, p) => n + (p.likes ?? 0) + (p.clicks ?? 0), 0),
  };
  const best = [...posted30].sort((a, b) => ((b.likes ?? 0) + (b.clicks ?? 0) + (b.reach ?? 0) / 10) - ((a.likes ?? 0) + (a.clicks ?? 0) + (a.reach ?? 0) / 10))[0];
  const withResults = posted30.filter(p => p.reach != null || p.likes != null || p.clicks != null);
  const score = (p: Post) => (p.likes ?? 0) + (p.clicks ?? 0) * 2 + (p.reach ?? 0) / 20;
  const dayAvg = [0, 1, 2, 3, 4, 5, 6].map(d => { const l = all.filter(p => p.status === "posted" && p.scheduled_at && new Date(p.scheduled_at).getDay() === d && (p.reach != null || p.likes != null)); return { d, n: l.length, v: l.length ? l.reduce((s, p) => s + score(p), 0) / l.length : 0 }; });
  const bestDay = [...dayAvg].filter(x => x.n >= 1).sort((a, b) => b.v - a.v)[0];
  const hourAvg = new Map<number, { n: number; v: number }>();
  for (const p of all) if (p.status === "posted" && p.scheduled_at && (p.reach != null || p.likes != null)) { const h = new Date(p.scheduled_at).getHours(); const x = hourAvg.get(h) ?? { n: 0, v: 0 }; hourAvg.set(h, { n: x.n + 1, v: x.v + score(p) }); }
  const bestHour = [...hourAvg.entries()].map(([h, x]) => ({ h, v: x.v / x.n })).sort((a, b) => b.v - a.v)[0];
  const perNet = NETWORKS.map(n => { const l = posted30.filter(p => p.networks.includes(n.key)); return { n, posts: l.length, reach: l.reduce((s, p) => s + (p.reach ?? 0), 0), eng: l.reduce((s, p) => s + (p.likes ?? 0) + (p.clicks ?? 0), 0) }; }).filter(x => x.posts > 0);
  const maxReach = Math.max(1, ...perNet.map(x => x.reach));
  const followers = (accounts.data ?? []).reduce((n, a) => n + (a.followers ?? 0), 0);

  const save = (d: Draft) => run(async () => {
    if (!d.title.trim()) throw new Error("Give the post a short title.");
    if (d.status === "planned" && !d.when) throw new Error("Pick the date and time this post goes out.");
    for (const u of [d.image.trim(), d.link.trim()]) if (u && !/^https?:\/\//i.test(u)) throw new Error("Links must start with https://");
    const row: Record<string, unknown> = {
      title: d.title.trim(), caption: d.caption.trim(), networks: d.networks, scheduled_at: d.when ? new Date(d.when).toISOString() : null, status: d.status,
      image_url: d.image.trim() || null, link: d.link.trim() || null, reach: num(d.reach), likes: num(d.likes), clicks: num(d.clicks),
      posted_at: d.status === "posted" ? (editing?.post?.posted_at ?? new Date().toISOString()) : null,
    };
    if (studio) Object.assign(row, { kind: d.kind, assignee: d.assignee || null, notes: d.notes.trim(), promotion_id: d.promo || null });
    const t = requireSupabase().from("social_posts");
    const { error } = editing?.post ? await t.update(row).eq("id", editing.post.id) : await t.insert(row);
    if (error) throw error;
    setEditing(null); posts.reload();
  }, "Post saved");
  const move = (p: Post, status: Status) => run(async () => {
    const { error } = await requireSupabase().from("social_posts").update({ status, posted_at: status === "posted" ? new Date().toISOString() : null }).eq("id", p.id);
    if (error) throw error; posts.reload();
  }, `Moved to ${STATUS[status].label}`);
  const duplicate = (p: Post) => run(async () => {
    const row: Record<string, unknown> = { title: `${p.title} (copy)`.slice(0, 120), caption: p.caption, networks: p.networks, status: "idea", image_url: p.image_url, link: p.link, scheduled_at: null };
    if (studio) Object.assign(row, { kind: p.kind ?? "post", assignee: p.assignee ?? null, notes: p.notes ?? "", promotion_id: p.promotion_id ?? null });
    const { error } = await requireSupabase().from("social_posts").insert(row);
    if (error) throw error; posts.reload();
  }, "Copied as a new idea");
  const exportCsv = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff" + csvOf(rows, name)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `social-posts-${dayKey(new Date())}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const remove = (p: Post) => { if (!window.confirm(`Delete "${p.title}"?`)) return; void run(async () => { const { error } = await requireSupabase().from("social_posts").delete().eq("id", p.id); if (error) throw error; posts.reload(); }, "Deleted"); };
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(t); notify("Copied"); } catch { notify("Could not copy. Select the text and copy it."); } };
  const nextOf = (p: Post): Status | null => { const i = FLOW.indexOf(p.status); return i >= 0 && i < FLOW.length - 1 ? FLOW[i + 1]! : null; };
  const stages: Status[] = studio ? FLOW : ["idea", "planned", "posted"];
  const openPage = () => setPages(Object.fromEntries(NETWORKS.map(n => { const a = accounts.data?.find(x => x.network === n.key); return [n.key, { followers: a?.followers == null ? "" : String(a.followers), note: a?.note ?? "" }]; })));
  const savePages = () => run(async () => {
    if (!pages) return;
    const body = Object.entries(pages).map(([network, v]) => ({ network, followers: num(v.followers), note: v.note.trim().slice(0, 300), updated_at: new Date().toISOString() }));
    const { error } = await requireSupabase().from("social_accounts").upsert(body, { onConflict: "network" });
    if (error) throw error;
    await loadContact(); setPages(null); accounts.reload();
  }, "Pages saved");

  const card = (p: Post, compact = false) => {
    const nx = nextOf(p); const od = isOverdue(p); const wn = name(p.assignee);
    return (
      <article key={p.id} className={`sm-card ${p.status}${od ? " late" : ""}`}>
        {p.image_url && !compact && <img src={p.image_url} alt="" loading="lazy" onError={e => { e.currentTarget.style.display = "none"; }} />}
        <div className="sm-top"><b>{p.title}</b>{od && <span className="chip bad">Overdue</span>}</div>
        <div className="sm-meta">
          <span className="sm-nets">{p.networks.slice(0, 5).map(k => <i key={k} title={netIcon(k)?.label ?? k}>{netIcon(k)?.icon(15) ?? k.slice(0, 2).toUpperCase()}</i>)}</span>
          {p.kind && p.kind !== "post" && <span className="sm-kind">{KINDS[p.kind]}</span>}
          <span className="sm-when">{postWhen(p.scheduled_at)}</span>
        </div>
        {p.promotion_id && !compact && promos.data?.find(x => x.id === p.promotion_id) && <span className="sm-camp">Campaign: {promos.data.find(x => x.id === p.promotion_id)!.name}</span>}
        {p.caption && !compact && <p>{p.caption}</p>}
        {p.status === "posted" && (p.reach != null || p.likes != null || p.clicks != null) && <small className="res">{[p.reach != null && `${p.reach.toLocaleString()} reached`, p.likes != null && `${p.likes.toLocaleString()} likes`, p.clicks != null && `${p.clicks.toLocaleString()} clicks`].filter(Boolean).join(" · ")}</small>}
        <div className="sm-foot">
          {wn ? <span className="sm-who" title={wn}><span className="av sm">{initials(wn)}</span>{wn.split(" ")[0]}</span> : <span className="sm-who none">Unassigned</span>}
          <span className="sm-acts">
            {edit && <button onClick={() => setEditing({ post: p })} aria-label="Edit post" title="Edit"><Pencil size={15} /></button>}
            <button className={more === p.id ? "on" : ""} onClick={() => setMore(more === p.id ? null : p.id)} aria-expanded={more === p.id} aria-label="More actions" title="More"><MoreHorizontal size={17} /></button>
          </span>
        </div>
        {more === p.id && <div className="sm-more">
          <button onClick={() => { void copy([p.caption, p.link].filter(Boolean).join("\n\n") || p.title); setMore(null); }}><Copy size={14} /> Copy caption</button>
          {SHARE.map(sh => <a key={sh.key} href={shareUrl(sh.key, p)} target="_blank" rel="noopener noreferrer" onClick={() => setMore(null)}><Send size={14} /> {sh.label}</a>)}
          {edit && <button onClick={() => { void duplicate(p); setMore(null); }}><CopyPlus size={14} /> Duplicate</button>}
          {edit && <button className="del" onClick={() => { setMore(null); remove(p); }}><Trash2 size={14} /> Delete</button>}
        </div>}
        {edit && nx && <button className="sm-next" disabled={busy} onClick={() => move(p, nx)}>{nx === "posted" ? <Check size={14} /> : <ArrowRight size={14} />} {nx === "posted" ? "Mark posted" : `Move to ${STATUS[nx].label}`}</button>}
      </article>);
  };

  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const cells = Array.from({ length: 42 }, (_, i) => new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7) + i));
  const byDay = useMemo(() => { const m = new Map<string, Post[]>(); for (const p of rows) if (p.scheduled_at) { const k = dayKey(new Date(p.scheduled_at)); m.set(k, [...(m.get(k) ?? []), p]); } return m; }, [rows]);
  const unscheduled = rows.filter(p => !p.scheduled_at && p.status !== "skipped");
  const dayRows = byDay.get(pickDay) ?? [];
  const tiles: [string, string | number, string][] = [
    ["Going out this week", kpi.week, kpi.late > 0 ? `${kpi.late} overdue` : "On track"], ["In review", kpi.review, "waiting for approval"],
    ["Posted, last 30 days", kpi.posted, `${kpi.reach.toLocaleString()} reached`], ["Engagement", kpi.eng.toLocaleString(), "likes and clicks, 30 days"],
  ];

  return (
    <div className="sm">
      <ErrorNote text={posts.error || accounts.error} />
      <div className="sm-kpis">{tiles.map(([l, v, s]) => <div key={l} className="sm-kpi"><small>{l}</small><b>{v}</b><em className={l.startsWith("Going") && kpi.late > 0 ? "bad" : ""}>{s}</em></div>)}</div>

      <section className="mh-card sm-pages" aria-label="Social pages">
        <header><div><h2>Pages</h2><small>{followers > 0 ? `${followers.toLocaleString()} followers across your pages` : "Add follower counts to track growth"}</small></div>
          {edit && <button className="mh-btn" onClick={openPage}><Pencil size={15} /> Update followers</button>}</header>
        <div className="sm-strip">
          {NETWORKS.map(n => {
            const a = accounts.data?.find(x => x.network === n.key); const url = links[n.key];
            const body = <><span className={`sn sn-${n.key}`}>{n.icon(22)}</span><div><b>{n.label}</b><small>{url ? (a?.followers != null ? `${a.followers.toLocaleString()} followers` : "Connected") : "Add link in Messages"}</small></div>{url ? <ExternalLink size={14} /> : <Users size={14} />}</>;
            return url ? <a key={n.key} className="sm-page" href={url} target="_blank" rel="noopener noreferrer">{body}</a> : <div key={n.key} className="sm-page off">{body}</div>;
          })}
        </div>
      </section>

      <section className="mh-card" aria-label="Content planner">
        <header className="sm-bar">
          <div className="mh-seg" role="group" aria-label="View">
            <button className={view === "board" ? "on" : ""} aria-pressed={view === "board"} onClick={() => setView("board")}><Kanban size={15} /> Board</button>
            <button className={view === "calendar" ? "on" : ""} aria-pressed={view === "calendar"} onClick={() => setView("calendar")}><CalendarDays size={15} /> Calendar</button>
            <button className={view === "list" ? "on" : ""} aria-pressed={view === "list"} onClick={() => setView("list")}><LayoutList size={15} /> List</button>
          </div>
          <div className="sm-filters">
            <select value={net} onChange={e => setNet(e.target.value)} aria-label="Network"><option value="">All networks</option>{[...NETWORKS.map(n => [n.key, n.label]), ["telegram", "Telegram"], ["whatsapp", "WhatsApp"]].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {studio && members.length > 0 && <select value={who} onChange={e => setWho(e.target.value)} aria-label="Person"><option value="">Everyone</option><option value="none">Unassigned</option>{members.map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}</select>}
            <button className="mh-btn" onClick={exportCsv} disabled={rows.length === 0} title="Download the posts shown as a spreadsheet"><Download size={15} /> Export</button>
            {edit && <button className="mh-btn main" onClick={() => setEditing({ post: null })}><Plus size={15} /> New post</button>}
          </div>
        </header>

        {view === "board" && <div className="sm-board">{stages.map(s => {
          const col = rows.filter(p => p.status === s || (!studio && s === "idea" && ["drafting", "review", "approved"].includes(p.status)));
          return <div key={s} className={`sm-col ${STATUS[s].tone}`}><h3><span>{STATUS[s].label}</span><em>{col.length}</em></h3><small>{STATUS[s].hint}</small>
            <div className="sm-stack">{col.length === 0 ? <div className="sm-none">Nothing here</div> : col.map(p => card(p))}</div></div>;
        })}</div>}

        {view === "calendar" && <div className="sm-cal">
          <div className="sm-calhead"><button className="mh-ic" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft size={18} /></button>
            <b>{month.toLocaleDateString([], { month: "long", year: "numeric" })}</b>
            <button className="mh-ic" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight size={18} /></button>
            <button className="mh-btn" onClick={() => { const t = new Date(); setMonth(new Date(t.getFullYear(), t.getMonth(), 1)); setPickDay(dayKey(t)); }}>Today</button></div>
          <div className="sm-grid">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(d => <span key={d} className="dow">{d}</span>)}
            {cells.map(c => { const k = dayKey(c); const list = byDay.get(k) ?? [];
              return <button key={k} className={`day${c.getMonth() !== month.getMonth() ? " out" : ""}${k === dayKey(new Date()) ? " today" : ""}${k === pickDay ? " sel" : ""}`} onClick={() => setPickDay(k)} aria-label={`${c.toDateString()}, ${list.length} posts`}>
                <span>{c.getDate()}</span><div>{list.slice(0, 3).map(p => <i key={p.id} className={STATUS[p.status].tone}><b>{p.title}</b></i>)}{list.length > 3 && <em>+{list.length - 3}</em>}</div></button>; })}</div>
          <div className="sm-day"><div className="sm-dayhead"><b>{new Date(`${pickDay}T12:00`).toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</b>{edit && <button className="mh-btn" onClick={() => setEditing({ post: null, day: pickDay })}><Plus size={15} /> Add post</button>}</div>
            {dayRows.length === 0 ? <div className="sm-none">Nothing planned for this day.</div> : <div className="sm-stack">{dayRows.map(p => card(p))}</div>}</div>
          {unscheduled.length > 0 && <div className="sm-day"><b>No date yet</b><div className="sm-stack">{unscheduled.slice(0, 6).map(p => card(p, true))}</div></div>}
        </div>}

        {view === "list" && (rows.length === 0 ? <div className="mh-empty"><CalendarDays size={26} /><b>{posts.loading ? "Loading…" : "No posts yet"}</b><small>Add the posts you plan to publish so nothing is forgotten.</small></div>
          : <div className="sm-listwrap">{rows.map(p => card(p))}</div>)}
      </section>

      <section className="mh-card sm-insights" aria-label="What is working">
        <header><div><h2><TrendingUp size={16} /> What is working</h2><small>Based on the results you enter on posted posts</small></div></header>
        <div className="sm-ins">
          <div className="box"><small>Best day to post</small><b>{bestDay ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][bestDay.d] : "Not enough data"}</b></div>
          <div className="box"><small>Best time</small><b>{bestHour ? `${String(bestHour.h).padStart(2, "0")}:00` : "Not enough data"}</b></div>
          <div className="box"><small>Best post, 30 days</small><b>{best ? best.title : "None yet"}</b>{best && <em>{[best.reach != null && `${best.reach.toLocaleString()} reached`, best.likes != null && `${best.likes.toLocaleString()} likes`].filter(Boolean).join(" · ")}</em>}</div>
        </div>
        {perNet.length > 0 ? <div className="sm-bars">{perNet.map(x => <div key={x.n.key} className="row"><span className={`sn sn-${x.n.key}`}>{x.n.icon(16)}</span><div><b>{x.n.label}</b><i style={{ width: `${Math.max(4, (x.reach / maxReach) * 100)}%` }} /></div><em>{x.posts} posts · {x.reach.toLocaleString()} reached · {x.eng.toLocaleString()} engaged</em></div>)}</div>
          : <p className="mh-note">{withResults.length === 0 ? "Mark posts as posted and enter reach, likes and clicks. Tips for the best day and time appear here." : "Add networks to posts to compare them."}</p>}
      </section>
      {!studio && !posts.loading && <p className="mh-note">Team stages, owners and notes switch on after the 0088 database update is run.</p>}

      {editing && <PostEditor key={editing.post?.id ?? `new-${editing.day ?? ""}`} post={editing.post} day={editing.day} team={members} promos={promos.data ?? []} studio={studio} busy={busy} onSave={save} onClose={() => setEditing(null)} />}
      {pages && (
        <Modal title="Update followers" kicker="Social pages" onClose={() => setPages(null)}>
          <Form submit="Save" busy={busy} onSubmit={() => void savePages()}>
            <div className="mh-form">{NETWORKS.map(n => (
              <div key={n.key} className="mh-two">
                <label>{n.label} followers<input inputMode="numeric" value={pages[n.key]?.followers ?? ""} onChange={e => setPages({ ...pages, [n.key]: { ...pages[n.key]!, followers: e.target.value.replace(/\D/g, "") } })} /></label>
                <label>Note<input maxLength={300} value={pages[n.key]?.note ?? ""} onChange={e => setPages({ ...pages, [n.key]: { ...pages[n.key]!, note: e.target.value } })} placeholder="e.g. posts daily at 6pm" /></label>
              </div>))}</div>
          </Form>
        </Modal>)}
    </div>
  );
}
