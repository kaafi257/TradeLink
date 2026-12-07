import { Clock, Mail, MapPin } from "lucide-react";
import { useChannels, useContact } from "../../lib/contact";
import { Icon } from "../../components/ContactActions";
import { useSupplier } from "./context";

/** Customer service: the fastest ways to reach TradeLink, shown under My profile. */
export default function Support() {
  const { supplier } = useSupplier();
  const c = useContact();
  const msg = `Hello TradeLink, this is ${supplier?.name ?? "a supplier"}. I need help with my supplier account.`;
  const list = useChannels(msg);
  return (
    <div className="sp-grid">
      <section className="sp-card">
        <h3>Customer service</h3>
        <p className="sp-hint">Message TradeLink about orders, payments, product approvals or your account.</p>
        <div className="contact-pills">
          {list.map(ch => <a key={ch.key} className={`pill pill-${ch.key}`} href={ch.href} {...(ch.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}><Icon k={ch.key} size={16} />{ch.label}</a>)}
        </div>
        {list.length === 0 && <p className="sp-empty small">Contact details are not set up yet.</p>}
        <dl className="sp-facts">
          {c.email && <div><dt><Mail size={13} /> Email</dt><dd><a href={`mailto:${c.email}`}>{c.email}</a></dd></div>}
          {c.hours && <div><dt><Clock size={13} /> Hours</dt><dd>{c.hours}</dd></div>}
          {c.address && <div><dt><MapPin size={13} /> Office</dt><dd>{c.address}</dd></div>}
        </dl>
      </section>
    </div>
  );
}
