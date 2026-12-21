import { expect, test } from '@playwright/test';

const base = 'https://camaleon.camiloh.co';
const entries = [
  { lang: 'es', path: '/', heading: 'Editor de fotos online', other: '/en/' },
  { lang: 'en', path: '/en/', heading: 'Online photo editor', other: '/' },
];

test('robots and sitemap point only to the two public editor pages', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(robots.headers()['content-type']).toContain('text/plain');
  const rules = await robots.text();
  expect(rules).toContain('User-agent: *');
  expect(rules).toContain('Sitemap: ' + base + '/sitemap.xml');
  expect(rules).not.toMatch(/^Disallow:\s*\//im);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type']).toContain('xml');
  const xml = await sitemap.text();
  expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
  expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])).toEqual(entries.map(e => base + e.path));
  expect((await request.get('/missing-page-for-seo-test/')).status()).toBe(404);
});

test.describe('public HTML without JavaScript', () => {
  test.use({ javaScriptEnabled: false, serviceWorkers: 'block' });
  for (const { lang, path, heading, other } of entries) {
    test(
      lang + ' has a localized page, canonical, language links and structured data',
      async ({ page, request }) => {
        expect((await page.goto(path))?.status()).toBe(200);
        await expect(page.locator('html')).toHaveAttribute('lang', lang);
        await expect(page.locator('h1')).toContainText(heading);
        await expect(page.locator('main a')).toHaveAttribute('href', other);
        await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /^index, follow/);
        const description = await page.locator('meta[name="description"]').getAttribute('content');
        await expect(page.locator('main p')).toHaveText(description!);
        await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', base + path);
        for (const alternate of [...entries, { lang: 'x-default', path: '/' }]) {
          await expect(page.locator('link[hreflang="' + alternate.lang + '"]')).toHaveAttribute(
            'href',
            base + alternate.path
          );
        }
        const title = await page.title();
        expect(title.toLowerCase()).toContain(heading.toLowerCase());
        await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', title);
        await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', base + path);
        const image = await page.locator('meta[property="og:image"]').getAttribute('content');
        expect(image).toBe(base + '/camaleon-studio.jpg');
        const asset = await request.get(new URL(image!).pathname);
        expect(asset.headers()['content-type']).toContain('image/jpeg');
        const schema = JSON.parse((await page.locator('#site-schema').textContent())!);
        expect(schema['@graph']).toContainEqual(
          expect.objectContaining({
            '@type': 'WebApplication',
            url: base + path,
            inLanguage: lang,
            image,
            description,
          })
        );
      }
    );
  }
});

test('switching language updates metadata without losing the workspace or query string', async ({ page }) => {
  await page.goto('/en/?ref=test#start');
  const home = page.getByTestId('home-screen');
  await expect(home.getByRole('button', { name: 'New project', exact: true })).toBeVisible();
  await page.evaluate(() => document.documentElement.setAttribute('data-session', 'open'));
  await home.getByRole('link', { name: 'Español' }).click();
  await expect(page).toHaveURL(/\/\?ref=test#start$/);
  await expect(page.locator('html')).toHaveAttribute('data-session', 'open');
  await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', base + '/');
  await expect(page).toHaveTitle(/Editor de fotos/);
  await home.locator('summary').filter({ hasText: 'Guía rápida' }).click();
  await expect(home.locator('dl')).toContainText('Camera Raw');
  await home.getByRole('link', { name: 'English' }).click();
  await expect(page).toHaveURL(/\/en\/\?ref=test#start$/);
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', base + '/en/');
  await page.goto('/');
  await expect(home.locator('h1')).toHaveText('Online photo editor');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', base + '/en/');
});
