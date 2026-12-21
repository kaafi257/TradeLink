import { useState } from "react";
import { callRpc, useAction, useLoad, ErrorNote } from "../suite";
import { startPreview, loadSiteSettings } from "../../lib/siteSettings";
import "./websiteDesign.css";

type Draft = { key: string; value: unknown; publish_at: string | null; updated_at: string; by: string };
type Hist = { id: string; key: string; at: string; by: string; source: string };
type Data = { drafts: Draft[]; history: Hist[] };

const LABEL: Record<string, string> = { brand: "Brand", hero: "Hero text", menu: "Top menu", footer: "Footer links", faq: "FAQ", trust: "Trust badges", maintenance: "Maintenance", seo: "Search & sharing", pages: "Pages", homepage: "Homepage", colors: "Colours" };
const nice = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const SRC: Record<string, string> = { direct: "Saved", draft: "Published draft", scheduled: "Scheduled" };

export function ChangesTab({ edit }: { edit: boolean }) {
  const { data, error, loading, reload } = useLoad(() => callRpc<Data>("list_site_changes"), []);
  const { busy, run } = useAction();
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [when, setWhen] = useState("");
  const drafts = data?.drafts ?? [];
  const chosen = drafts.filter(d => pick[d.key]).map(d => d.key);
  const act = (rpc: string, args: Record<string, unknown>, msg: string, then?: () => void) => run(async () => { await callRpc(rpc, args); then?.(); reload(); void loadSiteSettings(true); }, msg);
  const preview = () => {
    const v: Record<string, unknown> = {};
    for (const d of drafts) if (pick[d.key]) v[d.key] = d.value;
    startPreview(v);
    window.open("/", "_blank");
  };
  const schedule = () => {
    const t = new Date(when);
    if (!when || Number.isNaN(t.getTime())) return;
    void act("schedule_site_drafts", { p_keys: chosen, p_at: t.toISOString() }, "Scheduled.", () => setWhen(""));
  };
  return (
    <div className="wd-grid" style={{ gridTemplateColumns: "minmax(0,1.5fr) minmax(0,1fr)" }}>
      <div className="su-card">
        <h3><span>Choose what to publish</span><span className="su-muted">{drafts.length} waiting</span></h3>
        <ErrorNote text={error} />
        {loading && <p className="su-muted">Loading…</p>}
        {!loading && !error && drafts.length === 0 && <p className="su-muted">Nothing is waiting. Use “Save draft” in Design or Trust &amp; FAQ to prepare a change without showing it yet.</p>}
        {drafts.map(d => (
          <label className="wd-sw row wd-chk" key={d.key}>
            <input type="checkbox" disabled={!edit} checked={!!pick[d.key]} onChange={e => setPick({ ...pick, [d.key]: e.target.checked })} />
            <span><b>{LABEL[d.key] ?? d.key}</b><br /><small className="su-muted">{d.by ? `Draft by ${d.by}` : "Draft"} · {nice(d.updated_at)}</small></span>
            <span className={`status ${d.publish_at ? "warn" : ""}`} style={{ marginLeft: "auto" }}>{d.publish_at ? `Goes live ${nice(d.publish_at)}` : "Draft"}</span>
          </label>
        ))}
        {drafts.length > 0 && <p className="su-muted">Unticked changes stay as drafts.</p>}
        {edit && drafts.length > 0 && <>
          <label className="wd-f">Go live at (optional)<input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} /></label>
          <div className="su-row" style={{ justifyContent: "flex-end" }}>
            <button className="btn ghost" disabled={busy || !chosen.length} onClick={() => { if (window.confirm("Discard the chosen drafts?")) void act("discard_site_drafts", { p_keys: chosen }, "Drafts discarded.", () => setPick({})); }}>Discard</button>
            <button className="btn ghost" disabled={busy || !chosen.length} onClick={preview}>Preview selected</button>
            <button className="btn ghost" disabled={busy || !chosen.length || !when} onClick={schedule}>Schedule</button>
            <button className="btn green" disabled={busy || !chosen.length} onClick={() => void act("publish_site_drafts", { p_keys: chosen }, "Published.", () => setPick({}))}>Publish selected</button>
          </div>
          {drafts.some(d => d.publish_at && pick[d.key]) && <div className="su-row"><button className="su-ico-btn" disabled={busy} onClick={() => void act("unschedule_site_drafts", { p_keys: chosen }, "Schedule removed.")}>Cancel schedule for chosen</button></div>}
        </>}
      </div>
      <div className="su-card">
        <h3><span>Recent history</span></h3>
        {(data?.history ?? []).length === 0 && !loading && <p className="su-muted">Changes appear here after they go live.</p>}
        {(data?.history ?? []).map(h => (
          <div className="wd-link" key={h.id} style={{ gridTemplateColumns: "minmax(0,1fr) auto" }}>
            <span><b>{LABEL[h.key] ?? h.key}</b><br /><small className="su-muted">{SRC[h.source] ?? h.source}{h.by ? ` · ${h.by}` : ""} · {nice(h.at)}</small></span>
            {edit && <button className="su-ico-btn" disabled={busy} onClick={() => { if (window.confirm("Put this version back as a draft?")) void act("restore_site_history", { p_id: h.id }, "Restored as a draft. Preview it, then publish."); }}>Restore</button>}
          </div>
        ))}
        <p className="su-muted">Saves made in Homepage, Pages, Search and Maintenance publish at once and also appear here.</p>
      </div>
    </div>
  );
}
