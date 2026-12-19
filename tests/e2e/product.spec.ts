import { expect, test } from '@playwright/test';

import { dismissConsentIfPresent, gotoPage, openFirstProduct } from './helpers.ts';

/**
 * Product detail: P0. This is the page a maker sends their audience to.
 *
 * The product is discovered at runtime from the homepage. Hardcoding a slug
 * would couple the suite to one product that can be renamed, unlisted, or
 * simply drop off the board.
 */
test.describe('Product detail page', () => {
  test('opens from a homepage card and shows core information to an anonymous visitor', async ({
    page,
  }) => {
    await gotoPage(page, '/');
    await dismissConsentIfPresent(page);

    // Asserts the URL contract internally; returns the slug path it followed.
    const href = await openFirstProduct(page);
    expect(href).toMatch(/^\/products\/[^/]+/);

    await test.step('names the product', async () => {
      // Non-empty rather than a specific name: valid for whatever ranks today.
      const heading = page.getByRole('heading').first();
      await expect(heading).toBeVisible();
      expect((await heading.innerText()).trim().length).toBeGreaterThan(0);
    });

    await test.step('links out to the product itself', async () => {
      const visitLink = page.getByRole('link', { name: /visit( website)?/i });
      expect(await visitLink.count()).toBeGreaterThan(0);
    });

    await test.step('asks an anonymous visitor to log in before commenting', async () => {
      // The authorisation boundary seen from outside. Asserting the prompt is
      // the safe form of this check: it needs no account and writes nothing.
      await expect(
        page.getByText(/log ?in to comment|sign ?in to comment/i).first(),
      ).toBeVisible();
    });
  });
});
