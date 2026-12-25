import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "vite";
import { expect, test } from "vitest";
import type { App } from "../../schema/catalog.ts";
import { splitParts } from "../src/catalog/fixture-parts.ts";
import { app, catalog, listing } from "../src/catalog/fixtures.ts";
import { entryAddresses, pageTemplate } from "./shell.ts";

type Get = (path: string) => Promise<Response>;

/** Runs the development server over a `public/data` that holds each of these catalogs under its version file. */
async function serving(catalogs: Readonly<Record<string, App[]>>, use: (get: Get) => Promise<void>): Promise<void> {
  const publicDir = mkdtempSync(join(tmpdir(), "public-"));
  const write = (path: string, content: unknown): void => {
    mkdirSync(dirname(join(publicDir, path)), { recursive: true });
    writeFileSync(join(publicDir, path), JSON.stringify(content));
  };
  for (const [at, [versionFile, apps]] of Object.entries(catalogs).entries()) {
    const parts = splitParts(catalog({ apps }));
    const files: Record<string, [role: string, content: unknown]> = {
      "atlas.json": ["atlas", parts.atlas], "github.json": ["github", parts.github],
      ...Object.fromEntries(parts.sources.map((part) => [`${part.info.id}.json`, ["source", part]])),
    };
    for (const [name, [, content]] of Object.entries(files)) write(`data/c/${at}/${name}`, content);
    write(`data/c/${at}/manifest.json`, { files: Object.entries(files).map(([path, [role]]) => ({ path, role })) });
    write(`data/${versionFile}`, { manifest: `c/${at}/manifest.json` });
  }
  const server = await createServer({
    configFile: false, root: join(import.meta.dirname, ".."), publicDir, base: "./", appType: "mpa", logLevel: "silent",
    plugins: [pageTemplate(), entryAddresses()], server: { host: "127.0.0.1", port: 0, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
  });
  try {
    await server.listen();
    const { port } = server.httpServer?.address() as AddressInfo;
    await use((path) => fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept: "text/html" } }));
  } finally {
    await server.close();
    rmSync(publicDir, { recursive: true });
  }
}

const [category] = catalog().categories;
const named = (id: string, name: string): App => app({ id, name, listings: [listing({ name })], category: category?.id ?? "", region: category?.region ?? "" });

test("the development server shows a name such as %MODE% as it is written, and starts the app on the page", () => serving({ "version.json": [named("org.a", "%MODE% %PRODUCT_NAME%")] }, async (get) => {
  const page = await get("/app/org.a");
  const html = await page.text();
  expect(page.status).toBe(200);
  expect(html).toContain('<h1 dir="auto">%MODE% %PRODUCT_NAME%</h1>');
  expect(html).toContain("<title>%MODE% %PRODUCT_NAME% · ");
  expect(html).toContain('src="/src/main.tsx"');
  const missing = await get("/app/org.none");
  expect(missing.status).toBe(404);
  expect(await missing.text()).not.toContain("<script type=\"module\"");
}));

test("the development server writes a page from the catalog the address asks for, as the app does", () => serving({ "version.json": [named("org.a", "Real")], "version.fixture.json": [named("org.b", "Invented")] }, async (get) => {
  const page = await get("/app/org.b?catalog=fixture");
  expect(page.status).toBe(200);
  expect(await page.text()).toContain('<h1 dir="auto">Invented</h1>');
  expect((await get("/app/org.a?catalog=fixture")).status).toBe(404);
  expect((await get("/app/org.b")).status).toBe(404);
  expect((await get("/app/org.a?catalog=../version")).status, "not a name: the ordinary catalog, as in the app").toBe(200);
}));

test("a catalog that stands alone under a name of its own has its pages too", () => serving({ "version.fixture.json": [named("org.b", "Invented")] }, async (get) => {
  expect((await get("/app/org.b?catalog=fixture")).status).toBe(200);
}));
