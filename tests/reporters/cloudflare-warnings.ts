import type {
  FullResult,
  Reporter,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

/**
 * Makes Cloudflare challenge skips impossible to miss.
 *
 * In non-Chrome browsers a held challenge skips the test instead of failing
 * it (see `gotoPage` in tests/e2e/helpers.ts). A skip on its own is easy to
 * overlook in a long run, so this reporter collects every one and prints a
 * warning block at the end of the run. On GitHub Actions it also emits
 * `::warning::` commands, which show as yellow annotations on the run summary
 * without failing the build.
 *
 * Must match CLOUDFLARE_ANNOTATION in tests/e2e/helpers.ts. Kept as a literal
 * because a reporter is loaded outside the test runner and should not import
 * test code.
 */
const ANNOTATION_TYPE = 'cloudflare-challenge';

interface Annotation {
  type: string;
  description?: string;
}

interface Hit {
  project: string;
  title: string;
  detail: string;
}

/** GitHub workflow commands treat %, CR and LF specially. */
function escapeForGitHub(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

export default class CloudflareWarningsReporter implements Reporter {
  private readonly hits: Hit[] = [];

  onTestEnd(test: TestCase, result: TestResult): void {
    // Runtime annotations land on the result in newer Playwright versions and
    // on the test case in older ones; read both and de-duplicate.
    const fromResult = (result as { annotations?: Annotation[] }).annotations ?? [];
    const all: Annotation[] = [...test.annotations, ...fromResult];
    const details = new Set(
      all.filter((a) => a.type === ANNOTATION_TYPE).map((a) => a.description ?? ''),
    );

    const project = test.parent.project()?.name ?? 'unknown';
    for (const detail of details) {
      this.hits.push({ project, title: test.title, detail });
    }
  }

  onEnd(_result: FullResult): void {
    if (this.hits.length === 0) return;

    const lines = [
      '',
      `WARNING: Cloudflare bot challenge — ${this.hits.length} test(s) SKIPPED (not failed):`,
      ...this.hits.map((h) => `  [${h.project}] ${h.title}`),
      'These browsers skip on a challenge by design; Chrome would have failed instead.',
      'This is not a Product Hunt defect. See docs/exploratory-testing.md (EX-01).',
      '',
    ];
    console.warn(lines.join('\n'));

    if (process.env['GITHUB_ACTIONS'] === 'true') {
      for (const h of this.hits) {
        const title = escapeForGitHub(`Cloudflare bot challenge (${h.project})`);
        const message = escapeForGitHub(`Skipped "${h.title}": ${h.detail}`);
        console.log(`::warning title=${title}::${message}`);
      }
    }
  }

  /** Lets Playwright keep its own list reporter alongside this one. */
  printsToStdio(): boolean {
    return false;
  }
}
