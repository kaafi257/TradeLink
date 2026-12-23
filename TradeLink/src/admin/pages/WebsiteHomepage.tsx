import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, CalendarClock, GripVertical, Monitor, Smartphone } from "lucide-react";
import { callRpc, useAction } from "../suite";
import {
  HOME_LAYOUTS, HOME_MOVABLE, HOME_SECTIONS, defaultHomeOrder, homeOrder, scheduleState, useSiteSettings,
  type RowText, type Schedule,
} from "../../lib/siteSettings";

type View = "desktop" | "phone";
type State = { hidden: string[]; rows: Record<string, RowText>; schedule: Record<string, Schedule>; orderD: string[]; orderP: string[]; split: boolean };
const label = (id: string) => HOME_SECTIONS.find(s => s.id === id)?.label ?? id;
const FIXED = HOME_SECTIONS.filter(s => !HOME_MOVABLE.includes(s.id));
const STATUS = { soon: "Starts later", ended: "Ended", live: "Scheduled, live now", none: "" } as const;

function fromSettings(h: ReturnType<typeof useSiteSettings>["settings"]["homepage"]): State {
  const split = !!h.orderPhone?.length;
  return { hidden: h.hidden ?? [], rows: h.rows ?? {}, schedule: h.schedule ?? {}, orderD: homeOrder(h.order, false), orderP: homeOrder(h.order, true, h.orderPhone), split };
}
/** What actually gets saved. An order that matches the standard layout is left out, so the page keeps following the standard layout. */
function build(s: State) {
  const clean = <T extends object>(o: Record<string, T>, keep: (v: T) => boolean) => Object.fromEntries(Object.entries(o).filter(([, v]) => keep(v)));
  const out: Record<string, unknown> = {
    hidden: s.hidden.slice().sort(),
    rows: clean(s.rows, v => !!((v as RowText).title?.trim() || (v as RowText).sub?.trim())),
  };
  const sch = clean(s.schedule, v => !!((v as Schedule).from || (v as Schedule).until));
  if (Object.keys(sch).length) out.schedule = sch;
  if (s.split) {
    if (s.orderD.join() !== defaultHomeOrder(false).join()) out.order = s.orderD;
    out.orderPhone = s.orderP;
  } else if (s.orderD.join() !== defaultHomeOrder(false).join()) out.order = s.orderD;
  return out;
}

