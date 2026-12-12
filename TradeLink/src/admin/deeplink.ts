import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import "./deeplink.css";

/** Highlights and scrolls to the card a notification pointed at. Cards carry `data-dl="<id>"`. */
export function flashCard(id: string) {
  window.setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`[data-dl="${CSS.escape(id)}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("dl-flash");
    window.setTimeout(() => el.classList.remove("dl-flash"), 2600);
  }, 120);
}

/**
 * A notification link looks like `/admin/orders?open=<id>`. When the page has its data, `apply(id)` opens that item and returns true.
 * Returns false when the item is not there yet (the hook tries again when `ready` or the data changes). The `open` part is removed once used.
 */
export function useDeepLink(ready: boolean, apply: (id: string) => boolean, key = "open") {
  const [params, setParams] = useSearchParams();
  const id = params.get(key);
  useEffect(() => {
    if (!id || !ready) return;
    if (!apply(id)) return;
    flashCard(id);
    setParams(p => { const n = new URLSearchParams(p); n.delete(key); return n; }, { replace: true });
  }, [id, ready, apply]); // eslint-disable-line react-hooks/exhaustive-deps
}
