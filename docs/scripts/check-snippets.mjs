// Type-checks every TypeScript / JavaScript code block in the docs, README.md and llms.txt against
// the SDK source, runs every block that imports from 'vitest' as a real test, and checks that pinned
// CDN URLs (including examples/*.html) and "current version" notes use the current package version.
//
//   node docs/scripts/check-snippets.mjs     (from the repo root: pnpm docs:check)
//
// Each block compiles as its own module; ```tsx blocks compile as .tsx with the React JSX runtime.
// Framework imports (three, phaser, react) resolve to the real packages in devDependencies.
// Snippets may use `hub`, `p1`, `actions`, `bridge` and a few DOM placeholders without declaring
// them (see GLOBALS). Skip a block that is intentionally incomplete with a `nocheck` fence meta:
// ```ts nocheck
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const work = path.join(repo, 'docs', '.snippets');
const version = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version;

const sources = ['README.md', 'llms.txt', 'COMPATIBILITY.md', 'CHANGELOG.md'].map((f) => path.join(repo, f));
// Pages generated at build time from the files above or from src/ (see docs/.gitignore).
const contentDir = path.join(repo, 'docs/src/content/docs');
const generated = new Set(['api', 'compatibility.md', 'changelog.md']);
const walk = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (dir === contentDir && generated.has(name)) continue;
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.mdx?$/.test(name)) sources.push(full);
  }
};
walk(contentDir);
const exampleDir = path.join(repo, 'examples');
const exampleFiles = fs.existsSync(exampleDir)
  ? fs.readdirSync(exampleDir).filter((f) => f.endsWith('.html')).sort().map((f) => path.join(exampleDir, f))
  : [];

// Placeholders snippets may reference without declaring them. A snippet's own declarations shadow these.
const GLOBALS = `
import type { GamepadlyHub, PlayerHandle, ActionTracker } from '@gamepadly/sdk';
import type { KeyMouseBridge } from '@gamepadly/sdk/bridge';
import type { LinkAudioEngine } from '@gamepadly/sdk/link';
declare global {
  const hub: GamepadlyHub;
  const p1: PlayerHandle;
  const p2: PlayerHandle;
  const actions: ActionTracker<string, string>;
  const bridge: KeyMouseBridge;
  const audio: LinkAudioEngine;
  const connectButton: HTMLButtonElement;
  const container: HTMLElement;
  const game: any;
  const player: any;
  const dt: number;
  const now: number;
  function draw(): void;
  function showError(...args: unknown[]): void;
}
export {};
`;

const problems = [];
const blocks = [];
const fence = /^```(tsx|ts|javascript|js|typescript)([^\r\n]*)\r?\n([\s\S]*?)^```/gm;
for (const file of sources) {
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(repo, file);
  for (const m of text.matchAll(/https:\/\/esm\.sh\/@gamepadly\/sdk@([\w.-]+)/g)) {
    if (m[1] !== version) {
      const line = text.slice(0, m.index).split('\n').length;
      problems.push(`${rel}:${line}  CDN URL pins @${m[1]}, package.json is ${version}`);
    }
  }
  for (const m of text.matchAll(/current version ([\w.-]+)\)/g)) {
    if (m[1] !== version) {
      const line = text.slice(0, m.index).split('\n').length;
      problems.push(`${rel}:${line}  says "current version ${m[1]}", package.json is ${version}`);
    }
  }
  for (const m of text.matchAll(fence)) {
    if (/\bnocheck\b/.test(m[2])) continue;
    const line = text.slice(0, m.index).split('\n').length + 1;
    const code = m[3].replace(/https:\/\/esm\.sh\/@gamepadly\/sdk@[\w.-]+\/browser/g, '@gamepadly/sdk/browser');
    blocks.push({ where: `${rel}:${line}`, code, tsx: m[1] === 'tsx' });
  }
}

