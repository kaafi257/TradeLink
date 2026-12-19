import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Building2, CheckCircle2, ChevronLeft, MapPin, ClipboardCheck, FileText, ImagePlus, Loader2, Lock, ShieldCheck, Store, Upload, UserRound, X } from "lucide-react";
import { Brand } from "../../components/Brand";
import { TURNSTILE_SITE_KEY, Turnstile } from "../../components/Turnstile";
import { isSupabaseConfigured, requireSupabase, supabase, type BusinessType, type PublicIndustry, type SupplierDocument } from "../../lib/supabase";
import ShareLocation from "../../components/ShareLocation";
import LocationField from "../../components/location/LocationField";
import type { Fix } from "../../lib/gps";
import { DOC_ACCEPT, LOGO_ACCEPT, MAX_DOCS, checkDoc, checkLogo, uploadDocument, uploadLogo } from "./files";
import "./supplier.css";

export const BUSINESS_TYPES: { id: BusinessType; label: string }[] = [
  { id: "manufacturer", label: "Manufacturer / producer" }, { id: "wholesaler", label: "Wholesaler" }, { id: "distributor", label: "Distributor" },
  { id: "importer", label: "Importer" }, { id: "retailer", label: "Retailer" }, { id: "farmer", label: "Farmer / grower" },
  { id: "service", label: "Service provider" }, { id: "other", label: "Other" },
];

/** The function answers errors as JSON {error}; supabase-js hides that inside error.context. */
async function functionError(err: unknown): Promise<string> {
  const ctx = (err as { context?: Response } | null)?.context;
  if (ctx && typeof ctx.json === "function") {
    try { const b = await ctx.json(); if (typeof b?.error === "string") return b.error; } catch { /* fall through */ }
  }
  const msg = (err as { message?: string } | null)?.message ?? "";
  if (/failed to send|fetch|not found|404/i.test(msg)) return "Supplier registration is not available yet. Please contact Ashawa Online.";
  return msg || "Registration failed. Please try again.";
}

const STEPS = [
  { Icon: ClipboardCheck, title: "Register", text: "Tell us about your business." },
  { Icon: ShieldCheck, title: "We review", text: "Ashawa Online checks your application." },
  { Icon: Store, title: "Start selling", text: "Sign in once approved." },
];

