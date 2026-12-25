/**
 * On the synthetic catalog the journeys of what an app should do all run. One
 * skips where a layout is not its own or where the day's catalog lacks a
 * shape, and one skipped in every layout has tested nothing: on the catalog
 * made to hold every such shape the run then fails and names it. Journeys that
 * need a larger catalog than that one are not asked.
 */

import type { Reporter, TestCase } from "@playwright/test/reporter";
import { SYNTHETIC } from "./pick.ts";

const LAYOUTS = ["phone", "desktop"];
const JOURNEYS: readonly string[] = ["abilities", "first-visit", "phone", "entry-pages", "obtainium-export"];
/** What the synthetic catalog is too small for. */
const TOO_SMALL = "no list taller than a screen";

export default class Ran implements Reporter {
  private readonly tests = new Map<string, TestCase[]>();

  onTestEnd(test: TestCase): void {
    const [, project = "", ...path] = test.titlePath();
    if (LAYOUTS.includes(project) && JOURNEYS.some((name) => test.location.file.endsWith(`/journeys/${name}.spec.ts`))) this.tests.set(path.join(" › "), [...(this.tests.get(path.join(" › ")) ?? []), test]);
  }

  async onEnd(): Promise<{ status: "failed" } | undefined> {
    if (!SYNTHETIC) return undefined;
    const never = [...this.tests].filter(([, runs]) => runs.length === LAYOUTS.length && runs.every((run) => run.results.at(-1)?.status === "skipped" && !run.annotations.some(({ description }) => description === TOO_SMALL)));
    for (const [title, runs] of never) console.error(`Skipped in every layout on the synthetic catalog: ${title} (${runs[0]?.annotations.find(({ type }) => type === "skip")?.description ?? "no reason"})`);
    return never.length > 0 ? { status: "failed" } : undefined;
  }
}
