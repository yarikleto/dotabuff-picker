/**
 * What the voice server says to its language model, and how it reads the answer.
 *
 * Speech reaches the draft in two steps. The speech model writes down what was
 * said (scripts/voice-ears.mjs), and a small language model turns the whole of
 * it into draft commands, one per line, in a language narrow enough to be a
 * grammar: it cannot name a hero who does not exist or an action the picker
 * does not have.
 *
 * Everything that depends on the spoken language is a pack of words, rules and
 * examples: scripts/voice-language.mjs, and voice-language.local.mjs if there
 * is one. Pure, so it is tested without a model; scripts/voice.mjs does the
 * talking.
 */

const POSITIONS = [1, 2, 3, 4, 5];

/** What a hero can be asked to have. src/lib/heroTraits.ts says who has it. */
export const TRAITS = ["blink", "stun", "silence", "invisible", "heal"];

/** Heroes who go by two initials, which are heard as a word or letter by letter. */
const INITIALS = {
  am: "anti-mage",
  bb: "bristleback",
  bh: "bounty-hunter",
  ck: "chaos-knight",
  cm: "crystal-maiden",
  dk: "dragon-knight",
  dp: "death-prophet",
  lc: "legion-commander",
  np: "natures-prophet",
  od: "outworld-destroyer",
  pa: "phantom-assassin",
  pb: "primal-beast",
  pl: "phantom-lancer",
  sb: "spirit-breaker",
  sd: "shadow-demon",
  sf: "shadow-fiend",
  sk: "sand-king",
  ta: "templar-assassin",
  tb: "terrorblade",
  vs: "vengeful-spirit",
  wd: "witch-doctor",
  wk: "wraith-king",
};

