/**
 * A part of the app that no first view needs. Its code and its styles are
 * files of their own, asked for once the page is idle after the first view,
 * so that opening it later waits for nothing; an address that opens it asks
 * for it at once, beside the catalog. The service worker stores these files
 * with the rest of the shell. Only a page a worker does not serve can find
 * one gone, when the site was replaced in the seconds before it was asked for.
 */

import { signal, type ReadonlySignal } from "@preact/signals";

export interface Later<T> {
  readonly part: ReadonlySignal<T | null>;
  /** The last try to load it failed. */
  readonly failed: ReadonlySignal<boolean>;
  /** Asks for the part, unless it is here or on its way. Never rejects. */
  bring(): Promise<void>;
}

const parts: Later<unknown>[] = [];

export function later<T>(load: () => Promise<T>): Later<T> {
  const part = signal<T | null>(null);
  const failed = signal(false);
  let coming: Promise<void> | null = null;
  const made: Later<T> = {
    part,
    failed,
    bring() {
      coming ??= load().then((loaded) => {
        failed.value = false;
        part.value = loaded;
      }, () => {
        coming = null;
        failed.value = true;
      });
      return coming;
    },
  };
  parts.push(made);
  return made;
}

/** Asks for every part that is not here yet. */
export function bringParts(): void {
  for (const part of parts) void part.bring();
}
