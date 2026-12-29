import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import "./styles.css";
import "./motion.css";
import "./ux/ux.css";

// Start the connection to the database while the page is still loading.
try { const u = import.meta.env.VITE_SUPABASE_URL as string | undefined; if (u) { const l = document.createElement("link"); l.rel = "preconnect"; l.href = new URL(u).origin; l.crossOrigin = ""; document.head.appendChild(l); } } catch { /* ignore */ }

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><BrowserRouter><App /></BrowserRouter></React.StrictMode>
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => {}); });
}

// Keep the app up to date: when a newer version has been deployed, load it once (on opening, and when coming back to the app).
if (import.meta.env.PROD) {
  const mine = [...document.scripts].map(s => s.getAttribute("src") || "").find(s => /\/assets\/index-[^/]+\.js$/.test(s));
  let checking = false;
  const check = async () => {
    if (!mine || checking || !navigator.onLine) return;
    checking = true;
    try {
      const html = await (await fetch("/?v=" + Date.now(), { cache: "no-store" })).text();
      const latest = html.match(/\/assets\/index-[^"'/]+\.js/)?.[0];
      if (latest && latest !== mine) {
        const key = "sl-updated-to";
        if (sessionStorage.getItem(key) !== latest) { sessionStorage.setItem(key, latest); window.location.reload(); }
      }
    } catch { /* offline or blocked: keep the current version */ } finally { checking = false; }
  };
  window.addEventListener("load", () => window.setTimeout(check, 2500));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
}
