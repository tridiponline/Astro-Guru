import { expect, test } from './fixtures';

/**
 * The app's own icons (audit LIC-2, MISSED-01): the page links the favicon,
 * SVG and Apple touch icons, and the web app manifest names home-screen icons
 * that are served.
 */
test('the page links the brand icons and an installable manifest', async ({ page, request }) => {
  await page.goto('/');
  const hrefs = async (rel: string) => page.locator(`head link[rel="${rel}"]`).evaluateAll((ls) => ls.map((l) => l.getAttribute('href') ?? ''));
  const icons = await hrefs('icon');
  expect(icons.some((h) => h.startsWith('/favicon.ico'))).toBe(true);
  expect(icons.some((h) => h.startsWith('/icon.svg'))).toBe(true);
  expect((await hrefs('apple-touch-icon')).some((h) => h.startsWith('/apple-icon.png'))).toBe(true);
  const [manifestHref] = await hrefs('manifest');
  expect(manifestHref).toBeTruthy();

  const manifest = await (await request.get(manifestHref!)).json();
  expect(manifest).toMatchObject({ name: 'Astro Guru', start_url: '/', display: 'standalone' });
  const purposes = (manifest.icons as { purpose: string }[]).map((i) => i.purpose);
  expect(purposes).toEqual(expect.arrayContaining(['any', 'maskable']));
  for (const href of [...icons, '/apple-icon.png', ...(manifest.icons as { src: string }[]).map((i) => i.src)]) {
    const res = await request.get(href);
    expect(res.status(), href).toBe(200);
    expect(res.headers()['content-type'], href).toMatch(/^image\//);
  }
});
