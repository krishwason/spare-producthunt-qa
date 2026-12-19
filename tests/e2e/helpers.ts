/**
 * Shared E2E helpers.
 *
 * Three jobs that every spec needs and none should duplicate:
 *   1. Surviving Product Hunt's bot challenge honestly: fail in Chrome,
 *      skip with a warning in every other browser.
 *   2. Dismissing a consent overlay only when one is actually present.
 *   3. Opening a product page without depending on a click landing on a
 *      card that is still moving.
 */

import { expect, test, type Page, type Response } from '@playwright/test';

/**
 * Product Hunt is fronted by Cloudflare. An automated browser is served an
 * interstitial challenge instead of the page (HTTP 403, document title
 * "Just a moment...").
 *
 * This is the site owner's deliberate control. The correct engineering
 * response is to report it, not to defeat it, so the suite detects the
 * challenge and reports it according to the browser's policy (below):
 *
 *   - Chrome FAILS. It is the reference browser, and a green Chrome run must
 *     mean every test really executed.
 *   - Any other browser SKIPS WITH A WARNING. A failure there would assert
 *     "Product Hunt is broken", which is untrue, and would train the team to
 *     ignore a red suite. A warned skip says "this check could not be
 *     performed" — which is exactly what happened.
 */
const CHALLENGE_TITLE = /just a moment|attention required|checking your browser/i;

function looksChallenged(title: string, url: string): boolean {
  return CHALLENGE_TITLE.test(title) || url.includes('__cf_chl');
}

/**
 * How long to let Cloudflare's own verification finish before giving up.
 *
 * This window exists because of a real bug found in an earlier version of
 * this helper. The challenge page renders in stages:
 *
 *     "Performing security verification"
 *     "Verification successful. Waiting for www.producthunt.com to respond"
 *
 * The old code read the title immediately at `domcontentloaded`, saw
 * "Just a moment...", and skipped before the verification had a chance to
 * complete — so a run that would have succeeded was reported as blocked.
 * That produced a confusing mix of passes and skips across runs.
 *
 * This is NOT a bypass. Nothing here spoofs a fingerprint, patches the
 * browser, or answers a challenge. It waits for a navigation the browser is
 * already performing, which is what any client does.
 */
const CHALLENGE_SETTLE_MS = 20_000;

async function waitOutChallenge(page: Page): Promise<void> {
  await page
    .waitForFunction(
      (pattern: string) => !new RegExp(pattern, 'i').test(document.title),
      CHALLENGE_TITLE.source,
      { timeout: CHALLENGE_SETTLE_MS, polling: 250 },
    )
    // Timing out here is an expected outcome, not an error: it means the
    // challenge held. The caller decides what to do, via looksChallenged().
    .catch(() => undefined);
}

/**
 * RECORDED MODE — `bun run test:e2e:recorded`
 *
 * Replays a HAR captured by a human in their ordinary browser
 * (DevTools -> Network -> "Save all as HAR with content"). Playwright serves
 * every request from that file, so Cloudflare is never contacted at all.
 *
 * This is not a bypass either: no request reaches Product Hunt. It is the
 * same principle as a cassette in API testing, and it is how this suite's
 * locators can be verified deterministically against real markup.
 *
 * `notFound: 'abort'` keeps the replay strictly offline. Anything missing
 * from the recording fails loudly rather than silently falling through to
 * the network, which would reintroduce both the challenge and the flakiness.
 */
const HAR_PATH = process.env['PH_HAR'];

/** Each test gets a fresh page; this stops double-registration within one. */
const harEnabledPages = new WeakSet<Page>();

async function enableHarReplay(page: Page): Promise<void> {
  if (HAR_PATH === undefined || harEnabledPages.has(page)) return;
  await page.routeFromHAR(HAR_PATH, { update: false, notFound: 'abort' });
  harEnabledPages.add(page);
}

/**
 * What a project does when Cloudflare's challenge holds. Set per project in
 * `playwright.config.ts` via `metadata.cloudflareChallenge`:
 *
 *   'fail' — Chrome, the reference browser. Every test must actually run
 *            there, so a challenge is a failure: a green Chrome run must mean
 *            the whole suite was exercised, never "mostly skipped".
 *   'warn' — Every other browser. A challenge says nothing about Product Hunt
 *            (Cloudflare scores some engines' fingerprints differently), so the
 *            test is SKIPPED with a warning. It never turns the build red, and
 *            the warning is surfaced by tests/reporters/cloudflare-warnings.ts.
 *
 * A project that does not declare a policy gets 'warn', so adding a new
 * browser can never make the suite fail for a reason outside the product.
 */
export type ChallengePolicy = 'fail' | 'warn';

/** Annotation type the warning reporter collects. */
export const CLOUDFLARE_ANNOTATION = 'cloudflare-challenge';

function challengePolicy(): ChallengePolicy {
  const declared: unknown = test.info().project.metadata['cloudflareChallenge'];
  return declared === 'fail' ? 'fail' : 'warn';
}

/**
 * Navigate to `path` and give any Cloudflare challenge a bounded chance to
 * clear. If it holds, apply the project's policy (see ChallengePolicy):
 * fail in Chrome, skip with a warning in any other browser.
 *
 * Returns the navigation response for callers that assert on its status.
 */
