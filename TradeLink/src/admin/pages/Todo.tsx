import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Banknote, Building2, CheckCircle2, ChevronRight, ClipboardList, FileText, PackageCheck, ShieldCheck, Truck, Wallet } from "lucide-react";
import { PageHeading } from "../../components/ui";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { callRpc } from "../suite";
import "./todo.css";

type Item = { key: string; title: string; hint: string; to: string; icon: ReactNode; show: boolean; count: number | null };

/** Everything that is waiting for a decision, in one list. Each row opens the screen where it is handled. People only see what they are allowed to act on. */
export default function Todo() {
  const { profile, can, newQuoteCount } = useAdmin();
  const staff = profile.role === "owner" || profile.role === "manager";
  const [n, setN] = useState<Record<string, number | null>>({});
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    const db = requireSupabase();
    const head = { count: "exact" as const, head: true };
    const cnt = async (q: PromiseLike<{ count: number | null; error: unknown }>) => { const r = await q; return r.error ? null : r.count ?? 0; };
    const len = async (p: Promise<unknown[]>) => { try { return (await p).length; } catch { return null; } };
    (async () => {
      const [pay, due, assign, sup, prod, po, checks, suppliers] = await Promise.all([
        can("payments.verify") ? callRpc<{ awaiting_verification: number }>("payment_stats").then(r => Number(r.awaiting_verification ?? 0)).catch(() => null) : null,
        can("payments.view") ? callRpc<{ balance: number }[]>("payout_balances").then(r => r.filter(b => Number(b.balance) > 0).length).catch(() => null) : null,
        can("payments.verify") ? len(callRpc<unknown[]>("payments_to_assign")) : null,
        staff ? cnt(db.from("suppliers").select("id", head).eq("status", "pending")) : null,
        staff ? cnt(db.from("supplier_products").select("id", head).eq("status", "pending")) : null,
        staff ? cnt(db.from("purchase_orders").select("id", head).not("status", "in", "(delivered,cancelled,rejected)")) : null,
        can("verification.manage") ? cnt(db.from("supplier_checks").select("supplier_id", head).not("verified_at", "is", null)) : null,
        can("verification.manage") ? cnt(db.from("suppliers").select("id", head)) : null,
      ]);
      if (!live) return;
      setN({ pay, due, assign, sup, prod, po, verify: checks != null && suppliers != null ? Math.max(0, suppliers - checks) : null });
      setDone(true);
    })().catch(() => setDone(true));
    return () => { live = false; };
  }, [profile.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const items: Item[] = [
    { key: "pay", title: "Transfers to verify", hint: "Customers who sent a bank or mobile payment", to: "/admin/payments", icon: <ShieldCheck />, show: can("payments.verify"), count: n.pay ?? null },
    { key: "assign", title: "Paid orders to assign a driver", hint: "Verified and ready to go out", to: "/admin/payments", icon: <Truck />, show: can("payments.verify"), count: n.assign ?? null },
    { key: "due", title: "Suppliers to pay", hint: "Earnings waiting to be paid out", to: "/admin/payments?side=out", icon: <Wallet />, show: can("payments.view"), count: n.due ?? null },
    { key: "quote", title: "New quotation requests", hint: "Customers waiting for a price", to: "/admin/quotations", icon: <FileText />, show: ["owner", "manager", "sales"].includes(profile.role), count: newQuoteCount },
    { key: "sup", title: "Supplier applications", hint: "New suppliers waiting for approval", to: "/admin/suppliers?tab=suppliers", icon: <Building2 />, show: staff, count: n.sup ?? null },
    { key: "verify", title: "Suppliers to verify", hint: "Check documents and identity", to: "/admin/suppliers?tab=verification", icon: <Banknote />, show: can("verification.manage"), count: n.verify ?? null },
    { key: "prod", title: "Products to approve", hint: "Supplier products waiting to go live", to: "/admin/suppliers?tab=products", icon: <PackageCheck />, show: staff, count: n.prod ?? null },
    { key: "po", title: "Open purchase orders", hint: "Orders for stores not yet delivered", to: "/admin/suppliers?tab=orders", icon: <ClipboardList />, show: staff, count: n.po ?? null },
  ].filter(i => i.show);
  const waiting = items.filter(i => (i.count ?? 0) > 0).sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  const clear = items.filter(i => i.count === 0);
  const total = waiting.reduce((a, i) => a + (i.count ?? 0), 0);

  return (
    <div className="td">
      <PageHeading title="To do" sub={done ? (total ? `${total} ${total === 1 ? "thing needs" : "things need"} your decision.` : "Nothing is waiting for you.") : "Checking what is waiting…"} />
      {done && total === 0 && <div className="td-ok"><CheckCircle2 size={22} /> All clear. Nothing needs your attention right now.</div>}
      <div className="td-list">
        {waiting.map(i => (
          <Link key={i.key} to={i.to} className="td-card hot">
            <span className="td-ic">{i.icon}</span>
            <span className="td-main"><b>{i.title}</b><small>{i.hint}</small></span>
            <span className="td-n">{i.count}</span><ChevronRight size={18} aria-hidden="true" />
          </Link>))}
      </div>
      {clear.length > 0 && (
        <>
          <h3 className="td-sub">Up to date</h3>
          <div className="td-list">
            {clear.map(i => (
              <Link key={i.key} to={i.to} className="td-card">
                <span className="td-ic">{i.icon}</span>
                <span className="td-main"><b>{i.title}</b></span>
                <span className="td-n zero"><CheckCircle2 size={16} /> 0</span><ChevronRight size={18} aria-hidden="true" />
              </Link>))}
          </div>
        </>)}
      {done && !items.length && <p className="td-ok">There is nothing for your role to approve here. Use the menu to open your pages.</p>}
    </div>
  );
}
