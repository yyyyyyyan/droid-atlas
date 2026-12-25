/** The version file a development address asks for: `?catalog=fixture` is `version.fixture.json`. The app and the development server both go by this; a built site has one catalog. */
export function versionFile(search: string): string {
  const requested = new URLSearchParams(search).get("catalog") ?? "";
  return /^[a-z0-9-]+$/.test(requested) ? `version.${requested}.json` : "version.json";
}
