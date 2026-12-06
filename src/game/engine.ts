import { chooseAttackers, chooseBlocks, chooseCounter, chooseMain } from "./ai.ts";
import {
  hasKeyword,
  isCreature,
  isInstantSpeed,
  isLand,
  powerOf,
  toughnessOf,
  toxicAmount,
} from "./card.ts";
import { canBeBlocked, combatDamage, menaceNeedsTwo, type Combatant, type CombatEvent } from "./combat.ts";
import { drawsOnControllerUpkeep, parseOracle, requiredTarget } from "./effects.ts";
import { emptyPool, entersTapped, manaOptions, parseManaCost, tryPay, type ManaSource } from "./mana.ts";
import { shuffle } from "./rng.ts";
import type {
  AttackOrder,
  BlockOrder,
  CardInstance,
  CardPrinting,
  Color,
  DeckCardRef,
  EffectData,
  GameState,
  Permanent,
  Phase,
  Prompt,
  Seat,
  StackEntry,
  Target,
  TargetKind,
} from "./types.ts";

export interface SeatSetup {
  id: string;
  name: string;
  kind: "human" | "ai";
  physical: boolean;
  cards: DeckCardRef[];
}

export type PlayerAction =
  | { type: "pass" }
  | { type: "toCombat" }
  | { type: "endTurn" }
  | { type: "playLand"; uid: string }
  | { type: "cast"; uid: string; targets: Target[] }
  | { type: "attack"; attackers: AttackOrder[] }
  | { type: "block"; blocks: BlockOrder[] }
  | { type: "paperCounter" }
  | { type: "paperRemove"; uid: string }
  | { type: "paperBounce"; uid: string }
  | { type: "tap"; uid: string; option?: number }
  | { type: "life"; seatId: string; delta: number }
  | { type: "poison"; seatId: string; delta: number }
  | { type: "commanderDamage"; seatId: string; commanderUid: string; delta: number }
  | { type: "hand"; seatId: string; value: number }
  | { type: "monarch"; seatId: string }
  | { type: "move"; uid: string; to: "graveyard" | "exile" | "command" | "library" | "battlefield" }
  | { type: "concede"; seatId: string };

const PHASE_LABEL: Record<Phase, string> = {
  untap: "Untap",
  upkeep: "Upkeep",
  draw: "Draw",
  main1: "Main",
  declareAttackers: "Attackers",
  declareBlockers: "Blockers",
  combatDamage: "Damage",
  main2: "Second main",
  end: "End",
};

export function phaseLabel(phase: Phase): string {
  return PHASE_LABEL[phase];
}

export function waitingOnHuman(state: GameState): boolean {
  if (state.winner || !state.prompt) return false;
  const seat = state.seats[state.prompt.seat];
  return Boolean(seat && seat.kind === "human" && !seat.eliminated);
}

export function createGame(options: { seed: number; youFirst: boolean; seats: SeatSetup[] }): GameState {
  let rng = options.seed >>> 0 || 1;
  const seats: Seat[] = options.seats.map((setup) => {
    const commanders: CardInstance[] = [];
    const library: CardInstance[] = [];
    let n = 0;
    for (const entry of setup.cards) {
      for (let copy = 0; copy < entry.count; copy++) {
        const card: CardInstance = {
          uid: `${setup.id}-${n++}`,
          printing: entry.printing,
          owner: setup.id,
          commander: entry.commander && copy === 0,
        };
        if (card.commander) commanders.push(card);
        else library.push(card);
      }
    }
    const shuffled = shuffle(library, rng);
    rng = shuffled.next;
    const identity = identityOf(commanders);
    return {
      id: setup.id,
      name: setup.name,
      kind: setup.kind,
      physical: setup.physical,
      life: 40,
      poison: 0,
      handSize: setup.physical ? 7 : 0,
      monarch: false,
      eliminated: false,
      lostReason: "",
      identity,
      commanderCasts: {},
      commanderDamage: {},
      landsPlayed: 0,
      library: shuffled.items,
      hand: [],
      graveyard: [],
      exile: [],
      commandZone: commanders,
      battlefield: [],
    };
  });

  const state: GameState = {
    version: 1,
    seed: options.seed,
    rng,
    seq: 1,
    nextId: 1,
    turn: 1,
    active: options.youFirst ? 0 : Math.min(1, seats.length - 1),
    phase: "untap",
    seats,
    stack: [],
    passes: 0,
    prompt: null,
    attackers: [],
    blocks: [],
    defendQueue: [],
    blocking: null,
    mana: Object.fromEntries(seats.map((seat) => [seat.id, emptyPool()])),
    log: [],
    logId: 0,
    winner: null,
    lastError: "",
  };

  for (const [index, seat] of state.seats.entries()) {
    if (seat.physical) {
      pushLog(state, "You draw 7 on paper. Tell the table what you play.", "info");
      continue;
    }
    drawRaw(state, index, 7);
    if (seat.eliminated) continue;
    const lands = seat.hand.filter((card) => isLand(card.printing)).length;
    if (lands < 2 || lands > 5) {
      seat.library.push(...seat.hand);
      seat.hand = [];
      const again = shuffle(seat.library, state.rng);
      seat.library = again.items;
      state.rng = again.next;
      drawRaw(state, index, 7);
      pushLog(state, `${seat.name} mulligans to 7.`, "info");
    }
  }
  pushLog(state, "Decks are shuffled. Life totals start at 40.", "good");
  return state;
}

export function apply(state: GameState, action: PlayerAction): GameState {
  const next = structuredClone(state);
  next.lastError = "";
  const ok = perform(next, action);
  if (!ok) {
    const failed = structuredClone(state);
    failed.lastError = next.lastError || "Can't do that.";
    failed.seq = state.seq + 1;
    return failed;
  }
  settle(next);
  next.seq = state.seq + 1;
  return next;
}

export function autoBeat(state: GameState): GameState {
  if (state.winner || waitingOnHuman(state)) return state;
  const next = structuredClone(state);
  next.lastError = "";
  const moved = step(next);
  if (!moved) {
    const human = next.seats.findIndex((seat) => seat.kind === "human" && !seat.eliminated);
    next.prompt = { type: "action", seat: human >= 0 ? human : next.active };
    next.lastError = "Paused. Play a card, or end the turn.";
    next.seq = state.seq + 1;
    return next;
  }
  settle(next);
  next.seq = state.seq + 1;
  return next;
}

