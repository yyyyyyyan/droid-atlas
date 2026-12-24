/**
 * What an app adds to a phone, in the app's words: the abilities of
 * `schema/abilities.ts`, their answers as the build publishes them, the
 * sentence a list opens with while one is in force, and what a row says the
 * package declares.
 *
 * An answer nobody could give stays apart from "no": the filters match a yes
 * alone, and `abilityNote` says how many apps a list leaves out for want of
 * an answer.
 */

import { ABILITIES, SHARED_TYPES, type AbilityId, type Answer, type PlaceId, type ShareAbility } from "../../../schema/abilities.ts";
import type { AppAbilities, PackageRead, PackagesPart } from "../../../schema/parts.ts";
import { androidName } from "../lib/format.ts";
import type { Query, Vocabulary } from "./filters.ts";
import type { Entry } from "./model.ts";

export { ABILITIES, type AbilityId };

/** What a place is called over its choices. Each choice reads on its own, since a finger covers the heading. */
export const PLACE_LABELS: Readonly<Record<PlaceId, string>> = {
  "quick-settings": "In the quick settings",
  "home-screen": "On the home screen",
  "share-sheet": "When you share",
  typing: "When you type",
  automation: "Automation",
  "tv-and-car": "On a TV or in a car",
  permissions: "Permissions",
};

interface Words {
  /** After "apps that": a verb in the plural first, "never" before it where the ability is one of leaving something alone. */
  phrase: string;
  /** Under the place's name in the filter panel. */
  choice: string;
  /** What a package declares, in the word a person knows first; Android's own where it is the one they will meet elsewhere. */
  declares: string;
}

const WORDS: Readonly<Record<AbilityId, Words>> = {
  tile: { phrase: "put a switch in the quick settings", choice: "A switch", declares: "switch (tile)" },
  widget: { phrase: "put a widget on the home screen", choice: "A widget", declares: "widget" },
  shortcuts: { phrase: "show shortcuts when you hold their icon", choice: "Shortcuts when you hold its icon", declares: "icon shortcuts" },
  home: { phrase: "can be your home screen", choice: "Replaces the home screen", declares: "a home screen" },
  wallpaper: { phrase: "have a live wallpaper", choice: "A live wallpaper", declares: "a live wallpaper" },
  photo: { phrase: "accept a photo you share", choice: "Accepts photos", declares: "photo sharing" },
  text: { phrase: "accept text you share", choice: "Accepts text", declares: "text sharing" },
  video: { phrase: "accept a video you share", choice: "Accepts videos", declares: "video sharing" },
  sound: { phrase: "accept a sound file you share", choice: "Accepts sound files", declares: "sound sharing" },
  document: { phrase: "accept a PDF you share", choice: "Accepts PDFs", declares: "PDF sharing" },
  keyboard: { phrase: "can be your keyboard", choice: "Its own keyboard", declares: "a keyboard" },
  selection: { phrase: "act on text you select", choice: "Acts on text you select", declares: "an action for selected text" },
  passwords: { phrase: "fill in your passwords", choice: "Fills in your passwords", declares: "an autofill service" },
  tasker: { phrase: "work with Tasker", choice: "Works with Tasker", declares: "Tasker" },
  tv: { phrase: "show up on a TV", choice: "TV", declares: "a TV app" },
  car: { phrase: "show up in Android Auto", choice: "Android Auto", declares: "Android Auto" },
  "no-internet": { phrase: "never ask for the internet", choice: "No internet", declares: "no internet permission" },
  "no-location": { phrase: "never ask for your location", choice: "No location", declares: "no location permission" },
  "no-camera": { phrase: "never ask for the camera", choice: "No camera", declares: "no camera permission" },
  "no-microphone": { phrase: "never ask for the microphone", choice: "No microphone", declares: "no microphone permission" },
  "no-contacts": { phrase: "never ask for your contacts", choice: "No contacts", declares: "no contacts permission" },
  "no-permissions": { phrase: "ask for no permission at all", choice: "No permissions", declares: "no permissions" },
};

