/*
 * Where each surface lives (ADR-022). One codebase, one build, five sites:
 *
 *   menu     guests, from the table QR       /m/<venue>
 *   crew     waiters, cooks on a phone       /crew, /join, /login
 *   kitchen  the wall tablet                 /kitchen, /login
 *   hq       owner and managers              /hq, /start, /login
 *   core     the platform owner              /core, /login
 *
 * In the demo (one folder of flat .html files) every link stays relative.
 * In the split build (NEXT_PUBLIC_SPLIT=1) a link to another surface goes to
 * that surface's own site: https://<surface>.<domain> once NEXT_PUBLIC_DOMAIN is
 * set, otherwise the free Cloudflare Workers addresses
 * https://yanyin-<surface>.<account>.workers.dev (NEXT_PUBLIC_WORKERS_HOST overrides the account part).
 */

import pages from "./surfaces.json";

export type Surface = "menu" | "crew" | "kitchen" | "hq" | "core";

/** The page each surface opens on and the pages it serves; the build script reads the same file. */
export const SURFACE_PAGES: Record<Surface, { home: string; pages: string[]; name: string }> = pages;

const split = process.env.NEXT_PUBLIC_SPLIT === "1";
const domain = process.env.NEXT_PUBLIC_DOMAIN;
/** The surface this build serves; links to its own pages stay relative. */
const self = process.env.NEXT_PUBLIC_SURFACE as Surface | undefined;

/** The Cloudflare account's workers.dev subdomain, where the sites live until the domain is bought. */
const workersHost = process.env.NEXT_PUBLIC_WORKERS_HOST ?? "satoshi-miyamoto78.workers.dev";

export function surfaceOrigin(s: Surface): string {
  return domain ? `https://${s}.${domain}` : `https://yanyin-${s}.${workersHost}`;
}

/** Which surface owns a page, from the viewer's side (login and join exist on several). */
function owner(page: string): Surface {
  if (self && SURFACE_PAGES[self].pages.includes(page)) return self;
  if (page === "start") return "hq";
  if (page === "join" || page === "login") return "crew";
  return page as Surface;
}

/**
 * A link to a staff page: go("hq", "?as=owner"), go("login").
 * Demo: "hq.html?as=owner". Split: "https://hq.yanyin.app/hq?as=owner" (or relative when it is this site).
 */
export function go(page: "crew" | "kitchen" | "hq" | "core" | "login" | "join" | "start", query = ""): string {
  if (!split) return `${page}.html${query}`;
  const s = owner(page);
  return s === self ? `/${page}${query}` : `${surfaceOrigin(s)}/${page}${query}`;
}

/** The guest menu of a venue. Demo: the flat page named after the venue ("samarkand.html"). */
export function menuHref(slug: string, query = ""): string {
  if (!split) return `${slug.replace(/-danang$/, "")}.html${query}`;
  const path = `/m/${slug}${query}`;
  return self === "menu" ? path : `${surfaceOrigin("menu")}${path}`;
}
