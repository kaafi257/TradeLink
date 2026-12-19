import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { Brand } from "./Brand";
import { useAuth } from "../lib/auth";
import { supabase } from "../lib/supabase";

type Step = "checking" | "ok" | "challenge" | "enroll";
type Enrol = { id: string; qr: string; secret: string };

/** The owner and super admin must pass a 6-digit authenticator code after the password. Everyone else is untouched. */
export default function MfaGate({ children }: { children: ReactNode }) {
  const { session, profile, signOut } = useAuth();
  const needs = !!supabase && !!session && profile?.role === "owner"; // a super admin is mapped to "owner" in auth.tsx
  const userId = session?.user.id;
  const [step, setStep] = useState<Step>("checking");
  const [factor, setFactor] = useState("");
  const [enrol, setEnrol] = useState<Enrol | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const startEnrol = useCallback(async () => {
    if (!supabase) return;
    setError(""); setStep("enroll");
    try {
    // Remove any half-finished setup from an earlier try so the QR code is always fresh.
    const list = await supabase.auth.mfa.listFactors();
    for (const f of list.data?.all ?? []) if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Ashawa Online ${new Date().toISOString().slice(0, 10)}` });
    if (e || !data) { setError((e?.message ?? "Could not start two-factor setup") + ". In Supabase open Authentication, then Multi-Factor, set TOTP to \"Enroll Enabled and Verify Enabled\", save, then press Try again."); return; }
    setEnrol({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setFactor(data.id);
    } catch (err) { setError(err instanceof Error ? err.message : "Could not start two-factor setup"); }
  }, []);

  useEffect(() => {
    if (!needs || !supabase) return;
    let off = false;
    (async () => {
      let data, e;
      try { ({ data, error: e } = await supabase!.auth.mfa.getAuthenticatorAssuranceLevel()); } catch (x) { e = x as Error; }
      if (off) return;
      if (e || !data) { setError(e?.message ?? "Could not check two-factor status"); setStep("enroll"); return; }
      if (data.currentLevel === "aal2") { setStep("ok"); return; }
      if (data.nextLevel === "aal2") {
        const list = await supabase!.auth.mfa.listFactors();
        const f = list.data?.totp?.[0];
        if (off) return;
        if (f) { setFactor(f.id); setStep("challenge"); return; }
      }
      await startEnrol();
    })();
    return () => { off = true; };
  }, [needs, userId, startEnrol]);

  if (!needs || step === "ok") return <>{children}</>;
  if (step === "checking") return <div className="loading-screen"><Brand /><p>Checking your sign-in…</p></div>;

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !factor) return;
    setBusy(true); setError("");
    try {
      const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor, code: code.replace(/\s/g, "") });
      if (err) throw err;
      setCode(""); setStep("ok");
    } catch (err) { setError(err instanceof Error ? err.message : "That code did not work"); setCode(""); }
    finally { setBusy(false); }
  };

  const enrolling = step === "enroll";
  return (
    <div className="login-screen"><div className="login-card">
      <Brand />
      <div className="login-heading">
        <h1><ShieldCheck size={22} style={{ verticalAlign: "-3px", marginRight: 6 }} />{enrolling ? "Set up two-factor sign-in" : "Enter your 6-digit code"}</h1>
        <p>{enrolling ? "Owner and super admin accounts need a code from an authenticator app each time you sign in." : "Open your authenticator app (Google Authenticator, Microsoft Authenticator or Authy) and type the current code for Ashawa Online."}</p>
      </div>
      {enrolling && enrol && (
        <div style={{ display: "grid", gap: 10, justifyItems: "center", margin: "0 0 14px" }}>
          <ol style={{ margin: 0, paddingLeft: 18, fontSize: 12, color: "#1c4d76", lineHeight: 1.6, justifySelf: "stretch" }}>
            <li>Install an authenticator app on your phone.</li>
            <li>Scan this code, or type the key below into the app.</li>
            <li>Enter the 6-digit code it shows, then press Confirm.</li>
          </ol>
          <img src={enrol.qr} alt="Two-factor QR code" width={190} height={190} style={{ background: "#fff", borderRadius: 10 }} />
          <code style={{ fontSize: 12, wordBreak: "break-all", textAlign: "center", userSelect: "all" }}>{enrol.secret}</code>
          <p style={{ fontSize: 11, color: "#6c7c76", margin: 0, textAlign: "center" }}>Keep this key somewhere safe. If you lose your phone, the key lets you set the app up again.</p>
        </div>
      )}
      {enrolling && !enrol && <button className="btn green wide" type="button" onClick={() => void startEnrol()}>Try again</button>}
      <form onSubmit={verify} style={enrolling && !enrol ? { display: "none" } : undefined}>
        <label>6-digit code
          <input value={code} onChange={e => setCode(e.target.value.replace(/[^\d ]/g, "").slice(0, 7))} inputMode="numeric" autoComplete="one-time-code" placeholder="123456" required autoFocus />
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn green wide" disabled={busy || code.replace(/\s/g, "").length !== 6 || !factor}>{busy ? "Checking…" : enrolling ? "Confirm and continue" : "Verify"}</button>
      </form>
      <button className="back-public" onClick={() => void signOut()}>Sign out</button>
    </div></div>
  );
}
