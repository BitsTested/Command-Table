# Command Table — Codex handoff

Start each manager or worker session with the [development roadmap](docs/roadmap/Command_Table_Roadmap.docx) on main for the active assignment, PR, and handoff.

Local Commander table. The human plays paper cards and logs what hit the table. One to three computer seats play only decks the user uploaded. There is no account system and no database. Decks live in IndexedDB on the device. Each local player has a separate deck vault and one autosaved game. Player 1 retains the original `command-table-active` key and IndexedDB name; other profiles use namespaced storage. Profiles are local device labels, not authenticated accounts.

Do not add sample decks. An empty vault is correct.

## Where the rules live

React stays in `src/components/table`. The game is plain data in `src/game` so it can be unit-tested without a browser.

| File | Job |
| --- | --- |
| `src/game/types.ts` | Serializable state. Version field is `1`. |
| `src/game/parseDeck.ts` | MTGO, Arena, Moxfield, `Commander:` lines, `*CMDR*`. |
| `src/game/scryfall.ts` | Collection lookup, then fuzzy. Browser-only. |
| `src/game/vault.ts` | IndexedDB decks and optional image blobs. |
| `src/game/mana.ts` | Cost parsing and payment search. |
| `src/game/effects.ts` | Oracle sentence → `EffectData`. |
| `src/game/combat.ts` | Block legality and one damage step. |
| `src/game/ai.ts` | `chooseMain`, attacks, blocks, counters. |
| `src/game/engine.ts` | `createGame`, `apply`, `autoBeat`. |
| `src/components/table` | Felt-table UI. Paper seat does not pay mana. |

Tests:

```sh
node --experimental-strip-types --test src/game/rules.test.ts
```

Dev server is `npm run dev` (do not call Vite directly).

## Add a card effect

1. Return a new `EffectData` from `matchSentence` in `src/game/effects.ts`.
2. Handle that `kind` in `applyEffect` in `src/game/engine.ts`.
3. If the AI should value it, adjust `scoreCard` in `src/game/ai.ts`.
4. Add a fixture in `src/game/rules.test.ts`.

Keep effects as data. Do not put functions on `GameState` or it will stop round-tripping through `localStorage`.

## Intentional simplifications

- Priority is one pass around the table, not a full hold-priority loop. The human can always answer with paper buttons: Counter, Remove, Bounce.
- The human’s mana is not enforced. AI payment is strict, including commander tax.
- Permanents only use enters-the-battlefield sentences. Other triggers are ignored. Instants and sorceries use every sentence the matcher understands. Unknown spell text is logged as “Resolve on paper.”
- No layers, replacement effects, equipment, auras, or planeswalker loyalty abilities.
- Static anthems are not applied. `+N/+N` from a resolved spell lasts until cleanup. `+1/+1` counters stick.
- Lands enter tapped when the oracle says so without an “unless.” Shocklands pay 2 life if the AI is above 8.
- Combat damage is assigned in one beat, including a first-strike step when someone has first or double strike. Players cannot cast between those steps yet.
- AI attacks one opponent per combat. Menace, flying, reach, trample, deathtouch, lifelink, vigilance, haste, infect, and toxic are modeled. Hexproof and shroud stop the AI from targeting, not the human.
- Commanders go to the command zone instead of the graveyard or exile.
- X is paid as 0.

## Suggested next work

- Triggered abilities, especially upkeep and attack triggers.
- Planeswalker loyalty activations.
- Equipment and auras.
- AI instant-speed removal, not just counters.
- Split attacks and multi-block ordering.
- A real mana check toggle for players who want the app to police their paper lands.

## Paste this into Codex

```text
Continue Command Table, a local Commander app. Read CODEX.md before editing.
The human plays paper cards. Do not enforce their mana.
Computer seats only play decks the user uploaded. Do not ship sample decks.
No accounts and no database.
Rules live in src/game and must stay React-free.
To add a card effect: match the sentence in src/game/effects.ts, handle the kind in applyEffect in src/game/engine.ts, and score it in src/game/ai.ts.
Run: node --experimental-strip-types --test src/game/rules.test.ts
```

## Offline and profiles (November 2026)

Production builds generate `/sw.js` using `scripts/build-offline.mjs`. After the first successful online load and the “App ready offline” status, the root page and app assets can reopen without the app server. Saved decks and games remain local. New deck imports require Scryfall access; uncached card art falls back to text. Updates activate after all existing app tabs close. Development mode does not install the worker.

Profiles separate local saves; they do not provide passwords, cloud backup, or cross-device synchronization. Clearing site storage removes saves. Each tab pins its profile until reload so another tab cannot redirect its writes. Starting another game asks before replacing the current profile’s saved game.

Validation: `npm run test:game` (11 tests), `npm run typecheck`, and production build passed. Browser checks covered creating/reloading profiles and reopening the production app with its server stopped. Full airplane-mode voice recognition and exhaustive card-rule coverage have not been tested.

## Voice command review

`src/game/voice.ts` interprets a single transcript locally using available human cards and turn context. `VoicePanel.tsx` offers browser SpeechRecognition (including webkit prefix), editable text, fuzzy card-name suggestions and explicit review. This is deterministic matching, not an LLM. Supported commands: play/cast a named card; combat; end turn; pass priority; gain/lose life; open attacker/blocker selection. Spell targets and combat assignments still use existing UI. Nothing is applied on speech recognition alone.

