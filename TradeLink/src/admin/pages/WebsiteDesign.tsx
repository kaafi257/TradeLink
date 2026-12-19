import { useEffect, useState } from "react";
import { Image as ImageIcon, Layers, Navigation, Palette, Plus, Trash2, Type, Upload } from "lucide-react";
import { callRpc, useAction } from "../suite";
import { HEX, cleanUrl, useSiteSettings, type MenuLink } from "../../lib/siteSettings";
import { removePromoMedia, uploadPromoMedia } from "../../lib/promoMedia";
import "./websiteDesign.css";

type Part = "brand" | "hero" | "menu" | "footer";
const PARTS: { id: Part; label: string; icon: JSX.Element }[] = [
  { id: "brand", label: "Brand", icon: <Palette size={16} /> },
  { id: "hero", label: "Hero", icon: <Type size={16} /> },
  { id: "menu", label: "Menu", icon: <Navigation size={16} /> },
  { id: "footer", label: "Footer", icon: <Layers size={16} /> },
];
const DEFAULTS = { main: "#0e2a40", accent: "#0b5d99", soft: "#e9f2fb" };

function useSave(reload: () => void) {
  const { busy, run } = useAction();
  return { busy, save: (key: string, value: unknown, msg: string, draft = false) => run(async () => { await callRpc(draft ? "save_site_draft" : "set_site_setting", { p_key: key, p_value: value }); reload(); }, draft ? "Saved as a draft. Publish it in Changes." : msg) };
}

export function DesignTab({ edit }: { edit: boolean }) {
  const [part, setPart] = useState<Part>("brand");
  return (
    <div className="wd">
      <div className="wd-seg" role="tablist" aria-label="Design sections">
        {PARTS.map(p => <button key={p.id} role="tab" aria-selected={part === p.id} className={part === p.id ? "on" : ""} onClick={() => setPart(p.id)}>{p.icon}{p.label}</button>)}
      </div>
      {part === "brand" && <BrandPart edit={edit} />}
      {part === "hero" && <HeroPart edit={edit} />}
      {part === "menu" && <MenuPart edit={edit} />}
      {part === "footer" && <FooterPart edit={edit} />}
      {!edit && <p className="su-muted">You can look but not change. Ask the owner for the website permission.</p>}
    </div>
  );
}

function Pick({ label, value, onChange, disabled }: { label: string; value: string; onChange: (v: string) => void; disabled: boolean }) {
  const ok = HEX.test(value);
  return (
    <div className="wd-col">
      <i style={{ background: ok ? value : "#fff" }} />
      <span>{label}</span>
      <div className="wd-hex">
        <input type="color" aria-label={`${label} colour`} disabled={disabled} value={ok ? value : "#000000"} onChange={e => onChange(e.target.value)} />
        <input aria-label={`${label} code`} disabled={disabled} value={value} maxLength={7} onChange={e => onChange(e.target.value)} />
      </div>
    </div>
  );
}

