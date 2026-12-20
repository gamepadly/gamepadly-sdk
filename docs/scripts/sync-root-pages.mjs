// Prepares generated docs inputs: turns the repo-root COMPATIBILITY.md and CHANGELOG.md into docs pages
// (so each fact has one source) and measures bundle sizes (measure-bundle-size.mjs).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoDir = path.resolve(here, '../..');
const outDir = path.resolve(here, '../src/content/docs');
const REPO = 'https://github.com/gamepadly/gamepadly-sdk';

/** Repo-relative links (./README.md, ./src/...) only work on GitHub, so point them there. */
function absolutizeRepoLinks(md) {
  return md.replace(/\]\(\.\/([^)#\s]+)(#[^)\s]*)?\)/g, (_, file, hash = '') => `](${REPO}/blob/main/${file}${hash})`);
}

async function syncRootDoc(file, slug, title, description) {
  const raw = await fs.readFile(path.join(repoDir, file), 'utf8');
  const body = absolutizeRepoLinks(raw.replace(/^# .*(?:\r?\n)+/, ''));
  const frontmatter = ['---', `title: ${title}`, `description: ${description}`, `editUrl: ${REPO}/edit/main/${file}`, '---', ''].join('\n');
  await fs.writeFile(path.join(outDir, `${slug}.md`), frontmatter + body, 'utf8');
}

await syncRootDoc(
  'COMPATIBILITY.md',
  'compatibility',
  'Compatibility',
  'Which browsers, operating systems, and controllers @gamepadly/sdk supports, and what has been verified on real hardware.'
);
await syncRootDoc(
  'CHANGELOG.md',
  'changelog',
  'Changelog',
  'Release notes, API changes, bug fixes, and migration notes for every version of @gamepadly/sdk, following Keep a Changelog.'
);
await import('./measure-bundle-size.mjs');
