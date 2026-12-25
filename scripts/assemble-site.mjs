#!/usr/bin/env node
/**
 * Assembles the deployable site from the app build and checks that it is
 * complete before anything can publish it.
 *
 *   node scripts/assemble-site.mjs --app-dist app/dist --third-party <file> --out site [--site-url https://…/] [--card-store <dir>]
 *
 * The app build already carries `data/` (Vite copies `app/public/`). Added
 * here: `third-party-licenses.txt` at the root, and the entry pages with their
 * cards, `sitemap.xml`, `robots.txt` and `404.html`
 * (`app/build/entry-pages.ts`), with absolute addresses under `--site-url`
 * and unchanged cards from `--card-store`, which keeps them between runs.
 * Then every check below must pass, or the script exits 1 and the directory
 * must not be deployed:
 *
 * - `index.html` and `data/version.json` exist;
 * - every file the current manifest lists exists with its sha256, and so
 *   does every file of the build that `version.json` replaced, when it is
 *   still present (an open client may be reading it);
 * - every icon the atlas names exists, at both sizes;
 * - a license text exists under `data/licenses/` for every license the
 *   manifest names (LICENSING.md §1.2). A license an `icons.json` record
 *   names describes the app's project, not a license a shipped file is under
 *   (§1.3 rule 7), so it requires no text;
 * - the files LICENSING.md §4 requires before a public deploy are present:
 *   `data/licenses/`, the manifest, `icons.json`, `third-party-licenses.txt`;
 * - nothing that must never be published is present (build reports outside
 *   `data/`, environment files, editor or VCS metadata, symbolic links);
 * - every page of the table in `app/build/entry-pages.ts` is there and no
 *   other page is, each names its canonical address and an existing card
 *   under the site's own address, and the sitemap
 *   lists exactly the pages that are their own canonical address. A site built
 *   without its address has none of these three: that is said, and is a
 *   problem in a release (`DROID_ATLAS_RELEASE=1`);
 * - the site has no more files than its host takes, and none larger;
 * - the app's JavaScript, and the part of it a first view needs, are within
 *   their budgets (ARCHITECTURE.md § Budgets).
 */
