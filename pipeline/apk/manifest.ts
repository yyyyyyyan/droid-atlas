/**
 * What a parsed manifest declares: the interfaces a package offers other apps
 * and the system and the places it shows on a phone, each with its component's
 * `exported` flag and guarding permission exactly as written, and the
 * permissions it asks for.
 *
 * Elements are read only where Android reads them (`manifest > application >
 * activity > intent-filter > action`, and so on). Framework attributes are
 * matched by resource id alone, as Android matches them. Values are validated
 * before they are kept; a resource reference or an unexpected value becomes
 * `Unread`.
 */
import type {
  ComponentType,
  Declared,
  DeclaredComponent,
  PackageInterfaces,
  PackageSurfaces,
  RequestedPermission,
  TaskerRole,
  Unread,
} from "../../schema/package-reading.ts";
import type { AxmlAttribute, AxmlElement } from "./axml.ts";

/** Framework attribute ids (`android.R.attr`). */
const ATTR = {
  name: 0x01010003,
  permission: 0x01010006,
  enabled: 0x0101000e,
  exported: 0x01010010,
  resource: 0x01010025,
  mimeType: 0x01010026,
  scheme: 0x01010027,
  host: 0x01010028,
  versionCode: 0x0101021b,
  versionName: 0x0101021c,
  maxSdkVersion: 0x01010271,
} as const;

