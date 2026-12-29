
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { BannerPopup } from "../components/BannerPopup";
import { InstallPrompt } from "../components/InstallPrompt";
import { useOptionMap, pickText, sizeProduct, type Pick } from "../lib/options";
import { brandVars, homeOrder, scheduleState, useSiteSettings } from "../lib/siteSettings";
import { colorVars, useLiveColours } from "../lib/siteColors";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Briefcase, Check, ChevronDown, Lock, ClipboardList, Package, Percent, Plus, Search, ShoppingBag, Sparkles, Tag, Trash2, User, X, Layers } from "lucide-react";

import { ContactIcons, ContactPills, FloatingContact } from "../components/ContactActions";
import { TURNSTILE_SITE_KEY, Turnstile } from "../components/Turnstile";
import { money } from "../lib/format";
import { IconFor } from "../lib/icons";
import { useInstall } from "../lib/install";
import { useAuth } from "../lib/auth";
import { track, trackState } from "../lib/track";
import { applyCoupon } from "../lib/coupon";
import { fetchCheckoutOptions, saveCheckoutCart } from "../lib/checkout";
import { useWishlist } from "../lib/wishlist";
import { useRatings } from "../lib/ratings";
import { AnnouncementBar, BottomNav, ModeToggle, RfqBanner, RfqModal, TrackModal, TradeHeader, TradeNav, TradeRow } from "./market/Trade";
import { isVideoUrl } from "../lib/promoMedia";
import { useBannerDisplay } from "../lib/bannerDisplay";
import { BrowseCategories, LandingHero, type AdSlide, type HeroPromo, PromoBanners, TrustNewsletter, WideBanners } from "./market/Landing";
import { KIND_LABEL, offerSub, offerText, type PublicPromo } from "../lib/promo";
import { MarketFooter, MarketShop, ProductDialog, SupplierDialog, WishlistDrawer, type Shelf } from "./market/Market";
import { MODE_LOOK, lookFor, styleFor, type Look, type ShopStyle } from "../lib/theme";
import { supabase, withPhoto, type CampaignSlide, type PublicCategory, type PublicIndustry, type PublicProduct, type PublicSupplier } from "../lib/supabase";
import { Splash } from "./market/Splash";
import "./home.css";
import "./market/storefront.css";
import "./requestCard.css";
import "./market/header.css";
import "./market/banner.css";
import { unitAt, useOfferExtras } from "../lib/offers";

let payOpenCache: boolean | null = null;
import { startI18n, stopI18n } from "../lib/i18n";
import "./market/product-grid.css";
import "./market/navfooter.css";
import "./market/phone-home.css";
import "./market/colours.css";

export type Mode = "business" | "individual";
export type Line = { key: string; productId: string; qty: string; size?: string; color?: string };
type Status = "loading" | "ready" | "error" | "offline";

const MODE_KEY = "tradelink-mode";
const readMode = (): Mode => { try { return localStorage.getItem(MODE_KEY) === "individual" ? "individual" : "business"; } catch { return "business"; } };
const audienceOf = (p: PublicProduct) => p.audience ?? "both";
const allows = (p: PublicProduct, m: Mode) => audienceOf(p) === "both" || audienceOf(p) === (m === "individual" ? "b2c" : "b2b");
const defaultQty = (p: PublicProduct | undefined, m: Mode) => (m === "individual" ? "1" : String(Number(p?.min_order_quantity ?? 1)));
const catKey = (p: PublicProduct) => p.category_id ?? `name:${p.category}`;
const productLabel = (p: PublicProduct) => (p.package_size ? `${p.name} — ${p.package_size}` : p.name);
export const newKey = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : String(Math.random()));

