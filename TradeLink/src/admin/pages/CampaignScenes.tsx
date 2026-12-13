import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Zap, ArrowDown, ArrowUp, Edit3, Eye, EyeOff, Plus, RotateCcw, Trash2, X } from "lucide-react";
import Campaign, { ACTION_LABEL, DEFAULT_SLIDES, SCENE_LABEL } from "../../pages/market/Campaign";
import { uploadProductImage } from "../../lib/upload";
import { errorText, requireSupabase, supabase, type CampaignAction, type CampaignScene, type CampaignSlide } from "../../lib/supabase";
import { useAdmin } from "../AdminData";

const MAX_SCENES = 8;
const toLocal = (iso?: string | null) => { if (!iso) return ""; const d = new Date(iso); return Number.isNaN(+d) ? "" : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
const stateOf = (r: CampaignSlide) => { const t = Date.now(); if (!r.active) return { k: "muted", t: "Off" }; if (r.starts_at && new Date(r.starts_at).getTime() > t) return { k: "warn", t: "Scheduled" }; if (r.ends_at && new Date(r.ends_at).getTime() <= t) return { k: "muted", t: "Ended" }; return { k: "good", t: "Live" }; };
const blank = (order: number): CampaignSlide => ({ id: "", scene: "wholesale", tag: "", title: "", body: "", cta_label: "", cta_action: "shop_wholesale", sort_order: order, active: true });

function SceneModal({ editing, order, onClose, onSaved }: { editing: CampaignSlide | null; order: number; onClose: () => void; onSaved: () => void }) {
  const { notify } = useAdmin();
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState<CampaignSlide>(editing ?? blank(order));
  const [opts, setOpts] = useState<{ products: { id: string; name: string }[]; cats: { id: string; name: string }[] }>({ products: [], cats: [] });
  useEffect(() => {
    if (!supabase) return;
    void supabase.from("public_products").select("id,name").order("name").limit(500).then(r => { if (r.data) setOpts(o => ({ ...o, products: r.data as { id: string; name: string }[] })); });
    void supabase.from("public_categories").select("id,name").order("name").then(r => { if (r.data) setOpts(o => ({ ...o, cats: r.data as { id: string; name: string }[] })); });
  }, []);
  const [pv, setPv] = useState<"desktop" | "phone">("desktop");
  const set = <K extends keyof CampaignSlide>(k: K, v: CampaignSlide[K]) => setF(x => ({ ...x, [k]: v }));
  const pick = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try { set("image_url", await uploadProductImage(file)); } catch (err) { notify(errorText(err, "Could not upload the image")); } finally { setBusy(false); }
  };
  const pickMobile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try { set("mobile_image_url", await uploadProductImage(file)); } catch (err) { notify(errorText(err, "Could not upload the image")); } finally { setBusy(false); }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.starts_at && f.ends_at && new Date(f.ends_at) <= new Date(f.starts_at)) { notify("The end date must be after the start date."); return; }
    if ((f.link_kind === "product" || f.link_kind === "category") && !f.link_id) { notify("Choose which product or category the button opens."); return; }
    const extra = { starts_at: f.starts_at || null, ends_at: f.ends_at || null, mobile_image_url: f.mobile_image_url || null, link_kind: f.link_kind ?? "action", link_id: f.link_kind === "action" || !f.link_kind ? null : f.link_id ?? null };
    const useExtra = !!(extra.starts_at || extra.ends_at || extra.mobile_image_url || extra.link_kind !== "action" || (!!editing && "link_kind" in editing));
    const row = { ...(useExtra ? extra : {}), scene: f.scene, tag: f.tag.trim(), title: f.title.trim(), body: f.body.trim(), cta_label: f.cta_label.trim(), cta_action: f.cta_action, sort_order: f.sort_order, active: f.active ?? true, image_url: f.image_url || null };
    setBusy(true);
    try {
      const t = requireSupabase().from("campaign_slides");
      const { error } = editing ? await t.update(row).eq("id", editing.id) : await t.insert(row);
      if (error) throw error;
      notify("Scene saved."); onSaved(); onClose();
    } catch (err) { notify(errorText(err, "Could not save the scene")); } finally { setBusy(false); }
  };
  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label={editing ? "Edit scene" : "Add a scene"}>
        <button className="modal-x" aria-label="Close" onClick={onClose}><X /></button>
        <small className="kicker">MARKETING</small><h2>{editing ? "Edit scene" : "Add a scene"}</h2>
        <form className="form-grid" onSubmit={save}>
          <label>Animation
            <select value={f.scene} onChange={e => set("scene", e.target.value as CampaignScene)}>{Object.entries(SCENE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          </label>
          <div className="full mk-img">
            <span>Promotion picture <small>(optional. Without one, the scene shows on a blue background)</small></span>
            {f.image_url && <img src={f.image_url} alt="" />}
            <div><label className="btn outline mk-up">{f.image_url ? "Change picture" : "Upload picture"}<input type="file" accept="image/*" hidden onChange={e => void pick(e.target.files?.[0])} /></label>
              {f.image_url && <button type="button" className="btn outline" onClick={() => set("image_url", null)}>Remove</button>}</div>
          </div>
          <div className="full mk-img">
            <span>Phone picture <small>(optional. A tall or square crop for small screens)</small></span>
            {f.mobile_image_url && <img src={f.mobile_image_url} alt="" />}
            <div><label className="btn outline mk-up">{f.mobile_image_url ? "Change phone picture" : "Upload phone picture"}<input type="file" accept="image/*" hidden onChange={e => void pickMobile(e.target.files?.[0])} /></label>
              {f.mobile_image_url && <button type="button" className="btn outline" onClick={() => set("mobile_image_url", null)}>Remove</button>}</div>
          </div>
          <label>Label <input required maxLength={24} value={f.tag} onChange={e => set("tag", e.target.value)} placeholder="e.g. Wholesale" /><small>Small tag above the headline.</small></label>
          <label className="full">Headline <input required maxLength={70} value={f.title} onChange={e => set("title", e.target.value)} placeholder="e.g. Buy in bulk, straight from suppliers" /><small>{f.title.length}/70</small></label>
          <label className="full">Text <textarea maxLength={160} rows={3} value={f.body} onChange={e => set("body", e.target.value)} placeholder="One or two short sentences" /><small>{f.body.length}/160</small></label>
          <label>Button text <input required maxLength={28} value={f.cta_label} onChange={e => set("cta_label", e.target.value)} placeholder="e.g. Shop wholesale" /></label>
          <label>Button opens
            <select value={f.link_kind === "product" || f.link_kind === "category" ? f.link_kind : f.cta_action} onChange={e => { const v = e.target.value; if (v === "product" || v === "category") setF(x => ({ ...x, link_kind: v, link_id: null })); else setF(x => ({ ...x, link_kind: "action", link_id: null, cta_action: v as CampaignAction })); }}>{Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}<option value="product">A specific product</option><option value="category">A category</option></select>
          </label>
          {(f.link_kind === "product" || f.link_kind === "category") && (
            <label>{f.link_kind === "product" ? "Product" : "Category"}
              <select required value={f.link_id ?? ""} onChange={e => set("link_id", e.target.value || null)}><option value="">Choose…</option>
                {(f.link_kind === "product" ? opts.products : opts.cats).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            </label>
          )}
          <label>Starts <input type="datetime-local" value={toLocal(f.starts_at)} onChange={e => set("starts_at", fromLocal(e.target.value))} /><small>Empty = now</small></label>
          <label>Ends <input type="datetime-local" value={toLocal(f.ends_at)} onChange={e => set("ends_at", fromLocal(e.target.value))} /><small>Empty = never</small></label>
          <div className="full mk-pv">
            <div className="mk-pv-tabs" role="tablist"><button type="button" className={pv === "desktop" ? "on" : ""} onClick={() => setPv("desktop")}>Desktop</button><button type="button" className={pv === "phone" ? "on" : ""} onClick={() => setPv("phone")}>Phone</button></div>
            <div className={`mk-pv-box ${pv}`} style={{ backgroundImage: `url(${(pv === "phone" ? f.mobile_image_url || f.image_url : f.image_url) || ""})` }}>
              <span>{f.tag || "Label"}</span><b>{f.title || "Headline"}</b><i>{f.cta_label || "Button"}</i>
            </div>
          </div>
          <label className="checkbox-label"><input type="checkbox" checked={f.active ?? true} onChange={e => set("active", e.target.checked)} /> Show on the website</label>
          <button className="btn green full" type="submit" disabled={busy}>{busy ? "Saving…" : editing ? "Save changes" : "Add scene"}</button>
        </form>
      </div>
    </div>
  );
}

/** Admin -> Marketing: manage the animated campaign on the public homepage (scenes, wording, buttons, order, on/off). Needs migration 0017. */
export default function CampaignScenes({ canEdit = true }: { canEdit?: boolean }) {
  const { notify, search } = useAdmin();
  const [rows, setRows] = useState<CampaignSlide[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [modal, setModal] = useState<{ editing: CampaignSlide | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [autoOffers, setAutoOffers] = useState<{ id: string; name: string; kind: string; ends_at: string | null }[]>([]);
  const [pv, setPv] = useState<"desktop" | "phone">("desktop");
  useEffect(() => {
    void requireSupabase().from("promotions").select("id,name,kind,ends_at").eq("status", "active").order("ends_at", { nullsFirst: false }).limit(6)
      .then(r => { if (!r.error && r.data) setAutoOffers(r.data as { id: string; name: string; kind: string; ends_at: string | null }[]); });
  }, []);

  const load = useCallback(async () => {
    const { data, error } = await requireSupabase().from("campaign_slides").select("*").order("sort_order").order("created_at");
    if (error) { setMissing(true); setRows([]); return; }
    setMissing(false); setRows((data ?? []) as CampaignSlide[]);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (fn: () => PromiseLike<{ error: unknown }>, ok?: string) => {
    setBusy(true);
    try { const { error } = await fn(); if (error) throw error; if (ok) notify(ok); await load(); }
    catch (err) { notify(errorText(err, "Could not update the campaign")); } finally { setBusy(false); }
  };
  const toggle = (r: CampaignSlide) => act(() => requireSupabase().from("campaign_slides").update({ active: !r.active }).eq("id", r.id));
  const remove = (r: CampaignSlide) => { if (window.confirm(`Delete the scene "${r.title}"?`)) void act(() => requireSupabase().from("campaign_slides").delete().eq("id", r.id), "Scene deleted."); };
  const move = async (i: number, d: -1 | 1) => {
    if (!rows) return; const a = rows[i], b = rows[i + d]; if (!a || !b) return;
    // Renumber the whole list so ties never leave the order unchanged.
    const next = rows.map(r => r.id).filter(Boolean); [next[i], next[i + d]] = [next[i + d], next[i]];
    await act(async () => { for (let k = 0; k < next.length; k++) { const { error } = await requireSupabase().from("campaign_slides").update({ sort_order: (k + 1) * 10 }).eq("id", next[k]); if (error) return { error }; } return { error: null }; });
  };
  const restore = () => act(() => requireSupabase().from("campaign_slides").insert(DEFAULT_SLIDES.map(({ scene, tag, title, body, cta_label, cta_action, sort_order }) => ({ scene, tag, title, body, cta_label, cta_action, sort_order, active: true }))), "Default scenes added.");

  const q = search.trim().toLowerCase();
  const shown = useMemo(() => (rows ?? []).filter(r => !q || `${r.tag} ${r.title} ${r.body}`.toLowerCase().includes(q)), [rows, q]);
  const live = (rows ?? []).filter(r => stateOf(r).t === "Live");

  return (
    <>
      {canEdit && !missing && rows && <div className="mk-bar"><button className="btn green" disabled={rows.length >= MAX_SCENES} onClick={() => setModal({ editing: null })}><Plus size={16} /> Add scene</button></div>}
      {missing && (
        <div className="notice"><p><b>Campaign settings are not installed yet.</b> Run <code>supabase/migrations/0020_campaign_slides.sql</code> in the Supabase SQL Editor, then reload this page. Until then the website plays its four built-in scenes.</p></div>
      )}
      {!missing && rows && (
        <div className="bs-grid">
          <div className="bs-main">
          <section className="table-panel" aria-label="Scenes">
            <header className="industry-head"><div><h3>Scenes</h3><small>Scenes play in this order, about 5 seconds each. Up to {MAX_SCENES}.</small></div></header>
            <div className="table-scroll"><table className="rt rt-s">
              <thead><tr><th>Order</th><th>Scene</th><th>Button</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {shown.map(r => { const i = rows.indexOf(r); return (
                  <tr key={r.id}>
                    <td data-label="Order"><button className="icon-action" aria-label="Move up" disabled={busy || i === 0 || !!q} onClick={() => void move(i, -1)}><ArrowUp size={15} /></button>{" "}
                      <button className="icon-action" aria-label="Move down" disabled={busy || i === rows.length - 1 || !!q} onClick={() => void move(i, 1)}><ArrowDown size={15} /></button></td>
                    <td data-label="Scene"><div className="bs-row">{r.image_url ? <img className="bs-th" src={r.image_url} alt="" /> : <span className="bs-th none" />}<div><b>{r.title}</b><br /><small>{r.tag} · {SCENE_LABEL[r.scene]}</small></div></div></td>
                    <td data-label="Button">{r.cta_label}<br /><small>{ACTION_LABEL[r.cta_action]}</small></td>
                    <td data-label="Status">{(() => { const s = stateOf(r); return <><span className={`status ${s.k}`}>{s.t}</span>{(r.starts_at || r.ends_at) && <><br /><small>{r.starts_at ? new Date(r.starts_at).toLocaleDateString() : "now"} → {r.ends_at ? new Date(r.ends_at).toLocaleDateString() : "no end"}</small></>}</>; })()}</td>
                    <td data-label="Action" data-actions>
                      <button className="icon-action" aria-label={r.active ? "Switch off" : "Switch on"} title={r.active ? "Switch off" : "Switch on"} disabled={busy} onClick={() => void toggle(r)}>{r.active ? <EyeOff size={16} /> : <Eye size={16} />}</button>{" "}
                      <button className="icon-action" aria-label={`Edit ${r.title}`} onClick={() => setModal({ editing: r })}><Edit3 size={16} /></button>{" "}
                      <button className="icon-action" aria-label={`Delete ${r.title}`} disabled={busy} onClick={() => remove(r)}><Trash2 size={16} /></button>
                    </td>
                  </tr>
                ); })}
              </tbody>
            </table>
            {rows.length === 0 && <div className="empty-state"><p>No scenes yet</p><button className="btn outline" disabled={busy} onClick={() => void restore()}><RotateCcw size={15} /> Add the four default scenes</button></div>}
            </div>
          </section>
          </div>
          <aside className="bs-side">
            <section className="table-panel" aria-label="Live preview">
              <header className="industry-head"><div><h3>Live preview</h3><small>{live.length ? `${live.length} slide${live.length === 1 ? "" : "s"} live on the website` : "No slide is live, so the banner is hidden"}</small></div>
                <div className="mk-pv-tabs" role="tablist"><button type="button" className={pv === "desktop" ? "on" : ""} onClick={() => setPv("desktop")}>Desktop</button><button type="button" className={pv === "phone" ? "on" : ""} onClick={() => setPv("phone")}>Phone</button></div></header>
              <div className={`mk-preview bs-pv ${pv}`}>{live.length ? <Campaign slides={live} products={0} suppliers={0} industries={0} onShop={() => {}} onRegister={() => {}} onQuote={() => {}} preview /> : <div className="empty-state"><p>Banner hidden</p></div>}</div>
            </section>
            <section className="table-panel" aria-label="Offers shown automatically">
              <header className="industry-head"><div><h3>Offers shown automatically</h3><small>Live campaigns and flash sales appear on the homepage by themselves.</small></div></header>
              <ul className="bs-auto">
                {autoOffers.map(o => <li key={o.id}><span className={`chip ${o.kind === "flash" ? "flash" : "live"}`}>{o.kind === "flash" ? <><Zap size={12} /> Flash</> : "Offer"}</span><b>{o.name}</b><small>{o.ends_at ? `Ends ${new Date(o.ends_at).toLocaleDateString()}` : "No end date"}</small></li>)}
                {autoOffers.length === 0 && <li className="bs-none">No live offers right now.</li>}
              </ul>
            </section>
          </aside>
        </div>
      )}
      {modal && <SceneModal editing={modal.editing} order={(Math.max(0, ...(rows ?? []).map(r => r.sort_order))) + 10} onClose={() => setModal(null)} onSaved={() => void load()} />}
    </>
  );
}
