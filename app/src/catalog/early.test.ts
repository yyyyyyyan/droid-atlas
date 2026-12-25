import { describe, expect, test, vi } from "vitest";
import { withEarly } from "./early.ts";

const URL_OF_VERSION = "https://atlas.example/data/version.json";

describe("what was asked for before the app's script arrived", () => {
  test("is used once, and a second try asks again", async () => {
    const fetcher = vi.fn(async () => new Response("later"));
    const fetchEarly = withEarly(fetcher, { answers: { [URL_OF_VERSION]: Promise.resolve(new Response("early")) }, stop: null });
    expect(await (await fetchEarly(URL_OF_VERSION)).text()).toBe("early");
    expect(fetcher).not.toHaveBeenCalled();
    expect(await (await fetchEarly(URL_OF_VERSION)).text()).toBe("later");
  });

  test("is asked for anew when it failed", async () => {
    const fetcher = vi.fn(async () => new Response("later"));
    const fetchEarly = withEarly(fetcher, { answers: { [URL_OF_VERSION]: Promise.reject(new TypeError("Failed to fetch")) }, stop: null });
    expect(await (await fetchEarly(URL_OF_VERSION)).text()).toBe("later");
  });

  test("is given up on when the caller does, so a server that never answers is no endless wait", async () => {
    const controller = new AbortController();
    const stop = new AbortController();
    const pending = withEarly(vi.fn(), { answers: { [URL_OF_VERSION]: new Promise<Response>(() => undefined) }, stop })(URL_OF_VERSION, { signal: controller.signal });
    controller.abort(new DOMException("Nothing arrived", "TimeoutError"));
    await expect(pending).rejects.toThrow("Nothing arrived");
    expect(stop.signal.aborted).toBe(true);
  });

  test("leaves every other address to the network", async () => {
    const fetcher = vi.fn(async () => new Response("part"));
    await withEarly(fetcher, { answers: {}, stop: null })("https://atlas.example/data/c/0/atlas.json", { cache: "no-cache" });
    expect(fetcher).toHaveBeenCalledWith("https://atlas.example/data/c/0/atlas.json", { cache: "no-cache" });
  });
});
