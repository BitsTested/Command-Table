import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseOracle } from "./effects.ts";
import { apply, autoBeat, createGame, waitingOnHuman, type SeatSetup } from "./engine.ts";
import { emptyPool, parseManaCost, tryPay } from "./mana.ts";
import { parseDecklist } from "./parseDeck.ts";
import { combatDamage, type Combatant } from "./combat.ts";
import type { CardPrinting, DeckCardRef } from "./types.ts";

function printing(partial: Partial<CardPrinting> & Pick<CardPrinting, "name">): CardPrinting {
  return {
    scryfallId: partial.scryfallId ?? partial.name.toLowerCase().replace(/\s+/g, "-"),
    name: partial.name,
    manaCost: partial.manaCost ?? "",
    cmc: partial.cmc ?? 0,
    typeLine: partial.typeLine ?? "Card",
    oracleText: partial.oracleText ?? "",
    power: partial.power ?? null,
    toughness: partial.toughness ?? null,
    loyalty: partial.loyalty ?? null,
    colors: partial.colors ?? [],
    colorIdentity: partial.colorIdentity ?? partial.colors ?? [],
    keywords: partial.keywords ?? [],
    producedMana: partial.producedMana ?? [],
    image: null,
    legalCommander: "legal",
  };
}

function ref(card: CardPrinting, commander = false): DeckCardRef {
  return { printing: card, count: 1, commander };
}

describe("parseDecklist", () => {
  it("reads arena lines, commander tags, and an MTGO sideboard commander", () => {
    const tagged = parseDecklist("1 Sol Ring\n1 Atraxa, Praetors' Voice *CMDR*\n");
    assert.equal(tagged.entries.find((entry) => entry.commander)?.name, "Atraxa, Praetors' Voice");

    const side = parseDecklist("1 Sol Ring\n\nSideboard:\n1 Korvold, Fae-Cursed King\n");
    assert.equal(side.entries.find((entry) => entry.commander)?.name, "Korvold, Fae-Cursed King");
  });
});

describe("mana", () => {
  it("pays a colored cost from a forest and a sol ring, and refuses an off-color cost", () => {
    const cost = parseManaCost("{2}{G}");
    const paid = tryPay(emptyPool(), [
      { id: "forest", options: [["G"]] },
      { id: "ring", options: [["C", "C"]] },
    ], cost, 40);
    assert.ok(paid);
    assert.deepEqual(paid?.tappedIds.sort(), ["forest", "ring"]);

    const refused = tryPay(emptyPool(), [
      { id: "island", options: [["U"]] },
      { id: "island2", options: [["U"]] },
    ], parseManaCost("{1}{R}"), 40);
    assert.equal(refused, null);
  });
});

describe("oracle", () => {
  it("reads draw, wrath, and a basic ramp", () => {
    const divination = parseOracle(
      printing({
        name: "Divination",
        typeLine: "Sorcery",
        oracleText: "Draw two cards.",
        manaCost: "{2}{U}",
      }),
    );
    assert.equal(divination[0]?.kind, "draw");
    if (divination[0]?.kind === "draw") assert.equal(divination[0].amount, 2);

    const wrath = parseOracle(
      printing({
        name: "Wrath",
        typeLine: "Sorcery",
        oracleText: "Destroy all creatures. They can't be regenerated.",
      }),
    );
    assert.deepEqual(wrath[0], { kind: "destroy", mode: "all-creatures" });
  });
});

describe("combat", () => {
  it("tramples over a smaller blocker", () => {
    const attacker: Combatant = {
      uid: "a",
      power: 5,
      toughness: 5,
      damage: 0,
      keywords: ["trample"],
      oracle: "",
      controllerSeat: "ai",
      commander: true,
      toxic: 0,
      tapped: true,
    };
    const blocker: Combatant = {
      uid: "b",
      power: 2,
      toughness: 2,
      damage: 0,
      keywords: [],
      oracle: "",
      controllerSeat: "you",
      commander: false,
      toxic: 0,
      tapped: false,
    };
    const events = combatDamage({
      attackers: [{ uid: "a", targetSeat: "you" }],
      blocks: [{ blockerUid: "b", attackerUid: "a" }],
      byId: new Map([["a", attacker], ["b", blocker]]),
      step: "regular",
    });
    const toPlayer = events.find((event) => event.type === "player");
    assert.equal(toPlayer && toPlayer.type === "player" ? toPlayer.amount : 0, 3);
  });
});

