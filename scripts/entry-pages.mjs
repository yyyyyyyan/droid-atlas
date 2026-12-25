#!/usr/bin/env node
/**
 * Writes the entry pages of a built site in place: a page for every app,
 * category, region and ability and for the drawn phone, the preview cards, `sitemap.xml`, `robots.txt` and
 * `404.html` (`app/build/entry-pages.ts`).
 *
 *   node scripts/entry-pages.mjs --site <built site> [--site-url https://…/] [--card-store <directory>]
 *
 * Without `--site-url`, or with an empty one, the pages have relative links
 * only: no canonical address, no preview picture, no sitemap. A card store
 * keeps the pictures between runs, so only a changed card is drawn again.
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { writeEntryPages } from "../app/build/entry-pages.ts";

/** What was written, in one line. */
export function describeEntryPages({ pages, pageBytes, cards, cardBytes, reused, skipped, milliseconds }) {
  const kB = (bytes) => `${Math.round(bytes / 1000)} kB`;
  const left = skipped.length ? `; no page for ${skipped.join(", ")}` : "";
  return `entry pages: ${pages} pages, ${kB(pageBytes)}; ${cards} cards, ${kB(cardBytes)}, ${reused} pictures kept from before; ${(milliseconds / 1000).toFixed(1)} s${left}`;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { site: { type: "string" }, "site-url": { type: "string" }, "card-store": { type: "string" } } });
  if (!values.site) {
    process.stderr.write("usage: entry-pages.mjs --site <built site> [--site-url <https://…/>] [--card-store <dir>]\n");
    process.exit(2);
  }
  try {
    process.stderr.write(`${describeEntryPages(await writeEntryPages(resolve(values.site), values["site-url"] || null, values["card-store"] || null))}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
