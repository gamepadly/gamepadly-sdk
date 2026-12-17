// Every docs page as Markdown at the same URL plus `.md` (for example /sdk/start/add-controller.md,
// and /sdk/index.md for the home page), for coding agents and AI search engines. Each page's <head>
// links here with rel="alternate" type="text/markdown" (components/Head.astro).
import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection, type CollectionEntry } from 'astro:content';
import sizes from '../data/bundle-size.json';
import { FAQ, faqMarkdown } from '../data/faq';
import { HOME_ACTIONS } from '../data/home-actions';

const SITE = 'https://gamepadly.com';

/** Matches the page URL: `index` → /sdk, `zh` → /sdk/zh, `start/add-controller` → /sdk/start/add-controller. */
const toSlug = (id: string) => id.replace(/(^|\/)index$/, '') || 'index';

export const getStaticPaths = (async () => {
  const entries = await getCollection('docs');
  return entries.filter((entry) => entry.id !== '404').map((entry) => ({ params: { slug: toSlug(entry.id) }, props: { entry } }));
}) satisfies GetStaticPaths;

const EXAMPLES = {
  en: [
    ['Keyboard game → controller', 'bridge-arcade'],
    ['Haptics playground', 'playground'],
    ['Virtual handheld shell', 'handheld'],
    ['Custom controller tester', 'diagnostics'],
  ],
  zh: [
    ['键盘游戏接入手柄', 'bridge-arcade'],
    ['触觉游乐场', 'playground'],
    ['虚拟掌机外壳', 'handheld'],
    ['自定义手柄检测', 'diagnostics'],
  ],
} as const;

/** Turns the MDX components used in these docs into plain Markdown, leaving code blocks as written. */
function toMarkdown(body: string): string {
  // Odd parts are fenced code blocks; their info string loses Expressive Code meta such as frame="none".
  return body
    .split(/^(```[^\n]*\n[\s\S]*?^```)$/m)
    .map((part, i) => (i % 2 ? part.replace(/^(```\w*)[^\n]*/, '$1') : prose(part)))
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function prose(text: string): string {
  return (
    text
      .replace(/^import .*$/gm, '')
      // Starlight asides (:::tip[Title] … :::) become blockquotes.
      .replace(/^:::(\w+)(?:\[([^\]]*)\])?\n([\s\S]*?)^:::$/gm, (_, type: string, title: string | undefined, inner: string) =>
        [`**${title ?? type[0].toUpperCase() + type.slice(1)}**`, ...inner.trimEnd().split('\n')].map((l) => `> ${l}`.trimEnd()).join('\n')
      )
      .replace(/<Faq lang="(en|zh)" \/>/g, (_, lang: 'en' | 'zh') =>
        faqMarkdown(FAQ[lang], lang === 'zh' ? '常见问题' : 'FAQ').replace(/^## .*\n\n/, '')
      )
      .replace(/<BundleSize entry="(\w+)"(?: kind="(\w+)")? \/>/g, (_, entry: string, kind = 'gzipKB') => {
        const size = (sizes as unknown as Record<string, Record<string, number>>)[entry]?.[kind];
        return `${size} KB`;
      })
      .replace(/<HomeActions lang="(en|zh)" \/>/g, (_, lang: 'en' | 'zh') =>
        HOME_ACTIONS[lang].map(({ text, href }) => `- [${text}](${href})`).join('\n')
      )
      .replace(/<ExampleGallery lang="(en|zh)" \/>/g, (_, lang: 'en' | 'zh') =>
        EXAMPLES[lang].map(([title, file]) => `- [${title}](https://gamepadly.github.io/gamepadly-sdk/examples/${file}.html)`).join('\n')
      )
      .replace(/^\s*<TabItem label="([^"]+)">\s*$/gm, '### $1')
      .replace(/^\s*<Card title="([^"]+)"[^>]*>\s*$/gm, '### $1')
      .replace(/^\s*<\/?(Tabs|TabItem|CardGrid|Card|Steps)\b[^>]*>\s*$/gm, '')
      // Bundled images only resolve on the HTML page.
      .replace(/^!\[[^\]]*\]\(\.\.?\/[^)]*\)\s*$/gm, '')
      // Site-relative links become absolute so they work wherever the Markdown is read.
      .replace(/\]\((\/sdk[^)]*)\)/g, `](${SITE}$1)`)
  );
}

export const GET: APIRoute<{ entry: CollectionEntry<'docs'> }> = ({ props }) => {
  const { entry } = props;
  const { title, description } = entry.data;
  const body = toMarkdown(entry.body ?? '');
  // The home page opens with its description as the first paragraph; do not repeat it as a quote.
  const intro = description && !body.replaceAll('`', '').includes(description) ? `> ${description}` : '';
  const url = `${SITE}/sdk${toSlug(entry.id) === 'index' ? '' : `/${toSlug(entry.id)}`}`;
  const text = [`# ${title}`, intro, `Source: ${url}`, body]
    .filter(Boolean)
    .join('\n\n');
  return new Response(`${text}\n`, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
};