describe("table", () => {
  it("lets a paper player attack for commander damage", () => {
    const forest = printing({
      name: "Forest",
      typeLine: "Basic Land — Forest",
      oracleText: "{T}: Add {G}.",
      producedMana: ["G"],
    });
    const commander = printing({
      name: "Bear",
      manaCost: "{G}",
      cmc: 1,
      typeLine: "Legendary Creature — Bear",
      oracleText: "Haste",
      power: "3",
      toughness: "3",
      keywords: ["Haste"],
      colors: ["G"],
      colorIdentity: ["G"],
    });
    const you: SeatSetup = {
      id: "you",
      name: "You",
      kind: "human",
      physical: true,
      cards: [ref(commander, true), ref(forest)],
    };
    const foe: SeatSetup = {
      id: "foe",
      name: "Foe",
      kind: "ai",
      physical: false,
      cards: Array.from({ length: 10 }, () =>
        ref(
          printing({
            name: "Mountain",
            typeLine: "Basic Land — Mountain",
            oracleText: "{T}: Add {R}.",
            producedMana: ["R"],
          }),
        ),
      ),
    };
    let state = createGame({ seed: 3, youFirst: true, seats: [you, foe] });
    for (let i = 0; i < 8 && !waitingOnHuman(state); i++) state = autoBeat(state);
    assert.equal(state.phase, "main1");
    const land = state.seats[0].library.find((card) => card.printing.name === "Forest");
    const bear = state.seats[0].commandZone[0];
    assert.ok(land);
    state = apply(state, { type: "playLand", uid: land!.uid });
    state = apply(state, { type: "cast", uid: bear.uid, targets: [] });
    for (let i = 0; i < 8 && state.stack.length; i++) state = autoBeat(state);
    state = apply(state, { type: "toCombat" });
    state = apply(state, { type: "attack", attackers: [{ uid: bear.uid, targetSeat: "foe" }] });
    for (let i = 0; i < 8 && state.seats[1].life === 40; i++) state = autoBeat(state);
    assert.equal(state.seats[1].life, 37);
    assert.equal(state.seats[1].commanderDamage[bear.uid], 3);
  });
});

describe("controller upkeep draw", () => {
  const ability = "At the beginning of your upkeep, draw a card.";
  const land = printing({ name: "Plains", typeLine: "Basic Land — Plains" });

  function setup(youFirst: boolean, oracleText = ability) {
    const source = printing({ name: "Upkeep source", typeLine: "Enchantment", oracleText });
    const cards = [{ ...ref(source), count: 2 }, { ...ref(land), count: 16 }];
    return createGame({ seed: 3, youFirst, seats: [
      { id: "you", name: "You", kind: "human", physical: true, cards },
      { id: "foe", name: "Foe", kind: "ai", physical: false, cards },
    ] });
  }

  it("instructs the paper seat once per copy and keeps its digital cards in place", () => {
    let state = setup(true);
    for (const uid of ["you-0", "you-1"]) {
      state = apply(state, { type: "move", uid, to: "battlefield" });
    }
    const library = state.seats[0].library;
    state = autoBeat(state);
    assert.equal(state.phase, "upkeep");
    assert.equal(state.seats[0].handSize, 9);
    assert.deepEqual(state.seats[0].library, library);
    assert.deepEqual(state.seats[0].hand, []);
    assert.equal(state.log.filter(line => line.text === "You draw 1 (Upkeep source) on paper.").length, 2);
    state = autoBeat(autoBeat(state));
    assert.equal(state.phase, "main1");
    assert.equal(state.seats[0].handSize, 10);
  });

  it("draws from the computer library on entry, then resumes for exactly the normal draw", () => {
    let state = setup(false, "Flying\n" + ability);
    state = apply(state, { type: "move", uid: "foe-0", to: "battlefield" });
    const { library, hand } = state.seats[1];
    const upkeep = autoBeat(state);
    assert.equal(upkeep.phase, "upkeep");
    assert.deepEqual(upkeep.seats[1].hand, [...hand, library[0]]);
    assert.deepEqual(upkeep.seats[1].library, library.slice(1));
    const resumed = autoBeat(JSON.parse(JSON.stringify(upkeep)));
    assert.deepEqual(resumed, autoBeat(upkeep));
    assert.equal(resumed.phase, "draw");
    assert.deepEqual(resumed.seats[1].hand, upkeep.seats[1].hand);
    const main = autoBeat(resumed);
    assert.equal(main.phase, "main1");
    assert.deepEqual(main.seats[1].hand, [...hand, ...library.slice(0, 2)]);
    assert.deepEqual(main.seats[1].library, library.slice(2));
  });

  for (const [scenario, oracle, uid, remove] of [
    ["another player's upkeep", ability, "foe-0", false],
    ["a source removed before upkeep", ability, "you-0", true],
    ["an intervening condition", "At the beginning of your upkeep, if you control an artifact, draw a card.", "you-0", false],
    ["a trailing condition", "At the beginning of your upkeep, draw a card if you control an artifact.", "you-0", false],
  ] as const) {
    it("gives no extra draw for " + scenario, () => {
      let state = setup(true, oracle);
      state = apply(state, { type: "move", uid, to: "battlefield" });
      assert.equal(state.lastError, "");
      if (remove) state = apply(state, { type: "move", uid, to: "graveyard" });
      assert.equal(state.lastError, "");
      const upkeep = autoBeat(state);
      assert.equal(upkeep.phase, "upkeep");
      assert.equal(upkeep.seats[0].handSize, 7);
      assert.deepEqual(upkeep.seats[1].hand, state.seats[1].hand);
      assert.deepEqual(upkeep.seats[1].library, state.seats[1].library);
    });
  }
});
