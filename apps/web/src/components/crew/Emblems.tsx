"use client";

import { Lock, type LucideIcon } from "lucide-react";
import { useId } from "react";

/*
 * Premium emblems for badges and quests, drawn in SVG so they stay crisp at any
 * size (docs/07 §113). A badge is a struck medal: a rounded hexagon in polished
 * metal (several light and dark bands, like a real bevel), a deep enamel field
 * with a fine guilloché pattern, and the icon raised out of the metal (a dark
 * cut below, a bright edge above). Higher tiers add a laurel wreath, then a
 * ribbon and sparkles. A quest is a coin with a milled edge on a folded ribbon.
 * Locked items keep their shape in plain steel with a small lock.
 */

export type Tier = "bronze" | "silver" | "gold" | "sapphire" | "diamond";

type Metal = {
  /** Polished bands from the top-left light to the bottom-right shadow. */
  band: [string, string, string, string, string];
  /** The enamel field: centre and edge. */
  field: [string, string];
  /** The raised icon: light face and shadow. */
  face: [string, string];
  glow: string;
};

const METAL: Record<Tier, Metal> = {
  bronze: { band: ["#ffe1c4", "#d89566", "#8c4a22", "#e9ad7e", "#5e2e12"], field: ["#8a4a24", "#3f1e0c"], face: ["#ffe6cf", "#e0a274"], glow: "rgba(217,138,82,0.40)" },
  silver: { band: ["#ffffff", "#cfd5df", "#7f8898", "#e8ecf2", "#555d6c"], field: ["#5b6474", "#262b35"], face: ["#ffffff", "#c9d1dd"], glow: "rgba(200,212,232,0.45)" },
  gold: { band: ["#fff6cc", "#f4c447", "#a8650a", "#ffd970", "#6e3d04"], field: ["#a8650c", "#4a2a03"], face: ["#fff8d8", "#ffcf4d"], glow: "rgba(255,196,60,0.55)" },
  sapphire: { band: ["#eaf2ff", "#8fb0ff", "#2a3db8", "#b9ceff", "#141d6e"], field: ["#2747e0", "#0c1352"], face: ["#ffffff", "#bcd0ff"], glow: "rgba(70,120,255,0.55)" },
  diamond: { band: ["#ffffff", "#c9f2ff", "#4a8cff", "#e6fbff", "#1f3fae"], field: ["#3a7dff", "#0f2370"], face: ["#ffffff", "#d8f6ff"], glow: "rgba(130,220,255,0.60)" },
};
const STEEL: Metal = { band: ["#f2f4f7", "#c6ccd5", "#8d95a3", "#dde1e7", "#6b7380"], field: ["#9aa2af", "#6b7380"], face: ["#f4f6f9", "#d6dbe2"], glow: "rgba(0,0,0,0)" };
const RANK: Record<Tier, number> = { bronze: 0, silver: 1, gold: 2, sapphire: 3, diamond: 4 };

/** A regular polygon with rounded corners as an SVG path. */
function roundedPoly(n: number, r: number, round: number, cx = 60, cy = 60, rot = -90) {
  const pts = Array.from({ length: n }, (_, k) => {
    const a = ((rot + (360 / n) * k) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  });
  let d = "";
  pts.forEach((p, k) => {
    const prev = pts[(k - 1 + n) % n]!;
    const next = pts[(k + 1) % n]!;
    const t = (a: readonly [number, number], b: readonly [number, number]) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return [a[0] + ((b[0] - a[0]) * round) / len, a[1] + ((b[1] - a[1]) * round) / len] as const;
    };
    const s = t(p, prev);
    const e = t(p, next);
    d += `${k ? "L" : "M"}${s[0].toFixed(2)} ${s[1].toFixed(2)}Q${p[0].toFixed(2)} ${p[1].toFixed(2)} ${e[0].toFixed(2)} ${e[1].toFixed(2)}`;
  });
  return `${d}Z`;
}

function Sparkle({ x, y, s }: { x: number; y: number; s: number }) {
  const c = s * 0.16;
  return <path d={`M${x} ${y - s}C${x + c} ${y - c} ${x + c} ${y - c} ${x + s} ${y}C${x + c} ${y + c} ${x + c} ${y + c} ${x} ${y + s}C${x - c} ${y + c} ${x - c} ${y + c} ${x - s} ${y}C${x - c} ${y - c} ${x - c} ${y - c} ${x} ${y - s}Z`} fill="#fff" />;
}

