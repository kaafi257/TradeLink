import { useEffect, useState } from "react";
import { callRpc, useAction, ErrorNote } from "../suite";
import { PAGE_SLUGS, useSiteSettings, type PageDoc } from "../../lib/siteSettings";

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
        <label>Site title <small className="su-muted">{title.length}/60</small><input disabled={!edit} maxLength={70} value={title} onChange={e => setTitle(e.target.value)} placeholder="TradeLink · Wholesale and retail marketplace" /></label>
        <label>Description <small className="su-muted">{desc.length}/160</small><textarea disabled={!edit} rows={3} maxLength={200} value={desc} onChange={e => setDesc(e.target.value)} placeholder="Buy food, clothing and more in bulk or single units, delivered across Ethiopia." style={{ border: "1px solid var(--line)", borderRadius: 10, padding: 10, font: "inherit" }} /></label>
        <label>Share image address (optional)<input disabled={!edit} pattern="https://.*" title="Start with https://" value={img} onChange={e => setImg(e.target.value)} placeholder="https://…" /></label>
        <div className="seo-prev"><small>{(typeof window !== "undefined" ? window.location.host : "")}</small><b>{title || "TradeLink"}</b><span>{desc || "Your description appears here."}</span></div>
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
