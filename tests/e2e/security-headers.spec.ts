import { ASHA, expect, seed, test } from './fixtures';
import { API_ORIGIN } from './ports';

/**
 * Security headers on the production build (audit SEC-10): every page sends
 * them, and no page triggers a Content-Security-Policy violation.
 */
const ROUTES = ['/', '/calendar', '/muhurat', '/kundli', '/companion', '/settings', '/about'];

// A page served by page.route() has no address, so Chrome's Local Network
// Access check would block the framing test's localhost frame before our
// headers are even read. With the check off, the frame loads the app when the
// headers are removed (checked), so the test measures the headers alone.
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks'] } });

test('every page sends the security headers and breaks no rule of its own policy', async ({ page, consoleErrors }) => {
  void consoleErrors; // a CSP violation is also logged as a console error
  await seed(page, {}, [ASHA]);
  await page.addInitScript(() => {
    const w = window as unknown as { __csp: string[] };
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
  for (const route of ROUTES) {
    const res = await page.goto(route);
    expect(res?.status(), route).toBe(200);
    const h = res!.headers();
    const csp = h['content-security-policy'] ?? '';
    expect(csp, route).toContain("default-src 'self'");
    expect(csp, route).toContain("frame-ancestors 'none'");
    expect(csp, route).toContain("object-src 'none'");
    expect(csp, route).toContain(`connect-src 'self' ${API_ORIGIN}`);
    expect(csp, route).not.toContain('unsafe-eval');
    expect(h['x-frame-options'], route).toBe('DENY');
    expect(h['x-content-type-options'], route).toBe('nosniff');
    expect(h['referrer-policy'], route).toBe('strict-origin-when-cross-origin');
    expect(h['permissions-policy'], route).toMatch(/geolocation=\(self\).*camera=\(\)/);
    expect(h['cross-origin-opener-policy'], route).toBe('same-origin');
    expect(h['strict-transport-security'], route).toBe('max-age=31536000');
    expect(h['x-powered-by'], route).toBeUndefined();
    await page.waitForLoadState('networkidle');
    await expect(page.getByRole('main')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp), route).toEqual([]);
  }
});

test('the app cannot be framed by another site', async ({ page, baseURL }) => {
  // The API origin stands in for another site.
  await page.route(`${API_ORIGIN}/frame-test`, (route) =>
    route.fulfill({ contentType: 'text/html', body: `<iframe id="f" src="${baseURL}/settings" width="400" height="300"></iframe>` }),
  );
  const blocked = page.waitForEvent('requestfailed', (r) => r.url() === `${baseURL}/settings`);
  await page.goto(`${API_ORIGIN}/frame-test`);
  expect((await blocked).failure()?.errorText).toBe('net::ERR_BLOCKED_BY_RESPONSE');
  const frame = page.frames().find((f) => f !== page.mainFrame());
  expect(frame?.url()).not.toContain('/settings');
  expect(await frame!.locator('main').count()).toBe(0);
});
