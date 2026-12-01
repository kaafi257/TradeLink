import { useEffect, useState } from "react";
import { Icon } from "./ContactActions";
import { buildChannels, useContact, waNumber } from "../lib/contact";
import { DEFAULT_TEMPLATES, renderTemplate, useTemplates, valuesFor, type ProductFacts } from "../lib/messageTemplate";
import { supabase, type PublicProduct } from "../lib/supabase";

/** WhatsApp / Telegram / Call for the product popup. A tap opens the TradeLink chat directly (never the phone's share sheet) with the admin's
 *  message template filled with this product's latest price, the selected quantity, the unit and the product link, plus the product picture's
 *  link so the chat shows the image. WhatsApp pre-fills the message; Telegram cannot, so the message is copied and the chat opens. */
/** A chat link cannot attach a picture, but it can carry the picture's address: WhatsApp and Telegram show it as an image preview.
 *  Added once, right after the first line, so it is also the first link in the message (the one the preview is built from). */
function withImage(text: string, imageUrl: string | null): string {
  if (!imageUrl) return text;
  let url = imageUrl;
  try { url = new URL(imageUrl, window.location.origin).href; } catch { return text; }
  if (text.includes(url)) return text;
  const lines = text.split("\n");
  lines.splice(1, 0, `Image: ${url}`);
  return lines.join("\n");
}

export function ProductContact({ p, qty, showPrice }: { p: PublicProduct; qty: number; showPrice: boolean }) {
  const contact = useContact();
  const t = useTemplates();
  const [facts, setFacts] = useState<ProductFacts>(p as unknown as ProductFacts);
  const [note, setNote] = useState("");

  // Prepared when the popup opens so a tap can open the chat instantly: the latest product facts (price, image).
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
    })();
    return () => { live = false; };
  }, [p.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = buildChannels(contact).filter(c => (c.key === "whatsapp" ? t.whatsapp_enabled : c.key === "telegram" ? t.telegram_enabled : t.call_enabled));
  if (!list.length) return null;

  // Everything below runs synchronously inside the tap, so the browser lets the chat window open.
  const send = (key: "whatsapp" | "telegram", href: string) => {
    const text = withImage(renderTemplate((key === "whatsapp" ? t.whatsapp_template : t.telegram_template) || DEFAULT_TEMPLATES.whatsapp_template, valuesFor(facts, qty, showPrice)), facts.image_url);
    setNote("");
    if (key === "whatsapp") { window.open(`https://wa.me/${waNumber(contact.whatsapp)}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer"); return; }
    // Telegram: the prefilled text is used where the app supports it; the copy is the reliable path.
    void navigator.clipboard?.writeText(text).then(() => setNote("Message copied. Paste it in the chat if it is empty."), () => setNote("Open the chat and send the product link."));
    window.open(`${href}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="contact-icons">
      {list.map(c => c.key === "call"
        ? <a key={c.key} className={`ci ci-${c.key}`} href={c.href} title={c.label} aria-label={c.label}><Icon k={c.key} size={17} /></a>
        : <button key={c.key} type="button" className={`ci ci-${c.key}`} title={c.label} aria-label={c.label} onClick={() => send(c.key as "whatsapp" | "telegram", c.href)}><Icon k={c.key} size={17} /></button>)}
      {note && <small className="ci-note" role="status">{note}</small>}
    </div>
  );
}
