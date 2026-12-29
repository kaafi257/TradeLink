import { unitAt, useOfferExtras } from "../../lib/offers";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Banknote, ChevronDown, ChevronUp, Landmark, Loader2, Mail, MapPin, MessageSquare, Minus, Package, Phone, Plus, Smartphone, Trash2, Truck, ShoppingBag, User, Wallet, FileUp, Hash } from "lucide-react";
import { useAuth } from "../../lib/auth";
import { supabase, withPhoto, type PublicProduct } from "../../lib/supabase";
import { pickText, sizeProduct, useOptionMap } from "../../lib/options";
import { checkoutKey, clearCheckoutCart, fetchCheckoutOptions, loadCheckoutCart, saveIdentity, placeOrder, resetCheckoutKey, saveCheckoutCart, shareOrderLocation, shareOrderCourier, claimOrderCode, saveOrderCode, submitProof, uploadProof, isTransfer, fetchCities, shareOrderCity, quoteDeliveryFee, type DeliveryQuote, type CityOption, type CheckoutItem, type CheckoutOptions, type PayMethod } from "../../lib/checkout";
import ShareLocation from "../../components/ShareLocation";
import { cityIdAt, townCenter } from "../../lib/cityGuess";
import CityPicker, { type CityChoice } from "../../components/CityPicker";
import type { Fix } from "../../lib/gps";
import { CoShell, Copy1, etb } from "./parts";
import { toast } from "../../ux/toast";

/** One short line under the payment tiles for whichever method is chosen. */
const PAY_HINT: Record<PayMethod, string> = {
  bank_transfer: "Send the money, then upload the receipt.",
  telebirr: "Send via Telebirr, then upload the receipt.",
  ebirr: "Send via eBirr, then upload the receipt.",
  cod: "Pay the driver in cash on arrival.",
};


