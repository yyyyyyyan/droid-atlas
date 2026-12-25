/**
 * The way from the drawn phone to the list its choices make, on a phone,
 * where the drawing fills the screen: a button above the bottom bar, in the
 * filter panel's words, while a choice is in force and the list is out of
 * view. It says the count and no more, and is no live region: the sentence
 * over the list is one already.
 */

import { useEffect, useState } from "preact/hooks";
import { plural } from "../lib/format.ts";
import { isWide } from "../services.ts";

const listOnPage = (): HTMLElement | null => document.querySelector<HTMLElement>(".view-phone .list");

/** Brings the list, which opens with its sentence, to the top of the screen, and gives it the focus. */
export function showList(): void {
  listOnPage()?.focus({ preventScroll: true });
  /* After the choice that came with the press is laid out: it changes the list's height above the rows. */
  requestAnimationFrame(() => {
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    listOnPage()?.scrollIntoView({ block: "start", behavior: calm ? "instant" : "smooth" });
  });
}

/** @param count apps the list holds; undefined while nothing is chosen on the phone */
export function ShowList({ count }: { count: number | undefined }) {
  const [near, setNear] = useState(true);
  const wide = isWide.value;
  useEffect(() => {
    const list = listOnPage();
    if (wide || !list) return undefined;
    const observer = new IntersectionObserver(([entry]) => {
      const here = entry?.isIntersecting ?? true;
      /* The button goes; a reader who scrolled with it in focus goes on from the list. */
      if (here && document.activeElement?.closest(".ph-show")) list.focus({ preventScroll: true });
      setNear(here);
    }, { rootMargin: "0px 0px -40% 0px" });
    observer.observe(list);
    return () => observer.disconnect();
  }, [wide]);
  if (wide || near || count === undefined) return null;
  return (
    <div class="ph-show">
      <button type="button" class="btn btn-strong" onClick={showList}>{count === 0 ? "No apps match" : `Show ${plural(count, "app")}`}</button>
    </div>
  );
}
