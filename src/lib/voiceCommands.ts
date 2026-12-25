import type { BanSide, DraftPick, Hero, Position } from "../types";
import type { HeroQuestion } from "./heroQuestion";
import { MAX_BANS, TEAM_SIZE, draftReducer, type DraftState } from "./draftState";

/** What the voice server answers with; scripts/voice-prompt.mjs writes these. */
export type VoiceCommand =
  | { do: "pick"; team: BanSide; slug: string; position: Position | null }
  /** `by` is null when it was not said whose ban it was. */
  | { do: "ban"; by: BanSide | null; slug: string }
  | { do: "remove"; slug: string }
  | { do: "role"; position: Position }
  /** A request to see heroes to pick. */
  | ({ do: "show" } & HeroQuestion)
  | { do: "undo" }
  | { do: "swap" }
  | { do: "reset" }
  /** A pick or a ban of a hero whose name could not be made out. */
  | { do: "missed" }
  /** Something the server could not make sense of, so nothing was done about it. */
  | { do: "unclear" };

export interface VoiceOutcome {
  text: string;
  tone: "mine" | "enemy" | "banned" | "plain" | "refused";
}

export interface VoiceContext {
  heroOf: (slug: string) => Hero | undefined;
  /** The seat a click would give this hero, when none was said. */
  seatFor: (slug: string, side: BanSide, team: DraftPick[], role: Position | null) => Position | null;
  /** What to say about a question, asked of the board as this speech leaves it. */
  ask: (question: HeroQuestion, board: DraftState) => VoiceOutcome[];
  /** The board before the last speech, or null when there is nothing voice may take back. */
  before: DraftState | null;
  role: Position | null;
}

export interface VoiceResult {
  next: DraftState;
  role: Position | null;
  outcomes: VoiceOutcome[];
  /** What was asked and has an answer on this board. */
  question: HeroQuestion | null;
  /**
   * The speech asked something or did something, so an answer to an earlier
   * question is out of date. One that was not understood leaves it standing.
   */
  movedOn: boolean;
}

type HeroCommand = Extract<VoiceCommand, { slug: string }>;

const OWNER: Record<BanSide, string> = { mine: "Your", enemy: "Enemy" };

const refused = (text: string): VoiceOutcome => ({ text, tone: "refused" });
const UNCLEAR = "Did not understand, so nothing was changed. Say it another way";
const plain = (text: string): VoiceOutcome => ({ text, tone: "plain" });

/**
 * One command about one hero, through the same reducer as a click.
 *
 * A click on a hero already in the slot takes them out again. Said twice, a pick
 * is still a pick, so every "already there" case stops here before the reducer.
 */
function playHero(
  state: DraftState,
  command: HeroCommand,
  ctx: VoiceContext,
  role: Position | null,
): { next: DraftState; outcome: VoiceOutcome } {
  const refuse = (text: string) => ({ next: state, outcome: refused(text) });
  const { slug } = command;
  const hero = ctx.heroOf(slug);
  if (!hero) return refuse(`${slug} is not in the hero data`);
  const ban = state.banned.find((b) => b.slug === slug);

  if (command.do === "remove") {
    const next = draftReducer(state, { type: "remove", slug });
    return { next, outcome: plain(`Removed: ${hero.name}`) };
  }

  if (command.do === "ban") {
    const { by } = command;
    if (ban && (by === null || ban.by === by)) return refuse(`${hero.name} is already banned`);
    if (!ban && state.banned.length >= MAX_BANS) return refuse(`The ban list is full: ${hero.name}`);
    return {
      next: draftReducer(state, { type: "assign", slug, slot: "banned", by }),
      outcome: { text: `${by ? `${OWNER[by]} ban` : "Ban"}: ${hero.name}`, tone: "banned" },
    };
  }

  const { team, position } = command;
  const picks = state[team];
  const current = picks.find((p) => p.slug === slug);
  const said = (seat: Position | null): VoiceOutcome => ({
    text: `${OWNER[team]} pick: ${hero.name}${seat ? `, pos ${seat}` : ""}`,
    tone: team,
  });
  if (current) {
    if (position === null || position === current.position) return refuse(`${hero.name} is already picked`);
    return { next: draftReducer(state, { type: "setPosition", slug, position }), outcome: said(position) };
  }
  if (picks.length >= TEAM_SIZE) return refuse(`${OWNER[team]} team is full: ${hero.name}`);
  const seat = position ?? ctx.seatFor(slug, team, picks, role);
  // Seated in a second step, because that is the one that takes the seat from whoever holds it.
  let next = draftReducer(state, { type: "assign", slug, slot: team, position: null });
  if (seat !== null) next = draftReducer(next, { type: "setPosition", slug, position: seat });
  return { next, outcome: said(seat) };
}

