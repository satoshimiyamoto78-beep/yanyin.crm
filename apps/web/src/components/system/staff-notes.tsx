"use client";

import { AtSign, Banknote, CheckCheck, ClipboardCheck, FileClock, Megaphone, MessageCircle, QrCode, XCircle } from "lucide-react";
import type { IslandNotice } from "@/components/guest/motion";
import type { StaffNote } from "@/lib/staff-sync";

type Tr = (en: string, v?: Record<string, string | number>) => string;
type Who = { id: string; handle?: string | null; name?: string };

/** A notification from the database as the island and the inbox show it (ADR-046). */
export function noteNotice(n: StaffNote, team: Who[], tr: Tr): IslandNotice {
  const p = team.find((x) => x.id === n.actor);
  const who = p?.handle ? `@${p.handle}` : (p?.name ?? tr("the team"));
  const text = typeof n.meta.text === "string" ? n.meta.text : undefined;
  const ask = (k: unknown) =>
    tr(k === "advance" ? "Advance" : k === "vacation" ? "Vacation" : k === "sick" ? "Sick leave" : k === "swap" ? "Shift swap" : "Day off");
  const i = (I: typeof AtSign) => <I size={16} strokeWidth={2.3} />;
  switch (n.kind) {
    case "mention":
      return { title: tr("{who} mentioned you", { who }), text, tone: "blue", icon: i(AtSign) };
    case "dm":
      return { title: tr("Message from {who}", { who }), text, tone: "blue", icon: i(MessageCircle) };
    case "task":
      return { title: tr("New task from {who}", { who }), text, tone: "blue", icon: i(ClipboardCheck) };
    case "task_done":
      return { title: tr("{who} did the task", { who }), text, tone: "green", icon: i(CheckCheck) };
    case "request":
      return { title: tr("New request from {who}", { who }), text: ask(n.meta.kind), tone: "blue", icon: i(Banknote) };
    case "request_ok":
      return { title: tr("Your request is approved"), text: ask(n.meta.kind), tone: "green", icon: i(CheckCheck) };
    case "request_no":
      return { title: tr("Your request is declined"), text: ask(n.meta.kind), tone: "orange", icon: i(XCircle) };
    case "doc_due":
      return {
        title: tr("A document runs out on {date}", { date: String(n.meta.expires ?? "") }),
        text: String(n.meta.kind ?? ""),
        tone: "orange",
        icon: i(FileClock),
      };
    case "guest_confirm":
      return {
        title: tr("Table {n} ordered from the QR", { n: String(n.meta.table ?? "") }),
        text: tr("Check the guest is at the table and confirm the order"),
        tone: "orange",
        icon: i(QrCode),
      };
    default:
      return { title: tr("News from {who}", { who }), text, tone: "blue", icon: i(Megaphone) };
  }
}
