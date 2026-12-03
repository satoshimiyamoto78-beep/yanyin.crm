"use client";

import {
  ChevronLeft,
  Copy,
  Lock,
  Plus,
  Send,
  Trash2,
  Users,
} from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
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
import { Sheet } from "@/components/guest/ui";
import { staffStats } from "@/components/hq/People";
import { BADGE_ICON, BADGE_TIER } from "./CrewBoard";
import { BadgeEmblem } from "./Emblems";
import { useTr } from "./prefs";

/*
 * The team chat (docs/09 §22): the whole shift's conversation plus direct
 * messages with anyone on the team. A list of conversations first (Edit to
 * clear or delete, plus at the bottom to write to someone), then a full-screen
 * conversation whose input stays above the phone keyboard. Hold a message for
 * reactions, copy and delete. Tap the person at the top for their card.
 *
 * Direct messages are private to the two people (ADR-023): the venue, the admin
 * and the platform cannot read them. The shift chat belongs to the venue.
 */

/** Reactions, as in messengers: a tap under the message adds yours. */
const REACTIONS = ["👍", "❤️", "🔥", "😂", "😮", "🙏"];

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

function BackButton({
  onClick,
  label,
}: {
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="press grid size-11 shrink-0 place-items-center rounded-full bg-g-fill"
    >
      <ChevronLeft size={22} strokeWidth={2.2} />
    </button>
  );
}

