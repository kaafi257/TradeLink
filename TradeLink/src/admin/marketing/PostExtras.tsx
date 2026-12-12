import { useState } from "react";
import { Hash, FileText, Plus, Send, Trash2 } from "lucide-react";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ago } from "../notify";
import { useAction, useLoad } from "../suite";

export type Snippet = { id: string; kind: "hashtags" | "template"; title: string; body: string };

/** Saved hashtag sets and caption templates. Tap one to add it to the caption. */
export function Snippets({ caption, onInsert, canEdit }: { caption: string; onInsert: (kind: "hashtags" | "template", body: string) => void; canEdit: boolean }) {
  const { run, busy } = useAction();
  const [open, setOpen] = useState<"hashtags" | "template" | null>(null);
  const [saving, setSaving] = useState<{ kind: "hashtags" | "template"; title: string } | null>(null);
  const list = useLoad(async () => { const { data } = await requireSupabase().from("social_snippets").select("id,kind,title,body").order("title"); return (data ?? []) as Snippet[]; });
  const rows = (list.data ?? []).filter(s => s.kind === open);
  const tags = caption.match(/#[\p{L}\p{N}_]+/gu)?.join(" ") ?? "";
  const save = () => run(async () => {
    if (!saving) return;
    const body = saving.kind === "hashtags" ? tags : caption.trim();
    if (!saving.title.trim()) throw new Error("Give it a short name.");
    if (!body) throw new Error(saving.kind === "hashtags" ? "Write some #hashtags in the caption first." : "Write the caption first.");
    const { error } = await requireSupabase().from("social_snippets").insert({ kind: saving.kind, title: saving.title.trim().slice(0, 80), body: body.slice(0, 2200) });
    if (error) throw error;
    setSaving(null); list.reload();
  }, "Saved for the team");
  const del = (s: Snippet) => run(async () => { const { error } = await requireSupabase().from("social_snippets").delete().eq("id", s.id); if (error) throw error; list.reload(); }, "Removed");
  return (
    <div className="sx">
      <div className="sx-btns">
        <button type="button" className={open === "hashtags" ? "on" : ""} onClick={() => setOpen(open === "hashtags" ? null : "hashtags")}><Hash size={14} /> Hashtag sets</button>
        <button type="button" className={open === "template" ? "on" : ""} onClick={() => setOpen(open === "template" ? null : "template")}><FileText size={14} /> Caption templates</button>
      </div>
      {open && (
        <div className="sx-pop">
          {rows.length === 0 ? <small>{list.loading ? "Loading…" : `No saved ${open === "hashtags" ? "hashtag sets" : "templates"} yet.`}</small> : rows.map(s => (
            <div key={s.id} className="sx-row"><button type="button" onClick={() => { onInsert(s.kind, s.body); setOpen(null); }}><b>{s.title}</b><small>{s.body.slice(0, 90)}</small></button>
              {canEdit && <button type="button" className="x" aria-label={`Delete ${s.title}`} onClick={() => del(s)}><Trash2 size={14} /></button>}</div>))}
          {canEdit && (saving?.kind === open ? (
            <div className="sx-save"><input value={saving.title} onChange={e => setSaving({ ...saving, title: e.target.value })} placeholder="Name, e.g. Oil offers" maxLength={80} /><button type="button" className="mh-btn main" disabled={busy} onClick={() => void save()}>Save</button></div>
          ) : <button type="button" className="sx-add" onClick={() => setSaving({ kind: open, title: "" })}><Plus size={14} /> Save {open === "hashtags" ? "the hashtags in this caption" : "this caption"} as a {open === "hashtags" ? "set" : "template"}</button>)}
        </div>)}
    </div>
  );
}

type Comment = { id: string; body: string; author: string | null; author_name: string; created_at: string };
/** The team's conversation about one post. */
export function Comments({ postId }: { postId: string }) {
  const { profile } = useAdmin();
  const { run, busy } = useAction();
  const [text, setText] = useState("");
  const list = useLoad(async () => { const { data } = await requireSupabase().from("social_comments").select("*").eq("post_id", postId).order("created_at"); return (data ?? []) as Comment[]; }, [postId]);
  const add = () => run(async () => {
    const body = text.trim(); if (!body) return;
    const { error } = await requireSupabase().from("social_comments").insert({ post_id: postId, body, author: profile.id, author_name: profile.full_name || "Team" });
    if (error) throw error;
    setText(""); list.reload();
  });
  const del = (c: Comment) => run(async () => { const { error } = await requireSupabase().from("social_comments").delete().eq("id", c.id); if (error) throw error; list.reload(); });
  return (
    <section className="cm" aria-label="Team comments">
      <h4>Team comments</h4>
      {(list.data ?? []).length === 0 && <small className="cm-none">{list.loading ? "Loading…" : "No comments yet. Ask a question or leave feedback."}</small>}
      {(list.data ?? []).map(c => (
        <div key={c.id} className="cm-row"><b>{c.author_name || "Team"}</b><time>{ago(c.created_at)}</time>{c.author === profile.id && <button type="button" aria-label="Delete comment" onClick={() => del(c)}><Trash2 size={13} /></button>}<p>{c.body}</p></div>))}
      <div className="cm-add"><input value={text} maxLength={600} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} placeholder="Write a comment…" /><button type="button" className="mh-btn main" disabled={busy || !text.trim()} onClick={() => void add()} aria-label="Send comment"><Send size={15} /></button></div>
    </section>
  );
}
