import { useState } from "react";
import { BellRing, Copy, Send } from "lucide-react";
import { requireSupabase } from "../../lib/supabase";
import { shortDate } from "../../lib/format";
import { useAdmin } from "../AdminData";
import { ErrorNote, callRpc, useAction, useLoad } from "../suite";
import { GROUPS, GroupPicker, People, useCounts, type Group } from "./groups";

type Sent = { id: string; audience: Group; message: string; recipients: number; notified: number; created_at: string };
type Offer = { id: string; name: string };

/** Write one message, pick who gets it, open WhatsApp for each person, and (optionally) notify customers who have a website account. */
export default function Broadcast() {
  const { notify } = useAdmin();
  const { busy, run } = useAction();
  const counts = useCounts();
  const [group, setGroup] = useState<Group>("all");
  const [message, setMessage] = useState("");
  const [offer, setOffer] = useState("");
  const [app, setApp] = useState(false);
  const offers = useLoad(async () => {
    const { data, error } = await requireSupabase().from("promotions").select("id,name").eq("status", "active").order("created_at", { ascending: false }).limit(20);
    if (error) throw error;
    return (data ?? []) as Offer[];
  }, []);
  const sent = useLoad(async () => {
    const { data, error } = await requireSupabase().from("marketing_broadcasts").select("id,audience,message,recipients,notified,created_at").order("created_at", { ascending: false }).limit(8);
    if (error) throw error;
    return (data ?? []) as Sent[];
  }, []);
  const pickOffer = (id: string) => {
    setOffer(id);
    const o = offers.data?.find(x => x.id === id);
    if (o) setMessage(`${o.name} is on now at Ashawa Online. Order today: ${window.location.origin}`);
  };
  const copy = () => { try { void navigator.clipboard.writeText(message); notify("Message copied."); } catch { notify("Could not copy."); } };
  const save = () => void run(async () => {
    const r = await callRpc<{ recipients: number; notified: number }>("marketing_record_broadcast", { p_group: group, p_message: message, p_promotion: offer || null, p_notify: app });
    notify(app ? `Saved. ${r.notified} ${r.notified === 1 ? "customer was" : "customers were"} notified in the app.` : "Saved in your broadcast history.");
    sent.reload();
  });
  const label = (g: Group) => GROUPS.find(x => x.key === g)?.label ?? g;
  const ok = message.trim().length >= 2;
  return (
    <div className="mh-stack0">
      <div className="mh-split">
        <section className="mh-card">
          <header><div><h2>1 · Who gets it</h2><small>Real customers from your orders</small></div></header>
          <ErrorNote text={counts.error} />
          <GroupPicker value={group} onChange={setGroup} counts={counts.data} />
        </section>
        <section className="mh-card">
          <header><div><h2>2 · Write it</h2><small>Customers get it on WhatsApp, and in the app if they have an account</small></div></header>
          {(offers.data ?? []).length > 0 && (
            <label className="mh-f">Start from a live offer (optional)
              <select value={offer} onChange={e => pickOffer(e.target.value)}><option value="">None</option>{(offers.data ?? []).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            </label>)}
          <label className="mh-f">Message
            <textarea rows={5} maxLength={500} value={message} onChange={e => setMessage(e.target.value)} placeholder="e.g. Weekend offer: sunflower oil 15% off until Sunday." />
            <small>{message.length}/500</small>
          </label>
          <label className="mh-check"><input type="checkbox" checked={app} onChange={e => setApp(e.target.checked)} /><BellRing size={15} /> Also notify customers who have a website account</label>
          <div className="mh-row">
            <button type="button" className="mh-btn" disabled={!ok} onClick={copy}><Copy size={14} /> Copy message</button>
            <button type="button" className="mh-btn main" disabled={!ok || busy} onClick={save}><Send size={14} /> {busy ? "Saving…" : "Save broadcast"}</button>
          </div>
          <p className="mh-note">Nothing is sent by itself. Open WhatsApp for each person below, then tap Save to keep a record{app ? " and send the in-app notices" : ""}.</p>
        </section>
      </div>
      <section className="mh-card">
        <header><div><h2>3 · Send it</h2><small>{label(group)}. The WhatsApp icon opens a chat with your message ready.</small></div></header>
        <People group={group} message={message.trim() || undefined} />
      </section>
      <section className="mh-card">
        <header><div><h2>Recent broadcasts</h2><small>What you prepared before</small></div></header>
        <ErrorNote text={sent.error} />
        {!sent.loading && !(sent.data ?? []).length && !sent.error && <p className="mh-note">None yet.</p>}
        <ul className="mh-hist">
          {(sent.data ?? []).map(b => <li key={b.id}><b>{label(b.audience)} · {b.recipients}</b><span>{b.message}</span><small>{shortDate(b.created_at)}{b.notified ? ` · ${b.notified} notified in the app` : ""}</small></li>)}
        </ul>
      </section>
    </div>
  );
}
