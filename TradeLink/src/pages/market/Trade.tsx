import { createPortal } from "react-dom";
import { useTicker } from "../../lib/announcementBar";
import { LANGS, setLang, useLang } from "../../lib/i18n";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Briefcase, MoreHorizontal, PackageSearch, Phone, Building2, Check, ChevronDown, ChevronRight, ClipboardList, Clock, Flame, Grid3x3, Headphones, Heart, Home, LogIn, MapPin, Menu, MessageCircle, Package, Percent, Search, ShoppingBag, ShieldCheck, Sparkles, Star, Store, Tag, Truck, User, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { cleanUrl, useSiteSettings } from "../../lib/siteSettings";
import { Brand } from "../../components/Brand";
import { loadIdentity, ordersByContact, trackOrder, STATUS_LABEL, STATUS_TONE, type OrderView } from "../../lib/checkout";
import { ContactIcons } from "../../components/ContactActions";
import { useContact } from "../../lib/contact";
import { useAuth } from "../../lib/auth";
import { applyCoupon } from "../../lib/coupon";
import { IconFor } from "../../lib/icons";
import { lookFor } from "../../lib/theme";
import { PUBLIC_THEMES, useTheme } from "../../lib/siteTheme";
import { supabase, type PublicCategory, type PublicIndustry, type PublicProduct, type PublicSupplier } from "../../lib/supabase";
import { CleanCard, Reveal, type Mode, type Shelf } from "./Market";
import "./trade.css";

const tone = (name: string) => { const l = lookFor(name); return { "--ta": l.a, "--tt": l.tint, "--ti": l.ink } as CSSProperties; };
const nav = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });

/* ---------------------------------------------------------- announcement bar */

/** Only facts we really have: catalogue size and the contact details saved in Admin. */
/** Options: the language and the page colour, in one small panel. The choices are remembered on this device. */
function OptionsMenu() {
  const { theme, setTheme } = useTheme();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 64, left: 12, width: 290 });
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const toggle = () => {
    if (!open && box.current) {
      const r = box.current.getBoundingClientRect(), width = Math.min(290, window.innerWidth - 24);
      setPos({ top: r.bottom + 8, left: Math.min(Math.max(12, r.right - width), window.innerWidth - width - 12), width });
    }
    setOpen(o => !o);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !panel.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="tl-opt" ref={box}>
      <button type="button" className="tl-opt-btn" aria-label="Options" title="Options" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}><MoreHorizontal size={18} /><span className="lbl">Options</span></button>
      {open && createPortal(
        <div className="tl-opt-panel" ref={panel} role="dialog" aria-label="Options" style={{ top: pos.top, left: pos.left, width: pos.width }}>
          <b className="tl-opt-h">Language</b>
          <div className="tl-opt-lang" role="group" aria-label="Language" translate="no">
            {LANGS.map(x => <button key={x.code} type="button" className={x.code === lang ? "on" : ""} aria-pressed={x.code === lang} onClick={() => setLang(x.code)}>{x.label}</button>)}
          </div>
          <b className="tl-opt-h">Page colour</b>
          <div className="tl-opt-theme" role="group" aria-label="Page colour">
            {PUBLIC_THEMES.map(t => (
              <button key={t.id} type="button" className={theme === t.id ? "on" : ""} aria-pressed={theme === t.id} aria-label={t.label} title={t.label} onClick={() => setTheme(t.id)}>
                <i style={{ background: t.swatch }} /><span>{t.label.split(" (")[0]}</span>
              </button>))}
          </div>
        </div>, document.querySelector(".public-site") ?? document.body)}
    </div>
  );
}

/** Phones: one round button beside the search field that opens Track order, Contact us, language and page colour. */
function PhoneMenu({ onTrack }: { onTrack?: () => void }) {
  const { theme, setTheme } = useTheme();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 64, left: 12, width: 300 });
  const toggle = () => {
    if (!open && box.current) {
      const r = box.current.getBoundingClientRect(), width = Math.min(310, window.innerWidth - 24);
      setPos({ top: r.bottom + 8, left: Math.min(Math.max(12, r.right - width), window.innerWidth - width - 12), width });
    }
    setOpen(o => !o);
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !panel.current?.contains(t)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="tl-pmenu" ref={box}>
      <button type="button" className="tl-pmenu-btn" aria-label="Menu" aria-haspopup="dialog" aria-expanded={open} onClick={toggle}><MoreHorizontal size={22} /></button>
      {open && createPortal(
        <div className="tl-opt-panel tl-pmenu-panel" ref={panel} role="dialog" aria-label="Menu" style={{ top: pos.top, left: pos.left, width: pos.width }}>
          <button type="button" className="tl-pmenu-row" onClick={() => { setOpen(false); onTrack?.(); }}><PackageSearch size={20} /><span>Track your order</span><ChevronRight size={16} /></button>
          <button type="button" className="tl-pmenu-row" onClick={() => { setOpen(false); nav("contact"); }}><Phone size={20} /><span>Contact us</span><ChevronRight size={16} /></button>
          <b className="tl-opt-h">Language</b>
          <div className="tl-opt-lang" role="group" aria-label="Language" translate="no">
            {LANGS.map(x => <button key={x.code} type="button" className={x.code === lang ? "on" : ""} aria-pressed={x.code === lang} onClick={() => setLang(x.code)}>{x.label}</button>)}
          </div>
          <b className="tl-opt-h">Page colour</b>
          <div className="tl-opt-theme" role="group" aria-label="Page colour">
            {PUBLIC_THEMES.map(t => (
              <button key={t.id} type="button" className={theme === t.id ? "on" : ""} aria-pressed={theme === t.id} aria-label={t.label} title={t.label} onClick={() => setTheme(t.id)}>
                <i style={{ background: t.swatch }} /><span>{t.label.split(" (")[0]}</span>
              </button>))}
          </div>
        </div>, document.querySelector(".public-site") ?? document.body)}
    </div>
  );
}

