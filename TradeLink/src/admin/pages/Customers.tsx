import { useMemo, useState } from "react";
import { ChevronDown, Phone, Search, Users } from "lucide-react";
import { ago, initialsOf } from "../Records";
import { shortDate } from "../../lib/format";
import { useAdmin } from "../AdminData";
import "./orders.css";

type Cust = { name: string; phone: string; email: string | null; location: string; first: string; last: string; count: number };
const DAY = 86400000;
const TABS: [string, string, (c: Cust) => boolean][] = [
  ["all", "All", () => true],
  ["repeat", "Repeat", c => c.count > 1],
  ["recent", "Last 30 days", c => Date.now() - new Date(c.last).getTime() < 30 * DAY],
];

/** Same quiet list as Orders, Inventory and Payments: header, tabs with counts, one row per customer, details on tap. */
export default function Customers() {
  const { quotes, search } = useAdmin();
  const [tab, setTab] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  // One row per phone number, built from quotation enquiries (newest first in `quotes`).
  const customers = useMemo(() => {
    const map = new Map<string, Cust>();
    for (const q of quotes) {
      const c = map.get(q.phone);
      if (!c) map.set(q.phone, { name: q.customer_name, phone: q.phone, email: q.email, location: q.delivery_location, first: q.created_at, last: q.created_at, count: 1 });
      else { c.count += 1; c.first = q.created_at; c.email = c.email || q.email; }
    }
    return [...map.values()];
  }, [quotes]);
  const s = search.toLowerCase();
  const match = (c: Cust, k: string) => TABS.find(t => t[0] === k)![2](c);
  const count = (k: string) => customers.filter(c => match(c, k)).length;
  const rows = customers.filter(c => match(c, tab) && `${c.name} ${c.phone} ${c.location}`.toLowerCase().includes(s));

  return (
    <div className="ord cst">
      <header className="ord-h"><h1>Customers</h1><p>Customer directory built from wholesale quotation enquiries (latest 200).</p></header>
      <nav className="ord-tabs" aria-label="Customer group">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}<span>{count(k)}</span></button>)}
      </nav>
      {rows.length === 0 ? (
        <div className="ord-empty"><Users size={26} /><b>{customers.length ? "No customers match" : "No customers yet"}</b>{search && <small><Search size={13} /> Search: {search}</small>}</div>
      ) : (
        <div className="ord-table" role="table" aria-label="Customers">
          <div className="ord-row head" role="row"><span>Customer</span><span>Location</span><span className="r">Enquiries</span><span>Latest</span><span /></div>
          {rows.map(c => {
            const isOpen = open === c.phone;
            return (
              <div key={c.phone} className={`ord-item${isOpen ? " open" : ""}`} role="rowgroup">
                <div className="ord-row" role="row">
                  <button className="prd-pb" onClick={() => setOpen(isOpen ? null : c.phone)} aria-expanded={isOpen} aria-label={`Details of ${c.name}`}>
                    <i className="ord-av">{initialsOf(c.name)}</i>
                    <span className="ord-cu"><b>{c.name}</b><small>{c.phone}</small></span>
                    <ChevronDown size={15} />
                  </button>
                  <span className="ord-dt cst-lo">{c.location || "—"}</span>
                  <span className="ord-am r cst-ct"><b>{c.count}</b></span>
                  <span className="ord-dt cst-la">{ago(c.last)} ago</span>
                  <span className="ord-ac"><a className="ord-b main" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} aria-label={`Call ${c.name}`}><Phone size={14} /> Call</a></span>
                </div>
                {isOpen && (
                  <dl className="ord-more">
                    <div><dt>Phone</dt><dd>{c.phone}</dd></div>
                    <div><dt>Email</dt><dd>{c.email || "—"}</dd></div>
                    <div><dt>Location</dt><dd>{c.location || "—"}</dd></div>
                    <div><dt>First enquiry</dt><dd>{shortDate(c.first)}</dd></div>
                    <div><dt>Latest enquiry</dt><dd>{shortDate(c.last)}</dd></div>
                    <div><dt>Enquiries</dt><dd>{c.count}</dd></div>
                  </dl>)}
              </div>);
          })}
        </div>)}
    </div>
  );
}
