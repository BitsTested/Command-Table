import { useState } from "react";
import { useTable } from "@/components/table/store";
import type { SavedDeck } from "@/game/types";

export function SetupScreen() {
  const decks = useTable((state) => state.decks);
  const start = useTable((state) => state.start);
  const setView = useTable((state) => state.setView);
  const [opponents, setOpponents] = useState(1);
  const [youFirst, setYouFirst] = useState(true);
  const [seats, setSeats] = useState<string[]>(["", "", "", ""]);
  const [error, setError] = useState("");

  const chosen = [seats[0], ...seats.slice(1, opponents + 1)];
  const ready = chosen.every((id) => decks.some((deck) => deck.id === id));

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-5 px-4 py-6">
      <button type="button" className="self-start text-sm text-brass" onClick={() => setView("vault")}>
        Back to decks
      </button>
      <header>
        <p className="text-xs tracking-widest text-brass uppercase">Seat the table</p>
        <h1 className="font-display text-4xl">Who’s playing</h1>
        <p className="mt-2 text-sm text-mute">
          You play your paper cards. One to three opponents play only from lists you uploaded. The same list can sit in more than one seat.
        </p>
      </header>

      <SeatPicker
        label="Your paper deck"
        value={seats[0] ?? ""}
        decks={decks}
        onChange={(id) => setSeats((current) => current.map((seat, index) => (index === 0 ? id : seat)))}
      />

      <div>
        <p className="text-sm text-mute">Opponents</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {[1, 2, 3].map((count) => (
            <button
              key={count}
              type="button"
              className={`min-h-11 rounded-xl border ${opponents === count ? "border-brass bg-brass text-ink" : "border-line bg-panel"}`}
              onClick={() => setOpponents(count)}
            >
              {count}
            </button>
          ))}
        </div>
      </div>

      {Array.from({ length: opponents }, (_, index) => (
        <SeatPicker
          key={index}
          label={`Opponent ${index + 1}`}
          value={seats[index + 1] ?? ""}
          decks={decks}
          onChange={(id) =>
            setSeats((current) => current.map((seat, seatIndex) => (seatIndex === index + 1 ? id : seat)))
          }
        />
      ))}

      <button
        type="button"
        className={`min-h-11 rounded-xl border px-4 text-left ${youFirst ? "border-brass text-brass" : "border-line text-mute"}`}
        onClick={() => setYouFirst((value) => !value)}
      >
        {youFirst ? "You take the first turn" : "The first opponent takes the first turn"}
      </button>

      {error && <p className="text-sm text-blood">{error}</p>}
      <button
        type="button"
        disabled={!ready}
        className="min-h-11 rounded-xl bg-brass font-semibold text-ink disabled:opacity-40"
        onClick={() => {
          try {
            start(chosen.filter((id): id is string => Boolean(id)), youFirst);
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Could not start.");
          }
        }}
      >
        Deal the table
      </button>
    </main>
  );
}

function SeatPicker({
  label,
  value,
  decks,
  onChange,
}: {
  label: string;
  value: string;
  decks: SavedDeck[];
  onChange: (id: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-sm text-mute">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 min-h-11 w-full rounded-xl border border-line bg-ink px-3 text-parchment"
      >
        <option value="">Choose an uploaded deck</option>
        {decks.map((deck) => (
          <option key={deck.id} value={deck.id}>
            {deck.name} — {deck.commander}
          </option>
        ))}
      </select>
    </label>
  );
}
