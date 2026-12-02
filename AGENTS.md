# Command Table

Read `CODEX.md` before editing. This is the user's independent physical-card
Commander app. The user requested removal of Grok branding and integrations.
Do not restore remote branding scripts, preview control bridges, platform
authentication endpoints, or Grok-branded install screens.

- Preserve each device's separate player vaults, saved games, and audio settings.
- Keep Player 1's legacy storage keys and database name; other players use the
  existing namespaced keys. Never clear or migrate data without a concrete need.
- Preserve offline play and the service worker update policy: a waiting update
  activates after existing app tabs close.
- No sample decks, accounts, database, or enforced mana for the paper player.
- Game logic stays serializable and React-free in `src/game`; UI lives in
  `src/components/table`. Match the existing visual design.
- The app owns its manifest, icons, and share metadata. Legacy manifest URLs
  may serve static compatibility aliases for existing installed copies.
- Use `npm run dev`; keep preview ports 8080 (development) and 8081 (built QA).
  `/workspace/startup.sh` should start the current checkout and remain idempotent.
- Before pushing, run the unit suites, typecheck, production build, vault browser
  regression, and production offline regression. Verify desktop/mobile rendering
  and no unexpected third-party requests. Inspect screenshots after UI changes.
- Keep `CODEX.md` current. Repository changes do not deploy a hosted copy or
  revoke external GitHub/hosting permissions.

The `.grok/skills` and `.grok/references` directories are historical template
reference material, not the project's operating instructions. Local app-env
configuration currently remains in `.grok/app-env.json` with auth disabled.
