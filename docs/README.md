# @gamepadly/sdk docs

Source of https://gamepadly.com/sdk, built with [Astro Starlight](https://starlight.astro.build). This folder is not part of the npm package.

```bash
pnpm install            # repo root first: the API reference type-checks ../src
pnpm --dir docs install
pnpm docs:dev           # http://127.0.0.1:4321/sdk
pnpm docs:build         # static site in docs/dist
```

- Pages live in `src/content/docs/` (Markdown / MDX). Chinese translations go in `src/content/docs/zh/` with the same file names; pages without a translation fall back to English.
- The API reference (`/api`) is generated from `../src` by `starlight-typedoc`. Document public APIs with TSDoc comments in the source, not here.
- `COMPATIBILITY.md` and `CHANGELOG.md` at the repo root become the Compatibility and Changelog pages at build time. Edit them there.
- `llms-full.txt` and `llms-small.txt` are generated from these pages by `starlight-llms-txt` (the curated `../llms.txt` stays canonical at `/sdk/llms.txt`).
- Internal links use the full path, e.g. `/sdk/guides/haptics`.
- `pnpm docs:check` (repo root, run in CI) type-checks every TypeScript / JavaScript code block in these pages, the
  root `README.md`, `llms.txt` and `examples/*.html` imports against `../src`, runs the blocks that import `vitest`,
  and checks that pinned CDN versions across docs and `examples/*.html` match `package.json`. `tsx` blocks compile with React's JSX runtime, and `three`, `phaser` and `react`
  resolve to the real packages (devDependencies), so the recipes are checked against those libraries' types. Mark a
  block that cannot compile on its own with `nocheck` after the language.

## Writing

- The first screen of a page says what the reader gets from it, with code that runs.
- Second person, short sentences. No stacked adjectives, no bold for emphasis, no "the only", "best" or "every
  browser".
- Numbers come from a source: bundle sizes from `scripts/measure-bundle-size.mjs` (`<BundleSize />`), platform
  support from `COMPATIBILITY.md`. Do not type them by hand.
- Say "controller" in prose and keep API names as they are. Explain L0, L1 and L2 in plain words the first time a
  page uses them.
- A platform that has not been tested on real hardware is "implemented, not yet verified".
- End a guide with links to the next step. Where the reader needs to feel something, link to the controller tester
  at https://gamepadly.com.
