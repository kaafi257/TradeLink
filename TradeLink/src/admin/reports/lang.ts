import { useSyncExternalStore } from "react";

export type RL = "en" | "so" | "am";
export const RLANGS: { code: RL; label: string }[] = [{ code: "en", label: "English" }, { code: "so", label: "Soomaali" }, { code: "am", label: "አማርኛ" }];
const KEY = "ash-report-lang";
let cur: RL = (() => { try { const v = localStorage.getItem(KEY); return v === "so" || v === "am" ? v : "en"; } catch { return "en"; } })();
const subs = new Set<() => void>();
export const setRL = (l: RL) => { cur = l; try { localStorage.setItem(KEY, l); } catch { /* storage blocked */ } subs.forEach(f => f()); };
export const useRL = (): RL => useSyncExternalStore(f => { subs.add(f); return () => { subs.delete(f); }; }, () => cur, () => "en");

type S = Record<RL, string>;
const UI: Record<string, S> = {
  highlights: { en: "Highlights", so: "Muhiimaddaha", am: "ዋና ዋና ነጥቦች" },
  attention: { en: "Needs attention", so: "U baahan fiiro gaar ah", am: "ትኩረት የሚሹ" },
  tapOpen: { en: "Tap to open the details", so: "Taabo si aad faahfaahinta u furto", am: "ዝርዝሩን ለመክፈት ይንኩ" },
  writtenFrom: { en: "written from your live records", so: "laga qoray diiwaankaaga tooska ah", am: "ከቀጥታ መዝገብዎ የተጻፈ" },
  revenue: { en: "Revenue", so: "Dakhli", am: "ገቢ" },
  orders: { en: "Orders", so: "Dalabyo", am: "ትዕዛዞች" },
  inquiries: { en: "Inquiries", so: "Weydiimo", am: "ጥያቄዎች" },
  newCustomers: { en: "New customers", so: "Macaamiil cusub", am: "አዲስ ደንበኞች" },
  pendingOrders: { en: "Pending orders", so: "Dalabyada sugaya", am: "በመጠባበቅ ላይ ያሉ ትዕዛዞች" },
  outOfStock: { en: "Out-of-stock products", so: "Badeecadaha dhammaaday", am: "ያለቁ ምርቶች" },
  suppliersVerify: { en: "Suppliers to verify", so: "Alaab-qeybiyeyaasha la xaqiijinayo", am: "ማረጋገጫ የሚጠብቁ አቅራቢዎች" },
  copy: { en: "Copy", so: "Koobi", am: "ቅዳ" },
  copied: { en: "Copied", so: "La koobiyay", am: "ተቀድቷል" },
  image: { en: "Image", so: "Sawir", am: "ምስል" },
  email: { en: "Email", so: "Iimayl", am: "ኢሜይል" },
  preparing: { en: "Preparing…", so: "Waa la diyaarinayaa…", am: "በማዘጋጀት ላይ…" },
  report: { en: "Business report", so: "Warbixinta ganacsiga", am: "የንግድ ሪፖርት" },
  summary: { en: "Business summary", so: "Soo koob ganacsi", am: "የንግድ ማጠቃለያ" },
  generated: { en: "Generated", so: "La sameeyay", am: "የተዘጋጀው" },
  vsBefore: { en: "vs before", so: "marka loo eego hore", am: "ከበፊት ጋር" },
  pdfNoAm: { en: "", so: "", am: "PDF is available in English and Somali. Use Image for Amharic." },
  language: { en: "Report language", so: "Luqadda warbixinta", am: "የሪፖርት ቋንቋ" },
};
export const tr = (k: keyof typeof UI | string, l: RL) => UI[k]?.[l] ?? UI[k]?.en ?? k;