const PACKAGE_RE = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/;
const CLASS_RE = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;
/** Printable ASCII without spaces: actions, categories and permissions. */
const TOKEN_RE = /^[\x21-\x7e]+$/;
/** Printable ASCII with spaces, without a space at either end. */
const VERSION_NAME_RE = /^[\x21-\x7e]([\x20-\x7e]{0,254}[\x21-\x7e])?$/;
const MAX_INT = 0x7fffffff;
const SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*$/;
/** A host name, or Android's leading `*` wildcard. */
const HOST_RE = /^(\*|(\*\.)?[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*)$/;
const MIME_RE = /^[A-Za-z0-9*][A-Za-z0-9!#$&^_.+*-]*(\/[A-Za-z0-9*][A-Za-z0-9!#$&^_.+*-]*)?$/;
const MAX_TOKEN = 512;
/** Most entries in one interface list, and most values (schemes, hosts, content types) in one entry. */
export const MAX_LIST = 256;
/** Most permission declarations in one manifest. */
export const MAX_PERMISSIONS = 1024;

const TILE = "android.service.quicksettings.action.QS_TILE";
const SEND = "android.intent.action.SEND";
const SEND_MULTIPLE = "android.intent.action.SEND_MULTIPLE";
const VIEW = "android.intent.action.VIEW";
const MAIN = "android.intent.action.MAIN";
const PROCESS_TEXT = "android.intent.action.PROCESS_TEXT";
const LAUNCHER = "android.intent.category.LAUNCHER";
const DEFAULT = "android.intent.category.DEFAULT";
const HOME = "android.intent.category.HOME";
const LEANBACK_LAUNCHER = "android.intent.category.LEANBACK_LAUNCHER";
const APPWIDGET_UPDATE = "android.appwidget.action.APPWIDGET_UPDATE";
const WIDGET_META = "android.appwidget.provider";
const SHORTCUTS_META = "android.app.shortcuts";
const CAR_META = "com.google.android.gms.car.application";
/** The services the system binds by one action. */
const SERVICES = [
  ["wallpapers", "android.service.wallpaper.WallpaperService"],
  ["keyboards", "android.view.InputMethod"],
  ["autofill", "android.service.autofill.AutofillService"],
] as const;
const BROWSABLE = "android.intent.category.BROWSABLE";
const TASKER: ReadonlyMap<string, TaskerRole> = new Map([
  ["com.twofortyfouram.locale.intent.action.EDIT_SETTING", "action-edit"],
  ["com.twofortyfouram.locale.intent.action.FIRE_SETTING", "action-fire"],
  ["com.twofortyfouram.locale.intent.action.EDIT_CONDITION", "condition-edit"],
  ["com.twofortyfouram.locale.intent.action.QUERY_CONDITION", "condition-query"],
  ["net.dinglisch.android.tasker.ACTION_EDIT_EVENT", "event-edit"],
]);
/** Namespaces whose actions belong to the platform or a library, not to the app. */
const PLATFORM_PREFIXES = ["android.", "com.android.", "androidx.", "com.google.", "com.twofortyfouram.", "net.dinglisch.android.tasker."];
const SHIZUKU_PERMISSION = "moe.shizuku.manager.permission.API_V23";
/** Every provider class the Shizuku API has told apps to declare: the current one, then the two before v11. */
const SHIZUKU_PROVIDERS = new Set(["rikka.shizuku.ShizukuProvider", "moe.shizuku.api.ShizukuProvider", "moe.shizuku.api.BinderReceiveProvider"]);
/** The Shizuku API has declared its permission with both elements. */
const PERMISSION_TAGS = ["uses-permission", "uses-permission-sdk-23"];

const COMPONENT_TAGS: readonly ComponentType[] = ["activity", "activity-alias", "service", "receiver"];

export class ManifestError extends Error {}

export interface ManifestFacts {
  package: string;
  version: { name: Declared<string> | null; code: Declared<number> | null };
  interfaces: PackageInterfaces;
  surfaces: PackageSurfaces;
  permissions: RequestedPermission[];
  applicationEnabled: Declared<boolean> | null;
}

function children(element: AxmlElement | undefined, tag: string): AxmlElement[] {
  return element ? element.children.filter((child) => child.name === tag) : [];
}

/**
 * A framework attribute, found by its resource id as Android finds it. An
 * attribute in the android namespace that the resource map does not cover is
 * invisible to Android, so it is not read.
 */
function androidAttribute(element: AxmlElement, id: number): AxmlAttribute | undefined {
  return element.attributes.find((a) => a.resourceId === id);
}

const unexpected: Unread = { unread: "unexpected-value" };

function reference(ref: number): Unread {
  return { unread: "resource-reference", ref: `0x${ref.toString(16).padStart(8, "0")}` };
}

function matching(value: string | null, pattern: RegExp): Declared<string> {
  return value !== null && value.length <= MAX_TOKEN && pattern.test(value) ? value : unexpected;
}

/** A string attribute as declared: the text if it matches `pattern`, `Unread`, or null when absent. */
function text(element: AxmlElement, id: number, pattern: RegExp = TOKEN_RE): Declared<string> | null {
  const attribute = androidAttribute(element, id);
  if (!attribute) return null;
  const value = attribute.value;
  if (value.type === "reference") return reference(value.ref);
  return value.type === "string" ? matching(value.value, pattern) : unexpected;
}

function flag(element: AxmlElement, id: number): Declared<boolean> | null {
  const attribute = androidAttribute(element, id);
  if (!attribute) return null;
  const value = attribute.value;
  if (value.type === "reference") return reference(value.ref);
  return value.type === "boolean" ? value.value : unexpected;
}

/** A whole number Android accepts (0 to 2,147,483,647), `Unread`, or null when absent. */
function wholeNumber(element: AxmlElement, id: number): Declared<number> | null {
  const attribute = androidAttribute(element, id);
  if (!attribute) return null;
  const value = attribute.value;
  if (value.type === "reference") return reference(value.ref);
  return value.type === "int" && value.value <= MAX_INT ? value.value : unexpected;
}

function className(element: AxmlElement, pkg: string): Declared<string> {
  const name = text(element, ATTR.name);
  if (name === null) return unexpected;
  if (typeof name !== "string") return name;
  const full = name.startsWith(".") ? pkg + name : name.includes(".") ? name : `${pkg}.${name}`;
  return full.length <= MAX_TOKEN && CLASS_RE.test(full) ? full : unexpected;
}

function isText(value: Declared<string> | null): value is string {
  return typeof value === "string";
}

function unique<T>(values: T[]): T[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = JSON.stringify(value);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

interface Filter {
  actions: Declared<string>[];
  categories: Declared<string>[];
  schemes: Declared<string>[];
  hosts: Declared<string>[];
  mimeTypes: Declared<string>[];
}

function readFilter(element: AxmlElement): Filter {
  const names = (tag: string): Declared<string>[] =>
    children(element, tag).flatMap((child) => text(child, ATTR.name) ?? []);
  const data = children(element, "data");
  const values = (id: number, pattern: RegExp): Declared<string>[] => unique(data.flatMap((d) => text(d, id, pattern) ?? []));
  return {
    actions: names("action"),
    categories: names("category"),
    schemes: values(ATTR.scheme, SCHEME_RE),
    hosts: values(ATTR.host, HOST_RE),
    mimeTypes: values(ATTR.mimeType, MIME_RE),
  };
}

/**
 * Whether an element's `meta-data` names a file under `name`. Android takes
 * the file from `android:resource` alone, so an entry without that reference
 * describes nothing.
 */
function describes(element: AxmlElement | undefined, name: string): boolean {
  return children(element, "meta-data").some((meta) => text(meta, ATTR.name) === name && androidAttribute(meta, ATTR.resource)?.value.type === "reference");
}

/** The permissions the manifest asks for. An element without a name asks for nothing. */
function requestedPermissions(root: AxmlElement): RequestedPermission[] {
  const declared = PERMISSION_TAGS.flatMap((tag) => children(root, tag)).flatMap((element): RequestedPermission[] => {
    const name = text(element, ATTR.name);
    return name === null ? [] : [{ name, maxSdkVersion: wholeNumber(element, ATTR.maxSdkVersion) }];
  });
  return unique(declared);
}

function isPlatformAction(action: string): boolean {
  return PLATFORM_PREFIXES.some((prefix) => action.startsWith(prefix));
}

/** Reads the facts of a manifest's root element. Throws `ManifestError` when the root is not a manifest with a valid package id. */
export function readManifest(root: AxmlElement): ManifestFacts {
  if (root.name !== "manifest") throw new ManifestError("root element is not <manifest>");
  const pkgAttribute = root.attributes.find((a) => a.name === "package" && a.ns === null);
  const pkg = pkgAttribute?.value.type === "string" ? pkgAttribute.value.value : null;
  if (pkg === null || pkg.length > MAX_TOKEN || !PACKAGE_RE.test(pkg)) throw new ManifestError("manifest has no valid package id");

  const interfaces: PackageInterfaces = {
    tiles: [],
    taskerPlugin: [],
    shareTargets: [],
    links: [],
    actions: [],
    shizuku: {
      permission: PERMISSION_TAGS.some((tag) => children(root, tag).some((p) => text(p, ATTR.name) === SHIZUKU_PERMISSION)),
      provider: false,
    },
  };

  const permissions = requestedPermissions(root);
  if (permissions.length > MAX_PERMISSIONS) throw new ManifestError(`more than ${MAX_PERMISSIONS} permissions`);

  const application = children(root, "application")[0];
  const surfaces: PackageSurfaces = {
    widgets: [], shortcuts: [], home: [], wallpapers: [], keyboards: [], autofill: [], textActions: [], television: [],
    car: describes(application, CAR_META),
  };
  interfaces.shizuku.provider = children(application, "provider").some((p) => {
    const name = className(p, pkg);
    return typeof name === "string" && SHIZUKU_PROVIDERS.has(name);
  });

  for (const type of COMPONENT_TAGS) {
    for (const element of children(application, type)) {
      const component: DeclaredComponent = {
        type,
        name: className(element, pkg),
        exported: flag(element, ATTR.exported),
        enabled: flag(element, ATTR.enabled),
        permission: text(element, ATTR.permission),
      };
      const filters = children(element, "intent-filter").map(readFilter);
      const actions = filters.flatMap((f) => f.actions);
      const isActivity = type === "activity" || type === "activity-alias";

      if (type === "service" && actions.includes(TILE)) interfaces.tiles.push(component);
      for (const role of new Set(actions.filter(isText).flatMap((a) => TASKER.get(a) ?? []))) {
        interfaces.taskerPlugin.push({ role, component });
      }
      if (component.exported !== false) {
        for (const action of unique(actions)) {
          if (!isText(action) || !isPlatformAction(action)) interfaces.actions.push({ action, component });
        }
      }
      if (type === "receiver" && actions.includes(APPWIDGET_UPDATE) && describes(element, WIDGET_META)) surfaces.widgets.push(component);
      if (type === "service") {
        for (const [list, action] of SERVICES) if (actions.includes(action)) surfaces[list].push(component);
      }
      if (!isActivity) continue;
      const startsFrom = (category: string): boolean => filters.some((f) => f.actions.includes(MAIN) && f.categories.includes(category));
      if (startsFrom(LAUNCHER) && describes(element, SHORTCUTS_META)) surfaces.shortcuts.push(component);
      if (startsFrom(HOME)) surfaces.home.push(component);
      if (startsFrom(LEANBACK_LAUNCHER)) surfaces.television.push(component);
      for (const filter of filters) {
        const single = filter.actions.includes(SEND);
        const multiple = filter.actions.includes(SEND_MULTIPLE);
        if (single || multiple) interfaces.shareTargets.push({ component, single, multiple, mimeTypes: filter.mimeTypes, schemes: filter.schemes, byDefault: filter.categories.includes(DEFAULT) });
        if (filter.actions.includes(PROCESS_TEXT)) surfaces.textActions.push({ component, mimeTypes: filter.mimeTypes, schemes: filter.schemes });
        if (filter.actions.includes(VIEW) && filter.schemes.length) {
          interfaces.links.push({
            component,
            schemes: filter.schemes,
            hosts: filter.hosts,
            browsable: filter.categories.includes(BROWSABLE),
          });
        }
      }
    }
  }

  const lists: [string, unknown[]][] = [
    ["tiles", interfaces.tiles],
    ["Tasker plug-in components", interfaces.taskerPlugin],
    ["share targets", interfaces.shareTargets],
    ["links", interfaces.links],
    ["actions", interfaces.actions],
    ...Object.entries(surfaces).flatMap(([name, list]): [string, unknown[]][] => (Array.isArray(list) ? [[name, list]] : [])),
    ...interfaces.shareTargets.map((s): [string, unknown[]] => ["content types", s.mimeTypes]),
    ...interfaces.shareTargets.map((s): [string, unknown[]] => ["schemes", s.schemes ?? []]),
    ...surfaces.textActions.map((s): [string, unknown[]] => ["content types", s.mimeTypes]),
    ...surfaces.textActions.map((s): [string, unknown[]] => ["schemes", s.schemes]),
    ...interfaces.links.flatMap((l): [string, unknown[]][] => [
      ["schemes", l.schemes],
      ["hosts", l.hosts],
    ]),
  ];
  for (const [name, list] of lists) {
    if (list.length > MAX_LIST) throw new ManifestError(`more than ${MAX_LIST} ${name}`);
  }

  return {
    package: pkg,
    version: { name: text(root, ATTR.versionName, VERSION_NAME_RE), code: wholeNumber(root, ATTR.versionCode) },
    interfaces,
    surfaces,
    permissions,
    applicationEnabled: application ? flag(application, ATTR.enabled) : null,
  };
}
