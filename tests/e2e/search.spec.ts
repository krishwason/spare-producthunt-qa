import { expect, test } from '@playwright/test';

import { dismissConsentIfPresent, gotoPage, mainContent, primaryNav } from './helpers.ts';

/**
 * Search: P1. Reachable without authentication, via /search?q=<term>.
 */
test.describe('Search', () => {
  test('returns results for a well-known product query', async ({ page }) => {
    // A long-established product rather than a trending one, so the test does
    // not depend on what launched today.
    const term = 'notion';

    await gotoPage(page, `/search?q=${term}`);
    await dismissConsentIfPresent(page);

    await expect(page).toHaveURL(new RegExp(`/search\\?q=${term}`));

    // The query must survive the round trip into the search box.
    await expect(mainContent(page).getByTestId('header-search-input')).toHaveValue(term);

    // Relevance check that cannot pass on an empty page: at least one result
    // must mention the term. Case-insensitive; casing is presentation.
    await expect(mainContent(page).getByText(new RegExp(term, 'i')).first()).toBeVisible();
  });

  test('treats HTML in the query as plain text and still renders the page', async ({
    page,
  }) => {
    // Markup plus both quote characters: the classic reflected-XSS probe.
    // Harmless by construction — a <b> tag, no script — and the marker word
    // matches no real product, so it also covers the no-match path.
    const marker = 'zzqxinjected';
    const payload = `<b>${marker}</b>"'`;

    const response = await gotoPage(page, `/search?q=${encodeURIComponent(payload)}`);
    await dismissConsentIfPresent(page);

    // A hostile or unmatched query is a normal input, not a server error.
    expect(response?.status() ?? 0, 'search should not error').toBeLessThan(500);
    await expect(primaryNav(page)).toBeVisible();

    // Echoed back exactly, as text...
    await expect(mainContent(page).getByTestId('header-search-input')).toHaveValue(payload);

    // ...and never parsed into the DOM as markup.
    await expect(page.locator('b', { hasText: marker })).toHaveCount(0);
  });
});
