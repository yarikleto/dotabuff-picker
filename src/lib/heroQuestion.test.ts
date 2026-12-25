import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { TRAITS } from "../../scripts/voice-prompt.mjs";
import type { DraftPick } from "../types";
import { buildDataset } from "./dataset";
import { answerQuestion, type HeroQuestion } from "./heroQuestion";
import { HEROES_WITH, TRAIT_LABEL } from "./heroTraits";
import { playsRole } from "./roles";
import { DEFAULT_SETTINGS, matchup } from "./scoring";

const file = (name: string) => ({
  data: JSON.parse(readFileSync(new URL(`../../public/data/${name}.json`, import.meta.url), "utf8")),
  error: null,
});
const data = buildDataset({
  matchupFile: file("matchups"),
  synergyFile: file("synergies"),
  timingFile: file("timings"),
  positionFile: file("positions"),
  laneFile: file("lanes"),
  calibrationFile: file("calibration"),
});
const enemy: DraftPick[] = [
  { slug: "juggernaut", position: 1 },
  { slug: "axe", position: 3 },
];
const ask = (question: Partial<HeroQuestion>, board: { mine?: DraftPick[]; enemy?: DraftPick[] } = { enemy }) =>
  answerQuestion(data, { mine: [], enemy: [], banned: [], ...board }, DEFAULT_SETTINGS, {
    ban: false,
    position: null,
    vs: [],
    with: [],
    has: [],
    ...question,
  });

test("the server and the page know the same traits, and only real heroes have them", () => {
  assert.deepEqual([...TRAITS].sort(), Object.keys(TRAIT_LABEL).sort());
  for (const heroes of Object.values(HEROES_WITH)) for (const slug of heroes) assert.ok(data.bySlug.has(slug), slug);
});

test("everyone shown plays the position, has the trait and is free", () => {
  const { heroes } = ask({ position: 2, vs: [1], has: ["blink"] });
  assert.ok(heroes.length > 3);
  for (const { hero } of heroes) {
    assert.ok(playsRole(hero, 2) && HEROES_WITH.blink.has(hero.slug), hero.slug);
    assert.ok(!enemy.some((p) => p.slug === hero.slug));
  }
});

test("against one hero, the best is ahead of that hero", () => {
  const { heroes, label } = ask({ position: 2, vs: [1] });
  assert.ok(matchup(data, heroes[0]!.hero.slug, "juggernaut")!.advantage > 0);
  assert.equal(label, "Pick a mid against Juggernaut");
  assert.deepEqual([...heroes].sort((a, b) => b.score - a.score), heroes);
});

test("a seat nobody has taken is reported, not guessed", () => {
  const { heroes, missing } = ask({ position: 1, vs: [2] });
  assert.deepEqual(heroes, []);
  assert.deepEqual(missing, ["enemy mid"]);
});

test("a hero can be asked about before they are picked", () => {
  assert.equal(ask({ vs: ["pudge"] }, {}).label, "Pick a hero against Pudge");
});

test("supports are both support seats", () => {
  for (const { hero } of ask({ position: "support", has: ["silence"] }).heroes) {
    assert.ok(playsRole(hero, 4) || playsRole(hero, 5), hero.slug);
  }
});

test("whom to ban is asked for the enemy: who beats my heroes", () => {
  const mine: DraftPick[] = [{ slug: "juggernaut", position: 1 }];
  const { heroes, label } = ask({ ban: true, position: 2, vs: [1] }, { mine });
  assert.ok(matchup(data, heroes[0]!.hero.slug, "juggernaut")!.advantage > 0);
  assert.equal(label, "Ban a mid against Juggernaut");
  assert.deepEqual(ask({ ban: true, position: 2, vs: [1] }).missing, ["allied carry"]);
});

test("a ban against their mid is a hero who helps that mid, and needs one", () => {
  const board = { enemy: [{ slug: "lina", position: 2 } as DraftPick] };
  const { heroes, label } = ask({ ban: true, with: [2] }, board);
  assert.equal(label, "Ban a hero who plays well with Lina");
  assert.ok(heroes[0]!.score > 0);
  assert.deepEqual(ask({ ban: true, with: [2] }).heroes, []);
  assert.deepEqual(ask({ ban: true, with: [2] }).missing, ["enemy mid"]);
});