/** Shared gradients for one emblem: metal bands, enamel, raised face, glow, shine. */
function Defs({ id, m }: { id: string; m: Metal }) {
  return (
    <defs>
      <linearGradient id={`m${id}`} x1="0.1" y1="0" x2="0.9" y2="1">
        <stop offset="0" stopColor={m.band[0]} />
        <stop offset="0.28" stopColor={m.band[1]} />
        <stop offset="0.52" stopColor={m.band[2]} />
        <stop offset="0.7" stopColor={m.band[3]} />
        <stop offset="1" stopColor={m.band[4]} />
      </linearGradient>
      <linearGradient id={`b${id}`} x1="0.9" y1="1" x2="0.1" y2="0">
        <stop offset="0" stopColor={m.band[0]} />
        <stop offset="0.45" stopColor={m.band[2]} />
        <stop offset="1" stopColor={m.band[4]} />
      </linearGradient>
      <radialGradient id={`e${id}`} cx="0.42" cy="0.36" r="0.75">
        <stop offset="0" stopColor={m.field[0]} />
        <stop offset="1" stopColor={m.field[1]} />
      </radialGradient>
      <linearGradient id={`c${id}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={m.face[0]} />
        <stop offset="1" stopColor={m.face[1]} />
      </linearGradient>
      <radialGradient id={`h${id}`} cx="0.5" cy="0.5" r="0.5">
        <stop offset="0" stopColor={m.glow} />
        <stop offset="1" stopColor="rgba(0,0,0,0)" />
      </radialGradient>
      <linearGradient id={`s${id}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0.3" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.45" stopColor="#fff" stopOpacity="0.38" />
        <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
      </linearGradient>
      <filter id={`d${id}`} x="-20%" y="-20%" width="140%" height="150%">
        <feGaussianBlur stdDeviation="2.4" />
      </filter>
    </defs>
  );
}

/** The icon struck into the metal: a dark cut under it, a bright raised face on top. */
function Raised({ Icon, id, cx, cy, s }: { Icon: LucideIcon; id: string; cx: number; cy: number; s: number }) {
  return (
    <>
      <Icon x={cx - s / 2} y={cy - s / 2 + 1.6} width={s} height={s} color="#000" opacity={0.35} strokeWidth={2.6} />
      <Icon x={cx - s / 2} y={cy - s / 2} width={s} height={s} color={`url(#c${id})`} strokeWidth={2.4} />
    </>
  );
}

/** Fine concentric rings in the enamel, like guilloché on a struck medal. */
function Guilloche({ cx, cy, from, to }: { cx: number; cy: number; from: number; to: number }) {
  const rings = [];
  for (let r = from; r <= to; r += 3) rings.push(<circle key={r} cx={cx} cy={cy} r={r} fill="none" stroke="#fff" strokeOpacity="0.07" strokeWidth="0.8" />);
  return <>{rings}</>;
}

/** A laurel branch climbing one side of the medal from the bottom (mirrored for the other side). */
function Laurel({ id, side }: { id: string; side: 1 | -1 }) {
  const R = 50;
  const leaves = Array.from({ length: 8 }, (_, k) => {
    const deg = 108 + k * 15; // from just left of the bottom up to the upper left
    const t = (deg * Math.PI) / 180;
    const rr = R + (k % 2 ? 3.5 : -1.5);
    const x0 = 60 + rr * Math.cos(t);
    const y = 62 + rr * Math.sin(t);
    const x = side === -1 ? x0 : 120 - x0;
    const rot = side === -1 ? deg + 180 - 24 : -(deg + 180 - 24);
    return <ellipse key={k} cx={x} cy={y} rx="3.6" ry="8" transform={`rotate(${rot} ${x} ${y})`} fill={`url(#m${id})`} stroke="#000" strokeOpacity="0.2" strokeWidth="0.6" />;
  });
  const a0 = (106 * Math.PI) / 180;
  const a1 = (220 * Math.PI) / 180;
  const sx = 60 + R * Math.cos(a0);
  const ex = 60 + R * Math.cos(a1);
  const stem = side === -1 ? `M${sx} ${62 + R * Math.sin(a0)} A${R} ${R} 0 0 1 ${ex} ${62 + R * Math.sin(a1)}` : `M${120 - sx} ${62 + R * Math.sin(a0)} A${R} ${R} 0 0 0 ${120 - ex} ${62 + R * Math.sin(a1)}`;
  return (
    <g>
      <path d={stem} fill="none" stroke={`url(#b${id})`} strokeWidth="1.6" strokeLinecap="round" />
      {leaves}
    </g>
  );
}

export function BadgeEmblem({ tier, icon: Icon, earned, size = 120 }: { tier: Tier; icon: LucideIcon; earned: boolean; size?: number }) {
  const id = useId().replace(/:/g, "");
  const m = earned ? METAL[tier] : STEEL;
  const r = RANK[tier];
  const outer = roundedPoly(6, 46, 9);
  const bevel = roundedPoly(6, 41, 8);
  const field = roundedPoly(6, 35, 7);
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size, opacity: earned ? 1 : 0.7 }}>
      <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden>
        <Defs id={id} m={m} />
        {earned && r >= 2 && <circle cx="60" cy="60" r="60" fill={`url(#h${id})`} />}
        {/* Soft shadow under the medal. */}
        <ellipse cx="60" cy="104" rx="30" ry="5" fill="#000" opacity="0.22" filter={`url(#d${id})`} />
        {r >= 2 && (
          <>
            <Laurel id={id} side={1} />
            <Laurel id={id} side={-1} />
          </>
        )}
        {r >= 3 && (
          <g>
            <path d="M34 90 L22 100 L30 102 L26 110 L44 98 Z" fill={`url(#e${id})`} />
            <path d="M86 90 L98 100 L90 102 L94 110 L76 98 Z" fill={`url(#e${id})`} />
            <path d="M36 86 Q60 98 84 86 L86 98 Q60 110 34 98 Z" fill={`url(#m${id})`} stroke="#000" strokeOpacity="0.15" strokeWidth="0.6" />
          </g>
        )}
        <path d={outer} fill={`url(#m${id})`} />
        <path d={bevel} fill={`url(#b${id})`} />
        <path d={field} fill={`url(#e${id})`} />
        <Guilloche cx={60} cy={60} from={8} to={32} />
        {/* A bright rim along the top edges of the field and a shadow along the bottom. */}
        <path d={field} fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="1" transform="translate(0 -0.6)" />
        <path d={outer} fill={`url(#s${id})`} />
        <Raised Icon={Icon} id={id} cx={60} cy={60} s={30} />
        {earned && r >= 3 && (
          <>
            <Sparkle x={20} y={30} s={5} />
            <Sparkle x={101} y={24} s={4} />
            <Sparkle x={106} y={74} s={3} />
          </>
        )}
      </svg>
      {!earned && (
        <span className="absolute right-[13%] bottom-[12%] grid place-items-center rounded-full bg-[#0b0b0f] text-white ring-2 ring-white [[data-scheme=dark]_&]:ring-[#1c1d22]" style={{ width: size * 0.24, height: size * 0.24 }}>
          <Lock size={size * 0.12} strokeWidth={2.4} />
        </span>
      )}
    </span>
  );
}