function PrivateNote({ className = "" }: { className?: string }) {
  const tr = useTr();
  return (
    <p
      className={`flex items-start gap-2 text-[12.5px] leading-snug text-g-muted ${className}`}
    >
      <Lock
        size={14}
        strokeWidth={2.2}
        className="mt-px shrink-0 text-g-green"
      />
      {tr(
        "Direct messages are encrypted and private: only the two of you read them. Not the venue, not the admin, not yanyin.",
      )}
    </p>
  );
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
  const [editing, setEditing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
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

  const markRead = (threads: string[]) => {
    const s = { ...chatSeenStore.get() };
    for (const t of threads)
      s[`${me}:${t}`] = msgs.filter((m) => threadOf(m) === t).length;
    chatSeenStore.set(s);
  };
  const stopEditing = () => {
    setEditing(false);
    setPicked([]);
  };
  const pick = (t: string) => (
    haptic("tick"),
    setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]))
  );

  return createPortal(
    <div
      className="animate-fade fixed inset-0 z-[95] flex flex-col bg-g-bg text-g-ink"
      role="dialog"
      aria-label={tr("Chat")}
    >
      <ScrollLock />
      <header className="mx-auto flex w-full max-w-[480px] items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-2">
        {editing ? (
          <span className="w-11 shrink-0" aria-hidden />
        ) : (
          <BackButton onClick={onClose} label={tr("Back")} />
        )}
        <p className="flex-1 text-center text-[17px] font-semibold">
          {editing ? tr("{n} selected", { n: picked.length }) : tr("Chat")}
        </p>
        <button
          onClick={() => (
            haptic("light"),
            editing ? stopEditing() : setEditing(true)
          )}
          className={`press h-11 shrink-0 rounded-full px-4 text-[15px] font-semibold ${editing ? "blue-grad" : "bg-g-fill text-g-blue"}`}
        >
          {editing ? tr("Done") : tr("Edit")}
        </button>
      </header>

      <div className="mx-auto w-full max-w-[480px] flex-1 overflow-y-auto px-4 pb-32">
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
          selecting={editing}
          selected={picked.includes(SHIFT_THREAD)}
          onClick={() => (editing ? pick(SHIFT_THREAD) : setOpen(SHIFT_THREAD))}
        />
        <p className="mt-6 mb-1 px-1 text-[13px] font-semibold tracking-[0.06em] text-g-muted uppercase">
          {tr("Direct messages")}
        </p>
        {dms.length === 0 && (
          <p className="px-1 py-3 text-[14px] text-g-muted">
            {tr("Write to anyone on the team: tap plus below.")}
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
            selecting={editing}
            selected={picked.includes(t)}
            onClick={() => (editing ? pick(t) : setOpen(t))}
          />
        ))}
        <PrivateNote className="mt-6 px-1" />
      </div>

      {/* Bottom: plus to write to someone; while editing, what to do with the picked conversations. */}
      {editing ? (
        <div className="mx-auto flex w-full max-w-[480px] gap-2 border-t border-g-line px-4 pt-3 pb-[max(14px,env(safe-area-inset-bottom))]">
          <button
            disabled={!picked.length}
            onClick={() => {
              haptic("light");
              markRead(picked);
              stopEditing();
            }}
            className="press h-12 flex-1 rounded-full bg-g-fill text-[15px] font-semibold disabled:opacity-40"
          >
            {tr("Mark as read")}
          </button>
          <button
            disabled={!picked.some((t) => t !== SHIFT_THREAD)}
            onClick={() => {
              haptic("success");
              // The shift chat is the venue's and stays; direct conversations go.
              const gone = picked.filter((t) => t !== SHIFT_THREAD);
              chatStore.set(msgs.filter((m) => !gone.includes(threadOf(m))));
              stopEditing();
            }}
            className="press flex h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#ef4444] text-[15px] font-semibold text-white disabled:opacity-40"
          >
            <Trash2 size={17} strokeWidth={2.2} /> {tr("Delete")}
          </button>
        </div>
      ) : (
        <button
          onClick={() => (haptic("light"), setPicking(true))}
          aria-label={tr("New message")}
          className="blue-grad press fixed right-5 bottom-[max(20px,env(safe-area-inset-bottom))] z-10 grid size-14 place-items-center rounded-full shadow-[0_12px_30px_-10px_rgba(47,91,255,0.7)]"
        >
          <Plus size={26} strokeWidth={2.4} />
        </button>
      )}

      {picking && (
        <div
          className="animate-fade fixed inset-0 z-[96] flex flex-col bg-g-bg"
          role="dialog"
          aria-label={tr("New message")}
        >
          <header className="mx-auto flex w-full max-w-[480px] items-center gap-2 px-3 pt-[max(12px,env(safe-area-inset-top))] pb-2">
            <BackButton onClick={() => setPicking(false)} label={tr("Back")} />
            <p className="flex-1 text-center text-[17px] font-semibold">
              {tr("New message")}
            </p>
            <span className="size-11 shrink-0" aria-hidden />
          </header>
          <div className="mx-auto w-full max-w-[480px] flex-1 overflow-y-auto px-4 pb-10">
            {[...others]
              .sort((a, b) => Number(!!b.onShift) - Number(!!a.onShift))
              .map((p) => (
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
  selecting,
  selected,
  onClick,
}: {
  pic: ReactNode;
  title: string;
  sub: string;
  at?: string;
  unread?: number;
  dot?: boolean;
  selecting?: boolean;
  selected?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={() => (haptic("light"), onClick())}
      className="press flex w-full items-center gap-3 rounded-[20px] px-1 py-2.5 text-left"
    >
      {selecting && (
        <span
          className={`grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors ${selected ? "blue-grad border-transparent" : "border-g-faint"}`}
        >
          {selected && <span className="size-2 rounded-full bg-white" />}
        </span>
      )}
      {/* The online dot sits outside the round crop, so it is never cut. */}
      <span className="relative size-13 shrink-0">
        <span className="relative grid size-full place-items-center overflow-hidden rounded-full bg-g-fill text-[18px] font-semibold">
          {pic}
        </span>
        {dot && (
          <span className="absolute -right-0.5 -bottom-0.5 size-3.5 rounded-full bg-g-green ring-[2.5px] ring-g-bg" />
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

/** Who you are talking to: face, level, work, badges. Opens from the top of a direct conversation. */
function PersonCard({ p, onClose }: { p: Person; onClose: () => void }) {
  const tr = useTr();
  const st = staffStats(p);
  const badgeIds = Object.keys(BADGE_TIER);
  const earned = badgeIds.slice(
    0,
    2 + (st.level % Math.max(1, badgeIds.length - 1)),
  );
  return (
    <Sheet open onClose={onClose} label={p.name} title={false}>
      <div className="flex flex-col items-center px-5 pt-2 pb-10 text-center">
        <span className="relative grid size-24 place-items-center overflow-hidden rounded-full bg-g-fill text-[34px] font-semibold">
          <PersonPic p={p} />
        </span>
        <h2 className="mt-3 text-[26px] leading-tight font-bold tracking-[-0.02em]">
          {p.name}
        </h2>
        <p className="mt-0.5 text-[14px] text-g-muted">
          @{p.handle} · {p.roles.map((r) => tr(r)).join(", ")}
        </p>
        <span
          className={`mt-3 inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold ${p.onShift ? "chip-green" : "bg-g-fill text-g-muted"}`}
        >
          <span
            className={`size-2 rounded-full ${p.onShift ? "bg-g-green" : "bg-g-faint"}`}
          />
          {p.onShift
            ? st.since
              ? tr("On shift since {t}", { t: st.since })
              : tr("On shift")
            : tr("Off shift")}
        </span>

        <div className="mt-6 grid w-full grid-cols-3 gap-2">
          {[
            { v: String(st.level), l: tr("Level") },
            { v: st.rating.toFixed(1), l: tr("Guest rating") },
            { v: String(st.shiftsWeek), l: tr("Shifts this week") },
          ].map((x) => (
            <div key={x.l} className="rounded-[20px] bg-g-fill px-2 py-3">
              <p className="text-[22px] leading-none font-bold tabular-nums">
                {x.v}
              </p>
              <p className="mt-1 truncate text-[12px] text-g-muted">{x.l}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 w-full rounded-[20px] bg-g-fill p-4 text-left">
          <div className="flex items-baseline justify-between text-[13px]">
            <span className="font-semibold text-g-ink-2">
              {tr("Level {n}", { n: st.level })}
            </span>
            <span className="text-g-muted tabular-nums">
              {st.xp.toLocaleString("en")} / {st.next.toLocaleString("en")} XP
            </span>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-g-card">
            <span
              className="blue-grad block h-full rounded-full"
              style={{ width: `${Math.min(100, (st.xp / st.next) * 100)}%` }}
            />
          </div>
        </div>

        <p className="mt-6 self-start text-[13px] font-semibold tracking-[0.06em] text-g-muted uppercase">
          {tr("Badges")}
        </p>
        <div className="mt-2 flex w-full flex-wrap gap-2">
          {earned.map((id) => (
            <BadgeEmblem
              key={id}
              tier={BADGE_TIER[id] ?? "silver"}
              icon={BADGE_ICON[id]!}
              earned
              size={52}
            />
          ))}
        </div>
      </div>
    </Sheet>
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
  const [card, setCard] = useState(false);
  const [menu, setMenu] = useState<{ m: ChatMsg; top: number } | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const react = (m: ChatMsg, e: string) => {
    haptic("tick");
    const re = { ...(m.re ?? {}) };
    const had = re[e]?.includes(me);
    // One reaction per person, as in messengers: picking another replaces it.
    for (const k of Object.keys(re)) re[k] = re[k]!.filter((x) => x !== me);
    if (!had) re[e] = [...(re[e] ?? []), me];
    for (const k of Object.keys(re)) if (!re[k]!.length) delete re[k];
    chatStore.set(
      chatStore.get().map((x) => (x.id === m.id ? { ...x, re } : x)),
    );
  };
  const startHold = (m: ChatMsg, el: HTMLElement) => {
    hold.current = setTimeout(() => {
      haptic("success");
      const r = el.getBoundingClientRect();
      setMenu({ m, top: r.top });
    }, 450);
  };
  const stopHold = () => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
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
        <BackButton onClick={onBack} label={tr("Back")} />
        <button
          disabled={isShift}
          onClick={() => (haptic("light"), setCard(true))}
          className="press flex min-w-0 flex-1 items-center gap-3 text-left disabled:active:scale-100"
        >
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
        </button>
      </header>

      <div className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-4 pt-2 pb-3">
        {!isShift && (
          <div className="mx-auto my-2 max-w-[300px] rounded-[16px] bg-g-fill px-3.5 py-2.5">
            <PrivateNote />
          </div>
        )}
        {msgs.length === 0 && isShift && (
          <p className="m-auto text-center text-[14px] text-g-muted">
            {tr("No messages yet")}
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
                onPointerDown={(e) => startHold(m, e.currentTarget)}
                onPointerUp={stopHold}
                onPointerLeave={stopHold}
                onPointerCancel={stopHold}
                onContextMenu={(e) => e.preventDefault()}
                className={`rounded-[20px] px-4 py-2.5 text-[15px] leading-snug transition-transform select-none active:scale-[0.98] ${mine ? "blue-grad rounded-br-[8px]" : "rounded-bl-[8px] bg-g-fill"}`}
              >
                {mine ? m.text : <MentionText text={m.text} known={known} />}
              </span>
              {m.re && Object.keys(m.re).length > 0 && (
                <span className="-mt-1.5 flex flex-wrap gap-1 px-2">
                  {Object.entries(m.re).map(([e, who]) => (
                    <button
                      key={e}
                      onClick={() => react(m, e)}
                      className={`press flex h-7 items-center gap-1 rounded-full px-2 text-[13px] ring-2 ring-g-bg ${who.includes(me) ? "bg-g-tint-blue font-semibold text-g-blue" : "bg-g-fill"}`}
                    >
                      <span>{e}</span>
                      {who.length > 1 && (
                        <span className="tabular-nums">{who.length}</span>
                      )}
                    </button>
                  ))}
                </span>
              )}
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

      {/* Held message: reactions above it, actions below, the rest dimmed (as in messengers). */}
      {menu && (
        <div
          className="animate-fade fixed inset-0 z-[98] bg-black/35 backdrop-blur-[6px]"
          onClick={() => setMenu(null)}
        >
          <div
            className={`absolute flex w-[calc(100%-32px)] max-w-[448px] flex-col gap-2 ${menu.m.by === me ? "right-4 items-end" : "left-4 items-start"}`}
            style={{
              top: Math.min(
                Math.max(menu.top - 64, 70),
                (typeof window !== "undefined" ? window.innerHeight : 800) -
                  300,
              ),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="animate-rise flex gap-1 rounded-full bg-g-bg p-1.5 shadow-xl">
              {REACTIONS.map((e) => (
                <button
                  key={e}
                  aria-label={e}
                  onClick={() => {
                    react(menu.m, e);
                    setMenu(null);
                  }}
                  className={`press grid size-11 place-items-center rounded-full text-[24px] transition-transform hover:scale-110 ${menu.m.re?.[e]?.includes(me) ? "bg-g-tint-blue" : ""}`}
                >
                  {e}
                </button>
              ))}
            </div>
            <span
              className={`max-w-[84%] rounded-[20px] px-4 py-2.5 text-[15px] leading-snug ${menu.m.by === me ? "blue-grad rounded-br-[8px]" : "rounded-bl-[8px] bg-g-bg"}`}
            >
              {menu.m.text}
            </span>
            <div className="animate-rise w-56 overflow-hidden rounded-[18px] bg-g-bg shadow-xl">
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(menu.m.text);
                  haptic("light");
                  setMenu(null);
                }}
                className="press flex h-12 w-full items-center justify-between px-4 text-[15px]"
              >
                {tr("Copy")} <Copy size={17} className="text-g-muted" />
              </button>
              {menu.m.by === me && (
                <button
                  onClick={() => {
                    haptic("light");
                    chatStore.set(
                      chatStore.get().filter((x) => x.id !== menu.m.id),
                    );
                    setMenu(null);
                  }}
                  className="press flex h-12 w-full items-center justify-between border-t border-g-line px-4 text-[15px] text-[#ef4444]"
                >
                  {tr("Delete")} <Trash2 size={17} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {card && other && <PersonCard p={other} onClose={() => setCard(false)} />}
    </div>
  );
}
