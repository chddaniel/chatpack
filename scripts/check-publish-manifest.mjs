#!/usr/bin/env node
// prepublishOnly guard for every package with workspace dependencies.
//
// `pnpm publish` (and so `changeset publish`) rewrites `workspace:^` to a real
// semver range in the published manifest. `npm publish` does not: it ships the
// literal `workspace:^`, which no consumer can install. That is how
// @chatpack/adapter-sqlite, adapter-turso and adapter-supabase 0.1.0 reached
// npm broken. Refuse any publish that is not run by pnpm.
import { readFileSync } from "node:fs";

const manifest = JSON.parse(readFileSync("package.json", "utf8"));
const fields = ["dependencies", "peerDependencies", "optionalDependencies"];
const workspaceRanges = fields.flatMap((field) =>
  Object.entries(manifest[field] ?? {})
    .filter(([, range]) => String(range).startsWith("workspace:"))
    .map(([name, range]) => `${field}.${name} = ${range}`),
);

const agent = process.env.npm_config_user_agent ?? "";
if (workspaceRanges.length > 0 && !agent.startsWith("pnpm/")) {
  console.error(
    [
      `Refusing to publish ${manifest.name}: it has workspace dependencies`,
      ...workspaceRanges.map((entry) => `  ${entry}`),
      `and this publish is not run by pnpm (user agent: "${agent || "unknown"}").`,
      "Only pnpm rewrites workspace: ranges to real versions. From the repo root run",
      "`pnpm release` (or `pnpm changeset publish`), never `npm publish` in a package folder.",
    ].join("\n"),
  );
  process.exit(1);
}