const words = (pack, text) =>
  pack
    .before(text.toLowerCase().normalize("NFC"))
    .replace(/[^\p{L}\p{N}' ]/gu, " ")
    .split(" ")
    .filter(Boolean);

/** Every way of saying each hero that is matched and leaned towards. */
function spokenNames(pack, heroes) {
  const names = heroes.flatMap(({ slug, name }) =>
    [name, ...(pack.names[slug]?.split(",") ?? [])]
      .map((said) => said.trim())
      .flatMap((said) => [said, ...pack.variants(said)])
      .map((said) => ({ slug, said })),
  );
  const known = new Set(heroes.map((hero) => hero.slug));
  for (const [short, slug] of Object.entries(INITIALS)) {
    if (!known.has(slug) || pack.notNames.has(short)) continue;
    for (const said of pack.initials(short)) names.push({ slug, said });
  }
  return names;
}

/**
 * How far a spoken word is from a name: 0 the name itself, 1 with an ending
 * added, 2 with its last vowel changed, null another word.
 */
function distance(pack, word, name) {
  if (word === name) return 0;
  const { of, ending, vowel } = pack.inflection;
  if (pack.notNames.has(word) || name.length < 3 || !of.test(name)) return null;
  if (word.startsWith(name) && ending.test(word.slice(name.length))) return 1;
  if (!vowel) return null;
  const stem = name.replace(vowel, "");
  return stem.length >= 3 && word.startsWith(stem) && ending.test(word.slice(stem.length)) ? 2 : null;
}

/** The share of letters a misheard name may be off by. Past it the picker asks again: a wrong hero on the board is worse. */
const ALIKE = 0.4;

/** Letters to change, add or drop to turn one word into the other. */
function edits(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length];
}

const COMMANDS = `You fill in a Dota 2 draft board from speech. The user talks for a while, then you get the whole transcript, without punctuation and with misheard words. Heroes who were heard clearly are already replaced with their id in brackets. Write the commands that bring the board to where the user finally left it, one per line.

Commands:
pick mine HERO        the user or an ally picked HERO
pick enemy HERO       an enemy picked HERO
pick mine HERO 3      same, with the hero's position 1-5 when the user says it
pick mine HERO support  same, for a support whose number is not said
ban mine HERO         the user's team banned HERO
ban enemy HERO        the enemy team banned HERO
ban any HERO          HERO is banned and the user does not say by whom
remove HERO           take a hero off who is already "On the board"
role 3                the position the user themselves play
show 2 vs all         the user asks to be shown heroes to pick: here for position 2, best against the whole enemy team
showban 2 vs all      the user asks whom to ban: heroes the enemy could take, here for position 2
undo                  take back what the last speech did
swap                  swap the two teams
reset                 clear the board for a new draft
none                  nothing in the speech changes the draft or asks for heroes

"show" is for a question or a request to see heroes to pick, "showban" for one about heroes to ban. A question never picks or bans anybody. It is "show", then the position asked for (1-5, support, or any), then only the conditions the user names, as many as there are:
vs all | vs 1 | vs support | vs HERO     good against the enemies, against the enemy in that position, against that hero
with all | with 1 | with HERO            good beside the user's own team, the ally in that position, that hero
has blink | has stun | has silence | has invisible | has heal    has such an ability
After "showban" the sides turn around: vs is good against the user's own team, with is good beside the enemy.`;

const EMPTY = { mine: [], enemy: [], banned: [] };

/** What the model is asked about one speech. */
export function userPrompt({ text, board, role }) {
  const side = (picks) =>
    picks.map((p) => (p.position ? `${p.slug} ${p.position}` : p.slug)).join(", ") || "empty";
  const lines = [
    `On the board: mine: ${side(board.mine)}; enemy: ${side(board.enemy)}; ` +
      `banned: ${board.banned.map((b) => b.slug).join(", ") || "empty"}`,
  ];
  if (role) lines.push(`My position: ${role}`);
  lines.push(`Speech: ${text}`);
  return lines.join("\n");
}

/** Reads and prompts in one language, for one roster. */
export function speaker(pack, heroes) {
  const slugs = new Set(heroes.map((hero) => hero.slug));
  const names = spokenNames(pack, heroes);
  const split = names.map(({ slug, said }) => ({ slug, name: words(pack, said) }));

  /** The longest name that starts at this word, and the closest of those. */
  function heroAt(spoken, from) {
    let best = null;
    for (const { slug, name } of split) {
      if (best && name.length < best.length) continue;
      let off = 0;
      for (let j = 0; j < name.length && off !== null; j++) {
        const word = spoken[from + j];
        const step = word === undefined ? null : distance(pack, word, name[j]);
        off = step === null ? null : off + step;
      }
      if (off === null) continue;
      if (!best || name.length > best.length || off < best.off) best = { slug, length: name.length, off };
    }
    return best;
  }

  /** "I'm playing mid": how many words it takes and which seat it is. Not "I'm playing mid Zeus", which is a pick. */
  function ownSeat(spoken, from) {
    const found = pack.mySeat.exec(spoken.slice(from, from + 8).join(" "));
    if (!found) return null;
    const seat = pack.seats.findIndex((said) => said.test(found[1])) + 1;
    const length = found[0].split(" ").length;
    return seat && !heroAt(spoken, from + length) ? { seat, length } : null;
  }

  /**
   * Settles what needs no judgement. Every hero named clearly becomes their id,
   * longest name first, so that "void spirit" is not Faceless Void, and "I'm
   * playing mid" is taken out as the seat it names. The language model is left
   * with who did what, what was corrected, and the names that came out garbled.
   */
  function mark(text) {
    const spoken = words(pack, text);
    const out = [];
    let role = null;
    for (let i = 0; i < spoken.length; ) {
      const own = ownSeat(spoken, i);
      if (own) {
        role = own.seat;
        i += own.length;
        continue;
      }
      const hero = heroAt(spoken, i);
      out.push(hero ? `[${hero.slug}]` : spoken[i]);
      i += hero?.length ?? 1;
    }
    return { text: pack.after(out.join(" ")), role };
  }

  const nicknames = heroes.map((hero) => `${hero.slug}: ${pack.names[hero.slug] ?? hero.name}`);
  const rules = `${COMMANDS}\n\n${pack.rules}\n\nHeroes, as "id: spoken names":\n${nicknames.join("\n")}`;
  const examples = pack.examples.map((example) => ({
    asked: userPrompt({ role: null, ...example, board: { ...EMPTY, ...example.board }, text: mark(example.text).text }),
    answer: example.answer.join("\n"),
  }));

  /**
   * Takes back seats the model handed out by itself. It likes to pass "mid" on to
   * every hero after it, so a seat counts only if its word was said between the
   * hero's neighbours, and only for the first hero of a team to claim it.
   */
  function checkSeats(commands, text, role) {
    const spoken = text.split(" ");
    const claimed = new Set();
    const saidBeside = (slug, position) => {
      const at = spoken.flatMap((word, i) => (word === `[${slug}]` ? [i] : []));
      if (onlySupport(position, spoken)) return false;
      // A garbled name has no place in the text to look around, and a garbled seat cannot be looked for:
      // the model is taken at its word. Unless it is the user's own seat, which it has been told and likes to repeat.
      if (!at.length || !spoken.some((word) => pack.seats[position - 1].test(word))) return position !== role;
      return at.some((i) => {
        let from = i;
        let to = i;
        while (from > 0 && !spoken[from - 1].startsWith("[")) from--;
        while (to < spoken.length - 1 && !spoken[to + 1].startsWith("[")) to++;
        return spoken.slice(from, to + 1).some((word) => pack.seats[position - 1].test(word));
      });
    };
    /** "[axe] is probably offlane": said outright, so it holds even when the model leaves it out. */
    const seatAfter = (slug) => {
      for (let i = spoken.length - 1; i >= 0; i--) {
        if (spoken[i] !== `[${slug}]`) continue;
        let at = i + 1;
        while (pack.hedges.test(spoken[at] ?? "")) at++;
        if (at === i + 1) continue;
        const position = pack.seats.findIndex((said) => said.test(spoken[at] ?? "")) + 1;
        if (position) return position;
      }
      return null;
    };
    const mySeat = (command) => command.team === "mine" && command.position === role && pack.me.test(text);
    return commands.map((written) => {
      if (written.do !== "pick") return written;
      const command = { ...written, position: written.position ?? seatAfter(written.slug) };
      if (command.position === null) return command;
      const claim = `${command.team} ${command.position}`;
      const taken = claimed.has(claim);
      if (taken || !(saidBeside(command.slug, command.position) || mySeat(command))) {
        return { ...command, position: null };
      }
      claimed.add(claim);
      return command;
    });
  }

  /**
   * Who did what to each hero, where the words leave no doubt: "they banned"
   * right before the name or before a list it is in, "bans are" before a list,
   * "banned" after one. A word that takes something back makes everything
   * before it uncertain, and so is a hero named twice.
   */
  function certain(text, guesses = []) {
    const known = new Map();
    const spoken = text.split(" ");
    let [team, action] = [null, null];
    /** Heroes named since the last word that was not one, with nothing said about them yet. */
    let loose = [];
    const plain = (word) =>
      word === undefined ||
      word.startsWith("[") ||
      [pack.subjects.mine, pack.subjects.enemy, pack.fillers, ...pack.seats].some((said) => said.test(word));
    // A word nobody knows in the place of a hero is a garbled name, and the list goes on after it.
    const garbled = (i) => {
      const before = spoken[i - 1] ?? "";
      const listed = [pack.verbs.pick, pack.verbs.ban, pack.fillers].some((said) => said.test(before));
      return listed && plain(spoken[i + 1]);
    };
    for (const [i, word] of spoken.entries()) {
      if (word.startsWith("[")) {
        const slug = word.slice(1, -1);
        const named = known.has(slug);
        const after = spoken[i + 1];
        known.set(slug, team && action && !named && plain(after) ? { team, action } : null);
        if (!team && !action && !named) loose.push(slug);
      } else if (pack.corrections.test(word)) {
        for (const slug of known.keys()) known.set(slug, null);
        [team, action, loose] = [null, null, []];
      } else if (pack.bans.test(word)) {
        // "enemy bans": whose they are is for the model to say.
        const owned = spoken.slice(Math.max(0, i - 3), i).some((before) => pack.owners.test(before));
        [team, action, loose] = owned ? [null, null, []] : ["any", "ban", []];
      } else if (pack.verbs.ban.test(word) && !team && loose.length) {
        for (const slug of loose) known.set(slug, { team: "any", action: "ban" });
        loose = [];
      } else if (pack.subjects.mine.test(word)) [team, loose] = ["mine", []];
      else if (pack.subjects.enemy.test(word)) [team, loose] = ["enemy", []];
      else if (pack.verbs.pick.test(word)) [action, team] = ["pick", team === "any" ? null : team];
      else if (pack.verbs.ban.test(word)) action = "ban";
      else if (pack.links.test(word)) continue;
      else if (!plain(word) && !garbled(i)) [team, action, loose] = [null, null, []];
      else if (!plain(word) && team && action) {
        const slug = guesses.find((guess) => !known.has(guess) && wasSaid(guess, word));
        if (slug) known.set(slug, { team, action });
      }
    }
    return known;
  }

  /** Whether anything in the speech could be this hero: their id, or words that sound like one of their names. */
  function wasSaid(slug, text) {
    if (text.includes(`[${slug}]`)) return true;
    const known = split.filter((name) => name.slug === slug).map(({ name }) => name.join(""));
    return text.split(/\[[^\]]*\]/).some((stretch) => {
      const spoken = stretch.split(" ").filter(Boolean);
      return spoken.some((_, from) =>
        [1, 2, 3].some((length) => {
          const said = spoken.slice(from, from + length).join("");
          return known.some((name) => edits(said, name) <= Math.max(said.length, name.length) * ALIKE);
        }),
      );
    });
  }

  /** "A support" is either of the two seats, unless one of them was named. */
  function askedSeat(position, text) {
    const spoken = text.split(" ");
    if (position !== 4 && position !== 5) return position;
    return onlySupport(position, spoken) ? "support" : position;
  }
  const onlySupport = (position, spoken) =>
    position >= 4 &&
    spoken.some((word) => pack.support.test(word)) &&
    !spoken.some((word) => pack.seats[position - 1].test(word));

  /**
   * Puts right whose seats a question is about, where that was said outright.
   * "Their mid" is someone to beat with a pick, and someone whose help to take
   * away with a ban; "our carry" is the other way round. "Which carry" is the
   * seat asked for.
   */
  function checkQuestion(command, text) {
    const spoken = text.split(" ").filter((word) => !pack.fillers.test(word));
    const [mine, enemy, wanted] = [new Set(), new Set(), new Set()];
    for (const [i, word] of spoken.entries()) {
      const index = pack.seats.findIndex((said) => said.test(word));
      const seat = pack.support.test(word) ? "support" : index + 1;
      const before = spoken[i - 1];
      if (!seat || !before) continue;
      if (pack.whose.mine.test(before)) mine.add(seat);
      else if (pack.whose.enemy.test(before)) enemy.add(seat);
      else if (pack.which.test(before) || (command.ban && pack.verbs.pick.test(before))) wanted.add(seat);
    }
    const seats = (list) => [...new Set(list.map((whom) => (typeof whom === "number" ? askedSeat(whom, text) : whom)))];
    const [against, along] = [seats(command.vs), seats(command.with)];
    const [vs, beside] = command.ban ? [mine, enemy] : [enemy, mine];
    const sort = (own, other, right, wrong) => [
      ...own.filter((whom) => !(wrong.has(whom) && !right.has(whom)) && !wanted.has(whom)),
      ...other.filter((whom) => right.has(whom) && !wrong.has(whom) && !own.includes(whom)),
    ];
    const [seat] = wanted;
    return {
      ...command,
      position: wanted.size === 1 ? seat : askedSeat(command.position, text),
      vs: sort(against, along, vs, beside),
      with: sort(along, against, beside, vs),
    };
  }

  /**
   * Drops what the model made up: a hero nobody named, and a pick or a ban in
   * a speech that asks something, unless that part was said plainly. The user
   * is told it was not understood, because saying it again is cheaper than
   * finding a stray hero on the board.
   */
  function checkHeard(commands, text, board) {
    const placed = new Set([...board.mine, ...board.enemy, ...board.banned].map((hero) => hero.slug));
    const real = (whom) => !slugs.has(whom) || placed.has(whom) || wasSaid(whom, text);
    const asking = commands.some((command) => command.do === "show");
    const unanswered = !asking && pack.asks.test(text);
    const known = certain(text);
    return commands.flatMap((command) => {
      if (command.do === "show") {
        const asked = checkQuestion(command, text);
        return [{ ...asked, vs: asked.vs.filter(real), with: asked.with.filter(real) }];
      }
      if (!command.slug) return [command];
      if (unanswered && !known.get(command.slug)) return [{ do: "unclear" }];
      if (real(command.slug)) return [command];
      return asking || command.do === "remove" ? [] : [{ do: "missed" }];
    });
  }

  /** Puts right the sides and actions the model got wrong or left out, where the words are plain. */
  function checkSides(commands, text) {
    const known = certain(text, commands.map((command) => command.slug).filter((slug) => slugs.has(slug)));
    const written = new Set(commands.map((command) => command.slug));
    const put = ({ team, action }, slug, position) =>
      action === "ban" ? { do: "ban", by: team === "any" ? null : team, slug } : { do: "pick", team, slug, position };
    const checked = commands.map((command) => {
      const fact = (command.do === "pick" || command.do === "ban") && known.get(command.slug);
      return fact ? put(fact, command.slug, command.position ?? null) : command;
    });
    for (const [slug, fact] of known) if (fact && !written.has(slug)) checked.push(put(fact, slug, null));
    return checked;
  }

  return {
    mark,
    /** The model's commands, held to what was plainly said. */
    check: (commands, text, role, board = EMPTY) =>
      checkSeats(checkSides(checkHeard(commands, text, board), text), text, role),
    /**
     * Everything the speech model should expect to hear. Long names go without
     * the last vowel, when that is the one that changes; names of two letters
     * are left out, because they fit inside too many words to be listened for.
     */
    vocabulary: [...pack.words, ...names.map(({ said }) => said)]
      .map((said) => words(pack, said).join(" "))
      .filter((said) => said.replace(/ /g, "").length > 2)
      .map((said) => (said.length >= 5 && pack.inflection.vowel ? said.replace(pack.inflection.vowel, "") : said)),
    /**
     * The conversation up to the speech, with the examples as turns the model
     * has already answered, which it copies more faithfully than examples in
     * the rules. It never changes, so it is read once and stays cached.
     */
    messages: [
      { role: "system", content: rules },
      ...examples.flatMap(({ asked, answer }) => [
        { role: "user", content: asked },
        { role: "assistant", content: answer },
      ]),
    ],
    /** The same as one text, for an agent that takes instructions rather than a conversation. */
    instructions: `${rules}\n\nExamples:\n\n${examples.map(({ asked, answer }) => `${asked}\n${answer}`).join("\n\n")}`,
  };
}

