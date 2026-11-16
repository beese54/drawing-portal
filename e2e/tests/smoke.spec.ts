import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import {
  collectPageErrors,
  contentActions,
  exportMetadata,
  insertTemplate,
  openApp,
  readDownload,
  surveyPrompt,
  whenVisible,
} from './helpers';

/**
 * Smoke suite: the flows a user relies on, driven through a real browser
 * against the built production image. Each test names the behaviour it guards
 * and was shown to FAIL when that behaviour is broken (tasks/test_audit.md).
 */

// A drawing exported once from the "2 Storey Residential" template and kept in
// the repo. The evaluation test uses this file rather than placing the template
// by mouse: elevation (and so the compliance result) depends on where the
// drawing sits, and a fixed file keeps that independent of the page layout.
// It also proves an older saved drawing still imports.
const FIXTURE = fileURLToPath(new URL('../fixtures/two-storey-residential.json', import.meta.url));
const FIXTURE_ELEMENTS = 226;
const FIXTURE_PIPES = 132;

// The portal's own contact channels, written out here rather than imported
// from the app: the test states what SHOULD ship, independently of the code.
const FEEDBACK_FORM = 'https://go.gov.sg/wise-feedback-form';
const CONTACT_EMAIL = 'ow_zhao_hui@pub.gov.sg';

/** Click Export Metadata and get to the survey prompt, accepting the
 *  unconnected-port warning on the way if the drawing triggers it. */
async function openSurveyPrompt(page: import('@playwright/test').Page) {
  const prompt = surveyPrompt(page);
  await page.getByRole('button', { name: 'Export Metadata (JSON)' }).click();
  const exportAnyway = page.getByRole('button', { name: 'Export Anyway' });
  await expect(exportAnyway.or(prompt.dialog)).toBeVisible();
  if (await exportAnyway.isVisible()) await exportAnyway.click();
  await expect(prompt.dialog).toBeVisible();
  return prompt;
}

async function importSchematic(page: import('@playwright/test').Page, file: string) {
  // The button builds a hidden <input type="file"> on the fly; Playwright
  // catches the native file dialog it would open and answers it.
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Import Schematic (JSON)' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(file);
}

let pageErrors: string[];

test.beforeEach(async ({ page }) => {
  pageErrors = collectPageErrors(page);
  await openApp(page);
});

// Every test also asserts the browser logged no errors: CSP violations, failed
// asset loads and React crashes all show up there.
test.afterEach(() => {
  expect(pageErrors, 'browser console errors').toEqual([]);
});