export function playableCards(state: GameState, seatIndex: number): CardInstance[] {
  const seat = state.seats[seatIndex];
  if (!seat) return [];
  const pile = seat.physical ? seat.library : seat.hand;
  return [...seat.commandZone, ...pile];
}

export interface TargetChoice {
  id: string;
  label: string;
  target: Target;
}

export function targetChoices(state: GameState, kind: TargetKind): TargetChoice[] {
  const choices: TargetChoice[] = [];
  if (kind === "spell") {
    for (const entry of state.stack) {
      choices.push({
        id: entry.id,
        label: entry.name,
        target: { kind: "stack", stackId: entry.id },
      });
    }
    return choices;
  }
  if (kind === "opponent" || kind === "any") {
    for (const seat of state.seats) {
      if (seat.eliminated) continue;
      choices.push({
        id: `seat-${seat.id}`,
        label: `${seat.name} (${seat.life})`,
        target: { kind: "seat", seatId: seat.id },
      });
    }
  }
  if (kind === "opponent") return choices;
  for (const seat of state.seats) {
    for (const perm of seat.battlefield) {
      const creature = isCreature(perm.printing);
      if (kind === "creature" && !creature) continue;
      if (kind === "any" && !creature) continue;
      choices.push({
        id: perm.uid,
        label: `${perm.printing.name} — ${seat.name}`,
        target: { kind: "permanent", uid: perm.uid },
      });
    }
  }
  return choices;
}

function step(state: GameState): boolean {
  const prompt = state.prompt;
  if (prompt?.type === "respond") return aiRespond(state, prompt.seat);
  if (prompt?.type === "attackers") {
    if (state.seats[prompt.seat]?.kind !== "ai") return false;
    declareAttackers(state, chooseAttackers(state, prompt.seat));
    return true;
  }
  if (prompt?.type === "blockers") {
    if (state.seats[prompt.seat]?.kind !== "ai") return false;
    declareBlocks(state, chooseBlocks(state, prompt.seat));
    return true;
  }
  if (prompt?.type === "action") {
    if (state.seats[prompt.seat]?.kind !== "ai") return false;
    return aiAct(state, prompt.seat);
  }
  return advance(state);
}

function aiAct(state: GameState, seatIndex: number): boolean {
  const choice = chooseMain(state, seatIndex);
  if (choice.kind === "land") {
    if (playLand(state, seatIndex, choice.uid)) return true;
  } else if (choice.kind === "cast") {
    if (castSpell(state, seatIndex, choice.uid, choice.targets)) return true;
  } else if (choice.kind === "combat" && state.phase === "main1") {
    state.phase = "declareAttackers";
    state.prompt = { type: "attackers", seat: seatIndex };
    return true;
  }
  if (state.phase === "main1") {
    state.phase = "declareAttackers";
    state.prompt = { type: "attackers", seat: seatIndex };
    return true;
  }
  state.phase = "end";
  state.prompt = null;
  return true;
}

function aiRespond(state: GameState, seatIndex: number): boolean {
  const counter = chooseCounter(state, seatIndex);
  if (counter && counter.kind === "cast" && castSpell(state, seatIndex, counter.uid, counter.targets)) {
    return true;
  }
  passPriority(state);
  return true;
}

function advance(state: GameState): boolean {
  const seat = state.seats[state.active];
  if (!seat || seat.eliminated) {
    passTurn(state);
    return true;
  }
  if (state.phase === "untap") {
    untapSeat(state, state.active);
    state.phase = "upkeep";
    clearMana(state);
    for (const { battlefield } of state.seats) {
      for (const source of battlefield) {
        if (source.controller === seat.id && drawsOnControllerUpkeep(source.printing)) {
          drawCards(state, state.active, 1, source.printing.name);
        }
      }
    }
    return true;
  }
  if (state.phase === "upkeep") {
    if (seat.monarch) drawCards(state, state.active, 1, "Monarch");
    state.phase = "draw";
    return true;
  }
  if (state.phase === "draw") {
    drawCards(state, state.active, 1, "");
    state.phase = "main1";
    state.prompt = { type: "action", seat: state.active };
    return true;
  }
  if (state.phase === "end") {
    cleanup(state);
    passTurn(state);
    return true;
  }
  return false;
}

function perform(state: GameState, action: PlayerAction): boolean {
  if (action.type === "life") return bumpLife(state, action.seatId, action.delta);
  if (action.type === "poison") return bumpPoison(state, action.seatId, action.delta);
  if (action.type === "commanderDamage") {
    return bumpCommander(state, action.seatId, action.commanderUid, action.delta);
  }
  if (action.type === "hand") return setHand(state, action.seatId, action.value);
  if (action.type === "monarch") return setMonarch(state, action.seatId);
  if (action.type === "concede") return concede(state, action.seatId);
  if (action.type === "move") return manualMove(state, action.uid, action.to);
  if (action.type === "tap") return toggleTap(state, action.uid, action.option ?? 0);
  if (state.winner) {
    state.lastError = "The game is over.";
    return false;
  }

  const human = state.seats.findIndex((seat) => seat.kind === "human" && !seat.eliminated);
  if (action.type === "paperCounter") return paperCounter(state);
  if (action.type === "paperRemove") return paperRemove(state, action.uid, "graveyard");
  if (action.type === "paperBounce") return paperRemove(state, action.uid, "hand");
  if (action.type === "pass") return passPriority(state);
  if (action.type === "toCombat") return goToCombat(state, human);
  if (action.type === "endTurn") return endTurn(state, human);
  if (action.type === "playLand") return playLand(state, human, action.uid);
  if (action.type === "cast") return castSpell(state, human, action.uid, action.targets);
  if (action.type === "attack") return declareAttackers(state, action.attackers);
  if (action.type === "block") return declareBlocks(state, action.blocks);
  return false;
}

function goToCombat(state: GameState, seatIndex: number): boolean {
  if (!isPrompt(state, "action", seatIndex) || state.phase !== "main1") {
    state.lastError = "Combat starts from your first main phase.";
    return false;
  }
  state.phase = "declareAttackers";
  state.prompt = { type: "attackers", seat: seatIndex };
  return true;
}

