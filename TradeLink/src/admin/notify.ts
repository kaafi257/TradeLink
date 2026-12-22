import { useCallback, useEffect, useMemo, useState } from "react";
import { Share2, Banknote, Bell, CircleAlert, ClipboardList, MessageSquareText, PackageCheck, PackageX, ShieldCheck, ShoppingBag, Star, Store, TriangleAlert, Truck, type LucideIcon } from "lucide-react";
import { requireSupabase, type Role } from "../lib/supabase";
import { useAdmin } from "./AdminData";
import { allowed, currentItem } from "./nav";

export type Notice = { id: string; kind: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string };

/** How each kind of notification looks. Unknown kinds fall back to a plain bell, so new events always show up. */
export const KINDS: Record<string, { Icon: LucideIcon; tone: "blue" | "green" | "amber" | "red"; label: string }> = {
  order_new: { Icon: ShoppingBag, tone: "blue", label: "Orders" },
  payment_submitted: { Icon: ShieldCheck, tone: "amber", label: "Payments" },
  quote_new: { Icon: ClipboardList, tone: "blue", label: "Quotes" },
  delivery_new: { Icon: Truck, tone: "blue", label: "Deliveries" },
  delivery_done: { Icon: PackageCheck, tone: "green", label: "Deliveries" },
  delivery_failed: { Icon: CircleAlert, tone: "red", label: "Deliveries" },
  social_assigned: { Icon: Share2, tone: "blue", label: "Marketing" },
  social_review: { Icon: Share2, tone: "amber", label: "Marketing" },
  delivery_ready: { Icon: Truck, tone: "blue", label: "Deliveries" },
  delivery_picked_up: { Icon: Truck, tone: "blue", label: "Deliveries" },
  delivery_cancel_answer: { Icon: Truck, tone: "amber", label: "Deliveries" },
  delivery_removed: { Icon: PackageX, tone: "red", label: "Deliveries" },
  order_delivered: { Icon: PackageCheck, tone: "green", label: "Orders" },
  order_cancelled: { Icon: PackageX, tone: "red", label: "Orders" },
  cash_handover: { Icon: Banknote, tone: "green", label: "Money" },
  payout: { Icon: Banknote, tone: "green", label: "Money" },
  driver_payout: { Icon: Banknote, tone: "green", label: "Money" },
  review_new: { Icon: Star, tone: "amber", label: "Reviews" },
  report_digest: { Icon: ClipboardList, tone: "blue", label: "Reports" },
  report_alert: { Icon: TriangleAlert, tone: "amber", label: "Reports" },
  low_stock: { Icon: TriangleAlert, tone: "amber", label: "Stock" },
  report_new: { Icon: MessageSquareText, tone: "blue", label: "Team" },
  support: { Icon: MessageSquareText, tone: "blue", label: "Support" },
  product_approved: { Icon: Store, tone: "green", label: "Suppliers" },
  product_rejected: { Icon: Store, tone: "red", label: "Suppliers" },
  supplier_approved: { Icon: Store, tone: "green", label: "Suppliers" },
  supplier_rejected: { Icon: Store, tone: "red", label: "Suppliers" },
  supplier_suspended: { Icon: Store, tone: "red", label: "Suppliers" },
  supplier_reactivated: { Icon: Store, tone: "green", label: "Suppliers" },
};
export const kindOf = (k: string) => KINDS[k] ?? { Icon: Bell, tone: "blue" as const, label: "Updates" };

export function ago(iso: string) {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 2880 ? "yesterday" : `${Math.round(m / 1440)} days ago`;
}

/** The signed-in person's notifications: newest first, updated live (and every 20 s as a safety net). */
export function useNotifications(limit = 60) {
  const { profile, can } = useAdmin();
  const [all, setItems] = useState<Notice[]>([]);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    try {
      const { data, error } = await requireSupabase().from("notifications").select("id, kind, title, body, link, read_at, created_at").order("created_at", { ascending: false }).limit(limit);
      if (!error && data) setItems(data as Notice[]);
    } catch { /* keep what is shown */ }
    setLoading(false);
  }, [limit]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState !== "hidden") void load(); }, 20000);
    const f = () => void load();
    window.addEventListener("focus", f); document.addEventListener("visibilitychange", f);
    let ch: ReturnType<ReturnType<typeof requireSupabase>["channel"]> | null = null;
    try {
      const db = requireSupabase();
      ch = db.channel(`notif-${Math.random().toString(36).slice(2, 8)}`).on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, () => void load()).subscribe();
    } catch { /* the 20 s refresh still works */ }
    return () => { window.clearInterval(t); window.removeEventListener("focus", f); document.removeEventListener("visibilitychange", f); if (ch) void requireSupabase().removeChannel(ch); };
  }, [load]);
  const markRead = useCallback(async (ids?: string[]) => {
    const now = new Date().toISOString();
    setItems(cur => cur.map(n => (!n.read_at && (!ids || ids.includes(n.id)) ? { ...n, read_at: now } : n)));
    try {
      let q = requireSupabase().from("notifications").update({ read_at: now }).is("read_at", null);
      if (ids) q = q.in("id", ids);
      await q;
    } catch { /* the next refresh sets it right */ }
  }, []);
  // Only what belongs to this person's pages: a notice whose page they cannot open is not shown (the super admin sees everything).
  const items = useMemo(() => all.filter(n => {
    // Notices for the supplier portal or the customer site belong to those apps, not to the staff app.
    if (n.link && !n.link.startsWith("/admin")) return false;
    if (profile.super) return true;
    const path = safeLink(n.link).split(/[?#]/)[0];
    const page = currentItem(path);
    return !page || allowed(page, profile.role as Role, can, false);
  }), [all, profile.super, profile.role, can]);
  return { items, loading, unread: items.filter(n => !n.read_at).length, markRead, reload: load };
}

/** A notification link must stay inside the app. Anything else goes to the dashboard. */
export const safeLink = (l: string | null) => (l && l.startsWith("/") && !l.startsWith("//") ? l : "/admin");
