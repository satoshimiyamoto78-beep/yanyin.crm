import { createStore } from "./store";

/*
 * yanyin.club (docs/07 §97): the guest's points across visits. A paid bill
 * earns 5% back in points (1 point = 1,000 ₫); points pay up to half of a
 * later bill. The guest keeps them with a phone number, no app and no card.
 */
export type Club = { phone: string; points: number; visits: number; history: { at: string; points: number; note: string }[] };
export const clubStore = createStore<Club>("yanyin:club", {
  phone: "",
  points: 0,
  visits: 0,
  history: [],
});
export const CLUB_RATE = 0.05;
export const pointsFor = (total: number) => Math.floor((total * CLUB_RATE) / 1000);
