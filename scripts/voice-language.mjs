/**
 * English for the voice server: how heroes, positions and actions are said,
 * the rules the language model reads, and speeches it is shown as answered.
 *
 * Another language is another file with the same shape. Save it as
 * scripts/voice-language.local.mjs and the page offers a choice between the two.
 */

/** Nicknames besides the full name. Everyday words are left out: "bear" is not a pick. */
const names = {
  abaddon: "abaddon, aba",
  alchemist: "alchemist, alch, alchi",
  "ancient-apparition": "ancient apparition, apparition, a a",
  "anti-mage": "anti mage, antimage, magina",
  "arc-warden": "arc warden, arc, warden",
  axe: "axe, axx",
  bane: "bane",
  batrider: "batrider, bat rider, bat",
  beastmaster: "beastmaster, beast master",
  "bex-bogg": "bex and bogg, bex, bogg, bex and bog",
  bloodseeker: "bloodseeker, blood seeker, seeker",
  "bounty-hunter": "bounty hunter, bounty, gondar",
  brewmaster: "brewmaster, brew master, brew, panda",
  bristleback: "bristleback, bristle back, bristle",
  broodmother: "broodmother, brood mother, brood",
  "centaur-warrunner": "centaur warrunner, centaur, cent",
  "chaos-knight": "chaos knight, chaos",
  chen: "chen",
  clinkz: "clinkz, clinks",
  clockwerk: "clockwerk, clockwork, clock",
  "crystal-maiden": "crystal maiden, maiden, rylai",
  "dark-seer": "dark seer, seer",
  "dark-willow": "dark willow, willow",
  dawnbreaker: "dawnbreaker, dawn breaker, dawn, valora",
  dazzle: "dazzle",
  "death-prophet": "death prophet, krobelus",
  disruptor: "disruptor, disrupter, thrall",
  doom: "doom, doom bringer",
  "dragon-knight": "dragon knight, davion",
  "drow-ranger": "drow ranger, drow, traxex",
  "earth-spirit": "earth spirit, kaolin",
  earthshaker: "earthshaker, earth shaker, shaker",
  "elder-titan": "elder titan, titan",
  "ember-spirit": "ember spirit, ember, xin",
  enchantress: "enchantress, ench, bambi",
  enigma: "enigma",
  "faceless-void": "faceless void, faceless, void",
  grimstroke: "grimstroke, grim stroke, grim",
  gyrocopter: "gyrocopter, gyro",
  hoodwink: "hoodwink, hood wink, squirrel",
  huskar: "huskar",
  invoker: "invoker, invo, voker",
  io: "io, wisp, eye oh",
  jakiro: "jakiro, jak, twin head dragon",
  juggernaut: "juggernaut, jugg, juggs, jug",
  "keeper-of-the-light": "keeper of the light, keeper, kotl, cottle",
  kez: "kez, kezz",
  kunkka: "kunkka, kunka, admiral",
  largo: "largo",
  "legion-commander": "legion commander, legion, tresdin",
  leshrac: "leshrac, lesh",
  lich: "lich, litch",
  lifestealer: "lifestealer, life stealer, naix, ghoul",
  lina: "lina",
  lion: "lion",
  "lone-druid": "lone druid, druid, sylla",
  luna: "luna",
  lycan: "lycan, lycanthrope, lichon",
  magnus: "magnus, mag",
  marci: "marci, marcy",
  mars: "mars",
  medusa: "medusa, dusa",
  meepo: "meepo, meepos",
  mirana: "mirana, potm, princess of the moon",
  "monkey-king": "monkey king, monkey, m k",
  morphling: "morphling, morph",
  muerta: "muerta",
  "naga-siren": "naga siren, naga",
  "natures-prophet": "nature's prophet, natures prophet, nature's profit, prophet, furion",
  necrophos: "necrophos, necro, necrolyte",
  "night-stalker": "night stalker, nightstalker, stalker, balanar",
  "nyx-assassin": "nyx assassin, nyx, nix",
  "ogre-magi": "ogre magi, ogre",
  omniknight: "omniknight, omni knight, omni",
  oracle: "oracle",
  "outworld-destroyer": "outworld destroyer, outworld devourer, outworld, destroyer",
  pangolier: "pangolier, pango",
  "phantom-assassin": "phantom assassin, mortred",
  "phantom-lancer": "phantom lancer, lancer",
  phoenix: "phoenix",
  "primal-beast": "primal beast, primal",
  puck: "puck",
  pudge: "pudge, butcher, punch, pudgy",
  pugna: "pugna",
  "queen-of-pain": "queen of pain, queen, qop, akasha, q o p",
  razor: "razor",
  riki: "riki, ricky, rikki",
  ringmaster: "ringmaster, ring master",
  rubick: "rubick, rubik, rubix",
  "sand-king": "sand king",
  "shadow-demon": "shadow demon",
  "shadow-fiend": "shadow fiend, nevermore",
  "shadow-shaman": "shadow shaman, shaman, rhasta",
  silencer: "silencer",
  "skywrath-mage": "skywrath mage, skywrath, sky wrath, sky",
  slardar: "slardar",
  slark: "slark",
  snapfire: "snapfire, snap fire, snap",
  sniper: "sniper",
  spectre: "spectre, specter, spec",
  "spirit-breaker": "spirit breaker, bara, barathrum",
  "storm-spirit": "storm spirit, storm",
  sven: "sven",
  techies: "techies",
  "templar-assassin": "templar assassin, templar, lanaya",
  terrorblade: "terrorblade, terror blade",
  tidehunter: "tidehunter, tide hunter, tide",
  timbersaw: "timbersaw, timber saw, timber",
  tinker: "tinker",
  tiny: "tiny",
  "treant-protector": "treant protector, treant, tree protector",
  "troll-warlord": "troll warlord, troll",
  tusk: "tusk",
  underlord: "underlord, under lord, pit lord",
  undying: "undying",
  ursa: "ursa",
  "vengeful-spirit": "vengeful spirit, venge, vengeful",
  venomancer: "venomancer, veno, venom",
  viper: "viper",
  visage: "visage",
  "void-spirit": "void spirit, inai",
  warlock: "warlock",
  weaver: "weaver",
  windranger: "windranger, wind ranger, windrunner, wind runner",
  "winter-wyvern": "winter wyvern, wyvern",
  "witch-doctor": "witch doctor",
  "wraith-king": "wraith king, skeleton king, wraith",
  zeus: "zeus",
};

