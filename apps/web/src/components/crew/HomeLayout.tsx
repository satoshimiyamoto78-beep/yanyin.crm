import { useBlockLayout } from "@/components/system/BlockLayout";


/** Blocks of the waiter's home screen below the header. Order and visibility are the waiter's choice. */
export type HomeBlock = "shift" | "tasks" | "checklist" | "tips" | "streak" | "goal" | "quests" | "board" | "badges" | "week";

export const HOME_BLOCKS: Record<HomeBlock, { label: string; hint: string }> = {
  shift: { label: "Shift time", hint: "Open and close the shift by its checklist" },
  checklist: { label: "Shift checklist", hint: "Opening, during the shift, closing" },
  tasks: { label: "My tasks", hint: "What the admin asked you to do" },
  tips: { label: "Yan suggests", hint: "Tips, the quest of the week, peak hours" },
  streak: { label: "Streak", hint: "Days on time in a row" },
  goal: { label: "Team goal", hint: "This week's shared target" },
  quests: { label: "Your quests", hint: "Quests in progress" },
  board: { label: "Quest board", hint: "Quests you can take" },
  badges: { label: "Badges", hint: "What you have earned" },
  week: { label: "This week", hint: "Team leaderboard" },
};

export const HOME_IDS = Object.keys(HOME_BLOCKS) as HomeBlock[];

/** The quick buttons under the header: which ones, in which order (this phone). Tips and bookings start hidden. */
export type StripTile = "tables" | "scan" | "chat" | "break" | "sales" | "level" | "tips" | "bookings";
export const STRIP_TILES: Record<StripTile, { label: string; hint: string; on: boolean }> = {
  tables: { label: "Tables", hint: "Busy tables and who wants the bill", on: true },
  scan: { label: "Scan", hint: "A table QR or a guest's club card", on: true },
  chat: { label: "Chat", hint: "The shift chat and direct messages", on: true },
  break: { label: "Break", hint: "Tables see you are back in 10 minutes", on: true },
  sales: { label: "Sales today", hint: "Your takings this shift", on: true },
  level: { label: "Level", hint: "XP to the next level", on: true },
  tips: { label: "Tips this shift", hint: "What you have earned in tips today", on: false },
  bookings: { label: "Bookings", hint: "Today's bookings and the next one", on: false },
};
export const STRIP_IDS = Object.keys(STRIP_TILES) as StripTile[];

export function useStripLayout() {
  return useBlockLayout<StripTile>("yanyin:crew-strip", STRIP_IDS, STRIP_IDS.filter((id) => !STRIP_TILES[id].on));
}
