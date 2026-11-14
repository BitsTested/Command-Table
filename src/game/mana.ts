import type { CardPrinting, Color, ManaPool } from "./types.ts";

export function emptyPool(): ManaPool {
  return { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
}

export function poolCount(pool: ManaPool): number {
  return pool.W + pool.U + pool.B + pool.R + pool.G + pool.C;
}

export type Pip =
  | { kind: "generic"; n: number }
  | { kind: "color"; color: Color }
  | { kind: "hybrid"; colors: Color[] }
  | { kind: "phyrexian"; color: Color }
  | { kind: "x" };

const COLOR_SET = new Set(["W", "U", "B", "R", "G", "C"]);

export function isColor(value: string): value is Color {
  return COLOR_SET.has(value);
}

/** Parse a Scryfall mana cost like `{2}{G}{G/U}`. `{X}` is tracked separately. */
export function parseManaCost(cost: string): Pip[] {
  const pips: Pip[] = [];
  const re = /\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(cost))) {
    const raw = match[1].toUpperCase();
    if (/^\d+$/.test(raw)) {
      pips.push({ kind: "generic", n: Number(raw) });
    } else if (raw === "X" || raw === "Y" || raw === "Z") {
      pips.push({ kind: "x" });
    } else if (raw === "S") {
      pips.push({ kind: "generic", n: 1 });
    } else if (raw.endsWith("/P")) {
      const color = raw.slice(0, -2);
      pips.push({ kind: "phyrexian", color: isColor(color) ? color : "C" });
    } else if (raw.includes("/")) {
      const colors = raw.split("/").filter(isColor);
      if (colors.length) pips.push({ kind: "hybrid", colors });
    } else if (isColor(raw)) {
      pips.push({ kind: "color", color: raw });
    }
  }
  return pips;
}

export function genericInCost(pips: Pip[]): number {
  return pips.reduce((sum, pip) => (pip.kind === "generic" ? sum + pip.n : sum), 0);
}

export function costHasX(pips: Pip[]): boolean {
  return pips.some((pip) => pip.kind === "x");
}

export interface ManaSource {
  id: string;
  options: Color[][];
}

const BASIC: Record<string, Color> = {
  plains: "W",
  island: "U",
  swamp: "B",
  mountain: "R",
  forest: "G",
  wastes: "C",
};

function symbolsToColors(chunk: string): Color[] {
  const colors: Color[] = [];
  const re = /\{([^}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(chunk))) {
    const raw = match[1].toUpperCase();
    if (isColor(raw)) colors.push(raw);
  }
  return colors;
}

/** Bundles of mana a single "add …" instruction produces. `{C}{C}` is one bundle. */
export function extractAddBundles(oracle: string): Color[][] {
  const bundles: Color[][] = [];
  const re = /add\s+((?:\{[^}]+\}\s*(?:or\s+)?)+)/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(oracle))) {
    const chunk = match[1];
    const parts = /\bor\b/i.test(chunk) ? chunk.split(/\s+or\s+/i) : [chunk];
    for (const part of parts) {
      const colors = symbolsToColors(part);
      if (colors.length) bundles.push(colors);
    }
  }
  return bundles;
}

/**
 * What tapping this permanent can add. Each entry is one legal choice.
 * Returns null when the card has no mana ability the table understands.
 */
export function manaOptions(card: CardPrinting, identity: Color[]): Color[][] | null {
  const text = card.oracleText.toLowerCase();
  const type = card.typeLine.toLowerCase();
  const land = type.includes("land");
  const taps =
    land ||
    /\{t\}/.test(card.oracleText) ||
    text.includes("{t}") ||
    text.includes("tap:");

  if (!taps && !land) return null;

  const fromOracle = extractAddBundles(card.oracleText);
  if (fromOracle.length) return fromOracle;

  if (card.producedMana.length) {
    return card.producedMana.map((color) => [color]);
  }

  if (land) {
    const basics = Object.entries(BASIC).filter(([name]) => type.includes(name));
    if (basics.length) return basics.map(([, color]) => [color]);
  }

  const any =
    text.includes("any color") ||
    text.includes("any type") ||
    text.includes("any one color");
  if (any) {
    const inIdentity = text.includes("commander");
    const colors = (inIdentity ? identity : (["W", "U", "B", "R", "G"] as Color[])).filter(
      (color) => color !== "C",
    );
    const pool = colors.length ? colors : (["W", "U", "B", "R", "G"] as Color[]);
    return pool.map((color) => [color]);
  }

  return null;
}

