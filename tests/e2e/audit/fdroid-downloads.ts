/** Independent oracle for the F-Droid metrics publication (not the pipeline's implementation). */
import { readFileSync } from "node:fs";
import { join } from "node:path";

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonObject : null;
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** Recompute from the cached server indexes and weekly files, not the emitted period.
 * The date range can enclose a missing week; only complete weeks common to all
 * active first-party servers are counted. The cache retains six advertised weeks.
 */
export function expectedFdroidDownloads(metrics: string, generatedAt: string): { period: { from: string; to: string }; hits: Map<string, number> } | null {
  const active: Map<string, { first: string; last: string; paths: JsonObject }>[] = [];
  const cutoff = Date.parse(generatedAt) - 365 * 86_400_000;
  for (const server of ["http01.fdroid.net", "http02.fdroid.net", "http03.fdroid.net", "http04.fdroid.net"]) {
    const index = readJson(join(metrics, server + ".index.json"));
    if (!Array.isArray(index)) continue;
    const names = index.filter((n): n is string => typeof n === "string" && /^\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort().slice(-6);
    const complete = new Map<string, { first: string; last: string; paths: JsonObject }>();
    for (const name of names) {
      const data = object(readJson(join(metrics, server + "." + name)));
      const first = typeof data?.firstProcessedDate === "string" ? Date.parse(data.firstProcessedDate) : NaN;
      const last = typeof data?.lastProcessedDate === "string" ? Date.parse(data.lastProcessedDate) : NaN;
      const paths = object(data?.paths);
      if (!paths || !Number.isFinite(first) || !Number.isFinite(last) || last - first < 5.5 * 86_400_000) continue;
      complete.set(name, { first: new Date(first).toISOString().slice(0, 10), last: new Date(last).toISOString().slice(0, 10), paths });
    }
    // A server without a complete week in the preceding year is inactive.
    if ([...complete.values()].some(w => Date.parse(w.last) > cutoff)) active.push(complete);
  }
  if (!active.length) return null;

  const common = [...(active[0]?.keys() ?? [])].filter(name => active.every(server => server.has(name))).sort().slice(-4);
  if (!common.length) return null;
  const days: string[] = [];
  const hits = new Map<string, number>();
  for (const name of common) for (const server of active) {
    const week = server.get(name)!;
    days.push(week.first, week.last);
    for (const [path, record] of Object.entries(week.paths)) {
      const pkg = /^\/(?:repo|archive)\/([A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+)_\d{1,12}\.apk$/.exec(path)?.[1];
      const n = object(record)?.hits;
      if (pkg && typeof n === "number" && Number.isInteger(n) && n > 0) hits.set(pkg, (hits.get(pkg) ?? 0) + n);
    }
  }
  days.sort();
  return { period: { from: days[0]!, to: days.at(-1)! }, hits };
}