/**
 * The last word on each hero. People correct themselves mid-sentence, and a
 * model that writes both the slip and the correction still means the second.
 */
function lastWords(commands: HeroCommand[]): HeroCommand[] {
  const last = new Map<string, HeroCommand>();
  for (const command of commands) {
    const earlier = last.get(command.slug);
    last.delete(command.slug);
    const seated =
      command.do === "pick" && command.position === null && earlier?.do === "pick" && earlier.team === command.team
        ? { ...command, position: earlier.position }
        : command;
    last.set(command.slug, seated);
  }
  return [...last.values()];
}

/** The seat the user is still to pick for, which is what they mean when they ask without naming one. */
const openRole = (state: DraftState, role: Position | null) =>
  role && !state.mine.some((p) => p.position === role) ? role : null;

/** One speech asks one question, even when its conditions came apart into several commands. */
function oneQuestion(commands: VoiceCommand[], open: Position | null): HeroQuestion | null {
  const asked = commands.filter((c): c is Extract<VoiceCommand, { do: "show" }> => c.do === "show");
  if (!asked.length) return null;
  const ban = asked.some((q) => q.ban);
  return {
    ban,
    // My own seat says what I am to pick, not what they are.
    position: asked.find((q) => q.position)?.position ?? (ban ? null : open),
    vs: [...new Set(asked.flatMap((q) => q.vs))],
    with: [...new Set(asked.flatMap((q) => q.with))],
    has: [...new Set(asked.flatMap((q) => q.has))],
  };
}

/** One speech played on the board: what it becomes, and what to say was done. */
export function playSpeech(draft: DraftState, commands: VoiceCommand[], ctx: VoiceContext): VoiceResult {
  let state = draft;
  let role = ctx.role;
  const outcomes: VoiceOutcome[] = [];
  let heroes: HeroCommand[] = [];

  // Said seats go first, so a hero without one is not put where the next one was said to play.
  const playHeroes = () => {
    const seated = (c: HeroCommand) => c.do === "pick" && c.position !== null;
    const words = lastWords(heroes);
    const done = new Map<string, VoiceOutcome>();
    const rank = (c: HeroCommand) => (c.do === "remove" ? 0 : seated(c) ? 1 : 2);
    for (const command of [...words].sort((a, b) => rank(a) - rank(b))) {
      const known = [...state.mine, ...state.enemy, ...state.banned].some((h) => h.slug === command.slug);
      // A slip the speaker took back before it ever reached the board.
      if (command.do === "remove" && !known) continue;
      const { next, outcome } = playHero(state, command, ctx, role);
      state = next;
      done.set(command.slug, outcome);
    }
    for (const { slug } of words) if (done.has(slug)) outcomes.push(done.get(slug)!);
    heroes = [];
  };

  // My own seat matters to where teammates go, so it is settled before any of them.
  const said = commands.filter((c) => c.do === "role").pop();
  if (said?.do === "role") role = said.position;

  for (const command of commands) {
    if ("slug" in command) {
      heroes.push(command);
      continue;
    }
    if (command.do === "role" || command.do === "show") continue;
    playHeroes();
    if (command.do === "missed") outcomes.push(refused("Did not catch a hero, say it again"));
    if (command.do === "unclear" && !outcomes.some((o) => o.text === UNCLEAR)) outcomes.push(refused(UNCLEAR));
    if (command.do === "swap") {
      state = draftReducer(state, { type: "swapTeams" });
      outcomes.push(plain("Sides swapped"));
    }
    if (command.do === "reset") {
      state = draftReducer(state, { type: "reset" });
      role = said?.do === "role" ? said.position : null;
      outcomes.push(plain("Draft cleared"));
    }
    if (command.do === "undo") {
      if (ctx.before) state = ctx.before;
      outcomes.push(ctx.before ? plain("Undone") : refused("Nothing to undo"));
    }
  }
  playHeroes();
  if (said?.do === "role") outcomes.push(plain(`You play pos ${said.position}`));
  const question = oneQuestion(commands, openRole(state, role));
  const answer = question ? ctx.ask(question, state) : [];
  outcomes.push(...answer);
  const unanswered = answer.length > 0 && answer.every((o) => o.tone === "refused");
  const movedOn = question !== null || outcomes.some((o) => o.tone !== "refused");
  return { next: state, role, outcomes, question: unanswered ? null : question, movedOn };
}