/** The phrase after "1 app that": "never asks for the camera", "shows shortcuts when you hold its icon". */
function singular(phrase: string): string {
  return phrase
    .replace(/^(never )?(\w+)/, (_, never: string | undefined, verb: string) => `${never ?? ""}${verb === "have" ? "has" : verb === "can" ? verb : `${verb}s`}`)
    .replace("their", "its");
}

export function isAbility(key: string): key is AbilityId {
  return Object.hasOwn(WORDS, key);
}

export function choiceLabel(id: AbilityId): string {
  return WORDS[id].choice;
}

/** One app's ability as a line of its own: "Puts a widget on the home screen". */
export function abilityLabel(id: AbilityId): string {
  const text = singular(WORDS[id].phrase);
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readRead(value: unknown): PackageRead | undefined {
  if (!isRecord(value) || (value.from !== "fdroid" && value.from !== "github") || typeof value.on !== "string") return undefined;
  const number = (key: "tiles" | "widgets" | "permissions"): object => (typeof value[key] === "number" ? { [key]: value[key] } : {});
  const types = isRecord(value.types) ? Object.fromEntries(Object.entries(value.types).filter(([, type]) => typeof type === "string")) : {};
  return {
    version: typeof value.version === "string" ? value.version : null,
    from: value.from,
    on: value.on,
    ...number("tiles"),
    ...number("widgets"),
    ...number("permissions"),
    types,
    tasker: (Array.isArray(value.tasker) ? value.tasker.filter((role) => typeof role === "string") : []) as NonNullable<PackageRead["tasker"]>,
  };
}

/**
 * The part as the build wrote it, with what is not in the expected form left
 * out: an ability of a newer build, an app's entry, or, when nothing of it
 * can be read, the part (null).
 */
export function readPackages(value: unknown): PackagesPart["apps"] | null {
  if (!isRecord(value) || !isRecord(value.apps)) return null;
  const ids = (list: unknown): AbilityId[] => (Array.isArray(list) ? list.filter((id) => typeof id === "string" && isAbility(id)) : []);
  const apps: PackagesPart["apps"] = {};
  for (const [id, entry] of Object.entries(value.apps)) {
    if (!isRecord(entry) || !Array.isArray(entry.yes) || !Array.isArray(entry.unknown)) continue;
    const read = readRead(entry.read);
    const until = isRecord(entry.until) ? Object.fromEntries(Object.entries(entry.until).filter(([, level]) => typeof level === "number")) : null;
    apps[id] = { yes: ids(entry.yes), unknown: ids(entry.unknown), ...(until ? { until } : {}), ...(read ? { read } : {}) };
  }
  return apps;
}

/** Whether an entry has an ability. What the indexes state of the internet stands on its own, with or without the part. */
export function answerOf(entry: { app: Entry["app"]; can: AppAbilities | null }, id: AbilityId): Answer {
  const stated = id === "no-internet" ? entry.app.facets.noInternet : null;
  if (stated !== null) return stated ? "yes" : "no";
  if (!entry.can || entry.can.unknown.includes(id)) return "unknown";
  return entry.can.yes.includes(id) ? "yes" : "no";
}

/** A stretch of the sentence: words, or with `key` a choice, whose control takes that filter away. */
export interface SentencePart {
  text: string;
  key?: string;
}

/** Joins parts as a list in running text: "a, b and c". */
function listed(parts: readonly SentencePart[], last: string): SentencePart[] {
  return parts.flatMap((part, at) => (at === 0 ? [part] : [{ text: at === parts.length - 1 ? ` ${last} ` : ", " }, part]));
}

/** More places than this read better as chips. */
const MOST_PLACES = 3;

/**
 * "23 apps in Media that accept a photo you share and never ask for the
 * internet": what a list holds while an ability is in force. Null when none
 * is. An ability the page itself stands for is said too, without a control.
 * The first part is the count.
 */
export function sentenceFor(vocabulary: Vocabulary, query: Query, count: number, implied: readonly string[] = []): SentencePart[] | null {
  const abilities = query.filters.filter((key) => vocabulary.def(key)?.ability);
  if (abilities.length === 0) return null;
  const phrase = (id: string): string => (isAbility(id) ? (count === 1 ? singular(WORDS[id].phrase) : WORDS[id].phrase) : id);
  const places = query.filters.filter((key) => vocabulary.def(key)?.choice === "place");
  const text = query.text.trim();
  return [
    { text: count === 0 ? "No apps" : `${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"}` },
    ...(places.length > 0 && places.length <= MOST_PLACES ? [{ text: " in " }, ...listed(places.map((key) => ({ text: vocabulary.def(key)?.label ?? key, key })), "or")] : []),
    ...(text ? [{ text: ` matching “${text}”` }] : []),
    { text: " that " },
    ...listed([...abilities.map((key) => ({ text: phrase(key), key })), ...implied.filter((key) => vocabulary.def(key)?.ability).map((key) => ({ text: phrase(key) }))], "and"),
  ];
}

const TASKER_WORDS = { action: "actions", condition: "conditions", event: "events" };

/** "up to Android 11", for a permission the package still asks for on earlier versions; null for any other. */
export function untilWords(entry: Entry, id: AbilityId): string | null {
  const level = entry.can?.until?.[id];
  return level === undefined ? null : `up to ${androidName(level)}`;
}

/** What the package declares behind one ability, with the numbers and types the reading kept. */
export function declaredWords(entry: Entry, id: AbilityId): string {
  const words = WORDS[id].declares;
  const until = untilWords(entry, id);
  if (until) return `${words.slice(3)} ${until}`;
  const read = entry.can?.read;
  if (id === "tile" || id === "widget") {
    const count = (id === "tile" ? read?.tiles : read?.widgets) ?? 1;
    return count === 1 ? `1 ${words}` : `${count.toLocaleString("en")} ${words.replace(/(switch)|(tile|widget)/g, (word) => (word === "switch" ? "switches" : `${word}s`))}`;
  }
  if (id === "tasker") {
    const kinds = Object.entries(TASKER_WORDS).filter(([kind]) => read?.tasker?.some((role) => role.startsWith(kind))).map(([, plural]) => plural);
    return kinds.length > 0 ? `${words} ${kinds.join(", ").replace(/, (\w+)$/, " and $1")}` : words;
  }
  const type = Object.hasOwn(SHARED_TYPES, id) ? read?.types?.[id as ShareAbility] : undefined;
  return type === "*/*" ? "sharing of any file" : type ? `${words} (${type})` : words;
}

/** A version name long enough to push the facts off a row is cut. */
const VERSION_SHOWN = 12;

/**
 * "4.1.0 declares 9 switches (tiles), no internet permission": what a row
 * says for the abilities in force. The version is the one the words are
 * true of, so where an index answers for a version other than the one read,
 * each is said. Null when the entry has none of them.
 */
export function proofFor(entry: Entry, ids: readonly AbilityId[]): string | null {
  const byVersion = new Map<string, Set<string>>();
  for (const id of ids) {
    if (answerOf(entry, id) !== "yes") continue;
    const version = (id.startsWith("no-") && entry.app.index[0] ? entry.app.index[0].version : entry.can?.read?.version) ?? "This version";
    byVersion.set(version, (byVersion.get(version) ?? new Set()).add(declaredWords(entry, id)));
  }
  const said = [...byVersion].map(([version, words]) => `${version.length > VERSION_SHOWN ? `${version.slice(0, VERSION_SHOWN - 1)}…` : version} declares ${[...words].join(", ")}`);
  return said.join(" · ") || null;
}
