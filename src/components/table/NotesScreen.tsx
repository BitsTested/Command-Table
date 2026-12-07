import { useState } from "react";
import { useTable } from "@/components/table/store";

const PROMPT = `Continue Command Table, a local Commander app. Read CODEX.md before editing.

Product rules:
- The human plays paper cards. Do not enforce their mana.
- Computer seats only play decks the user uploaded. Do not ship sample decks.
- No accounts and no database. Decks stay in IndexedDB.

Rules live in src/game and must stay React-free.
To add a card effect: match the sentence in src/game/effects.ts, handle the kind in applyEffect in src/game/engine.ts, and score it in src/game/ai.ts.
Run: node --experimental-strip-types --test src/game/rules.test.ts

Next useful work: triggered abilities, planeswalker loyalty, equipment, and instant-speed tricks for the AI.`;

export function NotesScreen() {
  const setView = useTable((state) => state.setView);
  const [copied, setCopied] = useState(false);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col gap-4 px-4 py-6">
      <button type="button" className="self-start text-sm text-brass" data-pad-back onClick={() => setView("vault")}>
        Back
      </button>
      <h1 className="font-display text-4xl">Hand this to Codex</h1>
      <p className="text-sm leading-relaxed text-mute">
        GitHub can’t be connected from this chat. If you export the project, point Codex at CODEX.md. You can also paste the note below into a fresh Codex thread after the files are in a repo.
      </p>
      <pre className="overflow-x-auto rounded-2xl border border-line bg-ink p-4 text-xs leading-relaxed text-parchment whitespace-pre-wrap">
        {PROMPT}
      </pre>
      <button
        type="button"
        className="min-h-11 rounded-xl bg-brass font-semibold text-ink"
        onClick={() => {
          void navigator.clipboard.writeText(PROMPT).then(() => setCopied(true));
        }}
      >
        {copied ? "Copied" : "Copy Codex prompt"}
      </button>
    </main>
  );
}
