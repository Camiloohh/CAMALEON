import type { HtmlTagDescriptor, Plugin } from 'vite';
import { origin, pageMetadata, pages } from '../src/i18n/site.ts';

// Emit complete tags before any JavaScript runs, including on Vite's dev server.
export function siteHtml(): Plugin {
  return {
    name: 'camaleon-site-html',
    transformIndexHtml(_html, ctx) {
      const locale = ctx.path.startsWith('/en/') ? 'en' : 'es';
      const { title, url, names, properties, graph } = pageMetadata(locale);
      const alternate = (hreflang: string, path: string): HtmlTagDescriptor => ({
        tag: 'link',
        attrs: { rel: 'alternate', hreflang, href: origin + path },
      });
      const tags: HtmlTagDescriptor[] = [
        { tag: 'title', children: title },
        { tag: 'meta', attrs: { name: 'robots', content: 'index, follow, max-image-preview:large' } },
        { tag: 'link', attrs: { rel: 'canonical', href: url } },
        alternate('es', pages.es.path),
        alternate('en', pages.en.path),
        alternate('x-default', pages.es.path),
        ...Object.entries(names).map(([name, content]) => ({ tag: 'meta', attrs: { name, content } })),
        ...Object.entries(properties).map(([property, content]) => ({
          tag: 'meta',
          attrs: { property, content },
        })),
        {
          tag: 'script',
          attrs: { type: 'application/ld+json', id: 'site-schema' },
          children: JSON.stringify(graph).replace(/</g, '\\u003c'),
        },
      ];
      return tags.map(tag => ({ ...tag, injectTo: 'head' as const }));
    },
  };
}
