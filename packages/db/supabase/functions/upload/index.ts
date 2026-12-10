// One-time upload URL for a checklist photo (ADR-049). A paired phone or tablet sends
// its device token; the database says which venue it belongs to (upload_slot, rate
// limited), and Storage gives a signed URL for one new file in that venue's folder of
// the private checklist-photos bucket. The phone PUTs the JPEG there and keeps the path.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, apikey, authorization",
  "access-control-allow-methods": "POST, OPTIONS",
};
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const { device_token } = (await req.json().catch(() => ({}))) as { device_token?: string };
  if (!device_token) return json({ error: "no device" }, 400);
  const { data: slot, error } = await db.rpc("upload_slot", { device_token });
  if (error) return json({ error: error.message }, 429);
  if (!slot) return json({ error: "this device is not paired" }, 403);
  const path = `${slot.org}/${slot.loc}/${slot.day}/${crypto.randomUUID()}.jpg`;
  const { data, error: e2 } = await db.storage.from("checklist-photos").createSignedUploadUrl(path);
  if (e2 || !data) return json({ error: "storage is not available" }, 503);
  return json({ path, url: data.signedUrl });
});
