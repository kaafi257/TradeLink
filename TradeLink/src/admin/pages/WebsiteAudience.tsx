import { Download } from "lucide-react";
import { callRpc, useLoad, ErrorNote } from "../suite";
import { requireSupabase } from "../../lib/supabase";
import "./websiteDesign.css";

type Sub = { email: string; created_at: string };
type Aud = { days: number; failed_searches: { term: string; n: number }[]; missing_pages: { path: string; n: number }[] };

const mask = (e: string) => { const [u, d] = e.split("@"); return d ? `${u.slice(0, 1)}***@${d}` : "***"; };
/** Spreadsheet programs run text starting with = + - @ as a formula, so those are made harmless. */
const safe = (v: string) => (/^[=+\-@\t\r]/.test(v) ? `'${v}` : v);

export function AudienceTab({ edit }: { edit: boolean }) {
  const subs = useLoad(async () => {
    const { data, error } = await requireSupabase().from("newsletter_subscribers").select("email, created_at").order("created_at", { ascending: false }).limit(5000);
    if (error) throw error;
    return (data ?? []) as Sub[];
  }, []);
  const aud = useLoad(() => callRpc<Aud>("website_audience", { p_days: 30 }), []);
  const list = subs.data ?? [];
  const week = list.filter(s => Date.now() - new Date(s.created_at).getTime() < 7 * 864e5).length;
  const csv = () => {
    const body = ["email,joined", ...list.map(s => `"${safe(s.email).replace(/"/g, '""')}",${s.created_at.slice(0, 10)}`)].join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([body], { type: "text/csv;charset=utf-8" }));
    a.download = `subscribers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const a = aud.data;
  return (
    <div className="wd-grid wd-three">
      <div className="su-card">
        <h3><span>Subscribers</span></h3>
        <ErrorNote text={subs.error} />
        <div className="wd-stats"><div><b>{list.length}</b><span>Total</span></div><div><b>+{week}</b><span>7 days</span></div></div>
        {subs.loading && <p className="su-muted">Loading…</p>}
        {!subs.loading && !subs.error && list.length === 0 && <p className="su-muted">No sign-ups yet.</p>}
        <div className="wd-rows">{list.slice(0, 8).map(s => <div key={s.email}><span>{mask(s.email)}</span><small>{new Date(s.created_at).toLocaleDateString([], { dateStyle: "medium" })}</small></div>)}</div>
        {edit && list.length > 0 && <button className="btn ghost" onClick={csv} style={{ alignSelf: "flex-start" }}><Download size={15} /> Download CSV</button>}
        <p className="su-muted">Emails are partly hidden here. The CSV has the full list.</p>
      </div>
      <div className="su-card">
        <h3><span>Failed searches</span><span className="su-muted">30 days</span></h3>
        <ErrorNote text={aud.error} />
        <p className="wd-hint">Customers searched and found nothing. Good products to add.</p>
        {aud.loading && <p className="su-muted">Loading…</p>}
        {a && a.failed_searches.length === 0 && <p className="su-muted">No failed searches. Nice.</p>}
        <div className="wd-rows">{(a?.failed_searches ?? []).map(r => <div key={r.term}><span>{r.term}</span><b>{r.n}</b></div>)}</div>
      </div>
      <div className="su-card">
        <h3><span>Missing pages</span><span className="su-muted">30 days</span></h3>
        <p className="wd-hint">Links that lead nowhere. Visitors are sent to the homepage.</p>
        {aud.loading && <p className="su-muted">Loading…</p>}
        {a && a.missing_pages.length === 0 && <p className="su-muted">None recorded yet.</p>}
        <div className="wd-rows">{(a?.missing_pages ?? []).map(r => <div key={r.path}><span>{r.path}</span><b>{r.n}</b></div>)}</div>
      </div>
    </div>
  );
}
