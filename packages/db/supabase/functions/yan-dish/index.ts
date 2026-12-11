/*
 * Yan writes a dish card (ADR-007, ADR-050). The menu editor sends 1–3 photos
 * of the dish and a short note (typed or spoken: "plov with lamb, 135k, mild"),
 * plus the venue's menu as context (categories with ids, dishes with prices).
 * Claude looks at the photos and returns a full draft: names and descriptions
 * in the venue's languages, category, price (from the note, or a suggestion
 * next to similar dishes), station, time, allergens, tags, weight, calories,
 * ingredients and a method draft for the tech card, plus the questions it is
 * not sure about. A follow-up call with the draft and an instruction ("shorter",
 * "it is vegetarian") returns the revised card. Nothing is saved here: the
 * owner checks the card and adds it.
 *
 * Only a signed-in person with the right to edit a menu may call it (it costs
 * money per call). The Claude key lives in the function secrets.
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
const URL_ = Deno.env.get("SUPABASE_URL")!;
const PUBLISHABLE = "sb_publishable_E16DoK8cDJZVDR8EvYZLUQ_oePz2uoj";

const T = z.object({ en: z.string(), ru: z.string(), vi: z.string() });
const ALLERGENS = ["gluten", "dairy", "egg", "nuts", "peanuts", "fish", "shellfish", "soy", "sesame", "celery", "mustard"] as const;
const TAGS = ["halal", "vegetarian", "vegan", "gluten_free", "signature", "sharing", "non_alcoholic", "new"] as const;

const Card = z.object({
  name: T.describe("Menu name: short, appetising, how a guest would say it. Russian in Cyrillic, Vietnamese with diacritics."),
  description: T.describe("One or two sentences a guest reads on the card: what it is, how it is cooked, what comes with it. Only what the photos and the note show or what the dish always has; no invented garnish, no marketing clichés."),
  categoryId: z.string().describe("The id of the best category from the list, or empty when none fits."),
  newCategory: z.string().describe("English name of a new category when none fits, else empty."),
  price: z.number().int().describe("Price in the venue's currency units (VND has no decimals: 135k = 135000)."),
  priceFrom: z.enum(["note", "guess"]).describe("note: the person said the price; guess: suggested from similar dishes in this menu."),
  priceWhy: z.string().describe("When guessed: one short line, which dishes it sits next to. Else empty."),
  station: z.enum(["hot", "cold", "bar"]),
  cookMin: z.number().int().describe("Minutes from order to pass, typical for this dish."),
  weight: z.number().int().describe("Portion weight in grams (ml for drinks), estimated from the photo."),
  kcal: z.number().int().describe("Approximate calories per portion."),
  spicy: z.number().int().describe("0 none, 1 mild, 2 hot, 3 very hot."),
  allergens: z.array(z.enum(ALLERGENS)).describe("Allergens the dish almost surely has. When unsure, leave it out and ask."),
  tags: z.array(z.enum(TAGS)),
  ingredients: z.array(z.object({ name: z.string(), grams: z.number().int() })).describe("Main ingredients per portion with rough grams, in English. For the tech card draft."),
  method: z.string().describe("A short numbered method for the kitchen, in the app language, 3 to 6 steps. Marked as a draft for the chef to correct."),
  questions: z
    .array(z.object({ q: z.string().describe("Short question in the app language."), answers: z.array(z.string()).describe("2 to 4 one-tap answers.") }))
    .describe("At most 3 things that change the card and that the photo and note do not settle (spice, halal, what sauce, size). Empty when sure."),
  photoTip: z.string().describe("In the app language: one line if the photo would sell better (dark, cluttered, cut off, a hand in frame). Empty when the photo is good."),
});

const Body = z.object({
  lang: z.string().min(2).max(8),
  note: z.string().max(1000).default(""),
  photos: z.array(z.string().max(1_400_000)).max(3).default([]),
  currency: z.string().length(3).default("VND"),
  categories: z.array(z.object({ id: z.string().max(80), name: z.string().max(80) })).max(80),
  dishes: z.array(z.string().max(120)).max(300).default([]),
  draft: z.unknown().optional(),
  ask: z.string().max(500).optional(),
});

const SYSTEM = `You are Yan, the assistant inside yanyin, a restaurant platform. A venue owner or admin is adding a dish to their menu from photos and a few words. Write the dish card they would write themselves if they had time: accurate first, appetising second.

Rules:
- Look at the photos carefully: what is on the plate, the portion, the garnish, the serving vessel. Use the note for what a photo cannot show (price, meat, spice, size).
- Never invent: if the photo and note do not show it and the dish does not always have it, leave it out or ask in "questions".
- Names: the way this venue names its dishes (see the existing dishes). Keep authentic dish names (plov, lagman, phở) and transliterate them, do not translate them into descriptions.
- Price: if the note has a price, use it ("135k", "135 000", "135" for VND all mean 135000). Otherwise suggest one in line with similar dishes of this menu and say which.
- Category: pick from the given list by meaning. Station: hot kitchen, cold kitchen (salads, cold starters, desserts) or bar (drinks).
- Allergens and tags are a safety matter: include an allergen only when the dish surely has it; ask when unsure. "halal" only when the note says so or the venue's menu is all halal and the dish has no pork or alcohol.
- Revisions: when a current draft and a request come, change only what the request asks and keep the rest exactly.`;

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

/** The caller must be signed in and allowed to edit a menu somewhere. */
async function mayEditMenu(auth: string | null): Promise<boolean> {
  if (!auth?.startsWith("Bearer ")) return false;
  const r = await fetch(`${URL_}/rest/v1/rpc/my_access`, {
    method: "POST",
    headers: { apikey: PUBLISHABLE, Authorization: auth, "content-type": "application/json" },
    body: "{}",
  });
  if (!r.ok) return false;
  const a = (await r.json().catch(() => null)) as { founder?: boolean; venues?: { perms?: string[] }[] } | null;
  return !!a && (!!a.founder || (a.venues ?? []).some((v) => (v.perms ?? []).includes("menu.edit")));
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  const h = cors(origin);
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: h });
  if (req.method === "OPTIONS") return new Response(null, { headers: h });
  if (req.method !== "POST") return out({ error: "method" }, 405);
  if (!origin || !ALLOWED.some((re) => re.test(origin))) return out({ error: "forbidden" }, 403);
  if (!Deno.env.get("ANTHROPIC_API_KEY")) return out({ error: "no-key" }, 503);
  if (!(await mayEditMenu(req.headers.get("authorization")))) return out({ error: "sign-in" }, 401);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return out({ error: "bad-request" }, 400);
  const b = parsed.data;
  if (!b.photos.length && b.note.trim().length < 3 && !b.draft) return out({ error: "empty" }, 400);

  const context = [
    `App language: ${b.lang}. Currency: ${b.currency}.`,
    `CATEGORIES (id: name):\n${b.categories.map((c) => `${c.id}: ${c.name}`).join("\n")}`,
    `EXISTING DISHES (category · name · price):\n${b.dishes.join("\n") || "(none yet)"}`,
  ].join("\n\n");

  const content: Anthropic.ContentBlockParam[] = [
    ...b.photos.map((p) => ({
      type: "image" as const,
      source: { type: "base64" as const, media_type: (p.startsWith("/9j/") ? "image/jpeg" : "image/webp") as "image/jpeg" | "image/webp", data: p },
    })),
    {
      type: "text",
      text: b.draft
        ? `Current draft:\n${JSON.stringify(b.draft)}\n\nRequest: ${b.ask ?? ""}\nOriginal note: ${b.note || "(none)"}`
        : `Note from the owner: ${b.note || "(none, use the photos)"}`,
    },
  ];

  const client = new Anthropic();
  try {
    const res = await client.messages.parse({
      model: "claude-sonnet-5-5",
      max_tokens: 3000,
      output_config: { effort: "low", format: zodOutputFormat(Card) },
      system: [
        { type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } },
        { type: "text", text: context },
      ],
      messages: [{ role: "user", content }],
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) return out({ error: "no-answer" }, 502);
    const c = res.parsed_output;
    // A category id must be one the app sent.
    if (c.categoryId && !b.categories.some((x) => x.id === c.categoryId)) c.categoryId = "";
    c.spicy = Math.max(0, Math.min(3, c.spicy));
    return out({ card: c });
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return out({ error: "busy" }, 429);
    if (e instanceof Anthropic.APIError) return out({ error: "api", status: e.status }, 502);
    return out({ error: "failed" }, 500);
  }
});