export type MedalState = "available" | "active" | "done";
const COIN: Record<MedalState, { m: Metal; ribbon: [string, string] }> = {
  available: { m: STEEL, ribbon: ["#a7afbc", "#6b7380"] },
  active: { m: METAL.sapphire, ribbon: ["#4b74ff", "#1a2a9e"] },
  done: { m: METAL.gold, ribbon: ["#ffcf4d", "#b56a06"] },
};

/** A quest as a coin with a milled edge on a folded ribbon: steel on the board, sapphire in progress, gold when done. */
export function QuestMedal({ state, icon: Icon, size = 120 }: { state: MedalState; icon: LucideIcon; size?: number }) {
  const id = useId().replace(/:/g, "");
  const { m, ribbon } = COIN[state];
  const teeth = Array.from({ length: 48 }, (_, k) => {
    const a = (k / 48) * Math.PI * 2;
    return <line key={k} x1={60 + 37 * Math.cos(a)} y1={52 + 37 * Math.sin(a)} x2={60 + 41 * Math.cos(a)} y2={52 + 41 * Math.sin(a)} stroke="#000" strokeOpacity="0.16" strokeWidth="1.2" />;
  });
  return (
    <svg viewBox="0 0 120 120" width={size} height={size} aria-hidden>
      <Defs id={id} m={m} />
      <linearGradient id={`r${id}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor={ribbon[0]} />
        <stop offset="1" stopColor={ribbon[1]} />
      </linearGradient>
      {state === "done" && <circle cx="60" cy="54" r="60" fill={`url(#h${id})`} />}
      <ellipse cx="60" cy="108" rx="26" ry="4.5" fill="#000" opacity="0.2" filter={`url(#d${id})`} />
      {/* Folded ribbon tails. */}
      <path d="M44 80 L34 114 L45 108.5 L52 117 L59 86 Z" fill={`url(#r${id})`} />
      <path d="M76 80 L86 114 L75 108.5 L68 117 L61 86 Z" fill={`url(#r${id})`} />
      <path d="M44 80 L50 82 L45 108.5 L34 114 Z" fill="#000" opacity="0.14" />
      <circle cx="60" cy="52" r="42" fill={`url(#m${id})`} />
      {teeth}
      <circle cx="60" cy="52" r="36" fill={`url(#b${id})`} />
      <circle cx="60" cy="52" r="31" fill={`url(#e${id})`} />
      <Guilloche cx={60} cy={52} from={6} to={29} />
      <circle cx="60" cy="51.4" r="31" fill="none" stroke="#fff" strokeOpacity="0.28" strokeWidth="1" />
      <circle cx="60" cy="52" r="42" fill={`url(#s${id})`} />
      <Raised Icon={Icon} id={id} cx={60} cy={52} s={28} />
      {state === "done" && (
        <>
          <Sparkle x={18} y={22} s={5} />
          <Sparkle x={103} y={28} s={4} />
        </>
      )}
    </svg>
  );
}