/** llama.cpp's grammar for the commands, with the roster as the only heroes there are. */
export function commandGrammar(heroes) {
  const slugs = heroes.map((h) => JSON.stringify(h.slug)).join(" | ");
  return [
    `root ::= "none" | line ("\\n" line){0,39}`,
    `line ::= pick | ban | show | "remove " hero | "role " [1-5] | "undo" | "swap" | "reset"`,
    `pick ::= "pick " ("mine " | "enemy ") hero (" " seat)?`,
    `ban ::= "ban " ("mine " | "enemy " | "any ") hero`,
    `show ::= ("show " | "showban ") ("any" | seat) (" vs " whom){0,5} (" with " whom){0,5} (" has " trait){0,3}`,
    `whom ::= "all" | seat | hero`,
    `trait ::= ${TRAITS.map((t) => JSON.stringify(t)).join(" | ")}`,
    `seat ::= [1-5] | "support"`,
    // Without a way out the grammar would turn every misheard name into somebody.
    `hero ::= "unknown" | ${slugs}`,
  ].join("\n");
}

const seat = (word) => {
  const n = Number(word);
  return POSITIONS.includes(n) ? n : null;
};

/** "show 2 vs 1 vs support has blink", taken apart. */
function parseShow(ban, [asked, ...rest], slugs) {
  const show = { do: "show", ban, position: asked === "support" ? "support" : seat(asked), vs: [], with: [], has: [] };
  for (let i = 0; i + 1 < rest.length; i += 2) {
    const [link, what] = [rest[i], rest[i + 1]];
    if (link === "has" && TRAITS.includes(what)) show.has.push(what);
    if (link !== "vs" && link !== "with") continue;
    const whom = what === "all" || what === "support" || slugs.has(what) ? what : seat(what);
    if (whom) show[link].push(whom);
  }
  return show;
}

