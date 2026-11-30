import { useEffect, useState } from "react";
import { Undo2, UserRoundCog } from "lucide-react";
import { requireSupabase } from "./supabase";
import "./viewAs.css";

const KEY = "tl-act-as";
export type ActAsKind = "supplier" | "driver" | "customer";
type Saved = { access_token: string; refresh_token: string; target: string; email: string; kind: ActAsKind };

const read = (): Saved | null => { try { return JSON.parse(sessionStorage.getItem(KEY) || "null") as Saved | null; } catch { return null; } };
const home: Record<ActAsKind, string> = { supplier: "/supplier", driver: "/admin/deliveries", customer: "/account" };

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await requireSupabase().functions.invoke("impersonate", { body });
  if (error) {
    let msg = error.message;
    if ((error as { name?: string }).name === "FunctionsFetchError") throw new Error("Could not reach the impersonate function. Deploy it with: supabase functions deploy impersonate");
    const ctx = (error as { context?: unknown }).context;
    if (ctx instanceof Response) { try { const j = await ctx.clone().json(); if (j?.error) msg = String(j.error); } catch { /* not JSON */ } if (ctx.status === 404) msg = "The impersonate function is not deployed yet. Deploy it with: supabase functions deploy impersonate"; }
    throw new Error(msg);
  }
  if (data?.error) throw new Error(String(data.error));
  return data as T;
}

export type Account = { id: string; name: string; email: string };
export const listAccounts = () => call<{ suppliers: Account[]; drivers: Account[]; customers: Account[] }>({ action: "list" });

/** Signs the super admin in as the chosen account. The super admin's own session is kept for this tab only, so Exit brings it back. */
export async function startActAs(target: Account): Promise<void> {
  const db = requireSupabase();
  const { data: cur } = await db.auth.getSession();
  if (!cur.session) throw new Error("Your session has expired. Sign in again.");
  const res = await call<{ token_hash: string; kind: ActAsKind; email: string }>({ action: "start", user_id: target.id });
  sessionStorage.setItem(KEY, JSON.stringify({ access_token: cur.session.access_token, refresh_token: cur.session.refresh_token, target: target.id, email: res.email, kind: res.kind } satisfies Saved));
  const { error } = await db.auth.verifyOtp({ token_hash: res.token_hash, type: "magiclink" });
  if (error) { sessionStorage.removeItem(KEY); throw new Error(error.message); }
  window.location.assign(home[res.kind]);
}

export async function exitActAs(): Promise<void> {
  const s = read(); if (!s) return;
  const db = requireSupabase();
  const { error } = await db.auth.setSession({ access_token: s.access_token, refresh_token: s.refresh_token });
  if (error) { sessionStorage.removeItem(KEY); await db.auth.signOut(); window.location.assign("/login"); return; }
  try { await call({ action: "stop", user_id: s.target }); } catch { /* the start was already recorded */ }
  sessionStorage.removeItem(KEY);
  window.location.assign("/admin/control");
}

/** A bar across the top for as long as you are acting as someone else. */
export function ActAsBanner() {
  const [s, setS] = useState<Saved | null>(read);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setS(read()); }, []);
  if (!s) return null;
  return (
    <div className="actas-bar" role="status">
      <UserRoundCog size={17} aria-hidden="true" />
      <span>Acting as <b>{s.email}</b> ({s.kind}). Changes you make are real.</span>
      <button type="button" disabled={busy} onClick={() => { setBusy(true); void exitActAs(); }}><Undo2 size={15} /> Exit</button>
    </div>
  );
}
