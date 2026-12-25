/**
 * Every app, asked for by pressing the place on a drawn phone where it should
 * show: the phone, and with it the list the choices make, which is the list of
 * all apps in every other way. On a wide screen the two stand side by side.
 */

import { useMemo } from "preact/hooks";
import { QUESTION } from "../catalog/abilities.ts";
import { ALL_APPS } from "../router/route.ts";
import { useServices } from "../services.ts";
import { AppList, nounsFor, useListQuery } from "../ui/AppList.tsx";
import { PlaceHead } from "../ui/LevelHead.tsx";
import { LevelSwitch } from "../ui/LevelSwitch.tsx";
import { RouteLink } from "../ui/Link.tsx";
import { Phone } from "../ui/Phone.tsx";

export function PhoneLevel() {
  const { model } = useServices();
  const { query, apply } = useListQuery();
  const apps = useMemo(() => model.entries.filter((entry) => !entry.resource), [model]);
  const head = <PlaceHead title={QUESTION}><LevelSwitch to="list" /></PlaceHead>;
  if (!model.abilities) {
    return (
      <div class="view view-list place">
        {head}
        <div class="status"><div class="status-inner">
          <p class="status-title">This catalog doesn’t say what its apps do</p>
          <div class="status-actions"><RouteLink route={ALL_APPS} mode="replace" class="btn">See all apps</RouteLink></div>
        </div></div>
      </div>
    );
  }
  return (
    <div class="view view-list view-phone place">
      {head}
      <div class="ph-split">
        <Phone scope={apps} query={query} apply={apply} />
        <AppList label="All apps" scope={apps} asked mixed {...nounsFor(apps)} />
      </div>
    </div>
  );
}
