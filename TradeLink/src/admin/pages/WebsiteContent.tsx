import { useEffect, useState } from "react";
import { callRpc, useAction, useLoad, ErrorNote } from "../suite";
import { HOME_SECTIONS, PAGE_SLUGS, useSiteSettings, type PageDoc } from "../../lib/siteSettings";

/** Save one settings group (maintenance, seo or pages). */
function useSave(reload: () => void) {
  const { busy, run } = useAction();
  return { busy, save: (key: string, value: unknown, msg: string) => run(async () => { await callRpc("set_site_setting", { p_key: key, p_value: value }); reload(); }, msg) };
}
const SETUP = "Run the website settings update (0059_site_settings.sql) in Supabase first.";

export function MaintenanceTab({ edit }: { edit: boolean }) {
  const { settings, loaded, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [on, setOn] = useState(false); const [msg, setMsg] = useState("");
  useEffect(() => { setOn(!!settings.maintenance.on); setMsg(settings.maintenance.message ?? ""); }, [settings.maintenance]);
  return (
    <div className="su-card"><h3><span>Maintenance mode</span><span className={`status ${on ? "warn" : "good"}`}>{on ? "Site is closed" : "Site is open"}</span></h3>
      <p>When it is on, visitors see your message instead of the shop. Staff can still sign in at /login and use the admin.</p>
      <label className="su-form" style={{ display: "grid", gap: 6, fontWeight: 600 }}>Message for visitors
        <textarea rows={3} maxLength={300} disabled={!edit} value={msg} onChange={e => setMsg(e.target.value)} placeholder="We are updating the shop and will be back shortly." style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, font: "inherit" }} /></label>
      <div className="su-row">
        <label className="su-row" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" disabled={!edit} checked={on} onChange={e => setOn(e.target.checked)} /> Close the website for visitors</label>
        {edit && <button className="btn green" disabled={busy} onClick={() => { if (on && !window.confirm("Close the website for all visitors now?")) return; void save("maintenance", { on, message: msg.trim() }, on ? "Website is closed." : "Website is open."); }}>Save</button>}
      </div>
      {!loaded && <p className="su-muted">Loading…</p>}
    </div>
  );
}

export function SeoTab({ edit }: { edit: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [title, setTitle] = useState(""); const [desc, setDesc] = useState(""); const [img, setImg] = useState("");
  useEffect(() => { setTitle(settings.seo.title ?? ""); setDesc(settings.seo.description ?? ""); setImg(settings.seo.image ?? ""); }, [settings.seo]);
  return (
    <div className="su-card"><h3><span>Search and sharing</span></h3>
      <p>This is what Google shows, and what appears when someone shares your link in WhatsApp, Telegram or Facebook.</p>
      <form className="su-form" onSubmit={e => { e.preventDefault(); void save("seo", { title: title.trim(), description: desc.trim(), image: img.trim() }, "Saved."); }}>
        <label>Site title <small className="su-muted">{title.length}/60</small><input disabled={!edit} maxLength={70} value={title} onChange={e => setTitle(e.target.value)} placeholder="Ashawa Online · Wholesale and retail marketplace" /></label>
        <label>Description <small className="su-muted">{desc.length}/160</small><textarea disabled={!edit} rows={3} maxLength={200} value={desc} onChange={e => setDesc(e.target.value)} placeholder="Buy food, clothing and more in bulk or single units, delivered across Ethiopia." style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, font: "inherit" }} /></label>
        <label>Share image address (optional)<input disabled={!edit} pattern="https://.*" title="Start with https://" value={img} onChange={e => setImg(e.target.value)} placeholder="https://…" /></label>
        <div className="seo-prev"><small>{(typeof window !== "undefined" ? window.location.host : "")}</small><b>{title || "Ashawa Online"}</b><span>{desc || "Your description appears here."}</span></div>
        {edit && <div className="su-row end"><button className="btn green" disabled={busy}>{busy ? "Saving…" : "Save"}</button></div>}
      </form>
    </div>
  );
}