/** The words of a draft besides the heroes, for the speech model to lean towards. */
const DRAFT_WORDS = [
  ..."they picked banned enemy enemies ally allies mid carry offlane offlaner support supports bans remove undo".split(" "),
  ..."actually swapped sorry against their show best counters blink stun silence".split(" "),
  "bans are",
  "a mid",
  "a carry",
  "a support",
  "an offlaner",
  "position four",
  "position five",
  "hard support",
  "soft support",
  "no wait",
  "i'm playing",
  "i'm playing offlane",
  "show me a mid",
  "who should we ban",
  "i'm mid",
  "i am mid",
  "i am playing",
];

const rules = `Sides: i, we, us, our, my, ally, teammate = mine. They, them, enemy, enemies, the other team, opponents, against us = enemy.
Positions: carry, safe lane, pos one = 1; mid, middle, pos two = 2; offlane, offlaner, pos three = 3; four, soft support, roamer = 4; five, hard support = 5. "Support" and "supports" alone = support.
"Picked", "took", "got", "have", "grabbed", "locked" are picks. Only "ban", "banned", "bans" and the like are bans.

Rules:
- "I think", "probably", "maybe", "is going" about a position still names it: "[axe] is probably offlane" is axe 3. A hero named again only to say a position keeps the side and action they already have.
- The user corrects themselves: "oh", "no", "wait", "sorry", "actually", "I was wrong", "my bad", "I mean", "the other way around". The last word on a hero wins. Write only the final result, never the mistake: at most one command per hero.
- "They banned [earthshaker], oh wait, they picked him" is only a pick. "The other way around" after a ban means the same hero was picked, and after a pick, banned. "Not us, them" moves the same hero to the other side.
- "Not [pudge], [tiny]" replaces the hero: nothing for pudge, and tiny with the same action, side and position. If pudge is already "On the board", write "remove pudge" too.
- A hero the user says was not banned or picked after all ("[ursa] is not banned", "scratch [slardar]", "remove [slardar]") gets "remove". Only that hero: the ones named beside them stay.
- A ban whose side is not said is "ban any", even when the enemy was named for something else.
- A side and an action carry over to every hero that follows, until the user names another.
- A position is written only for the hero it is said right beside, never for the others. "they picked [shadow-fiend] mid we have [ember-spirit]": shadow-fiend 2, and ember-spirit with no position.
- A pick with no side at all is "pick enemy".
- A hero already "On the board" who gets a position: repeat the pick with it ("pick mine lina 2").
- When the user says "I'm picking", "I'll take" and "My position" is known, add that position.
- Talk about a hero that is not a pick, a ban or a question ("I hate [pudge]") is none.
- "Undo", "take that back" about everything just said is "undo". "Swap sides" is "swap". "New game", "clear the draft" is "reset".
- A hero in brackets is certain. Match a garbled hero name by sound. When a name sounds like none of the heroes, write unknown in place of the hero: a wrong hero is worse than none.
- "Show me", "who", "which", "what should I pick", "give me", "find" ask for heroes: write "show". The position after "their" is the enemy's and goes after vs, it is not the one asked for: "who counters their mid" is "show any vs 2". "Their carry", "kills their carry" is "vs 1", "their supports" is "vs support", "against them" is "vs all", "against [pudge]" is "vs pudge". "With our carry" is "with 1". "Blink", "jump", "escape" is "has blink"; "stun", "silence", "invis", "heal" likewise.
- "Who should we ban", "what do we ban against them", "who to ban so they don't get a good mid" ask whom to ban: write "showban" with the position to keep from the enemy, or "any". "Against their mid", "because of their mid" is about the mid they already have: "showban any with 2". "Ban someone good against our carry" is "showban any vs 1". No hero is banned by a question.
- When a question about picks names no position and "My position" is known, ask for that position; otherwise "any".`;

