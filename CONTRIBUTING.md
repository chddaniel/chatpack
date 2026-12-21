# Contributing to Chatpack

Thanks for your interest in contributing! This document covers everything you
need to get productive in the repo.

**Have a question rather than a bug or PR?** Ask in
[Discord](https://discord.gg/gY3GCTRv5Y) for a quick answer, or start a thread in
[GitHub Discussions](https://github.com/chddaniel/chatpack/discussions) so future
users searching the same question find the answer too.

## Repo layout

```
chatpack/
├── apps/
│   └── docs/              # The documentation site (Fumadocs / Next.js)
├── docs/                  # Project docs: vision, MVP scope, architecture, ADRs
│   └── decisions/         # Short ADRs - one file per non-obvious decision
├── packages/
│   ├── core/              # @chatpack/core - the chat engine + HTTP handler
│   ├── adapter-drizzle/   # @chatpack/adapter-drizzle - Drizzle/Postgres storage
│   ├── adapter-prisma/    # @chatpack/adapter-prisma - Prisma 7/Postgres storage
│   ├── adapter-mysql/     # @chatpack/adapter-mysql - server-side MySQL 8 storage
│   ├── adapter-memory/    # @chatpack/adapter-memory - in-memory storage
│   ├── adapter-supabase/  # @chatpack/adapter-supabase - server-side Supabase storage
│   ├── transport-redis/   # @chatpack/transport-redis - multi-node SSE fan-out
│   ├── next/              # @chatpack/next - Next.js App Router integration
│   ├── cli/               # @chatpack/cli - the `init` setup CLI
│   └── client/            # @chatpack/client - REST, SSE, React, and plugins
├── examples/
│   ├── messenger/         # Complete vanilla HTML+JS messenger + tutorial
│   ├── next-backend/      # The quickstart as a runnable Next.js app
│   └── node-server/       # Curl-able demo server (plain Node)
└── .github/workflows/     # CI
```

This is a **pnpm workspace** monorepo orchestrated with **Turborepo**.

## Prerequisites

- Node.js >= 18 (Prisma adapter work requires Node.js >= 20.19)
- [pnpm](https://pnpm.io) >= 9

## Getting started

```sh
git clone https://github.com/chddaniel/chatpack.git
cd chatpack
pnpm install
pnpm build
pnpm test
```

## Common commands

| Command          | What it does                                |
| ---------------- | ------------------------------------------- |
| `pnpm build`     | Build all packages (tsup, ESM + CJS + d.ts) |
| `pnpm test`      | Run all tests (Vitest)                      |
| `pnpm typecheck` | Typecheck all packages                      |
| `pnpm lint`      | Lint all packages (ESLint)                  |
| `pnpm format`    | Format with Prettier                        |

To scope a command to one package:

```sh
pnpm --filter @chatpack/core test
```

Starter-template changes also need a generated-app check. This builds and packs
the local Chatpack packages, runs the packed CLI in a temporary repository,
installs the generated app, then runs migration generation, typecheck, lint,
production build, database migration, setup check, and HTTP smoke tests:

```sh
pnpm --filter @chatpack/cli test:generated-starter \
  --framework next \
  --auth-provider better-auth \
  --package-manager pnpm
```

Set `STARTER_DATABASE_URL` to a disposable local Postgres database. The command
starts the generated WebSocket proxy automatically. CI runs all three Next.js
auth providers plus Hono and Express, with npm, pnpm, Yarn, and Bun represented
across the matrix.

## Architecture in 30 seconds

Three interfaces carry the whole design (see [docs/MVP.md](./docs/MVP.md) §6):

- **`StorageAdapter`** - durable reads/writes (conversations, messages,
  read-state). Core depends on the interface, never on a specific database.
- **`Transport`** - publish/subscribe of live message events to connected SSE
  clients. The engine publishes only _after_ the storage write succeeds
  (durable-first); v0 ships a single-node in-process transport, and the SSE
  endpoint recovers missed messages on reconnect from storage via
  `Last-Event-ID` (see [ADR 0006](./docs/decisions/0006-sse-gap-fill.md)).
- **`PresenceStore`** - expiring SSE connection leases and global online/offline
  transitions. The default is process-local; multi-node deployments can use
  `redisPresenceStore()` with the Redis transport (see ADR 0025).

The core engine (`@chatpack/core`) contains all domain logic: 1:1
conversations, permission checks, validation. Adapters contain **no** domain
logic - they only persist and retrieve.

### Writing a storage adapter

Implement the `StorageAdapter` interface exported from `@chatpack/core`. The
in-memory adapter ([packages/adapter-memory](./packages/adapter-memory)) is the
reference implementation and the easiest place to start reading; the Drizzle
adapter ([packages/adapter-drizzle](./packages/adapter-drizzle)) shows what the
contract looks like on a real database (atomic `seq` assignment, idempotent
pair-key creation - see [ADR 0007](./docs/decisions/0007-postgres-adapter.md)).

**Don't design a schema from scratch:** `@chatpack/adapter-drizzle` exports
the official data model as `migrationSql` (plain idempotent Postgres DDL - no
Drizzle required to execute it) and `chatpackSchema` (Drizzle table objects).
The complete adapter-author guide - database-agnostic invariants, the
reference schema, a skeleton, pitfalls, and a verification checklist - lives
in Part 2 of [`llms.txt`](./llms.txt) at the repo root (written to be equally
usable by humans and AI coding agents; Part 1 is the integration guide, and
the whole file ships inside each published npm package).

Rules of thumb:

- Adapters never enforce permissions - core does that before calling you.
- `getOrCreateDirectConversation` must be idempotent per user pair (core hands
  you a deterministic `pairKey`) - including under concurrency.
- `addMessage` must assign a strictly increasing per-conversation `seq` -
  including under concurrency.
- Message listing is **newest-first** with cursor pagination. Cursors are
  opaque strings the adapter defines; core round-trips them verbatim, so any
  URL-safe encoding works.
- Date fields are real `Date` instances in and out - never ISO strings
  (drivers and HTTP database clients often return strings; convert at the
  adapter boundary).
- The adapter generates conversation and message ids (any unique string).
- `countUnread` is exact and batched: per conversation, messages with `seq`
  greater than the viewer's read seq (`null` = 0), excluding the viewer's
  own messages; tombstones count. One query per page, never one per id.
- Optional `searchMessages` returns non-tombstone messages from the requesting
  user's participant conversations in canonical case-insensitive ranked order.
  Use the search helpers exported by `@chatpack/core` for matching and scoring.
  Core applies `canRead` to the participant-scoped results. Non-participant
  search is not supported yet. Adapters without this capability return
  `SEARCH_UNSUPPORTED` from search requests.

## Code style

- Strict TypeScript. No `any` in the public API.
- **No default exports** in public APIs (enforced by ESLint).
- Every exported symbol gets a TSDoc comment - docs are generated from source.
- Prettier formats everything; CI checks it.

## Documentation

Docs are a first-class deliverable:

- Public-API changes must update TSDoc and, if user-facing, the README and
  the docs site (`apps/docs/content/docs/` - MDX pages).
- Non-obvious design decisions get a short ADR in `docs/decisions/`
  (copy the format of an existing one).
- Preview the docs site locally: `pnpm --filter @chatpack/docs dev`
  (serves on http://localhost:3333).

## Tests

- Vitest everywhere.
- Core is tested against the in-memory adapter - fast and deterministic.
- The Drizzle adapter is tested against **real Postgres via PGlite** (Postgres
  in WASM) - `pnpm test` needs no Docker or database setup.
- New features need tests; bug fixes need a regression test.

## Submitting changes

1. Fork and create a topic branch.
2. Make your change (+ tests + docs).
3. Add a changeset if you touched a published package: `pnpm changeset`.
4. Open a PR. CI runs typecheck, lint, tests, and build.

## Releases

We use [Changesets](https://github.com/changesets/changesets). Everything is
`0.x` until the public API stabilizes.

Publish from the repo root with `pnpm release` (build, then `changeset publish`).
Never run `npm publish` inside a package folder: npm ships `workspace:^`
dependency ranges verbatim and the package cannot be installed. Every package
with workspace dependencies has a `prepublishOnly` guard
(`scripts/check-publish-manifest.mjs`) that refuses a publish not run by pnpm.

## Code of conduct

Be kind. See [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
