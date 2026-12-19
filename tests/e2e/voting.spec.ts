import { expect, test } from '@playwright/test';

import { dismissConsentIfPresent, gotoPage, openFirstProduct } from './helpers.ts';

/**
 * Voting: P0. Votes decide the daily ranking, which is the product's core
 * promise to makers. An anonymous visitor must be sent to sign up, and must
 * not see a vote that was never recorded.
 *
 * KNOWN BUG — EX-10 in docs/exploratory-testing.md. A signed-out click on
 * Upvote opens the sign-up modal, but the button still flips to
 * "Upvoted • N+1 points" behind it, and stays that way after the modal is
 * closed, until a full reload. The UI updates optimistically and never rolls
 * back when the request is refused.
 *
 * The test asserts the CORRECT behaviour and is marked `test.fail()` from the
 * point where the bug bites. So:
 *   - today it reports as "expected to fail" and the suite stays green;
 *   - when the bug is fixed it "unexpectedly passes", which fails the run and
 *     tells whoever fixed it to delete the `test.fail()` line.
 */
test.describe('Voting', () => {
  test(
    'anonymous upvote asks the visitor to sign up and records no vote',
    {
      annotation: {
        type: 'issue',
        description:
          'EX-10: signed-out upvote leaves a phantom "Upvoted" state until reload',
      },
    },
    async ({ page }) => {
      await gotoPage(page, '/');
      await dismissConsentIfPresent(page);
      await openFirstProduct(page);

      // A product page has several vote buttons: the product's own
      // ("Upvote • 353 points"), bare counters for the product's earlier
      // launches ("270", "280"), and comment/forum votes. Which comes first in
      // the DOM depends on the viewport — at 1280px an earlier launch's "270"
      // did — so match the one that carries "points", which only the
      // product's own button does.
      //
      // Deliberately NOT scoped to mainContent(): at the suite's 1440px
      // viewport the product's own button sits in a sidebar OUTSIDE <main>
      // (narrower viewports render it inside <main>). Scoped, the locator found
      // nothing and the precondition failed with "element(s) not found".
      // `visible: true` keeps a hidden responsive copy from being picked.
      const vote = page
        .getByTestId('vote-button')
        .filter({ hasText: /points/i, visible: true })
        .first();

      // `(?!d)` makes "Upvote" match but "Upvoted" not.
      await expect(vote, 'precondition: an anonymous visitor has not voted').toHaveText(
        /^Upvote(?!d)/,
      );

      await vote.click();

      await test.step('the sign-up gate opens', async () => {
        const signUp = page.getByTestId('login-screen');
        await expect(signUp).toBeVisible();
        await expect(signUp.getByRole('heading', { name: /sign up to vote/i })).toBeVisible();
      });

      await test.step('the gate can be dismissed with Escape', async () => {
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('modal')).toBeHidden();
      });

      // Everything up to here is expected to pass. Only what follows is the bug.
      test.fail(true, 'Known bug EX-10: remove this line once the phantom vote is fixed.');

      await test.step('no vote is shown for the anonymous visitor', async () => {
        // Asserts the label, not the count: real visitors can upvote while the
        // test runs, so the count is not a stable signal. The label is.
        await expect(vote).toHaveText(/^Upvote(?!d)/, { timeout: 5_000 });
      });
    },
  );
});
