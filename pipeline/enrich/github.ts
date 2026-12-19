/**
 * GitHub repository facts through the GraphQL API: stars, activity, archived
 * state, the repository's current name (GitHub follows renames and transfers)
 * and whether the latest release ships an APK.
 *
 * Requests carry only repository names and the token. Results are cached in
 * one file so an offline build can reuse them.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export interface GithubRepo {
  fullName: string;
  description: string | null;
  stars: number;
  pushedAt: string;
  archived: boolean;
  homepage: string | null;
  license: string | null;
  /** `owner/name` of the repository this one was forked from. */
  forkOf: string | null;
  /** The latest release; `apkDownloads` is GitHub's download count summed over its `.apk` assets. */
  release: { tag: string; publishedAt: string; hasApk: boolean; apkDownloads: number } | null;
  /** Commit at the head of the default branch; null for an empty repository. */
  head: string | null;
  owner: { login: string; organization: boolean; avatarUrl: string | null };
}

export type GithubResult = GithubRepo | { missing: true };

/** Bumped whenever the cached shape changes, so an older cache is ignored rather than misread. */
const CACHE_VERSION = 3;

export interface GithubCache {
  version: number;
  fetchedAt: string;
  repos: Record<string, GithubResult>;
}

export interface GithubLookup {
  fetchedAt: string;
  /** Result for an `owner/name`, or undefined when it was never resolved. */
  get(slug: string): GithubResult | undefined;
  /** Requested repositories with no result, online or cached. */
  unresolved: string[];
  /** True when this run queried the API, false when it used the cache only. */
  fetched: boolean;
}

const ENDPOINT = "https://api.github.com/graphql";
const BATCH = 50;
const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;

export function githubKey(slug: string): string {
  return slug.toLowerCase();
}

function fieldsFragment(): string {
  return `nameWithOwner description stargazerCount pushedAt isArchived homepageUrl
    licenseInfo { spdxId }
    isFork parent { nameWithOwner }
    latestRelease { tagName publishedAt releaseAssets(first: 50) { nodes { name downloadCount } } }
    defaultBranchRef { target { oid } }
    owner { __typename login avatarUrl(size: 460) }`;
}

/** One GraphQL document asking for every repository in the batch under aliases r0…rN. */
export function batchQuery(slugs: string[]): string {
  const parts = slugs.map((slug, i) => {
    const [owner = "", name = ""] = slug.split("/");
    return `r${i}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${fieldsFragment()} }`;
  });
  return `query {\n${parts.join("\n")}\n}`;
}

type Json = Record<string, unknown>;

function asObject(value: unknown): Json | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;
}

function nodes(value: unknown): Json[] {
  const list = asObject(value)?.["nodes"];
  return Array.isArray(list) ? list.map(asObject).filter((n): n is Json => n !== null) : [];
}

function apkAssets(release: Json): Json[] {
  return nodes(release["releaseAssets"]).filter((a) => /\.apk$/i.test(String(a["name"] ?? "")));
}

/** Converts one GraphQL repository node into the cached shape, rejecting anything malformed. */
export function repoFromNode(node: unknown): GithubRepo | null {
  const n = asObject(node);
  if (!n || typeof n["nameWithOwner"] !== "string" || typeof n["stargazerCount"] !== "number") return null;
  const release = asObject(n["latestRelease"]);
  const text = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);
  const owner = asObject(n["owner"]);
  const head = text(asObject(asObject(n["defaultBranchRef"])?.["target"])?.["oid"]);
  return {
    fullName: n["nameWithOwner"],
    description: text(n["description"]),
    stars: n["stargazerCount"],
    pushedAt: text(n["pushedAt"]) ?? "",
    archived: n["isArchived"] === true,
    homepage: text(n["homepageUrl"]),
    license: text(asObject(n["licenseInfo"])?.["spdxId"]),
    forkOf: n["isFork"] === true ? text(asObject(n["parent"])?.["nameWithOwner"]) : null,
    release:
      release && typeof release["tagName"] === "string"
        ? {
            tag: release["tagName"],
            publishedAt: text(release["publishedAt"]) ?? "",
            hasApk: apkAssets(release).length > 0,
            apkDownloads: apkAssets(release).reduce((sum, a) => sum + (typeof a["downloadCount"] === "number" && Number.isInteger(a["downloadCount"]) && a["downloadCount"] >= 0 ? a["downloadCount"] : 0), 0),
          }
        : null,
    head: head && /^[0-9a-f]{40}$/.test(head) ? head : null,
    owner: {
      login: text(owner?.["login"]) ?? n["nameWithOwner"].split("/")[0] ?? "",
      organization: owner?.["__typename"] === "Organization",
      avatarUrl: text(owner?.["avatarUrl"]),
    },
  };
}

