/**
 * What the drawn phone shows (`ui/Phone.tsx`): for each place where an
 * ability shows, the choices with their counts, and the apps of the list as
 * it stands that show there. The list and the counts are the ones the lists
 * and the filter panel use (`runQuery`, `countOptions`).
 */

import type { PlaceId } from "../../../schema/abilities.ts";
import { ABILITIES, answerOf, choiceLabel, type AbilityId } from "./abilities.ts";
import { countOptions, runQuery, type Query, type Vocabulary } from "./filters.ts";
import type { Entry } from "./model.ts";

/** The places as they lie on the phone, from the top edge down, then what stands beside it. */
const ON_THE_PHONE: readonly PlaceId[] = ["quick-settings", "automation", "home-screen", "permissions", "share-sheet", "typing", "tv-and-car"];

export interface PhoneChoice {
  id: AbilityId;
  label: string;
  /** Apps the list would hold with this choice added; for a choice in force, the apps it holds. */
  count: number;
  /** None is known to have it, and of some app of the list nobody can say: 0 would be a no nobody gave. */
  unknown: boolean;
  on: boolean;
}

export interface PhonePlace {
  id: PlaceId;
  choices: readonly PhoneChoice[];
  /** The choices of this place that are in force. */
  on: readonly AbilityId[];
  /** Apps of the list with at least one ability of this place. */
  count: number;
  /** As for a choice: none is known to show here, and of some app of the list nobody can say. */
  unknown: boolean;
  /** Those apps: with an icon before without, then the most starred, then by name. */
  apps: readonly Entry[];
}

function firstToShow(a: Entry, b: Entry): number {
  return Number(b.app.icon !== null) - Number(a.app.icon !== null) || (b.stars ?? -1) - (a.stars ?? -1) || a.nameRank - b.nameRank;
}

/** The apps among `apps` that have one ability, in the order given. */
export function having(vocabulary: Vocabulary, apps: readonly Entry[], id: AbilityId): Entry[] {
  const def = vocabulary.def(id);
  return def ? apps.filter(def.test) : [];
}

/** `having` for one list of apps, gone through once for each ability asked for. */
export function holder(vocabulary: Vocabulary, apps: readonly Entry[]): (id: AbilityId) => Entry[] {
  const found = new Map<AbilityId, Entry[]>();
  return (id) => {
    const known = found.get(id) ?? having(vocabulary, apps, id);
    found.set(id, known);
    return known;
  };
}

export function phonePlaces(vocabulary: Vocabulary, scope: readonly Entry[], query: Query): PhonePlace[] {
  const counts = countOptions(vocabulary, scope, query, ABILITIES.map(({ id }) => id));
  const listed = runQuery(vocabulary, scope, query).sort(firstToShow);
  return ON_THE_PHONE.map((id) => {
    const choices = ABILITIES.filter((ability) => ability.place === id)
      .map((ability) => {
        const count = counts.get(ability.id) ?? 0;
        const unknown = count === 0 && listed.some((entry) => answerOf(entry, ability.id) === "unknown");
        return { id: ability.id, label: choiceLabel(ability.id), count, unknown, on: query.filters.includes(ability.id) };
      });
    const defs = choices.flatMap((choice) => vocabulary.def(choice.id) ?? []);
    const apps = listed.filter((entry) => defs.some((def) => def.test(entry)));
    return { id, choices, on: choices.filter((choice) => choice.on).map((choice) => choice.id), count: apps.length, unknown: apps.length === 0 && choices.some((choice) => choice.unknown), apps };
  });
}

/** Where a closed place shows apps, and how many it has room for. */
export interface Shelf {
  id: string;
  apps: readonly Entry[];
  room: number;
}

/**
 * The apps each shelf shows. An app stands on one shelf as long as the others
 * have apps left, and the shelf with the fewest to choose from chooses first;
 * a shelf that runs out shows some that stand elsewhere too.
 */
export function shownOnce(shelves: readonly Shelf[]): Map<string, Entry[]> {
  const taken = new Set<Entry>();
  const shown = new Map<string, Entry[]>();
  for (const { id, apps, room } of [...shelves].sort((a, b) => a.apps.length - b.apps.length)) {
    const own = apps.filter((entry) => !taken.has(entry)).slice(0, room);
    const again = apps.filter((entry) => taken.has(entry)).slice(0, room - own.length);
    for (const entry of own) taken.add(entry);
    shown.set(id, [...own, ...again]);
  }
  return shown;
}
