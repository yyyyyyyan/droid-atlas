/**
 * Keeps the question a list answers among the pins of Search, or takes it
 * away again. A list that stands for something itself (a category, a filter's
 * page) hands that over in `implied`, so the pin holds the whole question and
 * opens in Search with the same apps.
 */

import { useMemo } from "preact/hooks";
import { describeQuery, parseQuery, queryId, queryParams, type Query } from "../catalog/filters.ts";
import { announce, useServices } from "../services.ts";
import { addPin, removePin } from "../state/pins.ts";
import { Icon } from "./Icon.tsx";

export function PinToggle({ query, implied = [] }: { query: Query; implied?: readonly string[] }) {
  const { vocabulary, pins } = useServices();
  const stored = pins.value.value.items;
  const whole = useMemo(
    () => parseQuery(vocabulary, { q: query.text, f: [...implied, ...query.filters].join(","), sort: query.sort ?? "" }),
    [vocabulary, query, implied.join(",")],
  );
  const pinned = useMemo(() => {
    const id = queryId(whole);
    return stored.find((pin) => queryId(parseQuery(vocabulary, { q: pin.q, f: pin.f, sort: pin.sort })) === id) ?? null;
  }, [stored, whole, vocabulary]);
  const toggle = (): void => {
    if (pinned) {
      removePin(pins, pinned.id);
      announce("Pin removed");
      return;
    }
    const params = queryParams(whole);
    addPin(pins, { id: `pin-${Date.now().toString(36)}`, name: describeQuery(vocabulary, whole), q: params.q ?? "", f: params.f ?? "", sort: params.sort ?? "" });
    announce("Query pinned");
  };
  return (
    <button type="button" class={`tchip tchip-pin${pinned ? " is-on" : ""}`} aria-pressed={pinned !== null} onClick={toggle}>
      <Icon name="pin" size={14} filled={pinned !== null} />{pinned ? "Pinned" : "Pin"}
    </button>
  );
}