export function readGithubCache(path: string): GithubCache | null {
  if (!existsSync(path)) return null;
  const parsed = asObject(JSON.parse(readFileSync(path, "utf8")));
  const repos = asObject(parsed?.["repos"]);
  if (!parsed || parsed["version"] !== CACHE_VERSION || typeof parsed["fetchedAt"] !== "string" || !repos) return null;
  const checked: Record<string, GithubResult> = {};
  for (const [key, value] of Object.entries(repos)) {
    if (asObject(value)?.["missing"] === true) checked[key] = { missing: true };
    else if (asObject(value) && typeof asObject(value)?.["fullName"] === "string") checked[key] = value as GithubRepo;
  }
  return { version: CACHE_VERSION, fetchedAt: parsed["fetchedAt"], repos: checked };
}

export function githubToken(): string {
  const fromEnv = process.env["GITHUB_TOKEN"]?.trim();
  if (fromEnv) return fromEnv;
  try {
    return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    throw new Error("GitHub token unavailable: set GITHUB_TOKEN or log in with `gh auth login`");
  }
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  headers?: Pick<Headers, "get">;
  json(): Promise<unknown>;
}>;

const MAX_ATTEMPTS = 4;
/** A refresh should not exhaust its runner timeout waiting for the API. */
const RATE_WAIT_BUDGET_MS = 5 * 60_000;
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function integerHeader(headers: Pick<Headers, "get"> | undefined, name: string): number | null {
  const value = headers?.get(name);
  return value && /^\d{1,12}$/.test(value) ? Number(value) : null;
}

function graphqlErrors(body: Json | null): Json[] {
  const errors = body?.["errors"];
  return Array.isArray(errors) ? errors.map(asObject).filter((error): error is Json => error !== null) : [];
}

function isMissingRepo(error: Json): boolean {
  return error["type"] === "NOT_FOUND" && Array.isArray(error["path"]) && Boolean(error["path"][0]);
}

function isRateError(error: Json): boolean {
  return error["type"] === "RATE_LIMITED"
    || asObject(error["extensions"])?.["code"] === "RATE_LIMITED"
    || (typeof error["message"] === "string"
      && /\b(?:secondary rate limit|(?:api )?rate limit (?:already )?exceeded)\b/i.test(error["message"]));
}

function retryMetadata(response: Awaited<ReturnType<Fetch>>) {
  const remaining = integerHeader(response.headers, "x-ratelimit-remaining");
  const reset = integerHeader(response.headers, "x-ratelimit-reset") || null;
  const retryAfter = integerHeader(response.headers, "retry-after");
  const requestId = response.headers?.get("x-github-request-id") ?? "";
  const details = [
    remaining === null ? "" : `remaining=${remaining}`,
    reset === null ? "" : `reset=${reset}`,
    retryAfter === null ? "" : `retry-after=${retryAfter}s`,
    /^[A-F0-9:]{1,80}$/i.test(requestId) ? `request-id=${requestId}` : "",
  ].filter(Boolean);
  return { remaining, reset, retryAfter, suffix: details.length ? `; ${details.join(", ")}` : "" };
}

