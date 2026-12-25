/**
 * The saved apps as a file Obtainium imports ("Obtainium import"): one entry
 * per app with its package id, the address to track, an author and a name.
 * Nothing the reader wrote or chose is in it.
 *
 * Obtainium fills in the defaults for every setting an entry leaves out, and
 * two keys cannot be left out. Without `additionalSettings` an entry may fail
 * the whole import. Without `overrideSource`, even as null, an IzzyOnDroid
 * address is taken for an F-Droid repository's.
 */

import type { Entry } from "../catalog/model.ts";
import { importSource, isValidPackage, listingSource, type ImportSource } from "../links.ts";
import type { SavedView } from "./saved.ts";

/** Why an app is not in the file. */
export type LeftOut = "guide" | "source" | "id" | "twin" | "gone";

export interface ObtainiumExport {
  /** How many apps the file holds. */
  count: number;
  text: string;
  left: { why: LeftOut; name: string; /** Null for an app the catalog no longer has. */ entry: Entry | null }[];
}

/**
 * What the file may say of an app. An import replaces what Obtainium holds
 * under the same id, so the releases on GitHub go only with the id a reading
 * of one states, and not where they may be of another app. Otherwise a
 * confirmed listing goes, which names its id; without one the id stays null.
 */
function certainSource({ app, sharesRepo, can }: Entry): ImportSource | null {
  const source = importSource(app, sharesRepo);
  if (!source || source.pkg !== null) return source;
  const released = can?.read?.package;
  return !sharesRepo && isValidPackage(released) ? { ...source, pkg: released } : listingSource(app) ?? source;
}

export function obtainiumExport({ entries, missing }: Pick<SavedView, "entries" | "missing">): ObtainiumExport {
  const apps = new Map<string, object>();
  const left: ObtainiumExport["left"] = [];
  for (const entry of entries) {
    const { app } = entry;
    const source = certainSource(entry);
    const id = source?.pkg;
    /* Obtainium keeps one app per package id: a second entry would replace the first. */
    const why = entry.resource ? "guide" : !source ? "source" : !id ? "id" : apps.has(id) ? "twin" : null;
    if (why) left.push({ why, name: app.name, entry });
    else if (source && id) apps.set(id, { id, url: source.url, author: source.author, name: app.name, additionalSettings: "{}", overrideSource: null });
  }
  for (const item of missing) left.push({ why: "gone", name: item.packages[0] ?? item.id, entry: null });
  return { count: apps.size, text: `${JSON.stringify({ schemaVersion: 2, apps: [...apps.values()] }, null, 2)}\n`, left };
}
