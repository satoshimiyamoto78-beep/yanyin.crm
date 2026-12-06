"use client";

import { useState } from "react";
import type { Menu } from "@yanyin/domain";
import { DeviceGate } from "@/components/auth/DeviceGate";
import { liveCrew, type DeviceLive } from "@/lib/device-live";
import type { CrewData } from "@/lib/demo-crew";
import { demoFloor, type FloorData } from "@/lib/demo-floor";
import { CrewApp } from "./CrewApp";

/**
 * The waiter app: the demo in demo builds; on the working site (ADR-037)
 * the venue this phone is paired with, for the person who picked themselves.
 */
export function CrewSite({ menu, data, floor }: { menu: Menu; data: CrewData; floor: FloorData }) {
  return (
    <DeviceGate kind="floor" menu={menu} demo={<CrewApp data={data} floor={floor} menu={menu} />}>
      {(d, me) => <LiveCrew key={me} menu={menu} d={d} me={me} />}
    </DeviceGate>
  );
}

function LiveCrew({ menu, d, me }: { menu: Menu; d: DeviceLive; me: string }) {
  // The floor is read once: after that the phone keeps it in step itself (lib/live-floor.ts),
  // so a table the waiter just seated is not reset by the next read.
  const [floor] = useState(() => demoFloor(menu));
  return <CrewApp data={liveCrew(menu, d, me)} floor={floor} menu={menu} />;
}
