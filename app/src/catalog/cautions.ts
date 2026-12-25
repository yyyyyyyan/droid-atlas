/**
 * Every caution an entry's details state, for the page that is read without
 * the app (`build/entry-pages.ts`). It is taken from the functions the
 * details themselves are drawn from, by the tone they give each statement, so
 * a caution added there is on the page too.
 */

import { ownValue } from "../../../schema/join.ts";
import { factsFor, privilegeWarning, sheetChips, TAG_LABELS, type Tone } from "./facts.ts";
import { originName, type Entry, type Model } from "./model.ts";
import type { ListingTag } from "./schema.ts";

export interface Cautions {
  /** The labels under the name. */
  badges: { text: string; tone: Tone }[];
  /** The sentence on a closed-source app with privileged access. */
  warning: string | null;
  /** The facts behind them and any further one, each with who states it. */
  lines: { label: string; value: string; sources: string[] }[];
}

/** What a list's tag is a statement about, in the details' words. */
const TAG_FACTS: Readonly<Record<Exclude<ListingTag, "recommended">, string>> = {
  paid: "Price",
  iap: "Price",
  trial: "Price",
  ads: "Ads",
  root: "Root",
  "source-available": "Code",
  "closed-source": "Code",
  archived: "Status",
};

const isCaution = ({ tone }: { tone: Tone }): boolean => tone === "caution" || tone === "alert";

export function cautionsFor(model: Model, entry: Entry): Cautions {
  /* A link's details show neither labels nor facts, only what its lists say. */
  const chips = entry.resource ? [] : sheetChips(entry).filter(isCaution);
  const warning = entry.resource ? null : privilegeWarning(entry);
  /* Whether a list placed the app at Shizuku or its package asks for it is not a caution alone, but what the warning rests on. */
  const behind = (key: string): boolean => key === "shizuku" && warning !== null && warning.includes("Shizuku");
  const stated = entry.resource ? [] : factsFor(model, entry).flatMap((fact) => fact.lines.filter((line) => isCaution(line) || behind(fact.key)).map((line) => ({ label: fact.label, value: line.value, sources: line.sources })));
  const tags = [...new Set(entry.app.listings.flatMap((listing) => listing.tags))].filter((tag) => tag !== "recommended").map((tag) => ({
    label: ownValue(TAG_FACTS, tag) ?? tag,
    value: ownValue(TAG_LABELS, tag) ?? tag,
    sources: [...new Set(entry.app.listings.filter((listing) => listing.tags.includes(tag)).map((listing) => originName(model, listing.source)))],
  }));
  /* A list's "Uses root" is the details' "Uses root access". */
  const missing = (words: readonly string[]): typeof tags => tags.filter((tag) => !words.some((said) => said.startsWith(tag.value)));
  const values = stated.map((line) => line.value);
  return {
    badges: [...chips, ...missing([...chips.map((chip) => chip.text), ...values]).map(({ value }) => ({ text: value, tone: "caution" as const }))],
    warning,
    lines: [...stated, ...missing(values)],
  };
}