function endTurn(state: GameState, seatIndex: number): boolean {
  if (!isPrompt(state, "action", seatIndex)) {
    state.lastError = "You can end the turn on your main phase.";
    return false;
  }
  state.phase = "end";
  state.prompt = null;
  pushLog(state, `${state.seats[seatIndex].name} ends the turn.`, "info");
  return true;
}

function playLand(state: GameState, seatIndex: number, uid: string): boolean {
  const seat = state.seats[seatIndex];
  if (!seat) return false;
  const acting = state.prompt?.type === "action" && state.prompt.seat === seatIndex;
  if (!acting || (state.phase !== "main1" && state.phase !== "main2")) {
    state.lastError = "Lands are played in a main phase.";
    return false;
  }
  if (seat.landsPlayed >= 1) {
    state.lastError = "One land a turn. Move extras by hand if a spell allows it.";
    return false;
  }
  const card = pluck(state, uid);
  if (!card || !isLand(card.printing)) {
    if (card) putBack(state, card, "library");
    state.lastError = "That isn't a land you can play.";
    return false;
  }
  const arrival = entersTapped(card.printing, seat.life);
  seat.life -= arrival.lifePaid;
  const permanent = asPermanent(card, seat.id, arrival.tapped);
  seat.battlefield.push(permanent);
  seat.landsPlayed += 1;
  if (seat.physical && seat.handSize > 0) seat.handSize -= 1;
  pushLog(
    state,
    `${seat.name} plays ${card.printing.name}${arrival.tapped ? " tapped" : ""}.`,
    "info",
  );
  return true;
}

function castSpell(state: GameState, seatIndex: number, uid: string, targets: Target[]): boolean {
  const seat = state.seats[seatIndex];
  if (!seat) return false;
  const prompt = state.prompt;
  const main = prompt?.type === "action" && prompt.seat === seatIndex && (state.phase === "main1" || state.phase === "main2");
  const responding = prompt?.type === "respond" && prompt.seat === seatIndex;
  if (!main && !responding) {
    state.lastError = "You don't have priority.";
    return false;
  }
  const located = peek(state, uid);
  if (!located) {
    state.lastError = "That card isn't in a zone you can cast from.";
    return false;
  }
  const card = located.card;
  if (isLand(card.printing) && !isCreature(card.printing)) return playLand(state, seatIndex, uid);
  if (responding && !isInstantSpeed(card.printing)) {
    state.lastError = "Only instants and flash can be cast in response.";
    return false;
  }
  const effects = parseOracle(card.printing);
  const need = requiredTarget(effects);
  let chosen = targets;
  if (need === "spell" && chosen.length === 0) {
    const top = state.stack[state.stack.length - 1];
    if (!top) {
      state.lastError = "Nothing on the stack to counter.";
      return false;
    }
    chosen = [{ kind: "stack", stackId: top.id }];
  }
  if (need && need !== "spell" && chosen.length === 0) {
    state.lastError = "Choose a target.";
    return false;
  }
  const fromCommand = located.zone === "command";
  if (seat.kind === "ai") {
    const paid = payAi(state, seat, card, fromCommand);
    if (!paid) {
      state.lastError = `${seat.name} can't pay for ${card.printing.name}.`;
      return false;
    }
  }
  const taken = pluck(state, uid);
  if (!taken) return false;
  if (fromCommand) seat.commanderCasts[taken.uid] = (seat.commanderCasts[taken.uid] ?? 0) + 1;
  const spell = typeIsSpell(taken.printing);
  const entry: StackEntry = {
    id: `s${state.nextId++}`,
    controller: seatIndex,
    card: taken,
    name: taken.printing.name,
    permanent: !spell,
    fromCommand,
    effects,
    targets: chosen,
    x: 0,
  };
  state.stack.push(entry);
  state.passes = 0;
  if (seat.physical && located.zone !== "command" && seat.handSize > 0) seat.handSize -= 1;
  const tax = fromCommand ? Math.max(0, (seat.commanderCasts[taken.uid] ?? 1) - 1) * 2 : 0;
  pushLog(
    state,
    `${seat.name} casts ${taken.printing.name}${tax ? ` (commander tax {${tax}})` : ""}.`,
    "info",
  );
  const next = nextAlive(state, seatIndex);
  const living = state.seats.filter((other) => !other.eliminated).length;
  if (next === null || living <= 1) resolveTop(state);
  else state.prompt = { type: "respond", seat: next };
  return true;
}

function declareAttackers(state: GameState, attackers: AttackOrder[]): boolean {
  if (state.prompt?.type !== "attackers") {
    state.lastError = "Not the attack step.";
    return false;
  }
  const active = state.seats[state.active];
  const legal: AttackOrder[] = [];
  for (const attack of attackers) {
    const perm = findPermanent(state, attack.uid);
    if (!perm || perm.controller !== active.id) continue;
    if (!canSwing(perm)) continue;
    if (!state.seats.some((seat) => seat.id === attack.targetSeat && seat.id !== active.id && !seat.eliminated)) {
      continue;
    }
    legal.push(attack);
    if (!hasKeyword(perm.printing, "vigilance")) perm.tapped = true;
  }
  state.attackers = legal;
  state.blocks = [];
  if (legal.length === 0) {
    pushLog(state, `${active.name} doesn't attack.`, "info");
    state.phase = "main2";
    state.prompt = { type: "action", seat: state.active };
    return true;
  }
  const names = legal.map((attack) => findPermanent(state, attack.uid)?.printing.name ?? "a creature");
  pushLog(state, `${active.name} attacks with ${names.join(", ")}.`, "danger");
  state.defendQueue = [...new Set(legal.map((attack) => attack.targetSeat))];
  state.phase = "declareBlockers";
  return openBlocker(state);
}

