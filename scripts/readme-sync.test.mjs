import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  badgeBlock,
  describeData,
  lastUpdated,
  overviewTable,
  projectLinks,
  replaceBlock,
  writtenPatch,
} from "./readme-status.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

/** A data commit that leaves README.md out fails here, and in CI that stops the deploy. */
test("README.md matches the data files, source overview and project links", async () => {
  const readme = await read("README.md");
  const names = ["matchups", "positions", "lanes", "synergies", "timings", "calibration"];
  const files = Object.fromEntries(
    await Promise.all(names.map(async (name) => [name, JSON.parse(await read(`public/data/${name}.json`))])),
  );
  const patch = writtenPatch(readme);
  assert.ok(patch, "README.md has no data patch badge; run npm run readme");

  const links = projectLinks(JSON.parse(await read("package.json")));
  const updated = lastUpdated(describeData(files));
  let expected = replaceBlock(readme, "badges", badgeBlock({ patch, updated, links }));
  expected = replaceBlock(expected, "data", overviewTable());
  assert.equal(readme, expected, "Run npm run readme and commit README.md with the data");
});
