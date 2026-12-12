import { useEffect, useMemo, useState } from "react";
import { Plus, Zap } from "lucide-react";
import { CampaignForm, StatusPill } from "../../components/promo/PromoUI";
import { offerText, type Promo } from "../../lib/promo";
import { requireSupabase } from "../../lib/supabase";
import { useAdmin } from "../AdminData";
import { ErrorNote, Modal, callRpc, useLoad } from "../suite";

const left = (iso: string | null, now: number) => {
  if (!iso) return null;
  const s = Math.floor((new Date(iso).getTime() - now) / 1000);
  if (s <= 0) return null;
  return { d: Math.floor(s / 86400), h: Math.floor((s % 86400) / 3600), m: Math.floor((s % 3600) / 60), s: s % 60 };
};
const p2 = (n: number) => String(n).padStart(2, "0");

/** Short, time-limited deals. The website already shows each one with a countdown while it runs. */
export default function FlashSales({ edit, openCampaigns }: { edit: boolean; openCampaigns: () => void }) {
  const { products, categories } = useAdmin();
  const [form, setForm] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(t); }, []);
  const list = useLoad(async () => {
    await callRpc("expire_promotions");
    const { data, error } = await requireSupabase().from("promotions").select("*").eq("kind", "flash").order("created_at", { ascending: false }).limit(40);
    if (error) throw error;
    return (data ?? []) as Promo[];
  }, []);
  const sups = useLoad(async () => {
    const { data, error } = await requireSupabase().from("suppliers").select("id,name").eq("status", "approved").eq("active", true).order("name");
    if (error) throw error;
    return (data ?? []) as { id: string; name: string }[];
  }, []);
  const opts = useMemo(() => products.filter(p => p.active).map(p => ({ id: p.id, name: p.name })), [products]);
  const rows = list.data ?? [];
  const live = rows.filter(r => r.status === "active");
  const rest = rows.filter(r => r.status !== "active");
  const card = (p: Promo) => {
    const t = p.status === "active" ? left(p.ends_at, now) : null;
    return (
      <div key={p.id} className="mh-flash">
        <div className="mh-flash-h"><Zap size={17} /><b>{p.name}</b><StatusPill status={p.status} /></div>
        <span className="mh-flash-o">{offerText(p)}</span>
        {t ? <div className="mh-cd" aria-label="Time left"><div><b>{t.d > 0 ? t.d : p2(t.h)}</b><small>{t.d > 0 ? "DAYS" : "HOURS"}</small></div><div><b>{t.d > 0 ? p2(t.h) : p2(t.m)}</b><small>{t.d > 0 ? "HOURS" : "MIN"}</small></div><div><b>{t.d > 0 ? p2(t.m) : p2(t.s)}</b><small>{t.d > 0 ? "MIN" : "SEC"}</small></div></div>
          : <small className="mh-note">{p.status === "pending" ? "Waiting for approval" : p.status === "scheduled" ? "Starts at its set time" : p.status === "expired" ? "Finished" : p.status === "paused" ? "Paused" : "Draft"}</small>}
      </div>);
  };
  return (
    <div className="mh-stack0">
      <section className="mh-card">
        <header><div><h2>Flash sales</h2><small>A deal that runs for hours or a day. New ones start from the campaign form with the Flash type already chosen.</small></div>
          {edit && <button type="button" className="mh-btn main" onClick={() => setForm(true)}><Plus size={15} /> New flash sale</button>}</header>
        <ErrorNote text={list.error} />
        {!list.loading && !rows.length && !list.error && <p className="mh-note">No flash sale yet.</p>}
        {live.length > 0 && <><h3 className="mh-sub">Live now</h3><div className="mh-flashes">{live.map(card)}</div></>}
        {rest.length > 0 && <><h3 className="mh-sub">Other flash sales</h3><div className="mh-flashes">{rest.map(card)}</div></>}
        <button type="button" className="mh-link" onClick={openCampaigns}>Pause, edit or end a campaign in Campaigns</button>
      </section>
      {form && (
        <Modal title="New flash sale" kicker="MARKETING" onClose={() => setForm(false)}>
          <CampaignForm role="admin" initial={{ kind: "flash" } as unknown as Promo} products={opts} categories={categories.map(c => ({ id: c.id, name: c.name }))} suppliers={sups.data ?? []}
            onCancel={() => setForm(false)} onDone={() => { setForm(false); list.reload(); }} />
        </Modal>)}
    </div>
  );
}
