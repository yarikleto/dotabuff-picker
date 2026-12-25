import assert from "node:assert/strict";
import test from "node:test";
import type { Hero } from "../types";
import type { DraftState } from "./draftState";
import { playSpeech, type VoiceCommand, type VoiceContext } from "./voiceCommands";

const EMPTY: DraftState = { mine: [], enemy: [], banned: [], lanePlan: "standard" };
const ctx: VoiceContext = {
  heroOf: (slug) => ({ slug, name: slug, attr: "str" }) as Hero,
  seatFor: (_slug, _side, team) => ([1, 2, 3, 4, 5] as const).find((p) => !team.some((t) => t.position === p)) ?? null,
  ask: () => [],
  before: null,
  role: null,
};
const pick = (team: "mine" | "enemy", slug: string, position: 1 | 2 | 3 | 4 | 5 | null = null): VoiceCommand => ({
  do: "pick",
  team,
  slug,
  position,
});
const board = (state: DraftState) => ({
  mine: state.mine.map((p) => `${p.slug} ${p.position}`),
  enemy: state.enemy.map((p) => `${p.slug} ${p.position}`),
  banned: state.banned.map((b) => `${b.slug} ${b.by}`),
});

test("picks and bans land where they were said", () => {
  const { next } = playSpeech(
    EMPTY,
    [pick("enemy", "axe", 3), pick("mine", "lich", 5), { do: "ban", by: null, slug: "io" }, { do: "ban", by: "enemy", slug: "tusk" }],
    ctx,
  );
  assert.deepEqual(board(next), { mine: ["lich 5"], enemy: ["axe 3"], banned: ["io null", "tusk enemy"] });
});

test("the last word on a hero wins", () => {
  const { next } = playSpeech(EMPTY, [{ do: "ban", by: "enemy", slug: "axe" }, pick("enemy", "axe")], ctx);
  assert.deepEqual(board(next), { mine: [], enemy: ["axe 1"], banned: [] });
});

test("a pick said again stays a pick", () => {
  const first = playSpeech(EMPTY, [pick("mine", "axe", 3)], ctx).next;
  const again = playSpeech(first, [pick("mine", "axe", 3)], ctx);
  assert.equal(again.next, first);
  assert.equal(again.outcomes[0]!.tone, "refused");
});

test("said seats are given out before guessed ones", () => {
  const { next } = playSpeech(EMPTY, [pick("mine", "axe"), pick("mine", "sven", 1)], ctx);
  assert.deepEqual(board(next).mine.sort(), ["axe 2", "sven 1"]);
});

test("a slip taken back before it reached the board says nothing", () => {
  const { next, outcomes } = playSpeech(EMPTY, [{ do: "remove", slug: "axe" }], ctx);
  assert.equal(next, EMPTY);
  assert.deepEqual(outcomes, []);
});

test("undo goes back to the board before the last speech", () => {
  const now = playSpeech(EMPTY, [pick("mine", "axe")], ctx).next;
  assert.equal(playSpeech(now, [{ do: "undo" }], { ...ctx, before: EMPTY }).next, EMPTY);
  assert.equal(playSpeech(now, [{ do: "undo" }], ctx).next, now);
});

test("a question split in two is asked as one, for the user's own seat", () => {
  const { question } = playSpeech(
    EMPTY,
    [
      { do: "show", ban: false, position: null, vs: [1], with: [], has: ["blink"] },
      { do: "show", ban: false, position: null, vs: [1, "axe"], with: ["all"], has: [] },
    ],
    { ...ctx, role: 2 },
  );
  assert.deepEqual(question, { ban: false, position: 2, vs: [1, "axe"], with: ["all"], has: ["blink"] });
});

test("a question is asked of the board the speech leaves", () => {
  let seen: DraftState | null = null;
  const ask: VoiceContext["ask"] = (_question, state) => {
    seen = state;
    return [];
  };
  const show: VoiceCommand = { do: "show", ban: false, position: 2, vs: ["all"], with: [], has: [] };
  const { next } = playSpeech(EMPTY, [show, pick("enemy", "axe", 3)], { ...ctx, ask });
  assert.equal(seen, next);
});

test("a question about bans is not about the user's own seat", () => {
  const show: VoiceCommand = { do: "show", ban: true, position: null, vs: [], with: [], has: [] };
  assert.equal(playSpeech(EMPTY, [show], { ...ctx, role: 5 }).question!.position, null);
});

test("a question the board cannot answer changes nothing", () => {
  const show: VoiceCommand = { do: "show", ban: true, position: null, vs: [], with: [2], has: [] };
  const ask: VoiceContext["ask"] = () => [{ text: "No enemy mid", tone: "refused" }];
  const { next, question, movedOn } = playSpeech(EMPTY, [show], { ...ctx, ask });
  assert.equal(next, EMPTY);
  assert.equal(question, null);
  assert.ok(movedOn);
});

test("the next speech closes an earlier answer, unless it was not understood", () => {
  const pick: VoiceCommand = { do: "pick", team: "enemy", slug: "axe", position: null };
  const { question, movedOn } = playSpeech(EMPTY, [pick], ctx);
  assert.equal(question, null);
  assert.ok(movedOn);
  assert.equal(playSpeech(EMPTY, [{ do: "unclear" }], ctx).movedOn, false);
  assert.equal(playSpeech(EMPTY, [], ctx).movedOn, false);
});
