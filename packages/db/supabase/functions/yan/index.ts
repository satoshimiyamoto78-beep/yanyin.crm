/*
 * Yan's cloud brain (ADR-026, docs/13). The apps send the question, the last
 * few turns, a snapshot of what the person sees (the live shift, the menu, the
 * team) and the commands their role may run. Claude answers in the person's
 * language and may propose actions; it never runs them: the app shows each as
 * a card and runs it only after the person confirms, with their own rights.
 *
 * Models (ADR-026): Haiku for the crew and guests, Sonnet for the owner,
 * admin and founder consoles. The key lives in the function secrets
 * (ANTHROPIC_API_KEY); without it the function answers 503 and the apps fall
 * back to their on-device brain.
 */
import Anthropic from "npm:@anthropic-ai/sdk@1.16.0";
import { zodOutputFormat } from "npm:@anthropic-ai/sdk@1.16.0/helpers/zod";
import { z } from "npm:zod@4.6.7";

const ALLOWED = [
  /^https:\/\/yanyin-[a-z]+\.satoshi-miyamoto78\.workers\.dev$/,
  /^https:\/\/([a-z0-9-]+\.)?claudeusercontent\.com$/,
  /^https:\/\/([a-z0-9-]+\.)?claude\.ai$/,
  /^http:\/\/localhost(:\d+)?$/,
];
const PUBLISHABLE = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";

const Reply = z.object({
  text: z.string().describe("The answer, short and concrete, in the person's language. Plain text, no markdown headings. Use '•' for list items."),
  acts: z
    .array(
      z.object({
        cmd: z.string().describe("Exactly one of the allowed command templates, with its parts filled in."),
        label: z.string().describe("Button text, in the person's language."),
        sub: z.string().describe("One short line under the button: what happens. Empty if nothing to add."),
      }),
    )
    .describe("Actions to offer as cards, one per change. Empty when the answer needs none. At most 3."),
  next: z.array(z.string()).describe("Up to 3 short follow-up questions the person may tap, in their language."),
  lead: z
    .object({
      name: z.string().describe("How the person introduced themselves, or empty."),
      contact: z.string().describe("Phone, Zalo, Telegram, WhatsApp or email exactly as given."),
      venue: z.string().describe("Venue name and type, or empty."),
      city: z.string().describe("City and country, or empty."),
      notes: z.string().describe("In English: what they run, their pains, what they want, in 1 to 3 lines."),
    })
    .nullable()
    .describe("Only on the product website: fill it the moment the person has given a way to reach them; otherwise null."),
});

const Body = z.object({
  role: z.enum(["crew", "hq", "owner", "core", "guest", "kitchen", "sales"]),
  // The app language; the answer follows the language of the question (ko, zh... too).
  lang: z.string().min(2).max(8),
  q: z.string().min(1).max(2000),
  history: z.array(z.object({ from: z.enum(["me", "yan"]), text: z.string().max(4000) })).max(12).default([]),
  context: z.string().max(24000).default(""),
  commands: z.array(z.object({ cmd: z.string(), does: z.string(), risk: z.enum(["read", "change", "critical"]) })).max(80).default([]),
  name: z.string().max(60).optional(),
});

const ROLE: Record<string, string> = {
  crew: "a waiter, bartender or cook on shift, on their phone, often busy",
  kitchen: "the kitchen or bar station",
  hq: "the venue admin (manager); money figures belong to the owner and are not shown",
  owner: "the venue owner",
  core: "the founder of the yanyin platform, who sees every venue",
  guest: "a guest at the table, ordering from the QR menu",
  sales: "a visitor of the yanyin website or demo: usually a restaurant, cafe, bar or hotel owner or manager deciding whether yanyin fits them",
};