function BrandPart({ edit }: { edit: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const up = useAction();
  const [logo, setLogo] = useState(""); const [fav, setFav] = useState("");
  const [main, setMain] = useState(DEFAULTS.main); const [accent, setAccent] = useState(DEFAULTS.accent); const [soft, setSoft] = useState(DEFAULTS.soft);
  useEffect(() => { const b = settings.brand; setLogo(b.logo ?? ""); setFav(b.favicon ?? ""); setMain(b.main || DEFAULTS.main); setAccent(b.accent || DEFAULTS.accent); setSoft(b.soft || DEFAULTS.soft); }, [settings.brand]);
  const pickFile = (set: (u: string) => void, prev: string) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    void up.run(async () => {
      if (!f.type.startsWith("image/")) throw new Error("Choose a picture (PNG, JPG or WebP).");
      const url = await uploadPromoMedia(f); set(url); if (prev) void removePromoMedia(prev);
    }, "Picture added. Press Save brand to use it.");
  };
  const valid = [main, accent, soft].every(c => HEX.test(c));
  const saveAll = (draft = false) => {
    if (!valid) return;
    void save("brand", { logo, favicon: fav, main, accent, soft }, "Brand saved.", draft);
  };
  return (
    <div className="wd-grid">
      <div className="su-card">
        <h3><span>Logo and favicon</span></h3>
        <div className="wd-two">
          <div className="wd-drop"><div className="wd-prev">{logo ? <img src={logo} alt="Logo" /> : <img src="/brand/logo-full.png?v=ash1" alt="Ashawa Online logo" />}</div>
            {edit && <div className="su-row"><label className="btn ghost wd-file"><Upload size={15} />{logo ? "Replace" : "Upload logo"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={up.busy} onChange={pickFile(setLogo, logo)} /></label>{logo && <button className="su-ico-btn" onClick={() => setLogo("")}>Use default</button>}</div>}</div>
          <div className="wd-drop"><div className="wd-prev sm">{fav ? <img src={fav} alt="Favicon" /> : <img src="/favicon.png" alt="Favicon" />}</div>
            {edit && <div className="su-row"><label className="btn ghost wd-file"><Upload size={15} />{fav ? "Replace" : "Upload favicon"}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={up.busy} onChange={pickFile(setFav, fav)} /></label>{fav && <button className="su-ico-btn" onClick={() => setFav("")}>Use default</button>}</div>}</div>
        </div>
        <h3><span>Colours</span></h3>
        <div className="wd-cols">
          <Pick label="Main" value={main} onChange={setMain} disabled={!edit} />
          <Pick label="Accent" value={accent} onChange={setAccent} disabled={!edit} />
          <Pick label="Soft" value={soft} onChange={setSoft} disabled={!edit} />
        </div>
        {!valid && <p className="wd-bad">Use a colour code like #0e2a40.</p>}
        {edit && <div className="su-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" onClick={() => { setMain(DEFAULTS.main); setAccent(DEFAULTS.accent); setSoft(DEFAULTS.soft); }}>Reset colours</button>
          <button className="btn ghost" disabled={busy || up.busy || !valid} onClick={() => saveAll(true)}>Save draft</button>
          <button className="btn green" disabled={busy || up.busy || !valid} onClick={() => saveAll()}>Save brand</button></div>}
      </div>
      <div className="su-card">
        <h3><span>Live samples</span></h3>
        <div className="wd-tab">{fav ? <img src={fav} alt="" /> : <ImageIcon size={14} />}<span>Ashawa Online</span></div>
        <div className="wd-sample" style={{ ["--m" as string]: HEX.test(main) ? main : DEFAULTS.main, ["--a" as string]: HEX.test(accent) ? accent : DEFAULTS.accent, ["--s" as string]: HEX.test(soft) ? soft : DEFAULTS.soft }}>
          <div className="r"><i className="m">Shop now</i><i className="o">Request a quote</i></div>
          <div className="r"><span className="t">Wholesale</span><span className="t">Verified</span></div>
          <div className="c">Sample product card</div>
          <div className="f"><b>Footer</b><small>Shop · Marketplace · Contact</small></div>
        </div>
        <p className="su-muted">Colours apply to the public website only. The admin keeps its own look.</p>
      </div>
    </div>
  );
}

function HeroPart({ edit }: { edit: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [title, setTitle] = useState(""); const [shop, setShop] = useState(""); const [quote, setQuote] = useState("");
  useEffect(() => { const h = settings.hero; setTitle(h.title ?? ""); setShop(h.shop ?? ""); setQuote(h.quote ?? ""); }, [settings.hero]);
  return (
    <div className="wd-grid">
      <div className="su-card">
        <h3><span>Hero</span></h3>
        <label className="wd-f">Headline<input disabled={!edit} maxLength={90} value={title} onChange={e => setTitle(e.target.value)} placeholder="Wholesale and retail. In one place." /></label>
        <div className="wd-two">
          <label className="wd-f">Main button<input disabled={!edit} maxLength={24} value={shop} onChange={e => setShop(e.target.value)} placeholder="Shop now" /></label>
          <label className="wd-f">Second button<input disabled={!edit} maxLength={24} value={quote} onChange={e => setQuote(e.target.value)} placeholder="Request a quote" /></label>
        </div>
        <p className="su-muted">Leave a box empty to keep the default text. Pictures and promotions on the hero stay in the Homepage tab.</p>
        {edit && <div className="su-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" disabled={busy} onClick={() => { setTitle(""); setShop(""); setQuote(""); }}>Reset</button>
          <button className="btn ghost" disabled={busy} onClick={() => void save("hero", { title: title.trim(), shop: shop.trim(), quote: quote.trim() }, "Hero saved.", true)}>Save draft</button>
          <button className="btn green" disabled={busy} onClick={() => void save("hero", { title: title.trim(), shop: shop.trim(), quote: quote.trim() }, "Hero saved.")}>Save hero</button></div>}
      </div>
      <div className="su-card"><h3><span>Preview</span></h3>
        <div className="wd-hero"><b>{title.trim() || "Wholesale and retail. In one place."}</b><div><i>{shop.trim() || "Shop now"}</i><i className="o">{quote.trim() || "Request a quote"}</i></div></div></div>
    </div>
  );
}

function LinkRows({ rows, setRows, edit, max }: { rows: MenuLink[]; setRows: (r: MenuLink[]) => void; edit: boolean; max: number }) {
  const set = (i: number, k: keyof MenuLink, v: string) => setRows(rows.map((r, n) => n === i ? { ...r, [k]: v } : r));
  return (
    <div className="wd-links">
      {rows.map((r, i) => (
        <div className="wd-link" key={i}>
          <input aria-label="Link name" disabled={!edit} maxLength={24} value={r.label} placeholder="Name" onChange={e => set(i, "label", e.target.value)} />
          <input aria-label="Link address" disabled={!edit} maxLength={300} value={r.url} placeholder="https://… or /p/about" onChange={e => set(i, "url", e.target.value)} className={r.url && !cleanUrl(r.url) ? "bad" : ""} />
          {edit && <button className="su-ico-btn bad" aria-label="Remove link" onClick={() => setRows(rows.filter((_, n) => n !== i))}><Trash2 size={14} /></button>}
        </div>
      ))}
      {edit && rows.length < max && <button className="su-ico-btn" onClick={() => setRows([...rows, { label: "", url: "" }])}><Plus size={14} />Add a link</button>}
    </div>
  );
}
const goodLinks = (rows: MenuLink[]) => rows.map(r => ({ label: r.label.trim(), url: cleanUrl(r.url) })).filter(r => r.label && r.url);
const hasBad = (rows: MenuLink[]) => rows.some(r => (r.label.trim() || r.url.trim()) && (!r.label.trim() || !cleanUrl(r.url)));

const MENU_ITEMS = [{ id: "wholesale", d: "Wholesale" }, { id: "new", d: "New" }, { id: "quote", d: "Get a quote" }];
function MenuPart({ edit }: { edit: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [hidden, setHidden] = useState<string[]>([]); const [labels, setLabels] = useState<Record<string, string>>({}); const [custom, setCustom] = useState<MenuLink[]>([]);
  useEffect(() => { const m = settings.menu; setHidden(m.hidden ?? []); setLabels(m.labels ?? {}); setCustom(m.custom ?? []); }, [settings.menu]);
  const shown = MENU_ITEMS.filter(i => !hidden.includes(i.id)).map(i => labels[i.id]?.trim() || i.d);
  const bad = hasBad(custom);
  return (
    <div className="wd-grid">
      <div className="su-card">
        <h3><span>Top menu</span></h3>
        {MENU_ITEMS.map(i => (
          <div className="wd-link" key={i.id}>
            <input aria-label={`${i.d} name`} disabled={!edit} maxLength={24} value={labels[i.id] ?? ""} placeholder={i.d} onChange={e => setLabels({ ...labels, [i.id]: e.target.value })} />
            <label className="wd-sw"><input type="checkbox" disabled={!edit} checked={!hidden.includes(i.id)} onChange={e => setHidden(e.target.checked ? hidden.filter(h => h !== i.id) : [...hidden, i.id])} /><span>Show</span></label>
          </div>
        ))}
        <h3><span>Extra links</span></h3>
        <LinkRows rows={custom} setRows={setCustom} edit={edit} max={3} />
        {bad && <p className="wd-bad">Each extra link needs a name and a full address (https://…), a page like /p/about, mailto: or tel:.</p>}
        {edit && <div className="su-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" disabled={busy || bad} onClick={() => void save("menu", { hidden, labels: Object.fromEntries(Object.entries(labels).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])), custom: goodLinks(custom) }, "Menu saved.", true)}>Save draft</button>
          <button className="btn green" disabled={busy || bad} onClick={() => void save("menu", { hidden, labels: Object.fromEntries(Object.entries(labels).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()])), custom: goodLinks(custom) }, "Menu saved.")}>Save menu</button></div>}
      </div>
      <div className="su-card"><h3><span>Preview</span></h3>
        <div className="wd-menu"><span className="all">Categories</span>{shown.slice(0, 2).map(s => <span key={s}>{s}</span>)}{goodLinks(custom).map(l => <span key={l.label}>{l.label}</span>)}{shown.length > 2 && <span className="q">{shown[2]}</span>}</div></div>
    </div>
  );
}

const FOOT_ITEMS = [{ id: "shop", d: "Shop (departments)" }, { id: "marketplace", d: "Marketplace links" }, { id: "info", d: "Information pages" }];
function FooterPart({ edit }: { edit: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, save } = useSave(reload);
  const [hidden, setHidden] = useState<string[]>([]); const [title, setTitle] = useState(""); const [custom, setCustom] = useState<MenuLink[]>([]);
  useEffect(() => { const f = settings.footer; setHidden(f.hidden ?? []); setTitle(f.title ?? ""); setCustom(f.custom ?? []); }, [settings.footer]);
  const bad = hasBad(custom);
  return (
    <div className="wd-grid">
      <div className="su-card">
        <h3><span>Footer groups</span></h3>
        {FOOT_ITEMS.map(i => (
          <label className="wd-sw row" key={i.id}><input type="checkbox" disabled={!edit} checked={!hidden.includes(i.id)} onChange={e => setHidden(e.target.checked ? hidden.filter(h => h !== i.id) : [...hidden, i.id])} /><span>{i.d}</span></label>
        ))}
        <p className="su-muted">Contact details and social icons are set in Communication.</p>
        <h3><span>Your own group</span></h3>
        <label className="wd-f">Group name<input disabled={!edit} maxLength={24} value={title} onChange={e => setTitle(e.target.value)} placeholder="More" /></label>
        <LinkRows rows={custom} setRows={setCustom} edit={edit} max={6} />
        {bad && <p className="wd-bad">Each link needs a name and a full address (https://…), a page like /p/about, mailto: or tel:.</p>}
        {edit && <div className="su-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn ghost" disabled={busy || bad} onClick={() => void save("footer", { hidden, title: title.trim(), custom: goodLinks(custom) }, "Footer saved.", true)}>Save draft</button>
          <button className="btn green" disabled={busy || bad} onClick={() => void save("footer", { hidden, title: title.trim(), custom: goodLinks(custom) }, "Footer saved.")}>Save footer</button></div>}
      </div>
      <div className="su-card"><h3><span>Preview</span></h3>
        <div className="wd-foot">{FOOT_ITEMS.filter(i => !hidden.includes(i.id)).map(i => <div key={i.id}><b>{i.d.split(" (")[0]}</b></div>)}{goodLinks(custom).length > 0 && <div><b>{title.trim() || "More"}</b>{goodLinks(custom).map(l => <small key={l.label}>{l.label}</small>)}</div>}<div><b>Contact</b></div></div></div>
    </div>
  );
}
