"use client";

import { ChevronLeft, PenSquare, Send, Users } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { recipientsOf, type Person } from "@yanyin/domain";
import { haptic } from "@/lib/haptics";
import { ScrollLock } from "@/lib/scroll-lock";
import {
  SHIFT_THREAD,
  chatSeenStore,
  chatStore,
  dmKey,
  nowHM,
  threadOf,
  unreadFor,
  type ChatMsg,
} from "@/lib/team-stores";
import { MentionInput, MentionText } from "@/components/system/MentionInput";
import { PersonPic } from "@/components/system/PersonPic";
import { useTr } from "./prefs";

/*
 * The team chat (docs/09 §22): the whole shift's conversation plus direct
 * messages with anyone on the team. A list of conversations first, then a
 * full-screen conversation whose input stays above the phone keyboard.
 * The admin console reads the same store.
 */

/** Unread messages for the quick strip and the tab badge. */
export function useChatUnread(me: string) {
  const msgs = chatStore.use();
  const seen = chatSeenStore.use();
  return unreadFor(me, msgs, seen).total;
}

/**
 * The visible part of the screen once the keyboard is up. iOS keeps the layout
 * viewport and slides the page under the keyboard, so a fixed page sized to the
 * visual viewport keeps the input in view on every phone.
 */
function useVisibleViewport(): CSSProperties {
  const [box, setBox] = useState<{ h: number; top: number } | null>(null);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => setBox({ h: vv.height, top: vv.offsetTop });
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
    };
  }, []);
  return box ? { height: box.h, top: box.top, bottom: "auto" } : {};
}

