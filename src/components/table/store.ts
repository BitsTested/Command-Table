import { currentPlayer, playerKey } from "@/game/profiles";
import { create } from "zustand";
import { identityLabel } from "@/game/card";
import { apply, autoBeat, createGame, type PlayerAction } from "@/game/engine";
import { parseDecklist } from "@/game/parseDeck";
import { lookupCards } from "@/game/scryfall";
import type { CardPrinting, GameState, SavedDeck } from "@/game/types";
import { GAME_SAVE_KEY } from "@/game/types";
import { deleteDeck, listDecks, rememberImages, saveDeck } from "@/game/vault";

export type View = "vault" | "setup" | "table" | "notes";

interface TableStore {
  view: View;
  decks: SavedDeck[];
  loaded: boolean;
  game: GameState | null;
  past: GameState[];
  pace: number;
  setView: (view: View) => void;
  setPace: (pace: number) => void;
  load: () => Promise<void>;
  importDeck: (text: string, name: string, onProgress: (message: string) => void) => Promise<void>;
  removeDeck: (id: string) => Promise<void>;
  start: (seatDeckIds: string[], youFirst: boolean) => void;
  act: (action: PlayerAction) => void;
  beat: () => void;
  undo: () => void;
  abandon: () => void;
}

function persist(game: GameState | null) {
  if (typeof localStorage === "undefined") return;
  if (!game) localStorage.removeItem(playerKey(GAME_SAVE_KEY, currentPlayer()));
  else localStorage.setItem(playerKey(GAME_SAVE_KEY, currentPlayer()), JSON.stringify(game));
}

function readSave(): GameState | null {
  if (typeof localStorage === "undefined") return null;
  const raw = localStorage.getItem(playerKey(GAME_SAVE_KEY, currentPlayer()));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GameState;
    if (parsed.version !== 1 || !Array.isArray(parsed.seats)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function isLegend(card: CardPrinting): boolean {
  const type = card.typeLine.toLowerCase();
  return type.includes("legendary") && (type.includes("creature") || type.includes("planeswalker"));
}

export const useTable = create<TableStore>((set, get) => ({
  view: "vault",
  decks: [],
  loaded: false,
  game: null,
  past: [],
  pace: 700,
  setView: (view) => set({ view }),
  setPace: (pace) => set({ pace }),
  load: async () => {
    const decks = await listDecks();
    const game = readSave();
    set({ decks, loaded: true, game, view: game ? "table" : "vault" });
  },
  importDeck: async (text, name, onProgress) => {
    if (!navigator.onLine) throw new Error("Connect to the internet to import a new deck. Saved decks remain available offline.");
    const parsed = parseDecklist(text);
    if (!parsed.entries.length) throw new Error("No cards found. Use lines like “1 Sol Ring”.");
    const { byName, missing } = await lookupCards(
      parsed.entries.map((entry) => entry.name),
      onProgress,
    );
    const cards = parsed.entries.flatMap((entry) => {
      const printing = byName.get(entry.name.toLowerCase());
      if (!printing) return [];
      return [{ printing, count: entry.count, commander: entry.commander }];
    });
    if (!cards.length) throw new Error("None of those card names could be found.");
    let commanders = cards.filter((card) => card.commander);
    if (!commanders.length) {
      const legends = cards.filter((card) => isLegend(card.printing));
      if (legends.length === 1) {
        legends[0].commander = true;
        commanders = legends;
      } else {
        throw new Error("Mark the commander with *CMDR* or a Commander: line.");
      }
    }
    const identity = [
      ...new Set(commanders.flatMap((card) => card.printing.colorIdentity.filter((color) => color !== "C"))),
    ];
    const warnings = [...parsed.warnings];
    for (const card of cards) {
      if (card.commander) continue;
      const off = card.printing.colorIdentity.filter((color) => color !== "C" && !identity.includes(color));
      if (off.length) warnings.push(`${card.printing.name} is outside the commander’s colors.`);
    }
    const deck: SavedDeck = {
      id: crypto.randomUUID(),
      name: name.trim() || commanders.map((card) => card.printing.name).join(" / "),
      commander: commanders.map((card) => card.printing.name).join(" / "),
      identity: identity as SavedDeck["identity"],
      listText: text,
      cards,
      unknown: missing,
      warnings,
      importedAt: Date.now(),
    };
    await saveDeck(deck);
    rememberImages(cards.map((card) => card.printing));
    set({ decks: [deck, ...get().decks] });
  },
  removeDeck: async (id) => {
    await deleteDeck(id);
    set({ decks: get().decks.filter((deck) => deck.id !== id) });
  },
  start: (seatDeckIds, youFirst) => {
    if (get().game && !window.confirm("Replace this player’s saved game with a new game?")) return;
    const decks = get().decks;
    const seats = seatDeckIds.map((id, index) => {
      const deck = decks.find((entry) => entry.id === id);
      if (!deck) throw new Error("Pick a deck for every seat.");
      return {
        id: index === 0 ? "you" : `ai-${index}`,
        name: index === 0 ? "You" : deck.commander,
        kind: index === 0 ? ("human" as const) : ("ai" as const),
        physical: index === 0,
        cards: deck.cards,
      };
    });
    const game = createGame({ seed: Date.now() >>> 0, youFirst, seats });
    persist(game);
    set({ game, past: [], view: "table" });
  },
  act: (action) => {
    const current = get().game;
    if (!current) return;
    const next = apply(current, action);
    persist(next);
    set({ game: next, past: [...get().past, current].slice(-25) });
  },
  beat: () => {
    const current = get().game;
    if (!current) return;
    const next = autoBeat(current);
    if (next === current) return;
    persist(next);
    set({ game: next });
  },
  undo: () => {
    const past = get().past;
    const previous = past[past.length - 1];
    if (!previous) return;
    persist(previous);
    set({ game: previous, past: past.slice(0, -1) });
  },
  abandon: () => {
    persist(null);
    set({ game: null, past: [], view: "vault" });
  },
}));

export function deckMeta(deck: SavedDeck): string {
  const count = deck.cards.reduce((sum, card) => sum + card.count, 0);
  return `${identityLabel(deck.identity)} · ${count} cards`;
}
