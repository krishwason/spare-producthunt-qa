import { expect, test } from '@playwright/test';

import { dismissConsentIfPresent, gotoPage, mainContent, primaryNav } from './helpers.ts';

/**
 * Navigation: P1. Discovery failures cost makers traffic silently — nothing
 * errors, visitors simply never arrive.
 */
test.describe('Primary navigation', () => {
  test('exposes the main sections and navigates to categories by a real click', async ({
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
      // The suite's one deliberate real click on navigation.
      await nav.getByRole('link', { name: 'Best Products', exact: true }).click();

      await expect(page).toHaveURL(/\/categories/);
      await expect(page.getByRole('heading', { name: /categor/i }).first()).toBeVisible();

      // Scoped to `main`: the collapsed header mega-menu carries the same
      // hrefs, and an unscoped match resolves to a hidden menu item.
      await expect(mainContent(page).locator('a[href^="/categories/"]').first()).toBeVisible();
    });
  });
});
