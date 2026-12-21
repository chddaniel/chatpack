---
"@chatpack/adapter-sqlite": patch
"@chatpack/adapter-turso": patch
"@chatpack/adapter-supabase": patch
---

Publish these adapters with a real `@chatpack/core` range. Their 0.1.0 tarballs on npm were published without pnpm's workspace rewrite (the dependency reads `workspace:^`), so npm `latest` stayed on 0.0.0, which is built for core 0.13 and fails to type-check against core 0.14. This release carries message threads and type-checks and runs against the current core. A `prepublishOnly` guard now refuses any publish not run by pnpm.
