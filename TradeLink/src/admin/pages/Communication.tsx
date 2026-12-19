import { useEffect, useState, type FormEvent } from "react";
import { Clock, Lock, Mail, MessageCircle, Phone } from "lucide-react";
import { PageHeading } from "../../components/ui";
import { IconBtn, RecCard, RecordList, ago, initialsOf } from "../Records";
import { buildChannels, loadContact, waNumber, type Contact } from "../../lib/contact";
import { shortDate } from "../../lib/format";
import { errorText, requireSupabase, type Quote } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import ContactTemplates from "./ContactTemplates";
import { NETWORKS, SocialIcons, cleanSocial, type SocialKey } from "../../lib/socials";

const TEMPLATES: { key: string; label: string; text: (name: string, ref: string) => string }[] = [
  { key: "quoted", label: "Your quote is ready", text: (n, r) => `Hello ${n}, this is Ashawa Online. Your wholesale quotation ${r} is ready. Please reply to confirm your order.` },
  { key: "details", label: "We need more details", text: (n, r) => `Hello ${n}, this is Ashawa Online about your quote request ${r}. Could you confirm the quantity and delivery location?` },
  { key: "delivery", label: "Delivery update", text: (n, r) => `Hello ${n}, this is Ashawa Online with an update on your order for quote ${r}. Our driver will contact you shortly.` },
];
const EMPTY: Contact = { phone: "", whatsapp: "", telegram: "", email: "", address: "", hours: "", socials: {} };
const describe = (q: Quote) => q.quotation_items?.map(i => `${i.quantity} ${i.unit} ${i.product_name}`).join(", ") || "—";

