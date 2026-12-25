/**
 * What an app adds to a phone, as its package declares it: one table of
 * abilities, by the place on the phone where each shows, and the rule that
 * answers each from a package reading.
 *
 * Pure: no Node or browser API. The pipeline answers with these rules when it
 * builds a catalog; the app reads the answers and uses the ids and places.
 *
 * An answer is "yes", "no" or "unknown", and unknown is never shown as no:
 * - A package nobody read, or read before the reader knew a fact, is unknown.
 * - A component the manifest disables is unknown, because the app may enable
 *   it while it runs. So is one whose flag was not read.
 * - So is everything of a package whose application is itself disabled.
 * - What another app has to start (a share target, a text action, a Tasker
 *   plug-in) counts only when it is not declared `exported="false"`.
 * - A tile, a live wallpaper, a keyboard and an autofill service count only
 *   when they require the permission that lets the system alone bind them;
 *   Android passes over any other.
 * - "Never asks for" is yes only when every list of permissions there is, the
 *   package's own and each index's, says so. A permission asked for on any
 *   Android version is asked for.
 */
import type { Declared, DeclaredComponent, PackageReading, RequestedPermission, TaskerRole } from "./package-reading.ts";

/** Where on a phone an ability shows, in the order the app lists them. */
export const PLACES = ["quick-settings", "home-screen", "share-sheet", "typing", "automation", "tv-and-car", "permissions"] as const;
export type PlaceId = (typeof PLACES)[number];

/** Every ability, by place, in the order the app lists them. The ids are filter tokens in addresses and pins, so they do not change. */
export const ABILITIES = [
  { id: "tile", place: "quick-settings" },
  { id: "widget", place: "home-screen" },
  { id: "shortcuts", place: "home-screen" },
  { id: "home", place: "home-screen" },
  { id: "wallpaper", place: "home-screen" },
  { id: "photo", place: "share-sheet" },
  { id: "text", place: "share-sheet" },
  { id: "video", place: "share-sheet" },
  { id: "sound", place: "share-sheet" },
  { id: "document", place: "share-sheet" },
  { id: "keyboard", place: "typing" },
  { id: "selection", place: "typing" },
  { id: "passwords", place: "typing" },
  { id: "tasker", place: "automation" },
  { id: "tv", place: "tv-and-car" },
  { id: "car", place: "tv-and-car" },
  { id: "no-internet", place: "permissions" },
  { id: "no-location", place: "permissions" },
  { id: "no-camera", place: "permissions" },
  { id: "no-microphone", place: "permissions" },
  { id: "no-contacts", place: "permissions" },
  { id: "no-permissions", place: "permissions" },
] as const satisfies readonly { id: string; place: PlaceId }[];

export type AbilityId = (typeof ABILITIES)[number]["id"];
export type PermissionAbility = Extract<(typeof ABILITIES)[number], { place: "permissions" }>["id"];
export type ShareAbility = Extract<(typeof ABILITIES)[number], { place: "share-sheet" }>["id"];
type SurfaceAbility = Exclude<AbilityId, PermissionAbility>;

export type Answer = "yes" | "no" | "unknown";

/** The content type each share ability asks about. */
export const SHARED_TYPES: Readonly<Record<ShareAbility, string>> = {
  photo: "image/*",
  text: "text/plain",
  video: "video/*",
  sound: "audio/*",
  document: "application/pdf",
};

/**
 * The permissions behind each "never asks for". Contacts holds
 * `GET_ACCOUNTS`, which Android puts in the same prompt.
 */
const ASKED: Readonly<Record<Exclude<PermissionAbility, "no-permissions">, readonly string[]>> = {
  "no-internet": ["android.permission.INTERNET"],
  "no-location": ["android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_BACKGROUND_LOCATION"],
  "no-camera": ["android.permission.CAMERA"],
  "no-microphone": ["android.permission.RECORD_AUDIO"],
  "no-contacts": ["android.permission.READ_CONTACTS", "android.permission.WRITE_CONTACTS", "android.permission.GET_ACCOUNTS"],
};

/** Yes when anything says yes; else unknown when anything is unknown; else no. */
function either(answers: readonly Answer[]): Answer {
  return answers.includes("yes") ? "yes" : answers.includes("unknown") ? "unknown" : "no";
}

/** A component the system starts itself. */
function present(component: DeclaredComponent): Answer {
  return component.enabled === null || component.enabled === true ? "yes" : "unknown";
}

/** A service the system offers only when it requires one of these permissions. */
function bound(...permissions: readonly string[]): (component: DeclaredComponent) => Answer {
  return (component) => {
    if (component.permission === null) return "no";
    if (typeof component.permission !== "string") return "unknown";
    return permissions.includes(component.permission) ? present(component) : "no";
  };
}
const tile = bound("android.permission.BIND_QUICK_SETTINGS_TILE");

/** A component another app has to be able to start. */
function reachable(component: DeclaredComponent): Answer {
  if (component.exported === false) return "no";
  return component.exported === null || component.exported === true ? present(component) : "unknown";
}

