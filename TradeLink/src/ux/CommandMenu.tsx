import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Search, CornerDownLeft } from "lucide-react";
import { useBackClose } from "./backClose";

type Row = { key: string; label: string; hint: string; go: () => void };
const staff = (p: string) => /^\/(admin|supplier|login|set-password)(\/|$)/.test(p);
const typing = (t: EventTarget | null) => { const e = t as HTMLElement | null; return !!e && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable); };

function saved(): { id: string; name: string }[] {
  try { const d = JSON.parse(localStorage.getItem("sl-shop-cache") || "null"); return Array.isArray(d?.p) ? d.p.map((x: { id: string; name: string }) => ({ id: x.id, name: x.name })) : []; } catch { return []; }
}

/** Ctrl/⌘ + K opens a quick finder for pages and products. "/" jumps to the search box. */
export default function CommandMenu() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (staff(pathname)) return;
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen(o => !o); setQ(""); setAt(0); return; }
      if (e.key === "/" && !typing(e.target) && !e.ctrlKey && !e.metaKey) {
        const s = document.querySelector<HTMLInputElement>(".tl-search input[type=search]");
        if (s) { e.preventDefault(); s.focus(); } else { e.preventDefault(); setOpen(true); setQ(""); setAt(0); }
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [pathname]);
  useBackClose(open, () => setOpen(false));
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => box.current?.focus(), 30);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", esc);
    return () => { window.clearTimeout(t); window.removeEventListener("keydown", esc); };
  }, [open]);
  const close = () => setOpen(false);
  const rows = useMemo<Row[]>(() => {
    const go = (to: string) => () => { setOpen(false); nav(to); };
    const pages: Row[] = [
      { key: "home", label: "Home", hint: "Page", go: go("/") },
      { key: "clothing", label: "Fashion & clothing", hint: "Page", go: go("/clothing") },
      { key: "checkout", label: "Checkout", hint: "Page", go: go("/checkout") },
      { key: "orders", label: "My orders", hint: "Page", go: go("/account") },
      { key: "help", label: "Help", hint: "Page", go: go("/help") },
      { key: "sup", label: "Become a supplier", hint: "Page", go: go("/supplier/register") },
    ];
    const t = q.trim().toLowerCase();
    if (!t) return pages;
    const prods: Row[] = saved().filter(p => p.name.toLowerCase().includes(t)).slice(0, 6).map(p => ({ key: p.id, label: p.name, hint: "Product", go: go(`/?product=${encodeURIComponent(p.id)}`) }));
    return [...prods, ...pages.filter(p => p.label.toLowerCase().includes(t))];
  }, [q, nav]);
  if (!open || staff(pathname)) return null;
  const run = (r?: Row) => r?.go();
  return (
    <div className="ux-cmd-scrim" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="ux-cmd" role="dialog" aria-modal="true" aria-label="Quick find">
        <div className="ux-cmd-in"><Search size={18} aria-hidden="true" />
          <input ref={box} value={q} onChange={e => { setQ(e.target.value); setAt(0); }} placeholder="Find a product or page" aria-label="Find a product or page" autoComplete="off" enterKeyHint="go"
            onKeyDown={e => {
              if (e.key === "ArrowDown") { e.preventDefault(); setAt(a => Math.min(a + 1, rows.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setAt(a => Math.max(a - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); run(rows[at]); }
              else if (e.key === "Escape") close();
            }} />
          <kbd>Esc</kbd>
        </div>
        <ul role="listbox">
          {rows.length === 0 && <li className="none">Nothing found. Try another word.</li>}
          {rows.map((r, i) => (
            <li key={r.key} role="option" aria-selected={i === at} className={i === at ? "on" : ""} onMouseMove={() => setAt(i)} onClick={() => run(r)}><span>{r.label}</span><em>{r.hint}</em></li>
          ))}
        </ul>
        <footer><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd><CornerDownLeft size={11} aria-hidden="true" /></kbd> open</span><span><kbd>Esc</kbd> close</span></footer>
      </div>
    </div>
  );
}
