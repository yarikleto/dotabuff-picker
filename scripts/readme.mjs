#!/usr/bin/env node
/**
 * Rewrites the two generated blocks in README.md: the badge row, with the
 * patch the data covers and the day it was updated, and the source overview.
 *
 *   npm run readme
 *
 * It is the last step of `npm run refresh`, so the commit that carries new
 * numbers carries badges that match them. The patch needs two lookups: Valve's
 * patch list, and the start times of the first and last match in each OpenDota
 * sample. Both are kept in scripts/.cache/readme/ and read from there when the
 * network is not available; a match's start time never changes, so those
 * entries never expire.
 *
 * A failed lookup still writes the README, from whatever windows are known, and
 * exits non-zero: badges describing the previous data are the worse of the two.
 */

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "./opendota.mjs";
import {
  PATCH_FEED,
  badgeBlock,
  dataPatch,
  describeData,
  formatDay,
  lastUpdated,
  overviewTable,
  projectLinks,
  rangeKey,
  readPatches,
  replaceBlock,
} from "./readme-status.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA = join(ROOT, "public", "data");
const CACHE = join(ROOT, "scripts", ".cache", "readme");
const README = join(ROOT, "README.md");

const warn = (line) => console.warn("  !", line);
const { getJson, explorer } = createClient({
  key: process.env.OPENDOTA_API_KEY || "",
  timeoutMs: 30_000,
  warn,
});

async function readJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function writeCache(name, value) {
  await mkdir(CACHE, { recursive: true });
  await writeFile(join(CACHE, name), JSON.stringify(value, null, 2));
}

async function loadPatches(problems) {
  try {
    const feed = await getJson(PATCH_FEED);
    const patches = readPatches(feed);
    if (!patches.length) throw new Error("the feed listed no patches");
    await writeCache("patches.json", feed);
    return patches;
  } catch (err) {
    const patches = readPatches(await readJson(join(CACHE, "patches.json")));
    if (patches.length) {
      warn(`Valve's patch list is unreachable (${err.message}); using the cached copy`);
      return patches;
    }
    problems.push(`Valve's patch list is unreachable (${err.message}) and nothing is cached`);
    return [];
  }
}

/**
 * Match ids climb with time, so the nearest match inside each end of a sample's
 * id range dates that end. Both queries walk the primary key and return in
 * about a second, where a MIN/MAX over the range times out.
 */
async function loadSampleWindows(files, problems) {
  const times = (await readJson(join(CACHE, "match-times.json"))) ?? {};
  let added = false;

  const startOf = async (id, end) => {
    const key = `${end}:${id}`;
    if (typeof times[key] !== "number") {
      const [row] = await explorer(
        end === "first"
          ? `SELECT start_time FROM public_matches WHERE match_id >= ${Number(id)} ORDER BY match_id ASC LIMIT 1`
          : `SELECT start_time FROM public_matches WHERE match_id <= ${Number(id)} ORDER BY match_id DESC LIMIT 1`,
      );
      const seconds = Number(row?.start_time);
      if (!(seconds > 0)) throw new Error("no match in range");
      times[key] = seconds * 1000;
      added = true;
    }
    return times[key];
  };

  const windows = {};
  for (const file of files) {
    const key = rangeKey(file?.matchIdRange);
    if (!key || windows[key]) continue;
    const [lo, hi] = file.matchIdRange;
    try {
      windows[key] = { from: await startOf(lo, "first"), to: await startOf(hi, "last") };
    } catch (err) {
      problems.push(`could not date OpenDota matches ${lo}–${hi} (${err.message})`);
    }
  }
  if (added) await writeCache("match-times.json", times);
  return windows;
}

async function main() {
  const problems = [];
  const names = ["matchups", "positions", "lanes", "synergies", "timings", "calibration"];
  const files = Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, await readJson(join(DATA, `${name}.json`))])),
  );
  const [patches, sampleWindows, pkg] = await Promise.all([
    loadPatches(problems),
    loadSampleWindows([files.synergies, files.timings, files.calibration], problems),
    readJson(join(ROOT, "package.json")),
  ]);

  const rows = describeData(files, { sampleWindows });
  const patch = dataPatch(rows, patches, Date.now());
  const updated = lastUpdated(rows);

  const before = await readFile(README, "utf8");
  let after = replaceBlock(before, "badges", badgeBlock({ patch, updated, links: projectLinks(pkg) }));
  after = replaceBlock(after, "data", overviewTable());
  if (after !== before) await writeFile(README, after);

  console.log(`README.md ${after === before ? "already matched" : "updated from"} the data files`);
  console.log(`  data patch    ${patch.label}${patch.latest ? `   (latest patch ${patch.latest.name})` : ""}`);
  console.log(`  data updated  ${updated ? formatDay(updated) : "not yet"}`);
  for (const problem of problems) warn(problem);
  return problems.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(`\nREADME update failed: ${err.message}\n`);
    process.exit(1);
  },
);
