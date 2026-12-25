import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import english from "./voice-language.mjs";
import { commandGrammar, originAllowed, parseLine, readContext, speaker, userPrompt } from "./voice-prompt.mjs";

const { heroes } = JSON.parse(readFileSync(new URL("../public/data/matchups.json", import.meta.url), "utf8"));
const slugs = new Set(heroes.map((hero) => hero.slug));
const language = speaker(english, heroes);
const commands = (...lines) => lines.map((line) => parseLine(line, slugs));

test("every hero has spoken names, and no name belongs to two", () => {
  const owner = new Map();
  for (const { slug } of heroes) {
    assert.ok(english.names[slug], `${slug} has no spoken names`);
    for (const name of english.names[slug].split(",").map((n) => n.trim())) {
      assert.ok(!owner.has(name), `${name} is both ${owner.get(name)} and ${slug}`);
      owner.set(name, slug);
    }
  }
});

test("every example answers in commands the parser knows", () => {
  for (const { text, answer } of english.examples) {
    for (const line of answer) if (line !== "none") assert.ok(parseLine(line, slugs), `${line} for "${text}"`);
  }
});

test("clear names become ids, the longest first", () => {
  assert.equal(language.mark("they have void spirit and void").text, "they have [void-spirit] and [faceless-void]");
  assert.equal(language.mark("we took CM and w k").text, "we took [crystal-maiden] and [wraith-king]");
  assert.equal(language.mark("pudge's here").text, "[pudge] here");
  assert.equal(language.mark("pudge vs ember").text, "[pudge] vs [ember-spirit]");
});

test("the user's own seat is taken out, a pick for it is not", () => {
  assert.deepEqual(language.mark("I am playing mid they took AM"), { text: "they took [anti-mage]", role: 2 });
  assert.deepEqual(language.mark("i'm playing hard support"), { text: "", role: 5 });
  assert.equal(language.mark("i'll play mid zeus").role, null);
});

test("words that are misheard every time are put right", () => {
  assert.equal(language.mark("shaker is band and tusk is for i think").text, "[earthshaker] is banned and [tusk] is four i think");
});

test("a hero said not to be banned is taken off", () => {
  assert.equal(language.mark("ursa was not banned").text, "remove [ursa]");
  assert.equal(language.mark("ursa was not banned they picked her").text, "[ursa] was not banned they picked her");
});

test("plainly said sides and actions win over the model's", () => {
  const { text } = language.mark("we banned ursa they banned sniper and picked zeus");
  assert.deepEqual(
    language.check(commands("ban mine ursa", "pick enemy sniper"), text, null),
    commands("ban mine ursa", "ban enemy sniper", "pick enemy zeus"),
  );
});

test("a garbled name does not hide who banned the next hero", () => {
  const { text } = language.mark("they banned crumple and tidehunter");
  assert.deepEqual(
    language.check(commands("ban any unknown", "ban any tidehunter"), text, null),
    commands("ban any unknown", "ban enemy tidehunter"),
  );
});

test("a list of bans is bans, whatever the model makes of it", () => {
  const said = (text, ...answer) => language.check(commands(...answer), language.mark(text).text, null);
  const bans = commands("ban any io", "ban any lina");
  assert.deepEqual(said("i see io and lina banned", "pick enemy io", "pick enemy lina"), bans);
  assert.deepEqual(said("bans are io and lina we have tusk", "pick mine tusk", "ban any io"), [
    ...commands("pick mine tusk"),
    ...bans,
  ]);
  assert.deepEqual(said("their bans are io and lina", "ban enemy io", "ban enemy lina"), commands("ban enemy io", "ban enemy lina"));
});

test("their mid and our carry in a question stay theirs and ours", () => {
  const said = (text, answer) => language.check(commands(answer), language.mark(text).text, null);
  assert.deepEqual(said("who should i ban against their mid", "showban any vs 2"), commands("showban any with 2"));
  assert.deepEqual(said("who is good against their mid", "show any with 2"), commands("show any vs 2"));
  assert.deepEqual(said("who is good with our carry", "show any with 1"), commands("show any with 1"));
  for (const answer of ["showban any vs support", "showban any vs support with 5"]) {
    assert.deepEqual(said("which carry do we ban against our supports", answer), commands("showban 1 vs support"));
  }
});

test("a slightly garbled name keeps the side it was said with", () => {
  const { text } = language.mark("they banned visage and pangoliera we banned dark seer");
  const answer = commands("ban enemy visage", "ban mine pangolier", "ban mine dark-seer");
  assert.deepEqual(language.check(answer, text, null), commands("ban enemy visage", "ban enemy pangolier", "ban mine dark-seer"));
});

