import { expect, test } from '@playwright/test';
import { openPicker, results, search, stubSearch } from './support';

/**
 * What the picker leaves to the page that embeds it.
 *
 * The page is the host's: its errors, and whether a second copy of the bundle on it can take the
 * element over. These hold the picker to touching neither.
 */

test("an error on the host page stays the host's, uncancelled", async ({ page }) => {
  await stubSearch(page, () => ({ sources: [], results: { class: results([]) } }));
  await openPicker(page);
  const cancelled = await page.evaluate(() => {
    const error = new ErrorEvent('error', { error: new Error('the host failed'), cancelable: true });
    window.dispatchEvent(error);
    const promise = Promise.reject(new Error('the host was refused'));
    promise.catch(() => undefined);
    const rejection = new PromiseRejectionEvent('unhandledrejection', {
      promise,
      reason: new Error('the host was refused'),
      cancelable: true,
    });
    window.dispatchEvent(rejection);
    return { error: error.defaultPrevented, rejection: rejection.defaultPrevented };
  });
  expect(cancelled).toEqual({ error: false, rejection: false });
});

test('a second copy of the bundle leaves the picker to the first, and says so', async ({ page }) => {
  await stubSearch(page, () => ({ sources: [], results: { class: results([]) } }));
  const warnings: string[] = [];
  const failures: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'warning') warnings.push(message.text());
    if (message.type() === 'error') failures.push(message.text());
  });
  page.on('pageerror', (error) => failures.push(error.message));
  await openPicker(page);
  await page.addScriptTag({ url: '/main.js?second-copy', type: 'module' });
  await expect
    .poll(() => warnings)
    .toContain('<cedar-embeddable-term-picker> is already defined; this bundle is not the one serving it.');
  // The first copy still serves the element.
  await search(page, 'melanoma');
  expect(failures).toEqual([]);
});
