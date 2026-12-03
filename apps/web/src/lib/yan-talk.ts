import type { AgentReply } from "./yan-agent";

/*
 * Yan's small talk: greetings, thanks, "how are you", "who are you", goodbyes.
 * Answered at once in the language the person wrote in (not the app language),
 * before any tool or the cloud brain is asked. Every role's chat uses it.
 */

export type TalkLang = "ru" | "vi" | "en";

/** The language of a message: Cyrillic is Russian, Vietnamese letters are Vietnamese. */
export function langOf(q: string): TalkLang {
  if (/[а-яё]/i.test(q)) return "ru";
  if (/[àáâãèéêìíòóôõùúýăđĩũơư\u1ea0-\u1ef9]/i.test(q)) return "vi";
  return "en";
}

const part = () => {
  const h = new Date().getHours();
  return h < 5 ? "night" : h < 12 ? "morning" : h < 18 ? "day" : "evening";
};

const HELLO: Record<TalkLang, Record<string, string>> = {
  ru: { night: "Доброй ночи", morning: "Доброе утро", day: "Добрый день", evening: "Добрый вечер" },
  vi: { night: "Chào buổi tối", morning: "Chào buổi sáng", day: "Chào buổi chiều", evening: "Chào buổi tối" },
  en: { night: "Good evening", morning: "Good morning", day: "Good afternoon", evening: "Good evening" },
};

const clean = (q: string) =>
  q
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[!?.,)(]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A short social message gets a short human answer. `name` is the first name of
 * the person, `can` follow-ups this role's Yan offers (the role's starters).
 */
export function smallTalk(q: string, opts: { name?: string; can: string[] }): AgentReply | null {
  const s = clean(q);
  if (!s || s.split(" ").length > 6) return null;
  const L = langOf(q);
  const name = opts.name ? `, ${opts.name}` : "";
  const can = opts.can.slice(0, 3);
  const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;

  const GREET = /^(привет|приветик|приветствую|здравствуй|здравствуйте|здарова|хай|салам|ассалому|добр(ое|ый) (утро|день|вечер)|доброй ночи|hi|hello|hey|yo|good (morning|afternoon|evening)|xin chao|xin chào|chào|chao|alo)(?![\p{L}\p{N}])/u;
  // Only a greeting on its own: "привет, открой склад" goes on to the tools.
  const rest = s.replace(GREET, "").replace(/(?<![\p{L}\p{N}])(ян|yan|бро|друг|bạn|ơi)(?![\p{L}\p{N}])/gu, "").trim();
  if (GREET.test(s) && (!rest || /(как дела|как ты|how are you|khỏe không)/.test(rest))) {
    const h = HELLO[L][part()];
    const line = {
      ru: pick([`${h}${name}! Я на связи. Чем помочь?`, `${h}${name}! Что посмотрим или сделаем?`]),
      vi: pick([`${h}${name}! Mình đây. Cần giúp gì?`, `${h}${name}! Hôm nay mình làm gì nào?`]),
      en: pick([`${h}${name}! I'm here. What can I do for you?`, `${h}${name}! What shall we look at?`]),
    }[L];
    return { text: line, next: can };
  }
  if (/^(спасибо|спс|благодарю|thanks|thank you|thx|ty|cam on|cảm ơn|cám ơn)(?![\p{L}\p{N}])/u.test(s))
    return { text: { ru: pick(["Всегда пожалуйста!", "Обращайтесь!", "Рад помочь."]), vi: pick(["Không có gì!", "Rất vui được giúp."]), en: pick(["Any time!", "Happy to help."]) }[L] };
  if (/(как дела|как ты|как жизнь|как сам|how are you|how's it going|bạn khỏe không|khoe khong|khỏe không)/.test(s))
    return {
      text: { ru: "Всё отлично: смена идёт, данные свежие. А у вас как? Чем помочь?", vi: "Mình ổn, dữ liệu ca đang cập nhật. Còn bạn? Mình giúp gì được?", en: "All good: the shift is running and the data is fresh. How about you? What can I help with?" }[L],
      next: can,
    };
  if (/(кто ты|ты кто|что ты такое|who are you|what are you|bạn là ai)/.test(s))
    return {
      text: {
        ru: "Я Ян, помощник внутри yanyin. Вижу данные заведения в реальном времени, отвечаю на вопросы, советую и делаю действия с вашими правами. Любое изменение сначала покажу и попрошу подтвердить.",
        vi: "Mình là Yan, trợ lý trong yanyin. Mình xem dữ liệu quán theo thời gian thực, trả lời, gợi ý và làm thao tác với quyền của bạn. Mọi thay đổi đều chờ bạn xác nhận.",
        en: "I'm Yan, the assistant inside yanyin. I see the venue's live data, answer, advise and act with your rights. Every change waits for your confirmation.",
      }[L],
      next: can,
    };
  if (/^(пока|до свидания|до завтра|bye|goodbye|see you|tạm biệt|tam biet)(?![\p{L}\p{N}])/u.test(s))
    return { text: { ru: "До связи! Если что, я тут.", vi: "Hẹn gặp lại! Cần gì cứ gọi mình.", en: "See you! I'm here if you need me." }[L] };
  if (/^(ок|окей|ok|okay|хорошо|понял|поняла|ясно|ага|да|угу|được|ừ|vâng)$/.test(s))
    return { text: { ru: "Хорошо. Что дальше?", vi: "Được. Tiếp theo là gì?", en: "Got it. What's next?" }[L], next: can };
  return null;
}
