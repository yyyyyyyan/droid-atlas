import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createServer } from "vite";
import { expect, test } from "vitest";
import { splitParts } from "../src/catalog/fixture-parts.ts";
import { app, catalog, listing } from "../src/catalog/fixtures.ts";
import { entryAddresses, pageTemplate } from "./shell.ts";

test("the development server shows a name such as %MODE% as it is written, and starts the app on the page", async () => {
  const publicDir = mkdtempSync(join(tmpdir(), "public-"));
  const base = catalog();
  const [category] = base.categories;
  const parts = splitParts(catalog({ apps: [app({ id: "org.a", name: "%MODE% %PRODUCT_NAME%", listings: [listing({ name: "%MODE% %PRODUCT_NAME%" })], category: category?.id ?? "", region: category?.region ?? "" })] }));
  const files: Record<string, [role: string, content: unknown]> = {
    "atlas.json": ["atlas", parts.atlas], "github.json": ["github", parts.github],
    ...Object.fromEntries(parts.sources.map((part) => [`${part.info.id}.json`, ["source", part]])),
  };
  const write = (path: string, content: unknown): void => {
    mkdirSync(dirname(join(publicDir, path)), { recursive: true });
    writeFileSync(join(publicDir, path), JSON.stringify(content));
  };
  for (const [name, [, content]] of Object.entries(files)) write(`data/c/0/${name}`, content);
  write("data/c/0/manifest.json", { files: Object.entries(files).map(([path, [role]]) => ({ path, role })) });
  write("data/version.json", { manifest: "c/0/manifest.json" });
  const server = await createServer({
    configFile: false, root: join(import.meta.dirname, ".."), publicDir, base: "./", appType: "mpa", logLevel: "silent",
    plugins: [pageTemplate(), entryAddresses()], server: { host: "127.0.0.1", port: 0, watch: null, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
  });
  try {
    await server.listen();
    const { port } = server.httpServer?.address() as AddressInfo;
    const get = (path: string): Promise<Response> => fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept: "text/html" } });
    const page = await get("/app/org.a");
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).toContain('<h1 dir="auto">%MODE% %PRODUCT_NAME%</h1>');
    expect(html).toContain("<title>%MODE% %PRODUCT_NAME% · ");
    expect(html).toContain('src="/src/main.tsx"');
    const missing = await get("/app/org.none");
    expect(missing.status).toBe(404);
    expect(await missing.text()).not.toContain("<script type=\"module\"");
  } finally {
    await server.close();
    rmSync(publicDir, { recursive: true });
  }
});
