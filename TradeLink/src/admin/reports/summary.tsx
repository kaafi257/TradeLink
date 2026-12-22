import { useMemo, useState, type ReactNode } from "react";
import { Download, ImageIcon, Target, Pencil, AlertTriangle, Banknote, Check, Copy, FileQuestion, Mail, MessageCircle, Package, ShoppingCart, Sparkles, UserPlus } from "lucide-react";
import { fmtMoney, fmtN, iso, num, pct, rangeFor, useRpc, type Range } from "./api";
import { Cards, Err, Spin, type Card } from "./parts";
import { YearOnYear } from "./yoy";
import { shareImage, summaryPDF, type CardData } from "./shareCard";

type Ctx = { r: Range; args: { p_from: string; p_to: string }; go: (t: string) => void };
type Tone = "good" | "bad" | "info";
type Line = { tone: Tone; text: string };

const change = (cur: number, prev: number) => {
  const d = pct(cur, prev);
  return prev > 0 ? `${d >= 0 ? "up" : "down"} ${Math.abs(d)}% on the previous period` : cur > 0 ? "new compared with the previous period" : "no change";
};

/** Plain-language highlights worked out from the same numbers the other tabs show. */
function highlights(o: Record<string, number>, top: { name: string; revenue: number; qty: number }[], pending: number): Line[] {
  const L: Line[] = [];
  const rev = num(o.revenue), revP = num(o.revenue_prev), ord = num(o.orders_total), ordP = num(o.orders_prev);
  L.push({ tone: rev >= revP ? "good" : "bad", text: `Revenue was ${fmtMoney(rev)}, ${change(rev, revP)}.` });
  L.push({ tone: ord >= ordP ? "good" : "bad", text: `${fmtN(ord)} order${ord === 1 ? "" : "s"} placed, ${change(ord, ordP)}${ord ? `, averaging ${fmtMoney(rev / ord)} each` : ""}.` });
  const cn = num(o.customers_new);
  L.push({ tone: cn >= num(o.customers_new_prev) ? "good" : "info", text: `${fmtN(cn)} new customer${cn === 1 ? "" : "s"}, ${change(cn, num(o.customers_new_prev))}.` });
  const q = num(o.quotes_total);
  L.push({ tone: "info", text: `${fmtN(q)} inquir${q === 1 ? "y" : "ies"} received, ${change(q, num(o.quotes_prev))}.` });
  if (top.length) L.push({ tone: "good", text: `Best seller: ${top[0].name} with ${fmtMoney(top[0].revenue)} from ${fmtN(top[0].qty)} units${top[1] ? `, followed by ${top[1].name}` : ""}.` });
  if (pending > 0) L.push({ tone: "bad", text: `${fmtN(pending)} order${pending === 1 ? " is" : "s are"} still pending in this period.` });
  if (num(o.products_out) > 0) L.push({ tone: "bad", text: `${fmtN(o.products_out)} product${num(o.products_out) === 1 ? " is" : "s are"} out of stock.` });
  if (num(o.suppliers_pending) > 0) L.push({ tone: "bad", text: `${fmtN(o.suppliers_pending)} supplier${num(o.suppliers_pending) === 1 ? " is" : "s are"} waiting for verification.` });
  return L;
}

