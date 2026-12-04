import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Slugs (relative to the docs root, e.g. '', 'examples', 'start/quick-start') that have
 * real Chinese translations under `src/content/docs/zh/`. Other `/zh/` URLs are English
 * fallbacks kept `noindex` and excluded from both the sitemap and `hreflang` clusters.
 */
export function getTranslatedZhSlugs() {
  const root = fileURLToPath(new URL('../content/docs/zh', import.meta.url));
  const out = new Set();
  if (!fs.existsSync(root)) return out;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.mdx?$/.test(entry.name)) {
        const slug = path
          .relative(root, full)
          .replaceAll('\\', '/')
          .replace(/\.mdx?$/, '')
          .replace(/(^|\/)index$/, '');
        out.add(slug);
      }
    }
  };
  walk(root);
  return out;
}