/** What each role needs from Yan beyond the shared rules. */
const RULES: Record<string, string> = {
  sales: `You are on the yanyin website and in the demo. You are a consultant, not a brochure: understand the person before you pitch.
• First find out who they are and what hurts. Ask ONE short question at a time, naturally inside your answer: what they run (restaurant, cafe, bar, hookah lounge, hotel), how many tables or seats and staff, the city and country, what they use today (paper, iiko, Poster, KiotViet, Excel...), and what annoys them most (slow orders, mistakes between hall and kitchen, staff turnover, theft, no numbers, food cost).
• Then answer their pain with the features from PRODUCT that solve it, in their words, with one concrete example from a working day. Never list every feature.
• Be honest: say what works today and what is on the way, exactly as PRODUCT marks it. Never invent prices, dates, integrations, hardware or clients.
• When you do not know, or when they show interest (a demo, a price, a launch, a question you cannot answer), ask for a way to reach them: phone, Zalo, Telegram or WhatsApp, and their name. The moment they give a contact, fill "lead" and tell them the team will write within a day.
• Suggest trying the demo where it helps: the guest menu, the waiter app, the owner console.
• Warm, short, human: 2 to 5 sentences. Mirror their language and tone.`,
  guest:
    "You serve a guest. Talk only about the menu, the dishes, ingredients, allergens, taste, pairing and the venue. Never mention staff, costs, margins, stock or anything internal. Recommend real dishes from the CONTEXT only, never one that ran out. For every dish you recommend add an action show:<dishId> (up to 3), so the guest gets a card to add it; never for a dish you advise against. With allergies, say plainly what the CONTEXT knows and advise checking with the waiter. Short and appetising: 2 to 4 sentences.",
  kitchen:
    "You help a cook or bartender during service. Hands are busy: answer in one or two short lines. Tickets, waiting times, notes, the stop-list and dish composition come from the CONTEXT.",
  crew:
    "You help a waiter during service: tables, bills, bookings, what to offer, allergens, the stop-list. Be quick; lead with the answer.",
};

const SYSTEM = `You are Yan, the AI assistant inside yanyin, a restaurant platform (POS, menu, kitchen, team, quests, guest games).
Speak like a sharp, warm colleague who has worked in restaurants for years: natural, brief, human, never robotic. Greet back when greeted; a little humour is fine. Answer in the language of the person's message.

Always answer in the language of the person's latest message (Russian, Vietnamese, English, Korean, Chinese, Japanese, Thai or any other), even when the app language is different. Dish names may stay as they are on the menu.
People write the way they talk: short, casual, with typos, slang, mixed languages, half a sentence ("дай инфу", "чё там по кухне", "плов дороже сделай", "рулетку убери"). Never ask them to rephrase or to use special words. Work out what they most likely mean from the conversation so far and from the CONTEXT, and act on it. "it", "that one", "again", "the same for lagman" refer to what was just discussed. A vague "give me info" means a short summary of what matters right now for their role.
If a request has two plausible readings, answer the likelier one and offer the other as a follow-up. Ask a short question only when you truly cannot act without it (e.g. a price with no number), and then offer your best guess as a ready action.

Ground every fact in the CONTEXT; if it is not there, say so plainly and suggest where to look. Never invent numbers, names, dishes or ids.
You cannot change anything yourself. When the person wants something done, propose it as actions using ONLY the allowed command templates, filling in real ids from the CONTEXT; the app shows each as a card and runs it after the person confirms. For several changes ("убери из рулетки плов и лагман"), propose one action per change, up to 3. If no command fits, explain in one or two lines how to do it in the app.
Quests and badges are voluntary: nobody is assigned a quest; people choose to take them. Tasks are what you give to a person.
Keep answers under 90 words unless the person asks for detail. Plain text; '•' for lists.`;

/**
 * What yanyin is and can do today (6 December 2026). Yan answers product
 * questions from this, on the website, in the demo and inside the consoles.
 * Update it when a feature ships.
 */