export function PagesTab({ edit }: { edit: boolean }) {
  const { settings, loaded, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [slug, setSlug] = useState(PAGE_SLUGS[0].slug);
  const doc: PageDoc = settings.pages[slug] ?? {};
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [pub, setPub] = useState(false);
  useEffect(() => { setTitle(doc.title ?? PAGE_SLUGS.find(p => p.slug === slug)?.label ?? ""); setBody(doc.body ?? ""); setPub(!!doc.published); }, [slug, settings.pages]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveCount = Object.values(settings.pages).filter(p => p.published && p.body?.trim()).length;
  return (
    <div className="su-card"><h3><span>Content pages</span><span className="su-muted">{liveCount} live</span></h3>
      <p>Write the pages customers expect to find. A published page gets its own address (/p/{slug}) and a link in the website footer.</p>
      <div className="ord-tabs" aria-label="Page" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {PAGE_SLUGS.map(p => <button key={p.slug} type="button" className={slug === p.slug ? "on" : ""} onClick={() => setSlug(p.slug)} style={{ border: "1px solid var(--line)", borderRadius: 99, padding: "7px 14px", background: slug === p.slug ? "#0b2a4a" : "#fff", color: slug === p.slug ? "#fff" : "inherit", font: "inherit", fontWeight: 600, cursor: "pointer" }}>{p.label}{settings.pages[p.slug]?.published ? " ●" : ""}</button>)}
      </div>
      <form className="su-form" onSubmit={e => { e.preventDefault(); void save("pages", { ...settings.pages, [slug]: { title: title.trim(), body, published: pub && body.trim().length > 0 } }, "Page saved."); }}>
        <label>Page title<input disabled={!edit} maxLength={80} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <label>Text <small className="su-muted">Leave a blank line between paragraphs. Start a line with "## " for a heading and "- " for a list item.</small>
          <textarea disabled={!edit} rows={14} maxLength={20000} value={body} onChange={e => setBody(e.target.value)} style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, font: "inherit", lineHeight: 1.5 }} /></label>
        <div className="su-row"><label className="su-row" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" disabled={!edit} checked={pub} onChange={e => setPub(e.target.checked)} /> Published on the website</label>
          {pub && body.trim() && <a href={`/p/${slug}`} target="_blank" rel="noopener noreferrer" className="su-muted">View page</a>}</div>
        {edit && <div className="su-row end"><button className="btn green" disabled={busy || !loaded}>{busy ? "Saving…" : "Save page"}</button></div>}
      </form>
    </div>
  );
}

export { ErrorNote, SETUP };

