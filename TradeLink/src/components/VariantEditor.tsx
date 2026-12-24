import { useState } from "react";
import { Plus, X } from "lucide-react";
import type { Resolved } from "../lib/variantPresets";
import { sortSizes } from "../lib/options";
import "./variantEditor.css";

export type Color = { label: string; hex: string };

/** Sizes and colours chosen from the suggestions for the product's category, plus anything the owner or supplier types in. */
export default function VariantEditor({ sizes, setSizes: setSizesRaw, colors, setColors, preset, catName }: {
  sizes: string[]; setSizes: (v: string[] | ((c: string[]) => string[])) => void;
  colors: Color[]; setColors: (v: Color[] | ((c: Color[]) => Color[])) => void;
  preset?: Resolved; catName?: string;
}) {
  const setSizes = (v: string[] | ((c: string[]) => string[])) => setSizesRaw(c => sortSizes(typeof v === "function" ? v(c) : v));
  const [size, setSize] = useState("");
  const [cLabel, setCLabel] = useState("");
  const [cHex, setCHex] = useState("#111111");
  const addSizes = () => {
    const list = size.split(",").map(s => s.trim()).filter(Boolean);
    if (!list.length) return;
    setSizes(cur => [...cur, ...list.filter(l => !cur.some(c => c.toLowerCase() === l.toLowerCase()))].slice(0, 20));
    setSize("");
  };
  const addColor = () => {
    const label = cLabel.trim();
    if (!label) return;
    setColors(cur => (cur.some(c => c.label.toLowerCase() === label.toLowerCase()) ? cur : [...cur, { label, hex: cHex }].slice(0, 20)));
    setCLabel("");
  };
  const enter = (fn: () => void) => (e: React.KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); fn(); } };
  return (
    <>
      {(!preset || preset.useSizes || sizes.length > 0) && (
        <div className="full opt-field">
          <span className="image-label">{preset && preset.sizeLabel !== "Size" ? preset.sizeLabel : "Sizes"}{preset?.source !== "none" && catName ? <small> · suggested for {catName}</small> : null}</span>
          {preset && preset.sizes.length > 0 && (
            <div className="opt-sug" role="group" aria-label="Suggested sizes">
              {preset.sizes.map(z => { const on = sizes.some(x => x.toLowerCase() === z.toLowerCase()); return <button key={z} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setSizes(cur => on ? cur.filter(x => x.toLowerCase() !== z.toLowerCase()) : [...cur, z].slice(0, 20))}>{z}</button>; })}
              <button type="button" className="all" onClick={() => setSizes(cur => [...cur, ...preset.sizes.filter(z => !cur.some(x => x.toLowerCase() === z.toLowerCase()))].slice(0, 20))}>Select all</button>
              {sizes.length > 0 && <button type="button" className="all" onClick={() => setSizes([])}>Clear</button>}
            </div>)}
          {(!preset || preset.sizes.length === 0 || sizes.some(x => !preset.sizes.some(z => z.toLowerCase() === x.toLowerCase()))) && (
            <div className="chip-edit">
              {sizes.filter(x => !preset || !preset.sizes.some(z => z.toLowerCase() === x.toLowerCase())).map(s => <span className="chip" key={s}>{s}<button type="button" aria-label={`Remove size ${s}`} onClick={() => setSizes(cur => cur.filter(x => x !== s))}><X size={12} /></button></span>)}
            </div>)}
          <div className="opt-add">
            <input value={size} onChange={e => setSize(e.target.value)} onKeyDown={enter(addSizes)} maxLength={60} placeholder={preset?.sizes.length ? "Other size, e.g. 52" : "e.g. S, M, L, XL or 40, 41, 42"} aria-label="Add sizes" />
            <button type="button" className="btn outline" onClick={addSizes}><Plus size={15} /> Add</button>
          </div>
        </div>)}
      {(!preset || preset.useColors || colors.length > 0) && (
        <div className="full opt-field">
          <span className="image-label">Colours{preset?.source !== "none" && catName ? <small> · suggested for {catName}</small> : null}</span>
          {preset && preset.colors.length > 0 && (
            <div className="opt-sug" role="group" aria-label="Suggested colours">
              {preset.colors.map(c => { const on = colors.some(x => x.label.toLowerCase() === c.label.toLowerCase()); return <button key={c.label} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => setColors(cur => on ? cur.filter(x => x.label.toLowerCase() !== c.label.toLowerCase()) : [...cur, c].slice(0, 20))}><i style={{ background: c.hex }} />{c.label}</button>; })}
              <button type="button" className="all" onClick={() => setColors(cur => [...cur, ...preset.colors.filter(c => !cur.some(x => x.label.toLowerCase() === c.label.toLowerCase()))].slice(0, 20))}>Select all</button>
              {colors.length > 0 && <button type="button" className="all" onClick={() => setColors([])}>Clear</button>}
            </div>)}
          {(!preset || preset.colors.length === 0 || colors.some(x => !preset.colors.some(c => c.label.toLowerCase() === x.label.toLowerCase()))) && (
            <div className="chip-edit">
              {colors.filter(x => !preset || !preset.colors.some(c => c.label.toLowerCase() === x.label.toLowerCase())).map(c => <span className="chip" key={c.label}><i style={{ background: c.hex }} />{c.label}<button type="button" aria-label={`Remove colour ${c.label}`} onClick={() => setColors(cur => cur.filter(x => x.label !== c.label))}><X size={12} /></button></span>)}
            </div>)}
          <div className="opt-add">
            <input type="color" value={cHex} onChange={e => setCHex(e.target.value)} aria-label="Colour swatch" className="opt-color" />
            <input value={cLabel} onChange={e => setCLabel(e.target.value)} onKeyDown={enter(addColor)} maxLength={30} placeholder="Other colour, e.g. Navy" aria-label="Colour name" />
            <button type="button" className="btn outline" onClick={addColor}><Plus size={15} /> Add</button>
          </div>
        </div>)}
      {preset && !preset.useSizes && !preset.useColors && sizes.length === 0 && colors.length === 0 && <p className="full su-muted">{catName ?? "This category"} does not use sizes or colours.</p>}
    </>
  );
}
