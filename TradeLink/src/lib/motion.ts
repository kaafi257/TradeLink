/** Staggered entrance motion for the admin, staff and supplier apps: panels, stat cards and tiles fade up one after
 *  another as they come into view, instead of all appearing at once. The public website is left alone. Works on
 *  content that loads later, and is off for people who prefer reduced motion. Add data-reveal to include any element. */
const APP = [
  ".admin-content .panel", ".admin-content section", ".stat-card", ".dx-card", ".dx-kpi", ".rp-hero", ".rp-card", ".ix-kpi", ".ix-panel", ".rp-table",
  ".sp-card", ".sp-stat", ".sp-toolbar", ".sp-tabs",
  "[data-reveal]",
].join(",");
const inApp = () => /^\/(admin|supplier)(\/|$)/.test(location.pathname);

export function initMotion() {
  if (typeof window === "undefined" || !("IntersectionObserver" in window)) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  const seen = new WeakSet<Element>();
  let queue: HTMLElement[] = [];
  let timer = 0;

  const flush = () => {
    timer = 0;
    const batch = queue.filter(e => e.isConnected).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    queue = [];
    batch.forEach((el, i) => {
      el.style.animationDelay = `${Math.min(i, 9) * 70}ms`;
      el.classList.add("mo-in");
      const done = () => { el.classList.remove("mo", "mo-in"); el.style.animationDelay = ""; el.removeEventListener("animationend", done); };
      el.addEventListener("animationend", done);
      setTimeout(done, 1800);
    });
  };

  const io = new IntersectionObserver(entries => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      io.unobserve(e.target);
      queue.push(e.target as HTMLElement);
    }
    if (queue.length && !timer) timer = window.setTimeout(flush, 30);
  }, { threshold: 0.06, rootMargin: "0px 0px -5% 0px" });

  const scan = (root: ParentNode) => {
    if (!inApp()) return;
    root.querySelectorAll<HTMLElement>(APP).forEach(el => {
      if (seen.has(el) || el.closest(".modal, .modal-back, [role=dialog], [data-no-motion]") || el.parentElement?.closest(".mo")) return;
      seen.add(el);
      el.classList.add("mo");
      io.observe(el);
    });
  };

  let raf = 0;
  new MutationObserver(() => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; scan(document.body); }); }).observe(document.body, { childList: true, subtree: true });
  scan(document.body);
}