function declareBlocks(state: GameState, blocks: BlockOrder[]): boolean {
  if (state.prompt?.type !== "blockers") {
    state.lastError = "Not the block step.";
    return false;
  }
  const seat = state.seats[state.prompt.seat];
  const kept: BlockOrder[] = [];
  const used = new Set<string>();
  for (const block of blocks) {
    const blocker = findPermanent(state, block.blockerUid);
    const attacker = findPermanent(state, block.attackerUid);
    if (!blocker || !attacker || blocker.controller !== seat.id || used.has(blocker.uid)) continue;
    const attack = state.attackers.find((order) => order.uid === attacker.uid && order.targetSeat === seat.id);
    if (!attack) continue;
    if (!canBeBlocked(toCombatant(attacker), toCombatant(blocker))) continue;
    used.add(blocker.uid);
    kept.push(block);
  }
  const counts = new Map<string, number>();
  for (const block of kept) counts.set(block.attackerUid, (counts.get(block.attackerUid) ?? 0) + 1);
  const filtered = kept.filter((block) => {
    const attacker = findPermanent(state, block.attackerUid);
    if (!attacker) return false;
    if (menaceNeedsTwo(toCombatant(attacker)) && (counts.get(block.attackerUid) ?? 0) < 2) return false;
    return true;
  });
  state.blocks.push(...filtered);
  if (filtered.length) {
    pushLog(
      state,
      `${seat.name} blocks with ${filtered.map((block) => findPermanent(state, block.blockerUid)?.printing.name).join(", ")}.`,
      "info",
    );
  } else {
    pushLog(state, `${seat.name} doesn't block.`, "info");
  }
  return openBlocker(state);
}

function openBlocker(state: GameState): boolean {
  while (state.defendQueue.length) {
    const id = state.defendQueue.shift();
    const index = state.seats.findIndex((seat) => seat.id === id && !seat.eliminated);
    if (index < 0) continue;
    state.blocking = index;
    state.prompt = { type: "blockers", seat: index };
    return true;
  }
  resolveCombat(state);
  return true;
}

function resolveCombat(state: GameState): void {
  const anyFirst = state.attackers.some((attack) => {
    const perm = findPermanent(state, attack.uid);
    if (!perm) return false;
    const keys = perm.printing.keywords.map((keyword) => keyword.toLowerCase());
    return keys.includes("first strike") || keys.includes("double strike");
  }) || state.blocks.some((block) => {
    const perm = findPermanent(state, block.blockerUid);
    if (!perm) return false;
    const keys = perm.printing.keywords.map((keyword) => keyword.toLowerCase());
    return keys.includes("first strike") || keys.includes("double strike");
  });
  if (anyFirst) {
    applyCombat(state, "first");
    settle(state);
  }
  applyCombat(state, "regular");
  state.attackers = [];
  state.blocks = [];
  state.blocking = null;
  state.phase = "main2";
  state.prompt = { type: "action", seat: state.active };
  clearMana(state);
}

function applyCombat(state: GameState, stepName: "first" | "regular"): void {
  const byId = new Map<string, Combatant>();
  for (const seat of state.seats) {
    for (const perm of seat.battlefield) byId.set(perm.uid, toCombatant(perm));
  }
  const events = combatDamage({
    attackers: state.attackers,
    blocks: state.blocks,
    byId,
    step: stepName,
  });
  for (const event of events) applyCombatEvent(state, event);
}

function applyCombatEvent(state: GameState, event: CombatEvent): void {
  const source = findPermanent(state, event.sourceUid);
  if (event.lifelink && event.amount > 0) {
    const healer = state.seats.find((seat) => seat.id === event.controllerSeat);
    if (healer) healer.life += event.amount;
  }
  if (event.type === "player") {
    const seat = state.seats.find((other) => other.id === event.seatId);
    if (!seat || event.amount <= 0) return;
    if (event.infect) seat.poison += event.amount;
    else {
      seat.life -= event.amount;
      if (event.commander) {
        seat.commanderDamage[event.sourceUid] = (seat.commanderDamage[event.sourceUid] ?? 0) + event.amount;
      }
      if (event.toxic > 0) seat.poison += event.toxic;
    }
    if (seat.monarch && event.amount > 0) {
      for (const other of state.seats) other.monarch = other.id === event.controllerSeat;
      pushLog(state, `${state.seats.find((s) => s.id === event.controllerSeat)?.name} becomes the monarch.`, "good");
    }
    pushLog(state, `${source?.printing.name ?? "A creature"} hits ${seat.name} for ${event.amount}.`, "danger");
    return;
  }
  const target = findPermanent(state, event.targetUid);
  if (!target || event.amount <= 0) return;
  if (event.infect) target.minus1 += event.amount;
  else target.damage += event.amount;
  if (event.deathtouch && !hasKeyword(target.printing, "indestructible")) {
    target.damage = Math.max(target.damage, toughnessOf(target));
  }
}

function passPriority(state: GameState): boolean {
  if (state.prompt?.type !== "respond") {
    state.lastError = "Nothing is waiting on a response.";
    return false;
  }
  state.passes += 1;
  const living = state.seats.filter((seat) => !seat.eliminated).length;
  if (state.passes >= Math.max(1, living - 1)) {
    resolveTop(state);
    return true;
  }
  const next = nextAlive(state, state.prompt.seat);
  if (next === null) resolveTop(state);
  else state.prompt = { type: "respond", seat: next };
  return true;
}

function resolveTop(state: GameState): void {
  const entry = state.stack.pop();
  if (!entry) {
    restore(state);
    return;
  }
  pushLog(state, `${entry.name} resolves.`, "good");
  if (entry.permanent && entry.card) enterBattlefield(state, entry);
  for (const effect of entry.effects) applyEffect(state, entry, effect);
  if (!entry.permanent && entry.card) bury(state, entry.card);
  settle(state);
  if (state.winner) return;
  if (state.stack.length) {
    state.passes = 0;
    const next = nextAlive(state, entry.controller);
    if (next === null) resolveTop(state);
    else state.prompt = { type: "respond", seat: next };
    return;
  }
  restore(state);
}

function restore(state: GameState): void {
  state.passes = 0;
  if (state.phase === "declareBlockers" && state.blocking !== null) {
    state.prompt = { type: "blockers", seat: state.blocking };
    return;
  }
  if (state.phase === "declareAttackers") {
    state.prompt = { type: "attackers", seat: state.active };
    return;
  }
  if (state.phase === "main1" || state.phase === "main2") {
    state.prompt = { type: "action", seat: state.active };
    return;
  }
  state.prompt = null;
}

