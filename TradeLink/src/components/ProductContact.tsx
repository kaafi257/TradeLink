import { useEffect, useRef, useState } from "react";
import { Icon } from "./ContactActions";
import { buildChannels, useContact, waNumber } from "../lib/contact";
import { DEFAULT_TEMPLATES, renderTemplate, useTemplates, valuesFor, type ProductFacts } from "../lib/messageTemplate";
import { canShareFile, fetchImageFile, shareWithImage } from "../lib/shareProduct";
import { supabase, type PublicProduct } from "../lib/supabase";

/** WhatsApp / Telegram / Call for the product popup. WhatsApp and Telegram send the admin's message template filled with this product's
 *  latest price, the selected quantity, the unit and the product link, together with the real product image as a file (phone share sheet). */
export function ProductContact({ p, qty, showPrice }: { p: PublicProduct; qty: number; showPrice: boolean }) {
  const contact = useContact();
  const t = useTemplates();
  const [facts, setFacts] = useState<ProductFacts>(p as unknown as ProductFacts);
  const file = useRef<File | null>(null);
  const [note, setNote] = useState("");

  // Prepared when the popup opens, so the share sheet can open the instant a button is tapped: the latest price and the image file.
  useEffect(() => {
    let live = true;
    void (async () => {
      let f = p as unknown as ProductFacts;
      if (supabase) {
        const { data } = await supabase.from("public_products").select("*").eq("id", p.id).maybeSingle();
        if (data) f = { ...f, ...(data as Partial<ProductFacts>) };
      }
      if (!live) return;
      setFacts(f);
      const img = await fetchImageFile(f.image_url, f.name);
      if (live) file.current = img;
    })();
    return () => { live = false; };
  }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = buildChannels(contact).filter(c => (c.key === "whatsapp" ? t.whatsapp_enabled : c.key === "telegram" ? t.telegram_enabled : t.call_enabled));
  if (!list.length) return null;

  const send = async (key: "whatsapp" | "telegram", href: string) => {
    const text = renderTemplate((key === "whatsapp" ? t.whatsapp_template : t.telegram_template) || DEFAULT_TEMPLATES.whatsapp_template, valuesFor(facts, qty, showPrice));
    setNote("");
    if (canShareFile(file.current)) {
      const r = await shareWithImage(file.current, text, facts.name);
      if (r !== "unsupported") return;
    }
    // Fallback without the image file: the same message with the product link.
    if (key === "whatsapp") { window.open(`https://wa.me/${waNumber(contact.whatsapp)}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer"); return; }
    try { await navigator.clipboard.writeText(text); setNote("Message copied. Paste it in the chat."); } catch { setNote("Open the chat and send the product link."); }
    window.open(href, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="contact-icons">
      {list.map(c => c.key === "call"
        ? <a key={c.key} className={`ci ci-${c.key}`} href={c.href} title={c.label} aria-label={c.label}><Icon k={c.key} size={17} /></a>
        : <button key={c.key} type="button" className={`ci ci-${c.key}`} title={c.label} aria-label={c.label} onClick={() => void send(c.key as "whatsapp" | "telegram", c.href)}><Icon k={c.key} size={17} /></button>)}
      {note && <small className="ci-note" role="status">{note}</small>}
    </div>
  );
}