export function entersTapped(card: CardPrinting, life: number): { tapped: boolean; lifePaid: number } {
  const text = card.oracleText.toLowerCase();
  if (!text.includes("tapped")) return { tapped: false, lifePaid: 0 };
  if (!(text.includes("enters the battlefield tapped") || text.includes("enters tapped"))) {
    return { tapped: false, lifePaid: 0 };
  }
  if (text.includes("you may pay 2 life") && text.includes("if you don't")) {
    return life > 8 ? { tapped: false, lifePaid: 2 } : { tapped: true, lifePaid: 0 };
  }
  return { tapped: true, lifePaid: 0 };
}

function bestSize(source: ManaSource): number {
  return source.options.reduce((max, option) => Math.max(max, option.length), 0);
}

export function availableManaCount(floating: ManaPool, sources: ManaSource[]): number {
  return poolCount(floating) + sources.reduce((sum, source) => sum + bestSize(source), 0);
}

export interface PayResult {
  floating: ManaPool;
  tappedIds: string[];
  lifePaid: number;
}

interface PayFrame {
  floating: ManaPool;
  used: boolean[];
  tapped: string[];
  lifePaid: number;
}

type SpecificPip =
  | { kind: "color"; color: Color }
  | { kind: "hybrid"; colors: Color[] }
  | { kind: "phyrexian"; color: Color };

/**
 * Pay a cost from floating mana and untapped sources.
 * Colored requirements backtrack; generic mana is paid from whatever is left.
 * `{X}` is not paid here — callers add generic mana for the chosen X.
 */
export function tryPay(
  floatingIn: ManaPool,
  sources: ManaSource[],
  pips: Pip[],
  life: number,
): PayResult | null {
  const specific: SpecificPip[] = [];
  let generic = 0;
  for (const pip of pips) {
    if (pip.kind === "generic") generic += pip.n;
    else if (pip.kind !== "x") specific.push(pip);
  }

  const budget = { n: 0 };
  const paid = paySpecific(
    specific,
    0,
    { ...floatingIn },
    sources,
    sources.map(() => false),
    [],
    life,
    0,
    budget,
  );
  if (!paid) return null;

  const unused = sources.filter((_, index) => !paid.used[index]);
  unused.sort((a, b) => bestSize(b) - bestSize(a));
  const floating = { ...paid.floating };
  const tappedIds = [...paid.tapped];
  let have = poolCount(floating);
  for (const source of unused) {
    if (have >= generic) break;
    const option = source.options.reduce((best, current) =>
      current.length > best.length ? current : best,
    );
    if (!option.length) continue;
    for (const color of option) floating[color] += 1;
    have += option.length;
    tappedIds.push(source.id);
  }
  if (have < generic) return null;

  let need = generic;
  for (const color of ["C", "W", "U", "B", "R", "G"] as Color[]) {
    const take = Math.min(floating[color], need);
    floating[color] -= take;
    need -= take;
  }
  return { floating, tappedIds, lifePaid: paid.lifePaid };
}

function paySpecific(
  pips: SpecificPip[],
  index: number,
  floating: ManaPool,
  sources: ManaSource[],
  used: boolean[],
  tapped: string[],
  life: number,
  lifePaid: number,
  budget: { n: number },
): PayFrame | null {
  if (budget.n++ > 8000) return null;
  if (index >= pips.length) {
    return { floating: { ...floating }, used: used.slice(), tapped: tapped.slice(), lifePaid };
  }

  const pip = pips[index];
  const colors = pip.kind === "hybrid" ? pip.colors : [pip.color];

  for (const color of colors) {
    if (floating[color] <= 0) continue;
    floating[color] -= 1;
    const hit = paySpecific(pips, index + 1, floating, sources, used, tapped, life, lifePaid, budget);
    floating[color] += 1;
    if (hit) return hit;
  }

  for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex++) {
    if (used[sourceIndex]) continue;
    const source = sources[sourceIndex];
    for (const color of colors) {
      const option = source.options.find((bundle) => bundle.includes(color));
      if (!option) continue;
      used[sourceIndex] = true;
      for (const produced of option) floating[produced] += 1;
      floating[color] -= 1;
      tapped.push(source.id);
      const hit = paySpecific(pips, index + 1, floating, sources, used, tapped, life, lifePaid, budget);
      tapped.pop();
      floating[color] += 1;
      for (const produced of option) floating[produced] -= 1;
      used[sourceIndex] = false;
      if (hit) return hit;
    }
  }

  if (pip.kind === "phyrexian" && life - lifePaid >= 2) {
    const hit = paySpecific(pips, index + 1, floating, sources, used, tapped, life, lifePaid + 2, budget);
    if (hit) return hit;
  }

  return null;
}
