import { useEffect, useMemo, useRef, useState } from "react";
import { Image as ImageIcon, CheckCircle2, Copy, Download, Pipette, Redo2, RotateCcw, Search, Sparkles, Trash2, TriangleAlert, Undo2, Upload, Wand2 } from "lucide-react";
import { callRpc, useAction } from "../suite";
import { HEX, loadSiteSettings, startPreview, useSiteSettings } from "../../lib/siteSettings";
import { COLOR_FIELDS, COLOR_GROUPS, COLOR_THEMES, defaultColors, sendColourPreview, type Colors } from "../../lib/siteColors";
import { contrast, readabilityIssues } from "../../lib/colourContrast";
import {
  PALETTE_STYLES, VISION_MODES, autoFixReadability, suggestFix, exportPalette, generatePalette, loadHistory, loadMine, normHex, parsePalette,
  pushHistory, saveMine, type PaletteStyle, type SavedPalette,
} from "../../lib/colourTools";
import { dominantColours, loadPixels } from "../../lib/logoColours";
import "./websiteColours.css";

const HEX_ALL = (v: Colors) => COLOR_FIELDS.every(f => HEX.test(v[f.key] ?? ""));
type Drafts = { drafts?: { key: string; value: Colors }[] };
type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };
const label = (k: string) => COLOR_FIELDS.find(f => f.key === k)?.label ?? k;
const when = (t: number) => new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Owner-only colour management: edit, preview, save a draft, publish, or go back to the Premium White default. */
export function ColoursTab({ owner }: { owner: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, run } = useAction();
  const [vals, setVals] = useState<Colors>(defaultColors);
  const [note, setNote] = useState("");
  const [past, setPast] = useState<Colors[]>([]);
  const [future, setFuture] = useState<Colors[]>([]);
  const [brand, setBrand] = useState("#102E50");
  const [pStyle, setPStyle] = useState<PaletteStyle>("classic");
  const [logoCols, setLogoCols] = useState<string[]>([]);
  const picRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  const [vision, setVision] = useState("none");
  const [wide, setWide] = useState(false);
  const [compare, setCompare] = useState<"draft" | "live" | "split">("draft");
  const [mine, setMine] = useState<SavedPalette[]>(loadMine);
  const [hist, setHist] = useState<SavedPalette[]>(loadHistory);
  const [pname, setPname] = useState("");
  const lastEdit = useRef<{ key: string; t: number }>({ key: "", t: 0 });
  const fileRef = useRef<HTMLInputElement>(null);
  const published = settings.colors;
  useEffect(() => {
    let on = true;
    void (async () => {
      let draft: Colors | undefined;
      try { const d = await callRpc<Drafts>("list_site_changes", {}); draft = d?.drafts?.find(x => x.key === "colors")?.value; } catch { /* drafts unavailable */ }
      if (!on) return;
      setVals({ ...defaultColors(), ...(draft ?? published) });
      setPast([]); setFuture([]);
      setNote(draft ? "Showing your saved draft. It is not live yet." : "");
    })();
    return () => { on = false; };
  }, [published]);

  useEffect(() => { if (HEX_ALL(vals)) sendColourPreview(vals); }, [vals]);

  const def = defaultColors();
  const live = useMemo<Colors>(() => ({ ...def, ...published }), [published]); // eslint-disable-line react-hooks/exhaustive-deps
  const issues = useMemo(() => readabilityIssues(vals), [vals]);
  const involved = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of issues) { if (i.fgKey) m.set(i.fgKey, i.label); m.set(i.bgKey, i.label); }
    return m;
  }, [issues]);
  const changed = useMemo(() => COLOR_FIELDS.filter(f => (vals[f.key] ?? "").toUpperCase() !== (live[f.key] ?? "").toUpperCase()), [vals, live]);

  if (!owner) return <div className="su-card"><h3><span>Colours</span></h3><p className="su-muted">Only the owner can change the website colours.</p></div>;

  /** Every edit goes through here so it can be undone. Quick drags on one colour count as a single step. */
  const commit = (next: Colors, key = "") => {
    const now = Date.now();
    if (!(key && lastEdit.current.key === key && now - lastEdit.current.t < 700)) setPast(p => [...p.slice(-49), vals]);
    lastEdit.current = { key, t: now };
    setFuture([]); setVals(next);
  };
  const undo = () => { if (!past.length) return; setFuture(f => [vals, ...f]); setVals(past[past.length - 1]); setPast(p => p.slice(0, -1)); lastEdit.current = { key: "", t: 0 }; };
  const redo = () => { if (!future.length) return; setPast(p => [...p, vals]); setVals(future[0]); setFuture(f => f.slice(1)); lastEdit.current = { key: "", t: 0 }; };
  const set = (k: string, v: string) => commit({ ...vals, [k]: v }, k);
  const valid = HEX_ALL(vals);
  const after = () => { reload(); void loadSiteSettings(true); };
  const draft = () => run(async () => { await callRpc("save_site_draft", { p_key: "colors", p_value: vals }); after(); }, "Saved as a draft. Visitors do not see it.");
  const publish = () => {
    if (issues.length && !window.confirm(`${issues.length} text colour${issues.length === 1 ? " is" : "s are"} hard to read (see Readability). Publish anyway?`)) return;
    return run(async () => { await callRpc("set_site_setting", { p_key: "colors", p_value: vals }); pushHistory(vals); setHist(loadHistory()); after(); setNote(""); }, "Published. Visitors now see these colours.");
  };
  const preview = () => { startPreview({ colors: vals }); window.open("/", "sl-shop-preview", "popup,width=480,height=860"); window.setTimeout(() => sendColourPreview(vals), 2500); };
  const restore = () => {
    if (!window.confirm("Restore the default Premium White colours for all visitors?")) return;
    void run(async () => { await callRpc("set_site_setting", { p_key: "colors", p_value: {} }); commit(defaultColors()); after(); setNote(""); }, "Default colours restored.");
  };
  const sameAs = (a: Colors, b: Colors) => COLOR_FIELDS.every(f => (a[f.key] ?? "").toUpperCase() === (b[f.key] ?? "").toUpperCase());
  /** Puts a whole palette into the draft, asking first when it would throw away edits that are not saved anywhere. */
  const applyAll = (next: Colors, what: string) => {
    if (sameAs(vals, next)) return;
    if (!sameAs(vals, live) && !window.confirm(`Replace the colours you are editing with ${what}? You can undo this. It stays a draft until you publish.`)) return;
    commit(next); setNote(`${what} applied to your draft. It is not live until you publish.`);
  };
  const themeVals = (t: (typeof COLOR_THEMES)[number]): Colors => ({ ...def, ...t.colors });
  const c = (k: string) => (HEX.test(vals[k] ?? "") ? vals[k] : def[k]);
  const cLive = (k: string) => (HEX.test(live[k] ?? "") ? live[k] : def[k]);

  /** Reads the main colours from a picture and puts the first into the brand colour box; the owner picks which one is the brand. */
  const fromPicture = async (src: string, revoke?: () => void) => {
    try {
      const cols = dominantColours(await loadPixels(src));
      if (!cols.length) { setNote("No clear colour found in that picture. Pick your brand colour by hand."); return; }
      setLogoCols(cols); setBrand(cols[0]);
      setNote("Colours found. Pick the one that is your brand, then press Create palette.");
    } catch { setNote("This picture could not be read. Choose the logo file from your computer instead."); }
    finally { revoke?.(); }
  };
  const useMyLogo = () => void fromPicture(settings.brand.logo || "/brand/logo-full.png?v=ash1");
  const usePicture = (f?: File) => { if (!f) return; const u = URL.createObjectURL(f); void fromPicture(u, () => URL.revokeObjectURL(u)); };
  const generate = () => { const b = normHex(brand); if (b) applyAll(autoFixReadability(generatePalette(b, pStyle)), "The generated palette"); };
  const fixOne = (key: string, to: string) => { commit({ ...vals, [key]: to }); setNote(`${label(key)} changed to ${to}. Undo if you prefer the original.`); };
  const fixAll = () => { commit(autoFixReadability(vals)); setNote("Hard-to-read colours were adjusted just enough. Undo if you prefer the original."); };
  const saveMyPalette = () => {
    const name = pname.trim() || `My colours ${mine.length + 1}`;
    const next = [{ id: String(Date.now()), name: name.slice(0, 40), at: Date.now(), colors: { ...vals } }, ...mine];
    setMine(next); saveMine(next); setPname(""); setNote(`Saved "${name}" in My palettes (this browser).`);
  };
  const delMine = (id: string) => { const next = mine.filter(m => m.id !== id); setMine(next); saveMine(next); };
  const download = () => {
    const url = URL.createObjectURL(new Blob([exportPalette(vals)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "ashawa-colours.json"; a.click(); URL.revokeObjectURL(url);
  };
  const copyJson = async () => { try { await navigator.clipboard.writeText(exportPalette(vals)); setNote("Colour file copied. Paste it anywhere to keep or share it."); } catch { setNote("Copy is not allowed here. Use Download instead."); } };
  const importFile = async (f?: File) => {
    if (!f) return;
    const p = parsePalette(await f.text());
    if (!p) { setNote("That file has no usable colours."); return; }
    applyAll({ ...vals, ...p.colors }, `"${p.name}"`);
  };
  const pick = async (k: string) => {
    const E = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;
    if (!E) return;
    try { const r = await new E().open(); set(k, r.sRGBHex.toUpperCase()); } catch { /* cancelled */ }
  };
  const canPick = typeof window !== "undefined" && "EyeDropper" in window;
  const ql = q.trim().toLowerCase();
  const vm = VISION_MODES.find(v => v.id === vision);
  const filter = vision === "grey" ? "grayscale(1)" : vm?.m ? "url(#wc-cvd)" : undefined;

  const mock = (c: (k: string) => string, w: boolean) => (
    <div className={`wc-pv${w ? " wide" : ""}`} style={{ background: c("background"), color: c("body"), filter }}>
      <div className="wc-top" style={{ background: c("topbar") }}>Wholesale and retail, one marketplace</div>
      <div className="wc-hd" style={{ background: c("header"), borderColor: c("border") }}>
        <b style={{ color: c("primary") }}>Ashawa</b>
        <span className="wc-nav" style={{ color: c("secondaryText") }}>Shop · Wholesale · Help</span>
        <i style={{ color: c("icon") }}>●</i>
      </div>
      <div className="wc-in" style={{ background: c("inputBg"), borderColor: c("border"), color: c("muted") }}>Search products</div>
      <div className="wc-bn" style={{ background: c("primary"), color: "#fff" }}>
        <b>Wholesale week</b><span style={{ background: c("promo"), color: "#1b1405" }}>-20%</span>
      </div>
      <div className="wc-sec" style={{ background: c("section") }}>
        <h4 style={{ color: c("heading") }}>Featured products</h4>
        <div className="wc-cards">
          {["Rice 25kg", "Sugar 50kg", ...(w ? ["Oil 20L", "Pasta 10kg"] : [])].map(n => (
            <div key={n} className="wc-card" style={{ background: c("card"), borderColor: c("border") }}>
              <span className="wc-new" style={{ background: c("badge"), color: c("badgeText") }}>NEW</span>
              <b style={{ color: c("heading") }}>{n}</b>
              <small style={{ color: c("secondaryText") }}>Dire Dawa</small>
              <strong className="wc-pr" style={{ color: c("price") }}>1,200 ETB</strong>
              <small style={{ color: c("stars"), letterSpacing: 1 }}>★★★★★ <span style={{ color: c("heart") }}>♥</span></small>
              <small style={{ color: c("muted") }}>In stock</small>
              <em style={{ background: c("addBtn"), color: c("addBtnText") }}>Add</em>
            </div>
          ))}
        </div>
        <div className="wc-st"><span style={{ color: c("success") }}>Success</span><span style={{ color: c("warning") }}>Warning</span><span style={{ color: c("error") }}>Error</span></div>
      </div>
      <div className="wc-pop" style={{ background: c("popupBg"), borderColor: c("border") }}>
        <b style={{ color: c("heading") }}>Product popup</b>
        <small style={{ color: c("secondaryText") }}>Brand · pack size</small>
        <strong style={{ color: c("price") }}>1,200 ETB</strong>
      </div>
      <div className="wc-bot" style={{ background: c("bottombar"), borderColor: c("border"), color: c("icon") }}><span>Home</span><span>Search</span><span>Request</span><span>Account</span></div>
      <div className="wc-ft" style={{ background: c("footer") }}>Footer<small style={{ color: c("footerLink") }}>About · Delivery · Contact</small></div>
      <span className="wc-pill" style={{ background: c("pill") }}>1 item · Send request</span>
    </div>
  );

  return (
    <div className="wc">
      <div className="wc-list">
        {note && <p className="su-muted" role="status">{note}</p>}

        <div className="su-card wc-bar">
          <div className="wc-tools">
            <button className="btn ghost" disabled={!past.length} onClick={undo}><Undo2 size={16} /> Undo</button>
            <button className="btn ghost" disabled={!future.length} onClick={redo}><Redo2 size={16} /> Redo</button>
            <button className="btn ghost" onClick={download}><Download size={16} /> Download</button>
            <button className="btn ghost" onClick={() => void copyJson()}><Copy size={16} /> Copy</button>
            <button className="btn ghost" onClick={() => fileRef.current?.click()}><Upload size={16} /> Import</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => { void importFile(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          <label className="wc-find"><Search size={16} aria-hidden="true" /><input aria-label="Find a colour" placeholder="Find a colour, for example button" value={q} onChange={e => setQ(e.target.value)} /></label>
        </div>

        <div className="su-card">
          <h3><span>Create from your brand colour</span></h3>
          <div className="wc-gen">
            <input type="color" aria-label="Brand colour" value={normHex(brand) || "#102E50"} onChange={e => setBrand(e.target.value.toUpperCase())} />
            <input aria-label="Brand colour code" value={brand} maxLength={7} onChange={e => setBrand(e.target.value)} onBlur={() => setBrand(normHex(brand) || "#102E50")} />
            <div className="wc-seg" role="group" aria-label="Palette style">
              {PALETTE_STYLES.map(s => <button key={s.id} type="button" className={pStyle === s.id ? "on" : ""} aria-pressed={pStyle === s.id} title={s.note} onClick={() => setPStyle(s.id)}>{s.name}</button>)}
            </div>
            <button className="btn green" onClick={generate} disabled={!normHex(brand)}><Sparkles size={16} /> Create palette</button>
          </div>
          <div className="wc-logo">
            <button className="btn ghost" type="button" onClick={useMyLogo}><ImageIcon size={16} /> Take colours from my logo</button>
            <button className="btn ghost" type="button" onClick={() => picRef.current?.click()}><Upload size={16} /> Choose a picture</button>
            <input ref={picRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={e => { usePicture(e.target.files?.[0]); e.target.value = ""; }} />
            {logoCols.length > 0 && <div className="wc-found" role="group" aria-label="Colours found in the picture">
              {logoCols.map(c => <button key={c} type="button" className={normHex(brand) === c ? "on" : ""} aria-pressed={normHex(brand) === c} aria-label={`Use ${c} as the brand colour`} title={c} style={{ background: c }} onClick={() => setBrand(c)} />)}
            </div>}
          </div>
          <p className="su-muted">Pick the one colour that is your brand. Backgrounds, text, buttons and bars are matched to it, and every text colour is checked for readability. Status colours and the promotion gold stay as they are.</p>
        </div>

        <div className="su-card">
          <h3><span>Ready-made themes</span></h3>
          <div className="wc-themes">
            {COLOR_THEMES.map(t => {
              const v = themeVals(t); const on = sameAs(vals, v);
              return (
                <button key={t.id} type="button" className={`wc-theme${on ? " on" : ""}`} aria-pressed={on} onClick={() => applyAll(v, `The ${t.name} theme`)}>
                  <span className="wc-sw">{["header", "primary", "accent", "background", "section"].map(k => <i key={k} style={{ background: v[k] }} />)}</span>
                  <b>{t.name}</b>
                </button>
              );
            })}
          </div>
          <p className="su-muted">A theme fills in all the colours below. You can change any of them afterwards. Nothing goes live until you press Publish changes.</p>
        </div>

        <div className="su-card">
          <h3><span>My palettes</span></h3>
          <div className="wc-save">
            <input aria-label="Palette name" placeholder="Name this palette" value={pname} maxLength={40} onChange={e => setPname(e.target.value)} />
            <button className="btn ghost" onClick={saveMyPalette}>Save current colours</button>
          </div>
          {mine.length === 0 ? <p className="su-muted">Save the colours you are editing to come back to them later. They stay in this browser.</p> : (
            <div className="wc-themes">
              {mine.map(m => (
                <div key={m.id} className="wc-theme wc-mine">
                  <button type="button" className="wc-pick" onClick={() => applyAll({ ...def, ...m.colors }, `"${m.name}"`)}>
                    <span className="wc-sw">{["header", "primary", "accent", "background", "section"].map(k => <i key={k} style={{ background: m.colors[k] ?? def[k] }} />)}</span>
                    <b>{m.name}</b>
                  </button>
                  <button className="wc-x" aria-label={`Delete ${m.name}`} title="Delete" onClick={() => delMine(m.id)}><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}
          {hist.length > 0 && <>
            <h4 className="wc-sub">Recently published</h4>
            <div className="wc-hist">
              {hist.map(h => (
                <button key={h.id} type="button" className="wc-h" onClick={() => applyAll({ ...def, ...h.colors }, `The colours published ${when(h.at)}`)}>
                  <span className="wc-sw">{["header", "primary", "accent", "background", "section"].map(k => <i key={k} style={{ background: h.colors[k] ?? def[k] }} />)}</span>
                  <small>{when(h.at)}</small>
                </button>
              ))}
            </div>
          </>}
        </div>

        {changed.length > 0 && (
          <div className="su-card">
            <h3><span>{changed.length} change{changed.length === 1 ? "" : "s"} not live</span><button className="btn ghost wc-mini" onClick={() => commit({ ...live })}>Revert all</button></h3>
            <ul className="wc-chg">
              {changed.map(f => (
                <li key={f.key}>
                  <span className="wc-name">{f.label}</span>
                  <i style={{ background: live[f.key] }} title={`Live: ${live[f.key]}`} />
                  <span aria-hidden="true">→</span>
                  <i style={{ background: HEX.test(vals[f.key] ?? "") ? vals[f.key] : "transparent" }} title={`Now: ${vals[f.key]}`} />
                  <button className="wc-reset" aria-label={`Revert ${f.label} to live`} title="Revert to live" onClick={() => set(f.key, live[f.key])}><Undo2 size={15} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {COLOR_GROUPS.map(g => {
          const rows = COLOR_FIELDS.filter(f => f.group === g.id && (!ql || f.label.toLowerCase().includes(ql) || f.key.toLowerCase().includes(ql) || g.label.toLowerCase().includes(ql)));
          if (!rows.length) return null;
          return (
            <div className="su-card" key={g.id}>
              <h3><span>{g.label}</span></h3>
              {rows.map(f => {
                const ok = HEX.test(vals[f.key] ?? "");
                const warn = involved.get(f.key);
                const diff = (vals[f.key] ?? "").toUpperCase() !== (live[f.key] ?? "").toUpperCase();
                return (
                  <div className={`wc-row${canPick ? " eye" : ""}`} key={f.key}>
                    <span className="wc-name">
                      <span>{diff && <i className="wc-dot" title="Changed, not live yet" />}{f.label}</span>
                      {warn && <small className="wc-warn"><TriangleAlert size={11} aria-hidden="true" /> Hard to read: {warn}</small>}
                      {f.vars.length === 0 && !f.live && <small>Preview only for now</small>}
                    </span>
                    <input type="color" aria-label={`${f.label} colour`} value={ok ? vals[f.key] : def[f.key]} onChange={e => set(f.key, e.target.value.toUpperCase())} />
                    <input className={ok ? "" : "bad"} aria-label={`${f.label} code`} value={vals[f.key] ?? ""} maxLength={7} onChange={e => set(f.key, e.target.value)} onBlur={e => { const n = normHex(e.target.value); if (n && n !== vals[f.key]) set(f.key, n); }} />
                    {canPick && <button className="wc-reset" aria-label={`Pick ${f.label} from the screen`} title="Pick a colour from anywhere on screen" onClick={() => void pick(f.key)}><Pipette size={15} /></button>}
                    <button className="wc-reset" aria-label={`Reset ${f.label}`} title="Reset to default" disabled={vals[f.key] === f.def} onClick={() => set(f.key, f.def)}><RotateCcw size={15} /></button>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      <div className="wc-side">
        <div className="su-card">
          <h3><span>Live preview</span></h3>
          <div className="wc-view">
            <div className="wc-seg" role="group" aria-label="Preview size">
              <button type="button" className={!wide ? "on" : ""} aria-pressed={!wide} onClick={() => setWide(false)}>Phone</button>
              <button type="button" className={wide ? "on" : ""} aria-pressed={wide} onClick={() => setWide(true)}>Wide</button>
            </div>
            <div className="wc-seg" role="group" aria-label="Compare with the live shop">
              {([["draft", "Draft"], ["live", "Live now"], ["split", "Side by side"]] as const).map(([id, name]) => (
                <button key={id} type="button" className={compare === id ? "on" : ""} aria-pressed={compare === id} onClick={() => setCompare(id)}>{name}</button>
              ))}
            </div>
            <select aria-label="Colour vision" value={vision} onChange={e => setVision(e.target.value)}>
              {VISION_MODES.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </div>
          {vm?.m && (
            <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute" }}>
              <filter id="wc-cvd" colorInterpolationFilters="linearRGB"><feColorMatrix type="matrix" values={vm.m} /></filter>
            </svg>
          )}
          {compare === "split" ? (
            <div className="wc-split">
              <div><p className="wc-cap">Live now</p>{mock(cLive, false)}</div>
              <div><p className="wc-cap draft">Your draft</p>{mock(c, false)}</div>
            </div>
          ) : (
            <>
              {compare === "live" && <p className="wc-cap">Live now. This is what visitors see today.</p>}
              {mock(compare === "live" ? cLive : c, wide)}
            </>
          )}
          {changed.length === 0 && compare !== "draft" && <p className="su-muted">Your draft is the same as the live shop, so both sides match.</p>}
          {vision !== "none" && <p className="su-muted">This is an approximation of how people with this colour vision see the page. If two things blend together here, they are hard to tell apart for them.</p>}
          <p className="su-muted">Open live shop shows your real shop in a separate window. Put it beside this page and it changes as you edit. Visitors never see it.</p>
          <div className={`wc-read${issues.length ? " warn" : ""}`} role="status">
            <h4>{issues.length ? <TriangleAlert size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}Readability</h4>
            {issues.length === 0
              ? <p>All text is easy to read on its background.</p>
              : <>
                  <p>{issues.length} {issues.length === 1 ? "pair is" : "pairs are"} too close in colour, so the text is hard to read. Press Fix on a row to use the nearest readable colour, or choose your own.</p>
                  <button className="btn ghost wc-fix" onClick={fixAll}><Wand2 size={15} /> Fix all automatically</button>
                  <ul>{issues.map(i => {
                    const f = suggestFix(vals, i);
                    return (
                      <li key={i.label}>
                        <span className="wc-aa" style={{ color: i.fg, background: i.bg }} aria-hidden="true">Aa</span>
                        <span className="wc-rl">{i.label}</span>
                        <small>{i.ratio.toFixed(1)} : 1, needs {i.min}.{f ? <> Change {label(f.key)} to <b>{f.to}</b></> : " Choose a different colour."}</small>
                        {f && <button type="button" className="wc-rowfix" onClick={() => fixOne(f.key, f.to)}>Fix</button>}
                      </li>
                    );
                  })}</ul>
                </>}
          </div>
          <details className="wc-mx">
            <summary>Contrast scores</summary>
            <ul>
              {[["body", "background"], ["heading", "section"], ["secondaryText", "card"], ["price", "card"], ["buttonText", "buttonBg"], ["badgeText", "badge"]].map(([a, b]) => {
                const r = contrast(c(a), c(b));
                return <li key={a + b}><span>{label(a)} on {label(b).toLowerCase()}</span><b className={r >= 7 ? "aaa" : r >= 4.5 ? "aa" : "low"}>{r.toFixed(1)} {r >= 7 ? "AAA" : r >= 4.5 ? "AA" : "Low"}</b></li>;
              })}
            </ul>
          </details>
          {!valid && <p className="wd-bad">Use colour codes like #F7F8FA.</p>}
          <div className="wc-act">
            <button className="btn ghost" disabled={busy || !valid} onClick={preview}>Open live shop</button>
            <button className="btn ghost" disabled={busy || !valid} onClick={() => void draft()}>Save changes</button>
            <button className="btn green" disabled={busy || !valid} onClick={() => void publish()}>Publish changes</button>
            <button className="btn ghost" disabled={busy} onClick={restore}>Restore default theme</button>
          </div>
        </div>
      </div>
    </div>
  );
}