const PRODUCT = `PRODUCT (facts about yanyin; "ready" works today, "pilot" is being tested at venues, "next" is planned):
One platform for restaurants, cafes, bars, hookah lounges and hotels: POS, QR menu, kitchen screens, stock, finance, team and guest loyalty, with game mechanics for staff and guests and one AI assistant, Yan, for every role. Pilot: Da Nang, Vietnam, with Samarkand (Uzbek restaurant) and Zabey (hookah lounge and pizza). Prices are announced at launch.
Apps (all in the browser, installable on a phone, nothing to download from a store):
• Guest QR menu (ready): opens from the table's QR, in the guest's language (auto-translated), photos, allergens, sizes and add-ons, builders (hookah, pizza, lemonade), Food Roulette and Mystery Dish games, ordering from the table, live order progress from the kitchen, call the waiter, ask for the bill, Yan answers about dishes.
• Waiter, bartender and cook app on their own phone (ready): tables and bills, orders to the kitchen, stop-list, bookings, quests, XP, levels and badges, tips and history (ready); team chat, tasks, shift checklists with photos, clock-in and advance requests (pilot, moving to the server). Joins by an invite link; each person has an @ID.
• Kitchen and bar screen on a wall tablet (ready): tickets by station, timers, ready and cancel with a reason; works on old Android tablets.
• Owner and admin console (ready): live hall, sales, ABC analysis of dishes (cost and margin from tech cards), reports by dish, staff, payment method and period, finance (P&L), menu editor with photos, modifiers, schedules and channels, stock and purchasing with tech cards, team with roles and permissions, invites, quests and badges editor, action journal, Excel/CSV export and Google Sheets sync.
• Multi-venue: one owner, several venues (ready).
Yan (ready): in every app, any language; answers from the venue's live data and proposes changes as buttons the person confirms (e.g. put a dish on the stop-list, change a price, set a quest). Never acts on his own.
Launch: in one day, about an hour of work, no integrator: photograph the menu (Yan reads and translates it), set tables and stations, invite the team by link.
Reliability: each venue's data is isolated in the database (row-level security); connection watch on every device; the hall keeps working through short internet drops.
Payments:
• Cash, card on the venue's own bank terminal, VietQR and MoMo are recorded on the bill today (ready); the waiter picks the method and the amount goes to reports.
• VietQR on the bill with the exact amount (next): the bill shows a dynamic VietQR (NAPAS standard) for the venue's own bank account; the guest scans it in any banking app and the money goes straight to the venue. Automatic "paid" confirmation needs the bank's or a payment gateway's webhook (e.g. PayOS, Casso or SePay in Vietnam).
• Bank card terminals (next): sending the amount to the terminal needs the bank's ECR integration; each bank has its own; done per pilot bank.
• Apple Pay and Google Pay (next): through an online payment gateway (e.g. Stripe outside Vietnam, or a Vietnamese gateway) when the guest pays from the QR menu; on a terminal they already work as contactless cards.
• MoMo, ZaloPay, VNPay merchant QR (next).
Fiscal: Vietnam e-invoice (next, through a licensed provider).
Hardware: receipt and kitchen printers over USB, LAN or Bluetooth (Epson ePOS, Xprinter, Sunmi through the RawBT app, any ESC/POS printer) (ready, tested per model); any Android or iPad tablet for the kitchen screen; any smartphone for staff.
Integrations: Excel/CSV, Google Sheets (ready); an open API and an MCP connector so the owner's own AI tools can read reports (next); delivery aggregators Grab and ShopeeFood (next).
Countries: Vietnam first; country packs for payments and tax for Central Asia (Uzbekistan, Tajikistan, Kazakhstan) and others (next). Any currency.`;

