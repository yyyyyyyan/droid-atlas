/**
 * Search: the fast path to a known app and the instrument for narrowing.
 * One field over the whole catalog, results as you type with name matches
 * first, every filter combinable, and pins for the questions worth keeping.
 *
 * While a query is being typed on a phone, nothing stands between the field
 * and the results: the pins and the tools row are put away and come back when
 * the field is left. Leaving the field is not always possible without knowing
 * how (closing the keyboard with Back keeps the focus where it was), so the
 * field carries its own Filters button for as long as the row is away.
 */

import { signal } from "@preact/signals";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import { isEmptyQuery, parseQuery, type Query } from "../catalog/filters.ts";
import { isWide, useServices } from "../services.ts";
import type { Pin } from "../state/pins.ts";
import { CategoryHits } from "../ui/CategoryHits.tsx";
import { AppList, openFilters, useListQuery } from "../ui/AppList.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Pins, usePins } from "../ui/Pins.tsx";
import { PinToggle } from "../ui/PinToggle.tsx";
import { Tip } from "../ui/Tip.tsx";
import { resultSet } from "../ui/results.ts";
import { StoreNotice } from "../ui/StoreNotice.tsx";
import { keyboardOpen } from "../ui/keyboard.ts";
import { createTypingTracker } from "../ui/typing.ts";
import { onGestureLost } from "../ui/gesture-lost.ts";

/** Incremented to ask the search field to take focus: by the bottom bar, the "/" key, and arrival on the view. */
export const searchFocusRequest = signal(0);

export function focusSearch(): void {
  searchFocusRequest.value += 1;
}

/** The last request acted on. Arriving by Back, Forward or a reload makes no request, so the keyboard stays down. */
let handledFocusRequest = 0;

/** The number of results, shown inside the field while typing. A component of its own so a new count redraws only itself. */
function FoundCount() {
  const found = resultSet.value?.ids.length ?? null;
  return found === null ? null : <span class="search-count" aria-hidden="true">{found.toLocaleString("en")}</span>;
}

export function Search() {
  const { model, vocabulary, pins, navigation } = useServices();
  const { query, apply } = useListQuery();
  const inputRef = useRef<HTMLInputElement>(null);
  const request = searchFocusRequest.value;
  const [focused, setFocused] = useState(false);
  const tracker = useMemo(() => createTypingTracker(setFocused), []);

  useEffect(() => {
    const down = (): void => tracker.pointer(true);
    const up = (): void => tracker.pointer(false);
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    const stopTracking = onGestureLost(up);
    return () => {
      stopTracking();
      tracker.dispose();
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
    };
  }, [tracker]);

  useEffect(() => {
    if (request === handledFocusRequest) return;
    handledFocusRequest = request;
    if (navigation.peek().route.params.app) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [request]);

  const pinList = usePins();

  const follow = (pin: Pin): void => {
    const next: Query = parseQuery(vocabulary, { q: pin.q, f: pin.f, sort: pin.sort });
    apply(next);
    window.scrollTo(0, 0);
  };

  const focusFirstResult = (): void => {
    document.querySelector<HTMLElement>(".view-search .cat-hit, .view-search .rows .row-link")?.focus();
  };

  const idle = isEmptyQuery(query);
  /* The compact bar makes room for the keyboard, so it follows the keyboard: Back puts the keyboard away with the focus still in the field, and the full bar has to return then. */
  const typing = focused && keyboardOpen.value && query.text !== "" && !isWide.value;

  return (
    <div class="view view-list view-search place">
      <header class="search-head">
        <h1 class="sr">Search</h1>
        <form
          class="search-form"
          role="search"
          onSubmit={(event) => { event.preventDefault(); inputRef.current?.blur(); }}
          onFocusIn={() => tracker.focus()}
          onFocusOut={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node) || !event.currentTarget.contains(next)) tracker.blur();
          }}
        >
          <label class="search-field" for="search-input">
            <Icon name="search" size={20} />
            <input
              ref={inputRef}
              id="search-input"
              type="search"
              name="q"
              value={query.text}
              placeholder="Name, package, what it does…"
              autocomplete="off"
              autocapitalize="off"
              spellcheck={false}
              enterkeyhint="search"
              aria-label="Search the catalog"
              aria-keyshortcuts="/"
              onInput={(event) => apply({ ...query, text: event.currentTarget.value }, { settle: true })}
              onKeyDown={(event) => {
                if (event.key !== "ArrowDown" || event.altKey || event.ctrlKey || event.metaKey) return;
                event.preventDefault();
                focusFirstResult();
              }}
            />
          </label>
          {typing && <FoundCount />}
          {typing && (
            <button type="button" class="icon-btn" aria-haspopup="dialog" onClick={openFilters}>
              <Icon name="filter" size={20} /><span class="sr">Filters</span><Tip text="Filters" at="end" />
            </button>
          )}
          {query.text && (
            <button type="button" class="icon-btn" aria-label="Clear search" onClick={() => { apply({ ...query, text: "" }); inputRef.current?.focus({ preventScroll: true }); }}>
              <Icon name="close" size={20} /><Tip text="Clear" at="end" />
            </button>
          )}
        </form>
      </header>

      {idle && <StoreNotice store={pins} what="pinned queries" fresh="the starter pins" />}
      {idle && <Pins pins={pinList} onFollow={follow} />}

      <AppList
        label="Search results"
        scope={model.entries}
        mixed
        quiet={typing}
        stripStart={!idle && <PinToggle query={query} />}
      >
        <CategoryHits text={query.text} />
      </AppList>
    </div>
  );
}
