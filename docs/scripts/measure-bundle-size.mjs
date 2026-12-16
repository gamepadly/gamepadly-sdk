// Measures what each entry point adds to a minified + gzipped app bundle, so the docs never quote a
// hand-typed size. Writes src/data/bundle-size.json (git-ignored); run by sync-root-pages.mjs.
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const require = createRequire(path.join(repo, 'package.json'));
const esbuild = require('esbuild');

const src = (p) => path.join(repo, 'src', p).replaceAll('\\', '/');
/** Each case imports what a typical app would use from that entry point. */
const cases = {
  core: `import { createGamepadly } from '${src('index.ts')}'; console.log(createGamepadly);`,
  bridge: `import { createGamepadly } from '${src('index.ts')}'; import { createKeyMouseBridge } from '${src('bridge/index.ts')}'; console.log(createGamepadly, createKeyMouseBridge);`,
  game: `import { createMockGameSDK } from '${src('game/index.ts')}'; console.log(createMockGameSDK);`,
  loop: `import { createGameLoop } from '${src('loop/index.ts')}'; console.log(createGameLoop);`,
  handheld: `import { mountHandheld } from '${src('handheld/index.ts')}'; console.log(mountHandheld);`,
  audio: `import { createSampleBank } from '${src('audio/index.ts')}'; console.log(createSampleBank);`,
  mic: `import { createMicBlowSensor } from '${src('mic/index.ts')}'; console.log(createMicBlowSensor);`,
  diagnostics: `import { createControllerTelemetry } from '${src('diagnostics/index.ts')}'; console.log(createControllerTelemetry);`,
  link: `import { createLinkAudio } from '${src('link/index.ts')}'; console.log(createLinkAudio);`,
  browser: `export * from '${src('browser.ts')}';`,
};

const kb = (bytes) => Math.round((bytes / 1024) * 10) / 10;
const result = { version: JSON.parse(await fs.readFile(path.join(repo, 'package.json'), 'utf8')).version };
for (const [name, contents] of Object.entries(cases)) {
  const out = await esbuild.build({
    stdin: { contents, resolveDir: repo, loader: 'ts' },
    bundle: true,
    minify: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
  });
  const code = out.outputFiles[0].contents;
  result[name] = { minKB: kb(code.length), gzipKB: kb(zlib.gzipSync(code, { level: 9 }).length) };
}

const outFile = path.join(here, '../src/data/bundle-size.json');
await fs.mkdir(path.dirname(outFile), { recursive: true });
await fs.writeFile(outFile, `${JSON.stringify(result, null, 2)}\n`);
console.log(`bundle sizes (gzip): ${Object.entries(result).filter(([k]) => k !== 'version').map(([k, v]) => `${k} ${v.gzipKB} KB`).join(', ')}`);