Opening any table sheet pauses automatic beats. Voice review pins the exact game object and refuses confirmation if state changed. The native dialog traps keyboard focus and stops recognition on close. Recognition is user initiated, en-US, one utterance; browser service may transmit audio and need internet. Typed commands and matching run locally. No offline speech model is included.

Validation: 16 game/profile/cache/voice tests, typecheck and production build pass. Browser verified “cast soul ring” → Sol Ring review → cast, life confirmation and persistence on reload, production rendering and typed interpretation after stopping the app server. Microphone start/stop UI checked; real spoken audio accuracy, Android-specific recognition and airplane-mode dictation remain unverified. No fixture decks ship in source.

The GitHub source update does not automatically update the original Grok deployment.

## Original offline audio

`src/audio/score.ts` synthesizes an original eight-bar D-Dorian loop at 74 BPM: lute-like harmonic plucks, flute, bass, and soft percussion with circular room echoes. No samples, remote audio, or AI service. `player.ts` renders a looping Web Audio buffer at 22.05 kHz, with separate music/effects buses, low-pass music, compression, ramped gains and short oscillator chimes.

`AudioBar` starts only after Enable audio is clicked. Per-profile music/effect volume and mute persist locally. Tab hiding suspends playback. VoicePanel signals microphone listening so music ducks and effects mute during recognition. Store transitions drive card/turn/life/win/error cues without changing game state. AudioContext closes on unmount.

Validation: 18 tests pass, including finite stereo waveform, nonzero signal, headroom and loop-seam continuity; typecheck and production build pass. Browser checks cover audio-context startup, test-chime action, mute and saved slider/mute values across reload. Physical speaker output and Android-specific audio behavior are not verified.

## Save reliability and browser regressions (November 15, 2026)

Vault operations now wait for IndexedDB transaction completion, rather than request success. A late abort rejects without updating the displayed deck list. Connections close after both asynchronous failures and synchronous structured-clone errors. Failed deletions display an error beside the vault. Storage names, player keys, database version, and game-save format are unchanged.

Repeatable browser checks use fresh Playwright contexts and card-free test records; no decks are bundled or added to an existing device:

- With `npm run dev` running, run `npm run test:vault:browser`. It verifies committed writes, late aborts for saves/deletes/images, clone-error cleanup, deletion error feedback, and a tab keeping its original player after another tab switches players.
- After `npm run build` and `npm run preview:restart`, run `npm run test:offline:browser`. It verifies a cold page launch with the browser offline, separate games, confirmation before typed commands apply, saved life changes after reload, audio preferences, and Player 1's original vault name.
- Both commands accept an optional loopback URL after `--`. Install the matching Chromium with `npx playwright install chromium` if needed.
- For `scripts/browser-smoke.mjs`, set `BROWSER_SMOKE_READY_SELECTOR='section[aria-label="Player profile"]'` to wait for hydration before screenshots. Production and dev intentionally show different offline-status text. Branding checks now resolve this checkout rather than assuming it lives directly at `/workspace`.

Validation: `npm test` (203 script tests plus 59 helper tests), `npm run test:game` (21 tests), typecheck, and production build pass. Dev and production render on desktop and mobile without overflow or console errors. Offline-worker regressions cover waiting updates, failed updates retaining the old cache, and detection of an evicted asset. The generic PWA template tests now use an isolated filesystem fixture so app-specific branding cannot change their expected output.

Hosting is separate from GitHub. Keep the existing app origin where possible to retain access to users' existing browser saves; switching domains does not move local storage.

## Independent branding and runtime (November 16, 2026)

The owner requested removal of Grok branding and integrations. `AGENTS.md` now contains the project's own operating instructions. Do not restore the old template's branding requirements.

Removed the remote branding/Remix script injector, preview postMessage control bridge, preview sign-in endpoint, branded install tutorial/assets, and their obsolete template tests. The document shell now owns Command Table's metadata. `/manifest.webmanifest` and `/icons/` use the existing Command Table favicon design. The manifest keeps `id`, `start_url`, and `scope` at `/` so installed copies retain their app identity. Old `/__grok/manifest.webmanifest`, `/__grok/manifest.json`, and icon paths are static compatibility assets containing only Command Table branding; they make no external calls.

All player keys, database versions, game formats, and service-worker activation behavior are unchanged. Existing offline tabs receive the new build after all app tabs close and the new worker activates. No sample decks were added. Unused auth/app-data helpers and historical `.grok` reference files remain in source, but are not mounted as app integrations. The local auth-disabled app-env configuration remains in place.

Run `npm run test:independence:browser` against dev, or append `-- http://127.0.0.1:8081/` for production. It verifies local executable scripts, absence of Grok/xAI requests and compiled branding/bridge code, app-owned metadata/icons, legacy manifest compatibility, removal of the old sign-in endpoint, and normal app rendering at the old install-tutorial query.

Validation: `npm test` (151 script tests and 59 helper tests), `npm run test:game` (21 tests), typecheck, production build, vault browser checks, independence checks, and production offline browser checks. The hosted copy still requires deployment. Changing source does not revoke any GitHub App, collaborator, or hosting-account permissions; those are managed in the respective service settings.

## Offline device packages and controllers

Use `npm run build:device` for the standalone shared game. See [device packaging and acceptance](packaging/README.md) for the Android/Quest APK, Windows x64 launcher, controller mappings, signing, and browser regression entry points. The Android/Quest app serves bundled assets from a local HTTPS WebView origin. The Windows launcher uses a fixed loopback origin so saves persist between runs. Both keep the regular platform's game engine, device-local vaults, and online first-time deck lookup.
