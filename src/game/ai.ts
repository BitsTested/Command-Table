import { hasKeyword, isCreature, isInstantSpeed, isLand, powerOf, toughnessOf } from "./card.ts";
import { canBeBlocked, menaceNeedsTwo, type Combatant } from "./combat.ts";
import { parseOracle, requiredTarget } from "./effects.ts";
import { availableManaCount, manaOptions, parseManaCost, tryPay, type ManaSource } from "./mana.ts";
import type { AttackOrder, BlockOrder, CardInstance, CardPrinting, GameState, Permanent, Seat, Target } from "./types.ts";

export type AiMain =
  | { kind: "land"; uid: string }
  | { kind: "cast"; uid: string; targets: Target[]; x: number }
  | { kind: "combat" }
  | { kind: "end" };

/**
 * Greedy Commander goldfish. It ramps, develops, holds counters, and attacks
 * the life total it can actually threaten. Extend `scoreCard` rather than
 * scattering heuristics through the engine. See CODEX.md.
 */
export function chooseMain(state: GameState, seatIndex: number): AiMain {
  const seat = state.seats[seatIndex];
  if (seat.landsPlayed < 1) {
    const land = bestLand(seat);
    if (land) return { kind: "land", uid: land.uid };
  }

  let best: { uid: string; score: number; targets: Target[]; x: number } | null = null;
  for (const card of candidates(state, seat)) {
    if (isLand(card.printing) && !isCreature(card.printing)) continue;
    const effects = parseOracle(card.printing);
    if (effects.some((effect) => effect.kind === "counter")) continue;
    const targets = chooseTargets(state, seatIndex, card);
    const need = requiredTarget(effects);
    if (need && need !== "spell" && targets.length === 0) continue;
    const priced = price(state, seat, card, card.commander && seat.commandZone.some((c) => c.uid === card.uid));
    if (!priced) continue;
    const score = scoreCard(state, seatIndex, card) + (card.commander ? 8 : 0);
    if (!best || score > best.score) best = { uid: card.uid, score, targets, x: priced.x };
  }

  if (best && best.score >= 14) {
    return { kind: "cast", uid: best.uid, targets: best.targets, x: best.x };
  }
  if (state.phase === "main1") return { kind: "combat" };
  return { kind: "end" };
}

export function chooseCounter(state: GameState, seatIndex: number): AiMain | null {
  const top = state.stack[state.stack.length - 1];
  if (!top || top.controller === seatIndex) return null;
  const scary =
    (top.card?.printing.cmc ?? 0) >= 4 ||
    (top.permanent && top.card ? isCreature(top.card.printing) : false) ||
    top.effects.some((effect) => effect.kind === "destroy" || effect.kind === "damage");
  if (!scary) return null;

  const seat = state.seats[seatIndex];
  for (const card of seat.hand) {
    if (!isInstantSpeed(card.printing)) continue;
    if (!parseOracle(card.printing).some((effect) => effect.kind === "counter")) continue;
    const priced = price(state, seat, card, false);
    if (!priced) continue;
    return {
      kind: "cast",
      uid: card.uid,
      targets: [{ kind: "stack", stackId: top.id }],
      x: 0,
    };
  }
  return null;
}

export function chooseAttackers(state: GameState, seatIndex: number): AttackOrder[] {
  const seat = state.seats[seatIndex];
  const target = attackTarget(state, seatIndex);
  if (!target) return [];
  const attackers = seat.battlefield.filter((perm) => canAttack(perm));
  const open = attackers.filter((perm) => wantsToAttack(perm, target, attackers.length));
  return open.map((perm) => ({ uid: perm.uid, targetSeat: target.id }));
}

export function chooseBlocks(state: GameState, seatIndex: number): BlockOrder[] {
  const seat = state.seats[seatIndex];
  const incoming = state.attackers.filter((attack) => attack.targetSeat === seat.id);
  const available = seat.battlefield.filter((perm) => isCreature(perm.printing) && !perm.tapped);
  const used = new Set<string>();
  const blocks: BlockOrder[] = [];

  const ordered = incoming.slice().sort((a, b) => {
    const pa = findPermanent(state, a.uid);
    const pb = findPermanent(state, b.uid);
    return (pb ? powerOf(pb) : 0) - (pa ? powerOf(pa) : 0);
  });

  for (const attack of ordered) {
    const attacker = findPermanent(state, attack.uid);
    if (!attacker) continue;
    const attackerView = asCombatant(attacker);
    const legal = available.filter((blocker) => !used.has(blocker.uid) && canBeBlocked(attackerView, asCombatant(blocker)));
    const menace = menaceNeedsTwo(attackerView);
    if (menace && legal.length < 2) continue;
    const lethal = attackerView.power >= seat.life;
    const pick = pickBlockers(attacker, legal, lethal, menace);
    for (const blocker of pick) {
      used.add(blocker.uid);
      blocks.push({ blockerUid: blocker.uid, attackerUid: attacker.uid });
    }
  }
  return blocks;
}

