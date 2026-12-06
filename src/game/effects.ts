import type { CardPrinting, Color, EffectData, TargetKind } from "./types.ts";

/**
 * Oracle → data. First matching sentence wins one effect.
 * On resolution, permanents only keep enters-the-battlefield sentences.
 * Instants and sorceries keep every sentence.
 *
 * To teach the table a new line of text: add a branch in `matchSentence`,
 * then handle that `kind` in `applyEffect` (`engine.ts`). See CODEX.md.
 */

const WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};

const COLOR_WORDS: Record<string, Color> = {
  white: "W",
  blue: "U",
  black: "B",
  red: "R",
  green: "G",
  colorless: "C",
};

function wordsToNumber(word: string): number | null {
  const lower = word.toLowerCase();
  if (lower === "x") return -1;
  if (/^\d+$/.test(lower)) return Number(lower);
  return WORDS[lower] ?? null;
}

/** Match a complete Oracle ability line so conditional or optional draws stay manual. */
export function drawsOnControllerUpkeep(card: CardPrinting): boolean {
  return card.oracleText.split("\n").some((line) =>
    /^at the beginning of your upkeep, draw a card\.?$/i.test(line.trim()),
  );
}

export function parseOracle(card: CardPrinting): EffectData[] {
  const type = card.typeLine.toLowerCase();
  const spell = type.includes("instant") || type.includes("sorcery");
  const sentences = card.oracleText
    .split(/\n+|(?<=\.)\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const effects: EffectData[] = [];

  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();
    const triggered = /\b(when|whenever|at the beginning)\b/.test(lower);
    const etb = /enters the battlefield|enters,/.test(lower);
    if (!spell && !(triggered && etb)) continue;
    const parsed = matchSentence(sentence);
    if (parsed) effects.push(parsed);
    else if (spell) effects.push({ kind: "unknown", text: sentence.slice(0, 220) });
  }

  if (spell && effects.length === 0 && card.oracleText.trim()) {
    effects.push({ kind: "unknown", text: card.oracleText.slice(0, 220) });
  }
  return effects;
}

