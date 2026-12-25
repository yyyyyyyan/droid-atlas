/**
 * The address in front of the hash. The route is in the hash
 * (`router/route.ts`); this module only decides the path a server, a crawler
 * or a chat app sees, and which hash a path without one stands for.
 *
 * Paths here are relative to the site's root, without a leading slash and
 * percent-encoded as `URL.pathname` gives them.
 */

import { levelKey, parseHash, placeOf, sheetOf, type Route } from "./route.ts";

/**
 * The addresses that have a page of their own. A name ending in `/*` stands
 * for one page per id. The page writer (`app/build/entry-pages.ts`) has one
 * row for each, and the service worker and `_headers` follow this list.
 */
export const ENTRY_PATHS = ["app/*", "cat/*", "region/*", "phone", "can/*"] as const;

export type EntryPath = (typeof ENTRY_PATHS)[number];

/** Whether a path is one an entry page can stand at, whatever its id. A trailing slash or the file's own ending changes nothing. */
export function isEntryPath(path: string): boolean {
  return ENTRY_PATHS.some((entry) => new RegExp(`^${entry.replace("*", "[^/]+")}(\\.html)?/?$`).test(path));
}

/**
 * The hash a page load asks for: its own, or for an entry address without one, the route of the same name. No page has
 * an id ending in `.html`, so there it is the file's own name. Where `pageless` says that the host has no page for that
 * route, the whole address is one unknown name, so that the app says "Not found" as the host does, now and when it is loaded again.
 */
export function hashAt(path: string, hash: string, pageless: (route: Route) => boolean = () => false): string {
  if (hash.length > 1 || !isEntryPath(path)) return hash;
  const name = path.replace(/(\.html)?\/?$/, "");
  const own = `#/${name}`;
  const route = parseHash(own);
  return pageless(route) ? `#/${encodeURIComponent(`/${levelKey(route)}`)}` : own;
}

/** The longest file name every file system takes, less ".html". */
const LONGEST_ID = 250;

/** Whether an id can have a page. To the host, `index`, a name of dots and one ending in `.html` are other addresses. The page writer and the app both go by this. */
export function servable(id: string): boolean {
  return /^[\w.-]+$/.test(id) && !/^(\.+|index|.*\.html)$/i.test(id) && id.length <= LONGEST_ID;
}

/** The address handed out for an app: its page, or the route where its id can have none. */
export function appPath(id: string): string {
  return servable(id) ? `app/${id}` : `#/app/${encodeURIComponent(id)}`;
}

/** What the catalog says about which pages stand. */
export interface Standing {
  exists(route: Route): boolean;
  /** The abilities that have a page: those some app has, none in a build that does not say. The drawn phone has its page with them. */
  abilities: ReadonlySet<string>;
}

/**
 * The address that stands for a route when it is given to someone else: the
 * app's, else the category's or region's, else that of the one ability a list
 * of all apps is narrowed by, else the drawn phone's, else the map. An
 * ability's page is about that choice alone, so a search, a sort or a second
 * filter leaves it.
 */
export function canonicalPath(route: Route, { exists, abilities }: Standing): string {
  if (!exists(route)) return "";
  const app = sheetOf(route);
  if (app !== null) return appPath(app);
  const { kind } = placeOf(route);
  if (kind === "category" || kind === "region") return levelKey(route);
  if (kind !== "all" && kind !== "phone") return "";
  const { f, ...others } = route.params;
  if (Object.keys(others).length > 0) return "";
  if (f !== undefined) return abilities.has(f) ? `can/${f}` : "";
  return kind === "phone" && abilities.size > 0 ? "phone" : "";
}

/** The path shown in front of a hash: that of the page which stands for the route, or the site's root where none does. */
export function pathFor(hash: string, standing: Standing): string {
  return canonicalPath(parseHash(hash), standing).replace(/#.*/, "");
}

/** The built page's links lead from the site's root; a page `path` deep needs them to climb first. Only a link's own attributes change: a source's text may begin with "./" too. */
export function climb(html: string, path: string): string {
  const up = "../".repeat(path.split("/").length - 1);
  return up ? html.replace(/(\s(?:href|src)=")\.\//g, `$1${up}`) : html;
}
