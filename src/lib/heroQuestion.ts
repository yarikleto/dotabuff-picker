import type { Dataset, DraftPick, Hero, Position, Settings } from "../types";
import { HEROES_WITH, TRAIT_LABEL, type HeroTrait } from "./heroTraits";
import { POSITION_LABEL, playsRole } from "./roles";
import { explain, rankAll, type DraftView } from "./scoring";

/** One side of a question: the whole team, whoever plays a seat there, or one hero by slug. */
export type Whom = "all" | "support" | Position | (string & {});

/** "A mid with a blink who beats their carry", in parts. */
export interface HeroQuestion {
  /** Whom to ban rather than whom to pick: everything is then read from the enemy's side. */
  ban: boolean;
  position: Position | "support" | null;
  vs: Whom[];
  with: Whom[];
  has: HeroTrait[];
}

/** How many heroes an answer puts forward: named in the voice strip, framed and numbered in the grid. */
export const LEADERS = 5;

export interface HeroAnswer {
  /** What to do, in words, naming the heroes the question came down to: "Pick a mid against Puck". */
  label: string;
  /** Best first: every free hero who fits, and what they are worth by what was asked. */
  heroes: Array<{ hero: Hero; score: number }>;
  /** Parts of the question the board has no hero for yet, in words. */
  missing: string[];
}

const SUPPORTS: Position[] = [4, 5];
const seats = (position: HeroQuestion["position"]): Array<Position | null> =>
  position === "support" ? SUPPORTS : [position];
const seatName = (seat: Position | "support") => (seat === "support" ? "supports" : seat === 1 ? "carry" : POSITION_LABEL[seat].toLowerCase());

const WANTED: Record<Position | "support", string> = {
  1: "a carry",
  2: "a mid",
  3: "an offlaner",
  4: "a soft support",
  5: "a hard support",
  support: "a support",
};

/** The heroes one part of a question is about. A hero named outright counts whether or not they are on the board. */
function find(whom: Whom, team: DraftPick[]): DraftPick[] {
  if (whom === "all") return team;
  if (whom === "support") return team.filter((p) => p.position && SUPPORTS.includes(p.position));
  if (typeof whom === "number") return team.filter((p) => p.position === whom);
  return [team.find((p) => p.slug === whom) ?? { slug: whom, position: null }];
}

function gather(parts: Whom[], team: DraftPick[], owner: string) {
  const found = new Map<string, DraftPick>();
  const missing: string[] = [];
  for (const whom of parts) {
    const heroes = find(whom, team);
    for (const pick of heroes) found.set(pick.slug, pick);
    if (!heroes.length) {
      missing.push(whom === "all" ? `${owner} heroes` : `${owner} ${seatName(whom as Position | "support")}`);
    }
  }
  return { picks: [...found.values()], missing };
}

/**
 * Heroes for a question, ranked by what it asked and nothing else: "beats their
 * carry" is the edge over that one hero, however the rest of the draft looks.
 * A question with nobody in it, "a mid with a stun", is ranked as the pick list
 * is.
 *
 * Whom to ban is the same question asked for the enemy: who would beat *my*
 * heroes, or stands well beside the ones they have. Scores are then theirs too,
 * as in the ban list.
 */
export function answerQuestion(
  data: Dataset,
  draft: DraftView,
  settings: Settings,
  question: HeroQuestion,
  intent: Map<string, number> | null = null,
): HeroAnswer {
  const mode = question.ban ? "ban" : "pick";
  const mine = { team: draft.mine, owner: "allied" };
  const theirs = { team: draft.enemy, owner: "enemy" };
  const [rivals, friends] = question.ban ? [mine, theirs] : [theirs, mine];
  const against = gather(question.vs, rivals.team, rivals.owner);
  const beside = gather(question.with, friends.team, friends.owner);
  const names = (picks: DraftPick[]) => picks.map((p) => data.bySlug.get(p.slug)?.name ?? p.slug).join(", ");
  const label = [
    question.ban ? "Ban" : "Pick",
    question.position ? WANTED[question.position] : "a hero",
    question.has.length ? `with ${question.has.map((trait) => TRAIT_LABEL[trait]).join(" and ")}` : null,
    against.picks.length ? `against ${names(against.picks)}` : null,
    beside.picks.length ? `who plays well with ${names(beside.picks)}` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const missing = [...against.missing, ...beside.missing];

  const fits = (hero: Hero, seat: Position | null) =>
    playsRole(hero, seat) && question.has.every((trait) => HEROES_WITH[trait].has(hero.slug));
  const best = new Map<string, { hero: Hero; score: number }>();
  const offer = (hero: Hero, score: number) => {
    const known = best.get(hero.slug);
    if (!known || score > known.score) best.set(hero.slug, { hero, score });
  };

  const named = against.picks.length + beside.picks.length > 0;
  // Asked about somebody who is not there: an answer to another question would pass for this one.
  if (!named && missing.length) return { label, heroes: [], missing };

  for (const seat of seats(question.position)) {
    // Ranked over the whole draft even when the question is narrower, for its list of who is still free.
    const open = { ...settings, minRoleFit: 0, minWinRate: 0 };
    for (const { hero, score } of rankAll(data, draft, open, seat, mode, intent)) {
      if (!fits(hero, seat)) continue;
      if (!named) {
        offer(hero, score);
        continue;
      }
      const read = explain(data, hero.slug, seat, against.picks, settings, beside.picks, draft.lanePlan);
      if (!read.contributions.length && !read.synergyContributions.length) continue;
      offer(hero, read.mean + settings.synergyWeight * read.synergyMean);
    }
  }
  return { label, heroes: [...best.values()].sort((a, b) => b.score - a.score), missing };
}