const PERIODS: Record<string, S> = {
  "Today": { en: "Today", so: "Maanta", am: "ዛሬ" }, "Yesterday": { en: "Yesterday", so: "Shalay", am: "ትናንት" },
  "Last 7 days": { en: "Last 7 days", so: "7-dii maalmood ee la soo dhaafay", am: "ያለፉት 7 ቀናት" }, "Last 30 days": { en: "Last 30 days", so: "30-kii maalmood ee la soo dhaafay", am: "ያለፉት 30 ቀናት" },
  "This month": { en: "This month", so: "Bishan", am: "በዚህ ወር" }, "Last month": { en: "Last month", so: "Bishii hore", am: "ባለፈው ወር" },
  "This quarter": { en: "This quarter", so: "Rubuc-sanadkan", am: "በዚህ ሩብ ዓመት" }, "This year": { en: "This year", so: "Sanadkan", am: "በዚህ ዓመት" },
};
export const periodLabel = (label: string, l: RL) => PERIODS[label]?.[l] ?? label;

type Fill = Record<string, string | number>;
const fill = (t: string, v: Fill) => t.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));
const TXT: Record<string, S> = {
  up: { en: "up {p}% on the previous period", so: "kor u kacay {p}% marka la barbardhigo muddadii hore", am: "ከቀዳሚው ጊዜ {p}% ጨምሯል" },
  down: { en: "down {p}% on the previous period", so: "hoos u dhacay {p}% marka la barbardhigo muddadii hore", am: "ከቀዳሚው ጊዜ {p}% ቀንሷል" },
  fresh: { en: "new compared with the previous period", so: "cusub marka la barbardhigo muddadii hore", am: "ከቀዳሚው ጊዜ ጋር ሲነጻጸር አዲስ" },
  same: { en: "no change", so: "isbeddel ma jiro", am: "ምንም ለውጥ የለም" },
  rev: { en: "Revenue was {v}, {c}.", so: "Dakhliga waa {v}, {c}.", am: "ገቢ {v} ነው፣ {c}።" },
  ord: { en: "Orders placed: {n}, {c}.{a}", so: "Dalabyada la dhigay: {n}, {c}.{a}", am: "የተሰጡ ትዕዛዞች፦ {n}፣ {c}።{a}" },
  avg: { en: " Average order: {v}.", so: " Celceliska dalabka: {v}.", am: " አማካይ ትዕዛዝ፦ {v}።" },
  cus: { en: "New customers: {n}, {c}.", so: "Macaamiisha cusub: {n}, {c}.", am: "አዲስ ደንበኞች፦ {n}፣ {c}።" },
  qts: { en: "Inquiries received: {n}, {c}.", so: "Weydiimaha la helay: {n}, {c}.", am: "የደረሱ ጥያቄዎች፦ {n}፣ {c}።" },
  best: { en: "Best seller: {name} ({rev} from {qty} units).{nx}", so: "Badeecadda ugu iibsiga badan: {name} ({rev} oo laga helay {qty} cutub).{nx}", am: "ከፍተኛ ሽያጭ፦ {name} ({qty} ዩኒት፣ {rev})።{nx}" },
  next: { en: " Next: {name}.", so: " Xigta: {name}.", am: " ቀጣይ፦ {name}።" },
  pend: { en: "Orders still pending: {n}.", so: "Dalabyada weli sugaya: {n}.", am: "አሁንም በመጠባበቅ ላይ ያሉ ትዕዛዞች፦ {n}።" },
  out: { en: "Products out of stock: {n}.", so: "Badeecadaha dhammaaday: {n}.", am: "ያለቁ ምርቶች፦ {n}።" },
  sup: { en: "Suppliers waiting for verification: {n}.", so: "Alaab-qeybiyeyaasha sugaya xaqiijin: {n}.", am: "ማረጋገጫ የሚጠብቁ አቅራቢዎች፦ {n}።" },
};
export const tx = (k: string, l: RL, v: Fill = {}) => fill(TXT[k]?.[l] ?? TXT[k]?.en ?? k, v);