import { copyFileSync, cpSync, existsSync, readFileSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { entryPages, escape, readSource, writeEntryPages } from "../app/build/entry-pages.ts";
import { describeEntryPages } from "./entry-pages.mjs";
import { isSymlink, matchesAny, sha256, walk } from "./lib/files.mjs";

const NEVER = ["**/.env", "**/.env.*", "**/.git/**", "**/.DS_Store", "**/*.log", "**/node_modules/**", "**/.npmrc", "**/*.pem", "**/*.key"];
const LICENSE_ID_RE = /^[A-Za-z0-9.+-]+$/;

/**
 * The App JavaScript budget of ARCHITECTURE.md § Budgets, in kB (1,000
 * bytes, as the build prints sizes) of gzip. The limit is kept here and
 * nowhere else in code; the document states the same number and a test
 * holds the two together.
 */
export const APP_JAVASCRIPT_BUDGET_KB = 106;

/** The same for the script the page names, which is all a first view waits for; the rest are the parts that follow it (`app/src/ui/later.ts`). */
export const FIRST_VIEW_JAVASCRIPT_BUDGET_KB = 88;

/** Files one version of a Worker may have on Cloudflare's Free plan (docs/RELEASE.md §2.1). */
export const HOST_FILE_LIMIT = 20_000;

/** The largest file it takes, 25 MiB (the same section). */
export const HOST_FILE_BYTES = 25 * 1024 * 1024;

/** What a release check says of a site whose pages were written without its address. */
export const NO_ADDRESS = "entry pages: written without the site's address, so they have no canonical address, no preview picture and no sitemap; pass --site-url";

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function plainLicense(id) {
  return typeof id === "string" && LICENSE_ID_RE.test(id) && id !== "NOASSERTION" && !id.startsWith("LicenseRef-");
}

/** Checks one build directory against its manifest. */
function checkBuild(data, manifestPath, problems) {
  const manifest = readJson(join(data, manifestPath));
  const buildDir = manifestPath.slice(0, -"manifest.json".length);
  const licenses = new Set();
  let atlas = null;
  let icons = null;
  for (const file of manifest.files ?? []) {
    const local = new URL(file.path, `file:///data/${buildDir}`).pathname.slice("/data/".length);
    const path = join(data, local);
    if (!existsSync(path)) {
      problems.push(`data/${local}: listed by ${manifestPath} but missing`);
      continue;
    }
    if (sha256(readFileSync(path)) !== file.sha256) problems.push(`data/${local}: does not match ${manifestPath}`);
    if (plainLicense(file.license)) licenses.add(file.license);
    if (file.role === "atlas") atlas = readJson(path);
    if (file.role === "icons") icons = readJson(path);
  }
  if (!atlas) problems.push(`${manifestPath}: lists no atlas part`);
  if (!icons) problems.push(`${manifestPath}: lists no icons.json`);
  for (const app of atlas?.apps ?? []) {
    for (const icon of new Set([app.icon, app.iconLarge])) if (icon && !existsSync(join(data, icon))) problems.push(`data/${icon}: named by the atlas but missing`);
  }
  for (const id of licenses) {
    if (!existsSync(join(data, "licenses", `${id}.txt`))) problems.push(`data/licenses/${id}.txt: ${manifestPath} names ${id} but its text is missing`);
  }
}

/**
 * A release build must say where the project lives: the atlas part's header is
 * what the Sources page and the license notices show, and the pipeline's
 * default for it is a placeholder under `.invalid`.
 */
function checkProjectAddress(data, manifestPath, problems) {
  const manifest = readJson(join(data, manifestPath));
  const atlasFile = (manifest.files ?? []).find((file) => file.role === "atlas");
  if (!atlasFile) return;
  const atlasPath = join(data, manifestPath.slice(0, -"manifest.json".length), atlasFile.path);
  if (!existsSync(atlasPath)) return;
  const address = readJson(atlasPath).header?.source?.url;
  if (typeof address !== "string" || /\.invalid\/?$/.test(address)) {
    problems.push(`data/${manifestPath}: the atlas part names no project address; build the data with --project-url`);
  }
}

/**
 * Gzip size, in kB, of the JavaScript the app loads: every script under
 * `assets/`, each compressed on its own as a host serves it. Source maps and
 * the service worker at the root are not part of it. The measure is zlib at
 * its default level; the bundler's own report compresses otherwise and
 * prints about one percent more for the same file.
 */
export function appJavaScriptKb(site) {
  const scripts = walk(site).filter((file) => /^assets\/.*\.js$/.test(file) && !isSymlink(join(site, file)));
  return scripts.reduce((bytes, file) => bytes + gzipSync(readFileSync(join(site, file))).length, 0) / 1000;
}

/** The same measure of the scripts the index page loads: the module it names and every module that one imports outright. An import() is a part that comes later. */
export function firstViewJavaScriptKb(site) {
  const index = join(site, "index.html");
  const [, entry] = (existsSync(index) && /<script type="module"[^>]* src="\.\/(assets\/[^"]+\.js)"/.exec(readFileSync(index, "utf8"))) || [];
  const needed = new Set(entry ? [entry] : []);
  let bytes = 0;
  for (const file of needed) {
    const path = join(site, file);
    if (!existsSync(path)) continue;
    const script = readFileSync(path);
    bytes += gzipSync(script).length;
    for (const [, name] of script.toString("utf8").matchAll(/(?:\bfrom|\bimport) ?["'`]\.\/([\w.-]+\.js)["'`]/g)) needed.add(`assets/${name}`);
  }
  return bytes / 1000;
}

/** The address the entry pages were written with, read from the index page; null when they were given none. */
function writtenAddress(site) {
  const index = readFileSync(join(site, "index.html"), "utf8");
  return /<link rel="canonical" href="([^"]+)"/.exec(index)?.[1] ?? null;
}

function checkEntryPages(site, files, problems) {
  const present = new Set(files);
  const address = writtenAddress(site);
  const pages = entryPages(readSource(join(site, "data")));
  for (const required of ["404.html", "robots.txt", ...(address ? ["sitemap.xml"] : [])]) if (!present.has(required)) problems.push(`${required}: missing`);
  for (const page of pages) {
    const file = `${page.path}.html`;
    if (!present.has(file)) {
      problems.push(`${file}: the catalog has an entry for it but the page is missing`);
      continue;
    }
    if (!address) continue;
    const html = readFileSync(join(site, file), "utf8");
    if (!html.includes(`<link rel="canonical" href="${escape(address + (page.canonical ?? page.path))}"`)) problems.push(`${file}: does not name its canonical address`);
    const picture = /<meta property="og:image" content="([^"]+)">/.exec(html)?.[1];
    const card = picture?.startsWith(address) ? picture.slice(address.length) : undefined;
    const named = card ? /^cards\/([0-9a-f]{16})\.png$/.exec(card)?.[1] : undefined;
    if (!card || !named || !present.has(card)) problems.push(`${file}: names no card the site has`);
    else if (!sha256(readFileSync(join(site, card))).startsWith(named)) problems.push(`${card}: does not match the hash in its name`);
  }
  const known = new Set(["index.html", "404.html", ...pages.map((page) => `${page.path}.html`)]);
  for (const file of files) if (file.endsWith(".html") && !known.has(file)) problems.push(`${file}: a page the catalog has no entry for`);
  if (address && present.has("sitemap.xml")) {
    const listed = [...readFileSync(join(site, "sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
    const expected = [address, ...pages.filter((page) => page.canonical === undefined).map((page) => address + page.path)];
    if (listed.length !== expected.length || expected.some((loc, index) => listed[index] !== loc)) problems.push("sitemap.xml: does not list the entry pages");
  }
  if (!address && process.env.DROID_ATLAS_RELEASE === "1") problems.push(NO_ADDRESS);
}

/** Every problem that makes `site` unfit to publish; empty when it is fit. */
export function checkSite(site) {
  const problems = [];
  const files = walk(site);
  for (const required of ["index.html", "third-party-licenses.txt", "data/version.json"]) {
    if (!files.includes(required)) problems.push(`${required}: missing`);
  }
  for (const file of files) {
    if (isSymlink(join(site, file))) problems.push(`${file}: symbolic link`);
    else if (statSync(join(site, file)).size > HOST_FILE_BYTES) problems.push(`${file}: over the ${HOST_FILE_BYTES / 1024 / 1024} MiB its host takes`);
    if (matchesAny(file, NEVER)) problems.push(`${file}: must never be published`);
    if (/(^|\/)report\.(json|md)$/.test(file) && file !== "data/report.json" && file !== "data/report.md") problems.push(`${file}: a build report outside data/`);
  }
  if (files.length > HOST_FILE_LIMIT) problems.push(`${files.length} files, over the ${HOST_FILE_LIMIT} its host takes`);
  const javaScript = appJavaScriptKb(site);
  if (javaScript > APP_JAVASCRIPT_BUDGET_KB) {
    problems.push(`assets/: the app's JavaScript is ${javaScript.toFixed(2)} kB gzip, over its budget of ${APP_JAVASCRIPT_BUDGET_KB} kB`);
  }
  const firstView = firstViewJavaScriptKb(site);
  if (firstView > FIRST_VIEW_JAVASCRIPT_BUDGET_KB) {
    problems.push(`assets/: the JavaScript of a first view is ${firstView.toFixed(2)} kB gzip, over its budget of ${FIRST_VIEW_JAVASCRIPT_BUDGET_KB} kB`);
  }
  if (!files.includes("data/version.json")) return problems;

  const data = join(site, "data");
  const version = readJson(join(data, "version.json"));
  if (typeof version.manifest !== "string" || !/^c\/[0-9a-f]{16}\/manifest\.json$/.test(version.manifest)) {
    problems.push("data/version.json: names no valid manifest");
    return problems;
  }
  if (!existsSync(join(data, version.manifest))) {
    problems.push(`data/${version.manifest}: named by version.json but missing`);
    return problems;
  }
  const before = problems.length;
  checkBuild(data, version.manifest, problems);
  if (problems.length === before && files.includes("index.html")) checkEntryPages(site, files, problems);
  if (process.env.DROID_ATLAS_RELEASE === "1") checkProjectAddress(data, version.manifest, problems);
  for (const other of files.filter((f) => /^data\/c\/[0-9a-f]{16}\/manifest\.json$/.test(f) && f !== `data/${version.manifest}`)) {
    checkBuild(data, other.slice("data/".length), problems);
  }
  if (!files.some((f) => f.startsWith("data/licenses/"))) problems.push("data/licenses/: empty");
  return problems;
}

/** Copies the app build into `out` (emptied first) with the third-party notice, writes the entry pages, then checks it. */
export async function assembleSite({ appDist, thirdParty, out, siteUrl = null, cardStore = null, log = () => undefined }) {
  if (!existsSync(join(appDist, "index.html"))) throw new Error(`${appDist}: no index.html; build the app first`);
  rmSync(out, { recursive: true, force: true });
  cpSync(appDist, out, { recursive: true, verbatimSymlinks: true });
  copyFileSync(thirdParty, join(out, "third-party-licenses.txt"));
  log(describeEntryPages(await writeEntryPages(out, siteUrl, cardStore)));
  return checkSite(out);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: { "app-dist": { type: "string" }, "third-party": { type: "string" }, out: { type: "string" }, "check-only": { type: "string" }, "site-url": { type: "string" }, "card-store": { type: "string" } },
  });
  let problems;
  let site;
  if (values["check-only"]) {
    site = resolve(values["check-only"]);
    problems = checkSite(site);
  } else if (values["app-dist"] && values["third-party"] && values.out) {
    site = values.out;
    problems = await assembleSite({ appDist: values["app-dist"], thirdParty: values["third-party"], out: site, siteUrl: values["site-url"] || null, cardStore: values["card-store"] || null, log: (line) => process.stderr.write(`${line}\n`) });
  } else {
    process.stderr.write("usage: assemble-site.mjs --app-dist <dir> --third-party <file> --out <dir> [--site-url <https://…/>] [--card-store <dir>]\n       assemble-site.mjs --check-only <site dir>\n");
    process.exit(2);
  }
  for (const problem of problems) process.stderr.write(`${problem}\n`);
  process.stderr.write(`app JavaScript: ${appJavaScriptKb(site).toFixed(2)} kB gzip of ${APP_JAVASCRIPT_BUDGET_KB} kB; a first view needs ${firstViewJavaScriptKb(site).toFixed(2)} of ${FIRST_VIEW_JAVASCRIPT_BUDGET_KB} kB\n`);
  if (existsSync(join(site, "index.html")) && !writtenAddress(site) && !problems.includes(NO_ADDRESS)) process.stderr.write(`note: ${NO_ADDRESS}\n`);
  process.stderr.write(problems.length ? `site is not fit to publish: ${problems.length} problem(s)\n` : "site complete\n");
  process.exitCode = problems.length ? 1 : 0;
}
