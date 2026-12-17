import { useEffect, useState } from "react";
import { ROWS, PATTERNS } from "./dict";

export type Lang = "en" | "so" | "am";
export const LANGS: { code: Lang; label: string }[] = [
  { code: "en", label: "English" },
  { code: "so", label: "Soomaali" },
  { code: "am", label: "አማርኛ" },
];
const KEY = "sl-lang";
const ATTRS = ["placeholder", "aria-label", "title", "alt"];

const MAP: Record<string, { so: string; am: string }> = {};
for (const [en, so, am] of ROWS) MAP[en.trim()] = { so, am };

export function getLang(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "so" || v === "am") return v;
  } catch { /* ignore */ }
  return "en";
}

const listeners = new Set<() => void>();
export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  startI18n();
  apply(l);
  listeners.forEach((f) => f());
}

function tr(text: string, l: "so" | "am"): string | null {
  const t = text.trim();
  if (!t) return null;
  const hit = MAP[t];
  if (hit) return text.replace(t, hit[l]);
  for (const p of PATTERNS) {
    if (p.re.test(t)) return text.replace(t, t.replace(p.re, l === "so" ? p.so : p.am));
  }
  return null;
}

// Remember the original English so switching back (or between languages) is exact.
const orig = new WeakMap<Node, string>();
const origAttr = new WeakMap<Element, Record<string, string>>();
let obs: MutationObserver | null = null;
let busy = false;

function root(): Element | null { return document.querySelector(".public-site, .co-page"); }

function walk(el: Element, l: Lang) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = w.nextNode())) {
    const p = (n as Text).parentElement;
    if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.tagName)) continue;
    const cur = n.nodeValue || "";
    const known = orig.get(n);
    // if React changed the text since we translated it, treat the new value as the original
    const base = known !== undefined && cur === lastOut.get(n) ? known : cur;
    if (known === undefined || base !== known) orig.set(n, base);
    const out = l === "en" ? base : tr(base, l) ?? base;
    if (out !== cur) { n.nodeValue = out; }
    lastOut.set(n, out);
  }
  el.querySelectorAll("*").forEach((e) => {
    for (const a of ATTRS) {
      const v = e.getAttribute(a);
      if (v == null) continue;
      const rec = origAttr.get(e) || {};
      const lastA = rec["~" + a];
      const base = rec[a] !== undefined && v === lastA ? rec[a] : v;
      rec[a] = base;
      const out = l === "en" ? base : tr(base, l) ?? base;
      rec["~" + a] = out;
      if (out !== v) e.setAttribute(a, out);
      origAttr.set(e, rec);
    }
  });
}
const lastOut = new WeakMap<Node, string>();

function apply(l: Lang) {
  document.documentElement.lang = l === "en" ? "en" : l;
  document.documentElement.classList.toggle("lang-am", l === "am");
  const r = root();
  if (!r) return;
  busy = true;
  try { walk(r, l); } catch { /* never break the page */ } finally { busy = false; }
}

/** Start translating the public site. Safe to call more than once. */
export function startI18n() {
  const r = root();
  if (!r || obs) return;
  if (getLang() === "en") return; // English: do nothing at all
  let t: number | undefined;
  obs = new MutationObserver(() => {
    if (busy) return;
    window.clearTimeout(t);
    t = window.setTimeout(() => apply(getLang()), 40);
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  apply(getLang());
}
export function stopI18n() {
  obs?.disconnect(); obs = null;
  document.documentElement.lang = "en";
  document.documentElement.classList.remove("lang-am");
}

export function useLang(): Lang {
  const [l, setL] = useState<Lang>(getLang());
  useEffect(() => { const f = () => setL(getLang()); listeners.add(f); return () => { listeners.delete(f); }; }, []);
  return l;
}

/** Slim language strip: English | Soomaali | አማርኛ */
export function LangSwitcher({ className = "" }: { className?: string }) {
  const l = useLang();
  return (
    <div className={`lang-switch ${className}`} role="group" aria-label="Language" translate="no">
      {LANGS.map((x) => (
        <button key={x.code} type="button" className={x.code === l ? "on" : ""} aria-pressed={x.code === l}
          onClick={() => setLang(x.code)}>{x.label}</button>
      ))}
    </div>
  );
}
