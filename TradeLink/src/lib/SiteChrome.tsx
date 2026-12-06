import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { Brand } from "../components/Brand";
import { useAuth } from "./auth";
import { useSiteSettings } from "./siteSettings";

const setMeta = (attr: "name" | "property", key: string, value: string) => {
  if (!value) return;
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) { el = document.createElement("meta"); el.setAttribute(attr, key); document.head.appendChild(el); }
  el.setAttribute("content", value);
};

/** Applies the search and sharing details from Website Management (title, description, share image). */
export function SeoHead() {
  const { settings } = useSiteSettings();
  const { pathname } = useLocation();
  const { title, description, image } = settings.seo;
  useEffect(() => {
    if (pathname.startsWith("/admin") || pathname.startsWith("/p/")) return;
    if (title) { document.title = title; setMeta("property", "og:title", title); }
    if (description) { setMeta("name", "description", description); setMeta("property", "og:description", description); }
    if (image) setMeta("property", "og:image", image);
  }, [title, description, image, pathname]);
  const favicon = settings.brand.favicon;
  useEffect(() => {
    if (!favicon) return;
    document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"]').forEach(l => { l.href = favicon; });
  }, [favicon]);
  return null;
}

/** Shows the maintenance message to visitors while the site is closed. Staff pages and sign-in stay reachable. */
export function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const { settings } = useSiteSettings();
  const { pathname } = useLocation();
  const { profile, loading } = useAuth();
  // Staff (anyone with a profile), sign-in pages and the supplier portal always get through, so the team can keep working and can see the shop.
  const open = ["/admin", "/login", "/set-password", "/supplier"].some(p => pathname.startsWith(p));
  if (!settings.maintenance.on || open) return <>{children}</>;
  if (loading) return null; // wait for the sign-in check so staff never see the closed page flash
  if (profile) return <>{children}</>;
  return (
    <div role="alert" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#f6f8fb", textAlign: "center" }}>
      <div style={{ maxWidth: 460 }}>
        <Brand />
        <h1 style={{ color: "#0b2a4a", margin: "22px 0 8px" }}>We will be right back</h1>
        <p style={{ color: "#44566b", lineHeight: 1.6 }}>{settings.maintenance.message?.trim() || "We are updating the shop and will be back shortly."}</p>
        <p style={{ marginTop: 28 }}><a href="/login" style={{ color: "#0b2a4a", fontWeight: 600, fontSize: 14 }}>Staff sign in</a></p>
      </div>
    </div>
  );
}
