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
});

const Body = z.object({
  role: z.enum(["crew", "hq", "owner", "core", "guest", "kitchen"]),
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
};

/** What each role needs from Yan beyond the shared rules. */
const RULES: Record<string, string> = {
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

function cors(origin: string | null) {
  const ok = origin && ALLOWED.some((re) => re.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "null",
    "Access-Control-Allow-Headers": "content-type, apikey, authorization, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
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
  const system = [
    { type: "text" as const, text: SYSTEM, cache_control: { type: "ephemeral" as const } },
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
  const big = b.role === "hq" || b.role === "owner" || b.role === "core";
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
    return new Response(JSON.stringify({ text: out.text, acts, next: out.next.slice(0, 3) }), { headers: h });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return new Response('{"error":"busy"}', { status: 429, headers: h });
    if (e instanceof Anthropic.APIError) return new Response(JSON.stringify({ error: "api", status: e.status }), { status: 502, headers: h });
    return new Response('{"error":"failed"}', { status: 500, headers: h });
  }
});
