import { expect, test, type Page } from '@playwright/test';

import { dismissConsentIfPresent, gotoPage, mainContent } from './helpers.ts';

/**
 * Leaderboard: P0. The daily ranking is the product's core output, and the
 * archive is how every past launch stays discoverable.
 *
 * Uses a fixed PAST day on purpose. A finished day's board no longer changes,
 * so it is the one place on a live site where the data itself is stable.
 */
const PAST_DAY = { path: '/leaderboard/daily/2026/12/17', label: 'December 17, 2026' };

/** One <section> per launch row, each holding exactly one vote button. */
function launchRows(page: Page) {
  return mainContent(page)
    .locator('section')
    .filter({ has: page.getByTestId('vote-button') });
}

interface Row {
  rank: number | null;
  promoted: boolean;
  votes: string;
}

test.describe('Daily leaderboard', () => {
  test('ranks a past day without gaps, leaves promoted slots unranked, and refuses future days', async ({
    page,
  }) => {
    await test.step('a past day ranks its launches 1..N', async () => {
      await gotoPage(page, PAST_DAY.path);
      await dismissConsentIfPresent(page);

      // The date the visitor asked for is the date they get.
      await expect(page).toHaveTitle(new RegExp(PAST_DAY.label));

      const rows = launchRows(page);
      await expect(rows.first()).toBeVisible();

      // One read of the whole board instead of a round trip per row.
      const entries: Row[] = await rows.evaluateAll((sections) =>
        sections.map((section) => {
          const rankText = Array.from(section.querySelectorAll('a'))
            .map((a) => a.textContent?.trim() ?? '')
            .find((text) => /^\d+\.\s/.test(text));
          return {
            rank: rankText === undefined ? null : Number.parseInt(rankText, 10),
            promoted: /promoted/i.test(section.textContent ?? ''),
            votes: section.querySelector('[data-test="vote-button"]')?.textContent?.trim() ?? '',
          };
        }),
      );

      const ranked = entries.filter((e) => !e.promoted);
      expect(ranked.length, 'a finished day should list launches').toBeGreaterThan(0);

      // Ranks run 1, 2, 3... with no gaps or repeats.
      expect(ranked.map((e) => e.rank)).toEqual(ranked.map((_, i) => i + 1));

      // Paid placements never take a rank.
      for (const promoted of entries.filter((e) => e.promoted)) {
        expect(promoted.rank).toBeNull();
      }

      // Every row shows a well-formed vote count ("585", "1,001").
      for (const entry of entries) {
        expect(entry.votes).toMatch(/^\d{1,3}(,\d{3})*$/);
      }

      // Deliberately NOT asserted: that vote counts fall as rank rises. They do
      // not — on this day #10 shows 113 votes and #11 shows 115 — because the
      // ranking is not the raw count shown. Logged as EX-12 for product to
      // confirm; asserting it would be a false failure.
    });

    await test.step('a future day shows the "come back later" message, not launches', async () => {
      // Next year is always in the future, whenever this runs.
      const nextYear = new Date().getUTCFullYear() + 1;
      await gotoPage(page, `/leaderboard/daily/${nextYear}/12/31`);

      await expect(mainContent(page).getByText(/look into the future/i)).toBeVisible();
      await expect(launchRows(page)).toHaveCount(0);
    });
  });

  test(
    'rejects an impossible date with 404 instead of rolling it over',
    {
      annotation: {
        type: 'issue',
        description:
          'EX-11: /leaderboard/daily/2026/13/45 returns 200 as "February 14, 2027" with real launches',
      },
    },
    async ({ page }) => {
      // Month 13, day 45. Today the site rolls this over to February 14, 2027
      // and renders real launches from some other day under that heading,
      // while the genuine /2027/2/14 URL correctly says it is in the future.
      const response = await gotoPage(page, '/leaderboard/daily/2026/13/45');
      expect(response, 'navigation should produce a response').not.toBeNull();

      // Known bug: expected to fail until EX-11 is fixed (see voting.spec.ts
      // for how test.fail() behaves when the fix lands).
      test.fail(true, 'Known bug EX-11: remove this line once invalid dates return 404.');

      expect(response?.status()).toBe(404);
    },
  );
});
