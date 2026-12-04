// @ts-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sitemap from '@astrojs/sitemap';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLlmsTxt from 'starlight-llms-txt';
import starlightTypeDoc, { typeDocSidebarGroup } from 'starlight-typedoc';

/** The SDK package root (this site lives in its docs/ folder). */
const SDK = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, '');
const SITE = 'https://gamepadly.com';
const BASE = '/sdk';

/** Chinese pages that exist as real translations; other /zh/ URLs are English fallbacks kept out of the sitemap. */
function translatedZhPaths() {
  const root = fileURLToPath(new URL('./src/content/docs/zh', import.meta.url));
  const out = new Set();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.mdx?$/.test(entry.name)) {
        const slug = path.relative(root, full).replaceAll('\\', '/').replace(/\.mdx?$/, '').replace(/(^|\/)index$/, '');
        out.add(`${SITE}${BASE}/zh${slug ? `/${slug}` : ''}`);
      }
    }
  };
  walk(root);
  return out;
}
const zhPages = translatedZhPaths();

// Served at https://gamepadly.com/sdk: the gamepadly.com build copies dist/ under /sdk, where
// Cloudflare's `drop-trailing-slash` html_handling serves `x/index.html` at `/x`.
export default defineConfig({
  site: SITE,
  base: BASE,
  trailingSlash: 'never',
  server: { host: '127.0.0.1' },
  build: { format: 'directory' },
  integrations: [
    // Added explicitly (Starlight skips its own) to drop untranslated /zh/ fallbacks.
    sitemap({
      i18n: { defaultLocale: 'root', locales: { root: 'en', zh: 'zh-CN' } },
      filter: (page) => {
        const url = page.replace(/\/$/, '');
        return !url.startsWith(`${SITE}${BASE}/zh`) || zhPages.has(url);
      },
    }),
    starlight({
      title: { en: 'Gamepadly SDK', 'zh-CN': 'Gamepadly SDK' },
      description:
        'Docs for @gamepadly/sdk: cross-brand controller input, adaptive triggers, HD rumble, and haptics for web games. Zero runtime dependencies.',
      // Brand files stay on gamepadly.com/brand (not copied into this MIT repo); see SiteTitle.astro.
      favicon: 'https://gamepadly.com/brand/favicon.svg',
      defaultLocale: 'root',
      locales: {
        root: { label: 'English', lang: 'en' },
        zh: { label: '简体中文', lang: 'zh-CN' },
      },
      social: [
        { icon: 'github', label: 'GitHub', href: 'https://github.com/gamepadly/gamepadly-sdk' },
        { icon: 'npm', label: 'npm', href: 'https://www.npmjs.com/package/@gamepadly/sdk' },
      ],
      editLink: { baseUrl: 'https://github.com/gamepadly/gamepadly-sdk/edit/main/docs/' },
      customCss: [
        '@fontsource-variable/inter',
        '@fontsource-variable/jetbrains-mono',
        './src/styles/custom.css',
      ],
      components: {
        Head: './src/components/Head.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
      },
      expressiveCode: {
        themes: ['github-dark'],
        defaultProps: { wrap: true },
        styleOverrides: {
          borderRadius: '12px',
          borderColor: '#2C2C2E',
          codeBackground: '#1C1C1E',
          codeFontFamily: "'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, monospace",
          codeFontSize: '13px',
          frames: { editorBackground: '#1C1C1E', terminalBackground: '#1C1C1E', frameBoxShadowCssValue: 'none' },
        },
      },
      sidebar: [
        {
          label: 'Start here',
          translations: { 'zh-CN': '开始' },
          items: [{ autogenerate: { directory: 'start' } }],
        },
        {
          label: 'Guides',
          translations: { 'zh-CN': '指南' },
          items: [{ autogenerate: { directory: 'guides' } }],
        },
        { label: 'Examples', translations: { 'zh-CN': '示例' }, link: '/examples' },
        {
          label: 'Reference',
          translations: { 'zh-CN': '参考' },
          items: [
            { label: 'Compatibility', translations: { 'zh-CN': '兼容性' }, link: '/compatibility' },
            { label: 'Changelog', translations: { 'zh-CN': '更新日志' }, link: '/changelog' },
            typeDocSidebarGroup,
          ],
        },
      ],
      plugins: [
        starlightTypeDoc({
          entryPoints: [
            `${SDK}/src/index.ts`,
            `${SDK}/src/bridge/index.ts`,
            `${SDK}/src/loop/index.ts`,
            `${SDK}/src/game/index.ts`,
            `${SDK}/src/diagnostics/index.ts`,
            `${SDK}/src/audio/index.ts`,
            `${SDK}/src/mic/index.ts`,
            `${SDK}/src/link/index.ts`,
          ],
          tsconfig: `${SDK}/tsconfig.json`,
          output: 'api',
          sidebar: { label: 'API', collapsed: true },
          typeDoc: {
            excludePrivate: true,
            excludeInternal: true,
            excludeExternals: true,
            readme: 'none',
            gitRevision: 'main',
            sourceLinkTemplate: 'https://github.com/gamepadly/gamepadly-sdk/blob/main/{path}#L{line}',
          },
        }),
        starlightLlmsTxt({
          projectName: '@gamepadly/sdk',
          description:
            'Cross-brand controller input, adaptive triggers, HD rumble, and haptics for web games. Zero runtime dependencies; pure browser by default.',
          // llms-full.txt keeps every page including the API reference; llms-small.txt drops it.
          promote: ['index', 'start/quick-start', 'start/**', 'guides/**', 'examples'],
          demote: ['api/**', 'changelog'],
          exclude: ['api/**', 'changelog'],
        }),
      ],
    }),
  ],
});