function enterBattlefield(state: GameState, entry: StackEntry): void {
  if (!entry.card) return;
  const seat = state.seats[entry.controller];
  const arrival = entersTapped(entry.card.printing, seat.life);
  seat.life -= arrival.lifePaid;
  seat.battlefield.push(asPermanent(entry.card, seat.id, arrival.tapped));
}

function applyEffect(state: GameState, entry: StackEntry, effect: EffectData): void {
  const seat = state.seats[entry.controller];
  if (effect.kind === "unknown") {
    pushLog(state, `Resolve on paper: ${effect.text}`, "info");
    return;
  }
  if (effect.kind === "draw") {
    const amount = effect.x ? entry.x : effect.amount;
    if (effect.who === "each") {
      state.seats.forEach((_, index) => drawCards(state, index, amount, ""));
    } else drawCards(state, entry.controller, amount, "");
    return;
  }
  if (effect.kind === "gainLife") {
    seat.life += effect.amount;
    pushLog(state, `${seat.name} gains ${effect.amount} life.`, "good");
    return;
  }
  if (effect.kind === "loseLife") {
    const victims =
      effect.who === "you"
        ? [seat]
        : effect.who === "each-opponent"
          ? opponents(state, entry.controller)
          : targetSeats(state, entry);
    for (const victim of victims) {
      victim.life -= effect.amount;
      pushLog(state, `${victim.name} loses ${effect.amount} life.`, "danger");
    }
    return;
  }
  if (effect.kind === "damage") {
    const amount = effect.x ? entry.x : effect.amount;
    dealSpellDamage(state, entry, effect.target, amount);
    return;
  }
  if (effect.kind === "destroy") {
    destroyWith(state, entry, effect.mode);
    return;
  }
  if (effect.kind === "counter") {
    const id = entry.targets.find((target) => target.kind === "stack")?.stackId;
    const index = id ? state.stack.findIndex((spell) => spell.id === id) : state.stack.length - 1;
    if (index >= 0) {
      const countered = state.stack.splice(index, 1)[0];
      pushLog(state, `${countered.name} is countered.`, "danger");
      if (countered.card) bury(state, countered.card);
    }
    return;
  }
  if (effect.kind === "ramp") {
    ramp(state, entry.controller, effect.basicOnly, effect.tapped);
    return;
  }
  if (effect.kind === "token") {
    const count = Math.max(1, effect.count || entry.x || 1);
    for (let i = 0; i < count; i++) makeToken(state, entry.controller, effect);
    pushLog(state, `${seat.name} creates ${count} ${effect.name} token${count === 1 ? "" : "s"}.`, "good");
    return;
  }
  if (effect.kind === "pump") {
    const recipients =
      effect.who === "your-team"
        ? seat.battlefield.filter((perm) => isCreature(perm.printing))
        : entry.targets
            .map((target) => (target.uid ? findPermanent(state, target.uid) : null))
            .filter((perm): perm is Permanent => Boolean(perm));
    for (const perm of recipients) {
      perm.powerBuff += effect.power;
      perm.toughnessBuff += effect.toughness;
    }
    return;
  }
  if (effect.kind === "bounce" || effect.kind === "exile") {
    const zone = effect.kind === "bounce" ? "hand" : "exile";
    for (const target of entry.targets) {
      if (!target.uid) continue;
      const perm = findPermanent(state, target.uid);
      if (!perm) continue;
      removePermanent(state, perm.uid);
      send(state, snapshot(perm), zone);
      pushLog(state, `${perm.printing.name} is ${effect.kind === "bounce" ? "returned to hand" : "exiled"}.`, "info");
    }
    return;
  }
  if (effect.kind === "mill") {
    const victims = effect.who === "each" ? state.seats : effect.who === "you" ? [seat] : targetSeats(state, entry);
    for (const victim of victims) mill(state, victim, effect.amount);
    return;
  }
  if (effect.kind === "counters") {
    for (const target of entry.targets) {
      if (!target.uid) continue;
      const perm = findPermanent(state, target.uid);
      if (perm) perm.plus1 += effect.amount;
    }
  }
}

function dealSpellDamage(
  state: GameState,
  entry: StackEntry,
  target: Extract<EffectData, { kind: "damage" }>["target"],
  amount: number,
): void {
  if (amount <= 0) return;
  if (target === "each-creature") {
    for (const seat of state.seats) {
      for (const perm of seat.battlefield) {
        if (isCreature(perm.printing)) perm.damage += amount;
      }
    }
    pushLog(state, `${entry.name} deals ${amount} to each creature.`, "danger");
    return;
  }
  if (target === "each-opponent") {
    for (const foe of opponents(state, entry.controller)) foe.life -= amount;
    pushLog(state, `${entry.name} deals ${amount} to each opponent.`, "danger");
    return;
  }
  for (const chosen of entry.targets) {
    if (chosen.kind === "seat" && chosen.seatId) {
      const seat = state.seats.find((other) => other.id === chosen.seatId);
      if (!seat) continue;
      seat.life -= amount;
      pushLog(state, `${entry.name} deals ${amount} to ${seat.name}.`, "danger");
    }
    if (chosen.kind === "permanent" && chosen.uid) {
      const perm = findPermanent(state, chosen.uid);
      if (!perm) continue;
      perm.damage += amount;
      pushLog(state, `${entry.name} deals ${amount} to ${perm.printing.name}.`, "danger");
    }
  }
}

function destroyWith(state: GameState, entry: StackEntry, mode: Extract<EffectData, { kind: "destroy" }>["mode"]): void {
  const doomed: Permanent[] = [];
  if (mode.startsWith("all")) {
    for (const seat of state.seats) {
      for (const perm of seat.battlefield) {
        if (hasKeyword(perm.printing, "indestructible")) continue;
        if (mode === "all-creatures" && isCreature(perm.printing)) doomed.push(perm);
        if (mode === "all-artifacts" && perm.printing.typeLine.toLowerCase().includes("artifact")) doomed.push(perm);
        if (mode === "all-nonland" && !isLand(perm.printing)) doomed.push(perm);
      }
    }
  } else {
    for (const target of entry.targets) {
      if (!target.uid) continue;
      const perm = findPermanent(state, target.uid);
      if (!perm || hasKeyword(perm.printing, "indestructible")) continue;
      doomed.push(perm);
    }
  }
  for (const perm of doomed) {
    removePermanent(state, perm.uid);
    bury(state, snapshot(perm));
  }
  if (doomed.length) pushLog(state, `${entry.name} destroys ${doomed.map((perm) => perm.printing.name).join(", ")}.`, "danger");
}

