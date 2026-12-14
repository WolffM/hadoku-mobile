import { test, expect, LAUNCHER, USER_AGENT_SUFFIX } from './app';

// Signed out, so no credential is needed and nothing in production changes:
// these run anywhere an emulator does. Signed-in behaviour is in signed-in.spec.ts.

test('opens the launcher as the app, with the bridge in the page', async ({ app }) => {
  const page = await app.launch();
  await expect(page).toHaveURL(LAUNCHER);
  await expect(page).toHaveTitle('Apps');
  expect(await page.evaluate(() => (window as any).Capacitor?.isNativePlatform?.())).toBe(true);
  expect(await page.evaluate(() => navigator.userAgent)).toMatch(new RegExp(`${USER_AGENT_SUFFIX.replaceAll('.', '\\.')}$`));
  expect(await app.nativeSession()).toBe('absent');
});

test('signed out, every tile above public is locked and the corner offers sign-in', async ({ app }) => {
  const page = await app.launch();
  const tiles = page.locator('a.app[data-tier]');
  await expect(tiles.first()).toBeVisible();
  const lockedness = await tiles.evaluateAll((as) => as.map((a) => [a.getAttribute('data-tier'), a.classList.contains('app--locked')]));
  expect(lockedness.length).toBeGreaterThan(10);
  for (const [tier, locked] of lockedness) expect(locked, `${tier} tile`).toBe(tier !== 'public');
  await expect(page.locator('#session')).toHaveAttribute('href', '/auth?return=/apps/');
  await expect(page.locator('main.launcher')).toHaveAttribute('data-viewer', 'public');
});

// A fresh install is signed out, so the site's settings offer Sign in (a
// signed-in visitor sees Switch key in the same place).
test('the corner’s settings gear opens the site’s settings, with sign in', async ({ app }) => {
  const page = await app.launch();
  await page.getByRole('button', { name: /^User settings/ }).click();
  const settings = page.getByRole('dialog', { name: 'User settings' });
  await expect(settings.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('a tile opens its site inside the app and Back returns to the launcher', async ({ app }) => {
  const page = await app.launch();
  await page.locator('a.app[href="/resume"]').click();
  await page.waitForURL('https://hadoku.me/resume**');
  // The bridge follows the visitor across sites, not just on the launcher.
  expect(await page.evaluate(() => (window as any).Capacitor?.isNativePlatform?.())).toBe(true);

  await app.back();
  await page.waitForURL(LAUNCHER);
  expect(await app.isForeground()).toBe(true);
});

test('Back on the launcher leaves the app instead of stranding a blank page', async ({ app }) => {
  await app.launch();
  await app.back();
  await expect.poll(() => app.isForeground()).toBe(false);
});

test('the icon’s “Home” shortcut returns to the launcher from deep in a site, and Back then leaves', async ({ app }) => {
  const page = await app.launch();
  await page.locator('a.app[href="/resume"]').click();
  await page.waitForURL('https://hadoku.me/resume**');
  // Two more pages of history between the launcher and here.
  await page.goto('https://hadoku.me/auth?return=/resume');
  await page.goto('https://hadoku.me/resume/#again');
  await app.home();

  await app.homeShortcut();
  await page.waitForURL(LAUNCHER);
  expect(await app.isForeground()).toBe(true);
  // It went BACK to the launcher entry, so nothing is stacked above it.
  await app.back();
  await expect.poll(() => app.isForeground()).toBe(false);
});

test('the “Home” shortcut on a cold start opens the launcher once', async ({ app }) => {
  await app.homeShortcut();
  const page = await app.launch();
  await expect(page).toHaveURL(LAUNCHER);
  await app.back();
  await expect.poll(() => app.isForeground()).toBe(false);
});

test('sign-in is the site’s own form, inside the app', async ({ app }) => {
  const page = await app.launch();
  await page.locator('#session').click();
  await page.waitForURL('https://hadoku.me/auth?return=/apps/');
  await expect(page.locator('#auth-key')).toBeVisible();
});

test('“Continue without signing in” comes back to the launcher, not the portfolio', async ({ app }) => {
  const page = await app.launch();
  await page.locator('#session').click();
  await page.waitForURL('https://hadoku.me/auth?return=/apps/');
  await page.locator('a.home-link').click();
  await page.waitForURL(LAUNCHER);
  // It went BACK to the launcher rather than stacking a second copy on top
  // of the sign-in page, so Back from here leaves the app.
  await app.back();
  await expect.poll(() => app.isForeground()).toBe(false);
});