export function chooseTargets(state: GameState, seatIndex: number, card: CardInstance): Target[] {
  const need = requiredTarget(parseOracle(card.printing));
  if (!need) return [];
  if (need === "spell") {
    const top = state.stack[state.stack.length - 1];
    return top ? [{ kind: "stack", stackId: top.id }] : [];
  }
  if (need === "opponent") {
    const foe = lowestOpponent(state, seatIndex);
    return foe ? [{ kind: "seat", seatId: foe.id }] : [];
  }
  const permanent = bestPermanentTarget(state, seatIndex, need === "creature" ? "creature" : "permanent");
  if (permanent) return [{ kind: "permanent", uid: permanent.uid }];
  if (need === "any") {
    const foe = lowestOpponent(state, seatIndex);
    if (foe) return [{ kind: "seat", seatId: foe.id }];
  }
  return [];
}

export function scoreCard(state: GameState, seatIndex: number, card: CardInstance): number {
  const seat = state.seats[seatIndex];
  const printing = card.printing;
  const effects = parseOracle(printing);
  const type = printing.typeLine.toLowerCase();
  let score = 8;
  const lands = seat.battlefield.filter((perm) => isLand(perm.printing)).length;

  if (effects.some((effect) => effect.kind === "ramp") || manaRock(printing, seat)) {
    score += lands < 6 ? 70 : 12;
  }
  if (isCreature(printing)) {
    score += 18 + num(printing.power) * 4 + printing.keywords.length * 2;
    if (hasKeyword(printing, "flying")) score += 6;
    if (hasKeyword(printing, "haste")) score += 8;
  }
  for (const effect of effects) {
    if (effect.kind === "draw") score += 22 + effect.amount * 8;
    if (effect.kind === "gainLife") score += effect.amount;
    if (effect.kind === "token") score += 16 + effect.count * effect.power * 2;
    if (effect.kind === "destroy" && effect.mode === "all-creatures") {
      const mine = creatures(state, seatIndex);
      const theirs = allCreatures(state) - mine;
      score += theirs >= mine + 2 ? 64 : -30;
    } else if (effect.kind === "destroy" || effect.kind === "exile" || effect.kind === "bounce") {
      score += biggestThreat(state, seatIndex) >= 4 ? 36 : 4;
    }
    if (effect.kind === "damage") {
      score += effect.target === "each-opponent" || effect.target === "opponent" ? 20 + effect.amount : 10;
    }
  }
  if (type.includes("planeswalker")) score += 15;
  score -= Math.max(0, printing.cmc - 3);
  return score;
}

function manaRock(card: CardPrinting, seat: Seat): boolean {
  return manaOptions(card, seat.identity) !== null && !isLand(card);
}

function candidates(state: GameState, seat: Seat): CardInstance[] {
  const onBoard = new Set(seat.battlefield.map((perm) => perm.uid));
  return [...seat.hand, ...seat.commandZone.filter((card) => !onBoard.has(card.uid))];
}

function bestLand(seat: Seat): CardInstance | null {
  const lands = seat.hand.filter((card) => isLand(card.printing));
  if (!lands.length) return null;
  const untapped = lands.find((card) => !/enters the battlefield tapped|enters tapped/i.test(card.printing.oracleText));
  return untapped ?? lands[0];
}

function price(
  state: GameState,
  seat: Seat,
  card: CardInstance,
  fromCommand: boolean,
): { x: number } | null {
  const sources = manaSources(seat);
  const floating = state.mana[seat.id] ?? { W: 0, U: 0, B: 0, R: 0, G: 0, C: 0 };
  const tax = fromCommand ? (seat.commanderCasts[card.uid] ?? 0) * 2 : 0;
  const base = parseManaCost(card.printing.manaCost);
  const withTax = tax ? [...base, { kind: "generic" as const, n: tax }] : base;
  if (!tryPay(floating, sources, withTax, seat.life)) return null;
  const hasX = base.some((pip) => pip.kind === "x");
  if (!hasX) return { x: 0 };
  const cmc = card.printing.cmc + tax;
  const extra = Math.max(0, availableManaCount(floating, sources) - cmc);
  const x = Math.min(6, extra);
  const withX = [...withTax, { kind: "generic" as const, n: x }];
  if (!tryPay(floating, sources, withX, seat.life)) return { x: 0 };
  return { x };
}

function manaSources(seat: Seat): ManaSource[] {
  const sources: ManaSource[] = [];
  for (const perm of seat.battlefield) {
    if (perm.tapped || perm.controller !== seat.id) continue;
    const options = manaOptions(perm.printing, seat.identity);
    if (options?.length) sources.push({ id: perm.uid, options });
  }
  return sources;
}

function canAttack(perm: Permanent): boolean {
  if (!isCreature(perm.printing) || perm.tapped) return false;
  if (hasKeyword(perm.printing, "defender")) return false;
  if (perm.summoningSick && !hasKeyword(perm.printing, "haste")) return false;
  return true;
}

