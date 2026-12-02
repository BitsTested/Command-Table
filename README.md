# Command Table

Hybrid Commander app: play physical Magic cards against computer opponents using uploaded decks.

## Features
- Full 4-player pod support (you + up to 3 AI opponents)
- Scryfall card lookup with fuzzy matching and high-quality proxy images
- Offline-first: PWA with service worker, IndexedDB deck + image cache
- Accessible UI: keyboard focus, ARIA labels, high-contrast text fallbacks
- Paper hybrid: your seat uses physical cards; AI seats play from digital lists

## Card recognition & proxies
Uses the Scryfall API (`api.scryfall.com`) for exact and fuzzy name matching. Prefers large/png images for clean proxies. Images are cached locally so the table works offline after the first online import.

## Offline
Install as a PWA. Saved decks, game state, and cached card art remain available without a connection. New deck imports require internet the first time.

## Development
See AGENTS.md for the full App Builder workspace contract.