export function ChatPage({
  me,
  team,
  onClose,
}: {
  me: string;
  team: Person[];
  onClose: () => void;
}) {
  const tr = useTr();
  const msgs = chatStore.use();
  const seen = chatSeenStore.use();
  const [open, setOpen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { per } = unreadFor(me, msgs, seen);
  const others = team.filter((p) => p.id !== me);

  const last = (t: string) => {
    const list = msgs.filter((m) => threadOf(m) === t);
    return list[list.length - 1];
  };
  const dms = others
    .map((p) => ({ p, t: dmKey(me, p.id), m: last(dmKey(me, p.id)) }))
    .filter((x) => x.m)
    .sort((a, b) => (b.m!.at > a.m!.at ? 1 : -1));
  const shiftLast = last(SHIFT_THREAD);
  const who = (id: string) => team.find((p) => p.id === id);
  // In the shift chat say who wrote it; in a direct message only "You:" for mine.
  const preview = (m?: ChatMsg, group = false) =>
    !m
      ? tr("No messages yet")
      : m.by === me
        ? `${tr("You")}: ${m.text}`
        : group
          ? `${who(m.by)?.name ?? ""}: ${m.text}`
          : m.text;

  return createPortal(
    <div
      className="animate-fade fixed inset-0 z-[95] flex flex-col bg-g-bg text-g-ink"
      role="dialog"
      aria-label={tr("Chat")}
    >
      <ScrollLock />
      <header className="mx-auto flex w-full max-w-[480px] items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-2">
        <button
          onClick={onClose}
          aria-label={tr("Back")}
          className="press grid size-11 shrink-0 place-items-center rounded-full bg-g-fill"
        >
          <ChevronLeft size={22} strokeWidth={2.2} />
        </button>
        <p className="flex-1 text-center text-[17px] font-semibold">
          {tr("Chat")}
        </p>
        <button
          onClick={() => (haptic("light"), setPicking(true))}
          aria-label={tr("New message")}
          className="press grid size-11 shrink-0 place-items-center rounded-full bg-g-fill text-g-blue"
        >
          <PenSquare size={19} strokeWidth={2.1} />
        </button>
      </header>

      <div className="mx-auto w-full max-w-[480px] flex-1 overflow-y-auto px-4 pb-10">
        <ThreadRow
          pic={
            <span className="blue-grad grid size-full place-items-center rounded-full">
              <Users size={22} strokeWidth={2} />
            </span>
          }
          title={tr("Shift chat")}
          sub={preview(shiftLast, true)}
          at={shiftLast?.at}
          unread={per[SHIFT_THREAD] ?? 0}
          onClick={() => setOpen(SHIFT_THREAD)}
        />
        <p className="mt-6 mb-1 px-1 text-[13px] font-semibold tracking-[0.06em] text-g-muted uppercase">
          {tr("Direct messages")}
        </p>
        {dms.length === 0 && (
          <p className="px-1 py-3 text-[14px] text-g-muted">
            {tr("Write to anyone on the team: tap the pencil above.")}
          </p>
        )}
        {dms.map(({ p, t, m }) => (
          <ThreadRow
            key={t}
            pic={<PersonPic p={p} />}
            title={p.name}
            sub={preview(m)}
            at={m?.at}
            unread={per[t] ?? 0}
            onClick={() => setOpen(t)}
          />
        ))}
      </div>

      {picking && (
        <div
          className="animate-fade fixed inset-0 z-[96] flex flex-col bg-g-bg"
          role="dialog"
          aria-label={tr("New message")}
        >
          <header className="mx-auto flex w-full max-w-[480px] items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-2">
            <button
              onClick={() => setPicking(false)}
              aria-label={tr("Back")}
              className="press grid size-11 shrink-0 place-items-center rounded-full bg-g-fill"
            >
              <ChevronLeft size={22} strokeWidth={2.2} />
            </button>
            <p className="flex-1 text-center text-[17px] font-semibold">
              {tr("New message")}
            </p>
            <span className="size-11 shrink-0" aria-hidden />
          </header>
          <div className="mx-auto w-full max-w-[480px] flex-1 overflow-y-auto px-4 pb-10">
            {others.map((p) => (
              <ThreadRow
                key={p.id}
                pic={<PersonPic p={p} />}
                title={p.name}
                sub={`@${p.handle} · ${p.roles.join(", ")}`}
                dot={p.onShift}
                onClick={() => {
                  setPicking(false);
                  setOpen(dmKey(me, p.id));
                }}
              />
            ))}
          </div>
        </div>
      )}

      {open && (
        <Conversation
          me={me}
          team={team}
          thread={open}
          onBack={() => setOpen(null)}
        />
      )}
    </div>,
    document.body,
  );
}

function ThreadRow({
  pic,
  title,
  sub,
  at,
  unread = 0,
  dot,
  onClick,
}: {
  pic: React.ReactNode;
  title: string;
  sub: string;
  at?: string;
  unread?: number;
  dot?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={() => (haptic("light"), onClick())}
      className="press flex w-full items-center gap-3 rounded-[20px] px-1 py-2.5 text-left"
    >
      <span className="relative grid size-13 shrink-0 place-items-center overflow-hidden rounded-full bg-g-fill text-[18px] font-semibold">
        {pic}
        {dot && (
          <span className="absolute right-0.5 bottom-0.5 size-3 rounded-full bg-g-green ring-2 ring-g-bg" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">
            {title}
          </span>
          {at && (
            <span
              className={`shrink-0 text-[12.5px] tabular-nums ${unread ? "font-semibold text-g-blue" : "text-g-faint"}`}
            >
              {at}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-2">
          <span
            className={`min-w-0 flex-1 truncate text-[14px] ${unread ? "text-g-ink" : "text-g-muted"}`}
          >
            {sub}
          </span>
          {unread > 0 && (
            <span className="blue-grad grid h-5 min-w-5 shrink-0 place-items-center rounded-full px-1.5 text-[12px] font-bold tabular-nums">
              {unread}
            </span>
          )}
        </span>
      </span>
    </button>
  );
}

function Conversation({
  me,
  team,
  thread,
  onBack,
}: {
  me: string;
  team: Person[];
  thread: string;
  onBack: () => void;
}) {
  const tr = useTr();
  const all = chatStore.use();
  const msgs = all.filter((m) => threadOf(m) === thread);
  const [draft, setDraft] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const box = useVisibleViewport();
  const isShift = thread === SHIFT_THREAD;
  const otherId = isShift
    ? null
    : (thread
        .slice(3)
        .split("|")
        .find((id) => id !== me) ?? null);
  const other = team.find((p) => p.id === otherId);
  const known = (h: string) => team.some((p) => p.handle === h);

  // Opening a conversation marks it read; so does every new message while it is open.
  useEffect(() => {
    const key = `${me}:${thread}`;
    const s = chatSeenStore.get();
    if (s[key] !== msgs.length) chatSeenStore.set({ ...s, [key]: msgs.length });
  }, [me, thread, msgs.length]);
  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [msgs.length, box.height]);

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    haptic("success");
    chatStore.set([
      ...all,
      {
        id: `c${Date.now()}`,
        by: me,
        text,
        at: nowHM(),
        ...(isShift ? {} : { to: thread }),
      },
    ]);
    setDraft("");
  };
  const groups = [
    {
      handle: "all",
      label: tr("Everyone on shift"),
      count: team.filter((p) => p.onShift).length,
    },
    {
      handle: "bar",
      label: tr("Bar"),
      count: team.filter((p) => p.onShift && p.stations.includes("bar")).length,
    },
    {
      handle: "kitchen",
      label: tr("Kitchen"),
      count: team.filter((p) => p.onShift && p.stations.includes("hot")).length,
    },
  ];
  const reach = isShift
    ? recipientsOf(draft, team).filter((id) => id !== me).length
    : 0;

  return (
    <div
      style={box}
      className="animate-fade fixed inset-0 z-[97] flex flex-col bg-g-bg"
      role="dialog"
      aria-label={isShift ? tr("Shift chat") : (other?.name ?? tr("Chat"))}
    >
      <header className="mx-auto flex w-full max-w-[480px] shrink-0 items-center gap-3 border-b border-g-line px-3 pt-[max(12px,env(safe-area-inset-top))] pb-2.5">
        <button
          onClick={onBack}
          aria-label={tr("Back")}
          className="press grid size-11 shrink-0 place-items-center rounded-full bg-g-fill"
        >
          <ChevronLeft size={22} strokeWidth={2.2} />
        </button>
        <span className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-full bg-g-fill text-[16px] font-semibold">
          {isShift ? (
            <span className="blue-grad grid size-full place-items-center rounded-full">
              <Users size={19} strokeWidth={2} />
            </span>
          ) : (
            other && <PersonPic p={other} />
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[16px] leading-tight font-semibold">
            {isShift ? tr("Shift chat") : other?.name}
          </span>
          <span className="block truncate text-[12.5px] text-g-muted">
            {isShift
              ? tr("{n} on shift|{n} on shift", {
                  n: team.filter((p) => p.onShift).length,
                })
              : other
                ? `@${other.handle} · ${other.onShift ? tr("On shift") : tr("Off shift")}`
                : ""}
          </span>
        </span>
      </header>

      <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-3">
        {msgs.length === 0 && (
          <p className="m-auto max-w-[260px] text-center text-[14px] text-g-muted">
            {isShift
              ? tr("No messages yet")
              : tr("Only the two of you see this conversation.")}
          </p>
        )}
        {msgs.map((m, i) => {
          const mine = m.by === me;
          const p = team.find((x) => x.id === m.by);
          const first = msgs[i - 1]?.by !== m.by;
          return (
            <div
              key={m.id}
              className={`flex max-w-[84%] flex-col ${mine ? "items-end self-end" : "items-start"} ${first ? "mt-2" : ""}`}
            >
              {!mine && first && isShift && (
                <span className="mb-1 px-3 text-[12.5px] font-semibold text-g-blue">
                  {p?.name ?? ""}
                </span>
              )}
              <span
                className={`rounded-[20px] px-4 py-2.5 text-[15px] leading-snug ${mine ? "blue-grad rounded-br-[8px]" : "rounded-bl-[8px] bg-g-fill"}`}
              >
                {mine ? m.text : <MentionText text={m.text} known={known} />}
              </span>
              <span className="mt-0.5 px-2 text-[11px] text-g-faint tabular-nums">
                {m.at}
              </span>
            </div>
          );
        })}
        <div ref={end} />
      </div>

      <div className="mx-auto w-full max-w-[480px] shrink-0 border-t border-g-line bg-g-bg px-3 pt-2 pb-[max(10px,env(safe-area-inset-bottom))]">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            {isShift ? (
              <MentionInput
                value={draft}
                onChange={setDraft}
                people={team.filter((p) => p.id !== me)}
                groups={groups}
                placeholder={tr("Message the shift · @ to mention")}
                roleLabel={(p) => p.roles.join(", ")}
                rows={1}
                up
              />
            ) : (
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={1}
                placeholder={tr("Message {name}", { name: other?.name ?? "" })}
                className="block max-h-32 min-h-12 w-full resize-none rounded-[24px] bg-g-fill px-4 py-3 text-[16px] leading-snug outline-none placeholder:text-g-faint"
              />
            )}
          </div>
          <button
            type="button"
            aria-label={tr("Send")}
            disabled={!draft.trim()}
            onPointerDown={(e) => e.preventDefault()}
            onClick={send}
            className="blue-grad press grid size-12 shrink-0 place-items-center rounded-full disabled:opacity-40"
          >
            <Send size={19} strokeWidth={2.2} />
          </button>
        </div>
        {reach > 0 && (
          <p className="mt-1.5 px-2 text-[12.5px] text-g-blue">
            {tr("{n} get a notification|{n} get a notification", { n: reach })}
          </p>
        )}
      </div>
    </div>
  );
}
