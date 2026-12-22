import { useMemo, useState } from "react";
import { Medal, Pencil, Trophy, Truck, Users } from "lucide-react";
import { fmtMoney, fmtN, num, useRpc, type Range } from "./api";
import { Box, Err, Note, Spin } from "./parts";

type Ctx = { r: Range; args: { p_from: string; p_to: string }; go: (t: string) => void };
type Del = { driver_id: string | null; driver_name: string | null; fee_charged: number; driver_fee: number | null };
type Person = { name: string; value: number; sub?: string };

const KEY = "ash-team-goals";
type Goals = { drivers: number; staff: number };
const load = (): Goals => { try { const g = JSON.parse(localStorage.getItem(KEY) || "{}"); return { drivers: num(g.drivers), staff: num(g.staff) }; } catch { return { drivers: 0, staff: 0 }; } };

function Board({ title, icon, unit, people, goal, onGoal, empty }: { title: string; icon: React.ReactNode; unit: string; people: Person[]; goal: number; onGoal: (n: number) => void; empty: string }) {
  const [edit, setEdit] = useState(false), [draft, setDraft] = useState("");
  const top = Math.max(1, goal, ...people.map(p => p.value)), met = goal > 0 ? people.filter(p => p.value >= goal).length : 0;
  return (
    <Box title={title} icon={icon}>
      <div className="rp-board-head">
        <span>{goal > 0 ? <>Goal: <b>{fmtN(goal)} {unit}</b> each · {met} of {people.length} reached it</> : "No goal set yet"}</span>
        <button type="button" className="rp-goal-btn" onClick={() => { setDraft(goal ? String(goal) : ""); setEdit(e => !e); }}><Pencil />{goal ? "Change" : "Set goal"}</button>
      </div>
      {edit && <div className="rp-goal-form"><label>Goal per person for this period ({unit})<input inputMode="numeric" value={draft} onChange={e => setDraft(e.target.value.replace(/[^\d]/g, ""))} /></label><button type="button" className="rp-save" onClick={() => { onGoal(num(draft)); setEdit(false); }}>Save goal</button></div>}
      {people.length ? <ol className="rp-lead">{people.map((p, i) => {
        const done = goal > 0 && p.value >= goal;
        return <li key={p.name + i}><i className={i < 3 ? `m${i + 1}` : ""}>{i < 3 ? <Medal /> : i + 1}</i>
          <div><span>{p.name}{done && <em>Goal reached</em>}</span><div className="rp-bar"><i className={done ? "ok" : "warn"} style={{ width: `${(p.value / top) * 100}%` }} />{goal > 0 && <u style={{ left: `${(goal / top) * 100}%` }} />}</div>{p.sub && <small>{p.sub}</small>}</div>
          <b>{fmtN(p.value)}</b></li>;
      })}</ol> : <p className="rp-empty">{empty}</p>}
    </Box>
  );
}

export function Team({ c }: { c: Ctx }) {
  const del = useRpc<Del[]>("report_delivery_margin", c.args);
  const aud = useRpc<Record<string, any>>("report_audit_summary", c.args);
  const [goals, setGoals] = useState<Goals>(load);
  const set = (k: keyof Goals) => (n: number) => { const g = { ...goals, [k]: n }; setGoals(g); try { localStorage.setItem(KEY, JSON.stringify(g)); } catch { /* storage blocked */ } };
  const drivers = useMemo<Person[]>(() => {
    const m = new Map<string, { name: string; n: number; kept: number }>();
    for (const d of Array.isArray(del.data) ? del.data : []) { const k = d.driver_id ?? "none"; const g = m.get(k) ?? { name: d.driver_name ?? "No driver", n: 0, kept: 0 }; g.n += 1; if (d.driver_fee != null) g.kept += num(d.fee_charged) - num(d.driver_fee); m.set(k, g); }
    return [...m.values()].filter(g => g.name !== "No driver").sort((a, b) => b.n - a.n).map(g => ({ name: g.name, value: g.n, sub: `${fmtMoney(g.kept)} delivery margin` }));
  }, [del.data]);
  const staff = useMemo<Person[]>(() => (Array.isArray(aud.data?.by_user) ? aud.data!.by_user : []).map((x: { label: string; value: number }) => ({ name: String(x.label), value: num(x.value) })).sort((a: Person, b: Person) => b.value - a.value), [aud.data]);
  if ((del.loading && !del.data) || (aud.loading && !aud.data)) return <Spin />;
  return (
    <>
      <Err msg={del.error || aud.error} />
      <div className="rp-grid2">
        <Board title="Driver leaderboard" icon={<Truck />} unit="deliveries" people={drivers} goal={goals.drivers} onGoal={set("drivers")} empty="No deliveries by drivers in this period." />
        <Board title="Staff activity leaderboard" icon={<Users />} unit="actions" people={staff} goal={goals.staff} onGoal={set("staff")} empty="No staff activity in this period." />
      </div>
      <Note><Trophy />Drivers are ranked by deliveries completed in the period. Staff are ranked by actions recorded in the audit trail (sign-ins, edits, approvals). Goals apply to the period chosen above and are saved on this device.</Note>
    </>
  );
}