export default function Communication() {
  const { profile, quotes, search, notify } = useAdmin();
  const canEdit = ["owner", "manager", "marketing"].includes(profile.role);
  const [form, setForm] = useState<Contact>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tpl, setTpl] = useState(TEMPLATES[0].key);
  const [hasSocials, setHasSocials] = useState(false);   // false until migration 0061 is run

  useEffect(() => {
    requireSupabase().from("contact_settings").select("*").maybeSingle().then(({ data, error }) => {
      if (error) { notify(errorText(error, "Could not load contact settings. Run migration 0004 in Supabase.")); return; }
      if (data) setForm({ phone: data.phone, whatsapp: data.whatsapp, telegram: data.telegram, email: data.email, address: data.address, hours: data.working_hours, socials: (data.socials && typeof data.socials === "object" ? data.socials : {}) as Contact["socials"] });
      setHasSocials(!!data && "socials" in data);
      setLoaded(true);
    });
  }, [notify]);

  const set = (k: keyof Contact) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const t = (v: string) => v.trim();
      const socials: Partial<Record<SocialKey, string>> = {};
      if (hasSocials) for (const n of NETWORKS) {
        const c = cleanSocial(n.key, form.socials[n.key] ?? "");
        if (c === null) throw new Error(`${n.label}: enter a real ${n.label} link.`);
        if (c) socials[n.key] = c;
      }
      const { error } = await requireSupabase().from("contact_settings").update({
        phone: t(form.phone), whatsapp: t(form.whatsapp), telegram: t(form.telegram).replace(/^https?:\/\/t\.me\//i, "").replace(/^@/, ""),
        email: t(form.email), address: t(form.address), working_hours: t(form.hours),
        ...(hasSocials ? { socials } : {}),
      }).eq("id", true);
      if (error) throw error;
      await loadContact();
      notify("Contact details saved. The website now shows them.");
    } catch (err) { notify(errorText(err, "Could not save contact details")); }
    finally { setBusy(false); }
  };

  const preview = buildChannels(form);
  const template = TEMPLATES.find(x => x.key === tpl) ?? TEMPLATES[0];
  const s = search.toLowerCase();
  const rows = quotes.filter(q => `${q.quote_number} ${q.customer_name} ${q.phone}`.toLowerCase().includes(s)).slice(0, 100);

  return (
    <>
      <PageHeading title="Communication" sub="Set the contact channels customers see on the website, and reply to customers in one tap." />
      <div className="table-panel" style={{ padding: 20 }}>
        <h3 style={{ marginTop: 0 }}>Contact</h3>
        <form className="form-grid" onSubmit={save}>
          <label>Phone (calls)<input value={form.phone} onChange={set("phone")} disabled={!canEdit || !loaded} placeholder="+251 911 000 000" maxLength={40} /></label>
          <label>WhatsApp number<input value={form.whatsapp} onChange={set("whatsapp")} disabled={!canEdit || !loaded} placeholder="+251 911 000 000 (with country code)" maxLength={40} /></label>
          <label>Telegram username<input value={form.telegram} onChange={set("telegram")} disabled={!canEdit || !loaded} placeholder="tradelink_et (no @)" maxLength={80} /></label>
          <label>Email<input type="email" value={form.email} onChange={set("email")} disabled={!canEdit || !loaded} placeholder="sales@yourbusiness.com" maxLength={160} /></label>
          <label>Address<input value={form.address} onChange={set("address")} disabled={!canEdit || !loaded} placeholder="Warehouse address" maxLength={200} /></label>
          <label>Working hours<input value={form.hours} onChange={set("hours")} disabled={!canEdit || !loaded} placeholder="Mon–Sat, 8:00–18:00" maxLength={120} /></label>
          {hasSocials && <fieldset className="full" style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))" }}>
            <legend style={{ fontWeight: 700, marginBottom: 8 }}>Social media <small style={{ fontWeight: 400 }}>(leave empty to hide)</small></legend>
            {NETWORKS.map(n => <label key={n.key}>{n.label}<input value={form.socials[n.key] ?? ""} onChange={e => setForm({ ...form, socials: { ...form.socials, [n.key]: e.target.value } })} disabled={!canEdit || !loaded} placeholder={n.placeholder} maxLength={300} inputMode="url" /></label>)}
          </fieldset>}
          {canEdit
            ? <button className="btn green full" type="submit" disabled={busy || !loaded}>{busy ? "Saving…" : "Save"}</button>
            : <p className="full inline-note"><Lock size={14} /> View only</p>}
        </form>
        {hasSocials && <div className="contact-pills-wrap"><small>Homepage icons</small><SocialIcons socials={form.socials} /></div>}
        <div className="contact-pills-wrap"><small>Preview</small>
          <div className="contact-pills">{preview.length ? preview.map(c => <a key={c.key} className={`pill pill-${c.key}`} href={c.href} target="_blank" rel="noopener noreferrer">{c.label}</a>) : <small>—</small>}</div>
        </div>
      </div>

      <ContactTemplates />

      <h3 style={{ margin: "26px 0 10px" }}>Reply</h3>
      <div className="inline-form" style={{ marginBottom: 12 }}>
        <label>Message to send<select value={tpl} onChange={e => setTpl(e.target.value)}>{TEMPLATES.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}</select></label>
      </div>
      <RecordList isEmpty={!rows.length} empty="No enquiries yet" icon={<MessageCircle />}>
        {rows.map((q, i) => {
          const msg = encodeURIComponent(template.text(q.customer_name, q.quote_number));
          const tel = q.phone.replace(/[^\d+]/g, "");
          return (
            <RecCard key={q.id} i={i} tone="info" initials={initialsOf(q.customer_name)} title={q.customer_name} sub={<span className="docno">{q.quote_number}</span>}
              facts={[{ icon: <Phone size={14} />, text: q.phone }, { icon: <Clock size={14} />, text: ago(q.created_at), tone: "time" }]}
              actions={<>
                <IconBtn tone="neutral" icon={<Phone size={17} />} label="Call" href={`tel:${tel}`} />
                <IconBtn tone="wa" icon={<MessageCircle size={17} />} label="WhatsApp" external href={`https://wa.me/${waNumber(q.phone)}?text=${msg}`} />
                {q.email && <IconBtn tone="tg" icon={<Mail size={17} />} label="Email" href={`mailto:${q.email}?subject=${encodeURIComponent(`Ashawa Online quotation ${q.quote_number}`)}&body=${msg}`} />}
              </>}
              details={[["Request", describe(q)], ["Received", shortDate(q.created_at)]]} />
          );
        })}
      </RecordList>
    </>
  );
}
