// Daily cleanup of checklist photos older than 90 days (ADR-020 retention).
// pg_cron calls it through pg_net; the database lists the files (service role
// only), Storage removes them. Safe to call by anyone: it only deletes what the
// retention rule already says must go.
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

Deno.serve(async () => {
  let removed = 0;
  for (let round = 0; round < 20; round++) {
    const { data, error } = await db.rpc("old_checklist_photos", { days: 90, lim: 500 });
    if (error) return Response.json({ error: error.message, removed }, { status: 500 });
    const names = (data ?? []) as string[];
    if (!names.length) break;
    const { error: e2 } = await db.storage.from("checklist-photos").remove(names);
    if (e2) return Response.json({ error: e2.message, removed }, { status: 500 });
    removed += names.length;
    if (names.length < 500) break;
  }
  return Response.json({ removed });
});
