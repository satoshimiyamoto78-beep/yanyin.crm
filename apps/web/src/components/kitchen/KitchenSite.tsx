"use client";

import type { Menu } from "@yanyin/domain";
import { DeviceGate } from "@/components/auth/DeviceGate";
import { StationApp } from "./StationApp";

/** The station screen: the demo in demo builds; on the working site only a tablet paired from hq (ADR-037). */
export function KitchenSite({ menu }: { menu: Menu }) {
  return (
    <DeviceGate kind="station" menu={menu} demo={<StationApp menu={menu} />}>
      {() => <StationApp menu={menu} />}
    </DeviceGate>
  );
}
