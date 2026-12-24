import { useLang } from "../../lib/i18n";
import { baseUnit, tiersOf, unitAt, useOfferExtras } from "../../lib/offers";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { PAGE_SLUGS, cleanUrl, useSiteSettings } from "../../lib/siteSettings";
import { Mail, Phone, ArrowRight, Building2, Check, MapPin, ChevronRight, ClipboardList, Clock, Download, Eye, Flame, Headphones, Heart, LogIn, Menu, Package, Plus, Search, ShoppingBag, Store, Sparkles, Tag, Trash2, User, Briefcase, X, Layers, Lock, MessageCircle, ArrowUpDown, ChevronDown, ChevronUp, SlidersHorizontal, Star } from "lucide-react";
import { Brand, LogoMark } from "../../components/Brand";
import { ContactIcons } from "../../components/ContactActions";
import { ProductContact } from "../../components/ProductContact";
import { money } from "../../lib/format";
import { useContact } from "../../lib/contact";
import { SocialIcons } from "../../lib/socials";
import "./footerA2.css";
import { track } from "../../lib/track";
import { useProductImages } from "../../lib/gallery";
import { ProductGallery } from "../../components/ProductGallery";
import { IconFor } from "../../lib/icons";
import { lookFor } from "../../lib/theme";
import { hasSizePrices, sizeProduct, type Pick, type Variants } from "../../lib/options";
import type { PublicCategory, PublicIndustry, PublicProduct, PublicSupplier } from "../../lib/supabase";
import "./market.css";
import "./drawer.css";

export type Mode = "business" | "individual";

/** Everything the marketplace sections need, worked out once by the page from the real catalogue. */
export type Shelf = {
  mode: Mode;
  products: PublicProduct[];            // products this buyer type may see
  industries: PublicIndustry[];
  categories: PublicCategory[];
  indOf: (p: PublicProduct) => PublicIndustry | undefined;
  catName: (p: PublicProduct) => string;
  isFashion: (p: PublicProduct) => boolean;
  bestIds: string[];
  inRequest: (id: string) => boolean;
  addToRequest: (p: PublicProduct, qty?: number, pick?: Pick) => void;
  /** Sizes and colours a product comes in, when the owner has set any. */
  variantsOf?: (id: string) => Variants | undefined;
  /** Retail buyers can go straight to paying when the shop takes online payment. */
  canBuyNow?: (p: PublicProduct) => boolean;
  buyNow?: (p: PublicProduct, qty?: number, pick?: Pick) => void;
  wished: (id: string) => boolean;
  toggleWish: (id: string) => void;
  open: (p: PublicProduct) => void;
  /** A short label for a product that is in a Buy X Get Y campaign. */
  tagOf?: (id: string) => string | undefined;
  soon?: (id: string) => boolean;
  /** The publicly listed supplier a product comes from, and a way to open its page. */
  supplierOf?: (p: PublicProduct) => PublicSupplier | undefined;
  openSupplier?: (s: PublicSupplier) => void;
  /** Customer star ratings: the published average, the stars this browser gave, and a way to give some. */
  ratingOf?: (id: string) => { average: number; reviews: number } | undefined;
  myStars?: (id: string) => number;
  rate?: (id: string, stars: number, name: string, comment: string) => Promise<void>;
};

/** Small star line for a card: five stars filled to the average, and how many people rated. */
export function StarLine({ id, shelf }: { id: string; shelf: Shelf }) {
  const r = shelf.ratingOf?.(id);
  if (!r || r.reviews < 1) return null;
  return (
    <span className="mk-stars" role="img" aria-label={`${r.average.toFixed(1)} out of 5 stars from ${r.reviews} ${r.reviews === 1 ? "rating" : "ratings"}`}>
      <span className="mk-st-row" aria-hidden="true">
        <span className="base">{[0, 1, 2, 3, 4].map(i => <Star key={i} size={13} />)}</span>
        <span className="top" style={{ width: `${Math.round(r.average / 5 * 100)}%` }}>{[0, 1, 2, 3, 4].map(i => <Star key={i} size={13} />)}</span>
      </span>
      <b>{r.average.toFixed(1)}</b><small>({r.reviews})</small>
    </span>
  );
}

/** Small gold badge for the product card: one star, the average and how many ratings. Nothing until the product has a rating. */
export function RatingBadge({ id, shelf }: { id: string; shelf: Shelf }) {
  const r = shelf.ratingOf?.(id);
  if (!r || r.reviews < 1) return null;
  return (
    <span className="rate" role="img" aria-label={`${r.average.toFixed(1)} out of 5 stars from ${r.reviews} ${r.reviews === 1 ? "rating" : "ratings"}`}>
      <Star size={12} aria-hidden="true" /><b>{r.average.toFixed(1)}</b><small>({r.reviews})</small>
    </span>
  );
}

/** "Rate this product": tap 1 to 5 stars, add an optional comment. Saved for approval before it shows publicly. */
export function RateBox({ p, shelf }: { p: PublicProduct; shelf: Shelf }) {
  const mine = shelf.myStars?.(p.id) ?? 0;
  const [hover, setHover] = useState(0);
  const [pick, setPick] = useState(0);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  if (!shelf.rate) return null;
  const send = async () => {
    setBusy(true); setErr("");
    try { await shelf.rate!(p.id, pick, name, text); setDone(true); setOpen(false); }
    catch (e) { setErr(e instanceof Error ? e.message : "Could not save your rating."); }
    finally { setBusy(false); }
  };
  const shown = hover || pick || mine;
  return (
    <div className="mk-rate">
      <div className="mk-rate-top">
        <span>{done || mine ? "Your rating" : "Rate this product"}</span>
        <span className="mk-rate-stars" onMouseLeave={() => setHover(0)}>
          {[1, 2, 3, 4, 5].map(n => (
            <button key={n} type="button" className={n <= shown ? "on" : ""} aria-label={`${n} star${n > 1 ? "s" : ""}`} aria-pressed={n === (pick || mine)}
              onMouseEnter={() => setHover(n)} onClick={() => { setPick(n); setOpen(true); setDone(false); }}><Star size={22} /></button>
          ))}
        </span>
      </div>
      {open && (
        <form className="mk-rate-form" onSubmit={e => { e.preventDefault(); void send(); }}>
          <input value={name} maxLength={80} placeholder="Your name (optional)" aria-label="Your name" onChange={e => setName(e.target.value)} />
          <textarea value={text} maxLength={500} rows={2} placeholder="Say a little about it (optional)" aria-label="Comment" onChange={e => setText(e.target.value)} />
          {err && <p className="mk-rate-err" role="alert">{err}</p>}
          <button className="mk-rate-send" disabled={busy || !pick}>{busy ? "Sending…" : `Send ${pick} star${pick > 1 ? "s" : ""}`}</button>
        </form>
      )}
      {done && <p className="mk-rate-ok" role="status">Thank you! Your rating will show once our team approves it.</p>}
    </div>
  );
}

/** Fades a block in the first time it scrolls into view. */
export function Reveal({ children, className = "", as: Tag = "div" }: { children: ReactNode; className?: string; as?: "div" | "section" }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) { setSeen(true); return; }
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: "0px 0px -8% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref as never} className={`mk-reveal${seen ? " in" : ""} ${className}`}>{children}</Tag>;
}

const tone = (name: string) => { const l = lookFor(name); return { "--ta": l.a, "--tt": l.tint, "--ti": l.ink, "--tp": l.pat } as CSSProperties; };