const examples = [
  {
    text: "they picked pudgh and invoka mid we have anti mage carry and our ally took lion five",
    answer: ["pick enemy pudge", "pick enemy invoker 2", "pick mine anti-mage 1", "pick mine lion 5"],
  },
  {
    text: "bans are phantom assassin slark zeus and the enemy banned tinker",
    answer: ["ban any phantom-assassin", "ban any slark", "ban any zeus", "ban enemy tinker"],
  },
  {
    text: "we banned razor and lycan and they banned puck",
    answer: ["ban mine razor", "ban mine lycan", "ban enemy puck"],
  },
  {
    text: "they have luna and chen we have sniper supports are lich and dazzle",
    answer: ["pick enemy luna", "pick enemy chen", "pick mine sniper", "pick mine lich support", "pick mine dazzle support"],
  },
  {
    text: "they banned ogre oh wait i was wrong they picked him",
    answer: ["pick enemy ogre-magi"],
  },
  {
    text: "enemy took axe and lina no not lina lion and we banned zeus actually no they banned him",
    answer: ["pick enemy axe", "pick enemy lion", "ban enemy zeus"],
  },
  {
    text: "we took luna and chen remove chen my bad it was kez",
    answer: ["pick mine luna", "remove chen", "pick mine kez"],
  },
  {
    text: "their carry is riki zeus mid and we got wyvern and lycan offlane",
    answer: ["pick enemy riki 1", "pick enemy zeus 2", "pick mine winter-wyvern", "pick mine lycan 3"],
  },
  {
    text: "our ally picked mars sorry mars is banned he picked enigma",
    answer: ["ban any mars", "pick mine enigma"],
  },
  {
    text: "no not tiny tinker",
    board: { enemy: [{ slug: "tiny", position: null }] },
    answer: ["remove tiny", "pick enemy tinker"],
  },
  {
    text: "they picked zeus and crumple and i'll take storm",
    role: 2,
    answer: ["pick enemy zeus", "pick enemy unknown", "pick mine storm-spirit 2"],
  },
  {
    text: "my role is four",
    answer: ["role 4"],
  },
  {
    text: "show me a mid who is best against them",
    answer: ["show 2 vs all"],
  },
  {
    text: "they took magnus give me a mid with some blink who kills their carry and supports",
    answer: ["pick enemy magnus", "show 2 vs 1 vs support has blink"],
  },
  {
    text: "who is good against dazzle and lanes well with our carry",
    role: 5,
    answer: ["show 5 vs dazzle with 1"],
  },
  {
    text: "who should i ban so they don't take a good mid",
    answer: ["showban 2"],
  },
  {
    text: "who do we ban against their carry",
    answer: ["showban any with 1"],
  },
  {
    text: "which offlaner do we ban so he doesn't kill our mid",
    answer: ["showban 3 vs 2"],
  },
  {
    text: "who counters lina and tusk",
    answer: ["show any vs lina vs tusk"],
  },
  {
    text: "man these teammates today",
    answer: ["none"],
  },
  {
    text: "bans are rubick and magnus they picked ursa mid we have sven offlane no wait carry and magnus is not banned",
    answer: ["ban any rubick", "pick enemy ursa 2", "pick mine sven 1", "remove magnus"],
  },
];

