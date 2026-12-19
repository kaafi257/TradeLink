import { useMemo, useState } from "react";
import { AlertTriangle, ImageIcon, Link2 } from "lucide-react";
import { NETWORKS } from "../../lib/socials";
import { Modal } from "../suite";
import { Comments, Snippets } from "./PostExtras";
import { EXTRA_NETS, FLOW, KINDS, LIMITS, STATUS, initials, withTracking, type Kind, type Member, type Post, type Status } from "./socialShared";

const toLocal = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const ALL_NETS = [...NETWORKS.map(n => ({ key: n.key as string, label: n.label, icon: n.icon })), ...EXTRA_NETS.map(n => ({ ...n, icon: null }))];

export type Draft = { title: string; caption: string; networks: string[]; status: Status; kind: Kind; when: string; image: string; link: string; assignee: string; promo: string; notes: string; reach: string; likes: string; clicks: string };
export const draftOf = (p: Post | null, day?: string): Draft => ({
  title: p?.title ?? "", caption: p?.caption ?? "", networks: [...(p?.networks ?? [])], status: p?.status ?? (day ? "planned" : "idea"), kind: p?.kind ?? "post",
  when: p ? toLocal(p.scheduled_at) : day ? `${day}T10:00` : "", image: p?.image_url ?? "", link: p?.link ?? "", assignee: p?.assignee ?? "", promo: p?.promotion_id ?? "", notes: p?.notes ?? "",
  reach: p?.reach == null ? "" : String(p.reach), likes: p?.likes == null ? "" : String(p.likes), clicks: p?.clicks == null ? "" : String(p.clicks),
});

