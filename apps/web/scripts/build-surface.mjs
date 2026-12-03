#!/usr/bin/env node
/*
 * Builds one surface as its own static site (ADR-022): apps/web/dist/<surface>.
 *
 *   node apps/web/scripts/build-surface.mjs crew
 *
 * Each Cloudflare Pages project runs this with its surface name and serves
 * dist/<surface>. The site holds only that surface's pages plus the shared
 * assets, its own manifest (the name and icon it installs with on a phone) and
 * a redirect from "/" to its home page. Links to other surfaces point to their
 * own sites (src/lib/surfaces.ts); set NEXT_PUBLIC_DOMAIN once the domain is bought.
 */
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");

const SURFACES = JSON.parse(readFileSync(join(WEB, "src/lib/surfaces.json"), "utf8"));

const surface = process.argv[2];
const spec = SURFACES[surface];
if (!spec) {
  console.error(`usage: build-surface.mjs <${Object.keys(SURFACES).join("|")}>`);
  process.exit(1);
}

execFileSync("pnpm", ["exec", "next", "build"], {
  cwd: WEB,
  stdio: "inherit",
  env: { ...process.env, STATIC_EXPORT: "1", NEXT_PUBLIC_SPLIT: "1", NEXT_PUBLIC_SURFACE: surface },
});

const out = join(WEB, "out");
const dist = join(WEB, "dist", surface);
rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

// Shared: the code, the photos, the icons. The pages: only this surface's.
for (const name of ["_next", "dishes", "hero", "staff", "icons", "favicon.ico", "404.html"]) {
  if (existsSync(join(out, name))) cpSync(join(out, name), join(dist, name), { recursive: true });
}
for (const page of spec.pages) {
  if (existsSync(join(out, `${page}.html`))) cpSync(join(out, `${page}.html`), join(dist, `${page}.html`));
  if (existsSync(join(out, page))) cpSync(join(out, page), join(dist, page), { recursive: true });
}
// Route payloads Next prefetches for client navigation (<page>.txt) travel with their page.
for (const f of readdirSync(out)) {
  if (f.endsWith(".txt") && spec.pages.includes(f.replace(/\..*$/, ""))) cpSync(join(out, f), join(dist, f));
}

if (spec.home) {
  writeFileSync(join(dist, "_redirects"), `/ /${spec.home} 302\n`);
  writeFileSync(
    join(dist, "manifest.webmanifest"),
    JSON.stringify(
      {
        name: spec.name,
        short_name: spec.name,
        id: `/${spec.home}`,
        start_url: `/${spec.home}`,
        scope: "/",
        display: "standalone",
        orientation: surface === "kitchen" ? "any" : "portrait",
        background_color: "#ffffff",
        theme_color: "#ffffff",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      null,
      2,
    ),
  );
}
// Hashed build files never change; pages always revalidate so an update shows up at once.
writeFileSync(
  join(dist, "_headers"),
  `/_next/static/*\n  Cache-Control: public, max-age=31536000, immutable\n/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n`,
);
console.log(`${surface}: site written to ${dist}`);