export default function SupplierRegister() {
  const navigate = useNavigate();
  const [industries, setIndustries] = useState<PublicIndustry[]>([]);
  const [industryId, setIndustryId] = useState("");
  const [bizType, setBizType] = useState("");
  const [logo, setLogo] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [previewBad, setPreviewBad] = useState(false);
  const [docs, setDocs] = useState<File[]>([]);
  const [shop, setShop] = useState<Fix | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ warnings: string[] } | null>(null);
  const logoInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<1 | 2>(1);
  const step1 = useRef<HTMLDivElement>(null);
  const step2 = useRef<HTMLDivElement>(null);
  /** Checks the fields of one step and shows the browser's own message on the first one that is wrong. */
  const stepOk = (box: HTMLDivElement | null) => {
    for (const el of Array.from(box?.querySelectorAll<HTMLInputElement>("input,select,textarea") ?? [])) if (!el.checkValidity()) { el.reportValidity(); return false; }
    return true;
  };
  const goNext = () => {
    setError("");
    if (!stepOk(step1.current)) return;
    if (!industryId) { setError("Please choose your industry."); return; }
    if (!shop) { setError("Please press \"Share my shop location\" while you are inside your shop."); return; }
    setStep(2); window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    if (!supabase) return;
    void supabase.from("public_industries").select("*").order("sort_order").order("name").then(r => { if (!r.error) setIndustries((r.data ?? []) as PublicIndustry[]); });
  }, []);
  useEffect(() => {
    if (!logo) { setLogoPreview(null); return undefined; }
    const url = URL.createObjectURL(logo);
    setLogoPreview(url); setPreviewBad(false);
    return () => { URL.revokeObjectURL(url); };
  }, [logo]);

  const pickLogo = (f: File | undefined) => {
    if (!f) return;
    const problem = checkLogo(f);
    if (problem) { setError(problem); return; }
    setError(""); setLogo(f);
  };
  const addDocs = (list: FileList | null) => {
    if (!list) return;
    const next = [...docs];
    for (const f of Array.from(list)) {
      const problem = checkDoc(f);
      if (problem) { setError(problem); return; }
      if (next.length >= MAX_DOCS) { setError(`You can attach up to ${MAX_DOCS} documents.`); break; }
      if (!next.some(d => d.name === f.name && d.size === f.size)) next.push(f);
    }
    setDocs(next);
  };

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");
    if (step === 1) { goNext(); return; }
    if (!stepOk(step2.current)) return;
    const f = new FormData(e.currentTarget);
    const g = (k: string) => String(f.get(k) ?? "").trim();
    if (g("password") !== String(f.get("password2") ?? "")) { setError("The two passwords do not match."); return; }
    if (!industryId && !g("industry_id")) { setError("Please choose your industry."); return; }
    if (!shop) { setError("Please press \"Share my shop location\" while you are inside your shop."); return; }
    if (TURNSTILE_SITE_KEY && !token) { setError("Please complete the security check."); return; }
    setBusy(true);
    try {
      const db = requireSupabase();
      const body = {
        business_name: g("business_name"), industry_id: industryId || g("industry_id"), business_type: bizType || g("business_type"), location: g("location"), address: g("address"), about: g("about"),
        owner_name: g("owner_name"), phone: g("phone"), email: g("email"), password: String(f.get("password") ?? ""), website: g("website"), token,
      };
      const { data, error: fnError } = await db.functions.invoke("register-supplier", { body });
      if (fnError) throw new Error(await functionError(fnError));
      if (data?.error) throw new Error(String(data.error));

      // Signed in as the new supplier, the files go straight into their own private folder.
      const warnings: string[] = [];
      const supplierId = data?.supplier_id as string | undefined;
      const signIn = await db.auth.signInWithPassword({ email: body.email, password: body.password });
      if (signIn.error || !supplierId) {
        if (logo || docs.length) warnings.push("Your files could not be uploaded yet. Sign in and add them from Business profile.");
      } else {
        const { error: locErr } = await db.rpc("supplier_set_shop_location", { p_lat: shop.lat, p_lng: shop.lng, p_accuracy: shop.accuracy });
        if (locErr) warnings.push("Your shop location could not be saved yet. Add it from Business profile.");
        const patch: { logo_path?: string; documents?: SupplierDocument[] } = {};
        if (logo) { try { patch.logo_path = await uploadLogo(supplierId, logo); } catch (err) { warnings.push(`Logo: ${(err as Error).message}`); } }
        const uploaded: SupplierDocument[] = [];
        for (const d of docs) { try { uploaded.push(await uploadDocument(supplierId, d)); } catch (err) { warnings.push((err as Error).message); } }
        if (uploaded.length) patch.documents = uploaded;
        if (patch.logo_path || patch.documents) {
          const { error: upErr } = await db.from("suppliers").update(patch).eq("id", supplierId);
          if (upErr) warnings.push("Your files were uploaded but could not be attached. Add them again from Business profile.");
        }
      }
      setDone({ warnings });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed. Please try again.");
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <div className="sp sp-auth"><div className="sp-auth-card sp-done">
        <CheckCircle2 size={44} className="ok" />
        <h1>Application received</h1>
        <p>Thank you. Ashawa Online will review your business. You can sign in at any time to see the status. You will be able to publish products once your account is approved.</p>
        {done.warnings.length > 0 && <ul className="sp-warn">{done.warnings.map(w => <li key={w}>{w}</li>)}</ul>}
        <button className="sp-btn primary" onClick={() => navigate("/supplier")}>Go to my portal</button>
      </div></div>
    );
  }

  return (
    <div className="sp sp-auth sp-reg">
      <aside className="sp-auth-side">
        <Brand light />
        <h1>Sell your products on Ashawa Online</h1>
        <p>Reach individual and business buyers across industries. Register your business and we will review it.</p>
        <ol>{STEPS.map(({ Icon, title, text }, i) => <li key={title}><span><Icon size={18} /></span><div><b>{i + 1}. {title}</b><small>{text}</small></div></li>)}</ol>
      </aside>
      <main className="sp-auth-main">
        <div className="sp-m-head"><span className="pill"><Brand /></span><h1>Become a supplier</h1><p>Two quick steps.</p></div>
        <form className="sp-auth-card" onSubmit={e => void submit(e)} noValidate>
          <h2>Supplier registration</h2>
          <div className="sp-tabs" role="tablist" aria-label="Registration steps">
            <button type="button" role="tab" aria-selected={step === 1} className={step === 1 ? "on" : ""} onClick={() => setStep(1)}><Building2 size={16} /> 1 · Business</button>
            <button type="button" role="tab" aria-selected={step === 2} className={step === 2 ? "on" : ""} onClick={() => { if (step === 1) goNext(); }}><UserRound size={16} /> 2 · Owner</button>
          </div>
          {!isSupabaseConfigured && <p className="sp-note warn">Supabase is not configured yet.</p>}

          <div ref={step1} className={`sp-step ${step === 1 ? "" : "sp-hide"}`}>
          <fieldset>
            <legend><Building2 size={16} /> Business</legend>
            <label>Business name<input name="business_name" required minLength={2} maxLength={80} autoComplete="organization" /></label>
            <div className="row">
              <label>Industry
                <select name="industry_id" required value={industryId} onChange={e => setIndustryId(e.target.value)}>
                  <option value="" disabled>Choose an industry</option>
                  {industries.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
                </select>
              </label>
              <label>Business type
                <select name="business_type" required value={bizType} onChange={e => setBizType(e.target.value)}>
                  <option value="" disabled>Choose a type</option>
                  {BUSINESS_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </label>
            </div>
            <div className="row">
              <LocationField name="location" label="City" />
              <label>Street<input name="address" maxLength={200} autoComplete="street-address" placeholder="Optional" /></label>
            </div>
            <label>About<textarea name="about" required minLength={10} maxLength={300} rows={3} placeholder="What you sell and who you serve" /></label>
          </fieldset>

          <fieldset>
            <legend><MapPin size={16} /> Shop location</legend>
            <ShareLocation className="sp-loc" compact fix={shop} onFix={setShop} label="Share my shop location" doneLabel="Shop location saved" />
            <p className="sp-hint"><Lock size={13} /> Stand in your shop with GPS on. Only drivers see it.</p>
          </fieldset>
          </div>

          <div ref={step2} className={`sp-step ${step === 2 ? "" : "sp-hide"}`}>

          <fieldset>
            <legend><UserRound size={16} /> Owner and login</legend>
            <label>Full name<input name="owner_name" required minLength={2} maxLength={120} autoComplete="name" /></label>
            <div className="row">
              <label>Phone<input name="phone" type="tel" required minLength={6} maxLength={40} autoComplete="tel" placeholder="+251…" /></label>
              <label>Email<input name="email" type="email" required maxLength={160} autoComplete="email" /></label>
            </div>
            <div className="row">
              <label>Password<input name="password" type="password" required minLength={8} maxLength={72} autoComplete="new-password" /></label>
              <label>Repeat<input name="password2" type="password" required minLength={8} maxLength={72} autoComplete="new-password" /></label>
            </div>
          </fieldset>

          <fieldset>
            <legend><ImagePlus size={16} /> Logo and documents <em>(optional)</em></legend>
            <div className="sp-files">
              <div className="sp-logo-pick">
                <button type="button" className="sp-logo-box" onClick={() => logoInput.current?.click()} aria-label="Choose a logo">
                  {logoPreview && !previewBad ? <img src={logoPreview} alt="Logo preview" onError={() => setPreviewBad(true)} /> : <ImagePlus size={24} />}
                </button>
                <div><b>Business logo</b><small>{logo ? logo.name : "Optional"}</small>
                  {logo && <button type="button" className="sp-link" onClick={() => setLogo(null)}>Remove</button>}</div>
                <input ref={logoInput} type="file" accept={LOGO_ACCEPT} hidden onChange={e => { pickLogo(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              <div className="sp-docs">
                <button type="button" className="sp-btn line sm" onClick={() => docInput.current?.click()}><Upload size={15} /> Add documents</button>
                <small>Licence, tax or ID · 5 MB each</small>
                <input ref={docInput} type="file" accept={DOC_ACCEPT} multiple hidden onChange={e => { addDocs(e.target.files); e.target.value = ""; }} />
                {docs.length > 0 && <ul>{docs.map(d => <li key={d.name + d.size}><FileText size={14} /> <span>{d.name}</span><button type="button" aria-label={`Remove ${d.name}`} onClick={() => setDocs(l => l.filter(x => x !== d))}><X size={14} /></button></li>)}</ul>}
              </div>
            </div>
          </fieldset>
          <p className="sp-hint"><Lock size={13} /> Phone and email stay private.</p>
          </div>

          <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="sp-hp" />
          {TURNSTILE_SITE_KEY && <Turnstile onToken={setToken} />}
          {error && <p className="sp-note err" role="alert">{error}</p>}
          <div className="sp-nav">
            {step === 2 && <button type="button" className="sp-back" aria-label="Back to step 1" onClick={() => setStep(1)}><ChevronLeft size={22} /></button>}
            {step === 1
              ? <button className="sp-btn primary wide sp-go" type="button" onClick={goNext}>Continue</button>
              : <button className="sp-btn primary wide sp-go" type="submit" disabled={busy || !isSupabaseConfigured}>{busy ? <><Loader2 size={16} className="spin" /> Submitting…</> : "Submit application"}</button>}
          </div>
          <p className="sp-foot">Already registered? <Link to="/login">Sign in</Link> · <Link to="/">Back to Ashawa Online</Link></p>
        </form>
      </main>
    </div>
  );
}
