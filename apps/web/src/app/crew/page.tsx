import { getMenu } from "@yanyin/seed";
import type { Metadata } from "next";
import { CrewSite } from "@/components/crew/CrewSite";
import { demoCrew } from "@/lib/demo-crew";
import { demoFloor } from "@/lib/demo-floor";

export const metadata: Metadata = { title: "Staff" };

export default function CrewPage() {
  const menu = getMenu("samarkand-danang")!;
  return <CrewSite menu={menu} data={demoCrew(menu)} floor={demoFloor(menu)} />;
}
