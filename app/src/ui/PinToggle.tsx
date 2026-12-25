/**
 * Keeps the question a list answers among the pins of Search, or takes it
 * away again. `query` is the whole question, with what the page itself stands
 * for (`pinnedQuery`), so the pin opens in Search with the same apps.
 */

import { useMemo } from "preact/hooks";
import { describeQuery, parseQuery, queryId, queryParams, type Query } from "../catalog/filters.ts";
import { announce, useServices } from "../services.ts";
import { addPin, removePin } from "../state/pins.ts";
import { Icon } from "./Icon.tsx";

export function PinToggle({ query }: { query: Query }) {
  const { vocabulary, pins } = useServices();
  const stored = pins.value.value.items;
  const pinned = useMemo(() => {
    const id = queryId(query);
    return stored.find((pin) => queryId(parseQuery(vocabulary, { q: pin.q, f: pin.f, sort: pin.sort })) === id) ?? null;
  }, [stored, query, vocabulary]);
  const toggle = (): void => {
    if (pinned) {
      removePin(pins, pinned.id);
      announce("Pin removed");
      return;
    }
    const params = queryParams(query);
    addPin(pins, { id: `pin-${Date.now().toString(36)}`, name: describeQuery(vocabulary, query), q: params.q ?? "", f: params.f ?? "", sort: params.sort ?? "" });
    announce("Query pinned");
  };
  return (
    <button type="button" class={`tchip tchip-pin${pinned ? " is-on" : ""}`} aria-pressed={pinned !== null} onClick={toggle}>
      <Icon name="pin" size={14} filled={pinned !== null} />{pinned ? "Pinned" : "Pin"}
    </button>
  );
}
