import { useNavigate } from "react-router-dom";
import { Building2, ChevronRight, Clock, Mail, MapPin } from "lucide-react";
import { useChannels, useContact } from "../../lib/contact";
import { Icon } from "../../components/ContactActions";
import { useSupplier } from "./context";

/** Customer service: the fastest ways to reach TradeLink, plus a door to the business profile. */
export default function Support() {
  const { supplier } = useSupplier();
  const nav = useNavigate();
  const c = useContact();
  const msg = `Hello TradeLink, this is ${supplier?.name ?? "a supplier"}. I need help with my supplier account.`;
  const list = useChannels(msg);
  return (
    <div className="sp-grid">
      <section className="sp-card">
        <h3>How can we help?</h3>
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
      <section className="sp-card">
        <button className="sp-btn line" onClick={() => nav("/supplier/profile")}><Building2 size={16} /> Business profile <ChevronRight size={16} /></button>
        <p className="sp-hint">Your logo, documents, address and shop location.</p>
      </section>
    </div>
  );
}
