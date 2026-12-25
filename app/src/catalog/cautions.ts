/**
 * Every caution an entry's details state, for the page that is read without
 * the app (`build/entry-pages.ts`). It is taken from the functions the
 * details themselves are drawn from, by the tone they give each statement, so
 * a caution added there is on the page too.
 */

import { ownValue } from "../../../schema/join.ts";
import { factsFor, privilegeWarning, sheetChips, TAG_LABELS, type Tone } from "./facts.ts";
import type { Entry, Model } from "./model.ts";

export interface Cautions {
  /** The labels under the name. */
  badges: { text: string; tone: Tone }[];
  /** The sentence on a closed-source app with privileged access. */
  warning: string | null;
  /** What the labels do not say yet, each with who states it. */
  lines: { label: string; value: string; sources: string[] }[];
}

const isCaution = ({ tone }: { tone: Tone }): boolean => tone === "caution" || tone === "alert";

export function cautionsFor(model: Model, entry: Entry): Cautions {
  /* A link's details show neither labels nor facts, only what its lists say. */
  const chips = entry.resource ? [] : sheetChips(entry).filter(isCaution);
  const stated = entry.resource ? [] : factsFor(model, entry).flatMap((fact) => fact.lines.filter(isCaution).map((line) => ({ label: fact.label, value: line.value, sources: line.sources })));
  const said = [...chips.map((chip) => chip.text), ...stated.map((line) => line.value)];
  const tags = [...new Set(entry.app.listings.flatMap((listing) => listing.tags))].filter((tag) => tag !== "recommended").map((tag) => ownValue(TAG_LABELS, tag) ?? tag)
    /* A list's "Uses root" is the details' "Uses root access". */
    .filter((label) => !said.some((words) => words.startsWith(label)));
  return {
    badges: [...chips, ...tags.map((text) => ({ text, tone: "caution" as const }))],
    warning: entry.resource ? null : privilegeWarning(entry),
    lines: stated.filter((line) => !chips.some((chip) => chip.text === line.value || chip.text === line.label)),
  };
}
