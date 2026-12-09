import { useMemo, useState } from "react";
import { buildCustomers, type Customer } from "../../lib/customers";
import { money } from "../../lib/format";
import { ChevronDown, Phone, Search, Users } from "lucide-react";
import { ago, initialsOf } from "../Records";
import { shortDate } from "../../lib/format";
import { useAdmin } from "../AdminData";
import "./orders.css";

const DAY = 86400000;
const TABS: [string, string, (c: Customer) => boolean][] = [
  ["all", "All", () => true],
  ["repeat", "Repeat", c => c.enquiries + c.orders.length > 1],
  ["recent", "Last 30 days", c => Date.now() - new Date(c.last).getTime() < 30 * DAY],
];

/** Same quiet list as Orders, Inventory and Payments: header, tabs with counts, one row per customer, details on tap. */
export default function Customers() {
  const { quotes, orders, search } = useAdmin();
  const [tab, setTab] = useState("all");
  const [open, setOpen] = useState<string | null>(null);
  // One row per person: enquiries and orders are merged by phone number (0915…, +251915… and 251915… are the same person).
  const customers = useMemo(() => buildCustomers(quotes, orders), [quotes, orders]);
  const s = search.toLowerCase();
  const match = (c: Customer, k: string) => TABS.find(t => t[0] === k)![2](c);
  const count = (k: string) => customers.filter(c => match(c, k)).length;
  const rows = customers.filter(c => match(c, tab) && `${c.name} ${c.phone} ${c.location}`.toLowerCase().includes(s));

  return (
    <div className="ord cst">
      <header className="ord-h"><h1>Customers</h1><p>One row per person, from quotation enquiries and orders (latest 200 of each).</p></header>
      <nav className="ord-tabs" aria-label="Customer group">
        {TABS.map(([k, label]) => <button key={k} className={tab === k ? "on" : ""} aria-pressed={tab === k} onClick={() => setTab(k)}>{label}<span>{count(k)}</span></button>)}
      </nav>
      {rows.length === 0 ? (
        <div className="ord-empty"><Users size={26} /><b>{customers.length ? "No customers match" : "No customers yet"}</b>{search && <small><Search size={13} /> Search: {search}</small>}</div>
      ) : (
        <div className="ord-table" role="table" aria-label="Customers">
          <div className="ord-row head" role="row"><span>Customer</span><span>Location</span><span className="r">Orders</span><span>Latest</span><span /></div>
          {rows.map(c => {
            const isOpen = open === c.key;
            return (
              <div key={c.key} className={`ord-item${isOpen ? " open" : ""}`} role="rowgroup">
                <div className="ord-row" role="row">
                  <button className="prd-pb" onClick={() => setOpen(isOpen ? null : c.key)} aria-expanded={isOpen} aria-label={`Details of ${c.name}`}>
                    <i className="ord-av">{initialsOf(c.name)}</i>
                    <span className="ord-cu"><b>{c.name}</b><small>{c.phone}</small></span>
                    <ChevronDown size={15} />
                  </button>
                  <span className="ord-dt cst-lo">{c.location || "—"}</span>
                  <span className="ord-am r cst-ct"><b>{c.orders.length + c.enquiries}</b></span>
                  <span className="ord-dt cst-la">{ago(c.last)} ago</span>
                  <span className="ord-ac"><a className="ord-b main" href={`tel:${c.phone.replace(/[^\d+]/g, "")}`} aria-label={`Call ${c.name}`}><Phone size={14} /> Call</a></span>
                </div>
                {isOpen && (
                  <dl className="ord-more">
                    <div><dt>Phone</dt><dd>{c.phone}</dd></div>
                    <div><dt>Email</dt><dd>{c.email || "—"}</dd></div>
                    <div><dt>Location</dt><dd>{c.location || "—"}</dd></div>
                    <div><dt>First contact</dt><dd>{shortDate(c.first)}</dd></div>
                    <div><dt>Latest contact</dt><dd>{shortDate(c.last)}</dd></div>
                    <div><dt>Enquiries · Orders</dt><dd>{c.enquiries} · {c.orders.length}</dd></div>
                    <div><dt>Paid so far</dt><dd>{money(c.spent)}</dd></div>
                    {c.orders.length > 0 && <div className="wide"><dt>Orders</dt><dd className="cst-orders">{c.orders.map(o => <span key={o.id}><b>{o.order_number}</b> · {shortDate(o.created_at)} · {o.status.replace(/_/g, " ")} · {money(o.total_amount)}</span>)}</dd></div>}
                  </dl>)}
              </div>);
          })}
        </div>)}
    </div>
  );
}
