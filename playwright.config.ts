import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright configuration for the Product Hunt E2E suite.
 *
 * Product Hunt is a live, third-party production site. Two consequences
 * shape this config:
 *   1. Timeouts are generous. A slow third-party response is not a product
 *      bug, and failing on it would make the suite noisy rather than
 *      informative.
 *   2. Everything needed to diagnose a failure (trace, screenshot, video) is
 *      captured on failure only, because we cannot re-run against a fixed
 *      environment to reproduce it later.
 */

const isCI = Boolean(process.env.CI);

const ALL_PROJECTS = [
  {
    name: 'chrome',
    use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    metadata: { cloudflareChallenge: 'fail' },
  },
  {
    name: 'firefox',
    use: { ...devices['Desktop Firefox'] },
    metadata: { cloudflareChallenge: 'warn' },
  },
  {
    name: 'webkit',
    use: { ...devices['Desktop Safari'] },
    metadata: { cloudflareChallenge: 'warn' },
  },
];

/**
 * E2E_BROWSERS picks the browsers, comma-separated: `E2E_BROWSERS=chrome,firefox`.
 * Unset means all three.
 *
 * Exists because a browser can be unusable on a given machine for reasons
 * that have nothing to do with the product — e.g. on an older macOS,
 * Playwright ships a frozen WebKit build that rejects newer protocol settings
 * ("Unknown setting: PushAPIEnabled") before any test starts. Excluding that
 * browser locally is honest; making the suite pretend it ran is not. CI on
 * Linux runs all three.
 */
const requested = (process.env['E2E_BROWSERS'] ?? '')
  .split(',')
  .map((name) => name.trim().toLowerCase())
  .filter((name) => name.length > 0);

const unknown = requested.filter((name) => !ALL_PROJECTS.some((p) => p.name === name));
if (unknown.length > 0) {
  throw new Error(
    `E2E_BROWSERS has unknown browser(s): ${unknown.join(', ')}. ` +
      `Use any of: ${ALL_PROJECTS.map((p) => p.name).join(', ')}.`,
  );
}

const selectedProjects =
  requested.length === 0 ? ALL_PROJECTS : ALL_PROJECTS.filter((p) => requested.includes(p.name));

/** Overridable so the suite can be pointed at a staging host or a proxy. */
const baseURL = process.env.PRODUCT_HUNT_WEB_URL ?? 'https://www.producthunt.com';

export default defineConfig({
  testDir: './tests/e2e',

  /** Per-test budget: navigation to a live site, plus assertions. */
  timeout: 60_000,

  expect: {
    /** Web-first assertions retry until this elapses before failing. */
    timeout: 15_000,
  },

  /**
   * Fail the CI build if a test was committed with `.only`, which would
   * silently skip the rest of the suite.
   */
  forbidOnly: isCI,

  /**
   * One retry in CI absorbs genuine network flake against a third-party host.
   * No retries locally, so a flaky test stays visible while developing.
   */
  retries: isCI ? 1 : 0,

  /**
   * Tests are independent, so they run in parallel. Capped in CI to stay
   * well inside polite request rates against someone else's production site.
   */
  fullyParallel: true,
  workers: isCI ? 2 : '50%',

  /**
   * The Cloudflare reporter prints a warning block (and GitHub `::warning::`
   * annotations in CI) for every test a non-Chrome browser skipped because of
   * a bot challenge, so those skips are never silent.
   */
  reporter: isCI
    ? [
        ['list'],
        ['html', { open: 'never' }],
        ['github'],
        ['./tests/reporters/cloudflare-warnings.ts'],
      ]
    : [['list'], ['html', { open: 'never' }], ['./tests/reporters/cloudflare-warnings.ts']],

  use: {
    baseURL,

    /** `--headed` overrides this when you want to watch a run. */
    headless: true,

    /** Diagnostics on failure only — cheap runs, full evidence when it matters. */
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',

    /** A single slow action should fail fast rather than eat the test budget. */
    actionTimeout: 15_000,
    navigationTimeout: 45_000,

    /**
     * Ask the page for its reduced-motion presentation. This is an
     * accessibility preference the site is expected to honour, and it also
     * removes a class of flake: Playwright will not click an element whose
     * bounding box is still changing between animation frames.
     */
    reducedMotion: 'reduce',

    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    timezoneId: 'UTC',
    ignoreHTTPSErrors: false,

    /**
     * Product Hunt marks stable hooks with `data-test` (e.g. `vote-button`,
     * `login-screen`), not Playwright's default `data-testid`. Pointing
     * getByTestId() at the site's own attribute keeps those locators readable.
     */
    testIdAttribute: 'data-test',
  },

  /**
   * Cross-browser, with a different Cloudflare policy per browser.
   * `metadata.cloudflareChallenge` is read by `gotoPage()` in
   * tests/e2e/helpers.ts:
   *
   *   'fail' — Google Chrome. The reference browser: real Chrome is what most
   *            visitors run, and it ships the proprietary codecs and components
   *            the open-source Chromium build omits. EVERYTHING must run here,
   *            so a held bot challenge fails the test.
   *   'warn' — Firefox and WebKit. A challenge in these engines reflects how
   *            Cloudflare scores their fingerprint, not a Product Hunt defect,
   *            so the test is skipped with a warning and never fails the build.
   *
   * Which browsers run is chosen by E2E_BROWSERS (see `selectedProjects`).
   */
  projects: selectedProjects,
});