/** A small dot arcs from the pressed button to the request bag in the header. */
export function flyToBag(from: HTMLElement, target = '.mk-actions [aria-label^="Price request"]') {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const to = document.querySelector<HTMLElement>(target);
  if (!to || !from.animate) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const dot = document.createElement("i");
  dot.setAttribute("aria-hidden", "true");
  Object.assign(dot.style, { position: "fixed", left: `${a.left + a.width / 2 - 9}px`, top: `${a.top + a.height / 2 - 9}px`, width: "18px", height: "18px", borderRadius: "50%", background: "linear-gradient(135deg,#3aa0e6,#0b5a96)", boxShadow: "0 6px 16px #0b5a9680", zIndex: "90", pointerEvents: "none" });
  document.body.appendChild(dot);
  const anim = dot.animate([
    { transform: "translate(0,0) scale(1)", opacity: 1 },
    { transform: `translate(${dx * 0.5}px,${dy * 0.5 - 70}px) scale(1.15)`, opacity: 1, offset: 0.45 },
    { transform: `translate(${dx}px,${dy}px) scale(.25)`, opacity: 0.4 },
  ], { duration: 720, easing: "cubic-bezier(.4,.1,.6,1)" });
  anim.onfinish = () => dot.remove();
  anim.oncancel = () => dot.remove();
}

export function priceOf(p: PublicProduct) {
  const retail = p.retail_price && Number(p.retail_price) > 0 ? Number(p.retail_price) : null;
  const sale = retail !== null && p.sale_price && Number(p.sale_price) > 0 && Number(p.sale_price) < retail ? Number(p.sale_price) : null;
  return { now: sale ?? retail, was: sale !== null ? retail : null };
}

function Stock({ p }: { p: PublicProduct }) {
  if (!p.stock_status) return null;
  const t = p.stock_status === "in" ? "In stock" : p.stock_status === "low" ? "Few left" : "Sold out";
  return <span className={`mk-stock ${p.stock_status}`} title={t} role="img" aria-label={t}><i /></span>;
}

function Price({ p, mode, from }: { p: PublicProduct; mode: Mode; from?: boolean }) {
  const { now, was } = priceOf(p);
  if (mode === "individual" && now !== null) return <span className="mk-price">{from && <small className="mk-from">from</small>}<b>{money(now)}</b>{was !== null && <s>{money(was)}</s>}</span>;
  return <span className="mk-price ask" title="Ask for price" role="img" aria-label="Ask for price"><Tag size={15} /></span>;
}

/* ------------------------------------------------------------------ header */

export function MarketHeader({ industries, wishCount, requestCount, signedIn, canInstall, onInstall, onIndustry, onNav, onWishlist, onRequest, onAccount, onSearch, menuOpen, setMenuOpen }: {
  industries: PublicIndustry[]; wishCount: number; requestCount: number; signedIn: boolean; canInstall: boolean; onInstall: () => void;
  onIndustry: (i: PublicIndustry | null) => void; onNav: (id: string) => void; onWishlist: () => void; onRequest: () => void; onAccount: () => void; onSearch: () => void;
  menuOpen: boolean; setMenuOpen: (v: boolean) => void;
}) {
  const [solid, setSolid] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const f = () => {
      raf = 0;
      setSolid(window.scrollY > 6);
      const h = document.documentElement.scrollHeight - innerHeight;
      bar.current?.style.setProperty("--p", String(h > 0 ? Math.min(1, window.scrollY / h) : 0));
    };
    const on = () => { if (!raf) raf = requestAnimationFrame(f); };
    f(); window.addEventListener("scroll", on, { passive: true });
    return () => { window.removeEventListener("scroll", on); if (raf) cancelAnimationFrame(raf); };
  }, []);
  return (
    <header className={`mk-header${solid ? " solid" : ""}`}>
      <div className="mk-progress" ref={bar} aria-hidden="true" />
      <div className="mk-bar">
        <a href="#top" className="mk-logo" aria-label="Ashawa Online home" onClick={e => { e.preventDefault(); onNav("top"); }}><Brand /></a>
        <nav className="mk-nav" aria-label="Main">
          <a href="#industries" title="Industries" aria-label="Industries" onClick={e => { e.preventDefault(); onNav("industries"); }}><Layers size={19} /></a>
          <a href="#public-products" title="Shop" aria-label="Shop" onClick={e => { e.preventDefault(); onNav("public-products"); }}><Store size={19} /></a>
          <a href="#contact" title="Contact" aria-label="Contact" onClick={e => { e.preventDefault(); onNav("contact"); }}><MessageCircle size={19} /></a>
        </nav>
        <div className="mk-actions">
          <button className="mk-icon mk-sbtn" aria-label="Search" title="Search" onClick={onSearch}><Search size={19} /></button>
          <button className="mk-icon" aria-label={`Wishlist, ${wishCount} saved`} title="Wishlist" onClick={onWishlist}><Heart size={19} />{wishCount > 0 && <i key={wishCount}>{wishCount}</i>}</button>
          <button className="mk-icon" aria-label={`Price request, ${requestCount} ${requestCount === 1 ? "product" : "products"}`} title="Price request" onClick={onRequest}><ShoppingBag size={19} />{requestCount > 0 && <i key={requestCount}>{requestCount}</i>}</button>
          <button className="mk-icon mk-acct" aria-label={signedIn ? "Open admin" : "Staff sign in"} title={signedIn ? "Admin" : "Staff sign in"} onClick={onAccount}><User size={19} /></button>
          <button className="mk-icon mk-burger" aria-label={menuOpen ? "Close menu" : "Open menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen(!menuOpen)}>{menuOpen ? <X size={20} /> : <Menu size={20} />}</button>
        </div>
      </div>
      {menuOpen && (
        <div className="mk-menu" role="menu">
          <a href="#industries" role="menuitem" onClick={e => { e.preventDefault(); onNav("industries"); }}><Layers size={18} />Industries</a>
          <a href="#public-products" role="menuitem" onClick={e => { e.preventDefault(); onNav("public-products"); }}><Store size={18} />Shop</a>
          <a href="#contact" role="menuitem" onClick={e => { e.preventDefault(); onNav("contact"); }}><MessageCircle size={18} />Contact</a>
          <button role="menuitem" onClick={onAccount}><LogIn size={18} />{signedIn ? "Admin" : "Staff sign in"}</button>
          {canInstall && <button role="menuitem" className="mk-install" onClick={onInstall}><Download size={18} />Install app</button>}
        </div>
      )}
    </header>
  );
}

/* -------------------------------------------------------------------- hero */

type Hit =
  | { kind: "product"; p: PublicProduct; label: string; sub: string }
  | { kind: "industry"; i: PublicIndustry; label: string; sub: string }
  | { kind: "category"; c: PublicCategory; label: string; sub: string };

/** Cycles through real industry names so the headline speaks to whoever is reading it. */
function Rotator({ items }: { items: PublicIndustry[] }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (items.length < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setI(n => n + 1), 2300);
    return () => window.clearInterval(t);
  }, [items.length]);
  if (items.length === 0) return null;
  const cur = items[i % items.length];
  return (
    <div className="mk-rot" style={tone(cur.name)} aria-hidden="true">
      <span className="lead"><ShoppingBag size={15} /></span>
      <span className="word" key={cur.id}><span className="ic"><IconFor name={cur.icon} size={16} /></span>{cur.name}</span>
    </div>
  );
}