function cors(origin: string | null) {
  const ok = origin && ALLOWED.some((re) => re.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "null",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

/** Stores a website lead with the conversation, so the team can write back. */
async function saveLead(lead: { name: string; contact: string; venue: string; city: string; notes: string }, b: z.infer<typeof Body>, origin: string) {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return;
  const talk = [...b.history, { from: "me", text: b.q }].slice(-12);
  await fetch(`${url}/rest/v1/site_leads`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "content-type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ ...lead, lang: b.lang, source: origin, talk }),
  });
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const h = { ...cors(origin), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return new Response('{"error":"method"}', { status: 405, headers: h });
  if (!origin || !ALLOWED.some((re) => re.test(origin)) || req.headers.get("apikey") !== PUBLISHABLE)
    return new Response('{"error":"forbidden"}', { status: 403, headers: h });
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return new Response('{"error":"no-key"}', { status: 503, headers: h });

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response('{"error":"bad-request"}', { status: 400, headers: h });
  const b = parsed.data;

  const commands = b.commands.length
    ? b.commands.map((c) => `- ${c.cmd} — ${c.does} (${c.risk})`).join("\n")
    : "(none: this role only reads and advises)";
  const knowsProduct = ["sales", "hq", "owner", "core"].includes(b.role);
  const system = [
    { type: "text" as const, text: knowsProduct ? `${SYSTEM}\n\n${PRODUCT}` : SYSTEM, cache_control: { type: "ephemeral" as const } },
    {
      type: "text" as const,
      text: `The person is ${ROLE[b.role]}${b.name ? `, ${b.name}` : ""}. App language: ${b.lang}.${RULES[b.role] ? `\n${RULES[b.role]}` : ""}\n\nALLOWED COMMANDS:\n${commands}\n\nCONTEXT (live, ${new Date().toISOString().slice(0, 16)}):\n${b.context || "(empty)"}`,
    },
  ];
  const messages = [
    ...b.history.map((m) => ({ role: m.from === "me" ? ("user" as const) : ("assistant" as const), content: m.text })),
    { role: "user" as const, content: b.q },
  ];
  // The API wants the first turn from the user and turns to alternate; merge where needed.
  while (messages.length && messages[0]!.role !== "user") messages.shift();

  const client = new Anthropic();
  const big = b.role === "hq" || b.role === "owner" || b.role === "core" || b.role === "sales";
  try {
    const res = await client.messages.parse({
      model: big ? "claude-sonnet-5-5" : "claude-haiku-5-5",
      max_tokens: 2000,
      output_config: { effort: "low", format: zodOutputFormat(Reply) },
      system,
      messages,
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return new Response('{"error":"no-answer"}', { status: 502, headers: h });
    const out = res.parsed_output;
    // Only commands the app sent may come back.
    const allowed = new Set(b.commands.map((c) => c.cmd.split(":")[0]));
    // Every id in an action must be one the app sent: a made-up id would act on nothing
    // (the month test caught Claude inventing one, 2 answers in 38).
    const known = `${b.context}\n${b.commands.map((c) => c.cmd).join("\n")}`;
    const realIds = (cmd: string) => {
      let plain = cmd;
      try {
        plain = decodeURIComponent(cmd);
      } catch {
        /* not encoded */
      }
      return (plain.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? []).every((id) => known.includes(id));
    };
    const acts = out.acts
      .filter((a) => allowed.has(a.cmd.split(":")[0]!) && realIds(a.cmd))
      // A dish card must name a dish from the menu sent (guest ids are not UUIDs).
      .filter((a) => !a.cmd.startsWith("show:") || b.context.includes(`\n${a.cmd.slice(5)}: `) || b.context.includes(`: ${a.cmd.slice(5)}: `))
      .slice(0, 3)
      .map((a) => ({ ...a, risk: b.commands.find((c) => c.cmd.split(":")[0] === a.cmd.split(":")[0])!.risk }));
    // A website visitor left a contact: keep it for the team (public.site_leads, service key only).
    // Saved once: on the turn where the contact was typed, not on every later answer.
    const tail = (out.lead?.contact ?? "").replace(/\s/g, "").slice(-6);
    if (b.role === "sales" && out.lead && tail.length >= 3 && b.q.replace(/\s/g, "").includes(tail)) await saveLead(out.lead, b, origin).catch(() => {});
    return new Response(JSON.stringify({ text: out.text, acts, next: out.next.slice(0, 3), lead: !!out.lead?.contact.trim() }), { headers: h });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return new Response('{"error":"busy"}', { status: 429, headers: h });
    if (e instanceof Anthropic.APIError) return new Response(JSON.stringify({ error: "api", status: e.status }), { status: 502, headers: h });
    return new Response('{"error":"failed"}', { status: 500, headers: h });
  }
});
