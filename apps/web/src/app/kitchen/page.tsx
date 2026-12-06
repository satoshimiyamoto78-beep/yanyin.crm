import { getMenu } from "@yanyin/seed";
import type { Metadata } from "next";
import { KitchenSite } from "@/components/kitchen/KitchenSite";

export const metadata: Metadata = { title: "Kitchen & bar" };

export default function KitchenPage() {
  return <KitchenSite menu={getMenu("samarkand-danang")!} />;
}
