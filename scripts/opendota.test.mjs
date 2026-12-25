import test from "node:test";
import assert from "node:assert/strict";
import { API, RateLimitError, createClient, rateLimitWait } from "./opendota.mjs";

const reply = (status, body, headers = {}) => ({
  status,
  ok: status >= 200 && status < 300,
  headers: new Headers(headers),
  json: async () => body,
});

/** A client over canned replies, recording what it asked for and how long it waited. */
function scripted(replies, options = {}) {
  const urls = [];
  const waits = [];
  const client = createClient({
    ...options,
    fetch: async (url) => {
      urls.push(url);
      const next = replies.shift();
      if (!next) throw new Error("no reply scripted for this request");
      return next;
    },
    sleep: async (ms) => void waits.push(ms),
  });
  return { client, urls, waits };
}

test("a 429 is waited out and the same query asked again", async () => {
  const { client, urls, waits } = scripted([
    reply(429, {}, { "x-rate-limit-remaining-day": "2700" }),
    reply(200, { rows: [{ n: 1 }] }),
  ]);
  assert.deepEqual(await client.explorer("SELECT 1"), [{ n: 1 }]);
  assert.equal(urls.length, 2);
  assert.equal(urls[0], urls[1], "the query is not narrowed");
  assert.deepEqual(waits, [60_000], "long enough for the per-minute allowance to refill");
});

test("a wait does not count as query time, or the next window would shrink for nothing", async () => {
  const replies = [reply(429, {}, { "retry-after": "1" }), reply(200, { rows: [] })];
  const client = createClient({
    fetch: async () => replies.shift(),
    sleep: () => new Promise((resolve) => setTimeout(resolve, 200)),
  });
  await client.explorer("SELECT 1");
  assert.ok(client.requestMs() < 150, `${client.requestMs()}ms`);
});

test("the server's own retry-after wins over the default wait", () => {
  assert.equal(rateLimitWait(new Headers({ "retry-after": "7" })), 7000);
  assert.equal(rateLimitWait(new Headers()), 60_000);
});

test("a spent day is not waited for", async () => {
  const { client, waits } = scripted([reply(429, {}, { "x-rate-limit-remaining-day": "0" })]);
  await assert.rejects(client.getJson(`${API}/heroes`), RateLimitError);
  assert.deepEqual(waits, []);
});

test("a limit that never lifts ends as a RateLimitError, not an endless wait", async () => {
  const { client, urls } = scripted([reply(429), reply(429), reply(429)], { retries: 2 });
  await assert.rejects(client.explorer("SELECT 1"), (err) => err instanceof RateLimitError && /HTTP 429/.test(err.message));
  assert.equal(urls.length, 3);
});

test("other failures reach the caller at once, so it can narrow its window", async () => {
  const { client, waits } = scripted([reply(500), reply(200, { err: "statement timeout" }), reply(200, {})]);
  await assert.rejects(client.explorer("SELECT 1"), (err) => !(err instanceof RateLimitError) && /HTTP 500/.test(err.message));
  await assert.rejects(client.explorer("SELECT 1"), /statement timeout/);
  await assert.rejects(client.explorer("SELECT 1"), /no rows in response/);
  assert.deepEqual(waits, []);
});

test("the SQL is collapsed to one line and the key sent only when there is one", async () => {
  const keyless = scripted([reply(200, { rows: [] })]);
  await keyless.client.explorer("SELECT 1\n   FROM x");
  assert.equal(keyless.urls[0], `${API}/explorer?sql=SELECT%201%20FROM%20x`);

  const keyed = scripted([reply(200, { rows: [] })], { key: "k" });
  await keyed.client.explorer("SELECT 1");
  assert.match(keyed.urls[0], /&api_key=k$/);
});
