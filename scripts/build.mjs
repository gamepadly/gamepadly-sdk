import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(root, 'dist');

async function collectTsEntries(dir) {
  const entries = [];
  for (const item of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      if (item.name === '__tests__') continue;
      entries.push(...(await collectTsEntries(full)));
    } else if (item.name.endsWith('.ts') && !item.name.endsWith('.test.ts') && item.name !== 'browser.ts') {
      entries.push(full);
    }
  }
  return entries;
}

await fs.rm(distDir, { recursive: true, force: true });

// 1. Preserve-modules ESM build (optimal file-level tree-shaking & lazy chunk splitting for Vite/Rollup/Webpack)
const srcEntries = await collectTsEntries(path.join(root, 'src'));
await esbuild.build({
  absWorkingDir: root,
  entryPoints: srcEntries,
  outbase: 'src',
  outdir: 'dist',
  bundle: false,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  sourcemap: true,
});

// 2. Single-file zero-bundler browser ESM bundles (for <script type="module"> via CDN / local HTML)
await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['src/browser.ts'],
  outfile: 'dist/browser.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  sourcemap: true,
  treeShaking: true,
});

await esbuild.build({
  absWorkingDir: root,
  entryPoints: ['src/browser.ts'],
  outfile: 'dist/browser.min.js',
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  treeShaking: true,
});

// 3. Emit TypeScript declarations (.d.ts) using TypeScript's JS entrypoint (cross-platform, no shell)
const require = createRequire(import.meta.url);
const tscJs = require.resolve('typescript/bin/tsc');

execFileSync(process.execPath, [tscJs, '-p', path.join(root, 'tsconfig.json'), '--emitDeclarationOnly'], {
  cwd: root,
  stdio: 'inherit',
});

console.log('✅ Built @gamepadly/sdk (ESM subpaths, browser single-file ESM, and .d.ts declarations)');
