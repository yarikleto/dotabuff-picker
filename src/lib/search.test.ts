import test from "node:test";
import assert from "node:assert/strict";
import { BASE_HEROES } from "../data/heroes.ts";
import { buildSearchIndex, searchHeroes } from "./search.ts";

const index = buildSearchIndex(BASE_HEROES.map((h) => ({ ...h })));
const slugs = (query: string) => searchHeroes(index, query).map((h) => h.slug);

test("an empty search shows the whole roster", () => {
  assert.equal(slugs("").length, BASE_HEROES.length);
  assert.equal(slugs("  ").length, BASE_HEROES.length);
});

test("every hero is the top hit for their own name", () => {
  for (const hero of BASE_HEROES) assert.equal(slugs(hero.name)[0], hero.slug, hero.name);
});

test("nicknames and internal names find the hero", () => {
  assert.equal(slugs("pa")[0], "phantom-assassin");
  assert.equal(slugs("kotl")[0], "keeper-of-the-light");
  assert.equal(slugs("bruda")[0], "broodmother");
  assert.equal(slugs("nevermore")[0], "shadow-fiend");
  assert.equal(slugs("bex and bogg")[0], "bex-bogg");
});

test("a nickname two heroes share shows both", () => {
  assert.deepEqual(slugs("es").slice(0, 2).sort(), ["earth-spirit", "earthshaker"]);
});

test("a name that matches nobody shows nobody", () => {
  assert.deepEqual(slugs("zzzz"), []);
  assert.deepEqual(slugs("they banned lina"), []);
});

test("a typo of a name or nickname finds the hero", () => {
  assert.deepEqual(slugs("lnia"), ["lina"]);
  assert.equal(slugs("invokr")[0], "invoker");
  assert.equal(slugs("pudgde")[0], "pudge");
  assert.equal(slugs("sniepr")[0], "sniper");
  assert.equal(slugs("phantm lancr")[0], "phantom-lancer");
  assert.equal(slugs("crystal maden")[0], "crystal-maiden");
});

test("short words count only a swapped pair, and never a slip on the first letter", () => {
  assert.deepEqual(slugs("razr"), []);
  assert.deepEqual(slugs("ilna"), []);
  assert.equal(slugs("lcih")[0], "lich");
});

test("typos are the last resort: anything that matches as typed wins", () => {
  assert.equal(slugs("lion")[0], "lion");
  assert.ok(!slugs("line").includes("lina"));
});
