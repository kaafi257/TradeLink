import { useEffect } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";

const CHUNKS: [RegExp, () => Promise<unknown>][] = [
  [/^\/checkout/, () => import("../pages/checkout/Checkout")],
  [/^\/order\//, () => import("../pages/checkout/Order")],
  [/^\/account/, () => import("../pages/checkout/Account")],
  [/^\/help/, () => import("../pages/checkout/Help")],
  [/^\/clothing/, () => import("../pages/clothing/Clothing")],
];
const done = new Set<string>();
const staff = (p: string) => /^\/(admin|supplier|login|set-password)(\/|$)/.test(p);

function internal(a: HTMLAnchorElement | null) {
  if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin) return null;
  return a.pathname + a.search;
}

/** Pre-loads a page when a finger or mouse is about to open it, and fades between pages where the browser supports it. */
export default function NavEnhance() {
  const nav = useNavigate();
  useEffect(() => {
    const warm = (e: Event) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a") as HTMLAnchorElement | null;
      const to = internal(a); if (!to) return;
      const path = to.split("?")[0]; if (done.has(path)) return; done.add(path);
      CHUNKS.find(([re]) => re.test(path))?.[1]().catch(() => done.delete(path));
    };
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const start = (document as Document & { startViewTransition?: (cb: () => void) => unknown }).startViewTransition;
      if (!start || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const a = (e.target as HTMLElement | null)?.closest?.("a") as HTMLAnchorElement | null;
      const to = internal(a); if (!to || !a) return;
      if (to === location.pathname + location.search || a.getAttribute("href")?.startsWith("#")) return;
      if (staff(a.pathname) || staff(location.pathname)) return;
      e.preventDefault();
      start.call(document, () => { flushSync(() => nav(to)); });
    };
    document.addEventListener("pointerover", warm, { passive: true });
    document.addEventListener("touchstart", warm, { passive: true });
    document.addEventListener("click", click, true);
    return () => { document.removeEventListener("pointerover", warm); document.removeEventListener("touchstart", warm); document.removeEventListener("click", click, true); };
  }, [nav]);
  return null;
}