/** The image types a photo comes in. An app for drawings, icons or scanned books names others, and takes no photo. */
const PHOTO_TYPES = ["*", "jpeg", "jpg", "png", "webp", "heic", "heif", "avif"];

/**
 * Whether a declared content type and the one asked about have content in
 * common. A wildcard is a whole subtype, or both halves, as Android reads it;
 * asking for `image/*` asks for photos.
 */
export function typesMeet(declared: string, asked: string): boolean {
  const [type = "", subtype] = declared.split("/");
  const [wantedType, wantedSubtype] = asked.split("/");
  if (!subtype) return false;
  if (type === "*") return subtype === "*";
  if (asked === SHARED_TYPES.photo) return type === "image" && PHOTO_TYPES.includes(subtype);
  return type === wantedType && (subtype === "*" || wantedSubtype === "*" || subtype === wantedSubtype);
}

function meets(declared: Declared<string>, asked: string): Answer {
  return typeof declared !== "string" ? "unknown" : typesMeet(declared, asked) ? "yes" : "no";
}

/** Whether a component takes content of a type that comes without an address: its filter names the type and no scheme. Unknown at best where the schemes were not read. */
function takes(target: { component: DeclaredComponent; mimeTypes: readonly Declared<string>[]; schemes?: readonly Declared<string>[] }, asked: string): Answer {
  const reach = reachable(target.component);
  const type = either(target.mimeTypes.map((mime) => meets(mime, asked)));
  if (reach === "no" || type === "no" || (target.schemes?.length ?? 0) > 0) return "no";
  return reach === "yes" && type === "yes" && target.schemes ? "yes" : "unknown";
}

/**
 * The share targets Android may offer for one item. Format 1 holds neither
 * their schemes nor `DEFAULT`, so what a reading of it says of either is left
 * out, and `takes` never says yes of one.
 */
function offered(reading: PackageReading): PackageReading["interfaces"]["shareTargets"] {
  const single = reading.interfaces.shareTargets.filter((target) => target.single);
  if (reading.format === 1) return single.map(({ schemes: _schemes, byDefault: _byDefault, ...target }) => target);
  return single.filter((target) => target.byDefault);
}

function shared(reading: PackageReading, asked: string): Answer {
  return either(offered(reading).map((target) => takes(target, asked)));
}

/** The screens Tasker lists a plug-in by. One that only runs a setting cannot be chosen, and only an activity is a screen. */
function taskerScreens(reading: PackageReading): PackageReading["interfaces"]["taskerPlugin"] {
  return reading.interfaces.taskerPlugin.filter(({ role, component }) => role.endsWith("-edit") && (component.type === "activity" || component.type === "activity-alias"));
}

/** How each ability that is not about permissions follows from a reading. A reading of format 1 has no surfaces. */
const RULES: Readonly<Record<SurfaceAbility, (reading: PackageReading) => Answer>> = {
  tile: (reading) => either(reading.interfaces.tiles.map(tile)),
  widget: (reading) => surface(reading, "widgets", present),
  shortcuts: (reading) => surface(reading, "shortcuts", present),
  home: (reading) => surface(reading, "home", present),
  wallpaper: (reading) => surface(reading, "wallpapers", bound("android.permission.BIND_WALLPAPER")),
  photo: (reading) => shared(reading, SHARED_TYPES.photo),
  text: (reading) => shared(reading, SHARED_TYPES.text),
  video: (reading) => shared(reading, SHARED_TYPES.video),
  sound: (reading) => shared(reading, SHARED_TYPES.sound),
  document: (reading) => shared(reading, SHARED_TYPES.document),
  keyboard: (reading) => surface(reading, "keyboards", bound("android.permission.BIND_INPUT_METHOD")),
  selection: (reading) => (reading.format === 1 ? "unknown" : either(reading.surfaces.textActions.map((action) => takes(action, "text/plain")))),
  passwords: (reading) => surface(reading, "autofill", bound("android.permission.BIND_AUTOFILL_SERVICE", "android.permission.BIND_AUTOFILL")),
  tasker: (reading) => either(taskerScreens(reading).map((plugin) => reachable(plugin.component))),
  tv: (reading) => surface(reading, "television", present),
  car: (reading) => (reading.format === 1 ? "unknown" : reading.surfaces.car ? "yes" : "no"),
};

type SurfaceList = "widgets" | "shortcuts" | "home" | "wallpapers" | "keyboards" | "autofill" | "television";

function surface(reading: PackageReading, list: SurfaceList, counts: (component: DeclaredComponent) => Answer): Answer {
  return reading.format === 1 ? "unknown" : either(reading.surfaces[list].map(counts));
}

/** The permissions one source lists for a package. */
export interface PermissionList {
  /** The package id. A permission named under it is the app's own and never counts. */
  package: string;
  permissions: readonly Pick<RequestedPermission, "name">[];
  /** False when the source holds names it does not list, or has no manifest to list them from. */
  complete: boolean;
  /** Whether the source says it asks for the internet, which an index states whatever names it lists. */
  internet?: boolean;
}