function ramp(state: GameState, seatIndex: number, basicOnly: boolean, tapped: boolean): void {
  const seat = state.seats[seatIndex];
  const index = seat.library.findIndex((card) => {
    if (!isLand(card.printing)) return false;
    if (!basicOnly) return true;
    return /basic/.test(card.printing.typeLine.toLowerCase());
  });
  if (index < 0) {
    pushLog(state, `${seat.name} finds no land.`, "info");
    return;
  }
  const [card] = seat.library.splice(index, 1);
  seat.battlefield.push(asPermanent(card, seat.id, tapped));
  pushLog(state, `${seat.name} puts ${card.printing.name} onto the battlefield${tapped ? " tapped" : ""}.`, "good");
}

function mill(state: GameState, seat: Seat, amount: number): void {
  if (seat.physical) {
    pushLog(state, `Mill ${amount} from your paper library into the graveyard.`, "info");
    return;
  }
  const milled: string[] = [];
  for (let i = 0; i < amount && seat.library.length; i++) {
    const card = seat.library.shift();
    if (!card) break;
    seat.graveyard.push(card);
    milled.push(card.printing.name);
  }
  if (milled.length) pushLog(state, `${seat.name} mills ${milled.join(", ")}.`, "info");
}

function makeToken(state: GameState, seatIndex: number, effect: Extract<EffectData, { kind: "token" }>): void {
  const seat = state.seats[seatIndex];
  const treasure = effect.name === "Treasure";
  const printing: CardPrinting = {
    scryfallId: `token-${effect.name}`,
    name: effect.name,
    manaCost: "",
    cmc: 0,
    typeLine: treasure ? "Token Artifact — Treasure" : `Token Creature — ${effect.name}`,
    oracleText: treasure ? "{T}, Sacrifice this artifact: Add one mana of any color." : "",
    power: treasure ? null : String(effect.power),
    toughness: treasure ? null : String(effect.toughness),
    loyalty: null,
    colors: effect.colors,
    colorIdentity: effect.colors,
    keywords: effect.keywords,
    producedMana: treasure ? ["W", "U", "B", "R", "G"] : [],
    image: null,
    legalCommander: "not_legal",
  };
  const card: CardInstance = { uid: `tok-${state.nextId++}`, printing, owner: seat.id, commander: false };
  const permanent = asPermanent(card, seat.id, false);
  permanent.token = true;
  seat.battlefield.push(permanent);
}

function paperCounter(state: GameState): boolean {
  if (state.prompt?.type !== "respond" || state.seats[state.prompt.seat]?.kind !== "human") {
    state.lastError = "You can counter when you have priority on the stack.";
    return false;
  }
  const entry = state.stack.pop();
  if (!entry) {
    state.lastError = "The stack is empty.";
    return false;
  }
  pushLog(state, `You counter ${entry.name} with a paper spell.`, "danger");
  if (entry.card) bury(state, entry.card);
  if (state.stack.length) {
    state.passes = 0;
    const next = nextAlive(state, state.prompt.seat);
    if (next !== null) state.prompt = { type: "respond", seat: next };
    else restore(state);
  } else restore(state);
  return true;
}

function paperRemove(state: GameState, uid: string, to: "graveyard" | "hand"): boolean {
  if (state.prompt?.type !== "respond") {
    state.lastError = "Use that in response to a spell.";
    return false;
  }
  const perm = findPermanent(state, uid);
  if (!perm) {
    state.lastError = "That permanent is gone.";
    return false;
  }
  removePermanent(state, uid);
  send(state, snapshot(perm), to === "hand" ? "hand" : "graveyard");
  pushLog(state, `Paper answer: ${perm.printing.name} is ${to === "hand" ? "bounced" : "removed"}.`, "danger");
  return passPriority(state);
}

function payAi(state: GameState, seat: Seat, card: CardInstance, fromCommand: boolean): boolean {
  const sources = sourcesOf(seat);
  const floating = state.mana[seat.id] ?? emptyPool();
  const tax = fromCommand ? (seat.commanderCasts[card.uid] ?? 0) * 2 : 0;
  const pips = parseManaCost(card.printing.manaCost);
  if (tax) pips.push({ kind: "generic", n: tax });
  const paid = tryPay(floating, sources, pips, seat.life);
  if (!paid) return false;
  state.mana[seat.id] = paid.floating;
  seat.life -= paid.lifePaid;
  for (const id of paid.tappedIds) {
    const perm = seat.battlefield.find((other) => other.uid === id);
    if (!perm) continue;
    perm.tapped = true;
    if (perm.printing.name === "Treasure") {
      removePermanent(state, perm.uid);
      seat.graveyard.push(snapshot(perm));
    }
  }
  return true;
}

function sourcesOf(seat: Seat): ManaSource[] {
  const sources: ManaSource[] = [];
  for (const perm of seat.battlefield) {
    if (perm.tapped || perm.controller !== seat.id) continue;
    const options = manaOptions(perm.printing, seat.identity);
    if (options?.length) sources.push({ id: perm.uid, options });
  }
  return sources;
}

function toggleTap(state: GameState, uid: string, optionIndex: number): boolean {
  const perm = findPermanent(state, uid);
  if (!perm) {
    state.lastError = "Nothing to tap.";
    return false;
  }
  const seat = state.seats.find((other) => other.id === perm.controller);
  if (!seat) return false;
  const options = manaOptions(perm.printing, seat.identity);
  if (perm.tapped) {
    perm.tapped = false;
    return true;
  }
  perm.tapped = true;
  const option = options?.[Math.min(optionIndex, (options?.length ?? 1) - 1)];
  if (option) {
    const pool = state.mana[seat.id] ?? emptyPool();
    for (const color of option) pool[color] += 1;
    state.mana[seat.id] = pool;
  }
  if (perm.printing.name === "Treasure") {
    removePermanent(state, perm.uid);
    seat.graveyard.push(snapshot(perm));
    pushLog(state, `${seat.name} sacrifices a Treasure.`, "info");
  }
  return true;
}

