import { useEffect, useState } from "react";
import { supabase } from "./supabase";

export const VARIABLES = ["product_image", "product_name", "price", "quantity", "unit", "product_link"] as const;
export type Variable = (typeof VARIABLES)[number];

export const DEFAULT_TEMPLATE = "Hello! I'm interested in this product.\nProduct: {product_name}\nPrice: {price} ETB\nQuantity: {quantity} {unit}\nView product: {product_link}\nThank you!";

export type Templates = { whatsapp_enabled: boolean; telegram_enabled: boolean; call_enabled: boolean; whatsapp_template: string; telegram_template: string };
export const DEFAULT_TEMPLATES: Templates = { whatsapp_enabled: true, telegram_enabled: true, call_enabled: true, whatsapp_template: DEFAULT_TEMPLATE, telegram_template: DEFAULT_TEMPLATE };

/** The facts a message is built from. price is null when the price is not shown to this visitor. */
export type ProductFacts = { id: string; name: string; unit: string; image_url: string | null; retail_price?: number | null; sale_price?: number | null };

export const productLink = (id: string, origin = typeof window !== "undefined" ? window.location.origin : "") => `${origin}/?product=${encodeURIComponent(id)}`;

/** Current selling price: the sale price when it is lower than the retail price. */
export function currentPrice(p: Pick<ProductFacts, "retail_price" | "sale_price">): number | null {
  const retail = p.retail_price && Number(p.retail_price) > 0 ? Number(p.retail_price) : null;
  const sale = retail !== null && p.sale_price && Number(p.sale_price) > 0 && Number(p.sale_price) < retail ? Number(p.sale_price) : null;
  return sale ?? retail;
}

export function valuesFor(p: ProductFacts, qty: number, showPrice: boolean, origin?: string): Record<Variable, string> {
  const price = showPrice ? currentPrice(p) : null;
  return {
    product_image: "", // the image is attached as a file; it can never be written into the text
    product_name: p.name,
    price: price === null ? "" : new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(price),
    quantity: String(qty),
    unit: p.unit,
    product_link: productLink(p.id, origin),
  };
}

/** Fills the variables. A line whose variable has no value (for example the price when it is hidden) is dropped, so no empty "Price:" is sent. */
export function renderTemplate(template: string, values: Record<Variable, string>): string {
  const out: string[] = [];
  for (const line of template.split("\n")) {
    const tokens = [...line.matchAll(/\{(\w+)\}/g)].map(m => m[1]);
    const known = tokens.filter((t): t is Variable => (VARIABLES as readonly string[]).includes(t));
    const only = line.replace(/\{product_image\}/g, "").trim() === "" && tokens.includes("product_image");
    if (only) continue;
    if (known.some(t => t !== "product_image" && values[t] === "")) continue;
    out.push(line.replace(/\{(\w+)\}/g, (m, t: string) => ((VARIABLES as readonly string[]).includes(t) ? values[t as Variable] : m)));
  }
  return out.join("\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

let current: Templates = DEFAULT_TEMPLATES;
let started = false;
const listeners = new Set<(t: Templates) => void>();
async function load() {
  if (!supabase) return;
  const { data, error } = await supabase.from("public_contact_templates").select("*").maybeSingle();
  if (error || !data) return; // before migration 0047 the built-in default stays
  current = { ...DEFAULT_TEMPLATES, ...(data as Partial<Templates>) };
  listeners.forEach(l => l(current));
}
/** Admin templates from the database; the built-in default is used until migration 0047 is run. */
export function useTemplates(): Templates {
  const [t, setT] = useState(current);
  useEffect(() => {
    listeners.add(setT);
    if (!started) { started = true; void load(); }
    setT(current);
    return () => { listeners.delete(setT); };
  }, []);
  return t;
}
