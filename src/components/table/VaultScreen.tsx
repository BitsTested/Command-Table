import { useState } from "react";
import { Library, ScrollText, Trash2, Upload } from "lucide-react";
import { deckMeta, useTable } from "@/components/table/store";

const SAMPLE = `Commander: Your Commander Name

1 Sol Ring
1 Arcane Signet
1 Command Tower
38 Island
59 other cards`;

export function VaultScreen() {
  const decks = useTable((state) => state.decks);
  const importDeck = useTable((state) => state.importDeck);
  const removeDeck = useTable((state) => state.removeDeck);
  const setView = useTable((state) => state.setView);
  const [text, setText] = useState("");
  const [name, setName] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [removeError, setRemoveError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onImport() {
    setBusy(true);
    setError("");
    try {
      await importDeck(text, name, setStatus);
      setText("");
      setName("");
      setStatus("Saved on this device.");
    } catch (reason) {
      setStatus("");
      setError(reason instanceof Error ? reason.message : "Import failed.");
    } finally {
      setBusy(false);
    }
  }

  async function onRemove(id: string) {
    setRemoveError("");
    try {
      await removeDeck(id);
    } catch (reason) {
      setRemoveError(reason instanceof Error ? reason.message : "Could not delete this deck. Try again.");
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-6 px-4 py-6 lg:max-w-3xl">
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs tracking-widest text-brass uppercase">Paper vs the table</p>
          <h1 className="font-display text-4xl leading-none text-parchment">Command Table</h1>
        </div>
        <button type="button" className="min-h-11 rounded-xl border border-line px-3 text-sm text-mute" onClick={() => setView("notes")}>
          Codex notes
        </button>
      </header>

      <section className="rounded-2xl border border-line bg-panel p-4">
        <h2 className="font-display text-2xl">Upload every deck</h2>
        <p className="mt-2 text-sm leading-relaxed text-mute">
          Paste a decklist or drop a .txt file. Your seat plays the paper cards in your hands. Each computer
          opponent needs a list too. Nothing is stored on a server.
        </p>
        <label className="mt-4 block text-sm text-mute" htmlFor="deck-name">
          Deck name
        </label>
        <input
          id="deck-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Optional — defaults to the commander"
          className="mt-1 min-h-11 w-full rounded-xl border border-line bg-ink px-3 text-parchment outline-none"
        />
        <label className="mt-3 block text-sm text-mute" htmlFor="deck-list">
          Decklist
        </label>
        <textarea
          id="deck-list"
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder={SAMPLE}
          className="mt-1 h-40 w-full rounded-xl border border-line bg-ink p-3 text-sm text-parchment outline-none"
        />
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={busy || !text.trim()} className="min-h-11 rounded-xl bg-brass px-4 font-semibold text-ink disabled:opacity-40" onClick={() => void onImport()}>
            <Upload className="mr-2 inline size-4" aria-hidden />
            Save deck
          </button>
          <label className="min-h-11 cursor-pointer rounded-xl border border-line px-4 py-3 text-sm">
            Choose .txt
            <input
              type="file"
              accept=".txt,text/plain"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                void file.text().then((contents) => {
                  setText(contents);
                  if (!name) setName(file.name.replace(/\.txt$/i, ""));
                });
              }}
            />
          </label>
        </div>
        {status && <p className="mt-3 text-sm text-moss">{status}</p>}
        {error && <p className="mt-3 text-sm text-blood">{error}</p>}
      </section>

      <section className="flex flex-col gap-3">
        {removeError && <p role="alert" className="text-sm text-blood">{removeError}</p>}
        <div className="flex items-center justify-between">
          <h2 className="font-display text-2xl">On this device</h2>
          <button
            type="button"
            disabled={!decks.length}
            className="min-h-11 rounded-xl bg-brass px-4 font-semibold text-ink disabled:opacity-40"
            onClick={() => setView("setup")}
          >
            New game
          </button>
        </div>
        {!decks.length && (
          <div className="rounded-2xl border border-dashed border-line px-4 py-8 text-center">
            <Library className="mx-auto size-8 text-brass" aria-hidden />
            <p className="mt-3 text-sm text-mute">No decks yet. The table will not deal a deck you didn’t upload.</p>
          </div>
        )}
        {decks.map((deck) => (
          <article key={deck.id} className="rounded-2xl border border-line bg-panel-2 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl">{deck.name}</h3>
                <p className="text-sm text-brass">{deck.commander}</p>
                <p className="text-sm text-mute">{deckMeta(deck)}</p>
              </div>
              <button type="button" className="min-h-11 min-w-11 rounded-xl border border-line text-blood" onClick={() => void onRemove(deck.id)} aria-label={`Delete ${deck.name}`}>
                <Trash2 className="mx-auto size-4" />
              </button>
            </div>
            {deck.unknown.length > 0 && (
              <p className="mt-2 text-sm text-blood">Missing: {deck.unknown.slice(0, 4).join(", ")}</p>
            )}
            {deck.warnings.slice(0, 2).map((warning) => (
              <p key={warning} className="mt-1 text-sm text-mute">
                {warning}
              </p>
            ))}
          </article>
        ))}
      </section>

      <p className="flex items-start gap-2 text-sm text-mute">
        <ScrollText className="mt-0.5 size-4 shrink-0 text-brass" aria-hidden />
        Mark a commander with a Commander: line, *CMDR*, or a one-card sideboard. Card text is saved here after import so a dropped connection doesn’t wipe the list.
      </p>
    </main>
  );
}