export default function Checkout() {
  const { tiers } = useOfferExtras();
  const optMap = useOptionMap();
  const navigate = useNavigate();
  const { session } = useAuth();
  const [items, setItems] = useState<CheckoutItem[]>(() => loadCheckoutCart());
  const [products, setProducts] = useState<PublicProduct[]>([]);
  const [opts, setOpts] = useState<CheckoutOptions | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [method, setMethod] = useState<PayMethod | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [where, setWhere] = useState<Fix | null>(null);
  const [cities, setCities] = useState<CityOption[]>([]);
  const [cityPick, setCityPick] = useState<CityChoice>({ city: "", zone: "" });
  const cityTouched = useRef(false);
  const [autoCity, setAutoCity] = useState(false);
  const [courierId, setCourierId] = useState("");
  const [quote, setQuote] = useState<DeliveryQuote | null>(null);
  const [showSum, setShowSum] = useState(false);
  const [showItems, setShowItems] = useState(false);
  const [receipt, setReceipt] = useState<File | null>(null);
  // Cities are optional: if none are set up (or the list cannot load), checkout works exactly as before.
  useEffect(() => { let live = true; fetchCities().then(c => { if (live) setCities(c); }).catch(() => undefined); return () => { live = false; }; }, []);
  // One city only: nothing to choose. Otherwise the GPS reading fills in the city by itself; the area is always the customer's choice.
  useEffect(() => { if (cities.length === 1 && !cityPick.city) setCityPick({ city: cities[0].id, zone: "" }); }, [cities]); // eslint-disable-line react-hooks/exhaustive-deps
  const guessCity = (f: { lat: number; lng: number }) => {
    if (cityTouched.current || !cities.length) return;
    const id = cityIdAt(cities, f.lat, f.lng);
    if (id && id !== cityPick.city) { setCityPick({ city: id, zone: "" }); setAutoCity(true); }
  };
  const meta = (session?.user.user_metadata ?? {}) as { full_name?: string; phone?: string };

  useEffect(() => {
    if (!supabase) { setState("error"); return; }
    let live = true;
    (async () => {
      try {
        const ids = items.map(i => i.product_id);
        const [o, p] = await Promise.all([
          fetchCheckoutOptions(),
          ids.length ? supabase!.from("public_products").select("*").in("id", ids) : Promise.resolve({ data: [], error: null }),
        ]);
        if (!live) return;
        if (p.error) throw p.error;
        setOpts(o);
        setProducts(((p.data ?? []) as PublicProduct[]).map(withPhoto));
        setMethod(m => m || (o.bank ? "bank_transfer" : o.telebirr ? "telebirr" : o.ebirr ? "ebirr" : o.cod ? "cod" : ""));
        setState("ready");
      } catch { if (live) setState("error"); }
    })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { saveCheckoutCart(items); }, [items]);

  const byId = useMemo(() => new Map(products.map(p => [p.id, p])), [products]);
  const lines = items.map(i => ({ ...i, p: byId.get(i.product_id) })).filter((l): l is typeof l & { p: PublicProduct } => !!l.p);
  const missing = items.length - lines.length;
  // A size with its own price is priced by that size.
  const sized = (l: { p: PublicProduct; product_id: string; size?: string }) => sizeProduct(l.p, optMap.get(l.product_id), l.size);
  const unitPrice = (l: { p: PublicProduct; product_id: string; size?: string }, q: number) => unitAt(sized(l), q, tiers);
  const sub = lines.reduce((s, l) => s + unitPrice(l, l.quantity) * l.quantity, 0);
  const flat = !opts ? 0 : opts.free_delivery_over !== null && sub >= opts.free_delivery_over ? 0 : opts.delivery_fee;
  const fee = quote ? quote.fee : flat;
  const cartKey = lines.map(l => `${l.product_id}:${l.quantity}`).join(",");
  const cityRow0 = cities.find(c => c.id === cityPick.city);
  const courier = cityRow0?.mode === "courier";
  useEffect(() => { if (courier && method === "cod") setMethod(opts?.bank ? "bank_transfer" : opts?.telebirr ? "telebirr" : opts?.ebirr ? "ebirr" : ""); }, [courier]); // eslint-disable-line react-hooks/exhaustive-deps
  const couriers = cityRow0?.couriers ?? [];
  const bus = couriers.length > 0 && couriers.every(k => k.kind === "bus");
  useEffect(() => { if (!courier) { setCourierId(""); return; } setCourierId(c => (couriers.some(x => x.id === c) ? c : couriers.length === 1 ? couriers[0].id : "")); }, [courier, cityPick.city, couriers.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const needZone = (cities.find(c => c.id === cityPick.city)?.zones.length ?? 0) > 0;
  // Ask the server what delivery costs once the city (and area) is chosen. If it cannot answer, the usual flat fee is shown and charged.
  useEffect(() => {
    if (!cartKey || !cityPick.city || (needZone && !cityPick.zone)) { setQuote(null); return; }
    let live = true;
    quoteDeliveryFee(lines.map(l => ({ product_id: l.product_id, quantity: l.quantity })), cityPick.city, cityPick.zone || null, where ? { lat: where.lat, lng: where.lng } : null)
      .then(q => { if (live) setQuote(q); }).catch(() => { if (live) setQuote(null); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartKey, cityPick.city, cityPick.zone, needZone, where?.lat, where?.lng]);
  const saved = lines.reduce((s, l) => { const r = Number(sized(l).retail_price ?? 0); return s + Math.max(0, r - unitPrice(l, l.quantity)) * l.quantity; }, 0);
  const setQty = (id: string, q: number) => setItems(it => it.map(i => (i.product_id === id ? { ...i, quantity: Math.max(1, Math.min(99, q)) } : i)));
  const remove = (id: string) => {
    const at = items.findIndex(i => i.product_id === id); const gone = items[at]; if (!gone) return;
    setItems(it => it.filter(i => i.product_id !== id));
    toast("Removed from your order", () => setItems(it => { if (it.some(i => i.product_id === id)) return it; const n = [...it]; n.splice(Math.min(at, n.length), 0, gone); return n; }));
  };
  const acct = method && method !== "cod" ? opts?.accounts?.[method === "bank_transfer" ? "bank" : method] ?? null : null;
  const none = !opts || (!opts.bank && !opts.cod && !opts.telebirr && !opts.ebirr);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    if (!method) { setError("Choose how you want to pay."); return; }
    if (!lines.length) { setError("Your cart is empty."); return; }
    if (cities.length && !cityPick.city) { setError("Please choose your city."); return; }
    if (cities.length && (cities.find(c => c.id === cityPick.city)?.zones.length ?? 0) > 0 && !cityPick.zone) { setError("Please choose your area."); return; }
    const cityRow = cities.find(c => c.id === cityPick.city);
    const isCourier = cityRow?.mode === "courier";
    if (isCourier && cityRow?.couriers?.length && !courierId) { setError(bus ? "Please choose a transport company." : "Please choose a courier company."); return; }
    if (isCourier && method === "cod") { setError("Cash on delivery is not available for courier delivery."); return; }
    if (!isCourier && !where) { setError("Tap “Share my delivery location” so the driver can find you."); return; }
    const addressText = isCourier ? (cityPick.place || [cityRow?.zones.find(z => z.id === cityPick.zone)?.name, cityRow?.name].filter(Boolean).join(", ")) : ([cityRow?.zones.find(z => z.id === cityPick.zone)?.name, cityRow?.name].filter(Boolean).join(", ") || "GPS pin");
    const f = new FormData(e.currentTarget);
    const phone = String(f.get("phone") ?? "");
    setBusy(true); setError("");
    try {
      const r = await placeOrder({
        items: lines.map(l => ({ product_id: l.product_id, quantity: l.quantity, size: l.size, color: l.color })), name: String(f.get("name") ?? ""), phone, email: String(f.get("email") ?? ""),
        location: addressText, notes: [String(f.get("notes") ?? "").trim(), ...lines.filter(l => l.size || l.color).map(l => `${l.p.name}: ${pickText(l)}`)].filter(Boolean).join("\n"), method, key: checkoutKey(), website: String(f.get("website") ?? ""),
        city: cityPick.city || null, zone: cityPick.zone || null, fix: isCourier ? null : where,
      });
      // Best effort: the order is already placed, so a failed location save must not block the customer.
      if (r.legacy && where && !isCourier) try { await shareOrderLocation(r.order_number, phone, where); } catch { /* the team can still pin the drop-off by hand */ }
      if (r.legacy && cityPick.city) { try { await shareOrderCity(r.order_number, phone, cityPick.city, cityPick.zone || null); } catch { /* staff set the city before assigning a driver */ } }
      if (isCourier && courierId) { try { await shareOrderCourier(r.order_number, phone, courierId); } catch { /* staff pick the courier when they hand the order over */ } }
      // The delivery code is created once and kept on this phone. If this step fails the order still works: the tracking page shows the code instead.
      try { saveOrderCode(r.order_number, await claimOrderCode(r.order_number, phone)); } catch { /* shown on the tracking page instead */ }
      // One-step payment: if the customer attached a receipt on this page, send it now. If it fails they can send it from the order page.
      if (receipt && isTransfer(method)) { try { await submitProof(r.order_number, phone, String(f.get("txn") ?? "").trim(), await uploadProof(receipt, r.order_number, phone)); } catch { /* the order page lets them send it again */ } }
      clearCheckoutCart(); resetCheckoutKey(); saveIdentity({ name: String(f.get("name") ?? "").trim(), phone });
      try { sessionStorage.setItem(`tl-order-phone-${r.order_number}`, phone); } catch { /* storage unavailable */ }
      navigate(`/order/${r.order_number}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not place your order. Please try again.");
      setBusy(false);
    }
  };

  if (state === "loading") return <CoShell><p className="co-note"><Loader2 className="co-spin" /> Loading your order…</p></CoShell>;
  if (state === "error") return <CoShell back={{ to: "/", label: "Back to shop" }}><div className="co-empty"><ShoppingBag /><h1>Checkout is not available</h1><p>We could not reach the shop. Please try again in a moment.</p></div></CoShell>;
  if (!items.length || !lines.length) return (
    <CoShell back={{ to: "/", label: "Back to shop" }}>
      <div className="co-empty"><ShoppingBag /><h1>Your cart is empty</h1><p>{missing ? "The products in your cart are no longer available." : "Add products from the shop, then come back to pay."}</p><Link className="btn green" to="/">Continue shopping</Link></div>
    </CoShell>
  );
  if (none) return (
    <CoShell back={{ to: "/", label: "Back to shop" }}>
      <div className="co-empty"><Landmark /><h1>Online payment is not open yet</h1><p>Paying online is not switched on at the moment. Send a price request instead and the Ashawa Online team will contact you.</p><Link className="btn green" to="/">Back to shop</Link></div>
    </CoShell>
  );

  return (
    <CoShell back={{ to: "/", label: "Keep shopping" }}>
      <h1 className="co-h1">Checkout</h1>
      <div className="co-card co-steps" role="img" aria-label="Step 1 of 3: Order">
        <div className="co-stl"><span className="co-dot on"><ShoppingBag size={16} /></span><span className="co-ln" /><span className="co-dot"><Wallet size={16} /></span><span className="co-ln" /><span className="co-dot"><Truck size={16} /></span></div>
        <div className="co-stn"><span>Order</span><span>Pay</span><span>Deliver</span></div>
      </div>
      <form className="co-grid" onSubmit={submit}>
        <div className="co-col">
          <section className="co-card co-c" aria-labelledby="co-sum">
            <h2 id="co-sum" className="co-sr">Your order</h2>
            <button type="button" className="co-itemsbar" aria-expanded={showItems} onClick={() => setShowItems(v => !v)}>
              <span className="co-thumbs" aria-hidden="true">{lines.slice(0, 4).map(l => (l.p.image_url ? <img key={l.product_id} src={l.p.image_url} alt="" /> : <span key={l.product_id} className="np"><Package size={16} /></span>))}</span>
              <b>{lines.reduce((n, l) => n + l.quantity, 0)} {lines.reduce((n, l) => n + l.quantity, 0) === 1 ? "item" : "items"}</b>
              <em>{etb(sub)}</em>
              <ChevronDown size={18} aria-hidden="true" className={showItems ? "up" : ""} />
            </button>
            {showItems && lines.map(l => (
              <div className="co-line" key={l.product_id}>
                <span className="co-th">{l.p.image_url ? <img src={l.p.image_url} alt="" /> : <Package />}</span>
                <div className="co-nm"><b>{l.p.name}</b><small>{etb(unitPrice(l, l.quantity))} / {l.p.unit}</small>{(l.size || l.color) && <small className="co-var">{pickText(l)}</small>}</div>
                <div className="co-qty" role="group" aria-label={`Quantity of ${l.p.name}`}>
                  <button type="button" aria-label="Less" disabled={l.quantity <= 1} onClick={() => setQty(l.product_id, l.quantity - 1)}><Minus size={15} /></button>
                  <output>{l.quantity}</output>
                  <button type="button" aria-label="More" onClick={() => setQty(l.product_id, l.quantity + 1)}><Plus size={15} /></button>
                </div>
                <b className="co-sub">{etb(unitPrice(l, l.quantity) * l.quantity)}</b>
                <button type="button" className="co-x" aria-label={`Remove ${l.p.name}`} onClick={() => remove(l.product_id)}><Trash2 size={16} /></button>
              </div>
            ))}
            {missing > 0 && <p className="co-note warn">{missing} {missing === 1 ? "product is" : "products are"} no longer available and {missing === 1 ? "was" : "were"} removed from this order.</p>}
          </section>

          <section className="co-card co-c" aria-labelledby="co-who">
            <h2 id="co-who" className="co-sr">Delivery</h2>
            <div className="co-fields">
              <div className="co-f wide"><User size={20} aria-hidden="true" /><input name="name" aria-label="Full name" placeholder="Full name" required minLength={2} maxLength={120} autoComplete="name" defaultValue={meta.full_name ?? ""} /></div>
              <div className="co-f"><Phone size={20} aria-hidden="true" /><input name="phone" aria-label="Phone" placeholder="Phone" required type="tel" inputMode="tel" maxLength={20} autoComplete="tel" defaultValue={meta.phone ?? ""} /></div>
              <div className="co-f"><Mail size={20} aria-hidden="true" /><input name="email" aria-label="Email (optional)" placeholder="Email" type="email" maxLength={160} autoComplete="email" defaultValue={session?.user.email ?? ""} /></div>
              <CityPicker bare cities={cities} value={cityPick} onChange={v => { cityTouched.current = true; setAutoCity(false); setCityPick(v); }} />
              {autoCity && cityPick.city && <p className="co-note wide">City set from your location. Now choose your area.</p>}
              {courier && (
                <div className="wide co-cour">
                  <p className="co-cour-h"><Truck size={16} aria-hidden="true" /> <b>{bus ? "Sent by bus / transport" : "Delivered by courier"}</b><span>{etb(Number(cityRow0?.courierFee ?? 0))} added to your total</span></p>
                  {couriers.length > 0 && (
                    <div className="co-cour-list" role="radiogroup" aria-label={bus ? "Transport company" : "Courier company"}>
                      {couriers.map(k => (
                        <label key={k.id} className={`co-cour-opt${courierId === k.id ? " on" : ""}`}>
                          <input type="radio" name="courier" checked={courierId === k.id} onChange={() => setCourierId(k.id)} />
                          <span className="co-cour-ic"><Truck size={18} aria-hidden="true" /></span>
                          <span className="co-cour-t"><b>{k.name}</b>{(k.phone || k.note) && <small>{[k.phone, k.note].filter(Boolean).join(" · ")}</small>}</span>
                          <span className="co-cour-dot" aria-hidden="true" />
                        </label>))}
                    </div>)}
                  <p className="co-cour-note">{cityRow0?.courierNote ? `${cityRow0.courierNote} · ` : ""}{bus ? "We send your order with the transport company. They call you on your phone number when it arrives, and you collect it at their station." : "The courier company will call you on your phone number to arrange delivery."}</p>
                </div>)}
              <div className="wide co-pin" hidden={courier}>
                <ShareLocation compact fix={where} onFix={f => { setWhere(f); guessCity(f); }} onDraft={guessCity} label="Share my delivery location" doneLabel="Delivery location saved" maxAccuracy={60} center={townCenter(cities.find(c => c.id === cityPick.city)?.name)} />
              </div>
              <div className="co-f wide" hidden={courier}><MessageSquare size={20} aria-hidden="true" /><input name="notes" aria-label="Delivery note (optional)" placeholder="Note for the driver (landmark, gate)" maxLength={500} /></div>
              <div className="honeypot" aria-hidden="true"><label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label></div>
            </div>
          </section>

          <section className="co-card co-c" aria-labelledby="co-pay">
            <h2 id="co-pay">Pay with</h2>
            <div className="co-methods" role="radiogroup" aria-label="Payment method">
              {opts?.bank && (
                <label className={`co-method${method === "bank_transfer" ? " on" : ""}`}>
                  <input type="radio" name="method" aria-label="Bank transfer" checked={method === "bank_transfer"} onChange={() => setMethod("bank_transfer")} />
                  <span className="co-mi"><Landmark /></span><b>Bank</b>
                </label>)}
              {opts?.telebirr && (
                <label className={`co-method${method === "telebirr" ? " on" : ""}`}>
                  <input type="radio" name="method" aria-label="Telebirr" checked={method === "telebirr"} onChange={() => setMethod("telebirr")} />
                  <span className="co-mi"><Smartphone /></span><b>Telebirr</b>
                </label>)}
              {opts?.ebirr && (
                <label className={`co-method${method === "ebirr" ? " on" : ""}`}>
                  <input type="radio" name="method" aria-label="eBirr" checked={method === "ebirr"} onChange={() => setMethod("ebirr")} />
                  <span className="co-mi"><Wallet /></span><b>eBirr</b>
                </label>)}
              {opts?.cod && !courier && (
                <label className={`co-method${method === "cod" ? " on" : ""}`}>
                  <input type="radio" name="method" aria-label="Cash on Delivery" checked={method === "cod"} onChange={() => setMethod("cod")} />
                  <span className="co-mi"><Banknote /></span><b>Cash</b>
                </label>)}
            </div>
            {method && !acct && <p className="co-pay-hint" aria-live="polite">{PAY_HINT[method]}</p>}
            {method && acct && (
              <div className="co-payin" aria-live="polite">
                <p className="co-payin-h">Send <b>{etb(sub + fee)}</b> to this account</p>
                <div className="co-kv"><span className="co-ic"><Landmark size={20} /></span><div><small>Pay to</small><b>{acct.bank_name}</b>{acct.account_name && <small>{acct.account_name}</small>}</div></div>
                <div className="co-kv"><span className="co-ic"><Hash size={20} /></span><div><small>Account</small><b>{acct.account_number}</b></div><Copy1 text={acct.account_number} label="account number" /></div>
                <div className="co-kv"><span className="co-ic"><Wallet size={20} /></span><div><small>Amount</small><b className="big">{etb(sub + fee)}</b></div><Copy1 text={String(sub + fee)} label="amount" /></div>
                {acct.note && <p className="co-note">{acct.note}</p>}
                <p className="co-payin-h2">Then attach your receipt <span>(you can also add it later)</span></p>
                <label className={`co-drop${receipt ? " has" : ""}`}>
                  <FileUp size={22} aria-hidden="true" />
                  <span>{receipt ? receipt.name : "Receipt"}</span>
                  {receipt && <em>{(receipt.size / 1048576).toFixed(1)} MB</em>}
                  <input type="file" aria-label="Payment receipt (photo, screenshot or PDF)" accept="image/*,application/pdf" onChange={e => setReceipt(e.target.files?.[0] ?? null)} />
                </label>
                <input className="co-ref" name="txn" aria-label="Transaction reference (optional)" maxLength={40} autoComplete="off" placeholder="Reference (optional)" />
              </div>)}
          </section>
        </div>

        <aside className="co-col co-aside">
          <section className={`co-card co-total${showSum ? " open" : ""}`} aria-label="Order total">
            <button type="button" className="co-sumtoggle" aria-expanded={showSum} onClick={() => setShowSum(v => !v)}><span>Total <ChevronUp size={16} aria-hidden="true" /></span><b>{etb(sub + fee)}</b></button>
            <h2 className="co-sumh">Total</h2>
            <dl>
              <div><dt>Items</dt><dd>{etb(sub + saved)}</dd></div>
              {saved > 0 && <div className="save"><dt>Discount</dt><dd>− {etb(saved)}</dd></div>}
              <div><dt>{courier ? (bus ? "Bus transport" : "Courier delivery") : "Delivery"}{quote?.source === "distance" && quote.distanceKm ? <small className="co-km"> · {quote.distanceKm} km</small> : null}</dt><dd>{fee > 0 ? etb(fee) : "Free"}</dd></div>
              {quote?.needsLocation && <p className="co-note co-hint">Share your location to see the exact delivery fee for your address.</p>}
              <div className="sum"><dt>Total</dt><dd>{etb(sub + fee)}</dd></div>
            </dl>
            <p className="co-note co-final">The final total is confirmed by Ashawa Online when you place the order.</p>
            {error && <p className="co-err" role="alert">{error}</p>}
            <button className="btn green co-confirm" type="submit" disabled={busy || !method}>{busy ? <><Loader2 className="co-spin" /> Placing order…</> : "Confirm order"}</button>
          </section>
        </aside>
      </form>
    </CoShell>
  );
}
