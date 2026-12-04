# @gamepadly/sdk docs

Source of https://gamepadly.com/docs, built with [Astro Starlight](https://starlight.astro.build). This folder is not part of the npm package.

```bash
pnpm install            # repo root first: the API reference type-checks ../src
pnpm --dir docs install
pnpm docs:dev           # http://localhost:4321/docs
pnpm docs:build         # static site in docs/dist
```

- Pages live in `src/content/docs/` (Markdown / MDX). Chinese translations go in `src/content/docs/zh/` with the same file names; pages without a translation fall back to English.
- The API reference (`/api`) is generated from `../src` by `starlight-typedoc`. Document public APIs with TSDoc comments in the source, not here.
- `COMPATIBILITY.md` and `CHANGELOG.md` at the repo root become the Compatibility and Changelog pages at build time. Edit them there.
- `llms-full.txt` and `llms-small.txt` are generated from these pages by `starlight-llms-txt`. On gamepadly.com, `/docs/llms.txt` is replaced by the repo-root [`llms.txt`](../llms.txt), the hand-written guide for coding agents.
- Single-file examples in `../examples/` are served at `/docs/examples/<name>` on gamepadly.com.
- Internal links use the full path, e.g. `/docs/guides/haptics`.