/** Slow-turning ring of industry icons around the Ashawa Online mark. */
function Orbit({ items }: { items: PublicIndustry[] }) {
  const ring = items.slice(0, 8);
  if (ring.length === 0) return null;
  return (
    <div className="mk-orbit" aria-hidden="true">
      <i className="pulse" /><i className="pulse two" />
      <div className="core"><LogoMark size={64} /></div>
      <div className="ring">
        {ring.map((ind, k) => (
          <span key={ind.id} className="sat" style={{ ...tone(ind.name), "--a": `${(360 / ring.length) * k}deg`, "--d": `${k * -1.3}s` } as CSSProperties}>
            <span className="bub"><IconFor name={ind.icon} size={22} /></span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Endless strip of every industry; pauses on hover so it is easy to tap. */
function Marquee({ items, onPick }: { items: PublicIndustry[]; onPick: (i: PublicIndustry) => void }) {
  if (items.length === 0) return null;
  const loop = items.length < 6 ? [...items, ...items, ...items, ...items] : [...items, ...items];
  return (
    <div className="mk-marq" role="navigation" aria-label="Industries">
      <div className="track">
        {loop.concat(loop).map((ind, k) => {
          const dupe = k >= items.length;
          return (
            <button key={k} style={tone(ind.name)} onClick={() => onPick(ind)} tabIndex={dupe ? -1 : 0} aria-hidden={dupe || undefined}>
              <span className="ic"><IconFor name={ind.icon} size={16} /></span>{ind.name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function MarketHero({ shelf, onMode, query, setQuery, onSubmit, onPickIndustry, onPickCategory, searchRef }: {
  shelf: Shelf; onMode: (m: Mode) => void; query: string; setQuery: (q: string) => void; onSubmit: () => void;
  onPickIndustry: (i: PublicIndustry) => void; onPickCategory: (c: PublicCategory) => void; searchRef: React.RefObject<HTMLInputElement>;
}) {
  const [focus, setFocus] = useState(false);
  const q = query.trim().toLowerCase();
  const hits = useMemo<Hit[]>(() => {
    if (q.length < 2) return [];
    const out: Hit[] = [];
    for (const i of shelf.industries) if (i.name.toLowerCase().includes(q)) out.push({ kind: "industry", i, label: i.name, sub: "Industry" });
    for (const c of shelf.categories) if (c.name.toLowerCase().includes(q)) out.push({ kind: "category", c, label: c.name, sub: "Category" });
    const prods = shelf.products.filter(p => `${p.name} ${p.brand ?? ""} ${p.category}`.toLowerCase().includes(q)).slice(0, 5);
    for (const p of prods) out.push({ kind: "product", p, label: p.name, sub: [p.brand, shelf.catName(p)].filter(Boolean).join(" · ") });
    return out.slice(0, 8);
  }, [q, shelf]);
  const pick = (h: Hit) => {
    setFocus(false);
    if (h.kind === "product") shelf.open(h.p);
    else if (h.kind === "industry") onPickIndustry(h.i);
    else onPickCategory(h.c);
  };
  return (
    <section className="mk-hero" id="top">
      <div className="mk-aurora" aria-hidden="true"><i /><i /><i /></div>
      <div className="mk-wrap mk-hero-grid">
        <div className="mk-copy">
          <h1>Discover Everything. <span>Trade Everywhere.</span></h1>
          <Rotator items={shelf.industries} />
          <div className="mk-searchbox">
            <form role="search" onSubmit={e => { e.preventDefault(); setFocus(false); onSubmit(); }}>
              <Search size={20} />
              <input ref={searchRef} type="search" value={query} onChange={e => { setQuery(e.target.value); setFocus(true); }} onFocus={() => setFocus(true)} onBlur={() => window.setTimeout(() => setFocus(false), 150)}
                placeholder="What are you looking for?" aria-label="Search products, categories or brands" autoComplete="off" />
              {query && <button type="button" className="mk-clear" aria-label="Clear search" onClick={() => { setQuery(""); searchRef.current?.focus(); }}><X size={16} /></button>}
              <button className="mk-go" aria-label="Search"><ArrowRight size={19} /></button>
            </form>
            {focus && q.length >= 2 && (
              <ul className="mk-suggest" role="listbox">
                {hits.length === 0 && <li className="none">Nothing matches “{query.trim()}”.</li>}
                {hits.map((h, k) => (
                  <li key={k}><button type="button" onMouseDown={e => e.preventDefault()} onClick={() => pick(h)}>
                    <span className="ic">{h.kind === "industry" ? <IconFor name={h.i.icon} size={16} /> : h.kind === "category" ? <Layers size={16} /> : <Package size={16} />}</span>
                    <span className="tx"><b>{h.label}</b><small>{h.sub}</small></span><ChevronRight size={15} />
                  </button></li>
                ))}
              </ul>
            )}
          </div>
          <div className={`mk-switch ${shelf.mode}`} role="group" aria-label="I am shopping as">
            <i className="thumb" aria-hidden="true" />
            <button aria-pressed={shelf.mode === "individual"} onClick={() => onMode("individual")}><User size={18} />Individual</button>
            <button aria-pressed={shelf.mode === "business"} onClick={() => onMode("business")}><Briefcase size={18} />Business</button>
          </div>
        </div>
        <Orbit items={shelf.industries} />
      </div>
      <Marquee items={shelf.industries} onPick={onPickIndustry} />
    </section>
  );
}

/* --------------------------------------------------------------- industries */

export function IndustryGrid({ items, onPick }: { items: { ind: PublicIndustry; count: number; note?: string }[]; onPick: (i: PublicIndustry) => void }) {
  if (items.length === 0) return null;
  return (
    <Reveal className="mk-block" as="section">
      <div className="mk-wrap" id="industries">
        <div className="mk-inds">
          {items.map(({ ind, count, note }, k) => (
            <button key={ind.id} className="mk-ind" style={{ ...tone(ind.name), "--k": k } as CSSProperties} onClick={() => onPick(ind)} title={ind.description ?? ind.name}>
              <span className="wm" aria-hidden="true"><IconFor name={ind.icon} size={84} /></span>
              <span className="ic"><IconFor name={ind.icon} size={22} /></span>
              <b>{ind.name}</b>
              {count > 0
                ? <small className="n" title={`${count} ${count === 1 ? "product" : "products"}`}><Package size={12} />{count}</small>
                : note
                  ? <small className="n alt" title={note}>{note.startsWith("Wholesale") ? <Briefcase size={12} /> : <User size={12} />}</small>
                  : <small className="n alt" title="Coming soon"><Clock size={12} /></small>}
            </button>
          ))}
        </div>
      </div>
    </Reveal>
  );
}

/* ------------------------------------------------------------------- cards */

/** A scalloped seal with a check: the mark for a supplier Ashawa Online has checked. */
export function VerifiedSeal({ size = 20, tone = "blue" }: { size?: number; tone?: "blue" | "light" }) {
  return (
    <svg className="vseal" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs><linearGradient id="vseal-g" x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#3b8bff" /><stop offset="1" stopColor="#1246c9" /></linearGradient></defs>
      <path d="M12 1.6l2.3 1.9 3-.2 1 2.8 2.6 1.6-.8 2.9 1.2 2.8-2.1 2.2-.3 3-3 .8-1.9 2.4-2.8-1.2-2.8 1.2-1.9-2.4-3-.8-.3-3L1.6 12.4l1.2-2.8-.8-2.9 2.6-1.6 1-2.8 3 .2z" fill={tone === "light" ? "#fff" : "url(#vseal-g)"} />
      <path d="M7.6 12.3l3 3 5.9-6.2" fill="none" stroke={tone === "light" ? "#1246c9" : "#fff"} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function MiniCard({ p, shelf }: { p: PublicProduct; shelf: Shelf }) {
  const ind = shelf.indOf(p);
  const added = shelf.inRequest(p.id);
  const wished = shelf.wished(p.id);
  const fashion = shelf.isFashion(p);
  const { now, was } = priceOf(p);
  const off = now !== null && was !== null ? Math.round((1 - now / was) * 100) : 0;
  const style = tone(ind?.name ?? shelf.catName(p));
  const glow = (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  return (
    <article className={`mk-card${added ? " in-bag" : ""}`} style={style} onPointerMove={glow}>
      <i className="mk-glow" aria-hidden="true" />
      <div className="mk-mwrap">
        <button className="mk-media" onClick={() => shelf.open(p)} aria-label={`Details: ${p.name}`}>
          {p.image_url ? <img src={p.image_url} alt="" loading="lazy" decoding="async" width={400} height={400} /> : <span className="ph"><IconFor name={ind?.icon} size={34} /></span>}
        </button>
        <div className="mk-tags">
          <Stock p={p} />
          {off > 0 && <span className="mk-off" title={`${off}% off`}>-{off}%</span>}
        </div>
        <button className={`mk-heart${wished ? " on" : ""}`} aria-pressed={wished} aria-label={wished ? "Remove from wishlist" : "Save to wishlist"} onClick={() => shelf.toggleWish(p.id)}><Heart size={16} /></button>
        <button className="mk-peek" aria-label={`Quick look: ${p.name}`} title="Quick look" onClick={() => shelf.open(p)}><Eye size={17} /></button>
      </div>
      <div className="mk-info">
        <small className="mk-cat"><IconFor name={ind?.icon} size={12} />{shelf.catName(p)}</small>
        <h3><button onClick={() => shelf.open(p)}>{p.name}</button></h3>
        <StarLine id={p.id} shelf={shelf} />
        <div className="mk-row">
          <Price p={p} mode={shelf.mode} from={hasSizePrices(shelf.variantsOf?.(p.id))} />
          {fashion
            ? <button className="mk-add" aria-label={`View ${p.name}`} title="View" onClick={() => shelf.open(p)}><ArrowRight size={18} /></button>
            : <button className={`mk-add${added ? " done" : ""}`} aria-label={added ? "Added to request" : `Add ${p.name} to request`} title={added ? "Added" : "Add to request"}
                onClick={e => { if (!added) flyToBag(e.currentTarget); shelf.addToRequest(p); }}>{added ? <Check size={18} /> : <Plus size={18} />}</button>}
        </div>
      </div>
    </article>
  );
}


/** The clean marketplace card: big photo, short name, price, minimum order. The whole card opens the product. */
export function CleanCard({ p, shelf, mode }: { p: PublicProduct; shelf: Shelf; mode?: Mode }) {
  const m = mode ?? shelf.mode;
  const wished = shelf.wished(p.id);
  const { now, was } = priceOf(p);
  const off = m === "individual" && now !== null && was !== null ? Math.round((1 - now / was) * 100) : 0;
  const moq = Number(p.min_order_quantity);
  const isNew = !!p.created_at && Date.now() - new Date(p.created_at).getTime() < 30 * 864e5;
  const added = shelf.inRequest(p.id);
  const fashion = shelf.isFashion(p);
  const lang = useLang(); // the button says "Add to request" in English, Somali (Ku dar codsiga) and Amharic (ወደ ጥያቄ ጨምር)
  return (
    <article className="tl-card">
      <div className="media">
        {p.image_url ? <img src={p.image_url} alt="" loading="lazy" /> : <span className="ph"><IconFor name={shelf.indOf(p)?.icon} size={34} /></span>}
        {off > 0 && <span className="off">-{off}%</span>}
        {shelf.soon?.(p.id) && <span className="mk-soon-tag">Ends soon</span>}
        {off === 0 && shelf.tagOf?.(p.id) && <span className="mk-tag">{shelf.tagOf(p.id)}</span>}
        {off === 0 && !shelf.tagOf?.(p.id) && isNew && <span className="new">New</span>}
        {p.stock_status === "out" && <span className="out">Sold out</span>}
      </div>
      <div className="info">
        <div className="meta"><span className="cat">{shelf.catName(p)}</span><RatingBadge id={p.id} shelf={shelf} /></div>
        <h3>{p.name}</h3>
        <div className="pbar">
          {m === "individual" && now !== null
            ? <p className="price"><b className={off > 0 ? "deal" : undefined}>{money(now)}</b><span className="u">per {p.unit}</span>{was !== null && <s>{money(was)}</s>}</p>
            : <p className="price ask">Ask for price</p>}
        </div>
        {(m === "business" && moq > 1) || p.package_size
          ? <p className={`moq${m === "business" && moq > 1 ? " biz" : ""}`}>{m === "business" && moq > 1 ? `Min. order ${moq} ${p.unit}` : p.package_size}</p> : null}
        {!fashion && p.stock_status !== "out" && <button className={`shop${added ? " done" : ""}`} aria-label={added ? `${p.name} is in your request` : `Add ${p.name} to request`}
          onClick={e => { if (!added) flyToBag(e.currentTarget); shelf.addToRequest(p); }}>{added ? <><Check size={14} /><span className="t"> Added</span></> : <><ShoppingBag size={14} /><span className="t"> {lang === "so" ? "Ku dar codsiga" : lang === "am" ? "ወደ ጥያቄ ጨምር" : "Add to request"}</span></>}</button>}
      </div>
      <button className="cover" aria-label={`Details: ${p.name}`} onClick={() => shelf.open(p)} />
      <button className={`heart${wished ? " on" : ""}`} aria-pressed={wished} aria-label={wished ? "Remove from wishlist" : "Save to wishlist"} onClick={() => shelf.toggleWish(p.id)}><Heart size={16} /></button>
    </article>
  );
}

/* ------------------------------------------------------ the big shop: departments + one grid */

type SortKey = "new" | "az" | "low" | "high";
const PAGE = 20;

export function MarketShop({ shelf, onMode, industries, categories, counts, industry, category, setIndustry, setCategory, search, setSearch, items, emptyText, loading = false }: {
  loading?: boolean;
  shelf: Shelf; onMode: (m: Mode) => void; industries: PublicIndustry[]; categories: PublicCategory[]; counts: Map<string, number>;
  industry: string; category: string; setIndustry: (id: string) => void; setCategory: (id: string) => void;
  search: string; setSearch: (s: string) => void; items: PublicProduct[]; emptyText: string;
}) {
  const [sort, setSort] = useState<SortKey>("new");
  const [limit, setLimit] = useState(PAGE);
  const [deptOpen, setDeptOpen] = useState(false);
  useEffect(() => setLimit(PAGE), [industry, category, search, sort, shelf.mode]);
  const indCount = (id: string) => categories.filter(c => c.industry_id === id).reduce((n, c) => n + (counts.get(c.id) ?? 0), 0);
  const total = industries.reduce((n, i) => n + indCount(i.id), 0);
  const sorted = useMemo(() => {
    const a = [...items];
    if (sort === "az") a.sort((x, y) => x.name.localeCompare(y.name));
    else if (sort === "low" || sort === "high") {
      a.sort((x, y) => ((priceOf(x).now ?? Infinity) - (priceOf(y).now ?? Infinity)) * (sort === "low" ? 1 : -1));
    }
    return a;
  }, [items, sort]);
  const activeInd = industries.find(i => i.id === industry);
  const activeCat = categories.find(c => c.id === category);
  const choose = (i: string, c = "all") => { setIndustry(i); setCategory(c); setDeptOpen(false); };
  return (
    <section className="mk-shop" id="public-products" aria-label="All products"><div className="mk-wrap"><div className="tl-sh"><div><h2>All products</h2><small>Browse by department</small></div></div></div>
      <div className="mk-wrap mk-shop-in">
        <aside className={`mk-dept${deptOpen ? " open" : ""}`} aria-label="Departments">
          <button className="mk-dept-head" aria-expanded={deptOpen} onClick={() => setDeptOpen(o => !o)}>
            <span><SlidersHorizontal size={18} /></span><b>{activeCat?.name ?? activeInd?.name ?? "All"}</b><ChevronDown size={18} />
          </button>
          <div className="mk-dept-list">
            <button className={`mk-dept-row${industry === "all" ? " on" : ""}`} aria-pressed={industry === "all"} onClick={() => choose("all")}>
              <span className="ic"><Store size={18} /></span><b>All</b><em>{loading ? "" : total}</em>
            </button>
            {industries.map(i => {
              const on = industry === i.id;
              const cs = categories.filter(c => c.industry_id === i.id && (counts.get(c.id) ?? 0) > 0);
              return (
                <div key={i.id} className={`mk-dept-grp${on ? " open" : ""}`} style={tone(i.name)}>
                  <button className={`mk-dept-row${on && category === "all" ? " on" : ""}`} aria-pressed={on && category === "all"} onClick={() => choose(i.id)}>
                    <span className="ic"><IconFor name={i.icon} size={18} /></span><b>{i.name}</b><em>{indCount(i.id)}</em>
                  </button>
                  {on && cs.length > 1 && (
                    <div className="mk-dept-sub">
                      {cs.map(c => <button key={c.id} className={category === c.id ? "on" : ""} aria-pressed={category === c.id} onClick={() => choose(i.id, category === c.id ? "all" : c.id)}>{c.name}<em>{counts.get(c.id)}</em></button>)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </aside>

        <div className="mk-shop-main">
          <div className="mk-shop-bar">
            {search && <button type="button" className="mk-search-chip" onClick={() => setSearch("")} aria-label={`Clear search for ${search}`}><Search size={15} />Results for “{search}”<X size={14} /></button>}
            <label className="mk-sort" title="Sort"><ArrowUpDown size={17} />
              <select value={sort} onChange={e => setSort(e.target.value as SortKey)} aria-label="Sort products">
                <option value="new">Newest</option><option value="az">A – Z</option>
                {shelf.mode === "individual" && <><option value="low">Price: low to high</option><option value="high">Price: high to low</option></>}
              </select>
            </label>
            <div className={`mk-switch mk-shop-mode ${shelf.mode}`} role="group" aria-label="I am buying as">
              <i className="thumb" aria-hidden="true" />
              <button aria-pressed={shelf.mode === "individual"} aria-label="Individual" title="Individual" onClick={() => onMode("individual")}><User size={17} /></button>
              <button aria-pressed={shelf.mode === "business"} aria-label="Business" title="Business" onClick={() => onMode("business")}><Briefcase size={17} /></button>
            </div>
          </div>
          <div className="mk-shop-now" aria-live="polite">
            <span className="n"><Package size={16} />{loading ? "…" : items.length}</span>
            {activeInd && <button className="chip" onClick={() => choose("all")}><IconFor name={activeInd.icon} size={14} />{activeInd.name}<X size={13} /></button>}
            {activeCat && <button className="chip" onClick={() => choose(industry)}>{activeCat.name}<X size={13} /></button>}
            {search && <button className="chip" onClick={() => setSearch("")}><Search size={13} />{search}<X size={13} /></button>}
          </div>
          {sorted.length === 0 && loading ? <div className="mk-grid mk-shop-grid mk-skel" aria-busy="true" aria-label="Loading products">{Array.from({ length: 8 }, (_, i) => <div key={i} className="mk-skel-card"><i /><b /><b /></div>)}</div> : sorted.length === 0 ? <p className="mk-empty">{emptyText}</p> : (
            <>
              <div className="mk-grid mk-shop-grid">{sorted.slice(0, limit).map(p => <CleanCard key={p.id} p={p} shelf={shelf} />)}</div>
              {sorted.length > limit && <button className="mk-similar" onClick={() => setLimit(l => l + PAGE)}><Plus size={18} /><b>{sorted.length - limit}</b></button>}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------ featured by industry */

/** Swipeable row of cards; arrows appear on wide screens. */
function Rail({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ l: true, r: false });
  const upd = () => {
    const el = ref.current; if (!el) return;
    setEdge({ l: el.scrollLeft < 4, r: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  };
  useEffect(() => { upd(); const el = ref.current; if (!el) return; const ro = new ResizeObserver(upd); ro.observe(el); return () => ro.disconnect(); }, []);
  const go = (d: number) => ref.current?.scrollBy({ left: d * (ref.current.clientWidth * 0.8), behavior: "smooth" });
  return (
    <div className="mk-railwrap">
      <div className="mk-rail" ref={ref} onScroll={upd}>{children}</div>
      {!edge.l && <button className="mk-rarrow l" aria-label="Previous" onClick={() => go(-1)}><ChevronRight size={20} style={{ transform: "scaleX(-1)" }} /></button>}
      {!edge.r && <button className="mk-rarrow r" aria-label="Next" onClick={() => go(1)}><ChevronRight size={20} /></button>}
    </div>
  );
}

export function Featured({ shelf, onViewAll, status, emptyText }: { shelf: Shelf; onViewAll: (i: PublicIndustry) => void; status: string; emptyText: string }) {
  const sections = useMemo(() => shelf.industries
    .map(ind => ({ ind, items: shelf.products.filter(p => shelf.indOf(p)?.id === ind.id).slice(0, 10), total: shelf.products.filter(p => shelf.indOf(p)?.id === ind.id).length }))
    .filter(s => s.items.length > 0), [shelf]);
  if (sections.length === 0) {
    return (
      <section className="mk-block"><div className="mk-wrap"><div className="mk-empty" role="status" aria-label={status === "loading" ? "Loading products" : emptyText}><Package size={34} /></div></div></section>
    );
  }
  return (
    <>
      {sections.map(({ ind, items, total }) => (
        <Reveal className="mk-block" as="section" key={ind.id}>
          <div className="mk-wrap" id={`ind-${ind.id}`}>
            <div className="mk-head" style={tone(ind.name)}>
              <h2><span className="ic"><IconFor name={ind.icon} size={17} /></span>{ind.name}</h2>
              <button className="mk-all" aria-label={`View all ${ind.name}`} title="View all" onClick={() => onViewAll(ind)}>{total > items.length && <b>{total}</b>}<ArrowRight size={16} /></button>
            </div>
            <Rail>{items.map(p => <MiniCard key={p.id} p={p} shelf={shelf} />)}</Rail>
          </div>
        </Reveal>
      ))}
    </>
  );
}

/* ------------------------------------------------------------- suppliers */
/** Real businesses from the suppliers directory (Admin → Suppliers). Hidden when there are none. */
export function Suppliers({ items, industries, catNames, onOpen }: { items: PublicSupplier[]; industries: PublicIndustry[]; catNames: (id: string) => string[]; onOpen: (s: PublicSupplier) => void }) {
  if (items.length === 0) return null;
  return (
    <Reveal className="mk-block" as="section">
      <div className="mk-wrap" id="suppliers">
        <div className="mk-head"><h2><span className="ic"><Building2 size={17} /></span><span className="sr-only">Suppliers</span></h2></div>
        <div className="mk-sups">
          {items.slice(0, 8).map(s => {
            const ind = industries.find(i => i.id === s.industry_id);
            const cats = catNames(s.id);
            return (
              <article className="mk-sup" key={s.id}>
                <span className="ic"><IconFor name={ind?.icon} size={18} /></span>
                <div>
                  <h3>{s.name}</h3>
                  <small>{ind?.name}{s.location && <> · <MapPin size={12} /> {s.location}</>}</small>
                  {cats.length > 0 && <p className="tags">{cats.slice(0, 3).map(n => <span key={n}>{n}</span>)}{cats.length > 3 && <span>+{cats.length - 3}</span>}</p>}
                </div>
                <button className="go" aria-label={`View ${s.name}`} title="View Business" onClick={() => onOpen(s)}><ArrowRight size={16} /></button>
              </article>
            );
          })}
        </div>
      </div>
    </Reveal>
  );
}

export function SupplierDialog({ s, industries, cats, promos = [], onClose }: { s: PublicSupplier; industries: PublicIndustry[]; cats: string[]; promos?: string[]; onClose: () => void }) {
  useLock(true, onClose);
  const ind = industries.find(i => i.id === s.industry_id);
  return (
    <div className="mk-layer" role="dialog" aria-modal="true" aria-label={s.name}>
      <button className="mk-scrim" aria-label="Close" onClick={onClose} />
      <div className="mk-dialog mk-sdlg">
        <button className="mk-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
        <div className="mk-dbody">
          <span className="ic big"><IconFor name={ind?.icon} size={24} /></span>
          <small className="mk-cat">{ind?.name}</small>
          <h3>{s.name}</h3>
          {s.location && <p className="mk-brand"><MapPin size={13} /> {s.location}</p>}
          {s.about && <p className="mk-desc">{s.about}</p>}
          {promos.length > 0 && <p className="mk-promos-chips" aria-label="Promotions">{promos.map(n => <span key={n}>{n}</span>)}</p>}
          {cats.length > 0 && <p className="tags">{cats.map(n => <span key={n}>{n}</span>)}</p>}
          <ContactIcons message={`Hello Ashawa Online, I would like to connect with ${s.name}.`} />
        </div>
      </div>
    </div>
  );
}

/* --------------------------------------------------------- mixed discovery */

export function Popular({ shelf }: { shelf: Shelf }) {
  const [chip, setChip] = useState("all");
  const [more, setMore] = useState(1);
  const ranked = useMemo(() => {
    const rank = new Map(shelf.bestIds.map((id, i) => [id, i]));
    const best = shelf.products.filter(p => rank.has(p.id)).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
    const rest = shelf.products.filter(p => !rank.has(p.id)).sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
    return { list: [...best, ...rest], hasBest: best.length > 0 };
  }, [shelf.products, shelf.bestIds]);
  const chips = useMemo(() => shelf.industries.filter(i => ranked.list.some(p => shelf.indOf(p)?.id === i.id)), [shelf, ranked.list]);
  const active = chips.some(i => i.id === chip) ? chip : "all";
  const list = ranked.list.filter(p => active === "all" || shelf.indOf(p)?.id === active);
  const shown = list.slice(0, 8 * more);
  if (ranked.list.length === 0) return null;
  return (
    <Reveal className="mk-block" as="section">
      <div className="mk-wrap" id="best-sellers">
        <div className="mk-head"><h2 style={tone("Popular")}><span className="ic">{ranked.hasBest ? <Flame size={17} /> : <Sparkles size={17} />}</span><span className="sr-only">{ranked.hasBest ? "Popular products" : "Latest products"}</span></h2></div>
        {chips.length > 1 && (
          <div className="mk-chips" role="group" aria-label="Filter by industry">
            <button className={active === "all" ? "on" : ""} aria-pressed={active === "all"} onClick={() => { setChip("all"); setMore(1); }}>All</button>
            {chips.map(i => <button key={i.id} className={active === i.id ? "on" : ""} aria-pressed={active === i.id} onClick={() => { setChip(i.id); setMore(1); }}><IconFor name={i.icon} size={14} />{i.name}</button>)}
          </div>
        )}
        <div className="mk-grid" key={active}>{shown.map(p => <MiniCard key={p.id} p={p} shelf={shelf} />)}</div>
        {shown.length < list.length && <div className="mk-similar"><button aria-label="Show more" title="Show more" onClick={() => setMore(m => m + 1)}><Plus size={18} /></button></div>}
      </div>
    </Reveal>
  );
}

/* ------------------------------------------------------------------ dialogs */

function useLock(on: boolean, close: () => void) {
  useEffect(() => {
    if (!on) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", k);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", k); };
  }, [on, close]);
}

export function ProductDialog({ p, shelf, onClose, onStore }: { p: PublicProduct; shelf: Shelf; onClose: () => void; onStore: (p: PublicProduct) => void }) {
  const [leaving, setLeaving] = useState(false);
  const dlg = useRef<HTMLDivElement>(null);
  // Slide out to the right, then really close.
  const closeSoon = () => { if (leaving) return; setLeaving(true); window.setTimeout(onClose, matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 230); };
  useLock(true, closeSoon);
  // Swipe the panel to the right (from its top bar or left edge) to close it.
  const drag = useRef<{ x: number; y: number; dx: number; on: boolean } | null>(null);
  const dStart = (e: React.TouchEvent) => {
    const t = e.touches[0], r = dlg.current?.getBoundingClientRect(); if (!r) return;
    const inHead = !!(e.target as HTMLElement).closest(".mk-dhead");
    drag.current = (inHead || t.clientX - r.left < 28) ? { x: t.clientX, y: t.clientY, dx: 0, on: false } : null;
  };
  const dMove = (e: React.TouchEvent) => {
    const d = drag.current; if (!d || !dlg.current) return;
    const t = e.touches[0], dx = t.clientX - d.x, dy = t.clientY - d.y;
    if (!d.on) { if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) d.on = true; else return; }
    d.dx = Math.max(0, dx);
    dlg.current.style.animation = "none"; dlg.current.style.transition = "none"; dlg.current.style.transform = `translateX(${d.dx}px)`;
  };
  const dEnd = () => {
    const d = drag.current; drag.current = null; const el = dlg.current; if (!d || !d.on || !el) return;
    el.style.transition = "transform .2s ease";
    if (d.dx > 90) { el.style.transform = "translateX(100%)"; window.setTimeout(onClose, 190); } else el.style.transform = "";
  };
  useEffect(() => { track("product_view", { ref: p.id }); }, [p.id]);
  const ind = shelf.indOf(p);
  const wished = shelf.wished(p.id);
  const added = shelf.inRequest(p.id);
  const fashion = shelf.isFashion(p);
  const photos = useProductImages(p);
  const sup = shelf.supplierOf?.(p);
  const moq = Math.max(1, Number(p.min_order_quantity) || 1);
  const startQty = shelf.mode === "business" ? moq : 1;
  const [qty, setQty] = useState(startQty);
  const vr = shelf.variantsOf?.(p.id);
  const [size, setSize] = useState("");
  const [color, setColor] = useState("");
  const [tried, setTried] = useState(false);
  const varRef = useRef<HTMLDivElement>(null);
  // One choice only means nothing to decide: it is picked already.
  useEffect(() => { setSize(vr?.sizes.length === 1 ? vr.sizes[0] : ""); setColor(vr?.colors.length === 1 ? vr.colors[0].label : ""); setTried(false); }, [p.id, vr]);
  // Once a size is chosen, everything below uses that size's own price.
  const ps = sizeProduct(p, vr, size);
  const priced = hasSizePrices(vr);
  const needSize = !!vr?.sizes.length && !size, needColor = !!vr?.colors.length && !color;
  const needText = needColor && needSize ? "Choose colour and size" : needColor ? "Choose a colour" : "Choose a size";
  const [tab, setTab] = useState<"details" | "supplier">("details");
  const [rateOpen, setRateOpen] = useState(false);
  useEffect(() => { setTab("details"); setRateOpen(false); }, [p.id]);
  const { tiers } = useOfferExtras();
  const myTiers = shelf.mode === "individual" && !priced ? tiersOf(p.id, tiers) : [];
  const out = p.stock_status === "out";
  const more = shelf.products.filter(x => x.id !== p.id && x.category_id && x.category_id === p.category_id).slice(0, 8);
  const stockText = p.stock_status === "in" ? "In stock" : p.stock_status === "low" ? "Few left" : out ? "Out of stock" : "";
  return (
    <div className={`mk-layer mk-pd${leaving ? " leaving" : ""}`} role="dialog" aria-modal="true" aria-label={p.name}>
      <button className="mk-scrim" aria-label="Close" onClick={closeSoon} />
      <div className="mk-dialog mk-pd-d" ref={dlg} onTouchStart={dStart} onTouchMove={dMove} onTouchEnd={dEnd} onTouchCancel={dEnd}>
        <div className="mk-dhead">
          <button className="mk-dclose" aria-label="Close" onClick={closeSoon}><X size={20} /></button>
          <span>{shelf.catName(p)}</span>
          <button className={`mk-dheart${wished ? " on" : ""}`} aria-pressed={wished} aria-label={wished ? "Remove from wishlist" : "Save to wishlist"} onClick={() => shelf.toggleWish(p.id)}><Heart size={20} /></button>
        </div>
        <div className={`mk-dmedia${photos.length > 1 ? " gal" : ""}`}><ProductGallery urls={photos} name={p.name} fallback={<span className="ph"><IconFor name={ind?.icon} size={44} /></span>} /></div>
        <div className="mk-dbody">
          {!fashion && (
            <div className="mk-qty" role="group" aria-label="Quantity">
              <span>Quantity{shelf.mode === "business" && moq > 1 ? ` · minimum ${moq} ${p.unit}` : ` (${p.unit})`}</span>
              <div><button type="button" aria-label="Less" disabled={out || qty <= startQty} onClick={() => setQty(q => Math.max(startQty, q - 1))}>−</button>
                <input type="number" min={startQty} value={qty} disabled={out} aria-label="Quantity" onChange={e => setQty(Math.max(startQty, Number(e.target.value) || startQty))} />
                <button type="button" aria-label="More" disabled={out} onClick={() => setQty(q => q + 1)}>+</button></div>
            </div>
          )}
          {vr && (vr.colors.length > 0 || vr.sizes.length > 0) && (
            <div className={`mk-var${tried ? " tried" : ""}`} ref={varRef}>
              {vr.colors.length > 0 && (
                <div className={`mk-var-row${needColor ? " miss" : ""}`} role="radiogroup" aria-label="Colour">
                  <p>Colour: <b>{color || "Choose one"}</b></p>
                  <div className="mk-sw">{vr.colors.map(c => (
                    <button key={c.label} type="button" role="radio" aria-checked={color === c.label} aria-label={c.label} title={c.label} className={color === c.label ? "on" : ""} onClick={() => { setColor(c.label); setTried(false); }}><i style={{ background: c.hex }} /><span>{c.label}</span></button>))}
                  </div>
                </div>)}
              {vr.sizes.length > 0 && (
                <div className={`mk-var-row${needSize ? " miss" : ""}`} role="radiogroup" aria-label="Size">
                  <p>Size: <b>{size || "Choose one"}</b></p>
                  <div className="mk-sz">{vr.sizes.map(z => (
                    <button key={z} type="button" role="radio" aria-checked={size === z} className={size === z ? "on" : ""} onClick={() => { setSize(z); setTried(false); }}><span>{z}</span>{vr.prices?.[z.toLowerCase()] && <small>{money(vr.prices[z.toLowerCase()]!.sale && vr.prices[z.toLowerCase()]!.sale! < vr.prices[z.toLowerCase()]!.price ? vr.prices[z.toLowerCase()]!.sale! : vr.prices[z.toLowerCase()]!.price)}</small>}</button>))}
                  </div>
                </div>)}
              <div className={`mk-pick${needColor || needSize ? "" : " ok"}`} aria-live="polite">
                {needColor || needSize ? needText : <>Your choice: {[color, size && `Size ${size}`].filter(Boolean).join(" · ")}{stockText ? ` · ${stockText}` : ""}</>}
              </div>
            </div>)}
          {stockText && <div className="mk-stockrow"><Stock p={p} /><b className={`mk-stock-t ${p.stock_status}`}>{stockText}</b></div>}
          <div className="mk-titlerow"><h3>{p.name}</h3></div>
          <div className="mk-ratebar"><StarLine id={p.id} shelf={shelf} />{shelf.rate && <button type="button" className="mk-ratelink" aria-expanded={rateOpen} onClick={() => setRateOpen(v => !v)}>{rateOpen ? "Close" : "Rate it"}</button>}</div>
          {rateOpen && <RateBox key={p.id} p={p} shelf={shelf} />}
          {p.brand && <p className="mk-brand">Brand: <b>{p.brand}</b></p>}
          {(() => { const { now, was } = priceOf(ps); return shelf.mode === "individual" && now !== null && was !== null ? <p className="mk-save"><s>{money(was)}</s><b>-{Math.round((1 - now / was) * 100)}%</b> You save {money(was - now)}</p> : null; })()}
          <div className="mk-row"><Price p={ps} mode={shelf.mode} from={priced && !size} />{shelf.mode === "individual" && <small className="mk-per">per {p.unit}</small>}</div>
          {myTiers.length > 0 && baseUnit(p) > 0 && (
            <div className="mk-tiers" role="group" aria-label="Buy more, save more">
              <b>Buy more, save more</b>
              {[{ min_qty: 1, unit_price: baseUnit(p), label: null as string | null }, ...myTiers].map((t, i, arr) => {
                const next = arr[i + 1]; const on = unitAt(p, qty, tiers) === Math.min(baseUnit(p), t.unit_price) && qty >= t.min_qty && (!next || qty < next.min_qty);
                return <button type="button" key={t.min_qty} className={on ? "on" : ""} onClick={() => setQty(Math.max(startQty, t.min_qty))}>
                  <span>{t.label ? `${t.label} · ` : ""}{next ? `${t.min_qty} to ${next.min_qty - 1}` : `${t.min_qty}+`} {p.unit}</span><span>{money(t.unit_price)}</span></button>;
              })}
            </div>)}
          <div className="mk-tabs">
            <div role="tablist" aria-label="Product information">
              <button type="button" role="tab" aria-selected={tab === "details"} className={tab === "details" ? "on" : ""} onClick={() => setTab("details")}>Details</button>
              {sup && <button type="button" role="tab" aria-selected={tab === "supplier"} className={tab === "supplier" ? "on" : ""} onClick={() => setTab("supplier")}>Supplier</button>}
            </div>
            <div role="tabpanel" className="mk-tabp">
              {(tab === "details" || !sup) && <>{p.description && <p className="mk-desc">{p.description}</p>}
                <div className="mk-facts">
                  <span><Package size={14} />{p.package_size || p.unit}</span>
                  {shelf.mode === "business" && <span title={`Minimum order ${Number(p.min_order_quantity)} ${p.unit}`}><Layers size={14} />{Number(p.min_order_quantity)}</span>}
                </div></>}
              {tab === "supplier" && sup && <div className="mk-facts"><span className="mk-vsup" title="This supplier has been checked by Ashawa Online"><i><VerifiedSeal size={18} tone="light" /></i><b>Verified supplier</b></span></div>}
            </div>
          </div>
          <nav className="mk-crumbs" aria-label="Breadcrumb"><span>Home</span>{ind && <><ChevronRight size={12} /><span>{ind.name}</span></>}<ChevronRight size={12} /><span>{shelf.catName(p)}</span></nav>
          {more.length > 0 && <div className="mk-similar"><h4>More from this category</h4><div>{more.map(x => (
            <button key={x.id} onClick={() => shelf.open(x)}><span>{x.image_url ? <img src={x.image_url} alt="" loading="lazy" /> : <IconFor name={shelf.indOf(x)?.icon} size={22} />}</span><b>{x.name}</b></button>))}</div></div>}
        </div>
        <div className="mk-dfoot">
          <div className="mk-dact">
            {fashion
              ? <button className="mk-primary" aria-label="Open in store" title="Open in store" onClick={() => onStore(p)}><Store size={20} /><ArrowRight size={18} /></button>
              : <>
                  {shelf.canBuyNow?.(p) && !out && <button type="button" className={`mk-primary wide${needSize || needColor ? " need" : ""}`} onClick={() => { if (needSize || needColor) { setTried(true); varRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); return; } shelf.buyNow?.(p, qty, { size: size || undefined, color: color || undefined }); }}>{needSize || needColor ? needText : <><Lock size={18} /> Buy now</>}</button>}
                  {shelf.canBuyNow?.(p) && !out
                    ? <button type="button" className="mk-addic" aria-label={added ? "Added to request" : "Add to request"} title="Add to request" onClick={() => { if (!added && (needSize || needColor)) { setTried(true); varRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); return; } shelf.addToRequest(p, qty, { size: size || undefined, color: color || undefined }); if (!added) onClose(); }}>{added ? <Check size={20} /> : <Plus size={20} />}</button>
                    : <button className={`mk-primary wide${!added && (needSize || needColor) ? " need" : ""}`} disabled={out} aria-label={out ? "Out of stock" : added ? "Added to request" : "Add to request"} onClick={() => { if (!added && (needSize || needColor)) { setTried(true); varRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); return; } shelf.addToRequest(p, qty, { size: size || undefined, color: color || undefined }); if (!added) onClose(); }}>{out ? "Out of stock" : added ? <><Check size={20} /> Added</> : needColor || needSize ? needText : <><Plus size={20} /> Add to request</>}</button>}
                </>}
          </div>
          <ProductContact p={p} qty={qty} showPrice={shelf.mode === "individual"} />
        </div>
      </div>
    </div>
  );
}

export function WishlistDrawer({ items, shelf, onClose }: { items: PublicProduct[]; shelf: Shelf; onClose: () => void }) {
  useLock(true, onClose);
  return (
    <div className="mk-layer side" role="dialog" aria-modal="true" aria-label="Wishlist">
      <button className="mk-scrim" aria-label="Close" onClick={onClose} />
      <aside className="mk-drawer">
        <header><h2><Heart size={18} /> Wishlist{items.length > 0 && <b className="cnt">{items.length}</b>}</h2><button className="mk-x" aria-label="Close" onClick={onClose}><X size={18} /></button></header>
        {items.length === 0
          ? <div className="mk-empty"><Heart size={34} /><b>Nothing saved yet</b><p>Tap the heart on any product to keep it here.</p><button className="btn green" onClick={onClose}>Start shopping</button></div>
          : <ul className="wl-list">{items.map(p => {
              const { now, was } = priceOf(p);
              const added = shelf.inRequest(p.id);
              const out = p.stock_status === "out";
              return (
                <li key={p.id}>
                  <button className="th" onClick={() => { onClose(); shelf.open(p); }} aria-label={`Details: ${p.name}`}>{p.image_url ? <img src={p.image_url} alt="" /> : <IconFor name={shelf.indOf(p)?.icon} size={22} />}</button>
                  <div className="tx"><b>{p.name}</b><Price p={p} mode={shelf.mode} from={hasSizePrices(shelf.variantsOf?.(p.id))} />{out && <small className="wl-out">Out of stock</small>}</div>
                  <div className="ac">
                    {!shelf.isFashion(p) && <button className={`wl-add${added ? " done" : ""}`} disabled={out} onClick={() => { if (!added && shelf.variantsOf?.(p.id)) onClose(); shelf.addToRequest(p); }}>{added ? <><Check size={15} /> Added</> : <><Plus size={15} /> Add</>}</button>}
                    <button className="rm" aria-label={`Remove ${p.name}`} onClick={() => shelf.toggleWish(p.id)}><Trash2 size={16} /></button>
                  </div>
                  {was !== null && now !== null && <span className="wl-off">-{Math.round((1 - now / was) * 100)}%</span>}
                </li>);
            })}</ul>}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------- how it works */

export function Steps() {
  const items = [
    { Icon: Search, t: "Find" },
    { Icon: ClipboardList, t: "Request" },
    { Icon: MessageCircle, t: "Order" },
  ];
  return (
    <Reveal className="mk-block" as="section">
      <div className="mk-wrap">
        <ol className="mk-steps" aria-label="How it works: find a product, request a price, order by chat">
          {items.map(({ Icon, t }, k) => (
            <li key={t} style={{ "--k": k } as CSSProperties}>
              <span className="bub"><Icon size={22} /></span><b>{t}</b>
              {k < items.length - 1 && <i className="line" aria-hidden="true" />}
            </li>
          ))}
        </ol>
      </div>
    </Reveal>
  );
}

/* ------------------------------------------------------------------- footer */

export function MarketFooter({ industries, onIndustry, onRequest, onAccount, signedIn }: {
  industries: PublicIndustry[]; onIndustry: (i: PublicIndustry) => void; onRequest: () => void; onAccount: () => void; signedIn: boolean;
}) {
  const go = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const c = useContact();
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 761px)").matches);
  useEffect(() => { const m = window.matchMedia("(min-width: 761px)"); const f = () => setWide(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  const { settings: site } = useSiteSettings();
  const hasFaq = (site.faq.items ?? []).some(i => i.q.trim() && i.a.trim());
  const livePages = PAGE_SLUGS.filter(p => (site.pages[p.slug]?.published && site.pages[p.slug]?.body?.trim()) || (p.slug === "faq" && hasFaq));
  const fset = site.footer;
  const fhid = fset.hidden ?? [];
  const extra = (fset.custom ?? []).map(l => ({ label: l.label.trim(), url: cleanUrl(l.url) })).filter(l => l.label && l.url);
  const maps = c.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}` : "";
  return (
    <footer className="mk-footer mk-f2" id="contact">
      <div className="mk-wrap mk-f2-in">
        <div className="mk-f2-top"><Brand /><SocialIcons socials={c.socials} /></div>
        <div className="mk-f2-secs">
          {industries.length > 0 && !fhid.includes("shop") && (
            <details className="mk-f2-sec" open={wide} key={`shop${wide}`}>
              <summary><h4>Shop</h4><ChevronDown size={18} aria-hidden="true" /></summary>
              <ul>{industries.slice(0, 6).map(i => <li key={i.id}><button onClick={() => onIndustry(i)}>{i.name}</button></li>)}</ul>
            </details>
          )}
          {!fhid.includes("marketplace") && <details className="mk-f2-sec" open={wide} key={`mkt${wide}`}>
            <summary><h4>Marketplace</h4><ChevronDown size={18} aria-hidden="true" /></summary>
            <ul>
              <li><button onClick={() => go("public-products")}>All products</button></li>
              <li><button onClick={onRequest}>Request a quote</button></li>
              <li><a href="/supplier/register">Become a supplier</a></li>
              <li><a href="/login" onClick={e => { e.preventDefault(); onAccount(); }}>{signedIn ? "Admin" : "Sign in"}</a></li>
            </ul>
          </details>}
          {extra.length > 0 && (
            <details className="mk-f2-sec" open={wide} key={`more${wide}`}>
              <summary><h4>{fset.title?.trim() || "More"}</h4><ChevronDown size={18} aria-hidden="true" /></summary>
              <ul>{extra.map(l => <li key={l.label + l.url}><a href={l.url} {...(/^https?:/i.test(l.url) ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{l.label}</a></li>)}</ul>
            </details>
          )}
          {livePages.length > 0 && !fhid.includes("info") && (
            <details className="mk-f2-sec" open={wide} key={`info${wide}`}>
              <summary><h4>Information</h4><ChevronDown size={18} aria-hidden="true" /></summary>
              <ul>{livePages.map(p => <li key={p.slug}><a href={`/p/${p.slug}`}>{site.pages[p.slug]?.title || p.label}</a></li>)}</ul>
            </details>
          )}
          <details className="mk-f2-sec mk-fcontact" open key={`ct${wide}`}>
            <summary><h4>Contact</h4><ChevronDown size={18} aria-hidden="true" /></summary>
            <ul>
              {c.phone && <li><a href={`tel:${c.phone.replace(/[^\d+]/g, "")}`}><Phone size={16} />{c.phone}</a></li>}
              {c.email && <li><a href={`mailto:${c.email}`}><Mail size={16} />{c.email}</a></li>}
              {c.address && <li>{maps ? <a href={maps} target="_blank" rel="noopener noreferrer"><MapPin size={16} />{c.address}</a> : <span><MapPin size={16} />{c.address}</span>}</li>}
              {c.hours && <li><span><Clock size={16} />{c.hours}</span></li>}
            </ul>
            <ContactIcons />
          </details>
        </div>
      </div>
      <div className="mk-wrap mk-copy">
        <small>© {new Date().getFullYear()} Ashawa Online</small>
        <button type="button" className="mk-top" onClick={() => go("top")} aria-label="Back to top"><ChevronUp size={16} />Top</button>
      </div>
    </footer>
  );
}

