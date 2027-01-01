import { expect, expectNoAxeViolations, test } from './fixtures';

/**
 * Open-source licences and data credits on About (audit LIC-1, LIC-5): the
 * link opens the notices generated from the browser build, and GeoNames is
 * credited with links to its site and licence.
 */
test('About links the open-source notices and credits GeoNames', async ({ page, request, consoleErrors }) => {
  void consoleErrors;
  await page.goto('/about');
  const credits = page.getByRole('region', { name: 'Open-source software and data' });
  await expect(credits).toBeVisible();
  const licences = credits.getByRole('link', { name: 'Open-source licences' });
  await expect(licences).toHaveAttribute('href', '/third-party-notices.txt');
  await expect(credits.getByRole('link', { name: 'GeoNames' })).toHaveAttribute('href', 'https://www.geonames.org');
  await expect(credits.getByRole('link', { name: 'Creative Commons Attribution 4.0 licence' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/');
  await expect(credits).toContainText('adds some former names');
  await expectNoAxeViolations(page);

  const res = await request.get('/third-party-notices.txt');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toMatch(/^text\/plain/);
  const text = await res.text();
  for (const entry of ['astronomy-engine 2.1.19', 'luxon ', 'react (bundled in next) ', 'GeoNames city data']) expect(text).toContain(entry);
  expect(text).toContain('Copyright (c) 2019-2023 Don Cross');
});
