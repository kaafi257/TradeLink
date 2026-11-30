import { useEffect, useMemo, useState } from "react";
import { Eye, Link2, MessageCircle, Send, Phone } from "lucide-react";
import { DEFAULT_TEMPLATES, VARIABLES, renderTemplate, valuesFor, type ProductFacts, type Templates } from "../../lib/messageTemplate";
import { errorText, requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";

/** Settings -> Contact Message Templates: the WhatsApp/Telegram messages customers send from a product, and which channels are shown. */
export default function ContactTemplates() {
  const { products, profile, notify } = useAdmin();
  const canEdit = profile.role === "owner" || profile.role === "manager";
  const [saved, setSaved] = useState<Templates | null>(null);
  const [draft, setDraft] = useState<Templates>(DEFAULT_TEMPLATES);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"whatsapp" | "telegram">("whatsapp");
  const [pid, setPid] = useState("");
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState(true);

  useEffect(() => {
    void (async () => {
      const { data, error } = await requireSupabase().from("contact_templates").select("*").maybeSingle();
      if (error || !data) { setMissing(true); return; }
      const t = { ...DEFAULT_TEMPLATES, ...(data as Partial<Templates>) };
      setSaved(t); setDraft(t);
    })();
  }, []);

  const list = useMemo(() => products.filter(p => p.active), [products]);
  const product = list.find(p => p.id === pid) ?? list[0];
  const field = tab === "whatsapp" ? "whatsapp_template" : "telegram_template";
  const facts = product ? ({ id: product.id, name: product.name, unit: product.unit, image_url: product.image_url, retail_price: product.retail_price, sale_price: product.sale_price ?? null } as ProductFacts) : null;
  const text = facts ? renderTemplate(draft[field], valuesFor(facts, qty, price)) : "";
  const dirty = saved !== null && JSON.stringify(saved) !== JSON.stringify(draft);

  const save = async () => {
    setBusy(true);
    try {
      const { error } = await requireSupabase().from("contact_templates").update(draft).eq("id", true);
      if (error) throw error;
      setSaved(draft);
      notify("Contact messages saved.");
    } catch (e) { notify(errorText(e, "Could not save the messages")); }
    setBusy(false);
  };
  const add = (v: string) => setDraft(d => ({ ...d, [field]: `${d[field]}${d[field] && !d[field].endsWith("\n") ? " " : ""}{${v}}` }));
  const toggle = (k: "whatsapp_enabled" | "telegram_enabled" | "call_enabled", label: string, icon: JSX.Element) => (
    <label className="ct-switch"><input type="checkbox" disabled={!canEdit || missing} checked={draft[k]} onChange={e => setDraft(d => ({ ...d, [k]: e.target.checked }))} />{icon}{label}</label>
  );

  return (
    <div className="table-panel ct-panel" style={{ marginTop: 18 }}>
      <div className="table-toolbar"><b>Contact message templates</b></div>
      {missing && <p className="ct-note">Run migration 0047 in the Supabase SQL Editor to turn this on. Until then customers get the built-in message.</p>}
      <div className="ct-body">
        <div className="ct-edit">
          <div className="ct-switches" role="group" aria-label="Contact channels">
            {toggle("whatsapp_enabled", "WhatsApp", <MessageCircle size={16} />)}
            {toggle("telegram_enabled", "Telegram", <Send size={16} />)}
            {toggle("call_enabled", "Call", <Phone size={16} />)}
          </div>
          <div className="ct-tabs" role="tablist">
            {(["whatsapp", "telegram"] as const).map(k => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{k === "whatsapp" ? "WhatsApp" : "Telegram"}</button>)}
          </div>
          <textarea className="ct-text" rows={9} maxLength={1000} disabled={!canEdit || missing} value={draft[field]} onChange={e => setDraft(d => ({ ...d, [field]: e.target.value }))} aria-label={`${tab} message`} />
          <div className="ct-vars">{VARIABLES.map(v => <button key={v} type="button" disabled={!canEdit || missing} onClick={() => add(v)}>{`{${v}}`}</button>)}</div>
          <small className="ct-note">The product image is sent as a real picture through the phone's share sheet. {"{product_image}"} marks that it is included and is not written in the text. A line whose value is empty (for example the price when it is hidden) is left out.</small>
          {canEdit && <button type="button" className="btn green" disabled={busy || missing || !dirty} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>}
        </div>
        <div className="ct-prev">
          <b><Eye size={16} /> Live preview</b>
          <div className="ct-pick">
            <select value={product?.id ?? ""} onChange={e => setPid(e.target.value)} aria-label="Preview product">{list.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <input type="number" min={1} value={qty} aria-label="Quantity" onChange={e => setQty(Math.max(1, Number(e.target.value) || 1))} />
            <label><input type="checkbox" checked={price} onChange={e => setPrice(e.target.checked)} /> Show price</label>
          </div>
          {facts ? (
            <div className="ct-bubble">
              {facts.image_url ? <img src={facts.image_url} alt={facts.name} /> : <span className="ct-noimg">No product image</span>}
              <p>{text}</p>
              <small><Link2 size={13} /> {valuesFor(facts, qty, price).product_link}</small>
            </div>
          ) : <p className="ct-note">Add a product to see the preview.</p>}
        </div>
      </div>
    </div>
  );
}