function manualMove(state: GameState, uid: string, to: "graveyard" | "exile" | "command" | "library" | "battlefield"): boolean {
  const perm = findPermanent(state, uid);
  if (perm) {
    removePermanent(state, uid);
    if (to === "battlefield") {
      const owner = ownerSeat(state, perm.owner) ?? state.seats[0];
      owner.battlefield.push(asPermanent(snapshot(perm), perm.controller, perm.tapped));
      return true;
    }
    send(state, snapshot(perm), to === "graveyard" ? "graveyard" : to);
    return true;
  }
  const card = pluck(state, uid);
  if (!card) {
    state.lastError = "Card not found.";
    return false;
  }
  if (to === "battlefield") {
    const seat = ownerSeat(state, card.owner) ?? state.seats[0];
    seat.battlefield.push(asPermanent(card, seat.id, false));
    return true;
  }
  send(state, card, to);
  return true;
}

function bumpLife(state: GameState, seatId: string, delta: number): boolean {
  const seat = state.seats.find((other) => other.id === seatId);
  if (!seat) return false;
  seat.life += delta;
  return true;
}

function bumpPoison(state: GameState, seatId: string, delta: number): boolean {
  const seat = state.seats.find((other) => other.id === seatId);
  if (!seat) return false;
  seat.poison = Math.max(0, seat.poison + delta);
  return true;
}

function bumpCommander(state: GameState, seatId: string, commanderUid: string, delta: number): boolean {
  const seat = state.seats.find((other) => other.id === seatId);
  if (!seat) return false;
  seat.commanderDamage[commanderUid] = Math.max(0, (seat.commanderDamage[commanderUid] ?? 0) + delta);
  return true;
}

function setHand(state: GameState, seatId: string, value: number): boolean {
  const seat = state.seats.find((other) => other.id === seatId);
  if (!seat) return false;
  seat.handSize = Math.max(0, value);
  return true;
}

function setMonarch(state: GameState, seatId: string): boolean {
  let found = false;
  for (const seat of state.seats) {
    seat.monarch = seat.id === seatId;
    if (seat.monarch) found = true;
  }
  if (found) pushLog(state, `${state.seats.find((seat) => seat.id === seatId)?.name} is the monarch.`, "good");
  return found;
}

function concede(state: GameState, seatId: string): boolean {
  const seat = state.seats.find((other) => other.id === seatId);
  if (!seat) return false;
  seat.eliminated = true;
  seat.lostReason = "conceded";
  pushLog(state, `${seat.name} concedes.`, "danger");
  return true;
}

function untapSeat(state: GameState, seatIndex: number): void {
  const seat = state.seats[seatIndex];
  for (const perm of seat.battlefield) {
    if (perm.controller !== seat.id) continue;
    const sticky = /doesn't untap|don't untap/i.test(perm.printing.oracleText);
    if (!sticky) perm.tapped = false;
    perm.summoningSick = false;
  }
  seat.landsPlayed = 0;
}

function cleanup(state: GameState): void {
  for (const seat of state.seats) {
    if (!seat.physical && !seat.eliminated) {
      while (seat.hand.length > 7) {
        const index = seat.hand.findIndex((card) => !isLand(card.printing));
        const card = seat.hand.splice(index >= 0 ? index : 0, 1)[0];
        seat.graveyard.push(card);
        pushLog(state, `${seat.name} discards ${card.printing.name}.`, "info");
      }
    } else if (seat.physical && seat.handSize > 7) {
      pushLog(state, `${seat.name} has ${seat.handSize} cards. Discard to 7 on paper.`, "info");
    }
    for (const perm of seat.battlefield) {
      perm.damage = 0;
      perm.powerBuff = 0;
      perm.toughnessBuff = 0;
    }
  }
  clearMana(state);
}

function passTurn(state: GameState): void {
  const next = nextAlive(state, state.active);
  if (next === null) return;
  if (next <= state.active) state.turn += 1;
  state.active = next;
  state.phase = "untap";
  state.prompt = null;
  state.attackers = [];
  state.blocks = [];
  state.blocking = null;
  state.defendQueue = [];
  clearMana(state);
  const seat = state.seats[next];
  pushLog(state, `Turn ${state.turn} — ${seat.name}.`, "good");
}

function drawCards(state: GameState, seatIndex: number, amount: number, reason: string): void {
  const seat = state.seats[seatIndex];
  if (!seat || seat.eliminated || amount <= 0) return;
  if (seat.physical) {
    seat.handSize += amount;
    pushLog(state, `${seat.name} ${seat.name === "You" ? "draw" : "draws"} ${amount}${reason ? ` (${reason})` : ""} on paper.`, "info");
    return;
  }
  drawRaw(state, seatIndex, amount);
  pushLog(state, `${seat.name} ${seat.name === "You" ? "draw" : "draws"} ${amount}${reason ? ` (${reason})` : ""}.`, "info");
}

function drawRaw(state: GameState, seatIndex: number, amount: number): void {
  const seat = state.seats[seatIndex];
  for (let i = 0; i < amount; i++) {
    const card = seat.library.shift();
    if (!card) {
      seat.eliminated = true;
      seat.lostReason = "empty library";
      pushLog(state, `${seat.name} tries to draw from an empty library.`, "danger");
      return;
    }
    seat.hand.push(card);
  }
}

function settle(state: GameState): void {
  for (const seat of state.seats) {
    const dead: Permanent[] = [];
    seat.battlefield = seat.battlefield.filter((perm) => {
      if (!isCreature(perm.printing)) return true;
      const indestructible = hasKeyword(perm.printing, "indestructible");
      const zero = toughnessOf(perm) <= 0;
      const lethal = perm.damage >= toughnessOf(perm) && !indestructible;
      if (zero || lethal) {
        dead.push(perm);
        return false;
      }
      return true;
    });
    for (const perm of dead) bury(state, snapshot(perm));
  }
  for (const seat of state.seats) {
    if (seat.eliminated) continue;
    if (seat.life <= 0) markLost(state, seat, "life total");
    else if (seat.poison >= 10) markLost(state, seat, "poison");
    else if (Object.values(seat.commanderDamage).some((damage) => damage >= 21)) {
      markLost(state, seat, "commander damage");
    }
  }
  const alive = state.seats.filter((seat) => !seat.eliminated);
  if (!state.winner && alive.length <= 1) state.winner = alive[0]?.id ?? null;
}

