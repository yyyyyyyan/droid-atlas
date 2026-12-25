/**
 * The answers `public/theme.js` has asked for while the app's script was
 * still on its way: the catalog's version and its manifest. Without this each
 * is a round trip of its own, spent after the script has arrived.
 */

import type { Fetch } from "./load.ts";

interface Early {
  answers: Record<string, Promise<Response> | undefined>;
  stop: AbortController | null;
}

declare global {
  interface Window {
    atlasEarly?: Early;
  }
}

/** `fetcher`, answering from what was asked for early. An early answer is used once, so trying again asks again, and one that failed is asked for anew. A caller that gives up ends the early requests too: one left open would hold back the next try. */
export function withEarly(fetcher: Fetch, early: Early = window.atlasEarly ?? { answers: {}, stop: null }): Fetch {
  return (url, init) => {
    const asked = early.answers[url];
    if (!asked) return fetcher(url, init);
    delete early.answers[url];
    const answer = asked.catch(() => fetcher(url, init));
    const signal = init?.signal;
    if (!signal) return answer;
    return Promise.race([answer, new Promise<never>((_resolve, reject) => {
      signal.addEventListener("abort", () => {
        reject(signal.reason);
        early.stop?.abort();
      }, { once: true });
    })]);
  };
}