/** Write on the left, see it as a post on the right. Warns when the caption is longer than a chosen network allows. */
export default function PostEditor({ post, day, team, promos, studio, busy, onSave, onClose }: { post: Post | null; day?: string; team: Member[]; promos: { id: string; name: string }[]; studio: boolean; busy: boolean; onSave: (d: Draft) => void; onClose: () => void }) {
  const [d, setD] = useState<Draft>(() => draftOf(post, day));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => ({ ...x, [k]: v }));
  const limit = useMemo(() => Math.min(...(d.networks.length ? d.networks : ["facebook"]).map(n => LIMITS[n] ?? 2200)), [d.networks]);
  const over = d.caption.length > limit;
  const first = ALL_NETS.find(n => n.key === d.networks[0]);
  const who = team.find(m => m.id === d.assignee);
  const flow = studio ? [...FLOW, "skipped" as Status] : (["idea", "planned", "posted", "skipped"] as Status[]);
  return (
    <Modal title={post ? "Edit post" : "New post"} kicker="Social media studio" onClose={onClose}>
      <form className="se" onSubmit={e => { e.preventDefault(); onSave(d); }}>
        <div className="se-form mh-form">
          <label>Title<input value={d.title} maxLength={120} onChange={e => set("title", e.target.value)} placeholder="e.g. Weekend sunflower oil offer" required /></label>
          <label>Caption<textarea value={d.caption} rows={6} maxLength={2200} onChange={e => set("caption", e.target.value)} placeholder="The text you will post. Add hashtags at the end." />
            <Snippets caption={d.caption} canEdit={studio} onInsert={(k, body) => set("caption", k === "hashtags" ? `${d.caption.trim()}\n\n${body}`.trim() : body)} />
            <small className={`se-count${over ? " bad" : ""}`}>{over && <AlertTriangle size={13} />} {d.caption.length} / {limit.toLocaleString()} characters{d.networks.length ? ` · limit of ${ALL_NETS.find(n => (LIMITS[n.key] ?? 2200) === limit && d.networks.includes(n.key))?.label ?? "the network"}` : ""}</small></label>
          <fieldset><legend>Where it goes</legend><div className="mh-checks">
            {ALL_NETS.map(n => <label key={n.key} className={d.networks.includes(n.key) ? "on" : ""}><input type="checkbox" checked={d.networks.includes(n.key)} onChange={e => set("networks", e.target.checked ? [...d.networks, n.key] : d.networks.filter(x => x !== n.key))} />{n.label}</label>)}
          </div></fieldset>
          <fieldset><legend>Stage</legend><div className="se-flow" role="group" aria-label="Stage">
            {flow.map(s => <button type="button" key={s} className={d.status === s ? `on ${STATUS[s].tone}` : ""} aria-pressed={d.status === s} onClick={() => set("status", s)} title={STATUS[s].hint}>{STATUS[s].label}</button>)}
          </div></fieldset>
          <div className="mh-two">
            <label>Date and time<input type="datetime-local" value={d.when} onChange={e => set("when", e.target.value)} /></label>
            {studio && <label>Type<select value={d.kind} onChange={e => set("kind", e.target.value as Kind)}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          </div>
          {studio && <label>Responsible<select value={d.assignee} onChange={e => set("assignee", e.target.value)}><option value="">Nobody yet</option>{team.map(m => <option key={m.id} value={m.id}>{m.full_name}</option>)}</select></label>}
          <label>Picture link (optional)<input type="url" value={d.image} maxLength={500} onChange={e => set("image", e.target.value)} placeholder="https://…" /></label>
          <label>Link in the post (optional)<input type="url" value={d.link} maxLength={500} onChange={e => set("link", e.target.value)} placeholder="https://tradelink-wholesale.vercel.app" />
            {d.link && !/utm_source=/.test(d.link) && <button type="button" className="se-utm" onClick={() => set("link", withTracking(d.link, d.networks[0] ?? "", d.title))}><Link2 size={14} /> Add tracking tags so you can see visits from this post</button>}</label>
          {studio && promos.length > 0 && <label>Part of a campaign (optional)<select value={d.promo} onChange={e => set("promo", e.target.value)}><option value="">No campaign</option>{promos.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
          {studio && <label>Team notes (not posted)<textarea value={d.notes} rows={2} maxLength={1000} onChange={e => set("notes", e.target.value)} placeholder="Brief, colours to use, what to check before posting" /></label>}
          {(d.status === "posted" || d.reach || d.likes || d.clicks) && <fieldset><legend>Results</legend><div className="mh-three">
            {(["reach", "likes", "clicks"] as const).map(k => <label key={k}>{k === "reach" ? "Reached" : k === "likes" ? "Likes" : "Clicks"}<input inputMode="numeric" value={d[k]} onChange={e => set(k, e.target.value.replace(/\D/g, ""))} /></label>)}
          </div></fieldset>}
        </div>
        <aside className="se-prev" aria-label="Preview">
          {post && studio && <Comments postId={post.id} />}
          <small>Preview</small>
          <div className="se-card">
            <div className="se-head"><span className="av">{first?.icon ? first.icon(20) : initials("Ashawa Online")}</span><div><b>Ashawa Online</b><small>{d.networks.length ? d.networks.map(k => ALL_NETS.find(n => n.key === k)?.label).join(" · ") : "Pick a network"}</small></div></div>
            {d.image ? <img src={d.image} alt="" onError={e => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} /> : <div className="se-noimg"><ImageIcon size={22} /><small>No picture yet</small></div>}
            <p>{d.caption || <i>Your caption appears here.</i>}</p>
            {d.link && <small className="se-link">{d.link.replace(/^https?:\/\//, "")}</small>}
          </div>
          {who && <small className="se-who"><span className="av sm">{initials(who.full_name)}</span> {who.full_name} is responsible</small>}
        </aside>
        <div className="se-foot"><button type="button" className="mh-btn" onClick={onClose}>Cancel</button><button className="mh-btn main" disabled={busy}>{busy ? "Saving…" : "Save post"}</button></div>
      </form>
    </Modal>
  );
}
