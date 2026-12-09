import type { OrderRow, Quote } from "./supabase";

/** The same person can write a phone number in several ways (0915…, +251915…, with spaces). The last 9 digits identify the number. */
export const phoneKey = (p: string | null | undefined): string => {
  const d = (p ?? "").replace(/\D/g, "");
  return d.length >= 7 ? d.slice(-9) : (p ?? "").trim().toLowerCase();
};

export type Customer = {
  key: string; name: string; phone: string; email: string | null; location: string; first: string; last: string;
  enquiries: number; orders: OrderRow[]; spent: number;
};

/** One row per person: quotation enquiries and real orders are merged by phone number. Both lists are newest first. */
export function buildCustomers(quotes: Quote[], orders: OrderRow[]): Customer[] {
  const map = new Map<string, Customer>();
  const touch = (phone: string, name: string, at: string, email: string | null, location: string) => {
    const k = phoneKey(phone);
    let c = map.get(k);
    if (!c) { c = { key: k, name, phone, email, location, first: at, last: at, enquiries: 0, orders: [], spent: 0 }; map.set(k, c); }
    if (new Date(at) > new Date(c.last)) { c.last = at; c.name = name || c.name; c.location = location || c.location; c.phone = phone || c.phone; }
    if (new Date(at) < new Date(c.first)) c.first = at;
    c.email = c.email || email;
    return c;
  };
  for (const q of quotes) touch(q.phone, q.customer_name, q.created_at, q.email, q.delivery_location).enquiries += 1;
  for (const o of orders) {
    const c = touch(o.phone, o.customer_name, o.created_at, null, o.delivery_location);
    c.orders.push(o);
    if (o.status !== "cancelled") c.spent += Number(o.amount_paid ?? 0) > 0 ? Number(o.amount_paid) : 0;
  }
  return [...map.values()].sort((a, b) => new Date(b.last).getTime() - new Date(a.last).getTime());
}