/** Also used by the fashion storefront. `extraNotes` adds a line per product (e.g. size and colour); `lockType` hides the wholesale switch. */
export function RequestModal({ products, mode, onMode, initial, onLines, onClose, onSent, extraNotes, lockType }: {
  extraNotes?: Record<string, string>; lockType?: boolean;
  products: PublicProduct[]; mode: Mode; onMode: (m: Mode) => void; initial: Line[]; onLines: (l: Line[]) => void; onClose: () => void; onSent: () => void;
}) {
  const [type, setType] = useState<Mode>(mode);
  const [lines, setLines] = useState<Line[]>(initial.length ? initial : [{ key: newKey(), productId: "", qty: defaultQty(undefined, mode) }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quoteNumber, setQuoteNumber] = useState("");
  const [couponMsg, setCouponMsg] = useState("");
  const [token, setToken] = useState("");
  const onToken = useCallback((t: string) => setToken(t), []);
  const navigate = useNavigate();
  // Paying online appears only when the owner has switched on a payment method (bank transfer or Cash on Delivery).
  // null = still checking which ways to pay are on. Until we know, the bottom of the card is a placeholder, so it does not open big and then shrink.
  const [payOpen, setPayOpen] = useState<boolean | null>(payOpenCache);
  useEffect(() => {
    if (!supabase) { setPayOpen(false); return; }
    fetchCheckoutOptions().then(o => { payOpenCache = !!(o.bank || o.cod || o.telebirr || o.ebirr); setPayOpen(payOpenCache); }).catch(() => setPayOpen(false));
  }, []);

  // Keep the request list in sync, so products added here are still there if the window is closed.
  useEffect(() => { onLines(lines.filter(l => l.productId)); }, [lines]); // eslint-disable-line react-hooks/exhaustive-deps

  const eligible = useMemo(() => products.filter(p => allows(p, type)), [products, type]);
  const groups = useMemo(() => {
    const m = new Map<string, PublicProduct[]>();
    for (const p of eligible) m.set(p.category, [...(m.get(p.category) ?? []), p]);
    return [...m.entries()];
  }, [eligible]);
  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);

  const switchType = (t: Mode) => {
    setType(t); onMode(t);
    setLines(ls => ls.map(l => { const p = byId.get(l.productId); return p && !allows(p, t) ? { ...l, productId: "", qty: defaultQty(undefined, t) } : l; }));
  };
  const setLine = (key: string, patch: Partial<Line>) => setLines(ls => ls.map(l => (l.key === key ? { ...l, ...patch } : l)));
  const pickProduct = (key: string, id: string) => setLine(key, { productId: id, qty: defaultQty(byId.get(id), type) });
  const chosen = lines.filter(l => l.productId);
  const { tiers } = useOfferExtras();
  const opts = useOptionMap();
  // The product as priced for the size picked on this line.
  const priced = (l: Line) => { const p = byId.get(l.productId); return p ? sizeProduct(p, opts.get(l.productId), l.size) : undefined; };
  const unitOf = (l: Line, qty = 1) => { const p = priced(l); return p ? unitAt(p, qty, tiers) : 0; };
  const estimate = type === "individual" ? chosen.reduce((s, l) => s + Number(l.qty || 0) * unitOf(l, Number(l.qty || 0)), 0) : 0;
  const estimateComplete = type === "individual" && chosen.length > 0 && chosen.every(l => Number(priced(l)?.retail_price ?? 0) > 0);

  const checkingPay = payOpen === null && type === "individual" && estimateComplete;
  const canPayNow = payOpen === true && type === "individual" && estimateComplete && chosen.every(l => Number(l.qty) > 0 && !extraNotes?.[l.productId]);
  const payNow = () => {
    if (new Set(chosen.map(l => l.productId)).size !== chosen.length) { setError("A product is listed twice. Please combine the quantities."); return; }
    saveCheckoutCart(chosen.map(l => ({ product_id: l.productId, quantity: Number(l.qty), ...(l.size ? { size: l.size } : {}), ...(l.color ? { color: l.color } : {}) })));
    navigate("/checkout");
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!chosen.length) { setError("Please choose at least one product."); return; }
    if (new Set(chosen.map(l => l.productId)).size !== chosen.length) { setError("A product is listed twice. Please combine the quantities."); return; }
    if (!supabase) { setError("This website is not connected to its database yet. Please contact us by phone."); return; }
    const f = new FormData(e.currentTarget);
    const items = chosen.map(l => ({ product_id: l.productId, quantity: Number(l.qty) }));
    const fields = {
      name: String(f.get("name") ?? ""), phone: String(f.get("phone") ?? ""), email: String(f.get("email") ?? ""),
      location: String(f.get("location") ?? ""), notes: String(f.get("notes") ?? ""), website: String(f.get("website") ?? ""),
    };
    const extra = chosen.filter(l => extraNotes?.[l.productId] || l.size || l.color).map(l => `${products.find(p => p.id === l.productId)?.name}: ${[extraNotes?.[l.productId], pickText(l)].filter(Boolean).join(", ")}`).join("\n");
    if (extra) fields.notes = [fields.notes.trim(), extra].filter(Boolean).join("\n");
    if (TURNSTILE_SITE_KEY && !token) { setError("Please complete the security check."); return; }
    setBusy(true); setError("");
    let data: unknown; let failure = "";
    if (TURNSTILE_SITE_KEY) {
      const res = await supabase.functions.invoke("submit-quote", { body: { ...fields, items, customer_type: type === "individual" ? "individual" : "business", token } });
      if (res.error) {
        let msg = res.error.message;
        try { const body = await (res.error as { context?: Response }).context?.json(); if (body?.error) msg = body.error; } catch { /* keep generic message */ }
        failure = msg;
      } else if (res.data?.error) failure = String(res.data.error);
      else data = res.data?.quote_number;
    } else {
      const { data: d, error: rpcError } = await supabase.rpc("submit_request", {
        p_name: fields.name, p_phone: fields.phone, p_email: fields.email, p_location: fields.location, p_items: items,
        p_notes: fields.notes, p_website: fields.website, p_customer_type: type === "individual" ? "individual" : "business",
      });
      if (rpcError) failure = rpcError.message; else data = d;
    }
    if (!failure) setCouponMsg(await applyCoupon(String(data ?? ""), fields.phone, String(f.get("coupon") ?? "")));
    setBusy(false);
    if (failure) { setError(failure); return; }
    setQuoteNumber(String(data ?? ""));
    onSent();
  };

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal quote-modal rq" role="dialog" aria-modal="true" aria-label="Request a price">
        <button className="modal-x" aria-label="Close" onClick={onClose}><X /></button>
        {quoteNumber ? (
          <div className="success-state">
            <Check size={48} /><h2>Request received</h2>
            <p>Thank you. Your reference is <b>{quoteNumber}</b>. The Ashawa Online team will contact you shortly.</p>
            {couponMsg && <p role="status"><b>{couponMsg}</b></p>}
            <ContactPills title="Want a faster reply? Message us with your reference" message={`Hello Ashawa Online, my request reference is ${quoteNumber}.`} />
            <button className="btn green" onClick={onClose}>Close</button>
          </div>
        ) : (
          <>
            <header className="rq-head">
              <span className="rq-ic"><ShoppingBag size={22} /></span>
              <div><h2>Your order</h2><p>{chosen.length ? `${chosen.length} ${chosen.length === 1 ? "item" : "items"}` : "Add a product to begin"}</p></div>
            </header>
            {!lockType && <div className="seg" role="group" aria-label="I am buying as">
              <button type="button" className={type === "individual" ? "on" : ""} onClick={() => switchType("individual")}><User size={15} /> Individual (retail)</button>
              <button type="button" className={type === "business" ? "on" : ""} onClick={() => switchType("business")}><Briefcase size={15} /> Business (wholesale)</button>
            </div>}
            <form className="rq-form" onSubmit={submit}>
              <div className="req-lines">
                {lines.map(l => {
                  const p = byId.get(l.productId);
                  const q0 = Number(l.qty) || 0;
                  const lp = priced(l);
                  const unit = p && lp && type === "individual" && Number(lp.retail_price) > 0 ? unitAt(lp, q0, tiers) : null;
                  const min = type === "individual" ? 1 : Number(p?.min_order_quantity ?? 1);
                  const q = Number(l.qty) || 0;
                  if (p) return (
                    <div className="cart-line" key={l.key}>
                      <span className="th">{p.image_url ? <img src={p.image_url} alt="" /> : <Package size={22} />}</span>
                      <div className="nm"><b>{p.name}</b><small>{unit !== null ? `${money(unit)} / ${p.unit}` : "Ask for price"}{type === "business" && min > 1 ? ` · min ${min} ${p.unit}` : ""}</small>{(l.size || l.color) && <small className="rq-var">{pickText(l)}</small>}</div>
                      <div className="qty" role="group" aria-label={`Quantity of ${p.name}`}>
                        <button type="button" aria-label="Less" disabled={q <= min} onClick={() => setLine(l.key, { qty: String(Math.max(min, q - 1)) })}>−</button>
                        <input type="number" required step="any" min={min} value={l.qty} onChange={e => setLine(l.key, { qty: e.target.value })} aria-label="Quantity" />
                        <button type="button" aria-label="More" onClick={() => setLine(l.key, { qty: String(q + 1) })}>+</button>
                      </div>
                      <b className="sub">{unit !== null ? money(unit * q) : ""}</b>
                      <button type="button" className="req-remove" aria-label={`Remove ${p.name}`} onClick={() => setLines(ls => ls.length > 1 ? ls.filter(x => x.key !== l.key) : [{ key: newKey(), productId: "", qty: defaultQty(undefined, type) }])}><Trash2 size={16} /></button>
                    </div>
                  );
                  return (
                    <div className="req-line" key={l.key}>
                      <label>Product
                        <select value={l.productId} required onChange={e => pickProduct(l.key, e.target.value)}>
                          <option value="">Select product</option>
                          {groups.map(([cat, ps]) => <optgroup key={cat} label={cat}>{ps.map(x => <option key={x.id} value={x.id}>{productLabel(x)}</option>)}</optgroup>)}
                        </select>
                      </label>
                      {lines.length > 1 && <button type="button" className="req-remove" aria-label="Remove this line" onClick={() => setLines(ls => ls.filter(x => x.key !== l.key))}><Trash2 size={16} /></button>}
                    </div>
                  );
                })}
                {lines.length < 20 && <button type="button" className="rq-add" onClick={() => setLines(ls => [...ls, { key: newKey(), productId: "", qty: defaultQty(undefined, type) }])}><Plus size={16} /> Add another product</button>}
              </div>

              {type === "individual" && estimate > 0 && (
                <div className="rq-total">
                  <span>Total{estimateComplete ? "" : " (so far)"}</span>
                  <b>{money(estimate)}</b>
                  <small>{estimateComplete ? "" : "Some items need a price from us. "}Delivery is added at checkout.</small>
                </div>)}

              {checkingPay ? <div className="rq-skel" aria-hidden="true" /> : canPayNow ? (
                <>
                  <button type="button" className="rq-pay" onClick={payNow}><Lock size={18} /> Pay now <b>{money(estimate)}</b> <ArrowRight size={18} /></button>
                  <p className="rq-secure">Secure checkout. Choose how to pay on the next step.</p>
                </>
              ) : (
                <section className="rq-details" aria-label="Your details">
                  <h3>Your details</h3>
                  <div className="form-grid rq-fields">
              <label>{type === "individual" ? "Your name" : "Business / contact name"}<input name="name" required maxLength={120} placeholder={type === "individual" ? "Your name" : "Your name or business"} /></label>
              <label>Phone / WhatsApp<input name="phone" required maxLength={30} placeholder="+251 ..." /></label>
              <label>Email (optional)<input name="email" type="email" maxLength={160} placeholder="name@email.com" /></label>
              <label>Delivery location<input name="location" required maxLength={120} placeholder="City / town" /></label>
              <label className="full">Additional details<textarea name="notes" rows={2} maxLength={1000} placeholder="Timing or other requirements" /></label>
              <label className="full">Coupon code (optional)<input name="coupon" maxLength={20} autoComplete="off" autoCapitalize="characters" placeholder="e.g. WELCOME10" /></label>
              <div className="honeypot" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
              {TURNSTILE_SITE_KEY && <Turnstile onToken={onToken} />}
              {error && <p className="form-error full" role="alert">{error}</p>}
              {products.length === 0 && <p className="form-error full" role="alert">No products are available right now. Please check back soon.</p>}
              <button className="btn green full" type="submit" disabled={busy || products.length === 0}>{busy ? "Sending…" : "Send request"} <ArrowRight /></button>
                  </div>
                </section>
              )}
              <button type="button" className="rq-keep" onClick={onClose}>Continue shopping</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}

/** True on phone-width screens: the homepage puts the picture banner after the first product row there. */
function usePhone() {
  const q = "(max-width: 760px)";
  const [on, setOn] = useState(() => typeof window !== "undefined" && window.matchMedia(q).matches);
  useEffect(() => { const m = window.matchMedia(q); const f = () => setOn(m.matches); m.addEventListener("change", f); return () => m.removeEventListener("change", f); }, []);
  return on;
}

export default function PublicHome() {
  useEffect(() => { startI18n(); return () => stopI18n(); }, []);
  const navigate = useNavigate();
  const app = useInstall();
  // On refresh the last products are shown straight away while the fresh list loads behind them (no grey boxes).
  const [last] = useState(() => { try { const raw = localStorage.getItem("sl-shop-cache"); const d = raw ? JSON.parse(raw) as { p: PublicProduct[]; i: PublicIndustry[]; c: PublicCategory[] } : null; return d && Array.isArray(d.p) && d.p.length ? d : null; } catch { return null; } });
  const [products, setProducts] = useState<PublicProduct[]>(() => (last ? last.p.map(withPhoto) : []));
  const [industries, setIndustries] = useState<PublicIndustry[]>(last?.i ?? []);
  const [categories, setCategories] = useState<PublicCategory[]>(last?.c ?? []);
  const [status, setStatus] = useState<Status>(supabase ? (last ? "ready" : "loading") : "offline");
  const [savedCopy, setSavedCopy] = useState(false);
  const [mode, setModeState] = useState<Mode>(readMode);
  const [cart, setCart] = useState<Line[]>([]);
  const [quoteOpen, setQuoteOpen] = useState(false);
  const [industryId, setIndustryId] = useState("all");
  const [categoryId, setCategoryId] = useState("all");
  const [search, setSearch] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [rfqOpen, setRfqOpen] = useState(false);
  const [trackOpen, setTrackOpen] = useState(false);
  const { session, loading: authLoading } = useAuth();
  // Staff browsing the public site are not counted as visitors. One visit per browser tab.
  useEffect(() => {
    trackState.off = !!session;
    if (authLoading || session) return;
    try { if (sessionStorage.getItem("tl-visit")) return; sessionStorage.setItem("tl-visit", "1"); } catch { /* storage unavailable */ }
    track("visit", { mode: readMode() });
  }, [authLoading, session]);
  const wish = useWishlist();
  const [campaign, setCampaign] = useState<CampaignSlide[]>([]);
  const [bestIds, setBestIds] = useState<string[]>([]);
  const [suppliers, setSuppliers] = useState<PublicSupplier[]>([]);
  const [supCats, setSupCats] = useState<{ supplier_id: string; category_id: string }[]>([]);
  const [promos, setPromos] = useState<PublicPromo[]>([]);
  const [promosReady, setPromosReady] = useState(!supabase); // the built-in banner cards wait for this, so they never flash before an uploaded banner
  const [promoProds, setPromoProds] = useState<{ promotion_id: string; product_id: string }[]>([]);
  const [starred, setStarred] = useState<{ kind: string; ref_id: string }[]>([]);
  const [supplier, setSupplier] = useState<PublicSupplier | null>(null);
  const [quick, setQuick] = useState<PublicProduct | null>(null);
  const [wishOpen, setWishOpen] = useState(false);
  const [heroQuery, setHeroQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const hasCart = cart.length > 0 && !quoteOpen;

  const go = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const head = document.querySelector<HTMLElement>(".tl-head");
    // The header only covers the page while it is pinned; on landscape phones it scrolls away.
    const header = head && getComputedStyle(head).position === "sticky" ? head.offsetHeight : 0;
    const y = id === "top" ? 0 : el.getBoundingClientRect().top + window.scrollY - header + 1;
    window.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
    history.replaceState(null, "", `#${id}`);
    setMenuOpen(false);
  }, []);

  // Escape closes the phone menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) window.setTimeout(() => go(id), 300);
  }, [go]);

  useEffect(() => {
    if (!supabase) return;
    const useSaved = () => {
      try {
        const raw = localStorage.getItem("sl-shop-cache");
        const d = raw ? JSON.parse(raw) as { p: PublicProduct[]; i: PublicIndustry[]; c: PublicCategory[] } : null;
        if (d && Array.isArray(d.p) && d.p.length) {
          setProducts(d.p.map(withPhoto)); setIndustries(d.i ?? []); setCategories(d.c ?? []);
          setSavedCopy(true); setStatus("ready"); return;
        }
      } catch { /* ignore a damaged copy */ }
      setStatus("error");
    };
    // Show the last copy straight away (stale-while-revalidate); fresh data replaces it a moment later.
    try {
      const raw = localStorage.getItem("sl-shop-cache");
      const d = raw ? JSON.parse(raw) as { p: PublicProduct[]; i: PublicIndustry[]; c: PublicCategory[] } : null;
      if (d && Array.isArray(d.p) && d.p.length) { setProducts(d.p.map(withPhoto)); setIndustries(d.i ?? []); setCategories(d.c ?? []); setStatus("ready"); }
    } catch { /* ignore a damaged copy */ }
    Promise.all([
      supabase.from("public_products").select("*").order("name"),
      supabase.from("public_industries").select("*").order("sort_order").order("name"),
      supabase.from("public_categories").select("*").order("sort_order").order("name"),
    ]).then(([p, i, c]) => {
      if (p.error) { useSaved(); return; }
      setProducts(((p.data ?? []) as PublicProduct[]).map(withPhoto));
      setIndustries(i.error ? [] : ((i.data ?? []) as PublicIndustry[]));
      setCategories(c.error ? [] : ((c.data ?? []) as PublicCategory[]));
      setStatus("ready");
      // keep a copy so the shop still shows products when the phone is offline
      try { localStorage.setItem("sl-shop-cache", JSON.stringify({ p: p.data ?? [], i: i.error ? [] : i.data ?? [], c: c.error ? [] : c.data ?? [] })); } catch { /* storage full or blocked */ }
      // Real sales ranking (migration 0006). Without it the page simply shows the newest products.
      // Suppliers directory (migration 0007). If it is not set up, the section is simply hidden.
      void supabase!.from("public_suppliers").select("*").order("name").then(r => { if (!r.error) setSuppliers((r.data ?? []) as PublicSupplier[]); });
      void supabase!.from("public_campaign").select("*").order("sort_order").then(r => { if (!r.error && r.data) setCampaign(r.data as CampaignSlide[]); });
      void supabase!.from("public_supplier_categories").select("*").then(r => { if (!r.error) setSupCats((r.data ?? []) as { supplier_id: string; category_id: string }[]); });
      // Live campaigns and featured picks (migration 0020). Without it these sections are simply not shown.
      void supabase!.from("public_promotions").select("*").then(r => { setPromosReady(true); if (!r.error) { const t = Date.now(); setPromos(((r.data ?? []) as PublicPromo[]).filter(c => (!c.starts_at || new Date(c.starts_at).getTime() <= t) && (!c.ends_at || new Date(c.ends_at).getTime() > t))); } });
      void supabase!.from("public_promo_products").select("*").then(r => { if (!r.error) setPromoProds((r.data ?? []) as { promotion_id: string; product_id: string }[]); });
      void supabase!.from("featured_items").select("kind,ref_id").then(r => { if (!r.error) setStarred((r.data ?? []) as { kind: string; ref_id: string }[]); });
      void supabase!.from("public_best_sellers").select("*").order("rank").then(r => {
        if (!r.error) setBestIds(((r.data ?? []) as { product_id: string }[]).map(b => b.product_id));
      });
    }).catch(() => useSaved());
  }, []);

  // Before migration 0005 (or with no industries), fall back to the category names found on the products.
  const { inds, cats } = useMemo(() => {
    if (industries.length && categories.length) return { inds: industries, cats: categories };
    const names = Array.from(new Set(products.map(p => p.category))).sort();
    return {
      inds: [{ id: "__all", name: "All products", description: null, icon: "package", sort_order: 0 }] as PublicIndustry[],
      cats: names.map((n, i) => ({ id: `name:${n}`, industry_id: "__all", name: n, description: null, image_url: null, sort_order: i })) as PublicCategory[],
    };
  }, [industries, categories, products]);

  const catById = useMemo(() => new Map(cats.map(c => [c.id, c])), [cats]);
  const indById = useMemo(() => new Map(inds.map(i => [i.id, i])), [inds]);
  const supCatNames = (id: string) => supCats.filter(x => x.supplier_id === id).map(x => cats.find(c => c.id === x.category_id)?.name).filter((n): n is string => !!n);
  const visible = useMemo(() => products.filter(p => allows(p, mode)), [products, mode]);
  const counts = useMemo(() => { const m = new Map<string, number>(); for (const p of visible) m.set(catKey(p), (m.get(catKey(p)) ?? 0) + 1); return m; }, [visible]);
  const indTabs = inds.filter(i => cats.some(c => c.industry_id === i.id && (counts.get(c.id) ?? 0) > 0));
  const effIndustry = indTabs.some(i => i.id === industryId) ? industryId : "all";
  const tiles = cats.filter(c => (effIndustry === "all" || c.industry_id === effIndustry) && (counts.get(c.id) ?? 0) > 0);
  const looks = useMemo(() => new Map(cats.map(c => [c.id, lookFor(c.name, indById.get(c.industry_id)?.name)])), [cats, indById]);
  const lookVars = (l: Look) => ({ "--ca": l.a, "--cb": l.b, "--ct": l.tint, "--ci": l.ink, "--cp": l.pat }) as React.CSSProperties;
  const effCategory = categoryId !== "all" && tiles.some(c => c.id === categoryId) ? categoryId : "all";
  const q = search.trim().toLowerCase();
  const activeLook = effCategory !== "all" ? looks.get(effCategory) : undefined;
  const envLook = activeLook ?? MODE_LOOK[mode];
  const styleOf = (catId: string) => styleFor(indById.get(catById.get(catId)?.industry_id ?? "")?.name);
  const shopStyle: ShopStyle = effIndustry !== "all" ? styleFor(indById.get(effIndustry)?.name) : effCategory !== "all" ? styleOf(effCategory) : "food";
  const shown = visible.filter(p =>
    (effCategory === "all" || catKey(p) === effCategory) &&
    (effIndustry === "all" || catById.get(catKey(p))?.industry_id === effIndustry) &&
    (!q || `${p.name} ${p.category} ${p.package_size ?? ""}`.toLowerCase().includes(q)));

  const indOfP = (p: PublicProduct) => indById.get(catById.get(catKey(p))?.industry_id ?? "");
  const indCount = useMemo(() => { const m = new Map<string, number>(); for (const p of visible) { const id = catById.get(catKey(p))?.industry_id; if (id) m.set(id, (m.get(id) ?? 0) + 1); } return m; }, [visible, catById]);
  const mInds = inds.some(i => i.id !== "__all") ? inds.filter(i => i.id !== "__all") : inds;
  const allCount = useMemo(() => { const m = new Map<string, number>(); for (const p of products) { const id = catById.get(catKey(p))?.industry_id; if (id) m.set(id, (m.get(id) ?? 0) + 1); } return m; }, [products, catById]);
  // Every industry is listed in both buyer modes; one that only sells to the other type says so and switches when opened.
  const gridInds = mInds.filter(i => cats.some(c => c.industry_id === i.id)).map(i => {
    const count = indCount.get(i.id) ?? 0;
    const note = count === 0 && (allCount.get(i.id) ?? 0) > 0 ? (mode === "individual" ? "Wholesale only" : "Retail only") : undefined;
    return { ind: i, count, note };
  });
  const headerInds = gridInds.map(g => g.ind);
  const wishItems = products.filter(p => wish.has(p.id));
  const wishCount = wishItems.length;
  const openIndustry = (i: PublicIndustry) => {
    if ((indCount.get(i.id) ?? 0) === 0 && (allCount.get(i.id) ?? 0) > 0) changeMode(mode === "individual" ? "business" : "individual");
    track("industry_view", { ref: i.id });
    setSearch(""); setIndustryId(i.id); setCategoryId("all"); setMenuOpen(false); go("public-products");
  };
  const openCategory = (c: PublicCategory) => {
    track("category_view", { ref: c.id });
    setSearch(""); setIndustryId(c.industry_id); setCategoryId(c.id); go("public-products");
  };

  const changeMode = (m: Mode) => {
    setModeState(m);
    try { localStorage.setItem(MODE_KEY, m); } catch { /* storage unavailable */ }
    setCart(c => c.filter(l => { const p = products.find(x => x.id === l.productId); return !p || allows(p, m); }));
  };
  const inCart = (id: string) => cart.some(l => l.productId === id);
  const optMap = useOptionMap();
  // Paying online is offered only when the owner has switched on a payment method.
  const [payOn, setPayOn] = useState(payOpenCache === true);
  useEffect(() => { if (payOpenCache !== null) return; fetchCheckoutOptions().then(o => { payOpenCache = !!(o.bank || o.cod || o.telebirr || o.ebirr); setPayOn(payOpenCache); }).catch(() => { /* stays off */ }); }, []);
  const canBuyNow = (p: PublicProduct) => mode === "individual" && payOn && Number(p.retail_price) > 0 && p.stock_status !== "out";
  const buyNow = (p: PublicProduct, qty?: number, pick?: Pick) => {
    saveCheckoutCart([{ product_id: p.id, quantity: qty && qty > 0 ? Math.min(99, Math.round(qty)) : 1, ...(pick?.size ? { size: pick.size } : {}), ...(pick?.color ? { color: pick.color } : {}) }]);
    navigate("/checkout");
  };
  /** A product that comes in sizes or colours opens its popup first, so the buyer picks before it is added. */
  const addToRequest = (p: PublicProduct, qty?: number, pick?: Pick) => {
    if (inCart(p.id)) { setQuoteOpen(true); return; }
    if (!pick && optMap.has(p.id)) { setQuick(p); return; }
    setCart(c => [...c, { key: newKey(), productId: p.id, qty: qty && qty > 0 ? String(qty) : defaultQty(p, mode), ...(pick?.size ? { size: pick.size } : {}), ...(pick?.color ? { color: pick.color } : {}) }]);
  };
  const pickIndustry = (id: string) => { setIndustryId(id); setCategoryId("all"); };

  // Buy X Get Y labels for product cards, and what each live campaign opens when its button is pressed.
  const tagOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const pp of promoProds) { const c = promos.find(x => x.id === pp.promotion_id); if (c?.kind === "bogo") m.set(pp.product_id, `Buy ${c.buy_qty} Get ${c.get_qty}`); }
    return m;
  }, [promos, promoProds]);
  // Products in a live campaign that finishes within 48 hours get an "Ends soon" tag.
  const soonSet = useMemo(() => {
    const s = new Set<string>(), lim = Date.now() + 48 * 3600e3;
    for (const c of promos) {
      if (!c.ends_at || new Date(c.ends_at).getTime() > lim) continue;
      if (c.scope === "product" && c.product_id) s.add(c.product_id);
      for (const pp of promoProds) if (pp.promotion_id === c.id) s.add(pp.product_id);
    }
    return s;
  }, [promos, promoProds]);
  const supplierName = (id: string | null) => suppliers.find(s => s.id === id)?.name;
  const promoScope = (c: PublicPromo) => c.scope === "store" ? `All of ${supplierName(c.supplier_id) ?? "the store"}` : c.scope === "product" ? (products.find(x => x.id === c.product_id)?.name ?? "Selected product")
    : c.scope === "category" ? (cats.find(x => x.id === c.category_id)?.name ?? "Selected category") : "All retail products";
  const openPromo = (c: PublicPromo) => {
    if (c.scope === "store") { const s = suppliers.find(x => x.id === c.supplier_id); if (s) { setSupplier(s); return; } }
    if (c.scope === "product") { const pr = products.find(x => x.id === c.product_id); if (pr) { setQuick(pr); return; } }
    if (c.scope === "category") { const ct = cats.find(x => x.id === c.category_id); if (ct) { openCategory(ct); return; } }
    go(c.kind === "bogo" ? "public-products" : "offers");
  };
  // A shared product link (?product=<id>) opens that product's popup once.
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current || products.length === 0) return;
    const id = new URLSearchParams(window.location.search).get("product");
    if (!id) { linked.current = true; return; }
    const pr = products.find(x => x.id === id);
    if (pr) { linked.current = true; setQuick(pr); }
  }, [products]);
  const starIds = useMemo(() => new Set(starred.filter(x => x.kind === "product").map(x => x.ref_id)), [starred]);

  const ratings = useRatings();
  const shelf: Shelf = {
    ratingOf: ratings.get, myStars: ratings.mine, rate: ratings.rate,
    mode, products: visible, industries: mInds, categories: cats, bestIds,
    indOf: indOfP, catName: p => catById.get(catKey(p))?.name ?? p.category, isFashion: () => false, variantsOf: id => optMap.get(id), canBuyNow, buyNow,
    inRequest: inCart, addToRequest, wished: wish.has, toggleWish: wish.toggle, open: setQuick,
    tagOf: id => tagOf.get(id),
    soon: id => soonSet.has(id),
    supplierOf: p => (p.supplier_id ? suppliers.find(s => s.id === p.supplier_id) : undefined), openSupplier: setSupplier,
  };

  const byNew = (a: PublicProduct, b: PublicProduct) => (b.created_at ?? "").localeCompare(a.created_at ?? "");
  // Each product appears in one section only (offers are the one honest exception: a discount is a reason to show it again).
  const { featured, wholesaleList, newest } = useMemo(() => {
    const used = new Set<string>();
    const take = (list: PublicProduct[], n: number) => { const out = list.filter(p => !used.has(p.id)).slice(0, n); out.forEach(p => used.add(p.id)); return out; };
    const ok = products.filter(p => allows(p, mode));
    const ranked = [...bestIds.map(id => ok.find(p => p.id === id)).filter((p): p is PublicProduct => !!p), ...[...ok].sort(byNew)];
    const newest = take([...ok].sort(byNew), 8);
    const featured = take(ranked, 6);
    const wholesaleList = take(products.filter(p => audienceOf(p) !== "b2c").sort((a, b) => Number(b.min_order_quantity) - Number(a.min_order_quantity)), 6);
    return { featured, wholesaleList, newest };
  }, [products, bestIds, mode]);
  const bestDeals = useMemo(() => {
    const onSale = products.filter(p => allows(p, mode) && Number(p.sale_price) > 0 && Number(p.sale_price) < Number(p.retail_price)).sort((a, b) => Number(a.sale_price) / Number(a.retail_price) - Number(b.sale_price) / Number(b.retail_price));
    return [...new Map([...onSale, ...featured].map(p => [p.id, p])).values()].slice(0, 10);
  }, [products, mode, featured]);
  const starList = useMemo(() => visible.filter(p => starIds.has(p.id)), [visible, starIds]);
  const offers = useMemo(() => products.filter(p => allows(p, "individual") && Number(p.retail_price) > 0 && Number(p.sale_price) > 0 && Number(p.sale_price) < Number(p.retail_price)).slice(0, 6), [products]);
  // One card per industry that has products for this buyer type, with a real product photo when there is one.
  const catCards = useMemo(() => mInds.map(ind => {
    const ps = visible.filter(p => catById.get(catKey(p))?.industry_id === ind.id);
    const img = ps.find(p => p.image_url)?.image_url ?? cats.find(c => c.industry_id === ind.id && c.image_url)?.image_url ?? null;
    const subs = cats.filter(c => c.industry_id === ind.id).map(c => ({ cat: c, count: ps.filter(p => catKey(p) === c.id).length })).filter(s => s.count > 0).sort((a, b) => b.count - a.count);
    return { ind, img, count: ps.length, subs };
  }).filter(c => c.count > 0), [mInds, visible, catById, cats]);
  // Hero photos and the discount badge come from real products and live sale prices only.
  const heroPhotos = useMemo(() => {
    const pool = [...featured, ...newest, ...visible].filter(p => !!p.image_url);
    return [...new Map(pool.map(p => [p.id, p])).values()].slice(0, 3).map(p => ({ id: p.id, src: p.image_url as string, name: p.name }));
  }, [featured, newest, visible]);
  // The hero card only shows something real: a live promotion with the photo of a product it covers, then any picture an admin added themselves.
  const liveHero = useMemo<HeroPromo[]>(() => {
    const out: HeroPromo[] = [];
    for (const c of promos) {
      const ids = c.scope === "product" && c.product_id ? [c.product_id] : promoProds.filter(x => x.promotion_id === c.id).map(x => x.product_id);
      const pr = ids.map(id => products.find(p => p.id === id)).find(p => p?.image_url);
      if (pr) out.push({ id: `live-${c.id}`, src: pr.image_url as string, tag: KIND_LABEL[c.kind], title: offerText(c), body: c.banner_text || c.name, cta: "Shop now", run: () => openPromo(c) });
    }
    return out.slice(0, 3);
  }, [promos, promoProds, products]); // eslint-disable-line react-hooks/exhaustive-deps
  const heroPromos = useMemo<HeroPromo[]>(() => campaign.map(c => ({
    id: c.id, src: c.image_url ?? "", srcMobile: c.mobile_image_url, tag: c.tag, title: c.title, body: c.body, cta: c.cta_label,
    run: () => { if (c.link_kind === "product" && c.link_id) { const pr = products.find(x => x.id === c.link_id); if (pr) { setQuick(pr); return; } } if (c.link_kind === "category" && c.link_id) { const ct = cats.find(x => x.id === c.link_id); if (ct) { openCategory(ct); return; } } if (c.cta_action === "register") navigate("/supplier/register"); else if (c.cta_action === "quote") setRfqOpen(true); else { changeMode(c.cta_action === "shop_retail" ? "individual" : "business"); go("public-products"); } },
  })), [campaign, navigate, changeMode, go, products, cats]); // eslint-disable-line react-hooks/exhaustive-deps
  const sale = useMemo(() => products.filter(p => allows(p, "individual") && Number(p.retail_price) > 0 && Number(p.sale_price) > 0 && Number(p.sale_price) < Number(p.retail_price)), [products]);
  const offerPct = sale.length ? Math.max(...sale.map(p => Math.round((1 - Number(p.sale_price) / Number(p.retail_price)) * 100))) : 0;
  // The advertising area: live campaigns first (with their countdown and any picture or video an admin added), then the biggest real sale prices, then admin banner pictures.
  const adSlides = useMemo<AdSlide[]>(() => {
    const out: AdSlide[] = []; const used = new Set<string>();
    const onSale = (p?: PublicProduct) => !!p && Number(p.sale_price) > 0 && Number(p.sale_price) < Number(p.retail_price);
    for (const c of promos) {
      const ids = c.scope === "product" && c.product_id ? [c.product_id] : promoProds.filter(x => x.promotion_id === c.id).map(x => x.product_id);
      const prods = ids.map(id => products.find(p => p.id === id)).filter((p): p is PublicProduct => !!p);
      const pr = prods.find(p => p.image_url)
        ?? (c.scope === "category" ? products.find(p => p.category_id === c.category_id && p.image_url) : c.scope === "all" ? (sale.find(p => p.image_url) ?? products.find(p => p.image_url)) : undefined);
      const video = isVideoUrl(c.media_url) ? (c.media_url as string) : undefined;
      const cover = c.media_url && !video ? c.media_url : undefined;
      // A promotion that is only a picture banner is shown in the promotions section below, not in this stage.
      if (cover && !video) continue;
      if (!pr && !video) continue;
      const single = c.scope === "product" || ids.length === 1;
      out.push({
        id: `live-${c.id}`, tag: KIND_LABEL[c.kind], title: offerText(c), name: single && pr ? pr.name : c.name, body: c.banner_text || (single ? c.name : ""),
        image: pr?.image_url ?? "", cover, video, price: single && onSale(pr) ? Number(pr!.sale_price) : null, was: single && onSale(pr) ? Number(pr!.retail_price) : null,
        endsAt: c.ends_at, cta: "Shop now", run: () => openPromo(c),
      });
      prods.forEach(p => used.add(p.id));
    }
    const deals = sale.filter(p => p.image_url && !used.has(p.id))
      .sort((a, b) => Number(b.sale_price) / Number(b.retail_price) - Number(a.sale_price) / Number(a.retail_price)).slice(0, 3);
    for (const p of deals) {
      const pct = Math.round((1 - Number(p.sale_price) / Number(p.retail_price)) * 100);
      out.push({ id: `deal-${p.id}`, tag: "Deal", title: `${pct}% off`, name: p.name, image: p.image_url as string, price: Number(p.sale_price), was: Number(p.retail_price), cta: "View", run: () => setQuick(p) });
    }
    return out.slice(0, 8);
  }, [promos, promoProds, products, sale]); // eslint-disable-line react-hooks/exhaustive-deps

  // A picture for each live campaign: what an admin uploaded, else the photo of a product it covers.
  const promoImage = (c: PublicPromo) => {
    if (c.media_url && !isVideoUrl(c.media_url)) return c.media_url;
    const ids = c.scope === "product" && c.product_id ? [c.product_id] : promoProds.filter(x => x.promotion_id === c.id).map(x => x.product_id);
    const hit = ids.map(id => products.find(p => p.id === id)).find(p => p?.image_url)
      ?? (c.scope === "category" ? products.find(p => p.category_id === c.category_id && p.image_url) : c.scope === "store" ? products.find(p => p.supplier_id === c.supplier_id && p.image_url) : undefined);
    return hit?.image_url ?? undefined;
  };
  // Every picture promotion slides here: the admin's banner scenes, then live promotions that carry a picture.
  const bannerLooks = useBannerDisplay();
  const wideBanners = useMemo(() => {
    const out: { id: string; src: string; srcMobile?: string | null; title: string; name?: string; sub?: string; endsAt?: string | null; look?: { size: string; fit: string }; run: () => void }[] = heroPromos.filter(h => h.src).map(h => ({ id: h.id, src: h.src, srcMobile: h.srcMobile, title: h.title, look: bannerLooks[`scene-${h.id}`], run: h.run }));
    for (const c of promos) if (c.media_url && !isVideoUrl(c.media_url) && !out.some(o => o.src === c.media_url)) out.push({ id: `pic-${c.id}`, look: bannerLooks[`promo-${c.id}`], src: c.media_url, title: c.banner_text || offerText(c), name: promoScope(c) || c.name, sub: offerSub(c), endsAt: c.ends_at, run: () => openPromo(c) });
    const key = (id: string) => (id.startsWith("pic-") ? `promo-${id.slice(4)}` : `scene-${id}`);
    const ranked = out.map((o, i) => ({ o, i, l: bannerLooks[key(o.id)] })).filter(x => !x.l?.hidden)
      .sort((a, b) => (a.l?.sort ?? 0) - (b.l?.sort ?? 0) || a.i - b.i);
    return ranked.map(x => x.o).slice(0, 10);
  }, [heroPromos, promos, bannerLooks]); // eslint-disable-line react-hooks/exhaustive-deps
  const emptyMessage =
    status === "loading" ? "Loading our products…"
    : status === "offline" ? "The product catalogue is not connected yet."
    : status === "error" ? "You are offline, or the product list could not load. Connect to the internet and refresh the page."
    : visible.length === 0 && products.length > 0 ? `No products are listed for ${mode === "business" ? "businesses" : "individuals"} yet. Try the other option above.`
    : q ? "No products match your search."
    : "Our product list is being updated. Please check back soon or contact us.";

  const { settings: site } = useSiteSettings();
  const liveColours = useLiveColours();
  const custom = colorVars(liveColours ?? site.colors);
  const on = (k: string) => !site.homepage.hidden?.includes(k) && ["none", "live"].includes(scheduleState(site.homepage.schedule?.[k]));
  const rowT = (k: string, d: string) => site.homepage.rows?.[k]?.title?.trim() || d;
  const rowS = (k: string, d: string) => (site.homepage.rows?.[k]?.sub?.trim() ?? "") || d;

  const phone = usePhone();
  const bannersEl = on("banners") && (wideBanners.length > 0 ? <WideBanners items={wideBanners} /> : !promosReady ? null : <PromoBanners offerCount={sale.length} offerPct={offerPct} onOffers={() => go("offers")} onQuote={() => setRfqOpen(true)} onSupplier={() => navigate("/supplier/register")} />);

  const sections: Record<string, ReactNode> = {
    browse: on("browse") && <BrowseCategories loading={status === "loading"} items={catCards} onPick={openIndustry} onPickCategory={openCategory} onMore={() => setMenuOpen(true)} />,
    banners: bannersEl,
    offers: on("offers") && <TradeRow id="offers" title={rowT("offers", "Grab our best deals")} sub={rowS("offers", sale.length ? "Lowest prices right now" : "Popular right now")} shelf={shelf} items={bestDeals} max={10} rail onAll={() => go("public-products")} />,
    featured: on("featured") && <TradeRow id="featured" title={rowT("featured", starList.length ? "Featured picks" : "Fresh savers")} sub={rowS("featured", starList.length ? "Chosen by Ashawa Online" : "Fresh finds from our suppliers")} shelf={shelf} items={starList.length ? starList : featured} max={10} rail onAll={() => go("public-products")} />,
    "new-arrivals": on("new-arrivals") && <TradeRow id="new-arrivals" title={rowT("new-arrivals", "New arrivals")} sub={rowS("new-arrivals", "")} shelf={shelf} items={newest} max={8} onAll={() => go("public-products")} />,
    products: <MarketShop shelf={shelf} onMode={changeMode} industries={indTabs} categories={cats} counts={counts}
      industry={effIndustry} category={effCategory} setIndustry={setIndustryId} setCategory={setCategoryId}
      search={search} setSearch={setSearch} items={shown} emptyText={emptyMessage} loading={status === "loading"} />,
    wholesale: on("wholesale") && <TradeRow id="wholesale" title={rowT("wholesale", "Wholesale sourcing")} sub={rowS("wholesale", "Buy in bulk. Minimum order shown.")} shelf={shelf} mode="business" items={wholesaleList} onAll={() => { changeMode("business"); go("public-products"); }} />,
    rfq: on("rfq") && <RfqBanner onOpen={() => setRfqOpen(true)} />,
    trust: on("trust") && <TrustNewsletter products={products.length} suppliers={suppliers.length} industries={catCards.length} />,
  };

  return (
    <div className={`public-site${hasCart ? " has-cart" : ""}${custom ? " cust" : ""}${custom && "--c-catTint" in custom ? " cat-tint" : ""}${custom && "--c-catIcon" in custom ? " cat-icon" : ""}${custom && "--c-catAccent" in custom ? " cat-acc" : ""}${custom && "--c-photoBg" in custom ? " photo-bg" : ""}`} style={{ ...brandVars(site.brand), ...custom }}>
      <Splash show={status === "loading"} />
      {savedCopy && <div role="status" style={{ background: "#fff7e0", color: "#6b4a00", textAlign: "center", fontSize: 13, fontWeight: 600, padding: "8px 12px" }}>You are offline. Showing the products we saved last time. <button type="button" onClick={() => window.location.reload()} style={{ marginLeft: 6, border: 0, background: "none", color: "inherit", textDecoration: "underline", font: "inherit", cursor: "pointer" }}>Retry</button></div>}
      <AnnouncementBar products={products.length} industries={mInds.filter(i => (indCount.get(i.id) ?? 0) > 0).length} wishCount={wishCount} onWishlist={() => setWishOpen(true)} onTrack={() => setTrackOpen(true)} />
      <TradeHeader shelf={shelf} suppliers={suppliers} wishCount={wishCount} requestCount={cart.length} signedIn={!!session}
        onWishlist={() => setWishOpen(true)} onRequest={() => setQuoteOpen(true)} onAccount={() => navigate(session ? "/admin" : "/login")}
        onSearch={(text, ind) => {
          const t = text.trim().toLowerCase();
          if (t.length >= 2) track("search", { term: t, mode, results: products.filter(p => (ind === "all" || shelf.indOf(p)?.id === ind) && `${p.name} ${p.brand ?? ""} ${p.category}`.toLowerCase().includes(t)).length });
          setSearch(text); setIndustryId(ind); setCategoryId("all"); go("public-products");
        }}
        onPickIndustry={openIndustry} onPickCategory={openCategory} onSupplier={setSupplier} searchRef={searchRef}
        openMenu={() => setMenuOpen(v => !v)} menuOpen={menuOpen} onTrack={() => setTrackOpen(true)} />
      <TradeNav mode={mode} industries={headerInds} categories={cats} counts={counts} onMode={changeMode} onPickIndustry={openIndustry} onPickCategory={openCategory} open={menuOpen} setOpen={setMenuOpen} onRfq={() => setRfqOpen(true)} signedIn={!!session} onAccount={() => navigate(session ? "/admin" : "/login")} onAll={() => go("public-products")} />
      <ModeToggle mode={mode} onMode={changeMode} className="mobile" />
      <LandingHero loading={status === "loading"} photos={heroPhotos} promos={[...heroPromos, ...liveHero].slice(0, 8)} slides={adSlides} offerPct={offerPct} onShop={() => go("public-products")} onQuote={() => setRfqOpen(true)} />
      {homeOrder(site.homepage.order, phone, site.homepage.orderPhone).map(id => <Fragment key={id}>{sections[id]}</Fragment>)}
      <BannerPopup />
      <InstallPrompt />
      <MarketFooter industries={headerInds} onIndustry={openIndustry} onRequest={() => setQuoteOpen(true)} signedIn={!!session} onAccount={() => navigate(session ? "/admin" : "/login")} />

      {cart.length > 0 && !quoteOpen && (
        <div className="hm-cartbar" role="status">
          <span aria-label={`${cart.length} ${cart.length === 1 ? "product" : "products"} in your request`}><ClipboardList size={20} /><b>{cart.length}</b></span>
          <button className="btn gold" onClick={() => setQuoteOpen(true)}>Send <ArrowRight size={15} /></button>
        </div>
      )}
      {trackOpen && <TrackModal onClose={() => setTrackOpen(false)} />}
      {rfqOpen && <RfqModal products={products} industries={mInds} categories={cats} catOf={p => catById.get(catKey(p))} onClose={() => setRfqOpen(false)} />}
      <BottomNav wishCount={wishCount} requestCount={cart.length} active={wishOpen ? "wishlist" : quoteOpen || rfqOpen ? "search" : menuOpen ? "categories" : "home"} onHome={() => go("top")} onCategories={() => setMenuOpen(true)} onSearch={() => setQuoteOpen(true)} onWishlist={() => setWishOpen(true)} onAccount={() => navigate(session ? "/admin" : "/login")} />
      <FloatingContact />
      {supplier && <SupplierDialog s={supplier} industries={inds} cats={supCatNames(supplier.id)} promos={promos.filter(c => c.supplier_id === supplier.id).map(c => `${offerText(c)} · ${c.name}`)} onClose={() => setSupplier(null)} />}
      {quick && <ProductDialog p={quick} shelf={shelf} onClose={() => setQuick(null)} onStore={() => setQuick(null)} />}
      {wishOpen && <WishlistDrawer items={wishItems} shelf={shelf} onClose={() => setWishOpen(false)} />}
      {quoteOpen && <RequestModal products={products} mode={mode} onMode={changeMode} initial={cart} onLines={setCart} onClose={() => setQuoteOpen(false)} onSent={() => setCart([])} />}
    </div>
  );
}
