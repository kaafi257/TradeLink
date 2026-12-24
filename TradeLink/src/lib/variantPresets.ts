import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

export type PresetColor = { label: string; hex: string };
export type Preset = { sizeLabel: string; sizes: string[]; colors: PresetColor[]; useSizes: boolean; useColors: boolean };
export type PresetSource = "category" | "industry" | "built-in" | "none";
export type Resolved = Preset & { source: PresetSource; family?: string };
/** A saved override from the Sizes & colours editor. Exactly one of industryId / categoryId is set. */
export type PresetRow = Preset & { id: string; industryId: string | null; categoryId: string | null };

const C = (label: string, hex: string): PresetColor => ({ label, hex });
const BLACK = C("Black", "#111111"), WHITE = C("White", "#FFFFFF"), GREY = C("Grey", "#9CA3AF"), NAVY = C("Navy", "#1E2A4A"), BLUE = C("Blue", "#2563EB"),
  RED = C("Red", "#DC2626"), GREEN = C("Green", "#16A34A"), BEIGE = C("Beige", "#E8DCC3"), BROWN = C("Brown", "#7C4A2D"), YELLOW = C("Yellow", "#FACC15"),
  PINK = C("Pink", "#EC4899"), SILVER = C("Silver", "#C9CCD1"), GOLD = C("Gold", "#D4AF37"), CHARCOAL = C("Charcoal Gray", "#3A3D42"), CREAM = C("Cream", "#F5EEDC");
const CLOTHING = [BLACK, WHITE, GREY, CHARCOAL, NAVY, BLUE, RED, GREEN, BEIGE, BROWN, PINK, YELLOW];
const DEVICE = [BLACK, WHITE, SILVER, GOLD, BLUE, GREY, GREEN];
const nums = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));

type Family = { id: string; cat: RegExp; ind?: RegExp; sizeLabel: string; sizes: string[]; colors: PresetColor[]; useColors?: boolean; useSizes?: boolean };
/** Built-in suggestions, matched on the category name first and then on the industry name. The first match wins. */
const FAMILIES: Family[] = [
  { id: "Shoes", cat: /\b(shoe|sneaker|sandal|boot|footwear|slipper|heel|loafer)/, sizeLabel: "Shoe size", sizes: nums(36, 47), colors: CLOTHING },
  { id: "Kids clothing", cat: /\b(kid|child|baby|babies|infant|boy|girl|toddler|school)/, sizeLabel: "Age", sizes: ["0-3M", "3-6M", "6-12M", "1-2Y", "2-3Y", "3-4Y", "5-6Y", "7-8Y", "9-10Y", "11-12Y"], colors: CLOTHING },
  { id: "Phones", cat: /\b(phone|mobile|smartphone|iphone|android)/, sizeLabel: "Storage", sizes: ["32GB", "64GB", "128GB", "256GB", "512GB", "1TB"], colors: DEVICE },
  { id: "Computers", cat: /\b(laptop|computer|tablet|ipad|notebook|desktop)/, sizeLabel: "Storage", sizes: ["128GB", "256GB", "512GB", "1TB", "2TB"], colors: DEVICE },
  { id: "Screens", cat: /\b(tv|television|monitor|screen)/, sizeLabel: "Screen size", sizes: ['24"', '32"', '40"', '43"', '50"', '55"', '65"', '75"'], colors: [], useColors: false },
  { id: "Paint", cat: /\b(paint|coating|varnish)/, sizeLabel: "Volume", sizes: ["1L", "4L", "10L", "20L"], colors: [WHITE, CREAM, GREY, BLACK, RED, BLUE, GREEN, YELLOW, BROWN] },
  { id: "Clothing", cat: /\b(shirt|t-shirt|jacket|dress|trouser|pant|jean|suit|abaya|hijab|scarf|coat|sweater|hoodie|skirt|short|uniform|underwear|sock|cloth|wear|apparel|fashion|blazer|jersey|garment)/, ind: /\b(cloth|fashion|apparel|wear)/, sizeLabel: "Size", sizes: ["XS", "S", "M", "L", "XL", "XXL", "3XL"], colors: CLOTHING },
  { id: "Liquids and cleaning", cat: /\b(oil|water|juice|drink|beverage|milk|soda|syrup|vinegar|sauce|liquid|detergent|bleach|sanitizer|sanitiser|disinfect|shampoo|lotion|chemical|cleaning|soap)/, ind: /\b(chemical|cleaning)/, sizeLabel: "Volume", sizes: ["250ml", "500ml", "1L", "2L", "5L", "10L", "20L"], colors: [], useColors: false },
  { id: "Dry food and farm", cat: /\b(rice|sugar|flour|wheat|maize|pasta|macaroni|salt|bean|lentil|pulse|grain|cereal|spice|coffee|tea|food|fertili[sz]er|seed|feed|cement|powder|biscuit|snack|date|nut|sweet|candy)/, ind: /\b(food|grocer|agri|farm)/, sizeLabel: "Weight", sizes: ["500g", "1kg", "2kg", "5kg", "10kg", "25kg", "50kg"], colors: [], useColors: false },
  { id: "Packaging", cat: /\b(packag|bag|box|carton|bottle|container|plastic|cup|wrap|tape|sack|jar|lid)/, ind: /\bpackag/, sizeLabel: "Size", sizes: ["Small", "Medium", "Large", "Extra large"], colors: [WHITE, C("Kraft brown", "#B08B5B"), BLACK, C("Clear", "#E6EEF5")] },
  { id: "Home and furniture", cat: /\b(furniture|sofa|couch|bed|mattress|chair|table|desk|wardrobe|shelf|curtain|carpet|rug|kitchen)/, ind: /\b(home|house)/, sizeLabel: "Size", sizes: ["Small", "Medium", "Large"], colors: [WHITE, BLACK, GREY, BROWN, BEIGE, NAVY] },
  { id: "Electronics", cat: /\b(electr|appliance|charger|cable|speaker|headphone|camera)/, ind: /\belectr/, sizeLabel: "Size", sizes: [], colors: DEVICE, useSizes: false },
];