export function matchSentence(sentence: string): EffectData | null {
  const text = sentence.trim();
  const lower = text.toLowerCase();

  if (/counter target spell/.test(lower)) return { kind: "counter" };

  if (/destroy all creatures/.test(lower)) return { kind: "destroy", mode: "all-creatures" };
  if (/destroy all nonland permanents/.test(lower) || /destroy all permanents/.test(lower)) {
    return { kind: "destroy", mode: "all-nonland" };
  }
  if (/destroy all artifacts/.test(lower)) return { kind: "destroy", mode: "all-artifacts" };

  const destroyTarget = lower.match(
    /destroy target (creature|artifact|enchantment|permanent)s?/,
  );
  if (destroyTarget) {
    const mode = destroyTarget[1] as "creature" | "artifact" | "enchantment" | "permanent";
    return { kind: "destroy", mode };
  }

  const damage = lower.match(
    /deals? (\d+|x|a|an|one|two|three|four|five|six|seven|eight|nine|ten) damage to ([^.]+)/,
  );
  if (damage) {
    const raw = wordsToNumber(damage[1]);
    const amount = raw === null ? 0 : raw === -1 ? 0 : raw;
    const x = raw === -1;
    const dest = damage[2];
    let target: Extract<EffectData, { kind: "damage" }>["target"] = "creature";
    if (/each creature/.test(dest)) target = "each-creature";
    else if (/each opponent/.test(dest)) target = "each-opponent";
    else if (/each player/.test(dest) || /any target/.test(dest) && /each/.test(dest)) target = "player";
    else if (/any target/.test(dest)) target = "any";
    else if (/target opponent/.test(dest) || /target player/.test(dest)) target = "opponent";
    else if (/to you\b/.test(dest)) target = "player";
    return { kind: "damage", amount, x, target };
  }

  const draw = lower.match(
    /\b(?:each player draws|you draw|draw)s?\s+(?:a card|cards|(\d+|x|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+cards?)/,
  );
  if (draw || /^draw a card/.test(lower) || /you draw a card/.test(lower)) {
    const token = draw?.[1];
    const raw = !token || token === "a" || token === "an" ? 1 : wordsToNumber(token);
    const who = /each player draws/.test(lower) ? "each" : "you";
    return { kind: "draw", amount: raw === -1 || raw === null ? 0 : raw, x: raw === -1, who };
  }

  const gain = lower.match(/you gain (\d+|x) life/);
  if (gain) {
    const raw = wordsToNumber(gain[1]);
    return { kind: "gainLife", amount: raw === null || raw < 0 ? 0 : raw };
  }

  const loseEach = lower.match(/each opponent loses (\d+) life/);
  if (loseEach) return { kind: "loseLife", amount: Number(loseEach[1]), who: "each-opponent" };
  const loseOne = lower.match(/target (?:player|opponent) loses (\d+) life/);
  if (loseOne) return { kind: "loseLife", amount: Number(loseOne[1]), who: "opponent" };

  if (/search your library for (?:a |an )?(?:basic )?land/.test(lower)) {
    return {
      kind: "ramp",
      basicOnly: /basic land/.test(lower) || /basic /.test(lower),
      tapped: /tapped/.test(lower),
    };
  }

  if (/treasure token/.test(lower)) {
    const count = leadingCount(lower) ?? 1;
    return {
      kind: "token",
      count,
      power: 0,
      toughness: 0,
      name: "Treasure",
      colors: [],
      artifact: true,
      keywords: [],
    };
  }

  const token = lower.match(
    /create (?:(x|\d+|a|an|one|two|three|four|five|six|seven|eight)\s+)?(?:(\d+)\/(\d+)\s+)?(?:(white|blue|black|red|green|colorless)\s+)?([a-z]+)?\s*(creature )?tokens?/,
  );
  if (token && (token[2] || token[6] || /token/.test(lower))) {
    const countRaw = token[1] ? wordsToNumber(token[1]) : 1;
    const name = token[5] ? token[5][0].toUpperCase() + token[5].slice(1) : "Token";
    const color = token[4] ? COLOR_WORDS[token[4]] : null;
    return {
      kind: "token",
      count: countRaw === null || countRaw < 0 ? 1 : countRaw,
      power: token[2] ? Number(token[2]) : 1,
      toughness: token[3] ? Number(token[3]) : 1,
      name,
      colors: color ? [color] : [],
      artifact: /artifact/.test(lower) && !token[6],
      keywords: [],
    };
  }

  const pump = lower.match(/gets? \+(\d+)\/\+(\d+)/);
  if (pump) {
    const team = /each creature you control|creatures you control/.test(lower);
    return {
      kind: "pump",
      power: Number(pump[1]),
      toughness: Number(pump[2]),
      who: team ? "your-team" : "target",
    };
  }

  if (/return target creature/.test(lower) && /hand/.test(lower)) return { kind: "bounce", mode: "creature" };
  if (/return target (?:nonland )?permanent/.test(lower) && /hand/.test(lower)) {
    return { kind: "bounce", mode: "permanent" };
  }

  if (/exile target creature/.test(lower)) return { kind: "exile", mode: "creature" };
  if (/exile target (?:nonland )?permanent/.test(lower)) return { kind: "exile", mode: "permanent" };

  const mill = lower.match(
    /(?:mills?|put(?:s)? the top) (\d+|x) cards? (?:of |from )?(?:their|his or her|your|target player's|target opponent's)? ?librar/,
  );
  if (mill) {
    const raw = wordsToNumber(mill[1]);
    const who = /each/.test(lower)
      ? "each"
      : /target opponent|target player|their library/.test(lower)
        ? "opponent"
        : "you";
    return { kind: "mill", amount: raw === null || raw < 0 ? 0 : raw, who };
  }
  const millShort = lower.match(/\bmill (\d+) cards?/);
  if (millShort) return { kind: "mill", amount: Number(millShort[1]), who: "you" };

  const counters = lower.match(/put (?:(a|an|one|\d+) )?(\+1\/\+1 )counter/);
  if (counters) {
    const raw = counters[1] ? wordsToNumber(counters[1]) : 1;
    return { kind: "counters", amount: raw && raw > 0 ? raw : 1 };
  }

  return null;
}

function leadingCount(lower: string): number | null {
  const match = lower.match(/create (?:(x|\d+|a|an|one|two|three|four)\s+)/);
  if (!match) return null;
  const raw = wordsToNumber(match[1]);
  return raw === null || raw < 0 ? 1 : raw;
}

export function requiredTarget(effects: EffectData[]): TargetKind | null {
  for (const effect of effects) {
    if (effect.kind === "counter") return "spell";
    if (effect.kind === "damage") {
      if (effect.target === "any") return "any";
      if (effect.target === "opponent" || effect.target === "player") return "opponent";
      if (effect.target === "creature") return "creature";
    }
    if (effect.kind === "destroy" && !effect.mode.startsWith("all")) {
      return effect.mode === "creature" ? "creature" : "permanent";
    }
    if (effect.kind === "bounce") return effect.mode === "creature" ? "creature" : "permanent";
    if (effect.kind === "exile") return effect.mode === "creature" ? "creature" : "permanent";
    if (effect.kind === "pump" && effect.who === "target") return "creature";
    if (effect.kind === "loseLife" && effect.who === "opponent") return "opponent";
    if (effect.kind === "mill" && effect.who === "opponent") return "opponent";
  }
  return null;
}