function markLost(state: GameState, seat: Seat, reason: string): void {
  seat.eliminated = true;
  seat.lostReason = reason;
  pushLog(state, `${seat.name} loses to ${reason}.`, "danger");
}

function bury(state: GameState, card: CardInstance): void {
  const owner = ownerSeat(state, card.owner) ?? state.seats[0];
  if (card.commander) {
    owner.commandZone.push(card);
    pushLog(state, `${card.printing.name} returns to the command zone.`, "info");
    return;
  }
  if (card.printing.scryfallId.startsWith("token-")) return;
  owner.graveyard.push(card);
}

function send(state: GameState, card: CardInstance, zone: "hand" | "graveyard" | "exile" | "command" | "library"): void {
  const owner = ownerSeat(state, card.owner) ?? state.seats[0];
  if (zone === "command" || (zone === "graveyard" && card.commander)) {
    owner.commandZone.push(card);
    return;
  }
  if (zone === "hand") {
    if (owner.physical) owner.library.push(card);
    else owner.hand.push(card);
    return;
  }
  if (zone === "exile") owner.exile.push(card);
  else if (zone === "library") owner.library.push(card);
  else owner.graveyard.push(card);
}

function pluck(state: GameState, uid: string): CardInstance | null {
  for (const seat of state.seats) {
    const zones: CardInstance[][] = [seat.library, seat.hand, seat.graveyard, seat.exile, seat.commandZone];
    for (const zone of zones) {
      const index = zone.findIndex((card) => card.uid === uid);
      if (index >= 0) return zone.splice(index, 1)[0];
    }
    const board = seat.battlefield.findIndex((perm) => perm.uid === uid);
    if (board >= 0) return snapshot(seat.battlefield.splice(board, 1)[0]);
  }
  return null;
}

function putBack(state: GameState, card: CardInstance, zone: "library" | "hand"): void {
  const seat = ownerSeat(state, card.owner);
  if (!seat) return;
  if (zone === "hand" && !seat.physical) seat.hand.push(card);
  else seat.library.push(card);
}

function peek(state: GameState, uid: string): { card: CardInstance; zone: string } | null {
  for (const seat of state.seats) {
    for (const [zone, cards] of [
      ["library", seat.library],
      ["hand", seat.hand],
      ["command", seat.commandZone],
    ] as const) {
      const card = cards.find((other) => other.uid === uid);
      if (card) return { card, zone };
    }
  }
  return null;
}

function findPermanent(state: GameState, uid: string): Permanent | null {
  for (const seat of state.seats) {
    const found = seat.battlefield.find((perm) => perm.uid === uid);
    if (found) return found;
  }
  return null;
}

function removePermanent(state: GameState, uid: string): void {
  for (const seat of state.seats) {
    seat.battlefield = seat.battlefield.filter((perm) => perm.uid !== uid);
  }
}

function ownerSeat(state: GameState, id: string): Seat | undefined {
  return state.seats.find((seat) => seat.id === id);
}

function opponents(state: GameState, seatIndex: number): Seat[] {
  const id = state.seats[seatIndex]?.id;
  return state.seats.filter((seat) => seat.id !== id && !seat.eliminated);
}

function targetSeats(state: GameState, entry: StackEntry): Seat[] {
  const ids = entry.targets.filter((target) => target.seatId).map((target) => target.seatId);
  return state.seats.filter((seat) => ids.includes(seat.id));
}

function nextAlive(state: GameState, from: number): number | null {
  for (let stepIndex = 1; stepIndex <= state.seats.length; stepIndex++) {
    const index = (from + stepIndex) % state.seats.length;
    if (!state.seats[index].eliminated) return index;
  }
  return null;
}

function isPrompt(state: GameState, type: Prompt["type"], seat: number): boolean {
  return state.prompt?.type === type && state.prompt.seat === seat && seat >= 0;
}

function canSwing(perm: Permanent): boolean {
  if (!isCreature(perm.printing) || perm.tapped) return false;
  if (hasKeyword(perm.printing, "defender")) return false;
  if (perm.summoningSick && !hasKeyword(perm.printing, "haste")) return false;
  return true;
}

function typeIsSpell(card: CardPrinting): boolean {
  const type = card.typeLine.toLowerCase();
  return type.includes("instant") || type.includes("sorcery");
}

function asPermanent(card: CardInstance, controller: string, tapped: boolean): Permanent {
  return {
    uid: card.uid,
    printing: card.printing,
    owner: card.owner,
    commander: card.commander,
    controller,
    tapped,
    summoningSick: isCreature(card.printing) && !hasKeyword(card.printing, "haste"),
    damage: 0,
    plus1: 0,
    minus1: 0,
    powerBuff: 0,
    toughnessBuff: 0,
    token: card.printing.scryfallId.startsWith("token-"),
  };
}

function snapshot(perm: Permanent): CardInstance {
  return {
    uid: perm.uid,
    printing: perm.printing,
    owner: perm.owner,
    commander: perm.commander,
  };
}

function toCombatant(perm: Permanent): Combatant {
  return {
    uid: perm.uid,
    power: powerOf(perm),
    toughness: toughnessOf(perm),
    damage: perm.damage,
    keywords: perm.printing.keywords.map((keyword) => keyword.toLowerCase()),
    oracle: perm.printing.oracleText.toLowerCase(),
    controllerSeat: perm.controller,
    commander: perm.commander,
    toxic: toxicAmount(perm.printing),
    tapped: perm.tapped,
  };
}

function identityOf(commanders: CardInstance[]): Color[] {
  const colors = new Set<Color>();
  for (const card of commanders) {
    for (const color of card.printing.colorIdentity) {
      if (color !== "C") colors.add(color);
    }
  }
  const ordered = (["W", "U", "B", "R", "G"] as Color[]).filter((color) => colors.has(color));
  return ordered.length ? ordered : ["W", "U", "B", "R", "G"];
}

function clearMana(state: GameState): void {
  for (const seat of state.seats) state.mana[seat.id] = emptyPool();
}

function pushLog(state: GameState, text: string, tone: "info" | "good" | "danger"): void {
  state.log.push({ id: ++state.logId, text, tone });
  if (state.log.length > 80) state.log.splice(0, state.log.length - 80);
}
