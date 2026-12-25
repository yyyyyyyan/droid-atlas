/*
 * Applies the stored theme and density before the first paint, so a manual
 * override never flashes the other theme. A separate file because the
 * Content-Security-Policy allows no inline script. Everything it sets is set
 * again by src/state/settings.ts once the app runs.
 *
 * It also asks for the catalog's version and manifest, which the app would
 * otherwise ask for one after the other once its own script has arrived
 * (src/catalog/early.ts).
 */
(function () {
  var theme = "system";
  var density = "comfortable";
  try {
    var stored = JSON.parse(localStorage.getItem("droid-atlas:v1:settings") || "null");
    if (stored && stored.v === 1) {
      if (stored.theme === "light" || stored.theme === "dark") theme = stored.theme;
      if (stored.density === "compact") density = "compact";
    }
  } catch (error) {
    /* Unreadable settings: the defaults stand. */
  }
  var dark = theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : theme === "dark";
  var root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";
  root.dataset.density = density;
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", dark ? "#000000" : "#fbfaf8");
  var scheme = document.querySelector('meta[name="color-scheme"]');
  if (scheme) scheme.setAttribute("content", dark ? "dark" : "light");

  var data = new URL("data/", document.currentScript.src).href;
  var early = {};
  var stop = window.AbortController ? new AbortController() : null;
  var nothing = function () {};
  function ask(path, cache) {
    var answer = fetch(data + path, { cache: cache, signal: stop ? stop.signal : undefined });
    answer.catch(nothing);
    early[data + path] = answer;
    return answer;
  }
  try {
    /* A page the service worker answered for renders the catalog stored on the device. */
    if (navigator.serviceWorker && navigator.serviceWorker.controller) return;
    window.atlasEarly = { answers: early, stop: stop };
    ask("version.json", "no-cache").then(function (response) {
      return response.clone().json();
    }).then(function (version) {
      if (/^c\/[0-9a-f]{16}\/manifest\.json$/.test(version.manifest)) ask(version.manifest, "default");
    }).catch(nothing);
  } catch (error) {
    /* The app asks by itself. */
  }
})();