export function AnnouncementBar({ products, wishCount = 0, onWishlist, onTrack }: { products: number; industries: number; wishCount?: number; onWishlist?: () => void; onTrack?: () => void }) {
  const c = useContact();
  // Live banners written in Admin → Website Management. If none (or the table is not set up yet) the usual line is shown.
  const { session } = useAuth();
  const [banners, setBanners] = useState<{ id: string; message: string; link: string | null }[]>([]);
  useEffect(() => {
    if (!supabase) return;
    void supabase.rpc("sync_promotions").then(() => undefined, () => undefined);   // starts or ends scheduled promotions that are due
    // Newer columns first (pop-ups, audience); if they are not set up yet, fall back to the original query.
    void supabase.from("site_banners").select("id, message, link, style, audience").order("sort_order").order("created_at", { ascending: false }).limit(6)
      .then(async ({ data, error }) => {
        if (!error && data) { setBanners((data as { id: string; message: string; link: string | null; style: string; audience: string }[]).filter(b => b.style !== "popup" && (b.audience === "all" || (b.audience === "signed_in") === !!session)).slice(0, 3).map(b => { void supabase!.rpc("banner_hit", { p_id: b.id, p_kind: "view" }).then(() => undefined, () => undefined); return b; })); return; }
        const old = await supabase!.from("site_banners").select("id, message, link").order("sort_order").order("created_at", { ascending: false }).limit(3);
        if (!old.error && old.data) setBanners(old.data);
      });
  }, []);
  const ticker = useTicker();
  const items = (<>
        {banners.map(b => b.link
          ? <a key={b.id} href={b.link} onClick={() => { void supabase?.rpc("banner_hit", { p_id: b.id, p_kind: "click" }).then(() => undefined, () => undefined); }} style={{ color: "inherit", fontWeight: 700 }}>{b.message}</a>
          : <span key={b.id} style={{ fontWeight: 700 }}>{b.message}</span>)}
        {banners.length === 0 && <span>Wholesale and retail, one marketplace{products > 0 ? ` · ${products} products` : ""}</span>}
  </>);
  return (
    <div className="tl-ann" role="region" aria-label="Marketplace information">
      <div className="tl-wrap">
        {ticker.moving ? (
          <div className={`tl-ann-mv ${ticker.speed}`} aria-label="Announcements">
            <div className="tl-ann-track">{[0, 1].map(n => <span className="tl-ann-set" key={n} aria-hidden={n === 1}>{items}</span>)}</div>
          </div>
        ) : items}
        <span className="tl-util" role="navigation" aria-label="Quick links">
          {onWishlist && <button type="button" onClick={onWishlist} aria-label={`Wishlist${wishCount > 0 ? `, ${wishCount} saved` : ""}`} title="Wishlist"><Heart size={16} /><span className="lbl">Wishlist</span>{wishCount > 0 && <i>{wishCount}</i>}</button>}
          {onTrack && <button type="button" onClick={onTrack} aria-label="Track order" title="Track order"><PackageSearch size={16} /><span className="lbl">Track order</span></button>}
          <a href="#contact" onClick={e => { e.preventDefault(); nav("contact"); }} aria-label="Contact us" title="Contact us"><Phone size={16} /><span className="lbl">Contact us</span></a>
        </span>
        <OptionsMenu />
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------- header */

type Hit =
  | { kind: "product"; p: PublicProduct; label: string; sub: string }
  | { kind: "industry"; i: PublicIndustry; label: string; sub: string }
  | { kind: "category"; c: PublicCategory; label: string; sub: string }
  | { kind: "supplier"; s: PublicSupplier; label: string; sub: string };

/* Compact animated replacement for the native <select> (the OS picker is huge on phones). */
function ScopeMenu({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const all = [{ id: "all", name: "All" }, ...items];
  const cur = all.find(i => i.id === value) ?? all[0];
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent | TouchEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", down); document.addEventListener("touchstart", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("touchstart", down); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className={`tl-scope${open ? " open" : ""}`} ref={ref}>
      <button type="button" className="tl-scope-btn" aria-haspopup="listbox" aria-expanded={open} aria-label="Search in" onClick={() => setOpen(o => !o)}>
        <span>{cur.name}</span><ChevronDown size={14} />
      </button>
      <ul className="tl-scope-menu" role="listbox" aria-hidden={!open}>
        {all.map(i => (
          <li key={i.id} role="option" aria-selected={i.id === value}>
            <button type="button" tabIndex={open ? 0 : -1} className={i.id === value ? "on" : ""} onClick={() => { onChange(i.id); setOpen(false); }}>
              <span>{i.name}</span>{i.id === value && <Check size={14} />}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TradeHeader({ shelf, suppliers, wishCount, requestCount, signedIn, onWishlist, onRequest, onAccount, onSearch, onPickIndustry, onPickCategory, onSupplier, searchRef, openMenu, menuOpen, onTrack }: {
  shelf: Shelf; suppliers: PublicSupplier[]; wishCount: number; requestCount: number; signedIn: boolean;
  onWishlist: () => void; onRequest: () => void; onAccount: () => void;
  onSearch: (q: string, industryId: string) => void; onPickIndustry: (i: PublicIndustry) => void; onPickCategory: (c: PublicCategory) => void; onSupplier: (s: PublicSupplier) => void;
  searchRef: React.RefObject<HTMLInputElement>; openMenu: () => void; menuOpen: boolean; onTrack?: () => void;
}) {
  const [q, setQ] = useState("");
  const [scope, setScope] = useState("all");
  const [focus, setFocus] = useState(false);
  const [solid, setSolid] = useState(false);
  useEffect(() => { const f = () => setSolid(window.scrollY > 40); f(); window.addEventListener("scroll", f, { passive: true }); return () => window.removeEventListener("scroll", f); }, []);
  const t = q.trim().toLowerCase();
  const hits = useMemo<Hit[]>(() => {
    if (t.length < 2) return [];
    const out: Hit[] = [];
    for (const i of shelf.industries) if (i.name.toLowerCase().includes(t)) out.push({ kind: "industry", i, label: i.name, sub: "Industry" });
    for (const c of shelf.categories) if (c.name.toLowerCase().includes(t)) out.push({ kind: "category", c, label: c.name, sub: "Category" });
    for (const s of suppliers) if (s.name.toLowerCase().includes(t)) out.push({ kind: "supplier", s, label: s.name, sub: s.location ? `Supplier · ${s.location}` : "Supplier" });
    const inScope = (p: PublicProduct) => scope === "all" || shelf.indOf(p)?.id === scope;
    for (const p of shelf.products.filter(p => inScope(p) && `${p.name} ${p.brand ?? ""} ${p.category}`.toLowerCase().includes(t)).slice(0, 5)) out.push({ kind: "product", p, label: p.name, sub: [p.brand, shelf.catName(p)].filter(Boolean).join(" · ") });
    return out.slice(0, 9);
  }, [t, shelf, suppliers, scope]);
  const pick = (h: Hit) => {
    setFocus(false);
    if (h.kind === "product") shelf.open(h.p); else if (h.kind === "industry") onPickIndustry(h.i);
    else if (h.kind === "category") onPickCategory(h.c); else onSupplier(h.s);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); setFocus(false); onSearch(q, scope); };
  return (
    <header className={`tl-head${solid ? " solid" : ""}`}>
      <div className="tl-wrap tl-head-in">
        <button className="tl-act tl-burger" onClick={openMenu} aria-label="Categories" aria-expanded={menuOpen}><Menu size={22} /></button>
        <a href="#top" className="tl-logo" aria-label="Ashawa Online home" onClick={e => { e.preventDefault(); nav("top"); }}><Brand /></a>
        <div className="tl-search">
          <form role="search" onSubmit={submit}>
            <ScopeMenu value={scope} onChange={setScope} items={shelf.industries.map(i => ({ id: i.id, name: i.name }))} />
            <PhoneMenu onTrack={onTrack} />
            <input ref={searchRef} type="search" value={q} onChange={e => { setQ(e.target.value); setFocus(true); }} onFocus={() => setFocus(true)} onBlur={() => window.setTimeout(() => setFocus(false), 150)}
              placeholder="Search products" aria-label="Search" autoComplete="off" />
            {!q && <kbd className="ux-kbd" aria-hidden="true">/</kbd>}
            {q && <button type="button" className="clr" aria-label="Clear" onClick={() => { setQ(""); searchRef.current?.focus(); }}><X size={15} /></button>}
            <button className="go" aria-label="Search"><Search size={18} /><span>Search</span></button>
          </form>
          {focus && t.length >= 2 && (
            <ul className="tl-suggest" role="listbox">
              {hits.length === 0 && <li className="none"><Search size={16} />No matches for “{q.trim()}”. Try a shorter word or pick another industry.</li>}
              {hits.map((h, k) => (
                <li key={k}><button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pick(h)}>
                  <span className="ic">{h.kind === "industry" ? <IconFor name={h.i.icon} size={16} /> : h.kind === "supplier" ? <Building2 size={16} /> : h.kind === "category" ? <Grid3x3 size={16} /> : <Package size={16} />}</span>
                  <span className="tx"><b>{h.label}</b><small>{h.sub}</small></span><ChevronRight size={15} />
                </button></li>
              ))}
            </ul>
          )}
        </div>
        <div className="tl-acts">
          <button className="tl-act" onClick={onWishlist} title="Wishlist" aria-label="Wishlist"><Heart size={20} /><span>Wishlist</span>{wishCount > 0 && <i key={wishCount}>{wishCount}</i>}</button>
          <button className="tl-act" onClick={onRequest} title="Price request" aria-label={`Price request, ${requestCount} ${requestCount === 1 ? "product" : "products"}`}><ShoppingBag size={20} /><span>Request</span>{requestCount > 0 && <i key={requestCount}>{requestCount}</i>}</button>
          <button className="tl-act" onClick={onAccount} title={signedIn ? "Admin" : "Sign in"} aria-label={signedIn ? "Admin" : "Sign in"}><User size={20} /><span>{signedIn ? "Admin" : "Sign in"}</span></button>
        </div>
      </div>
    </header>
  );
}

/* --------------------------------------------------- secondary navigation */

export function ModeToggle({ mode, onMode, className = "" }: { mode: Mode; onMode: (m: Mode) => void; className?: string }) {
  return (
    <div className={`tl-buy ${mode} ${className}`} role="group" aria-label="I am buying as">
      <i className="thumb" aria-hidden="true" />
      <button aria-pressed={mode === "individual"} onClick={() => onMode("individual")}>Retail</button>
      <button aria-pressed={mode === "business"} onClick={() => onMode("business")}>Wholesale</button>
    </div>
  );
}

export function TradeNav({ mode, industries, categories, counts, onMode, onPickIndustry, onPickCategory, open, setOpen, onRfq, signedIn = false, onAccount, onAll }: {
  signedIn?: boolean; onAccount?: () => void; onAll?: () => void;
  mode: Mode; industries: PublicIndustry[]; categories: PublicCategory[]; counts: Map<string, number>;
  onMode: (m: Mode) => void; onPickIndustry: (i: PublicIndustry) => void; onPickCategory: (c: PublicCategory) => void; open: boolean; setOpen: (v: boolean) => void; onRfq: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", off); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", off); document.removeEventListener("keydown", esc); };
  }, [open, setOpen]);
  // Desktop: the menu opens when the pointer rests on "Categories" and stays for a moment after the pointer drifts off, so a slightly crooked move toward it does not close it.
  const hov = useRef<number>(0); const fine = () => matchMedia("(hover:hover) and (pointer:fine)").matches;
  const go = (m: Mode | null, id: string) => { if (m) onMode(m); setOpen(false); window.setTimeout(() => nav(id), 60); };
  const { settings } = useSiteSettings();
  const menu = settings.menu;
  const hid = menu.hidden ?? [];
  const lab = (k: string, d: string) => menu.labels?.[k]?.trim() || d;
  return (
    <nav className={`tl-nav${open ? " is-open" : ""}`} aria-label="Marketplace" ref={ref} onMouseEnter={() => window.clearTimeout(hov.current)} onMouseLeave={() => { if (!open || !fine()) return; window.clearTimeout(hov.current); hov.current = window.setTimeout(() => setOpen(false), 320); }}>
      <div className="tl-wrap tl-nav-in">
        <button className={`tl-allcat${open ? " on" : ""}`} aria-expanded={open} onClick={() => setOpen(!open)} onMouseEnter={() => { if (open || !fine()) return; window.clearTimeout(hov.current); hov.current = window.setTimeout(() => setOpen(true), 120); }}><Menu size={17} /><b>Categories</b></button>
        <div className="tl-links">
          {!hid.includes("wholesale") && <button onClick={() => go("business", "wholesale")}>{lab("wholesale", "Wholesale")}</button>}
          {!hid.includes("new") && <button onClick={() => go(null, "new-arrivals")}>{lab("new", "New")}</button>}
          {(menu.custom ?? []).map(l => { const u = cleanUrl(l.url); return u && l.label.trim() ? <button key={l.label + u} onClick={() => { if (/^https?:/i.test(u)) window.open(u, "_blank", "noopener,noreferrer"); else window.location.assign(u); }}>{l.label.trim()}</button> : null; })}
          {!hid.includes("quote") && <button className="rfq" onClick={onRfq}>{lab("quote", "Get a quote")}</button>}
        </div>
        <ModeToggle mode={mode} onMode={onMode} />
      </div>
      <CategoryDrawer open={open} onClose={() => setOpen(false)} industries={industries} categories={categories} counts={counts} signedIn={signedIn}
        onAccount={() => { setOpen(false); onAccount?.(); }} onAll={() => { setOpen(false); onAll?.(); }}
        onPickIndustry={i => { setOpen(false); onPickIndustry(i); }} onPickCategory={c => { setOpen(false); onPickCategory(c); }} />
      {open && (
        <div className="tl-mega" role="menu">
          <div className="tl-wrap tl-mega-in">
            {industries.map(i => {
              const cs = categories.filter(c => c.industry_id === i.id && (counts.get(c.id) ?? 0) > 0);
              return (
                <div className="col" key={i.id} style={tone(i.name)}>
                  <button className="h" onClick={() => { setOpen(false); onPickIndustry(i); }}><span className="ic"><IconFor name={i.icon} size={17} /></span><b>{i.name}</b></button>
                  {cs.map(c => <button key={c.id} onClick={() => { setOpen(false); onPickCategory(c); }}>{c.name}<em>{counts.get(c.id)}</em></button>)}
                  {cs.length === 0 && <small>Coming soon</small>}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </nav>
  );
}

/** Phone menu: slides in from the left. Departments open and close to show their categories. */
export function CategoryDrawer({ open, onClose, industries, categories, counts, signedIn, onAccount, onAll, onPickIndustry, onPickCategory }: {
  open: boolean; onClose: () => void; industries: PublicIndustry[]; categories: PublicCategory[]; counts: Map<string, number>; signedIn: boolean;
  onAccount: () => void; onAll: () => void; onPickIndustry: (i: PublicIndustry) => void; onPickCategory: (c: PublicCategory) => void;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    if (window.matchMedia("(max-width:900px)").matches) document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", k); };
  }, [open, onClose]);
  return (
    <div className={`tl-drawer${open ? " open" : ""}`} aria-hidden={!open}>
      <button className="tl-drawer-scrim" tabIndex={-1} aria-label="Close menu" onClick={onClose} />
      <aside className="tl-drawer-panel" role="dialog" aria-modal="true" aria-label="Categories">
        <header><span className="tl-drawer-logo"><Brand /></span><button className="tl-drawer-x" aria-label="Close menu" onClick={onClose}><X size={20} /></button></header>
        <button className="tl-drawer-row" onClick={onAccount}><User size={20} /><b>{signedIn ? "My account" : "Login"}</b></button>
        <button className="tl-drawer-row" onClick={onAll}><Grid3x3 size={20} /><b>All products</b></button>
        <ul>
          {industries.map(i => {
            const cs = categories.filter(c => c.industry_id === i.id && (counts.get(c.id) ?? 0) > 0);
            const on = openId === i.id;
            return (
              <li key={i.id} className={on ? "on" : ""} style={tone(i.name)}>
                <div className="tl-drawer-ind">
                  <button className="name" onClick={() => onPickIndustry(i)}><span className="ic"><IconFor name={i.icon} size={18} /></span><b>{i.name}</b></button>
                  {cs.length > 0 && <button className="chev" aria-expanded={on} aria-label={`${on ? "Hide" : "Show"} ${i.name} categories`} onClick={() => setOpenId(on ? null : i.id)}><ChevronDown size={18} /></button>}
                </div>
                {cs.length > 0 && <div className="tl-drawer-sub"><div>{cs.map(c => <button key={c.id} onClick={() => onPickCategory(c)}>{c.name}<em>{counts.get(c.id)}</em></button>)}</div></div>}
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}

/** Find an order (ORD-…) or a price request (QTN-…) with the reference and phone number. Remembered customers also see their recent orders. */
export function TrackModal({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [num, setNum] = useState("");
  const [phone, setPhone] = useState(() => loadIdentity()?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ quote_number: string; status: string; created_at: string } | null | undefined>(undefined);
  const [err, setErr] = useState("");
  const [mine, setMine] = useState<OrderView[]>([]);
  const who = loadIdentity();
  useEffect(() => {
    if (!who) return;
    let live = true;
    void ordersByContact(who.name, who.phone).then(o => { if (live) setMine((o ?? []).slice(0, 4)); }).catch(() => { /* list is optional */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const LABEL: Record<string, string> = { new: "Received", reviewing: "Being reviewed", quoted: "Price sent to you", accepted: "Accepted", rejected: "Closed", converted: "Turned into an order" };
  const open = (n: string) => { onClose(); navigate(`/order/${n}`); };
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(""); setRes(undefined);
    const ref = num.trim().toUpperCase();
    if (ref.startsWith("ORD")) {
      setBusy(true);
      try { await trackOrder(ref, phone); try { sessionStorage.setItem(`tl-order-phone-${ref}`, phone); } catch { /* storage unavailable */ } open(ref); }
      catch { setErr("No order matches that number and phone. Check both and try again."); }
      finally { setBusy(false); }
      return;
    }
    if (!supabase) { setErr("Tracking is not connected yet. Please contact us."); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("track_request", { p_number: ref, p_phone: phone });
    setBusy(false);
    if (error) { setErr("We could not check right now. Please try again or contact us."); return; }
    setRes((data as { quote_number: string; status: string; created_at: string }[] | null)?.[0] ?? null);
  };
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal tl-track" role="dialog" aria-modal="true" aria-label="Track your order or request">
        <button className="modal-x" aria-label="Close" onClick={onClose}><X /></button>
        <small className="kicker">Track</small>
        <h2>Where is my order?</h2>
        {mine.length > 0 && (
          <div className="tl-mine" aria-label="Your recent orders">
            {mine.map(o => (
              <button key={o.order_number} type="button" onClick={() => open(o.order_number)}>
                <span><b>{o.order_number}</b><small>{new Date(o.created_at).toLocaleDateString()} · {Math.round(Number(o.total)).toLocaleString()} ETB</small></span>
                {o.payment && <i className={`tone-${STATUS_TONE(o.payment.status)}`}>{STATUS_LABEL[o.payment.status]}</i>}
                <ChevronRight size={16} />
              </button>))}
            <button type="button" className="all" onClick={() => { onClose(); navigate("/account"); }}>See all my orders <ArrowRight size={15} /></button>
          </div>)}
        <form className="form-grid" onSubmit={submit}>
          <label className="full">Order or request number<input value={num} onChange={e => setNum(e.target.value)} required placeholder="ORD-XXXXXXXX or QTN-XXXXXXXX" autoCapitalize="characters" /></label>
          <label className="full">Phone number you used<input value={phone} onChange={e => setPhone(e.target.value)} required inputMode="tel" placeholder="+251 ..." /></label>
          {err && <p className="form-error full" role="alert">{err}</p>}
          {res === null && <p className="form-error full" role="alert">No request matches that reference and phone number. Check both and try again.</p>}
          {res && <p className="tl-track-ok full" role="status"><Check size={18} /><span><b>{res.quote_number}</b>: {LABEL[res.status] ?? res.status}<small>Sent {new Date(res.created_at).toLocaleDateString()}</small></span></p>}
          <button className="btn green full" disabled={busy}>{busy ? "Checking…" : "Track"} <ArrowRight /></button>
        </form>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- hero */

type Slide = { ind: PublicIndustry; img: string | null; count: number };

export function TradeHero({ shelf, slides, counts, onPickIndustry, onPickCategory }: {
  shelf: Shelf; slides: Slide[]; counts: Map<string, number>;
  onPickIndustry: (i: PublicIndustry) => void; onPickCategory: (c: PublicCategory) => void;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const [hold, setHold] = useState(false);
  const len = slides.length;
  useEffect(() => {
    if (len < 2 || hold || (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    const t = window.setInterval(() => setN(v => (v + 1) % len), 5200);
    return () => window.clearInterval(t);
  }, [len, hold]);
  const cur = slides[Math.min(n, Math.max(0, len - 1))];
  const hov = shelf.industries.find(i => i.id === hover);
  const indCount = (id: string) => shelf.categories.filter(c => c.industry_id === id).reduce((n, c) => n + (counts.get(c.id) ?? 0), 0);
  const hovCats = hov ? shelf.categories.filter(c => c.industry_id === hov.id && (counts.get(c.id) ?? 0) > 0) : [];
  return (
    <section className="tl-hero" id="top">
      <div className="tl-wrap tl-hero-in">
        <aside className="tl-side" aria-label="Categories" onMouseLeave={() => setHover(null)}>
          <h2>Categories</h2>
          <ul>
            {shelf.industries.map(i => (
              <li key={i.id} style={tone(i.name)} className={hover === i.id ? "on" : ""} onMouseEnter={() => setHover(i.id)}>
                <button onClick={() => onPickIndustry(i)} onFocus={() => setHover(i.id)}>
                  <span className="ic"><IconFor name={i.icon} size={16} /></span><b>{i.name}</b>
                  {indCount(i.id) > 0 && <small>{indCount(i.id)}</small>}<ChevronRight size={14} />
                </button>
              </li>
            ))}
          </ul>
          {hov && hovCats.length > 0 && (
            <div className="tl-fly" style={tone(hov.name)}>
              <h3>{hov.name}</h3>
              <div>{hovCats.map(cc => <button key={cc.id} onClick={() => onPickCategory(cc)}>{cc.name}<em>{counts.get(cc.id)}</em></button>)}</div>
            </div>
          )}
        </aside>

        <div className="tl-banner" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} aria-roledescription="carousel">
          {slides.length === 0 && <div className="tl-slide on empty"><div className="tx"><h1>Wholesale and retail marketplace</h1><p>Products are being added. Please check back soon.</p></div></div>}
          {slides.map((s, k) => (
            <div key={s.ind.id} className={`tl-slide${k === n ? " on" : ""}`} style={tone(s.ind.name)} aria-hidden={k !== n}>
              {s.img ? <img src={s.img} alt="" loading={k === 0 ? "eager" : "lazy"} /> : <span className="wm"><IconFor name={s.ind.icon} size={220} /></span>}
              <div className="tx">
                {k === 0 ? <h1>{s.ind.name}</h1> : <h2>{s.ind.name}</h2>}
                <button tabIndex={k === n ? 0 : -1} onClick={() => onPickIndustry(s.ind)}>Shop now<ArrowRight size={16} /></button>
              </div>
            </div>
          ))}
          {len > 1 && (
            <div className="dots" role="tablist" aria-label="Banners">
              {slides.map((s, k) => <button key={s.ind.id} role="tab" aria-selected={k === n} aria-label={s.ind.name} className={k === n ? "on" : ""} onClick={() => setN(k)}><i key={k === n ? `on${n}` : "off"} className={hold ? "held" : ""} /></button>)}
            </div>
          )}
          {cur && len > 1 && <><button className="arr l" aria-label="Previous banner" onClick={() => setN((n - 1 + len) % len)}><ChevronRight size={20} style={{ transform: "scaleX(-1)" }} /></button><button className="arr r" aria-label="Next banner" onClick={() => setN((n + 1) % len)}><ChevronRight size={20} /></button></>}
        </div>

      </div>
    </section>
  );
}

/* ------------------------------------------------------------ product rows */

export function TradeRow({ id, title, sub, shelf, items, mode, onAll, max = 6, rail = false }: {
  id: string; title: string; sub?: string; shelf: Shelf; items: PublicProduct[]; mode?: Mode; onAll?: () => void; max?: number; rail?: boolean;
}) {
  if (items.length === 0) return null;
  return (
    <Reveal className="tl-sec" as="section">
      <div className="tl-wrap" id={id}>
        <div className="tl-sh"><div><h2>{title}</h2>{sub && <small>{sub}</small>}</div>{onAll && <button onClick={onAll}>View all<ArrowRight size={15} /></button>}</div>
        <div className={`tl-prods${rail ? " rail" : ""}`}>{[...new Map(items.map(p => [p.id, p])).values()].slice(0, max).map(p => <CleanCard key={p.id} p={p} shelf={shelf} mode={mode} />)}</div>
      </div>
    </Reveal>
  );
}

/** Featured suppliers from the admin-managed directory. */
export function SupplierStrip({ items, industries, onOpen, starred }: { items: PublicSupplier[]; industries: PublicIndustry[]; onOpen: (s: PublicSupplier) => void; starred?: Set<string> }) {
  if (items.length === 0) return null;
  items = [...items].sort((a, b) => Number(starred?.has(b.id) ?? false) - Number(starred?.has(a.id) ?? false));
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]!.toUpperCase()).join("");
  return (
    <Reveal className="tl-sec" as="section">
      <div className="tl-wrap" id="suppliers">
        <div className="tl-sh"><div><h2>Featured suppliers</h2></div></div>
        <div className="tl-supr" role="list" aria-label="Featured suppliers">
          {items.slice(0, 12).map(sp => (
            <button key={sp.id} role="listitem" onClick={() => onOpen(sp)} title={sp.name}>
              <span className="lg">{initials(sp.name)}{starred?.has(sp.id) && <i title="Featured"><Star size={10} fill="currentColor" /></i>}</span>
              <b>{sp.name}</b>
              <small>{industries.find(i => i.id === sp.industry_id)?.name ?? sp.location ?? ""}</small>
            </button>
          ))}
        </div>
      </div>
    </Reveal>
  );
}

/** Compact sourcing banner; the full form opens in a dialog. */
export function RfqBanner({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="tl-sec"><div className="tl-wrap">
      <div className="tl-rfqbar">
        <span className="ic"><ClipboardList size={24} /></span>
        <div><h2>Looking for products in bulk?</h2><p>Send your requirements and get a price from the team.</p></div>
        <button onClick={onOpen}>Request a quote<ArrowRight size={17} /></button>
      </div>
    </div></section>
  );
}

/* ----------------------------------------------------- request for quotation */

export function RfqModal({ products, industries, categories, catOf, onClose }: {
  products: PublicProduct[]; industries: PublicIndustry[]; categories: PublicCategory[]; catOf: (p: PublicProduct) => PublicCategory | undefined; onClose: () => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", k); const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", k); document.body.style.overflow = prev; };
  }, [onClose]);
  const [ind, setInd] = useState("all");
  const [pid, setPid] = useState("");
  const [qty, setQty] = useState("");
  const [f, setF] = useState({ name: "", phone: "", email: "", location: "", notes: "", website: "" });
  const [coupon, setCoupon] = useState("");
  const [couponMsg, setCouponMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const list = products.filter(p => ind === "all" || catOf(p)?.industry_id === ind);
  const prod = products.find(p => p.id === pid);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(v => ({ ...v, [k]: e.target.value }));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) { setErr("The catalogue is not connected yet."); return; }
    if (!prod) { setErr("Choose the product you need."); return; }
    const n = Number(qty);
    if (!(n > 0)) { setErr("Enter the quantity you need."); return; }
    setBusy(true); setErr("");
    const { data, error } = await supabase.rpc("submit_request", {
      p_name: f.name, p_phone: f.phone, p_email: f.email, p_location: f.location, p_items: [{ product_id: prod.id, quantity: n }],
      p_notes: f.notes || null, p_website: f.website, p_customer_type: "business",
    });
    if (!error) setCouponMsg(await applyCoupon(String(data ?? ""), f.phone, coupon));
    setBusy(false);
    if (error) { setErr(error.message); return; }
    setDone(String(data ?? "") || "QTN-RECEIVED");
  };
  return (
    <div className="tl-modal" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="tl-dialog" role="dialog" aria-modal="true" aria-label="Request a quote">
        <button className="x" aria-label="Close" onClick={onClose}><X size={18} /></button>
        <div className="tl-rfq">
          <div className="lead">
            <span className="ic"><ClipboardList size={26} /></span>
            <h2>Request for quotation</h2>
            <p>Tell us what you need and how much. We reply with a price.</p>
            <ul><li><Package size={16} />Pick a product</li><li><Tag size={16} />Enter quantity and details</li><li><Check size={16} />Get a price from the team</li></ul>
          </div>
          {done ? (
            <div className="done"><Check size={44} /><h3>Request received</h3><p>Your reference is <b>{done}</b>. The Ashawa Online team will contact you shortly.</p>{couponMsg && <p role="status"><b>{couponMsg}</b></p>}<button onClick={() => { setDone(""); setPid(""); setQty(""); setCoupon(""); setCouponMsg(""); setF({ name: "", phone: "", email: "", location: "", notes: "", website: "" }); }}>New request</button></div>
          ) : (
            <form onSubmit={submit}>
              <div className="g2">
                <label>Category<select value={ind} onChange={e => { setInd(e.target.value); setPid(""); }}><option value="all">All</option>{industries.filter(i => categories.some(c => c.industry_id === i.id)).map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label>
                <label>Product<select value={pid} onChange={e => { setPid(e.target.value); const p = products.find(x => x.id === e.target.value); if (p && !qty) setQty(String(Number(p.min_order_quantity) || 1)); }} required><option value="">Choose…</option>{list.map(p => <option key={p.id} value={p.id}>{p.name}{p.package_size ? ` — ${p.package_size}` : ""}</option>)}</select></label>
              </div>
              <div className="g2">
                <label>Quantity{prod ? ` (${prod.unit})` : ""}<input inputMode="decimal" value={qty} onChange={e => setQty(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={prod ? `Minimum ${Number(prod.min_order_quantity)}` : "e.g. 100"} required /></label>
                <label>Delivery location<span className="pin"><MapPin size={15} /><input value={f.location} onChange={set("location")} placeholder="City or area" required /></span></label>
              </div>
              <label>Specifications<textarea rows={2} value={f.notes} onChange={set("notes")} placeholder="Brand, size, packaging or anything else we should know" maxLength={1000} /></label>
              <label>Coupon code (optional)<input value={coupon} onChange={e => setCoupon(e.target.value)} maxLength={20} autoComplete="off" placeholder="e.g. WELCOME10" /></label>
              <div className="g3">
                <label>Name or business<input value={f.name} onChange={set("name")} required autoComplete="name" /></label>
                <label>Phone<input type="tel" value={f.phone} onChange={set("phone")} required autoComplete="tel" /></label>
                <label>Email<input type="email" value={f.email} onChange={set("email")} placeholder="Optional" autoComplete="email" /></label>
              </div>
              <input className="hp" tabIndex={-1} autoComplete="off" aria-hidden="true" value={f.website} onChange={set("website")} />
              {err && <p className="err" role="alert">{err}</p>}
              <button className="send" disabled={busy}>{busy ? "Sending…" : <>Submit request<ArrowRight size={17} /></>}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------- mobile bottom bar */

export type NavKey = "home" | "categories" | "search" | "wishlist" | "request";

export function BottomNav({ wishCount, requestCount = 0, active = "home", onHome, onCategories, onSearch, onWishlist, onAccount }: {
  wishCount: number; requestCount?: number; active?: NavKey; onHome: () => void; onCategories: () => void; onSearch: () => void; onWishlist: () => void; onRequest?: () => void; onAccount: () => void;
}) {
  const tab = (key: NavKey, label: string, icon: ReactNode, onClick: () => void, count = 0) => (
    <button key={key} type="button" className={active === key ? "on" : ""} aria-current={active === key ? "page" : undefined} aria-label={count > 0 ? `${label}, ${count}` : label} onClick={onClick}>
      {icon}{count > 0 && <i key={count}>{count > 99 ? "99+" : count}</i>}<span>{label}</span>
    </button>
  );
  return (
    <nav className="tl-bottom" aria-label="Quick navigation">
      {tab("home", "Home", <Home size={22} />, onHome)}
      {tab("categories", "Categories", <Grid3x3 size={22} />, onCategories)}
      {tab("search", "Order", <ShoppingBag size={24} />, onSearch, requestCount)}
      {tab("wishlist", "Wishlist", <Heart size={22} />, onWishlist, wishCount)}
      {tab("request", "Account", <User size={22} />, onAccount)}
    </nav>
  );
}

