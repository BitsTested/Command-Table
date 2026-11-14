/** Serializable Commander table model. No functions, no Maps — safe for local save. */

export type Color = "W" | "U" | "B" | "R" | "G" | "C";

export interface CardPrinting {
  scryfallId: string;
  name: string;
  manaCost: string;
  cmc: number;
  typeLine: string;
  oracleText: string;
  power: string | null;
  toughness: string | null;
  loyalty: string | null;
  colors: Color[];
  colorIdentity: Color[];
  keywords: string[];
  producedMana: Color[];
  image: string | null;
  legalCommander: string;
}

export interface CardInstance {
  uid: string;
  printing: CardPrinting;
  owner: string;
  commander: boolean;
}

export interface Permanent extends CardInstance {
  controller: string;
  tapped: boolean;
  summoningSick: boolean;
  damage: number;
  plus1: number;
  minus1: number;
  powerBuff: number;
  toughnessBuff: number;
  token: boolean;
}

export interface Seat {
  id: string;
  name: string;
  kind: "human" | "ai";
  /** Paper pilot: the app does not draw a hidden digital hand for them. */
  physical: boolean;
  life: number;
  poison: number;
  handSize: number;
  monarch: boolean;
  eliminated: boolean;
  lostReason: string;
  identity: Color[];
  commanderCasts: Record<string, number>;
  /** Commander damage taken, keyed by the attacking commander card uid. */
  commanderDamage: Record<string, number>;
  landsPlayed: number;
  library: CardInstance[];
  hand: CardInstance[];
  graveyard: CardInstance[];
  exile: CardInstance[];
  commandZone: CardInstance[];
  battlefield: Permanent[];
}

export type EffectData =
  | { kind: "draw"; amount: number; x: boolean; who: "you" | "each" }
  | {
      kind: "damage";
      amount: number;
      x: boolean;
      target: "creature" | "any" | "opponent" | "each-creature" | "each-opponent" | "player";
    }
  | {
      kind: "destroy";
      mode: "creature" | "artifact" | "enchantment" | "permanent" | "all-creatures" | "all-nonland" | "all-artifacts";
    }
  | { kind: "counter" }
  | { kind: "gainLife"; amount: number }
  | { kind: "loseLife"; amount: number; who: "you" | "opponent" | "each-opponent" }
  | { kind: "ramp"; basicOnly: boolean; tapped: boolean }
  | {
      kind: "token";
      count: number;
      power: number;
      toughness: number;
      name: string;
      colors: Color[];
      artifact: boolean;
      keywords: string[];
    }
  | { kind: "pump"; power: number; toughness: number; who: "target" | "your-team" }
  | { kind: "bounce"; mode: "creature" | "permanent" }
  | { kind: "exile"; mode: "creature" | "permanent" }
  | { kind: "mill"; amount: number; who: "you" | "opponent" | "each" }
  | { kind: "counters"; amount: number }
  | { kind: "unknown"; text: string };

export type TargetKind = "creature" | "any" | "opponent" | "permanent" | "spell";

export interface Target {
  kind: "permanent" | "seat" | "stack";
  uid?: string;
  seatId?: string;
  stackId?: string;
}

export interface StackEntry {
  id: string;
  controller: number;
  card: CardInstance | null;
  name: string;
  permanent: boolean;
  fromCommand: boolean;
  effects: EffectData[];
  targets: Target[];
  x: number;
}

export interface AttackOrder {
  uid: string;
  targetSeat: string;
}

export interface BlockOrder {
  blockerUid: string;
  attackerUid: string;
}

export type Prompt =
  | { type: "action"; seat: number }
  | { type: "attackers"; seat: number }
  | { type: "blockers"; seat: number }
  | { type: "respond"; seat: number };

export type Phase =
  | "untap"
  | "upkeep"
  | "draw"
  | "main1"
  | "declareAttackers"
  | "declareBlockers"
  | "combatDamage"
  | "main2"
  | "end";

export interface LogLine {
  id: number;
  text: string;
  tone: "info" | "good" | "danger";
}

export interface ManaPool {
  W: number;
  U: number;
  B: number;
  R: number;
  G: number;
  C: number;
}

export interface GameState {
  version: 1;
  seed: number;
  rng: number;
  seq: number;
  nextId: number;
  turn: number;
  active: number;
  phase: Phase;
  seats: Seat[];
  stack: StackEntry[];
  /** Passes since the top spell was cast. Spell resolves when every other living seat has passed. */
  passes: number;
  prompt: Prompt | null;
  attackers: AttackOrder[];
  blocks: BlockOrder[];
  defendQueue: string[];
  /** Seat currently declaring blockers, kept while a spell is on the stack. */
  blocking: number | null;
  mana: Record<string, ManaPool>;
  log: LogLine[];
  logId: number;
  winner: string | null;
  lastError: string;
}

export interface DeckCardRef {
  printing: CardPrinting;
  count: number;
  commander: boolean;
}

export interface SavedDeck {
  id: string;
  name: string;
  commander: string;
  identity: Color[];
  listText: string;
  cards: DeckCardRef[];
  unknown: string[];
  warnings: string[];
  importedAt: number;
}

export const GAME_SAVE_KEY = "command-table-active";
