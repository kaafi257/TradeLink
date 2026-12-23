import { useEffect, useState } from "react";
import { CheckCircle2, RotateCcw, TriangleAlert } from "lucide-react";
import { callRpc, useAction } from "../suite";
import { HEX, loadSiteSettings, startPreview, useSiteSettings } from "../../lib/siteSettings";
import { COLOR_FIELDS, COLOR_GROUPS, COLOR_THEMES, defaultColors, sendColourPreview, type Colors } from "../../lib/siteColors";
import { readabilityIssues } from "../../lib/colourContrast";
import "./websiteColours.css";

const HEX_ALL = (v: Colors) => COLOR_FIELDS.every(f => HEX.test(v[f.key] ?? ""));
type Drafts = { drafts?: { key: string; value: Colors }[] };

/** Owner-only colour management: edit, preview, save a draft, publish, or go back to the Premium White default. */
export function ColoursTab({ owner }: { owner: boolean }) {
  const { settings, reload } = useSiteSettings();
  const { busy, run } = useAction();
  const [vals, setVals] = useState<Colors>(defaultColors);
  const [note, setNote] = useState("");
  const published = settings.colors;
  useEffect(() => {
    let on = true;
    void (async () => {
      let draft: Colors | undefined;
      try { const d = await callRpc<Drafts>("list_site_changes", {}); draft = d?.drafts?.find(x => x.key === "colors")?.value; } catch { /* drafts unavailable */ }
      if (!on) return;
      setVals({ ...defaultColors(), ...(draft ?? published) });
      setNote(draft ? "Showing your saved draft. It is not live yet." : "");
    })();
    return () => { on = false; };
  }, [published]);

  useEffect(() => { if (HEX_ALL(vals)) sendColourPreview(vals); }, [vals]);

  if (!owner) return <div className="su-card"><h3><span>Colours</span></h3><p className="su-muted">Only the owner can change the website colours.</p></div>;

  const set = (k: string, v: string) => setVals(p => ({ ...p, [k]: v }));
  const valid = COLOR_FIELDS.every(f => HEX.test(vals[f.key] ?? ""));
  const def = defaultColors();
  const after = () => { reload(); void loadSiteSettings(true); };
  const draft = () => run(async () => { await callRpc("save_site_draft", { p_key: "colors", p_value: vals }); after(); }, "Saved as a draft. Visitors do not see it.");
  const issues = readabilityIssues(vals);
  const publish = () => {
    if (issues.length && !window.confirm(`${issues.length} text colour${issues.length === 1 ? " is" : "s are"} hard to read (see Readability). Publish anyway?`)) return;
    return run(async () => { await callRpc("set_site_setting", { p_key: "colors", p_value: vals }); after(); setNote(""); }, "Published. Visitors now see these colours.");
  };
  const preview = () => { startPreview({ colors: vals }); window.open("/", "sl-shop-preview", "popup,width=480,height=860"); window.setTimeout(() => sendColourPreview(vals), 2500); };
  const restore = () => {
    if (!window.confirm("Restore the default Premium White colours for all visitors?")) return;
    void run(async () => { await callRpc("set_site_setting", { p_key: "colors", p_value: {} }); setVals(defaultColors()); after(); setNote(""); }, "Default colours restored.");
  };
  const themeVals = (t: (typeof COLOR_THEMES)[number]): Colors => ({ ...def, ...t.colors });
  const sameAs = (a: Colors, b: Colors) => COLOR_FIELDS.every(f => (a[f.key] ?? "").toUpperCase() === (b[f.key] ?? "").toUpperCase());
  const applyTheme = (t: (typeof COLOR_THEMES)[number]) => {
    const next = themeVals(t);
    if (!sameAs(vals, { ...def, ...published }) && !sameAs(vals, next) && !window.confirm(`Replace the colours you are editing with the ${t.name} theme? It stays a draft until you publish.`)) return;
    setVals(next); setNote(`${t.name} theme applied to your draft. It is not live until you publish.`);
  };
  const c = (k: string) => (HEX.test(vals[k] ?? "") ? vals[k] : def[k]);

  return (
    <div className="wc">
      <div className="wc-list">
        {note && <p className="su-muted">{note}</p>}
        <div className="su-card">
          <h3><span>Ready-made themes</span></h3>
          <div className="wc-themes">
            {COLOR_THEMES.map(t => {
              const v = themeVals(t); const on = sameAs(vals, v);
              return (
                <button key={t.id} type="button" className={`wc-theme${on ? " on" : ""}`} aria-pressed={on} onClick={() => applyTheme(t)}>
                  <span className="wc-sw">{["header", "primary", "accent", "background", "section"].map(k => <i key={k} style={{ background: v[k] }} />)}</span>
                  <b>{t.name}</b>
                </button>
              );
            })}
          </div>
          <p className="su-muted">A theme fills in all the colours below. You can change any of them afterwards. Nothing goes live until you press Publish changes.</p>
        </div>
        {COLOR_GROUPS.map(g => (
          <div className="su-card" key={g.id}>
            <h3><span>{g.label}</span></h3>
            {COLOR_FIELDS.filter(f => f.group === g.id).map(f => {
              const ok = HEX.test(vals[f.key] ?? "");
              return (
                <div className="wc-row" key={f.key}>
                  <span className="wc-name">{f.label}{f.vars.length === 0 && !f.live && <small>Preview only for now</small>}</span>
                  <input type="color" aria-label={`${f.label} colour`} value={ok ? vals[f.key] : def[f.key]} onChange={e => set(f.key, e.target.value.toUpperCase())} />
                  <input className={ok ? "" : "bad"} aria-label={`${f.label} code`} value={vals[f.key] ?? ""} maxLength={7} onChange={e => set(f.key, e.target.value)} />
                  <button className="wc-reset" aria-label={`Reset ${f.label}`} title="Reset" disabled={vals[f.key] === f.def} onClick={() => set(f.key, f.def)}><RotateCcw size={15} /></button>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="wc-side">
        <div className="su-card">
          <h3><span>Live preview</span></h3>
          <div className="wc-pv" style={{ background: c("background"), color: c("body") }}>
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
                {["Rice 25kg", "Sugar 50kg"].map(n => (
                  <div key={n} className="wc-card" style={{ background: c("card"), borderColor: c("border") }}>
                    <span className="wc-new" style={{ background: c("badge"), color: c("badgeText") }}>NEW</span>
                    <b style={{ color: c("heading") }}>{n}</b>
                    <small style={{ color: c("secondaryText") }}>Dire Dawa</small>
                    <strong className="wc-pr" style={{ color: c("price") }}>1,200 ETB</strong>
                    <small style={{ color: c("muted") }}>In stock</small>
                    <em style={{ background: c("buttonBg"), color: c("buttonText") }}>Add</em>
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
            <div className="wc-ft" style={{ background: c("footer") }}>Footer</div>
          </div>
          <p className="su-muted">Open live shop shows your real shop in a separate window. Put it beside this page and it changes as you edit. Visitors never see it.</p>
          <div className={`wc-read${issues.length ? " warn" : ""}`} role="status">
            <h4>{issues.length ? <TriangleAlert size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}Readability</h4>
            {issues.length === 0
              ? <p>All text is easy to read on its background.</p>
              : <>
                  <p>{issues.length} {issues.length === 1 ? "pair is" : "pairs are"} too close in colour. Visitors may struggle to read them.</p>
                  <ul>{issues.map(i => (
                    <li key={i.label}>
                      <span className="wc-aa" style={{ color: i.fg, background: i.bg }} aria-hidden="true">Aa</span>
                      <span className="wc-rl">{i.label}</span>
                      <small>{i.ratio.toFixed(1)} : 1, needs {i.min}</small>
                    </li>
                  ))}</ul>
                </>}
          </div>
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
