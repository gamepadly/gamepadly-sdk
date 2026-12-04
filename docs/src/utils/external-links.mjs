const SITE = 'https://gamepadly.com';

/** Keep authored link relations and add new-tab safety only for external web URLs. */
export function externalLinkAttributes(href, rel = []) {
  let url;
  try {
    url = new URL(href, SITE);
  } catch {
    return {};
  }
  if (!['http:', 'https:'].includes(url.protocol)) return {};
  if (['gamepadly.com', 'www.gamepadly.com'].includes(url.hostname)) return {};

  const relations = new Set((Array.isArray(rel) ? rel : rel.split(/\s+/)).filter(Boolean));
  relations.add('noopener');
  return { target: '_blank', rel: [...relations].join(' ') };
}

/** Apply the same policy to Markdown links, including generated API source links. */
export default function externalLinksPlugin() {
  return {
    name: 'external-links',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        if (typeof node.properties?.href !== 'string') return;
        const attributes = externalLinkAttributes(node.properties.href, node.properties.rel);
        for (const [key, value] of Object.entries(attributes)) ctx.setProperty(node, key, value);
      },
    },
  };
}
