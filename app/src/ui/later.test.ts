import { describe, expect, test, vi } from "vitest";
import { bringParts, later } from "./later.ts";

describe("a part of the app that comes after the first view", () => {
  test("is asked for once, however often it is wanted", async () => {
    const load = vi.fn(async () => "drawing");
    const drawing = later(load);
    expect(drawing.part.value).toBeNull();
    await Promise.all([drawing.bring(), drawing.bring()]);
    bringParts();
    expect(drawing.part.value).toBe("drawing");
    expect(load).toHaveBeenCalledTimes(1);
  });

  test("says that it failed, and can be asked for again", async () => {
    const load = vi.fn<() => Promise<string>>().mockRejectedValueOnce(new TypeError("gone")).mockResolvedValueOnce("drawing");
    const drawing = later(load);
    await drawing.bring();
    expect([drawing.part.value, drawing.failed.value]).toEqual([null, true]);
    await drawing.bring();
    expect([drawing.part.value, drawing.failed.value]).toEqual(["drawing", false]);
  });
});
