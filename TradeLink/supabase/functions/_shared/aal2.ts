// Two-factor guard for owner-only functions. If the account has a verified authenticator,
// the session must have passed the 6-digit code step (JWT claim aal = "aal2").
// Accounts that have not enrolled yet are not blocked here (the app forces enrolment on sign-in).
// deno-lint-ignore no-explicit-any
export async function requireAal2(admin: any, authHeader: string, userId: string) {
  let aal = "aal1";
  try {
    const part = authHeader.replace(/^Bearer\s+/i, "").split(".")[1];
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    aal = JSON.parse(json).aal ?? "aal1";
  } catch { /* treated as aal1 */ }
  if (aal === "aal2") return;
  const { data, error } = await admin.auth.admin.mfa.listFactors({ userId });
  if (error) throw new Error("Could not check two-factor status");
  const enrolled = (data?.factors ?? []).some((f: { status: string }) => f.status === "verified");
  if (enrolled) throw new Error("Enter your two-factor code first (sign in again to be asked for it)");
}
