/*
 * Sign-up by invitation (ADR-033). yanyin is B2B: nobody signs up on their own.
 * The founder (or a venue owner) makes a one-time code; the person enters it
 * with their email and a password, and this function creates their account
 * already confirmed (no email round-trip). The app then signs in and redeems
 * the code (public.redeem_invite), which gives the founder rights or the role
 * in the venue. The code is checked here and used up only at redeem.
 */

const ALLOWED = [
  /^https:\/\/yanyin-[a-z]+\.satoshi-miyamoto78\.workers\.dev$/,
  /^https:\/\/([a-z0-9-]+\.)?claudeusercontent\.com$/,
  /^https:\/\/([a-z0-9-]+\.)?claude\.ai$/,
  /^http:\/\/localhost(:\d+)?$/,
];

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function cors(origin: string | null) {
  const ok = origin && ALLOWED.some((re) => re.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "null",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
    "Content-Type": "application/json",
  };
}

const json = (body: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: h });

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const h = cors(origin);
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return json({ error: "method" }, 405, h);
  if (!origin || !ALLOWED.some((re) => re.test(origin))) return json({ error: "forbidden" }, 403, h);

  const b = (await req.json().catch(() => null)) as
    | { code?: string; email?: string; password?: string; name?: string; check?: boolean }
    | null;
  const code = (b?.code ?? "").trim();
  if (!/^[A-Za-z0-9-\s]{8,24}$/.test(code)) return json({ error: "code" }, 400, h);

  const svc = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, "content-type": "application/json" };
  const chk = await fetch(`${URL_}/rest/v1/rpc/invite_check`, { method: "POST", headers: svc, body: JSON.stringify({ code }) });
  const invite = chk.ok ? ((await chk.json()) as { ok?: boolean; kind?: string; venue?: string; name?: string } | null) : null;
  if (!invite?.ok) return json({ error: "code" }, 404, h);
  // The app can ask first what the code is for, to greet the person by venue (or by name for a reset).
  if (b?.check) return json({ ok: true, kind: invite.kind, venue: invite.venue ?? null, name: invite.name ?? null }, 200, h);

  // A reset link from the owner (ADR-050): a new password for that one person, no email needed.
  if (invite.kind === "reset") {
    const pw = b?.password ?? "";
    if (pw.length < 8 || pw.length > 72) return json({ error: "password" }, 400, h);
    const take = await fetch(`${URL_}/rest/v1/rpc/reset_take`, { method: "POST", headers: svc, body: JSON.stringify({ code }) });
    const who = take.ok ? ((await take.json()) as { userId?: string; email?: string } | null) : null;
    if (!who?.userId || !who.email) return json({ error: "code" }, 404, h);
    const up = await fetch(`${URL_}/auth/v1/admin/users/${who.userId}`, { method: "PUT", headers: svc, body: JSON.stringify({ password: pw }) });
    if (!up.ok) {
      const e = (await up.json().catch(() => ({}))) as { error_code?: string };
      return json({ error: e.error_code === "weak_password" ? "password" : "failed" }, up.status === 422 ? 400 : 502, h);
    }
    return json({ ok: true, kind: "reset", email: who.email }, 200, h);
  }

  const email = (b?.email ?? "").trim().toLowerCase();
  const password = b?.password ?? "";
  const name = (b?.name ?? "").trim().slice(0, 80);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return json({ error: "email" }, 400, h);
  if (password.length < 8 || password.length > 72) return json({ error: "password" }, 400, h);

  const res = await fetch(`${URL_}/auth/v1/admin/users`, {
    method: "POST",
    headers: svc,
    body: JSON.stringify({ email, password, email_confirm: true, user_metadata: { full_name: name } }),
  });
  if (res.ok) return json({ ok: true, kind: invite.kind, venue: invite.venue ?? null }, 200, h);
  const err = (await res.json().catch(() => ({}))) as { error_code?: string; code?: string | number; msg?: string };
  if (res.status === 422 || err.error_code === "email_exists") return json({ error: "exists" }, 409, h);
  if (err.error_code === "weak_password") return json({ error: "password" }, 400, h);
  return json({ error: "failed" }, 502, h);
});
