import { useState } from "react";
import { Plus, X } from "lucide-react";
import { errorText } from "../../lib/supabase";
import { builtIn, clearPreset, savePreset, type Preset, type PresetColor, type PresetRow } from "../../lib/variantPresets";
import { useAdmin } from "../AdminData";

export type PresetScope = { kind: "industry"; id: string; name: string } | { kind: "category"; id: string; name: string; industryId: string };
const LABELS = ["Size", "Shoe size", "Weight", "Volume", "Storage", "Screen size", "Age", "Length", "Capacity"];

/** Edit the sizes and colours the product form suggests for one industry or category. */
export function VariantPresetModal({ scope, row, ready, onClose, onSaved }: { scope: PresetScope; row?: PresetRow; ready: boolean; onClose: () => void; onSaved: () => void }) {
  const { industries, notify } = useAdmin();
  const ind = industries.find(i => i.id === (scope.kind === "industry" ? scope.id : scope.industryId));
  const auto = builtIn(ind, scope.kind === "category" ? { id: scope.id, name: scope.name } : undefined);
  const start: Preset = row ?? auto;
  const [label, setLabel] = useState(start.sizeLabel);
  const [sizes, setSizes] = useState<string[]>(start.sizes);
  const [colors, setColors] = useState<PresetColor[]>(start.colors);
  const [useSizes, setUseSizes] = useState(start.useSizes);
  const [useColors, setUseColors] = useState(start.useColors);
  const [sz, setSz] = useState(""); const [cn, setCn] = useState(""); const [hex, setHex] = useState("#111111");
  const [busy, setBusy] = useState(false);
  const scopeArg = scope.kind === "category" ? { categoryId: scope.id } : { industryId: scope.id };

  const addSizes = () => { const l = sz.split(",").map(x => x.trim().slice(0, 30)).filter(Boolean); if (l.length) setSizes(c => [...c, ...l.filter(x => !c.some(y => y.toLowerCase() === x.toLowerCase()))].slice(0, 40)); setSz(""); };
  const addColor = () => { const n = cn.trim().slice(0, 30); if (n) setColors(c => c.some(x => x.label.toLowerCase() === n.toLowerCase()) ? c : [...c, { label: n, hex }].slice(0, 40)); setCn(""); };
  const loadAuto = () => { setLabel(auto.sizeLabel); setSizes(auto.sizes); setColors(auto.colors); setUseSizes(auto.useSizes); setUseColors(auto.useColors); };
  const enter = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); fn(); } };
  const run = async (fn: () => Promise<void>, ok: string) => { setBusy(true); try { await fn(); notify(ok); onSaved(); onClose(); } catch (e) { notify(errorText(e, "Could not save")); } finally { setBusy(false); } };

  return (
    <div className="modal-backdrop">
      <div className="modal" role="dialog" aria-modal="true" aria-label="Sizes and colours">
        <button className="modal-x" aria-label="Close" onClick={onClose}><X /></button>
        <small className="kicker">SIZES &amp; COLOURS</small><h2>{scope.name}</h2>
        <p className="su-muted">{row ? "You set your own list for this " : "Automatic list for this "}{scope.kind}. {row ? "" : auto.source === "built-in" ? `Built-in suggestion: ${auto.family}. ` : "Nothing suggested yet. "}When you add a product here, these show as buttons to tap.</p>
        {!ready && <p className="wd-bad">To save your own lists, run the SQL file 0112_variant_presets.sql in Supabase first. The built-in suggestions already work.</p>}
        <div className="vp-grid">
          <label className="checkbox-label"><input type="checkbox" checked={useSizes} onChange={e => setUseSizes(e.target.checked)} /> Products here have sizes</label>
          {useSizes && <>
            <label>What the size measures<input list="vp-labels" value={label} maxLength={30} onChange={e => setLabel(e.target.value)} placeholder="e.g. Weight" /></label>
            <datalist id="vp-labels">{LABELS.map(l => <option key={l} value={l} />)}</datalist>
            <div className="chip-edit">{sizes.map(s => <span className="chip" key={s}>{s}<button type="button" aria-label={`Remove ${s}`} onClick={() => setSizes(c => c.filter(x => x !== s))}><X size={12} /></button></span>)}</div>
            <div className="opt-add"><input value={sz} onChange={e => setSz(e.target.value)} onKeyDown={enter(addSizes)} placeholder="Add: S, M, L or 1kg, 5kg" aria-label="Add sizes" /><button type="button" className="btn outline" onClick={addSizes}><Plus size={15} /> Add</button></div>
          </>}
          <label className="checkbox-label"><input type="checkbox" checked={useColors} onChange={e => setUseColors(e.target.checked)} /> Products here have colours</label>
          {useColors && <>
            <div className="chip-edit">{colors.map(c => <span className="chip" key={c.label}><i style={{ background: c.hex }} />{c.label}<button type="button" aria-label={`Remove ${c.label}`} onClick={() => setColors(x => x.filter(y => y.label !== c.label))}><X size={12} /></button></span>)}</div>
            <div className="opt-add"><input type="color" className="opt-color" value={hex} onChange={e => setHex(e.target.value)} aria-label="Colour swatch" /><input value={cn} onChange={e => setCn(e.target.value)} onKeyDown={enter(addColor)} placeholder="Colour name, e.g. Navy" aria-label="Colour name" /><button type="button" className="btn outline" onClick={addColor}><Plus size={15} /> Add</button></div>
          </>}
        </div>
        <div className="vp-act">
          <button type="button" className="btn outline" onClick={loadAuto}>Load the built-in suggestion</button>
          {row && <button type="button" className="btn outline" disabled={busy || !ready} onClick={() => void run(() => clearPreset(scopeArg), "Back to automatic.")}>Back to automatic</button>}
          <button type="button" className="btn green" disabled={busy || !ready} onClick={() => void run(() => savePreset(scopeArg, { sizeLabel: label, sizes, colors, useSizes, useColors }), "Saved.")}>{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
    </div>
  );
}
