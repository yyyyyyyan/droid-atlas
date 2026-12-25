/**
 * On the synthetic catalog every journey runs. A journey skips where a layout
 * is not its own or where the day's catalog lacks a shape, and one skipped in
 * every layout has tested nothing: on the catalog that is made to hold every
 * shape the run then fails and names it.
 */

import type { Reporter, TestCase } from "@playwright/test/reporter";
import { SYNTHETIC } from "./pick.ts";

const LAYOUTS = ["phone", "desktop"];

export default class Ran implements Reporter {
  private readonly tests = new Map<string, TestCase[]>();

  onTestEnd(test: TestCase): void {
    const [, project = "", ...path] = test.titlePath();
    if (LAYOUTS.includes(project)) this.tests.set(path.join(" › "), [...(this.tests.get(path.join(" › ")) ?? []), test]);
  }

  async onEnd(): Promise<{ status: "failed" } | undefined> {
    if (!SYNTHETIC) return undefined;
    const never = [...this.tests].filter(([, runs]) => runs.length === LAYOUTS.length && runs.every((run) => run.results.at(-1)?.status === "skipped"));
    for (const [title, runs] of never) console.error(`Skipped in every layout on the synthetic catalog: ${title} (${runs[0]?.annotations.find(({ type }) => type === "skip")?.description ?? "no reason"})`);
    return never.length > 0 ? { status: "failed" } : undefined;
  }
}