/** One line of the model's answer as the command the page applies, or null for "none" and noise. */
export function parseLine(line, slugs) {
  const [verb, ...rest] = line.trim().split(/\s+/);
  if (["pick", "ban", "remove", "show", "showban"].includes(verb) && rest.includes("unknown")) return { do: "missed" };
  switch (verb) {
    case "pick": {
      const [team, slug, position] = rest;
      if ((team !== "mine" && team !== "enemy") || !slugs.has(slug)) return null;
      return { do: "pick", team, slug, position: seat(position) };
    }
    case "ban": {
      const [by, slug] = rest;
      if (!["mine", "enemy", "any"].includes(by) || !slugs.has(slug)) return null;
      return { do: "ban", by: by === "any" ? null : by, slug };
    }
    case "remove":
      return slugs.has(rest[0]) ? { do: "remove", slug: rest[0] } : null;
    case "role": {
      const position = seat(rest[0]);
      return position ? { do: "role", position } : null;
    }
    case "show":
    case "showban":
      return parseShow(verb === "showban", rest, slugs);
    case "undo":
    case "swap":
    case "reset":
      return { do: verb };
    default:
      return null;
  }
}

/**
 * Whether a page may use this server. Any website can send a request to
 * localhost, so only pages from this computer may; any port, because `npm run
 * dev` has its own and passes /voice on.
 */
export function originAllowed(origin) {
  if (!origin) return true;
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(origin).hostname);
  } catch {
    return false;
  }
}

const isSide = (v) => v === "mine" || v === "enemy";

/** The page's half of a request, kept to the shapes the prompt is built from. */
export function readContext(raw, slugs) {
  let input;
  try {
    input = JSON.parse(raw ?? "{}") ?? {};
  } catch {
    input = {};
  }
  const list = (v, max) =>
    (Array.isArray(v) ? v : []).filter((x) => x && slugs.has(x.slug)).slice(0, max);
  const picks = (v) => list(v, 5).map((p) => ({ slug: p.slug, position: seat(p.position) }));
  const board = input.board ?? {};
  return {
    board: {
      mine: picks(board.mine),
      enemy: picks(board.enemy),
      banned: list(board.banned, 16).map((b) => ({ slug: b.slug, by: isSide(b.by) ? b.by : null })),
    },
    role: seat(input.role),
    language: typeof input.language === "string" ? input.language : null,
  };
}
