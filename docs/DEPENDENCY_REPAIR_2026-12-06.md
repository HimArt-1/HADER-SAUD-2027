# Dependency and lint repair — 2026-12-06

Repository: `HimArt-1/HADER-SAUD-2027`.
Baseline: `4e11eafcba281bf1cdfde4972efabdebe59f8fa0`.

## Findings and changes

- Fresh `npm audit` reported **43** advisories (4 critical, 12 high, 26 moderate,
  1 low), superseding the earlier report of 19. The repaired lockfile reports
  **zero advisories**, including development dependencies; audit checks remain enabled.
- ESLint rejected `@ts-ignore` in the WhatsApp event-stream proxy. Adding
  `DOM.AsyncIterable` supplies the real ReadableStream async-iterator definition,
  allowing removal of that suppression without altering proxy behavior.
- Compatible dependency updates preserve React 18 and Vite 7. Vitest moves to
  4.1.12, eliminating the affected older mocker/tinypool chain.
- Scoped version overrides update desktop ASAR/universal/tar and modern
  glob/minimatch/brace-expansion paths. Legacy callable minimatch remains on its
  compatible major. We did not apply npm's suggested forced downgrades of
  electron-builder or vite-plugin-pwa.
- The unsupported `temp -> rimraf 2 -> glob 7` chain is replaced with a small
  private adapter using Node's built-in literal-path cleanup. Its scope, supported
  signatures and removal criteria are documented in
  [`vendor/temp-cleanup/README.md`](../vendor/temp-cleanup/README.md).
- The storage-quota regression test now spies on the actual method owner in
  either jsdom Storage or the memory fallback. This preserves its rejection and
  empty-queue assertions across Node versions.
- CI now runs dependency compatibility checks for ASAR, Windows installer temp
  cleanup, tar archives and Workbox exclusion rules. The WhatsApp proxy test also
  verifies byte-for-byte forwarding of streamed SSE events.

## Verification

- Clean lockfile install using Node 22.23.5; postinstall succeeded.
- `npm audit`: 0 vulnerabilities. `npm ls --all`: valid dependency tree.
- `npm run lint` and `npm run typecheck`: passed.
- `npm run test:run`: **737 tests / 106 files passed** on Node 22; the full suite
  also passed on Node 26 before the storage-mock portability correction, and the
  corrected storage tests were checked on both versions.
- `npm run test:dependencies`: **5 integration checks passed**.
- `npm run test:postgres -- --pg-bin /opt/homebrew/opt/postgresql@16/bin`:
  **9 scenarios passed** in a disposable local database; no production database
  access or migration was needed.
- Web and PWA builds passed; PWA generated 97 precache entries and its service
  worker. Existing chunk-size and static-brand-asset build warnings remain.

- Unsigned macOS universal directory build passed on Node 22; the resulting
  application contains both x86_64 and arm64 executables. Signing, notarization
  and publishing were explicitly disabled for this local compatibility check.

The audit is a point-in-time dependency check, not a guarantee against future
advisories. No signed desktop installer is published as part of this repair.