export default {
  code: "en",
  label: "English",
  names,
  words: DRAFT_WORDS,
  /** Words that would otherwise pass for a hero: "vs" is a versus before it is Vengeful Spirit. */
  notNames: new Set(["vs"]),
  /** How names change in a sentence: which names do, with what ending, and which last vowel gives way to it. */
  inflection: { of: /[a-z]/, ending: /^'?s$/, vowel: null },
  /** Other forms a nickname takes, matched but not worth telling the language model about. */
  variants: () => [],
  initials: (short) => [short, [...short].join(" ")],
  /** The words for positions 1 to 5, with what "carry" and "offlane" are misheard as. */
  seats: [
    /^(carry|kari|safe|safelane|one|1|first)$/,
    /^(mid|middle|midlane|midlaner|two|2|second)$/,
    /^(off|offlane|offlaner|flame|flane|three|3|third)$/,
    /^(four|soft|roamer|roaming|4|fourth)$/,
    /^(five|hard|5|fifth)$/,
  ],
  /** The start of a sentence about the user's own seat, up to the word for it. */
  mySeat: /^(?:i|i'm|i'll)(?: (?:will|be|play|playing|going|go|on|the|as|a|position|pos|today))* (\S+)(?: support\b)?/,
  /** What may stand between a hero and their position: "Axe is probably offlane". */
  hedges: /^(is|i|think|probably|maybe|most|likely|going|goes|will|be|playing|plays|on|a|an|the|their|our|position|pos)$/,
  /** Who acts, what they do, and what may stand between that and a hero without changing it. */
  subjects: { mine: /^(we|us)$/, enemy: /^(they|enemy|enemies|opponents)$/ },
  verbs: { pick: /^(picked|took|grabbed|locked|got)$/, ban: /^(banned)$/ },
  fillers: /^(and|also|then|the|a|an|just)$/,
  /** Words before a list of bans, words that say whose they are, and what may stand between a list and "banned". */
  bans: /^bans$/,
  owners: /^(our|their|my|enemy|enemies|enemy's|your)$/,
  /** Said right before a seat: whose it is, or that it is the one asked for. */
  whose: { mine: /^(our|my)$/, enemy: /^(their|enemy|enemy's)$/ },
  which: /^(which|what)$/,
  links: /^(is|are|were|got|been|see|i)$/,
  support: /^supports?$/,
  /** Any sign that the speaker is taking something back. */
  corrections: /(^| )(no|not|wait|sorry|actually|wrong|mean|oops|bad|scratch|remove|undo|around|or|if|instead)( |$)/,
  /** Words that make it a question: such a speech does not put heroes on the board by itself. */
  asks: /(^| )(who|whom|which|what|show|suggest|should)( |$)/,
  /** The user talking about themselves. */
  me: /(^| )(i|i'm|i'll|my|me)( |$)/,
  /** Before heroes are found: "am" is Anti-Mage, except here, and a few words are misheard the same way each time. */
  before: (text) =>
    text
      .replace(/\b(?:i am|^ion)\b/g, "i'm")
      .replace(/\bband\b/g, "banned")
      .replace(/\bkno\b/g, "no")
      .replace(/\b(is|position|pos) for\b/g, "$1 four")
      .replace(/\bar\b/g, "our")
      .replace(/\bgod\b/g, "got")
      .replace(/\bheel\b/g, "heal"),
  /** After they are found, in brackets. */
  after: (text) =>
    text.replace(/(\[[a-z-]+\]) (?:is|was|are|were) (?:not|never)(?: actually)? (?:banned|picked)(?! (?:they|we|but|it) )/g, "remove $1"),
  rules,
  examples,
};