/** Owner-only homepage layout: order (by drag or arrows), show or hide, schedule, separate phone order, ready-made layouts and a map of the result. */
export function HomepageTab({ edit }: { edit: boolean }) {
  const { settings, loaded, reload } = useSiteSettings();
  const { busy, run } = useAction();
  const [st, setSt] = useState<State>(() => fromSettings({}));
  const [view, setView] = useState<View>("desktop");
  const [drag, setDrag] = useState("");
  useEffect(() => { setSt(fromSettings(settings.homepage)); }, [settings.homepage]);

  const saved = useMemo(() => JSON.stringify(build(fromSettings(settings.homepage))), [settings.homepage]);
  const dirty = JSON.stringify(build(st)) !== saved;
  const phoneView = st.split && view === "phone";
  const order = phoneView ? st.orderP : st.orderD;
  const setOrder = (fn: (o: string[]) => string[]) => setSt(p => phoneView ? { ...p, orderP: fn(p.orderP) } : { ...p, orderD: fn(p.orderD) });
  const move = (id: string, d: -1 | 1) => setOrder(o => { const i = o.indexOf(id), j = i + d; if (i < 0 || j < 0 || j >= o.length) return o; const n = o.slice(); [n[i], n[j]] = [n[j], n[i]]; return n; });
  const flip = (id: string) => setSt(p => ({ ...p, hidden: p.hidden.includes(id) ? p.hidden.filter(x => x !== id) : [...p.hidden, id] }));
  const setRow = (id: string, k: keyof RowText, v: string) => setSt(p => ({ ...p, rows: { ...p.rows, [id]: { ...p.rows[id], [k]: v } } }));
  const setSch = (id: string, k: keyof Schedule, v: string) => setSt(p => ({ ...p, schedule: { ...p.schedule, [id]: { ...p.schedule[id], [k]: v } } }));
  const setSplit = (on: boolean) => { setSt(p => ({ ...p, split: on, orderP: on ? homeOrder(p.orderD.join() === defaultHomeOrder(false).join() ? undefined : p.orderD, true) : p.orderP })); setView("desktop"); };
  const applyLayout = (ord: string[]) => setOrder(() => ord.slice());
  const same = (a: string[], b: string[]) => a.join() === b.join();

  /** Drag by the handle. Works with a finger or a mouse: the item follows the pointer and swaps with whatever it passes over. */
  const onDrag = (id: string) => (e: React.PointerEvent) => {
    if (!drag) return;
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-sec]");
    const to = el?.dataset.sec;
    if (!to || to === id || !HOME_MOVABLE.includes(to)) return;
    setOrder(o => { const i = o.indexOf(id), j = o.indexOf(to); if (i < 0 || j < 0) return o; const n = o.slice(); n.splice(i, 1); n.splice(j, 0, id); return n; });
  };

  const showing = (id: string) => (id === "products" || !st.hidden.includes(id)) && ["none", "live"].includes(scheduleState(st.schedule[id]));
  const list = [...FIXED, ...order.map(id => HOME_SECTIONS.find(s => s.id === id)!).filter(Boolean)];
  const doSave = () => run(async () => { await callRpc("set_site_setting", { p_key: "homepage", p_value: build(st) }); reload(); }, "Homepage saved.");

  return (
    <div className="hx">
      <div className="su-card hx-main">
        <h3><span>Homepage layout</span><span className="su-muted">{list.filter(s => showing(s.id)).length} of {list.length} showing</span></h3>
        <p>Drag the grip (or use the arrows) to move a section. Hide it, or give it start and end dates. The hero banner and search always stay on top.</p>

        <div className="hx-tools">
          <label className="hx-split"><input type="checkbox" disabled={!edit} checked={st.split} onChange={e => setSplit(e.target.checked)} /> Different order on phones</label>
          {st.split && (
            <div className="wd-seg hx-seg" role="tablist" aria-label="Which screen">
              <button role="tab" aria-selected={view === "desktop"} className={view === "desktop" ? "on" : ""} onClick={() => setView("desktop")}><Monitor size={16} /> Computer</button>
              <button role="tab" aria-selected={view === "phone"} className={view === "phone" ? "on" : ""} onClick={() => setView("phone")}><Smartphone size={16} /> Phone</button>
            </div>
          )}
        </div>

        {edit && (
          <div className="hx-lay" role="group" aria-label="Ready-made layouts">
            {HOME_LAYOUTS.map(l => (
              <button key={l.id} type="button" className={`hx-l${same(order, l.order) ? " on" : ""}`} onClick={() => applyLayout(l.order)} title={l.note}>
                <b>{l.name}</b><small>{l.note}</small>
              </button>
            ))}
          </div>
        )}

        <div className="hp-list">
          {list.map(sec => {
            const movable = HOME_MOVABLE.includes(sec.id);
            const pos = order.indexOf(sec.id);
            const shown = sec.id === "products" || !st.hidden.includes(sec.id);
            const sch = st.schedule[sec.id]; const ss = scheduleState(sch);
            return (
              <div key={sec.id} data-sec={sec.id} className={`hp-item${shown ? "" : " off"}${drag === sec.id ? " hx-drag" : ""}`}>
                <div className="hx-line">
                  {edit && movable
                    ? <button type="button" className="hx-grip" aria-label={`Drag ${sec.label}`} title="Drag to move"
                        onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(sec.id); }}
                        onPointerMove={onDrag(sec.id)} onPointerUp={() => setDrag("")} onPointerCancel={() => setDrag("")}><GripVertical size={18} /></button>
                    : <span className="hx-grip hx-fix" aria-hidden="true">{movable ? "" : "•"}</span>}
                  <label className="hp-top">
                    <input type="checkbox" disabled={!edit || sec.id === "products"} checked={shown} onChange={() => flip(sec.id)} />
                    <span><b>{sec.label}</b><small>{sec.note}{movable ? "" : ". Fixed position"}</small></span>
                    <em>{!shown ? "Hidden" : ss === "soon" || ss === "ended" ? STATUS[ss] : "Showing"}</em>
                  </label>
                  {edit && movable && (
                    <div className="hp-mv">
                      <button type="button" aria-label={`Move ${sec.label} up`} title="Move up" disabled={pos === 0} onClick={() => move(sec.id, -1)}><ArrowUp size={16} /></button>
                      <button type="button" aria-label={`Move ${sec.label} down`} title="Move down" disabled={pos === order.length - 1} onClick={() => move(sec.id, 1)}><ArrowDown size={16} /></button>
                    </div>
                  )}
                </div>
                {sec.row && shown && (
                  <div className="hp-txt">
                    <label>Title<input disabled={!edit} maxLength={60} value={st.rows[sec.id]?.title ?? ""} placeholder={sec.row.title} onChange={e => setRow(sec.id, "title", e.target.value)} /></label>
                    <label>Subtitle<input disabled={!edit} maxLength={90} value={st.rows[sec.id]?.sub ?? ""} placeholder={sec.row.sub || "None"} onChange={e => setRow(sec.id, "sub", e.target.value)} /></label>
                  </div>)}
                {movable && sec.id !== "products" && shown && (
                  <details className="hx-sch" open={ss !== "none"}>
                    <summary><CalendarClock size={15} aria-hidden="true" /> Schedule{ss !== "none" ? `: ${STATUS[ss]}` : ""}</summary>
                    <div className="hp-txt">
                      <label>Show from<input type="date" disabled={!edit} value={sch?.from ?? ""} max={sch?.until || undefined} onChange={e => setSch(sec.id, "from", e.target.value)} /></label>
                      <label>Show until<input type="date" disabled={!edit} value={sch?.until ?? ""} min={sch?.from || undefined} onChange={e => setSch(sec.id, "until", e.target.value)} /></label>
                    </div>
                    <p className="su-muted">Leave both empty to show it all the time. Good for a Ramadan, holiday or sale section.</p>
                  </details>)}
              </div>);
          })}
        </div>

        <div className="su-row end">
          {edit && <button className="btn" disabled={busy || !dirty} onClick={() => setSt(fromSettings(settings.homepage))}>Undo changes</button>}
          {edit && !same(order, defaultHomeOrder(phoneView))  && <button className="btn" onClick={() => applyLayout(defaultHomeOrder(phoneView))}>Reset order</button>}
          {edit && <button className="btn green" disabled={busy || !dirty || !loaded} onClick={() => void doSave()}>{busy ? "Saving…" : "Save homepage"}</button>}
        </div>
        <a href="/" target="_blank" rel="noopener noreferrer" className="su-muted">Open the website to check it</a>
      </div>

      <div className="su-card hx-map">
        <h3><span>Map of the page</span><span className="su-muted">{phoneView ? "Phone" : st.split ? "Computer" : "All screens"}</span></h3>
        <div className={`hx-page${phoneView ? " ph" : ""}`} aria-label="Order of the homepage, top to bottom">
          <div className="hx-b hx-hero">Header, search and main banner</div>
          {FIXED.filter(f => showing(f.id)).map(f => <div key={f.id} className="hx-b hx-fx">{f.label}</div>)}
          {order.map(id => {
            const on = showing(id); const ss = scheduleState(st.schedule[id]);
            return <div key={id} className={`hx-b${on ? "" : " off"}${id === "products" ? " hx-prod" : ""}`}>{label(id)}{!on && <small>{st.hidden.includes(id) ? "hidden" : STATUS[ss].toLowerCase()}</small>}</div>;
          })}
          <div className="hx-b hx-foot">Footer</div>
        </div>
        <p className="su-muted">This is the order visitors see from top to bottom. A section with nothing to show stays out of the page by itself.</p>
      </div>
    </div>
  );
}