export async function gotoPage(page: Page, path: string): Promise<Response | null> {
  // Must be registered before navigation, or the first request escapes.
  await enableHarReplay(page);

  // A challenge page can hold `domcontentloaded` until navigationTimeout. That
  // timeout must not fail the test before the challenge policy below runs, so
  // it is caught here and rethrown only if the page is NOT a challenge.
  let response: Response | null = null;
  let navigationError: unknown;
  try {
    response = await page.goto(path, { waitUntil: 'domcontentloaded' });
  } catch (error) {
    navigationError = error;
  }
  const status = response?.status() ?? 0;

  const titleAfterGoto = await page.title().catch(() => '');
  if (navigationError !== undefined && !looksChallenged(titleAfterGoto, page.url())) {
    throw navigationError;
  }

  if (looksChallenged(titleAfterGoto, page.url())) {
    // navigationTimeout (45s) + this settle window (20s) is longer than the
    // 60s test timeout. Without this, a held challenge ended as "Test timeout
    // of 60000ms exceeded" before the policy below could report it. Extend
    // the budget by exactly the time this helper is about to spend.
    test.info().setTimeout(test.info().timeout + CHALLENGE_SETTLE_MS);
    await waitOutChallenge(page);
  }

  const title = await page.title();
  if (!looksChallenged(title, page.url())) return response;

  const project = test.info().project.name;
  const detail =
    `Cloudflare bot challenge held for "${path}" in ${project} ` +
    `(HTTP ${status}, title "${title}") after ${CHALLENGE_SETTLE_MS / 1000}s.`;

  if (challengePolicy() === 'fail') {
    throw new Error(
      `${detail} The ${project} project is configured to run every test, so this ` +
        'is a failure. It is not a Product Hunt defect (see docs/exploratory-testing.md, ' +
        'EX-01); run from a network Cloudflare trusts, or use `bun run test:e2e:recorded`.',
    );
  }

  test.info().annotations.push({ type: CLOUDFLARE_ANNOTATION, description: detail });
  console.warn(`WARNING: ${detail} Test skipped, not failed.`);
  test.skip(true, `WARNING: ${detail} Skipped instead of failed in ${project}.`);
  return response;
}

/**
 * Dismiss a cookie/consent overlay **only when one is present**.
 *
 * Note the deliberate `count()` before `isVisible()`: this must not spend the
 * test's time budget waiting for a banner that may never appear. No arbitrary
 * timeout is involved either way.
 */
export async function dismissConsentIfPresent(page: Page): Promise<void> {
  const consentButton = page
    .getByRole('button', { name: /accept|agree|got it|allow all/i })
    .first();

  if ((await consentButton.count()) > 0 && (await consentButton.isVisible())) {
    await consentButton.click();
    await expect(consentButton).toBeHidden();
  }
}

/**
 * The site's primary navigation.
 *
 * Addressed by its accessible name rather than by position. The page exposes
 * more than one navigation landmark, so `.first()` was an assumption about
 * document order; "Main Navigation" is a contract the site publishes to
 * screen readers, and it is the same thing an assistive-tech user relies on.
 */
export function primaryNav(page: Page) {
  return page.getByRole('navigation', { name: /main navigation/i });
}

/**
 * The page's main content region.
 *
 * Everything that asserts on page *content* goes through this, and that is
 * not stylistic. The site's header contains a mega-menu holding dozens of
 * links that match the same href patterns as the real content — for example
 * `/categories/ai-workflow-automation` appears both in the collapsed menu
 * and in the page body. An unscoped `a[href^="/categories/"]`.first() picks
 * the menu copy, because it comes first in document order, and then fails
 * `toBeVisible()` because the menu is closed:
 *
 *     28 x locator resolved to <a href="/categories/ai-workflow-automation">
 *          - unexpected value "hidden"
 *
 * That produced an intermittent failure that looked like site flakiness and
 * was really an unscoped selector. Scoping to the `main` landmark is both
 * the fix and the more semantic locator.
 */
export function mainContent(page: Page) {
  return page.getByRole('main');
}

/** Every product card in the page's main content. */
export function productLinks(page: Page) {
  return mainContent(page).locator('a[href^="/products/"]');
}

/**
 * Open the first product on the board and return its slug path.
 *
 * Reads the href and navigates, rather than clicking the card. That is a
 * deliberate response to observed behaviour, not a shortcut:
 *
 *     locator resolved to <a href="/products/revolte">...</a>
 *     attempting click action
 *       - waiting for element to be visible, enabled and stable
 *     TimeoutError: locator.click: Timeout 15000ms exceeded
 *
 * Playwright requires an element to report the same bounding box across two
 * consecutive animation frames before it will click. The homepage feed does
 * not reach that rest state within 15s. The link itself is perfectly valid —
 * it resolved — so the click was never the thing under test here. These
 * tests assert that a product page opens and renders, and navigating by the
 * link's own href tests exactly that, deterministically.
 *
 * `navigation.spec.ts` still exercises a real click, so click-through
 * coverage is not lost.
 */
export async function openFirstProduct(page: Page): Promise<string> {
  const first = productLinks(page).first();
  await expect(first).toBeVisible();

  const href = await first.getAttribute('href');
  expect(href, 'homepage product card should carry an href').toBeTruthy();

  // Through gotoPage, so a challenge on the second page follows the same policy.
  await gotoPage(page, href as string);
  await expect(page).toHaveURL(/\/products\/[^/]+/);

  return href as string;
}
