import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { callRpc, useAction } from "../suite";
import { DEFAULT_BADGES, TRUST_BADGES, useSiteSettings, type FaqItem } from "../../lib/siteSettings";
import "./websiteDesign.css";

const MAX = 30;

export function TrustFaqTab({ edit }: { edit: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, run } = useAction();
  const [on, setOn] = useState<string[]>(DEFAULT_BADGES);
  const [items, setItems] = useState<FaqItem[]>([]);
  const [q, setQ] = useState(""); const [a, setA] = useState("");
  useEffect(() => { setOn(settings.trust.on ?? DEFAULT_BADGES); }, [settings.trust]);
  useEffect(() => { setItems(settings.faq.items ?? []); }, [settings.faq]);
  const save = (key: string, value: unknown, msg: string, draft = false) => run(async () => { await callRpc(draft ? "save_site_draft" : "set_site_setting", { p_key: key, p_value: value }); reload(); }, draft ? "Saved as a draft. Publish it in Changes." : msg);
  const clean = (list: FaqItem[]) => list.map(i => ({ q: i.q.trim(), a: i.a.trim() })).filter(i => i.q && i.a);
  const add = () => {
    if (!q.trim() || !a.trim() || items.length >= MAX) return;
    const next = [...items, { q: q.trim(), a: a.trim() }];
    void save("faq", { items: clean(next) }, "Question added.").then(ok => { if (ok) { setQ(""); setA(""); } });
  };
  const move = (i: number, d: number) => { const n = [...items]; const j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; setItems(n); };
  const set = (i: number, k: keyof FaqItem, v: string) => setItems(items.map((x, n) => n === i ? { ...x, [k]: v } : x));
  const changed = JSON.stringify(clean(items)) !== JSON.stringify(settings.faq.items ?? []);
  return (
    <div className="wd-grid">
      <div className="su-card">
        <h3><span>Trust badges</span><span className="su-muted">Shown under the homepage headline</span></h3>
        {TRUST_BADGES.map(b => (
          <label className="wd-sw row" key={b.id}><input type="checkbox" disabled={!edit} checked={on.includes(b.id)} onChange={e => setOn(e.target.checked ? [...on, b.id] : on.filter(x => x !== b.id))} /><span><b>{b.label}</b><br /><small className="su-muted">{b.note}</small></span></label>
        ))}
        <p className="su-muted">Ready-made on purpose: each badge matches something Ashawa Online really does.</p>
        {edit && <div className="su-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" disabled={busy} onClick={() => setOn(DEFAULT_BADGES)}>Reset</button>
          <button className="btn ghost" disabled={busy} onClick={() => void save("trust", { on: TRUST_BADGES.map(b => b.id).filter(id => on.includes(id)) }, "Badges saved.", true)}>Save draft</button>
          <button className="btn green" disabled={busy} onClick={() => void save("trust", { on: TRUST_BADGES.map(b => b.id).filter(id => on.includes(id)) }, "Badges saved.")}>Save badges</button></div>}
      </div>
      <div className="su-card">
        <h3><span>Questions</span><span className="su-muted">{items.length} of {MAX}</span></h3>
        {edit && <>
          <label className="wd-f">Question<input maxLength={140} value={q} onChange={e => setQ(e.target.value)} placeholder="Type a question…" /></label>
          <label className="wd-f">Answer<textarea rows={3} maxLength={800} value={a} onChange={e => setA(e.target.value)} placeholder="Type the answer…" className="wd-ta" /></label>
          <div className="su-row" style={{ justifyContent: "flex-end" }}><button className="btn green" disabled={busy || !q.trim() || !a.trim() || items.length >= MAX} onClick={add}>Add</button></div>
        </>}
        {items.length === 0 && <p className="su-muted">No questions yet. The FAQ page and its footer link appear once you add one.</p>}
        {items.map((it, i) => (
          <div className="wd-faq" key={i}>
            <input aria-label="Question" disabled={!edit} maxLength={140} value={it.q} onChange={e => set(i, "q", e.target.value)} />
            <textarea aria-label="Answer" disabled={!edit} rows={2} maxLength={800} value={it.a} onChange={e => set(i, "a", e.target.value)} className="wd-ta" />
            {edit && <div className="su-row">
              <button className="su-ico-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></button>
              <button className="su-ico-btn" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
              <button className="su-ico-btn bad" aria-label="Remove question" onClick={() => { if (window.confirm("Remove this question?")) setItems(items.filter((_, n) => n !== i)); }}><Trash2 size={14} /></button></div>}
          </div>
        ))}
        {edit && items.length > 0 && <div className="su-row" style={{ justifyContent: "flex-end" }}><button className="btn ghost" disabled={busy || !changed} onClick={() => void save("faq", { items: clean(items) }, "FAQ saved.", true)}>Save draft</button>
          <button className="btn green" disabled={busy || !changed} onClick={() => void save("faq", { items: clean(items) }, "FAQ saved.")}>Save FAQ</button></div>}
        <p className="su-muted">Visitors see these at /p/faq. The page stays hidden until there is at least one question.</p>
      </div>
    </div>
  );
}
