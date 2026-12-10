"use client";

import { ChefHat, Copy, Share2, Smartphone, Tablet } from "lucide-react";
import { useEffect, useState } from "react";
import { haptic } from "@/lib/haptics";
import { ago } from "@/lib/console-live";
import { forgetDeviceDb, listDevices, pairDevice, setDeviceStations, type DbDevice } from "@/lib/live-ops";
import { peerState } from "@/lib/pulse";
import { surfaceOrigin } from "@/lib/surfaces";
import { BrandQr, Group, Row } from "@/components/system/Kit";
import { useTr } from "@/components/crew/prefs";
import { Page } from "./SettingsMore";

/*
 * Settings → Devices on a live venue (ADR-037). The owner pairs a waiter's
 * phone or a station tablet: the database makes a secret token, the page
 * shows the link and its QR. Opened on the device, the link connects it to
 * this venue; nothing else is needed. Unpairing stops the device at once.
 */

type Kind = "floor" | "station";

export function DevicesLive({ onClose, notify }: { onClose: () => void; notify: (t: string) => void }) {
  const tr = useTr();
  const [list, setList] = useState<DbDevice[] | null>(null);
  const [link, setLink] = useState<{ kind: Kind; name: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = () => void listDevices().then(setList);
  useEffect(() => {
    let alive = true;
    const read = () => void listDevices().then((r) => alive && setList(r));
    read();
    // The page shows who is on the line right now (ADR-039): read again every 15 s.
    const every = setInterval(read, 15_000);
    return () => {
      alive = false;
      clearInterval(every);
    };
  }, []);
  const status = (d: DbDevice) => {
    if (!d.pulseAt) return d.lastSeenAt ? tr("Seen {t}", { t: tr(ago(d.lastSeenAt)) }) : tr("Not opened yet");
    const now = Date.parse(d.now);
    const s = peerState(d, now);
    if (s === "online") return <span className="font-semibold text-[#16a34a]">{tr("On the line")}</span>;
    if (s === "asleep") return tr("Asleep · seen {t}", { t: tr(ago(d.pulseAt)) });
    const min = Math.max(1, Math.round((now - Date.parse(d.pulseAt)) / 60_000));
    return <span className="font-semibold text-[#c2410c]">{tr("No connection for {n} min", { n: min })}</span>;
  };

  const add = async (kind: Kind) => {
    if (busy) return;
    setBusy(true);
    const n = (list ?? []).filter((d) => d.kind === kind).length + 1;
    const name = kind === "floor" ? `${tr("Waiter phone")} ${n}` : `${tr("Station tablet")} ${n}`;
    try {
      const token = await pairDevice(name, kind);
      const url = `${surfaceOrigin(kind === "floor" ? "crew" : "kitchen")}/${kind === "floor" ? "crew" : "kitchen"}?d=${token}`;
      setLink({ kind, name, url });
      haptic("success");
      reload();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      notify(tr("Link copied"));
    } catch {
      notify(url);
    }
  };
  const share = async (url: string, name: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ title: name, url });
        return;
      } catch {
        /* closed: copy instead */
      }
    }
    void copy(url);
  };

  return (
    <Page label={tr("Devices")} onClose={onClose} onDone={onClose} done={tr("Done")}>
      <p className="px-1 text-[14px] leading-snug text-g-muted">
        {tr("A waiter's phone or a kitchen tablet works only after you pair it here. Open the link on that device, or scan the QR with it.")}
      </p>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        {(
          [
            ["floor", Smartphone, tr("Waiter phone")],
            ["station", ChefHat, tr("Station tablet")],
          ] as const
        ).map(([kind, Icon, label]) => (
          <button
            key={kind}
            type="button"
            disabled={busy}
            onClick={() => void add(kind)}
            className="press flex flex-col items-start gap-3 rounded-[24px] bg-g-fill p-4 text-left disabled:opacity-50"
          >
            <span className="grid size-10 place-items-center rounded-full bg-g-blue text-white">
              <Icon size={19} strokeWidth={2.2} />
            </span>
            <span className="text-[15px] leading-tight font-semibold">+ {label}</span>
          </button>
        ))}
      </div>

      {link && (
        <div className="card animate-rise mt-3 rounded-[26px] p-4">
          <p className="text-[16px] font-semibold">{link.name}</p>
          <p className="mt-0.5 text-[13px] text-g-muted">
            {link.kind === "floor" ? tr("Send this link to the waiter, or let them scan the QR") : tr("Open this link on the tablet, or scan the QR with it")}
          </p>
          <div className="mt-3 flex justify-center rounded-[20px] bg-[#fff] p-3">
            <BrandQr value={link.url} size={196} label={tr("Pairing QR code")} />
          </div>
          <p className="mt-3 rounded-[14px] bg-g-fill px-3 py-2 font-mono text-[11.5px] leading-snug break-all text-g-muted">{link.url}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => void copy(link.url)} className="press flex h-11 items-center justify-center gap-2 rounded-full bg-g-fill text-[14px] font-semibold">
              <Copy size={16} /> {tr("Copy")}
            </button>
            <button type="button" onClick={() => void share(link.url, link.name)} className="press flex h-11 items-center justify-center gap-2 rounded-full bg-g-blue text-[14px] font-semibold text-white">
              <Share2 size={16} /> {tr("Send")}
            </button>
          </div>
          <p className="mt-2.5 text-[12px] leading-snug text-g-muted">{tr("The link is a key to this venue: send it only to your staff. You can unpair the device below at any time.")}</p>
        </div>
      )}

      <Group title={tr("Paired")}>
        {list === null ? (
          <p className="px-4 py-3 text-[14px] text-g-muted">{tr("Loading…")}</p>
        ) : list.length ? (
          list.map((d) => (
            <Row
              key={d.id}
              icon={d.kind === "floor" ? Smartphone : Tablet}
              title={d.name}
              sub={
                d.kind === "station" ? (
                  <span className="grid gap-1.5">
                    <span>{status(d)}</span>
                    <StationPick
                      value={d.stations ?? []}
                      onChange={(v) =>
                        void setDeviceStations(d.id, v)
                          .then(() => (haptic("light"), reload()))
                          .catch((e: Error) => notify(e.message))
                      }
                    />
                  </span>
                ) : (
                  status(d)
                )
              }
              right={
                <button
                  type="button"
                  onClick={() =>
                    void forgetDeviceDb(d.id)
                      .then(() => {
                        haptic("light");
                        notify(tr("Device unpaired"));
                        reload();
                      })
                      .catch((e: Error) => notify(e.message))
                  }
                  className="press h-9 rounded-full bg-g-card px-3.5 text-[13px] font-semibold text-[#e5484d]"
                >
                  {tr("Unpair")}
                </button>
              }
            />
          ))
        ) : (
          <p className="px-4 py-3 text-[14px] text-g-muted">{tr("No devices yet")}</p>
        )}
      </Group>
    </Page>
  );
}

/** Which stations a kitchen tablet shows: none picked means every station (ADR-049). */
function StationPick({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const tr = useTr();
  const all = value.length === 0;
  const chip = (on: boolean) => `press h-7 rounded-full px-2.5 text-[12px] font-semibold ${on ? "bg-g-blue text-white" : "bg-g-card text-g-muted"}`;
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <button type="button" className={chip(all)} onClick={() => onChange([])}>
        {tr("Every station")}
      </button>
      {(
        [
          ["hot", "Hot"],
          ["cold", "Cold"],
          ["bar", "Bar"],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          type="button"
          className={chip(value.includes(k))}
          onClick={() => onChange(value.includes(k) ? value.filter((x) => x !== k) : [...value, k])}
        >
          {tr(label)}
        </button>
      ))}
    </span>
  );
}
