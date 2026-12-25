/** What a hero can be asked to have. The voice server's grammar names the same ones, see TRAITS in scripts/voice-prompt.mjs. */
export type HeroTrait = "blink" | "stun" | "silence" | "invisible" | "heal";

export const TRAIT_LABEL: Record<HeroTrait, string> = {
  blink: "a blink or a jump",
  stun: "a stun",
  silence: "a silence",
  invisible: "invisibility",
  heal: "a heal for allies",
};

const list = (slugs: string) => new Set(slugs.trim().split(/\s+/));

/**
 * Written by hand, from the heroes' own abilities: not items, and not what only
 * a talent, a facet, Scepter or Shard adds. A patch that reworks a hero can
 * change their line here.
 */
export const HEROES_WITH: Record<HeroTrait, ReadonlySet<string>> = {
  /** Crosses ground at once or in a burst, by their own choice. */
  blink: list(`
    anti-mage clockwerk earth-spirit ember-spirit faceless-void huskar io kez magnus marci meepo mirana monkey-king
    morphling natures-prophet pangolier phantom-assassin phantom-lancer phoenix primal-beast puck queen-of-pain riki
    sand-king slark snapfire spectre spirit-breaker storm-spirit techies timbersaw tusk void-spirit
  `),
  stun: list(`
    alchemist ancient-apparition anti-mage bane beastmaster centaur-warrunner chaos-knight clockwerk dark-willow
    dawnbreaker doom dragon-knight earth-spirit earthshaker enigma gyrocopter hoodwink invoker jakiro kunkka leshrac lina
    lion luna magnus marci mars medusa mirana monkey-king morphling necrophos nyx-assassin ogre-magi pangolier phoenix
    primal-beast puck rubick sand-king slardar sniper snapfire spirit-breaker sven techies tidehunter tiny tusk
    vengeful-spirit visage warlock windranger witch-doctor wraith-king
  `),
  silence: list(`
    bloodseeker death-prophet disruptor drow-ranger earth-spirit grimstroke kez night-stalker puck riki silencer
    skywrath-mage
  `),
  invisible: list(`
    bounty-hunter clinkz invoker mirana nyx-assassin riki sand-king templar-assassin weaver
  `),
  heal: list(`
    abaddon chen dawnbreaker dazzle enchantress io juggernaut largo legion-commander necrophos omniknight oracle
    phoenix treant-protector undying warlock winter-wyvern witch-doctor
  `),
};
