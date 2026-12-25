/**
 * The pinned questions, each with its number of apps. Search holds them all
 * and answers one in place; Saved shows the ones the person made, because
 * that is where kept things are looked for, and each leads to Search.
 */

import { useMemo } from "preact/hooks";
import { parseQuery, runQuery, storedQueryName } from "../catalog/filters.ts";
import { withParams, destinationRoot } from "../router/route.ts";
import { useServices } from "../services.ts";
import { STARTER_PINS, type Pin } from "../state/pins.ts";
import { ChipLine } from "./ChipLine.tsx";
import { Icon } from "./Icon.tsx";
import { RouteLink } from "./Link.tsx";

export interface CountedPin extends Pin {
  count: number;
}

const paramsOf = ({ q, f, sort }: Pin): Record<string, string> => ({ q, f, sort });

/** @param own leaves out the pins a first visit starts with */
export function usePins(own = false): CountedPin[] {
  const { model, vocabulary, pins } = useServices();
  const stored = pins.value.value.items;
  return useMemo(
    () => stored.filter((pin) => !own || !STARTER_PINS.some(({ id }) => id === pin.id)).flatMap((pin) => {
      const name = storedQueryName(vocabulary, paramsOf(pin), pin.name);
      return name === null ? [] : [{ ...pin, name, count: runQuery(vocabulary, model.entries, parseQuery(vocabulary, paramsOf(pin))).length }];
    }),
    [stored, vocabulary, model, own],
  );
}

/** @param onFollow answers a pin in place; without it a pin is a link to Search */
export function Pins({ pins, onFollow }: { pins: readonly CountedPin[]; onFollow?(pin: Pin): void }) {
  if (pins.length === 0) return null;
  const words = (pin: CountedPin) => (
    <>
      <Icon name="pin" size={16} />
      <span class="pin-name" dir="auto" title={pin.name}>{pin.name}</span>
      <span class="pin-count">{pin.count}</span>
    </>
  );
  return (
    <section class="pins" aria-labelledby="pins-title">
      <h2 class={onFollow ? "sr" : "overline"} id="pins-title">Pins</h2>
      <ChipLine as="plain" class="pins-line" listClass="pins-list" more={`All ${pins.length}`}>
        {pins.map((pin) => (
          <li key={pin.id}>
            {onFollow
              ? <button type="button" class="pin" onClick={() => onFollow(pin)} disabled={pin.count === 0}>{words(pin)}</button>
              : <RouteLink route={withParams(destinationRoot("search"), paramsOf(pin))} class="pin">{words(pin)}</RouteLink>}
          </li>
        ))}
      </ChipLine>
    </section>
  );
}