async function postWithRetry(
  fetchImpl: Fetch,
  token: string,
  query: string,
  batchLabel: string,
  budget: { remaining: number },
  wait: typeof sleep,
  log: (text: string) => void,
): Promise<Json> {
  const context = `GitHub GraphQL (${batchLabel})`;
  let delay = 0;
  let throttleCount = 0;
  let lastError = new Error(`${context}: request failed`);
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    if (delay > 0) await wait(delay);
    let response: Awaited<ReturnType<Fetch>>;
    try {
      response = await fetchImpl(ENDPOINT, {
        method: "POST",
        headers: { authorization: `bearer ${token}`, "content-type": "application/json", "user-agent": "droid-atlas-pipeline" },
        body: JSON.stringify({ query }),
      });
    } catch {
      lastError = new Error(`${context}: network request failed`);
      delay = 3000 * 2 ** attempt;
      continue;
    }

    const { remaining, reset, retryAfter, suffix } = retryMetadata(response);
    const status = `HTTP ${response.status}${suffix}`;
    if (response.status >= 500) {
      lastError = new Error(`${context}: ${status}`);
      // If a server error also specifies a wait, never retry ahead of it.
      delay = Math.max(3000 * 2 ** attempt, (retryAfter ?? 0) * 1000);
      if (delay > budget.remaining) throw lastError;
      if (attempt + 1 < MAX_ATTEMPTS) budget.remaining -= delay;
      continue;
    }
    if (!response.ok && response.status !== 403 && response.status !== 429) {
      throw new Error(`${context}: ${status}`);
    }

    const body = asObject(await response.json().catch(() => null));
    const errors = graphqlErrors(body).filter((error) => !isMissingRepo(error));
    // An ordinary 403 is not throttling, even when the remaining quota is zero.
    const isThrottled = response.status === 429
      || (response.status === 403 && ((body !== null && isRateError(body)) || errors.some(isRateError)))
      || (response.ok && errors.length > 0 && errors.every(isRateError));
    if (isThrottled) {
      lastError = new Error(`${context}: rate limited (${status})`);
      if (attempt + 1 === MAX_ATTEMPTS) throw lastError;
      if (remaining === 0 && reset === null) {
        throw new Error(`${lastError.message}; quota reset time missing; not retrying`);
      }
      const resetWait = remaining === 0 && reset !== null
        ? Math.max(0, reset * 1000 - Date.now() + 1000)
        : null;
      const serverWait = Math.max((retryAfter ?? 0) * 1000, resetWait ?? 0);
      // GitHub permits honoring its explicit timer; otherwise use at least 60s,
      // increasing the floor on repeated throttles even if the timer is short.
      const backoff = (throttleCount > 0 || (retryAfter === null && resetWait === null))
        ? 60_000 * 2 ** throttleCount
        : 0;
      throttleCount++;
      delay = Math.max(serverWait, backoff);
      if (delay > budget.remaining) {
        throw new Error(`${lastError.message}; required wait exceeds remaining retry wait budget`);
      }
      budget.remaining -= delay;
      log(`${lastError.message}; retrying in ${Math.ceil(delay / 1000)}s`);
      continue;
    }
    if (!response.ok) throw new Error(`${context}: ${status}`);
    if (!body) {
      lastError = new Error(`${context}: malformed response (${status})`);
      delay = 3000 * 2 ** attempt;
      continue;
    }
    if (errors.length > 0) {
      const type = errors[0]?.["type"];
      const category = type === "FORBIDDEN" || type === "NOT_FOUND" || type === "UNPROCESSABLE"
        ? type
        : "unexpected GraphQL error";
      throw new Error(`${context}: ${category} (${status})`);
    }
    return body;
  }
  throw lastError;
}

/** Fetches every repository in `slugs`. Repositories GitHub reports as not found are recorded as missing. */
export async function fetchGithub(slugs: string[], token: string, fetchImpl: Fetch, log: (text: string) => void, wait = sleep): Promise<Record<string, GithubResult>> {
  const results: Record<string, GithubResult> = {};
  const valid = slugs.filter((slug) => slug.split("/").length === 2 && slug.split("/").every((part) => NAME_RE.test(part)));
  for (const slug of slugs) if (!valid.includes(slug)) results[githubKey(slug)] = { missing: true };
  const budget = { remaining: RATE_WAIT_BUDGET_MS };
  const totalBatches = Math.ceil(valid.length / BATCH);
  for (let start = 0; start < valid.length; start += BATCH) {
    const batch = valid.slice(start, start + BATCH);
    const batchLabel = `batch ${start / BATCH + 1}/${totalBatches} (${batch.length} repositories)`;
    const body = await postWithRetry(fetchImpl, token, batchQuery(batch), batchLabel, budget, wait, log);
    const data = asObject(body["data"]) ?? {};
    const notFound = new Set(graphqlErrors(body).filter(isMissingRepo).map((error) => String((error["path"] as unknown[])[0])));
    batch.forEach((slug, i) => {
      const alias = `r${i}`;
      const repo = repoFromNode(data[alias]);
      if (repo) results[githubKey(slug)] = repo;
      else if (notFound.has(alias) || data[alias] === null) results[githubKey(slug)] = { missing: true };
    });
    log(`github: ${Math.min(start + BATCH, valid.length)}/${valid.length}`);
  }
  return results;
}

export interface GithubOptions {
  cacheFile: string;
  offline: boolean;
  now: () => Date;
  fetchImpl?: Fetch;
  token?: () => string;
  log?: (text: string) => void;
}

/**
 * Resolves the requested repositories. Online, every one is fetched afresh
 * and the cache is replaced; offline, the cache is the only source.
 */
export async function loadGithub(slugs: string[], options: GithubOptions): Promise<GithubLookup> {
  const unique = [...new Set(slugs.map(githubKey))].sort();
  let cache = readGithubCache(options.cacheFile);
  let fetched = false;
  if (!options.offline) {
    const fetchImpl = options.fetchImpl ?? (globalThis.fetch as unknown as Fetch);
    const token = (options.token ?? githubToken)();
    const repos = await fetchGithub(unique, token, fetchImpl, options.log ?? (() => {}));
    cache = { version: CACHE_VERSION, fetchedAt: options.now().toISOString(), repos };
    writeFileSync(options.cacheFile, JSON.stringify(cache));
    fetched = true;
  }
  const repos = cache?.repos ?? {};
  return {
    fetchedAt: cache?.fetchedAt ?? "",
    get: (slug) => repos[githubKey(slug)],
    unresolved: unique.filter((key) => !(key in repos)),
    fetched,
  };
}