function wantsToAttack(perm: Permanent, target: Seat, team: number): boolean {
  const view = asCombatant(perm);
  const blockers = target.battlefield.filter(
    (blocker) => isCreature(blocker.printing) && !blocker.tapped && canBeBlocked(view, asCombatant(blocker)),
  );
  if (menaceNeedsTwo(view) && blockers.length < 2) return true;
  if (blockers.length === 0) return view.power > 0;
  if (view.power >= target.life) return true;
  const smallest = blockers.slice().sort((a, b) => toughnessOf(a) - toughnessOf(b))[0];
  if (smallest && view.power >= toughnessOf(smallest) && toughnessOf(perm) > powerOf(smallest)) return true;
  return team > blockers.length + 1 && view.power >= 3;
}

function pickBlockers(attacker: Permanent, legal: Permanent[], lethal: boolean, menace: boolean): Permanent[] {
  if (!legal.length) return [];
  const needed = menace ? 2 : 1;
  const sorted = legal.slice().sort((a, b) => powerOf(a) + toughnessOf(a) - (powerOf(b) + toughnessOf(b)));
  const killer = sorted.find((blocker) => powerOf(blocker) >= toughnessOf(attacker) && toughnessOf(blocker) > powerOf(attacker));
  if (killer && !menace) return [killer];
  if (lethal) return sorted.slice(0, needed);
  if (powerOf(attacker) <= 2 && !menace) return [];
  const trade = sorted.find((blocker) => powerOf(blocker) >= toughnessOf(attacker));
  if (trade && !menace) return [trade];
  if (menace && sorted.length >= 2 && powerOf(attacker) >= 4) return sorted.slice(0, 2);
  return [];
}

function attackTarget(state: GameState, seatIndex: number): Seat | null {
  const seat = state.seats[seatIndex];
  const foes = state.seats.filter((other) => other.id !== seat.id && !other.eliminated);
  if (!foes.length) return null;
  return foes
    .slice()
    .sort((a, b) => threat(b) - threat(a))[0];
}

function threat(seat: Seat): number {
  const power = seat.battlefield.reduce((sum, perm) => sum + (isCreature(perm.printing) ? powerOf(perm) : 0), 0);
  return 48 - seat.life + (seat.kind === "human" ? 10 : 0) + power * 0.25;
}

function lowestOpponent(state: GameState, seatIndex: number): Seat | null {
  const seat = state.seats[seatIndex];
  const foes = state.seats.filter((other) => other.id !== seat.id && !other.eliminated);
  foes.sort((a, b) => a.life - b.life);
  return foes[0] ?? null;
}

function bestPermanentTarget(
  state: GameState,
  seatIndex: number,
  mode: "creature" | "permanent",
): Permanent | null {
  const mine = state.seats[seatIndex].id;
  let best: Permanent | null = null;
  let score = 0;
  for (const seat of state.seats) {
    if (seat.id === mine || seat.eliminated) continue;
    for (const perm of seat.battlefield) {
      if (mode === "creature" && !isCreature(perm.printing)) continue;
      if (protectedFrom(perm, mine)) continue;
      const value = (isCreature(perm.printing) ? powerOf(perm) * 3 + toughnessOf(perm) : 4) + (perm.commander ? 8 : 0);
      if (value > score) {
        score = value;
        best = perm;
      }
    }
  }
  return best;
}

function protectedFrom(perm: Permanent, attackerSeat: string): boolean {
  if (perm.controller === attackerSeat) return false;
  const text = perm.printing.keywords.map((keyword) => keyword.toLowerCase());
  return text.includes("hexproof") || text.includes("shroud");
}

function findPermanent(state: GameState, uid: string): Permanent | null {
  for (const seat of state.seats) {
    const found = seat.battlefield.find((perm) => perm.uid === uid);
    if (found) return found;
  }
  return null;
}

function asCombatant(perm: Permanent): Combatant {
  return {
    uid: perm.uid,
    power: powerOf(perm),
    toughness: toughnessOf(perm),
    damage: perm.damage,
    keywords: perm.printing.keywords.map((keyword) => keyword.toLowerCase()),
    oracle: perm.printing.oracleText.toLowerCase(),
    controllerSeat: perm.controller,
    commander: perm.commander,
    toxic: 0,
    tapped: perm.tapped,
  };
}

function creatures(state: GameState, seatIndex: number): number {
  return state.seats[seatIndex].battlefield.filter((perm) => isCreature(perm.printing)).length;
}

function allCreatures(state: GameState): number {
  return state.seats.reduce((sum, seat) => sum + seat.battlefield.filter((perm) => isCreature(perm.printing)).length, 0);
}

function biggestThreat(state: GameState, seatIndex: number): number {
  const mine = state.seats[seatIndex].id;
  let best = 0;
  for (const seat of state.seats) {
    if (seat.id === mine) continue;
    for (const perm of seat.battlefield) {
      if (isCreature(perm.printing)) best = Math.max(best, powerOf(perm));
    }
  }
  return best;
}

function num(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) ? parsed : 0;
}
