// notify: called by the hub for an alert that should reach the phones.
// Checks the caller is the hub of that home, stores the notification and sends a Web Push to every phone of the home.
// Secrets (supabase secrets set ...): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:you@example.com).
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const LEVELS = new Set(["info", "warning", "critical"]);

webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT")!,
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

function reply(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply(405, { error: "POST only" });
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer /, "");
  const { data: who } = await admin.auth.getUser(jwt);
  if (!who?.user) return reply(401, { error: "sign in" });

  let msg: { home_id?: string; level?: string; code?: string; body?: string };
  try {
    msg = await req.json();
  } catch {
    return reply(400, { error: "bad json" });
  }
  const { home_id, level, code, body } = msg;
  if (typeof home_id !== "string" || !LEVELS.has(level ?? "") || typeof code !== "string" || code.length > 60
      || typeof body !== "string" || !body || body.length > 300) {
    return reply(400, { error: "bad notification" });
  }

  const { data: hub } = await admin.from("home_members").select("role")
    .eq("home_id", home_id).eq("user_id", who.user.id).eq("role", "hub").maybeSingle();
  if (!hub) return reply(403, { error: "not the hub of this home" });

  await admin.from("notifications").insert({ home_id, level, code, body });

  const { data: members } = await admin.from("home_members").select("user_id").eq("home_id", home_id).eq("role", "member");
  const ids = (members ?? []).map((m) => m.user_id);
  if (!ids.length) return reply(200, { sent: 0 });
  const { data: subs } = await admin.from("push_subscriptions").select("id, endpoint, p256dh, auth").in("user_id", ids);

  const payload = JSON.stringify({ title: "Homie", body, level, code });
  const urgency = level === "critical" ? "high" : "normal";
  let sent = 0;
  await Promise.all((subs ?? []).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload,
        { TTL: 3600, urgency });
      sent++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", s.id);   // phone unsubscribed
    }
  }));
  return reply(200, { sent });
});