export function HomepageTab({ edit }: { edit: boolean }) {
  const { settings, loaded, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [hidden, setHidden] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, { title?: string; sub?: string }>>({});
  useEffect(() => { setHidden(settings.homepage.hidden ?? []); setRows(settings.homepage.rows ?? {}); }, [settings.homepage]);
  const flip = (id: string) => setHidden(h => h.includes(id) ? h.filter(x => x !== id) : [...h, id]);
  const setRow = (id: string, k: "title" | "sub", v: string) => setRows(r => ({ ...r, [id]: { ...r[id], [k]: v } }));
  const dirty = JSON.stringify([hidden.slice().sort(), rows]) !== JSON.stringify([(settings.homepage.hidden ?? []).slice().sort(), settings.homepage.rows ?? {}]);
  return (
    <div className="su-card"><h3><span>Homepage sections</span><span className="su-muted">{HOME_SECTIONS.length - hidden.length} of {HOME_SECTIONS.length} showing</span></h3>
      <p>Choose what customers see on the homepage, and rename the product rows. A section with nothing to show stays hidden on its own. The hero, search and product list always show.</p>
      <div className="hp-list">
        {HOME_SECTIONS.map(sec => {
          const shown = !hidden.includes(sec.id);
          return (
            <div key={sec.id} className={`hp-item${shown ? "" : " off"}`}>
              <label className="hp-top"><input type="checkbox" disabled={!edit} checked={shown} onChange={() => flip(sec.id)} /><span><b>{sec.label}</b><small>{sec.note}</small></span><em>{shown ? "Showing" : "Hidden"}</em></label>
              {sec.row && shown && (
                <div className="hp-txt">
                  <label>Title<input disabled={!edit} maxLength={60} value={rows[sec.id]?.title ?? ""} placeholder={sec.row.title} onChange={e => setRow(sec.id, "title", e.target.value)} /></label>
                  <label>Subtitle<input disabled={!edit} maxLength={90} value={rows[sec.id]?.sub ?? ""} placeholder={sec.row.sub || "None"} onChange={e => setRow(sec.id, "sub", e.target.value)} /></label>
                </div>)}
            </div>);
        })}
      </div>
      <div className="su-row end">
        {edit && <button className="btn" disabled={busy || !dirty} onClick={() => { setHidden(settings.homepage.hidden ?? []); setRows(settings.homepage.rows ?? {}); }}>Undo changes</button>}
        {edit && <button className="btn green" disabled={busy || !dirty || !loaded} onClick={() => void save("homepage", { hidden, rows: Object.fromEntries(Object.entries(rows).filter(([, v]) => v.title?.trim() || v.sub?.trim())) }, "Homepage saved.")}>{busy ? "Saving…" : "Save homepage"}</button>}
      </div>
      <a href="/" target="_blank" rel="noopener noreferrer" className="su-muted">Open the website to check it</a>
    </div>
  );
}

type Insights = {
  days: number; visits: number; prev_visits: number; visitors: number; prev_visitors: number; viewers: number; searchers: number; product_views: number; searches: number; empty_searches: number; business: number; individual: number;
  top_terms: { term: string; n: number; empty: number }[]; missed_terms: { term: string; n: number }[]; top_products: { name: string; n: number }[]; top_categories: { name: string; n: number }[]; top_industries: { name: string; n: number }[];
};
const delta = (now: number, prev: number) => prev <= 0 ? (now > 0 ? "new" : "—") : `${now >= prev ? "+" : ""}${Math.round(((now - prev) / prev) * 100)}%`;
function Rank({ title, rows, empty }: { title: string; rows: { label: string; n: number; note?: string }[]; empty: string }) {
  const max = Math.max(1, ...rows.map(r => r.n));
  return (
    <div className="su-card"><h3><span>{title}</span></h3>
      {rows.length === 0 ? <p className="su-muted">{empty}</p> : <ol className="in-rank">{rows.map(r => <li key={r.label}><span><b>{r.label}</b>{r.note && <small>{r.note}</small>}</span><i style={{ width: `${(r.n / max) * 100}%` }} /><em>{r.n}</em></li>)}</ol>}
    </div>
  );
}
export function InsightsTab() {
  const [days, setDays] = useState(30);
  const q = useLoad(() => callRpc<Insights>("site_insights", { p_days: days }), [days]);
  const d = q.data;
  const pct = (a: number, b: number) => b > 0 ? `${Math.round((a / b) * 100)}%` : "—";
  return (
    <div className="in-wrap">
      <div className="su-row" role="group" aria-label="Period">{[7, 30, 90].map(n => <button key={n} className="su-ico-btn" aria-pressed={days === n} style={days === n ? { background: "#0b2a4a", color: "#fff" } : undefined} onClick={() => setDays(n)}>Last {n} days</button>)}</div>
      <ErrorNote text={q.error ? `${q.error} ${q.error.toLowerCase().includes("function") ? "Run the website update (0062_homepage_and_insights.sql) in Supabase." : ""}` : ""} />
      {d && <>
        <div className="in-kpi">
          <div><small>Visitors</small><b>{d.visitors}</b><span>{delta(d.visitors, d.prev_visitors)} vs before</span></div>
          <div><small>Visits</small><b>{d.visits}</b><span>{delta(d.visits, d.prev_visits)} vs before</span></div>
          <div><small>Product views</small><b>{d.product_views}</b><span>{d.viewers} visitors looked</span></div>
          <div><small>Searches</small><b>{d.searches}</b><span>{d.empty_searches} found nothing</span></div>
        </div>
        <div className="su-card"><h3><span>From visit to interest</span><span className="su-muted">share of visitors</span></h3>
          <div className="in-fun">
            {[["Visited the website", d.visitors, "100%"], ["Searched for something", d.searchers, pct(d.searchers, d.visitors)], ["Opened a product", d.viewers, pct(d.viewers, d.visitors)]].map(([l, n, p]) => (
              <div key={String(l)}><span>{l}</span><i style={{ width: d.visitors > 0 ? `${Math.max(3, (Number(n) / d.visitors) * 100)}%` : "3%" }} /><b>{n} <small>{p}</small></b></div>))}
          </div>
          <p className="su-muted">Buyers: {d.business} businesses, {d.individual} individuals (by the option they chose on the site).</p>
        </div>
        <div className="in-grid">
          <Rank title="Most viewed products" rows={d.top_products.map(r => ({ label: r.name, n: r.n }))} empty="No product views yet." />
          <Rank title="Most opened departments" rows={d.top_industries.map(r => ({ label: r.name, n: r.n }))} empty="No department views yet." />
          <Rank title="Most opened categories" rows={d.top_categories.map(r => ({ label: r.name, n: r.n }))} empty="No category views yet." />
          <Rank title="What people search for" rows={d.top_terms.map(r => ({ label: r.term, n: r.n, note: r.empty ? `${r.empty} without results` : undefined }))} empty="No searches yet." />
          <Rank title="Searches that found nothing" rows={d.missed_terms.map(r => ({ label: r.term, n: r.n }))} empty="Every search found something." />
        </div>
        <p className="su-muted">Searches that found nothing are products customers want and you do not list yet. Counts are anonymous: no names and no addresses.</p>
      </>}
      {!d && q.loading && <p className="su-muted">Loading…</p>}
    </div>
  );
}