export function Summary({ c, updated }: { c: Ctx; updated: string }) {
  const { data: o, error, loading } = useRpc<Record<string, number>>("report_overview", c.args);
  const tp = useRpc<{ name: string; qty: number; revenue: number }[]>("report_top_products", { ...c.args, p_limit: 3 });
  const os = useRpc<Record<string, any>>("report_order_summary", c.args);
  const [copied, setCopied] = useState(false);
  const pending = num(os.data?.pending);
  const lines = useMemo(() => (o ? highlights(o, tp.data || [], pending) : []), [o, tp.data, pending]);
  const text = useMemo(() => `Ashawa Online report · ${c.r.label}\n\n` + lines.map(l => "• " + l.text).join("\n") + `\n\nGenerated ${updated}`, [lines, c.r.label, updated]);
  if (loading && !o) return <Spin />;
  if (!o) return <Err msg={error} />;

  const cards: Card[] = [
    { key: "r", icon: <Banknote />, label: "Revenue", value: fmtMoney(o.revenue), cur: num(o.revenue), prev: num(o.revenue_prev), onClick: () => c.go("financial") },
    { key: "o", icon: <ShoppingCart />, label: "Orders", value: fmtN(o.orders_total), cur: num(o.orders_total), prev: num(o.orders_prev), onClick: () => c.go("orders") },
    { key: "q", icon: <FileQuestion />, label: "Inquiries", value: fmtN(o.quotes_total), cur: num(o.quotes_total), prev: num(o.quotes_prev), onClick: () => c.go("inquiries") },
    { key: "n", icon: <UserPlus />, label: "New customers", value: fmtN(o.customers_new), cur: num(o.customers_new), prev: num(o.customers_new_prev), onClick: () => c.go("customers") },
  ];
  const attention: { icon: ReactNode; label: string; n: number; tab: string }[] = [
    { icon: <ShoppingCart />, label: "Pending orders", n: pending, tab: "orders" },
    { icon: <Package />, label: "Out-of-stock products", n: num(o.products_out), tab: "inventory" },
    { icon: <AlertTriangle />, label: "Suppliers to verify", n: num(o.suppliers_pending), tab: "suppliers" },
  ];
  const [busy, setBusy] = useState("");
  const dl = (v: { cur?: number; prev?: number }) => { const p = pct(num(v.cur), num(v.prev)); return `${p >= 0 ? "+" : "-"}${Math.abs(p)}% vs before`; };
  const card: CardData = { title: "Business summary", period: c.r.label, stamp: updated, lines: lines.map(l => l.text), kpis: cards.map(k => ({ label: k.label, value: k.value, delta: dl(k) })) };
  const make = async (kind: "img" | "pdf") => { setBusy(kind); try { if (kind === "img") await shareImage(card); else await summaryPDF(card); } catch { /* cancelled or blocked */ } finally { setBusy(""); } };
  const copy = async () => { try { await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ } };
  const enc = encodeURIComponent(text);

  return (
    <>
      <Cards cards={cards} />
      <Targets />
      <YearOnYear />
      <section className="ix-panel wide rp-sum">
        <header><div><Sparkles /><span><b>Highlights</b><small>{c.r.label} · written from your live records</small></span></div>
          <div className="rp-share rp-noprint">
            <button type="button" onClick={() => make("img")} disabled={!!busy}><ImageIcon />{busy === "img" ? "Preparing…" : "Image"}</button>
            <button type="button" onClick={() => make("pdf")} disabled={!!busy}><Download />{busy === "pdf" ? "Preparing…" : "PDF"}</button>
            <button type="button" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? "Copied" : "Copy"}</button>
            <a href={`https://wa.me/?text=${enc}`} target="_blank" rel="noopener noreferrer"><MessageCircle />WhatsApp</a>
            <a href={`mailto:?subject=${encodeURIComponent("Ashawa Online report · " + c.r.label)}&body=${enc}`}><Mail />Email</a>
          </div>
        </header>
        <div className="ix-body"><ul className="rp-hl">{lines.map((l, i) => <li key={i} className={l.tone}><i />{l.text}</li>)}</ul></div>
      </section>
      <section className="ix-panel wide rp-noprint">
        <header><div><AlertTriangle /><span><b>Needs attention</b><small>Tap to open the details</small></span></div></header>
        <div className="ix-body"><div className="rp-attn">{attention.map(a => (
          <button key={a.tab} type="button" className={a.n ? "warn" : "ok"} onClick={() => c.go(a.tab)}>{a.icon}<b>{fmtN(a.n)}</b><span>{a.label}</span></button>))}</div></div>
      </section>
    </>
  );
}

