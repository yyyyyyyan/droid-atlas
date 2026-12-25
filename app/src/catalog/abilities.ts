/**
 * What an app adds to a phone, in the app's words: the abilities of
 * `schema/abilities.ts`, their answers as the build publishes them, the
 * sentence a list opens with while one is in force, what a row says for it in
 * a person's words, and what the details say in Android's.
 *
 * An answer nobody could give stays apart from "no": the filters match a yes
 * alone, and `abilityNote` says how many apps a list leaves out for want of
 * an answer.
 */

import { ABILITIES, SHARED_TYPES, type AbilityId, type Answer, type PlaceId, type ShareAbility } from "../../../schema/abilities.ts";
import type { AppAbilities, PackageRead, PackagesPart } from "../../../schema/parts.ts";
import { androidName, fold } from "../lib/format.ts";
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
  /** How the words begin that an app made for this has in its name, summary or category. */
  about?: string;
  /** On a row, where it differs from `choice`. */
  row?: string;
  /** On a row with less room. */
  brief?: string;
}

const WORDS: Readonly<Record<AbilityId, Words>> = {
  tile: { phrase: "put a switch in the quick settings", choice: "A switch", declares: "switch (tile)", about: "quick settings|tile|toggle" },
  widget: { phrase: "put a widget on the home screen", choice: "A widget", declares: "widget", about: "widget" },
  shortcuts: { phrase: "show shortcuts when you hold their icon", choice: "Shortcuts when you hold its icon", declares: "icon shortcuts", about: "shortcut" },
  home: { phrase: "can be your home screen", choice: "Replaces the home screen", declares: "a home screen", about: "launcher|home screen" },
  wallpaper: { phrase: "have a live wallpaper", choice: "A live wallpaper", declares: "a live wallpaper", about: "wallpaper" },
  photo: { phrase: "accept a photo you share", choice: "Accepts photos", declares: "photo sharing", about: "photo|image|picture|galler|exif" },
  text: { phrase: "accept text you share", choice: "Accepts text", declares: "text sharing", about: "text|note|translat|writ" },
  video: { phrase: "accept a video you share", choice: "Accepts videos", declares: "video sharing", about: "video|movie" },
  sound: { phrase: "accept a sound file you share", choice: "Accepts sound files", declares: "sound sharing", about: "audio|sound|music|podcast|voice" },
  document: { phrase: "accept a PDF you share", choice: "Accepts PDFs", declares: "PDF sharing", about: "pdf|document|e-?book" },
  keyboard: { phrase: "can be your keyboard", choice: "Its own keyboard", declares: "a keyboard", about: "keyboard|input method" },
  selection: { phrase: "act on text you select", choice: "Acts on text you select", declares: "an action for selected text", about: "translat|dictionar|select" },
  passwords: { phrase: "fill in your passwords", choice: "Fills in your passwords", declares: "an autofill service", about: "password|autofill" },
  tasker: { phrase: "work with Tasker", choice: "Works with Tasker", declares: "Tasker", about: "tasker|automat" },
  tv: { phrase: "show up on a TV", choice: "TV", declares: "a TV app", about: "tv(?![a-z])|television" },
  car: { phrase: "show up in Android Auto", choice: "Android Auto", declares: "Android Auto", about: "android auto|cars?(?![a-z])" },
  "no-internet": { phrase: "never ask for the internet", choice: "No internet", declares: "no internet permission", row: "No internet permission", brief: "No internet" },
  "no-location": { phrase: "never ask for your location", choice: "No location", declares: "no location permission", row: "No location permission", brief: "No location" },
  "no-camera": { phrase: "never ask for the camera", choice: "No camera", declares: "no camera permission", row: "No camera permission", brief: "No camera" },
  "no-microphone": { phrase: "never ask for the microphone", choice: "No microphone", declares: "no microphone permission", row: "No microphone permission", brief: "No microphone" },
  "no-contacts": { phrase: "never ask for your contacts", choice: "No contacts", declares: "no contacts permission", row: "No contacts permission", brief: "No contacts" },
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

/** The question the choices answer, in the words that stand over them and lead to them. */
export const QUESTION = "What should the app do?";

/** What a list of the apps with one ability holds: "Apps that put a widget on the home screen". */
export function abilityTitle(id: AbilityId): string {
  return `Apps that ${WORDS[id].phrase}`;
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

/** Whether an entry has an ability, as the part says; for an entry it says nothing of, what the indexes state of the internet. */
export function answerOf(entry: { app: Entry["app"]; can: AppAbilities | null }, id: AbilityId): Answer {
  const { can } = entry;
  if (!can) {
    const stated = id === "no-internet" ? entry.app.facets.noInternet : null;
    return stated === null ? "unknown" : stated ? "yes" : "no";
  }
  return can.yes.includes(id) ? "yes" : can.unknown.includes(id) ? "unknown" : "no";
}

/**
 * The index whose list of permissions the app quotes for an entry: the first
 * that lists it, and none where the package's own list was read, which is
 * then the one quoted (`AppAbilities.until`).
 */
export function quotedIndex(entry: Entry): Entry["app"]["index"][number] | null {
  return entry.can?.read?.permissions === undefined ? entry.app.index[0] ?? null : null;
}

/** Said of `count` permissions when none of them is asked of the phone: the app names them under its own package id. */
export function ownPermissions(entry: Entry, count: number): string | null {
  if (count === 0 || answerOf(entry, "no-permissions") !== "yes") return null;
  return count === 1 ? "The app’s own" : "All the app’s own";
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
 * is. An ability the page itself stands for (`implied`) is a choice like the
 * others. The first part is the count.
 */
export function sentenceFor(vocabulary: Vocabulary, query: Query, count: number, implied: readonly string[] = []): SentencePart[] | null {
  if (!query.filters.some((key) => vocabulary.def(key)?.ability)) return null;
  const abilities = ABILITIES.map(({ id }) => id).filter((id) => query.filters.includes(id) || implied.includes(id));
  const phrase = (id: AbilityId): string => (count === 1 ? singular(WORDS[id].phrase) : WORDS[id].phrase);
  const places = query.filters.filter((key) => vocabulary.def(key)?.choice === "place");
  const text = query.text.trim();
  return [
    { text: count === 0 ? "No apps" : `${count.toLocaleString("en")} ${count === 1 ? "app" : "apps"}` },
    ...(places.length > 0 && places.length <= MOST_PLACES ? [{ text: " in " }, ...listed(places.map((key) => ({ text: vocabulary.def(key)?.label ?? key, key })), "or")] : []),
    ...(text ? [{ text: ` matching “${text}”` }] : []),
    { text: " that " },
    ...listed(abilities.map((key) => ({ text: phrase(key), key })), "and"),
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
  if (id === "no-permissions" && (read?.permissions ?? quotedIndex(entry)?.permissionCount ?? 0) > 0) return `${words} but the app’s own`;
  if (id === "tile" || id === "widget") {
    const count = (id === "tile" ? read?.tiles : read?.widgets) ?? 1;
    return count === 1 ? `1 ${words}` : `${count.toLocaleString("en")} ${words.replace(/(switch)|(tile|widget)/g, (word) => (word === "switch" ? "switches" : `${word}s`))}`;
  }
  if (id === "tasker") {
    const kinds = taskerKinds(entry);
    return kinds ? `${words} ${kinds}` : words;
  }
  const type = Object.hasOwn(SHARED_TYPES, id) ? read?.types?.[id as ShareAbility] : undefined;
  return type === "*/*" ? "sharing of any file" : type ? `${words} (${type})` : words;
}

/** What a row says for one choice, and the same said shorter. */
export interface RowWords {
  text: string;
  brief: string;
}

/** The kinds of thing a package does with Tasker: "actions and conditions"; null when the reading names none. */
function taskerKinds(entry: Entry): string | null {
  const kinds = Object.entries(TASKER_WORDS).filter(([kind]) => entry.can?.read?.tasker?.some((role) => role.startsWith(kind))).map(([, words]) => words);
  return kinds.length > 0 ? kinds.join(", ").replace(/, (\w+)$/, " and $1") : null;
}

/** What is particular to this app about one choice; null when it is only what the sentence over the list says of every app. */
function rowWord(entry: Entry, id: AbilityId): RowWords | null {
  const { row, choice, brief } = WORDS[id];
  const text = row ?? choice;
  const read = entry.can?.read;
  const until = untilWords(entry, id);
  if (until) {
    const asks = (words: string): string => `${words.replace(/^No (.)/, (_, first: string) => first.toUpperCase())} ${until}`;
    return { text: asks(text), brief: asks(brief ?? text) };
  }
  if (id === "tile" || id === "widget") {
    const count = (id === "tile" ? read?.tiles : read?.widgets) ?? 1;
    const words = `${count.toLocaleString("en")} ${id === "tile" ? "switches" : "widgets"}`;
    return count > 1 ? { text: words, brief: words } : null;
  }
  if (id === "no-permissions" && (read?.permissions ?? quotedIndex(entry)?.permissionCount ?? 0) > 0) return { text: `${text} but its own`, brief: text };
  if (id === "tasker") {
    const kinds = taskerKinds(entry);
    return kinds ? { text: `${text}: ${kinds}`, brief: text } : null;
  }
  if (Object.hasOwn(SHARED_TYPES, id) && read?.types?.[id as ShareAbility] === "*/*") return { text: "Accepts any file", brief: "Any file" };
  return null;
}

const ABOUT = new Map(ABILITIES.flatMap(({ id }) => (WORDS[id].about ? [[id, new RegExp(`(?<![a-z])(?:${WORDS[id].about})`)] as const] : [])));

/** Whether some app can be made for one of the abilities, by the words it goes by. Leaving something alone is no such thing. */
export function canBeAbout(ids: readonly AbilityId[]): boolean {
  return ids.some((id) => ABOUT.has(id));
}

/** How many of the abilities an app is made for, by its name, its summary and its category: a gallery is for photos, an app for passwords that also reads a picture is not. */
export function aboutCount(entry: Entry, ids: readonly AbilityId[]): number {
  const text = `${entry.foldedName} ${fold(entry.app.summary?.value ?? "")} ${fold(entry.category?.name ?? "")}`;
  return ids.filter((id) => ABOUT.get(id)?.test(text)).length;
}

/** "Accepts any file", "9 switches": what is particular to this app for each ability in force, once each. Whose word it is stands over the list, and the version and Android's words in the details. */
export function rowWords(entry: Entry, ids: readonly AbilityId[]): RowWords[] {
  const words = ids.filter((id) => answerOf(entry, id) === "yes").flatMap((id) => rowWord(entry, id) ?? []);
  return words.filter(({ text }, at) => words.findIndex((other) => other.text === text) === at);
}
