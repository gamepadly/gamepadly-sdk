// @ts-check
import { fileURLToPath } from 'node:url';
import sitemap from '@astrojs/sitemap';
import { satteri } from '@astrojs/markdown-satteri';
import starlight from '@astrojs/starlight';
import { defineConfig } from 'astro/config';
import starlightLlmsTxt from 'starlight-llms-txt';
import starlightTypeDoc from 'starlight-typedoc';
import { getTranslatedZhSlugs } from './src/utils/zh-translations.mjs';
import externalLinksPlugin from './src/utils/external-links.mjs';

/** The SDK package root (this site lives in its docs/ folder). */
const SDK = fileURLToPath(new URL('..', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, '');
const SITE = 'https://gamepadly.com';
const BASE = '/sdk';

const zhPages = new Set([...getTranslatedZhSlugs()].map((slug) => `${SITE}${BASE}/zh${slug ? `/${slug}` : ''}`));
const stripTrailingSlash = (url) => (url.endsWith('/') ? url.slice(0, -1) : url);

// Served at https://gamepadly.com/sdk: the gamepadly.com build copies dist/ under /sdk, where
// Cloudflare's `drop-trailing-slash` html_handling serves `x/index.html` at `/x`.
export default defineConfig({
  site: SITE,
  base: BASE,
  trailingSlash: 'never',
  server: { host: '127.0.0.1' },
  build: { format: 'directory' },
  // Pages that moved; the main site's _redirects also answers these with a 301.
  redirects: {
    '/start/retrofit-keyboard-game': '/sdk/start/add-controller',
    '/zh/start/retrofit-keyboard-game': '/sdk/zh/start/add-controller',
  },
  markdown: { processor: satteri({ hastPlugins: [externalLinksPlugin()] }) },
  integrations: [
    // Added explicitly (Starlight skips its own) to drop untranslated /zh/ fallbacks
    // and strip the trailing slash on the /sdk/ base root so sitemap URLs match canonicals.
    sitemap({
      i18n: { defaultLocale: 'root', locales: { root: 'en', zh: 'zh-CN' } },
      filter: (page) => {
        const url = stripTrailingSlash(page);
        return !url.startsWith(`${SITE}${BASE}/zh`) || zhPages.has(url);
      },
      serialize: (item) => ({
        ...item,
        url: stripTrailingSlash(item.url),
        ...(item.links ? { links: item.links.map((link) => ({ ...link, url: stripTrailingSlash(link.url) })) } : {}),
      }),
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
        EditLink: './src/components/EditLink.astro',
        LanguageSelect: './src/components/LanguageSelect.astro',
        Search: './src/components/Search.astro',
        Sidebar: './src/components/Sidebar.astro',
        SiteTitle: './src/components/SiteTitle.astro',
        SocialIcons: './src/components/SocialIcons.astro',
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
        { label: 'Overview', translations: { 'zh-CN': '概览' }, link: '/' },
        {
          label: 'Get started',
          translations: { 'zh-CN': '开始使用' },
          items: [{ autogenerate: { directory: 'start' } }],
        },
        { label: 'Examples', translations: { 'zh-CN': '示例' }, link: '/examples' },
        {
          label: 'Recipes',
          translations: { 'zh-CN': '框架接入' },
          items: [{ autogenerate: { directory: 'recipes' } }],
        },
        {
          label: 'Guides',
          translations: { 'zh-CN': '指南' },
          items: [{ autogenerate: { directory: 'guides' } }],
        },
        {
          label: 'Reference',
          translations: { 'zh-CN': '参考' },
          items: [
            {
              label: 'API',
              collapsed: true,
              items: [
                { label: 'Overview', translations: { 'zh-CN': '总览' }, link: '/api' },
                { label: '@gamepadly/sdk', link: '/api/sdk' },
                { label: '@gamepadly/sdk/bridge', link: '/api/sdk/bridge' },
                { label: '@gamepadly/sdk/loop', link: '/api/sdk/loop' },
                { label: '@gamepadly/sdk/handheld', link: '/api/sdk/handheld' },
                { label: '@gamepadly/sdk/game', link: '/api/sdk/game' },
                { label: '@gamepadly/sdk/diagnostics', link: '/api/sdk/diagnostics' },
                { label: '@gamepadly/sdk/audio', link: '/api/sdk/audio' },
                { label: '@gamepadly/sdk/mic', link: '/api/sdk/mic' },
                { label: '@gamepadly/sdk/link', link: '/api/sdk/link' },
              ],
            },
            { label: 'Compatibility', translations: { 'zh-CN': '兼容性' }, link: '/compatibility' },
            { label: 'Troubleshooting', translations: { 'zh-CN': '问题排查' }, link: '/troubleshooting' },
            { label: 'Why not the Gamepad API?', translations: { 'zh-CN': '为什么不直接用 Gamepad API？' }, link: '/why-not-gamepad-api' },
            { label: 'Changelog', translations: { 'zh-CN': '更新日志' }, link: '/changelog' },
          ],
        },
      ],
      plugins: [
        starlightTypeDoc({
          entryPoints: [
            `${SDK}/src/index.ts`,
            `${SDK}/src/bridge/index.ts`,
            `${SDK}/src/loop/index.ts`,
            `${SDK}/src/handheld/index.ts`,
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
            name: 'API Reference',
            router: 'module',
            excludeScopesInPaths: true,
            entryFileName: 'index',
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
          promote: ['index', 'start/quick-start', 'start/**', 'recipes/**', 'guides/**', 'examples', 'troubleshooting', 'why-not-gamepad-api'],
          demote: ['api/**', 'changelog'],
          exclude: ['api/**', 'changelog'],
        }),
      ],
    }),
  ],
});
