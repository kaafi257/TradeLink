import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bookmark, Check, Trash2 } from "lucide-react";
import type { Preset } from "./api";

export type View = { id: string; name: string; tab: string; preset: Preset; cf: string; ct: string };
const KEY = "ash-report-views";
const load = (): View[] => { try { const v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter(x => x && typeof x.name === "string" && typeof x.tab === "string").slice(0, 20) : []; } catch { return []; } };
const store = (v: View[]) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* storage blocked */ } };

/** Saved views: a tab plus its period, kept on this device and reopened in one tap. */
export function SavedViews({ tab, tabLabel, preset, cf, ct, onApply }: { tab: string; tabLabel: string; preset: Preset; cf: string; ct: string; onApply: (v: View) => void }) {
  const [views, setViews] = useState<View[]>(load), [open, setOpen] = useState(false), [name, setName] = useState("");
  const box = useRef<HTMLDivElement>(null), pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 16 });
  const toggle = () => { if (!open && box.current) { const r = box.current.getBoundingClientRect(); setPos({ top: r.bottom + 8, right: Math.max(12, window.innerWidth - r.right) }); } setOpen(o => !o); };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !pop.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const save = () => {
    const n = name.trim() || `${tabLabel} · ${new Date().toLocaleDateString([], { month: "short", day: "numeric" })}`;
    const next = [{ id: String(Date.now()), name: n.slice(0, 40), tab, preset, cf, ct }, ...views].slice(0, 20);
    setViews(next); store(next); setName("");
  };
  const remove = (id: string) => { const next = views.filter(v => v.id !== id); setViews(next); store(next); };
  return (
    <div className="rp-views" ref={box}>
      <button type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open} title="Saved views"><Bookmark />Views{views.length > 0 && <i>{views.length}</i>}</button>
      {open && createPortal(
        <div className="rp-views-pop" ref={pop} style={{ top: pos.top, right: pos.right }} role="dialog" aria-label="Saved views">
          <b>Save this view</b>
          <div className="rp-views-add"><input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") save(); }} placeholder={`Name, e.g. Weekly ${tabLabel.toLowerCase()}`} maxLength={40} aria-label="View name" /><button type="button" onClick={save}><Check />Save</button></div>
          <b>Your views</b>
          {views.length ? <ul>{views.map(v => <li key={v.id}><button type="button" onClick={() => { onApply(v); setOpen(false); }}><span>{v.name}</span><small>{v.tab}{v.preset === "custom" ? ` · ${v.cf || "…"} → ${v.ct || "…"}` : ` · ${v.preset}`}</small></button><button type="button" className="del" onClick={() => remove(v.id)} aria-label={`Delete ${v.name}`}><Trash2 /></button></li>)}</ul> : <p>Nothing saved yet. Choose a tab and period, then save it here.</p>}
        </div>, document.querySelector(".admin-layout") ?? document.body)}
    </div>
  );
}
