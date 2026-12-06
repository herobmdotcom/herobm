/**
 * Playwright Auth Setup
 *
 * Authenticates once before all tests, saving the browser storageState
 * (httpOnly session cookies + UI metadata) to a file that all test projects
 * inherit via `use: { storageState }` in playwright.config.ts.
 *
 * Credentials are read from environment variables:
 *   E2E_USERNAME  (default: admin)
 *   E2E_PASSWORD  (default: admin)
 *
 * @see https://playwright.dev/docs/auth
 */
import { test as setup, expect } from '@playwright/test';
import path from 'path';

const authFile = path.join(__dirname, '..', '.playwright', '.auth', 'user.json');

setup('authenticate', async ({ page }) => {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());

  // Navigate to any page — AuthGate will show the login form
  await page.goto('/', { waitUntil: 'domcontentloaded', timeout: 30000 });

  // Fill in the login form
  const username = process.env.E2E_USERNAME || 'admin';
  const password = process.env.E2E_PASSWORD || process.env.ADMIN_PASSWORD || process.env.DEV_ADMIN_PASSWORD;
  if (!password) {
    throw new Error('E2E_PASSWORD, ADMIN_PASSWORD or DEV_ADMIN_PASSWORD must be defined for auth setup');
  }

  console.log(`Attempting login for user: "${username}"`);
  await page.getByPlaceholder('Username').fill(username);
  await page.getByPlaceholder('Password').fill(password);
  
  // Capture the login response
  const responsePromise = page.waitForResponse('/api/auth/login');
  await page.getByRole('button', { name: 'Sign In' }).click();
  const response = await responsePromise;

  if (!response.ok()) {
    const errorData = await response.json().catch(() => ({}));
    console.error(`Login failed with status ${response.status()}:`, errorData);
  }

  // Wait for authentication to succeed — the sidebar should become visible
  await expect(page.locator('nav, aside, [class*="sidebar"]').first()).toBeVisible({
    timeout: 15000,
  });

  // Security check (BL-058): JWT must live in httpOnly cookie, never in localStorage or document.cookie
  const leakedToken = await page.evaluate(() => localStorage.getItem('herobm_token'));
  expect(leakedToken).toBeNull();
  const visibleCookies = await page.evaluate(() => document.cookie);
  expect(visibleCookies).not.toContain('herobm_session');

  // Persist the authenticated browser state for all subsequent tests
  await page.context().storageState({ path: authFile });
  await page.close();
  await page.context().close();
});
