// Super admin "act as": lists supplier, driver and customer accounts, and signs the super admin in as one of them.
// Deploy:  supabase functions deploy impersonate
// Secrets: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY (set automatically). The service-role key never reaches the browser.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { requireAal2 } from "../_shared/aal2.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("Missing authorization");
    const url = Deno.env.get("SUPABASE_URL")!;
    const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user } } = await userClient.auth.getUser();
    if (!user) throw new Error("Unauthorized");
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const { data: actor } = await admin.from("profiles").select("role, active, full_name, email").eq("id", user.id).single();
    // Only an active super admin may use this. Being acted-as (a supplier, driver or customer) never passes.
    if (!actor || !actor.active || actor.role !== "super_admin") throw new Error("Only a super admin can act as another account");
    await requireAal2(admin, authHeader, user.id);
    const b = await req.json();
    const who = actor.full_name || actor.email || user.email;
    const audit = (action: string, description: string, metadata: Record<string, unknown>) =>
      admin.from("activity_logs").insert({ actor_id: user.id, actor_name: who, action, entity_type: "act_as", description, metadata });

    if (b.action === "list") {
      const [{ data: staff }, users] = await Promise.all([
        admin.from("profiles").select("id, full_name, email, role").in("role", ["supplier", "delivery"]).eq("active", true).order("full_name").limit(300),
        admin.auth.admin.listUsers({ page: 1, perPage: 300 }),
      ]);
      const customers = (users.data?.users ?? []).filter(u => u.user_metadata?.account_type === "customer")
        .map(u => ({ id: u.id, name: String(u.user_metadata?.full_name ?? ""), email: u.email ?? "" }));
      const pick = (r: string) => (staff ?? []).filter(p => p.role === r).map(p => ({ id: p.id, name: p.full_name || "", email: p.email || "" }));
      return json({ suppliers: pick("supplier"), drivers: pick("delivery"), customers });
    }

    const targetId = typeof b.user_id === "string" ? b.user_id : "";
    if (!targetId) throw new Error("Choose an account");
    const { data: tu, error: tuErr } = await admin.auth.admin.getUserById(targetId);
    if (tuErr || !tu.user?.email) throw new Error("Account not found");
    const { data: tp } = await admin.from("profiles").select("role, active").eq("id", targetId).maybeSingle();
    const kind = tp ? (tp.role === "supplier" ? "supplier" : tp.role === "delivery" ? "driver" : "") : (tu.user.user_metadata?.account_type === "customer" ? "customer" : "");
    // Staff, owners and other super admins can never be acted as.
    if (!kind || (tp && !tp.active)) throw new Error("Only supplier, driver and customer accounts can be acted as");

    if (b.action === "stop") {
      await audit("act_as_ended", `Stopped acting as ${kind} ${tu.user.email}`, { target: targetId, kind });
      return json({ success: true });
    }
    if (b.action !== "start") throw new Error("Unknown action");
    const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email: tu.user.email });
    if (error || !link.properties?.hashed_token) throw new Error("Could not open that account");
    await audit("act_as_started", `Started acting as ${kind} ${tu.user.email}`, { target: targetId, kind });
    return json({ token_hash: link.properties.hashed_token, kind, email: tu.user.email });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Unexpected error" }, 400);
  }
});
