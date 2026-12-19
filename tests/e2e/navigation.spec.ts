import { expect, test } from '@playwright/test';

import { dismissConsentIfPresent, gotoPage, mainContent, primaryNav } from './helpers.ts';

/**
 * Navigation: P1. Discovery failures cost makers traffic silently — nothing
 * errors, visitors simply never arrive.
 */
test.describe('Primary navigation', () => {
  test('exposes the main sections and opens categories from the keyboard', async ({
    page,
  }) => {
    await gotoPage(page, '/');
    await dismissConsentIfPresent(page);

    const nav = primaryNav(page);
    await expect(nav).toBeVisible();

    await test.step('header shows the public sections', async () => {
      // Exact role + accessible name, verified against the live accessibility
      // tree. A loose text match once resolved 'Community' to a hidden
      // "Social & Community" dropdown item.
      for (const label of ['Best Products', 'Launches', 'Community']) {
        await expect(nav.getByRole('link', { name: label, exact: true })).toBeVisible();
      }
    });

    await test.step('"Best Products" opens a populated categories page', async () => {
      const bestProducts = nav.getByRole('link', { name: 'Best Products', exact: true });

      // The link must point where it says, independent of how it is activated.
      await expect(bestProducts).toHaveAttribute('href', /\/categories/);

      // Activated from the KEYBOARD, not the mouse. "Best Products" also opens
      // a hover mega-menu: in Firefox, Playwright's mouse click (hover, then
      // press) landed while that menu was opening and the page never left
      // "/". Focus + Enter fires the same click a keyboard user produces,
      // without hover, so it behaves identically in every engine — and it
      // tests the accessibility contract (the link works without a mouse).
      await bestProducts.focus();
      await page.keyboard.press('Enter');

      await expect(page).toHaveURL(/\/categories/);
      await expect(page.getByRole('heading', { name: /categor/i }).first()).toBeVisible();

      // Scoped to `main`: the collapsed header mega-menu carries the same
      // hrefs, and an unscoped match resolves to a hidden menu item.
      await expect(mainContent(page).locator('a[href^="/categories/"]').first()).toBeVisible();
    });
  });
});
