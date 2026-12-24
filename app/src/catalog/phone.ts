/**
 * What the drawn phone shows (`ui/Phone.tsx`): for each place where an
 * ability shows, the choices with their counts, and the apps of the list as
 * it stands that show there. The list and the counts are the ones the lists
 * and the filter panel use (`runQuery`, `countOptions`).
 */

import type { PlaceId } from "../../../schema/abilities.ts";
import { ABILITIES, choiceLabel, type AbilityId } from "./abilities.ts";
import { countOptions, runQuery, type Query, type Vocabulary } from "./filters.ts";
import type { Entry } from "./model.ts";

/** The places as they lie on the phone, from the top edge down, then what stands beside it. */
const ON_THE_PHONE: readonly PlaceId[] = ["quick-settings", "automation", "home-screen", "permissions", "share-sheet", "typing", "tv-and-car"];

export interface PhoneChoice {
  id: AbilityId;
  label: string;
  /** Apps the list would hold with this choice added; for a choice in force, the apps it holds. */
  count: number;
  on: boolean;
}

export interface PhonePlace {
  id: PlaceId;
  choices: readonly PhoneChoice[];
  /** The choices of this place that are in force. */
  on: readonly AbilityId[];
  /** Apps of the list with at least one ability of this place. */
  count: number;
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

export function phonePlaces(vocabulary: Vocabulary, scope: readonly Entry[], query: Query): PhonePlace[] {
  const counts = countOptions(vocabulary, scope, query, ABILITIES.map(({ id }) => id));
  const listed = runQuery(vocabulary, scope, query).sort(firstToShow);
  return ON_THE_PHONE.map((id) => {
    const choices = ABILITIES.filter((ability) => ability.place === id)
      .map((ability) => ({ id: ability.id, label: choiceLabel(ability.id), count: counts.get(ability.id) ?? 0, on: query.filters.includes(ability.id) }));
    const defs = choices.flatMap((choice) => vocabulary.def(choice.id) ?? []);
    const apps = listed.filter((entry) => defs.some((def) => def.test(entry)));
    return { id, choices, on: choices.filter((choice) => choice.on).map((choice) => choice.id), count: apps.length, apps };
  });
}
