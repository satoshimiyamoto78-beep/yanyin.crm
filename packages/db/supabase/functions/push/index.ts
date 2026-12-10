// Web push for staff phones (ADR-049). The database calls this with a notification id
// when it is created (pg_net). The function takes the notification once (push_job marks
// it), sends it to every phone the person turned push on, and forgets dead subscriptions.
// It holds no secret of its own: the VAPID keys are made on the first run and kept in
// the database; the service role key comes from the Edge runtime.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

type Job = {
  kind: string;
  meta: Record<string, unknown>;
  who: string | null;
  keys: { public: string; private: string } | null;
  subs: { endpoint: string; p256dh: string; auth: string; lang: string }[];
};

const T: Record<string, Record<string, string>> = {
  en: {
    mention: "{who} mentioned you",
    dm: "Message from {who}",
    task: "New task from {who}",
    task_done: "{who} did the task",
    request: "New request from {who}",
    request_ok: "Your request is approved",
    request_no: "Your request is declined",
    news: "News from {who}",
    doc_due: "A document runs out soon",
    guest_confirm: "Table {table} ordered from the QR",
    guest_confirm_text: "Check the guest is at the table and confirm the order",
  },
  ru: {
    mention: "{who} упомянул(а) вас",
    dm: "Сообщение от {who}",
    task: "Новая задача от {who}",
    task_done: "{who} выполнил(а) задачу",
    request: "Новая заявка от {who}",
    request_ok: "Ваша заявка одобрена",
    request_no: "Ваша заявка отклонена",
    news: "Новость от {who}",
    doc_due: "Скоро истекает документ",
    guest_confirm: "Стол {table} заказал по QR",
    guest_confirm_text: "Проверьте, что гость за столом, и подтвердите заказ",
  },
  vi: {
    mention: "{who} đã nhắc đến bạn",
    dm: "Tin nhắn từ {who}",
    task: "Việc mới từ {who}",
    task_done: "{who} đã làm xong việc",
    request: "Yêu cầu mới từ {who}",
    request_ok: "Yêu cầu của bạn đã được duyệt",
    request_no: "Yêu cầu của bạn bị từ chối",
    news: "Tin từ {who}",
    doc_due: "Giấy tờ sắp hết hạn",
    guest_confirm: "Bàn {table} gọi món qua QR",
    guest_confirm_text: "Kiểm tra khách đang ở bàn và xác nhận đơn",
  },
};

const fill = (s: string, v: Record<string, unknown>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ""));

async function keys(job: Job) {
  if (job.keys) return job.keys;
  const k = webpush.generateVAPIDKeys();
  const { data } = await db.rpc("push_keys_init", { pub: k.publicKey, priv: k.privateKey });
  // Two first runs at once: the one stored first wins.
  return data === k.publicKey ? { public: k.publicKey, private: k.privateKey } : null;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const { id } = (await req.json().catch(() => ({}))) as { id?: number };
  // Called with no id: make sure the keys exist, so phones can subscribe.
  if (!id) {
    const { data } = await db.rpc("push_public_key");
    if (!data) await keys({ keys: null } as Job);
    return new Response("ok");
  }
  const { data: job } = await db.rpc("push_job", { note: id });
  if (!job) return new Response("nothing to send");
  const j = job as Job;
  const k = await keys(j);
  if (!k || !j.subs.length) return new Response("no phones");
  webpush.setVapidDetails("https://yanyin.app", k.public, k.private);
  const gone: string[] = [];
  await Promise.all(
    j.subs.map(async (s) => {
      const t = T[s.lang] ?? T.en;
      const vars = { who: j.who ?? "", table: j.meta.table ?? "" };
      const title = fill(t[j.kind] ?? t.news, vars);
      const body = j.kind === "guest_confirm" ? t.guest_confirm_text : typeof j.meta.text === "string" ? j.meta.text.slice(0, 160) : "";
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          JSON.stringify({ title, body, tag: `${j.kind}:${id}`, url: "/crew" }),
          { TTL: 600, urgency: j.kind === "guest_confirm" ? "high" : "normal" },
        );
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(s.endpoint);
      }
    }),
  );
  if (gone.length) await db.rpc("push_gone", { endpoints: gone });
  return new Response("sent");
});