test("a support is either support seat unless one was named", () => {
  assert.equal(language.check(commands("show 5 with 1"), "which support is good with our carry", null)[0].position, "support");
  assert.equal(language.check(commands("show 5"), "show me a hard support", null)[0].position, 5);
});

test("a speech that takes something back is left to the model", () => {
  const { text } = language.mark("they banned shaker oh wait they picked shaker");
  const answer = commands("pick enemy earthshaker");
  assert.deepEqual(language.check(answer, text, null), answer);
});

test("a position stays with the hero it was said beside", () => {
  const { text } = language.mark("they took queen of pain mid tusk and dazzle");
  assert.deepEqual(
    language.check(commands("pick enemy queen-of-pain 2", "pick enemy tusk 2", "pick enemy dazzle 2"), text, null),
    commands("pick enemy queen-of-pain 2", "pick enemy tusk", "pick enemy dazzle"),
  );
});

test("a position said after a hedge is kept when the model drops it", () => {
  const { text } = language.mark("they picked axe and lina axe is probably offlane");
  assert.deepEqual(
    language.check(commands("pick enemy axe", "pick enemy lina"), text, null),
    commands("pick enemy axe 3", "pick enemy lina"),
  );
});

test("the user's own position is not handed to an enemy", () => {
  const { text, role } = language.mark("i'm playing four they took viper");
  assert.equal(role, 4);
  assert.deepEqual(language.check(commands("pick enemy viper 4"), text, role), commands("pick enemy viper"));
});

test("command lines are parsed, and nothing else is", () => {
  assert.deepEqual(parseLine("pick mine lich support", slugs), { do: "pick", team: "mine", slug: "lich", position: null });
  assert.deepEqual(parseLine("ban any lich", slugs), { do: "ban", by: null, slug: "lich" });
  assert.deepEqual(parseLine("pick enemy unknown 2", slugs), { do: "missed" });
  assert.deepEqual(parseLine("role 3", slugs), { do: "role", position: 3 });
  for (const line of ["none", "", "role 9", "pick us lich", "ban any somebody", "drop table"]) {
    assert.equal(parseLine(line, slugs), null, line);
  }
});

test("a question keeps all of its conditions", () => {
  assert.deepEqual(parseLine("show 2 vs 1 vs support vs pudge with all has blink", slugs), {
    do: "show",
    ban: false,
    position: 2,
    vs: [1, "support", "pudge"],
    with: ["all"],
    has: ["blink"],
  });
  assert.equal(parseLine("show support has silence", slugs).position, "support");
  assert.equal(parseLine("show any vs all", slugs).position, null);
});

test("a question about bans is told apart", () => {
  assert.deepEqual(parseLine("showban 2", slugs), { do: "show", ban: true, position: 2, vs: [], with: [], has: [] });
});

test("a hero nobody said is not put on the board", () => {
  const check = (said, answer, board) => language.check(commands(...answer), language.mark(said).text, null, board);
  assert.deepEqual(check("ban a midder please", ["ban any invoker"]), [{ do: "missed" }]);
  assert.deepEqual(check("who should i ban instead of pudge", ["ban any pudge"]), [{ do: "unclear" }]);
  assert.deepEqual(check("who should i ban", ["ban any invoker", "showban any"]), commands("showban any"));
  assert.deepEqual(check("they picked invokah", ["pick enemy invoker"]), commands("pick enemy invoker"));
  const board = { mine: [], enemy: [{ slug: "invoker", position: null }], banned: [] };
  assert.deepEqual(check("he is probably mid", ["pick enemy invoker 2"], board), commands("pick enemy invoker 2"));
});

test("the grammar names every hero and a way out", () => {
  const grammar = commandGrammar(heroes);
  for (const { slug } of heroes) assert.ok(grammar.includes(`"${slug}"`));
  assert.ok(grammar.includes('"unknown"'));
});

test("the question carries the board and the role", () => {
  const board = { mine: [{ slug: "lina", position: 2 }], enemy: [], banned: [{ slug: "axe", by: null }] };
  assert.equal(
    userPrompt({ text: "undo", board, role: 4 }),
    "On the board: mine: lina 2; enemy: empty; banned: axe\nMy position: 4\nSpeech: undo",
  );
});

test("only pages from this computer may ask", () => {
  for (const origin of [undefined, "http://localhost:5190", "http://127.0.0.1:5180"]) assert.ok(originAllowed(origin));
  for (const origin of ["https://example.com", "http://localhost.example.com", "null"]) assert.ok(!originAllowed(origin));
});

test("a broken context reads as an empty board", () => {
  const empty = { board: { mine: [], enemy: [], banned: [] }, role: null, language: null };
  assert.deepEqual(readContext("not json", slugs), empty);
  assert.deepEqual(readContext('{"board":{"mine":[{"slug":"nobody"}]},"role":9}', slugs), empty);
});