/* ---------- Monthly targets: kept on this device, measured against the current calendar month ---------- */
type Goals = { revenue: number; orders: number };
const KEY = "ash-report-targets";
const loadGoals = (): Goals => { try { const g = JSON.parse(localStorage.getItem(KEY) || "{}"); return { revenue: num(g.revenue), orders: num(g.orders) }; } catch { return { revenue: 0, orders: 0 }; } };

function Bar({ label, value, goal, money, projected }: { label: string; value: number; goal: number; money?: boolean; projected: number }) {
  const f = money ? fmtMoney : fmtN, p = goal > 0 ? Math.min(100, Math.round((value / goal) * 100)) : 0, hit = goal > 0 && value >= goal;
  const onTrack = goal > 0 && projected >= goal;
  return (
    <div className="rp-goal">
      <div className="rp-goal-top"><b>{label}</b><span>{f(value)} of {f(goal)}</span><em className={hit || onTrack ? "ok" : "warn"}>{hit ? "Target reached" : onTrack ? "On track" : "Behind"}</em></div>
      <div className="rp-bar" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={label}><i className={hit || onTrack ? "ok" : "warn"} style={{ width: `${p}%` }} /></div>
      <small>{p}% done · on this pace the month ends near {f(Math.round(projected))}</small>
    </div>
  );
}

export function Targets() {
  const mr = useMemo(() => rangeFor("month", "", ""), []);
  const { data: o } = useRpc<Record<string, number>>("report_overview", { p_from: iso(mr.from), p_to: iso(mr.to) });
  const [goals, setGoals] = useState<Goals>(loadGoals);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState({ revenue: "", orders: "" });
  const now = new Date(), day = now.getDate(), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate(), left = days - day;
  const rev = num(o?.revenue), ord = num(o?.orders_total);
  const proj = (v: number) => (day > 0 ? (v / day) * days : v);
  const save = () => { const g = { revenue: Math.max(0, num(draft.revenue)), orders: Math.max(0, num(draft.orders)) }; try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* storage blocked */ } setGoals(g); setEdit(false); };
  const has = goals.revenue > 0 || goals.orders > 0;
  const need = goals.revenue > rev && left > 0 ? Math.ceil((goals.revenue - rev) / left) : 0;
  return (
    <section className="ix-panel wide rp-noprint">
      <header><div><Target /><span><b>Monthly targets</b><small>{now.toLocaleString([], { month: "long", year: "numeric" })} · {left} day{left === 1 ? "" : "s"} left · saved on this device</small></span></div>
        <div className="rp-share"><button type="button" onClick={() => { setDraft({ revenue: goals.revenue ? String(goals.revenue) : "", orders: goals.orders ? String(goals.orders) : "" }); setEdit(e => !e); }}><Pencil />{has ? "Change" : "Set target"}</button></div></header>
      <div className="ix-body">
        {edit && <div className="rp-goal-form">
          <label>Revenue target (ETB)<input inputMode="numeric" value={draft.revenue} onChange={e => setDraft(d => ({ ...d, revenue: e.target.value.replace(/[^\d]/g, "") }))} placeholder="e.g. 500000" /></label>
          <label>Orders target<input inputMode="numeric" value={draft.orders} onChange={e => setDraft(d => ({ ...d, orders: e.target.value.replace(/[^\d]/g, "") }))} placeholder="e.g. 120" /></label>
          <button type="button" className="rp-save" onClick={save}>Save target</button>
        </div>}
        {!has && !edit && <p className="rp-empty">No target yet. Set a monthly revenue and orders target to track your progress here.</p>}
        {goals.revenue > 0 && <Bar label="Revenue" value={rev} goal={goals.revenue} money projected={proj(rev)} />}
        {goals.orders > 0 && <Bar label="Orders" value={ord} goal={goals.orders} projected={proj(ord)} />}
        {need > 0 && <p className="rp-need">To reach the revenue target you need about <b>{fmtMoney(need)}</b> a day for the rest of the month.</p>}
      </div>
    </section>
  );
}
