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