const NONE: Preset = { sizeLabel: "Size", sizes: [], colors: [], useSizes: true, useColors: true };

/** The suggestion for a category: the owner's own list for the category, else for its industry, else the built-in one, else nothing. */
export function resolvePreset(rows: PresetRow[], ind: { id: string; name: string } | undefined, cat: { id: string; name: string } | undefined): Resolved {
  const mine = (r: PresetRow): Resolved => ({ sizeLabel: r.sizeLabel, sizes: r.sizes, colors: r.colors, useSizes: r.useSizes, useColors: r.useColors, source: r.categoryId ? "category" : "industry" });
  const byCat = cat && rows.find(r => r.categoryId === cat.id);
  if (byCat) return mine(byCat);
  const byInd = ind && rows.find(r => r.industryId === ind.id);
  if (byInd) return mine(byInd);
  const cn = (cat?.name ?? "").toLowerCase(), inn = (ind?.name ?? "").toLowerCase();
  const f = FAMILIES.find(x => cn && x.cat.test(cn)) ?? FAMILIES.find(x => inn && x.ind?.test(inn));
  if (!f) return { ...NONE, source: "none" };
  return { sizeLabel: f.sizeLabel, sizes: f.sizes, colors: f.colors, useSizes: f.useSizes ?? true, useColors: f.useColors ?? true, source: "built-in", family: f.id };
}
/** What the built-in list would be for a name, used as the starting point in the editor. */
export const builtIn = (ind?: { id: string; name: string }, cat?: { id: string; name: string }) => resolvePreset([], ind, cat);

type Db = { id: string; industry_id: string | null; category_id: string | null; size_label: string; sizes: unknown; colors: unknown; use_sizes: boolean; use_colors: boolean };
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const cols = (v: unknown): PresetColor[] => (Array.isArray(v) ? v.filter((x): x is PresetColor => !!x && typeof (x as PresetColor).label === "string" && /^#[0-9a-fA-F]{6}$/.test((x as PresetColor).hex)) : []);
const fromDb = (r: Db): PresetRow => ({ id: r.id, industryId: r.industry_id, categoryId: r.category_id, sizeLabel: r.size_label, sizes: strs(r.sizes), colors: cols(r.colors), useSizes: r.use_sizes, useColors: r.use_colors });

/** The owner's saved lists. `ready` is false until the table exists (migration 0112): the built-in suggestions still work. */
export function useVariantPresets() {
  const [rows, setRows] = useState<PresetRow[]>([]);
  const [ready, setReady] = useState(false);
  const load = useCallback(async () => {
    if (!supabase) return;
    const r = await supabase.from("variant_presets").select("*");
    if (r.error) { setReady(false); return; }
    setReady(true); setRows(((r.data ?? []) as Db[]).map(fromDb));
  }, []);
  useEffect(() => { void load(); }, [load]);
  return { rows, ready, reload: load };
}

export async function savePreset(scope: { industryId?: string; categoryId?: string }, p: Preset) {
  if (!supabase) throw new Error("Not connected");
  const row = { industry_id: scope.industryId ?? null, category_id: scope.categoryId ?? null, size_label: p.sizeLabel.trim() || "Size", sizes: p.sizes, colors: p.colors, use_sizes: p.useSizes, use_colors: p.useColors, updated_at: new Date().toISOString() };
  const q = supabase.from("variant_presets");
  const key = scope.categoryId ? "category_id" : "industry_id";
  const id = scope.categoryId ?? scope.industryId;
  const ex = await q.select("id").eq(key, id!).maybeSingle();
  const res = ex.data ? await supabase.from("variant_presets").update(row).eq("id", ex.data.id) : await supabase.from("variant_presets").insert(row);
  if (res.error) throw res.error;
}
export async function clearPreset(scope: { industryId?: string; categoryId?: string }) {
  if (!supabase) throw new Error("Not connected");
  const res = await supabase.from("variant_presets").delete().eq(scope.categoryId ? "category_id" : "industry_id", (scope.categoryId ?? scope.industryId)!);
  if (res.error) throw res.error;
}
