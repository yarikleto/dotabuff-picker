/**
 * The OpenDota API as the collectors use it: plain JSON endpoints and the SQL
 * explorer, with rate limits waited out.
 *
 * OpenDota allows a keyless caller 60 calls a minute, and one explorer query
 * is charged as ten, so about six fit. `npm run refresh` runs the OpenDota
 * steps back to back, which means a step can start with the minute already
 * spent by the one before it. A 429 is therefore about time, not about the
 * query: asking for less, sooner, only fails again.
 */

export const API = "https://api.opendota.com/api";

/** Still limited after waiting, or out of calls for the day. Narrowing the query will not help. */
export class RateLimitError extends Error {}

/** The per-minute allowance refills within this long; OpenDota does not say when. */
const MINUTE_MS = 60_000;

const headerNumber = (headers, name) => {
  const raw = headers.get(name);
  if (raw === null || raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

/** How long a 429 asks us to hold off, or null when the day's calls are gone. */
export function rateLimitWait(headers) {
  const day = headerNumber(headers, "x-rate-limit-remaining-day");
  if (day !== null && day <= 0) return null;
  const seconds = headerNumber(headers, "retry-after");
  return seconds === null ? MINUTE_MS : Math.max(1, seconds) * 1000;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createClient({
  key = "",
  timeoutMs = 90_000,
  retries = 3,
  fetch: fetchImpl = globalThis.fetch,
  sleep = pause,
  warn = () => {},
} = {}) {
  let lastMs = 0;

  async function send(url) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchImpl(url, {
        signal: controller.signal,
        headers: { Accept: "application/json", "User-Agent": "dotabuff-picker/1.0" },
      });
      if (res.status === 429) return { limited: res.headers };
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { json: await res.json() };
    } finally {
      lastMs = Date.now() - started;
      clearTimeout(timer);
    }
  }

  async function getJson(url) {
    for (let attempt = 1; ; attempt++) {
      const { json, limited } = await send(url);
      if (!limited) return json;

      const wait = rateLimitWait(limited);
      if (wait === null) throw new RateLimitError("HTTP 429: today's OpenDota calls are used up");
      if (attempt > retries) throw new RateLimitError(`HTTP 429 after waiting ${retries} times`);
      warn(`OpenDota's rate limit is reached; waiting ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  }

  /** Run one SQL statement against OpenDota's explorer. Returns its rows. */
  async function explorer(sql) {
    const url =
      `${API}/explorer?sql=${encodeURIComponent(sql.replace(/\s+/g, " ").trim())}` +
      (key ? `&api_key=${encodeURIComponent(key)}` : "");
    const body = await getJson(url);
    if (body?.err) throw new Error(String(body.err));
    if (!Array.isArray(body?.rows)) throw new Error("no rows in response");
    return body.rows;
  }

  return {
    getJson,
    explorer,
    /** How long the last request itself took, without any wait before it: what window sizes are tuned on. */
    requestMs: () => lastMs,
  };
}
