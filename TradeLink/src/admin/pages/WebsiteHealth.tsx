import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { useLoad } from "../suite";
import { requireSupabase } from "../../lib/supabase";
import { loadContact, useContact } from "../../lib/contact";
import { useSiteSettings } from "../../lib/siteSettings";
import "./websiteDesign.css";

export type HealthTab = "homepage" | "design" | "trust" | "seo" | "maintenance";
type Level = "bad" | "warn" | "ok";
type Item = { id: string; level: Level; title: string; note: string; fix?: { label: string; tab?: HealthTab; to?: string } };

/** Every check reads real data from the site. Nothing here is estimated. */
export function HealthTab({ go }: { go: (t: HealthTab) => void }) {
  const nav = useNavigate();
  const contact = useContact();
  const { settings, reload } = useSiteSettings();
  const [open, setOpen] = useState(false);
  const photos = useLoad(async () => {
    const { count, error } = await requireSupabase().from("products").select("id", { count: "exact", head: true }).eq("active", true).or("image_url.is.null,image_url.eq.");
    if (error) throw error;
    return count ?? 0;
  }, []);
  const recheck = () => { reload(); void loadContact(); photos.reload(); };

  const items: Item[] = [];
  if (!contact.phone.trim()) items.push({ id: "phone", level: "bad", title: "No phone number", note: "Customers cannot call you.", fix: { label: "Fix now", to: "/admin/communication" } });
  else items.push({ id: "phone", level: "ok", title: "Phone number is set", note: "" });
  if (settings.maintenance.on) items.push({ id: "maint", level: "bad", title: "Website is closed to visitors", note: "Maintenance mode is on.", fix: { label: "Fix now", tab: "maintenance" } });
  else items.push({ id: "maint", level: "ok", title: "Website is open", note: "" });
  if (photos.data && photos.data > 0) items.push({ id: "photos", level: "warn", title: `${photos.data} product${photos.data === 1 ? "" : "s"} without a photo`, note: "Customers skip products without pictures.", fix: { label: "Fix", to: "/admin/products" } });
  else if (photos.data === 0) items.push({ id: "photos", level: "ok", title: "Every product has a photo", note: "" });
  if (!settings.seo.description?.trim() || !settings.seo.title?.trim()) items.push({ id: "seo", level: "warn", title: !settings.seo.title?.trim() ? "Search title is empty" : "Search description is empty", note: "Google shows random text instead.", fix: { label: "Fix", tab: "seo" } });
  else items.push({ id: "seo", level: "ok", title: "Search title and description set", note: "" });
  if (!contact.email.trim()) items.push({ id: "email", level: "warn", title: "No email address", note: "Shown in the footer once added.", fix: { label: "Fix", to: "/admin/communication" } });
  else items.push({ id: "email", level: "ok", title: "Email address is set", note: "" });
  if (!contact.address.trim()) items.push({ id: "addr", level: "warn", title: "No address", note: "Customers want to know where you are.", fix: { label: "Fix", to: "/admin/communication" } });
  else items.push({ id: "addr", level: "ok", title: "Address is set", note: "" });
  if (!Object.values(contact.socials).some(v => v && String(v).trim())) items.push({ id: "soc", level: "warn", title: "No social media links", note: "Add the networks you use.", fix: { label: "Fix", to: "/admin/communication" } });
  else items.push({ id: "soc", level: "ok", title: "Social media links added", note: "" });
  const faqN = (settings.faq.items ?? []).filter(i => i.q.trim() && i.a.trim()).length;
  if (faqN === 0) items.push({ id: "faq", level: "warn", title: "FAQ is empty", note: "Answers save you phone calls.", fix: { label: "Fix", tab: "trust" } });
  else items.push({ id: "faq", level: "ok", title: `FAQ has ${faqN} question${faqN === 1 ? "" : "s"}`, note: "" });
  items.push({ id: "brand", level: "ok", title: settings.brand.logo && settings.brand.favicon ? "Logo and favicon set" : "Standard Ashawa Online look in use", note: "" });

  const todo = items.filter(i => i.level !== "ok").sort((a, b) => (a.level === "bad" ? 0 : 1) - (b.level === "bad" ? 0 : 1));
  const good = items.filter(i => i.level === "ok");
  const score = Math.round((good.length / items.length) * 100);
  const go2 = (f: NonNullable<Item["fix"]>) => { if (f.tab) go(f.tab); else if (f.to) nav(f.to); };
  const row = (i: Item) => (
    <div className="wd-it" key={i.id}>
      <i className={`wd-dot ${i.level}`} aria-hidden="true" />
      <span className="t"><b>{i.title}</b>{i.note && <small>{i.note}</small>}</span>
      {i.fix && <button className="su-ico-btn" onClick={() => go2(i.fix!)}>{i.fix.label}</button>}
    </div>
  );
  return (
    <div className="wd-grid" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)" }}>
      <div className="su-card">
        <h3><span>Fix first</span><span className="su-muted">{todo.length} to fix</span></h3>
        {photos.error && <p className="wd-bad">Could not check product photos. You may not have access to Products.</p>}
        {todo.length === 0 && <p className="su-muted">Nothing to fix. Your website looks good.</p>}
        {todo.map(row)}
        <button className="wd-fold" aria-expanded={open} onClick={() => setOpen(!open)}>Already good ({good.length}) {open ? "▲" : "▼"}</button>
        {open && good.map(row)}
      </div>
      <div className="su-card">
        <h3>Summary</h3>
        <div className="wd-sum">
          <span className="wd-ring" style={{ background: `conic-gradient(#2f6bff 0 ${score}%, #e6eefa ${score}% 100%)` }}><b>{score}</b></span>
          <span className="su-muted">{todo.length} to fix, {good.length} good</span>
        </div>
        <button className="btn ghost" disabled={photos.loading} onClick={recheck} style={{ alignSelf: "flex-start" }}><RefreshCw size={15} /> Run check again</button>
      </div>
    </div>
  );
}
