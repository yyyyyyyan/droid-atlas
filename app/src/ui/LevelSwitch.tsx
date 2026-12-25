/**
 * The way between the two forms of one question: the list of all apps, and
 * the drawn phone. Each takes the other's place with the choices kept, so
 * Back leads to where the reader came from.
 */

import { ALL_APPS, PHONE, withoutSheet, type Route } from "../router/route.ts";
import { useServices } from "../services.ts";
import { Icon } from "./Icon.tsx";
import { RouteLink } from "./Link.tsx";
import { Tip } from "./Tip.tsx";

/** The other form's address with the choices of this one. */
export function useOther(to: "list" | "phone"): Route {
  const { params } = withoutSheet(useServices().navigation.value.route);
  return { path: (to === "list" ? ALL_APPS : PHONE).path, params };
}

export function LevelSwitch({ to }: { to: "list" | "phone" }) {
  const route = useOther(to);
  const label = to === "list" ? "Show as a list" : "Show on a phone";
  return (
    <span class="head-switch">
      <RouteLink route={route} mode="replace" class="icon-btn" aria-label={label}>
        <Icon name={to === "list" ? "rows" : "phone"} /><Tip text={label} at="end" />
      </RouteLink>
    </span>
  );
}
