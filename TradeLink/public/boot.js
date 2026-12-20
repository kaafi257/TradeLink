/* Runs first, before the page draws. A separate file (not inline) because the site's security policy only allows scripts from its own files. */
(function () {
  var d = document.documentElement;
  // 1. Theme (kept in step with src/lib/siteTheme.ts)
  try { var t = localStorage.getItem("tl-theme"); d.dataset.theme = (t === "calm" || t === "comfort" || t === "dark") ? t : "light"; } catch (e) { d.dataset.theme = "light"; }
  // 2. Shop pages use the phone's real width: the "fluid" class (kept in step with ShopLayout in src/App.tsx)
  var staff = /^\/(admin|supplier|login|set-password)(\/|$)/.test(location.pathname);
  if (!staff) d.classList.add("fluid");
  try { localStorage.removeItem("sl-fluid"); } catch (e) {}
  // 3. Opening animation: once per visit, shop pages only, skipped for Reduce Motion
  try {
    var still = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (staff || still || sessionStorage.getItem("sl-intro")) return;
    sessionStorage.setItem("sl-intro", "1");
    d.classList.add("intro");
    setTimeout(function () { d.classList.remove("intro"); }, 2500);
  } catch (e) {}
})();