test('app loads with the government banner, header and a symbol palette served by the API', async ({ page }) => {
  await expect(page.getByText('A Singapore Government Agency Website')).toBeVisible();
  await expect(page.getByRole('button', { name: 'User Guide' })).toBeVisible();
  // The palette is built from GET /api/symbols, so this proves the browser,
  // the static frontend and the API are wired together.
  // (The heading shows in capitals through CSS; its accessible name is "Water Supply".)
  await expect(page.getByRole('button', { name: /Water Supply/ })).toBeVisible();
  // Not just the label: the symbol's picture (GET /api/symbols/{id}/image) must
  // have actually loaded. A broken image has naturalWidth 0.
  const gateValve = page.getByRole('img', { name: 'Gate Valve' });
  await expect(gateValve).toBeVisible();
  await expect.poll(() => gateValve.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  // Nothing drawn yet, so every content action starts disabled.
  for (const action of contentActions(page)) await expect(action).toBeDisabled();
});

test('the footer links, in DSS order, go to the portal contact email and its feedback form', async ({ page }) => {
  const footer = page.getByRole('navigation', { name: 'Footer' });
  await expect(footer.getByRole('link')).toHaveText([
    'Contact Us', 'Feedback', 'Report Vulnerability', 'Privacy Statement', 'Terms of Use',
  ]);

  // An email link opens the mail app; it must not open an empty new tab.
  const contact = footer.getByRole('link', { name: /^Contact Us/ });
  await expect(contact).toHaveAttribute('href', `mailto:${CONTACT_EMAIL}`);
  await expect(contact).not.toHaveAttribute('target');
  await expect(contact).toHaveAccessibleName(`Contact Us — email ${CONTACT_EMAIL}`);

  // A web link opens in a new tab, so the unsaved drawing stays open here.
  const feedback = footer.getByRole('link', { name: /^Feedback/ });
  await expect(feedback).toHaveAttribute('href', FEEDBACK_FORM);
  await expect(feedback).toHaveAttribute('target', '_blank');
});

test('"Take the survey and download" opens the feedback form in a new tab and still downloads the file', async ({ page, context }) => {
  // Never contact the real form from a test: answer the new tab locally.
  await context.route('https://go.gov.sg/**', (route) => route.fulfill({ body: 'feedback form (stub)' }));
  await importSchematic(page, FIXTURE);
  const prompt = await openSurveyPrompt(page);
  await expect(prompt.take).toHaveAttribute('href', FEEDBACK_FORM);

  const [popup, download] = await Promise.all([
    page.waitForEvent('popup'),
    page.waitForEvent('download'),
    prompt.take.click(),
  ]);
  expect(popup.url()).toBe(FEEDBACK_FORM);
  const { json } = await readDownload(download);
  expect(json.elements).toHaveLength(FIXTURE_ELEMENTS);
  await expect(prompt.dialog).toBeHidden();
});

test('"Skip and download" downloads the file, and "Don\'t ask me again" stops the prompt next time', async ({ page }) => {
  await importSchematic(page, FIXTURE);
  const prompt = await openSurveyPrompt(page);
  await prompt.dontAskAgain.check();
  const [first] = await Promise.all([page.waitForEvent('download'), prompt.skip.click()]);
  expect((await readDownload(first)).json.elements).toHaveLength(FIXTURE_ELEMENTS);

  // Second export, after a reload: the choice is remembered in this browser,
  // so the file must download with no prompt. (The drawing and the closed
  // Sheet Setup are remembered too, so the page comes back ready to export.)
  // Not via exportMetadata(): that helper would quietly answer a prompt.
  await page.reload();
  const exportButton = page.getByRole('button', { name: 'Export Metadata (JSON)' });
  await expect(exportButton).toBeEnabled();
  const downloadPromise = page.waitForEvent('download');
  await exportButton.click();
  const exportAnyway = page.getByRole('button', { name: 'Export Anyway' });
  let next = await firstOf(downloadPromise, exportAnyway, prompt.dialog);
  if (next === 'warning') {
    await exportAnyway.click();
    next = await firstOf(downloadPromise, exportAnyway, prompt.dialog);
  }
  expect(next, 'the survey prompt came back despite "Don\'t ask me again"').toBe('download');
  expect((await readDownload(await downloadPromise)).json.elements).toHaveLength(FIXTURE_ELEMENTS);
});

/** Which happens first after an export click: the download, the port warning, or the survey prompt. */
function firstOf(
  download: Promise<unknown>,
  warning: import('@playwright/test').Locator,
  survey: import('@playwright/test').Locator,
) {
  return Promise.race([
    download.then(() => 'download' as const),
    whenVisible(warning, 'warning' as const),
    whenVisible(survey, 'survey' as const),
  ]);
}

test('inserting a template puts a drawing on the canvas and enables the actions', async ({ page }) => {
  for (const action of contentActions(page)) await expect(action).toBeDisabled();
  await insertTemplate(page);
  for (const action of contentActions(page)) await expect(action).toBeEnabled();
});

test('Evaluate runs end to end and reports the known result for the reference drawing', async ({ page }) => {
  await importSchematic(page, FIXTURE);
  await page.getByRole('button', { name: 'Evaluate Schematic' }).click();

  // The reference drawing has a blank title block; the user may evaluate anyway.
  await page.getByRole('button', { name: 'Evaluate Anyway' }).click();

  // The LP/PE acknowledgment: Evaluate stays disabled until it is ticked.
  const confirm = page.getByRole('button', { name: 'Confirm & Evaluate' });
  await expect(confirm).toBeDisabled();
  for (const box of await page.getByRole('checkbox').all()) await box.check();
  await expect(confirm).toBeEnabled();

  const evaluate = page.waitForResponse((r) => r.url().endsWith('/api/evaluate'));
  await confirm.click();
  expect((await evaluate).status()).toBe(200);

  // Pinned outcome. If a rule change is MEANT to alter this, update the numbers
  // here in the same change, so the reviewer sees the result move on purpose.
  await expect(page.getByText('WSI Compliance Evaluation')).toBeVisible();
  await expect(page.getByText('2 items need attention')).toBeVisible();
  await expect(page.getByText('2 FAIL', { exact: true })).toBeVisible();
  await expect(page.getByText('6 PASS', { exact: true })).toBeVisible();
  await expect(page.getByText('Mode of Supply', { exact: true })).toBeVisible();
  await expect(page.getByText('Highest Direct Supply Fitting Marker', { exact: true })).toBeVisible();
});

test('Export Metadata downloads a JSON file containing everything that was drawn', async ({ page }) => {
  await importSchematic(page, FIXTURE);
  const { download, json } = await exportMetadata(page);

  expect(download.suggestedFilename()).toMatch(/^schematic_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.json$/);
  expect(json.schema_version).toBe('1.0');
  expect(json.elements).toHaveLength(FIXTURE_ELEMENTS);
  expect(json.pipes).toHaveLength(FIXTURE_PIPES);
});

test('a drawing exported from a template re-imports into a fresh session with nothing lost', async ({ page, browser }, testInfo) => {
  await insertTemplate(page);
  const { download, json: exported } = await exportMetadata(page);
  const file = testInfo.outputPath('round-trip.json');
  await download.saveAs(file);

  // A brand-new browser context: no memory of the first drawing.
  const freshContext = await browser.newContext();
  const fresh = await freshContext.newPage();
  const freshErrors = collectPageErrors(fresh);
  await openApp(fresh);
  for (const action of contentActions(fresh)) await expect(action).toBeDisabled();

  await importSchematic(fresh, file);
  for (const action of contentActions(fresh)) await expect(action).toBeEnabled();
  const { json: reExported } = await exportMetadata(fresh);
  expect(reExported.elements).toHaveLength(exported.elements.length);
  expect(reExported.pipes).toHaveLength(exported.pipes.length);
  expect(freshErrors, 'console errors in the fresh session').toEqual([]);
  await freshContext.close();
});

test('Clear Canvas, once confirmed, removes the drawing and disables the actions again', async ({ page }) => {
  await insertTemplate(page);
  await page.getByRole('button', { name: 'Clear Canvas' }).click();
  // The confirmation dialog's own button is also labelled "Clear".
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  for (const action of contentActions(page)) await expect(action).toBeDisabled();
});
