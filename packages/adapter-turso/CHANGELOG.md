# @chatpack/adapter-turso

## 0.2.0

### Minor Changes

- 37946db: Allow one thread reply to appear in the main conversation and add a permission-scoped message lookup. The Chatpack app now has a thread inbox, follow and unread state, reply links, and optional email and browser push alerts.

### Patch Changes

- afb26c0: Publish these adapters with a real `@chatpack/core` range. Their 0.1.0 tarballs on npm were published without pnpm's workspace rewrite (the dependency reads `workspace:^`), so npm `latest` stayed on 0.0.0, which is built for core 0.13 and fails to type-check against core 0.14. This release carries message threads and type-checks and runs against the current core. A `prepublishOnly` guard now refuses any publish not run by pnpm.
- Updated dependencies [37946db]
  - @chatpack/core@0.15.0

## 0.1.0

### Minor Changes

- 31fc33f: Add opt-in message threads with reply pages, counts, storage migrations, client hooks, and realtime cache updates.
- 6175f96: Add the first-party Drizzle ORM Turso/libSQL storage adapter with migrations and contract-focused integration tests.

### Patch Changes

- Updated dependencies [31fc33f]
  - @chatpack/core@0.14.0