for (const file of exampleFiles) {
  const text = fs.readFileSync(file, 'utf8');
  const rel = path.relative(repo, file);
  const cdnMatches = [...text.matchAll(/https:\/\/esm\.sh\/@gamepadly\/sdk@([\w.-]+)/g)];
  if (cdnMatches.length === 0) {
    problems.push(`${rel}:1  missing pinned https://esm.sh/@gamepadly/sdk@${version}/browser import`);
  }
  for (const m of cdnMatches) {
    if (m[1] !== version) {
      const line = text.slice(0, m.index).split('\n').length;
      problems.push(`${rel}:${line}  CDN URL pins @${m[1]}, package.json is ${version}`);
    }
  }
  for (const m of text.matchAll(/import\s*\{[\s\S]*?\}\s*from\s*['"]https:\/\/esm\.sh\/@gamepadly\/sdk@[\w.-]+\/browser['"]\s*;/g)) {
    const line = text.slice(0, m.index).split('\n').length;
    const code = m[0].replace(/https:\/\/esm\.sh\/@gamepadly\/sdk@[\w.-]+\/browser/g, '@gamepadly/sdk/browser');
    blocks.push({ where: `${rel}:${line}`, code, tsx: false });
  }
  // Ensure playground.html preset button values stay valid against TACTILE_PRESETS / TRIGGER_PRESETS.
  if (path.basename(file) === 'playground.html') {
    const collectBtnValues = (id) => {
      const m = text.match(new RegExp(`<div[^>]*id="${id}"[^>]*>([\\s\\S]*?)<\\/div>`));
      return m ? [...m[1].matchAll(/value="([^"]+)"/g)].map((x) => x[1]) : [];
    };
    const hapticVals = collectBtnValues('presets');
    const triggerVals = collectBtnValues('triggers');
    if (hapticVals.length && triggerVals.length) {
      blocks.push({
        where: `${rel}:1`,
        code: [
          `import type { TactilePresetId, TriggerPresetId } from '@gamepadly/sdk';`,
          `const _h: TactilePresetId[] = ${JSON.stringify(hapticVals)};`,
          `const _t: TriggerPresetId[] = ${JSON.stringify(triggerVals)};`,
          `void _h; void _t;`,
        ].join('\n'),
        tsx: false,
      });
    }
  }
}

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
fs.writeFileSync(path.join(work, 'globals.d.ts'), GLOBALS);
const where = {};
blocks.forEach((b, i) => {
  const name = `s${String(i + 1).padStart(3, '0')}.${b.tsx ? 'tsx' : 'ts'}`;
  where[name] = b.where;
  fs.writeFileSync(path.join(work, name), `${b.code}\nexport {};\n`);
});
fs.writeFileSync(
  path.join(work, 'tsconfig.json'),
  JSON.stringify(
    {
      compilerOptions: {
        target: 'ES2022',
        module: 'ESNext',
        moduleResolution: 'Bundler',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        types: ['@types/w3c-web-hid'],
        strict: true,
        noImplicitAny: false,
        noEmit: true,
        jsx: 'react-jsx',
        skipLibCheck: true,
        allowJs: true,
        paths: {
          '@gamepadly/sdk': [path.join(repo, 'src/index.ts')],
          '@gamepadly/sdk/browser': [path.join(repo, 'src/browser.ts')],
          '@gamepadly/sdk/*': [path.join(repo, 'src/*/index.ts')],
        },
      },
      include: ['*.ts', '*.tsx'],
    },
    null,
    2
  )
);

const require = createRequire(path.join(repo, 'package.json'));
const tsc = require.resolve('typescript/bin/tsc');
const run = spawnSync(process.execPath, [tsc, '-p', work, '--pretty', 'false'], { encoding: 'utf8' });
// Names the SDK exports at runtime: using one without importing it is an error; any other unknown
// name is the reader's own code (a button, a sprite, a score variable) and is fine.
const sdkExports = new Set();
const collect = (dir) => {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) collect(full);
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) {
      for (const m of fs.readFileSync(full, 'utf8').matchAll(/export (?:async )?(?:function|const|class|let) (\w+)/g)) sdkExports.add(m[1]);
    }
  }
};
collect(path.join(repo, 'src'));
const ignored = (msg) => {
  // Relative imports (./my-game) point at the reader's own files.
  if (/TS2307: Cannot find module '\.{1,2}\//.test(msg)) return true;
  const missing = msg.match(/TS(?:2304|2552): Cannot find name '(\w+)'/);
  return Boolean(missing && !sdkExports.has(missing[1]));
};
for (const line of run.stdout.split(/\r?\n/)) {
  if (!/error TS\d+/.test(line)) continue;
  const m = line.match(/(?:^|[\\/])(s\d{3}\.tsx?)\((\d+),\d+\): (error .*)$/);
  if (m && ignored(m[3])) continue;
  if (!m) {
    problems.push(line.trim()); // a config or setup error: never let it pass silently
    continue;
  }
  const [file, row] = where[m[1]].split(':');
  problems.push(`${file}:${Number(row) + Number(m[2]) - 1}  ${m[3]}`);
}
// tsc failed without reporting a single TS error (crash, bad install): fail loudly.
if (run.status !== 0 && !/error TS\d+/.test(run.stdout)) problems.push(run.stderr.trim() || run.stdout.trim() || 'tsc failed');

// Blocks that import from 'vitest' are complete tests: run them against src/ in plain Node.
// Tests that import the reader's own files (./my-game) are only type-checked.
const tests = blocks.filter((b) => /from ['"]vitest['"]/.test(b.code) && !/from ['"]\.{1,2}\//.test(b.code));
if (tests.length) {
  const testDir = path.join(work, 'tests');
  fs.mkdirSync(testDir);
  const testWhere = {};
  tests.forEach((b, i) => {
    const name = `t${String(i + 1).padStart(3, '0')}.test.ts`;
    testWhere[name] = b.where;
    fs.writeFileSync(path.join(testDir, name), b.code);
  });
  const toUrl = (p) => p.replaceAll('\\', '/');
  fs.writeFileSync(
    path.join(testDir, 'vitest.config.mjs'),
    `export default {
  resolve: { alias: [
    { find: /^@gamepadly\\/sdk\\/browser$/, replacement: '${toUrl(path.join(repo, 'src/browser.ts'))}' },
    { find: /^@gamepadly\\/sdk\\/(.*)$/, replacement: '${toUrl(path.join(repo, 'src'))}/$1/index.ts' },
    { find: /^@gamepadly\\/sdk$/, replacement: '${toUrl(path.join(repo, 'src/index.ts'))}' },
  ] },
  test: { include: ['*.test.ts'], environment: 'node' },
};
`
  );
  const vitest = require.resolve('vitest/vitest.mjs');
  const res = spawnSync(process.execPath, [vitest, 'run', '--root', testDir, '--reporter', 'json'], { encoding: 'utf8' });
  let report;
  try {
    report = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
  } catch {
    problems.push(`vitest did not run: ${(res.stderr || res.stdout).trim().slice(0, 500)}`);
  }
  for (const file of report?.testResults ?? []) {
    const where = testWhere[path.basename(file.name)];
    if (file.status !== 'passed') {
      const failed = file.assertionResults.filter((a) => a.status !== 'passed');
      const detail = failed.length
        ? failed.map((a) => `"${a.title}": ${(a.failureMessages[0] ?? '').split('\n')[0]}`).join('; ')
        : file.message;
      problems.push(`${where}  test failed: ${detail}`);
    }
  }
  if (report && report.numTotalTests === 0) problems.push('vitest found no tests in docs test blocks');
}

fs.rmSync(work, { recursive: true, force: true });
if (problems.length) {
  console.error(`✖ ${problems.length} problem(s) in docs code blocks:\n${problems.map((p) => `  ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(`✔ ${blocks.length} docs/example code blocks type-check against src/, ${tests.length} of them pass as tests (${exampleFiles.length} HTML examples, CDN version ${version})`);