/** What a list of permissions says of each permission ability. */
export function permissionAnswers(list: PermissionList): Record<PermissionAbility, Answer> {
  const counted = list.permissions.filter(({ name }) => typeof name !== "string" || !name.startsWith(`${list.package}.`));
  const unsure = !list.complete || counted.some(({ name }) => typeof name !== "string");
  const never = (wanted: readonly string[]): Answer =>
    counted.some(({ name }) => typeof name === "string" && wanted.includes(name)) ? "no" : unsure ? "unknown" : "yes";
  const internet = never(ASKED["no-internet"]);
  return {
    "no-internet": internet === "unknown" && list.internet !== undefined ? (list.internet ? "no" : "yes") : internet,
    "no-location": never(ASKED["no-location"]),
    "no-camera": never(ASKED["no-camera"]),
    "no-microphone": never(ASKED["no-microphone"]),
    "no-contacts": never(ASKED["no-contacts"]),
    "no-permissions": counted.some(({ name }) => typeof name === "string") ? "no" : unsure ? "unknown" : "yes",
  };
}

const UNKNOWN_PERMISSIONS: Readonly<Record<PermissionAbility, Answer>> = {
  "no-internet": "unknown",
  "no-location": "unknown",
  "no-camera": "unknown",
  "no-microphone": "unknown",
  "no-contacts": "unknown",
  "no-permissions": "unknown",
};

/** Several lists for one app: it never asks for something only when every list says so. */
export function permissionsFrom(lists: readonly PermissionList[]): Record<PermissionAbility, Answer> {
  const each = lists.map(permissionAnswers);
  const answers = { ...UNKNOWN_PERMISSIONS };
  for (const id of Object.keys(answers) as PermissionAbility[]) {
    const all = each.map((one) => one[id]);
    if (all.length > 0) answers[id] = all.includes("no") ? "no" : all.includes("unknown") ? "unknown" : "yes";
  }
  return answers;
}

/** Whether the application is disabled, or may be. Format 1 does not say, and is taken as enabled. */
export function isDisabled(reading: PackageReading): boolean {
  return reading.format !== 1 && reading.applicationEnabled !== null && reading.applicationEnabled !== true;
}

/** What a reading says of its package's permissions; null for a format that did not read them, and a list that leaves all open for a disabled application. */
export function permissionListOf(reading: PackageReading): PermissionList | null {
  if (reading.format === 1) return null;
  const answers = !isDisabled(reading);
  return { package: reading.package, permissions: answers ? reading.permissions : [], complete: answers };
}

/** What a reading says of every ability that is not about permissions; all unknown without a reading. */
export function surfaceAnswers(reading: PackageReading | null): Record<SurfaceAbility, Answer> {
  if (reading && isDisabled(reading)) return surfaceAnswers(null);
  return Object.fromEntries(Object.entries(RULES).map(([id, rule]) => [id, reading ? rule(reading) : "unknown"])) as Record<SurfaceAbility, Answer>;
}

/** The facts behind a yes that a sentence about the package names. */
export interface AbilityProof {
  /** Quick Settings tiles the package declares and does not disable. */
  tiles?: number;
  widgets?: number;
  tasker?: TaskerRole[];
  /** Per kind of shared content, the narrowest content type that takes it. */
  types?: Partial<Record<ShareAbility, string>>;
}

/** 0 for one content type, 1 for a whole kind ("image/*"), 2 for everything. */
function breadth(type: string): number {
  return type === "*/*" ? 2 : type.endsWith("/*") ? 1 : 0;
}

/** The facts for each yes among `surfaceAnswers`, from the components that make it one. */
export function proofOf(reading: PackageReading): AbilityProof {
  const proof: AbilityProof = {};
  if (isDisabled(reading)) return proof;
  const tiles = reading.interfaces.tiles.filter((one) => tile(one) === "yes").length;
  if (tiles > 0) proof.tiles = tiles;
  const widgets = reading.format === 1 ? 0 : reading.surfaces.widgets.filter((widget) => present(widget) === "yes").length;
  if (widgets > 0) proof.widgets = widgets;
  const roles = taskerScreens(reading).filter((plugin) => reachable(plugin.component) === "yes").map((plugin) => plugin.role);
  if (roles.length > 0) proof.tasker = [...new Set(roles)].sort();
  for (const [id, asked] of Object.entries(SHARED_TYPES) as [ShareAbility, string][]) {
    const taken = offered(reading).filter((target) => takes(target, asked) === "yes").flatMap((target) => target.mimeTypes);
    const [narrowest] = taken.filter((type) => typeof type === "string").filter((type) => typesMeet(type, asked)).sort((a, b) => breadth(a) - breadth(b));
    if (narrowest !== undefined) proof.types = { ...proof.types, [id]: narrowest };
  }
  return proof;
}
