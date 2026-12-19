import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchGithub, type Fetch } from "../enrich/github.ts";

const slugs = ["sample/app"];
const token = "test-token-never-log";
const app = { nameWithOwner: "sample/app", stargazerCount: 12 };

function response(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers });
}

function scenario(...responses: Response[]) {
  const seen: string[] = [];
  const waits: number[] = [];
  const logs: string[] = [];
  const fetch: Fetch = async (_url, { body }) => {
    const next = responses[seen.length];
    seen.push(body);
    assert.ok(next, "unexpected extra request");
    return next;
  };
  return {
    seen, waits, logs,
    run: () => fetchGithub(slugs, token, fetch, (line) => logs.push(line), async (ms) => { waits.push(ms); }),
  };
}

test("an explicitly throttled 403 honors Retry-After and retries the same batch", async () => {
  const s = scenario(
    response(403, { message: "You have exceeded a secondary rate limit." }, { "Retry-After": "75" }),
    response(200, { data: { r0: app } }),
  );
  const results = await s.run();
  assert.deepEqual(s.waits, [75_000]);
  assert.equal(s.seen.length, 2);
  assert.equal(s.seen[0], s.seen[1]);
  assert.equal(results["sample/app"] && "stars" in results["sample/app"] ? results["sample/app"].stars : null, 12);
});

test("a 200 GraphQL quota error waits for reset even with a shorter Retry-After", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const s = scenario(
    response(200, { errors: [{ type: "RATE_LIMITED", message: "API rate limit already exceeded" }] }, {
      "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000090", "retry-after": "30",
    }),
    response(200, { data: { r0: app } }, { "x-ratelimit-remaining": "0" }),
  );
  await s.run();
  assert.equal(s.seen.length, 2);
  assert.equal(s.waits.length, 1);
  assert.ok((s.waits[0] ?? 0) >= 90_000 && (s.waits[0] ?? 0) <= 91_000);
});

test("a bare 429 and repeated explicit throttling back off without retry timing headers", async () => {
  const s = scenario(
    response(429, null),
    response(200, { errors: [{ message: "You have exceeded a secondary rate limit." }] }),
    response(200, { data: { r0: app } }),
  );
  await s.run();
  assert.deepEqual(s.waits, [60_000, 120_000]);
});

test("ordinary 403 is terminal and includes only allowlisted diagnostics", async () => {
  const s = scenario(response(403, { message: `Resource not accessible by integration: ${token}` }, {
    "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1800000090", "x-github-request-id": "A123:BC4:DEF",
  }));
  await assert.rejects(s.run(), (error: Error) => {
    assert.match(error.message, /HTTP 403/);
    assert.match(error.message, /batch 1\/1/);
    assert.match(error.message, /A123:BC4:DEF/);
    assert.doesNotMatch(error.message, /test-token-never-log|Resource not accessible/);
    return true;
  });
  assert.equal(s.seen.length, 1);
  assert.deepEqual(s.waits, []);
});

test("unknown GraphQL errors cannot be turned into missing repositories", async () => {
  const s = scenario(response(200, {
    data: { r0: null }, errors: [{ type: "FORBIDDEN", path: ["r0"], message: "Resource not accessible" }],
  }));
  await assert.rejects(s.run(), /FORBIDDEN/);
  assert.equal(s.seen.length, 1);
  assert.deepEqual(s.waits, []);
});

test("a per-alias NOT_FOUND with exhausted remaining quota still resolves normally", async () => {
  const s = scenario(response(200, {
    data: { r0: null }, errors: [{ type: "NOT_FOUND", path: ["r0"] }],
  }, { "x-ratelimit-remaining": "0" }));
  assert.deepEqual(await s.run(), { "sample/app": { missing: true } });
  assert.deepEqual(s.waits, []);
});

test("a provider-mandated delay beyond the budget does not get retried early", async () => {
  const s = scenario(response(429, null, { "retry-after": "900" }));
  await assert.rejects(s.run(), /wait budget/i);
  assert.equal(s.seen.length, 1);
  assert.deepEqual(s.waits, []);
});

test("retrying a later batch does not replay completed requests", async () => {
  const known = Array.from({ length: 51 }, (_, i) => `sample/app${i}`);
  const first = Object.fromEntries(known.slice(0, 50).map((slug, i) => [
    `r${i}`, { nameWithOwner: slug, stargazerCount: i },
  ]));
  const calls: string[] = [];
  const waits: number[] = [];
  const replies = [
    response(200, { data: first }),
    response(403, { message: "You have exceeded a secondary rate limit." }),
    response(200, { data: { r0: { nameWithOwner: "sample/app50", stargazerCount: 50 } } }),
  ];
  const fetch: Fetch = async (_url, { body }) => {
    calls.push(body);
    const next = replies.shift();
    assert.ok(next, "unexpected extra request");
    return next;
  };
  const results = await fetchGithub(known, token, fetch, () => {}, async (ms) => { waits.push(ms); });
  assert.equal(Object.keys(results).length, 51);
  assert.equal(calls.length, 3);
  assert.notEqual(calls[0], calls[1]);
  assert.equal(calls[1], calls[2]);
  assert.deepEqual(waits, [60_000]);
});

test("an expired reset and zero Retry-After still use the secondary cooldown", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const s = scenario(
    response(403, { message: "You have exceeded a secondary rate limit." }, {
      "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1799999950", "retry-after": "0",
    }),
    response(200, { data: { r0: app } }),
  );
  await s.run();
  assert.deepEqual(s.waits, [60_000]);
});
