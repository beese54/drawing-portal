import { expect, type Page, type Download, type Locator } from '@playwright/test';
import { readFile } from 'node:fs/promises';

/** The template every flow test draws with: it has fittings, pipes and
 *  fixtures, so Evaluate and Export both have real content to work on. */
export const TEMPLATE_NAME = '2 Storey Residential';

/**
 * Collects console errors and uncaught exceptions for the whole test.
 * A Content-Security-Policy violation, a failed asset load and a React crash
 * all surface here, so `expect(errors).toEqual([])` is a cheap, broad check.
 * Warnings are ignored (Konva logs a harmless layer-count warning).
 */
export function collectPageErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  return errors;
}

/** Open the app and get past the Sheet Setup dialog it shows on first load. */
export async function openApp(page: Page): Promise<void> {
  await page.goto('/');
  // Guard: fail fast and clearly if BASE_URL points at some other app.
  await expect(page.getByText('Schematic Drawing Portal', { exact: true })).toBeVisible();
  // The dialog's title is a styled <div>, not a heading, and the dialog has no
  // role="dialog" — so it is found by its exact text. (Accessibility gap noted
  // in tasks/test_audit.md; if the app gains proper roles, prefer getByRole.)
  const sheetSetupTitle = page.getByText('Sheet Setup', { exact: true });
  await expect(sheetSetupTitle).toBeVisible();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(sheetSetupTitle).toBeHidden();
}

/**
 * The drawing is a Konva <canvas>, so symbols are pixels, not DOM elements.
 * Place content the way a user does without precise drawing: pick a template,
 * then click once on the sheet to drop it there.
 */
export async function insertTemplate(page: Page, name = TEMPLATE_NAME): Promise<void> {
  await page.getByRole('button', { name: 'Browse Templates' }).click();
  await expect(page.getByRole('heading', { name: 'Choose a Template' })).toBeVisible();
  // The card is the smallest block holding both the template's name and its button.
  const card = page
    .locator('div')
    .filter({ hasText: name })
    .filter({ has: page.getByRole('button', { name: 'Insert Template' }) })
    .last();
  await card.getByRole('button', { name: 'Insert Template' }).click();

  const placeHint = page.getByText(`Click canvas to place: ${name}`);
  await expect(placeHint).toBeVisible();
  await clickSheetCentre(page);
  await expect(placeHint).toBeHidden();
}

/** Click near the middle of the drawing sheet (left of the title block). */
export async function clickSheetCentre(page: Page): Promise<void> {
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('drawing canvas not found');
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.5);
}

/** The action buttons that only make sense once the drawing has content. */
export function contentActions(page: Page) {
  return [
    page.getByRole('button', { name: 'Evaluate Schematic' }),
    page.getByRole('button', { name: 'Export Metadata (JSON)' }),
    page.getByRole('button', { name: 'Export Diagram (PDF)' }),
    page.getByRole('button', { name: 'Clear Canvas' }),
  ];
}

/** Shape of the exported metadata file that these tests rely on. */
export interface ExportedSchematic {
  elements: unknown[];
  pipes: unknown[];
  [key: string]: unknown;
}

/** Resolves with `value` once the locator is visible; never rejects (a wait
 *  still pending when the test ends must not surface as an error). */
export function whenVisible<T>(locator: Locator, value: T): Promise<T> {
  return locator.waitFor().then(() => value, () => new Promise<T>(() => {}));
}

/** The pilot survey prompt shown before the JSON download (SurveyPrompt.tsx). */
export function surveyPrompt(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Help us improve the portal' });
  return {
    dialog,
    skip: dialog.getByRole('button', { name: 'Skip and download' }),
    take: dialog.getByRole('link', { name: /Take the survey and download/ }),
    dontAskAgain: dialog.getByRole('checkbox', { name: "Don't ask me again on this computer" }),
  };
}

/**
 * Click Export Metadata (JSON) and step through what can come between the
 * click and the download, without choosing for the user beyond that:
 *  - an unconnected-port warning: accept with "Export Anyway";
 *  - the pilot survey prompt: answer "Skip and download".
 * Tests that are ABOUT the survey drive it themselves; for every other test it
 * is just a step on the way to the file.
 */
export async function exportMetadata(page: Page): Promise<{ download: Download; json: ExportedSchematic }> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export Metadata (JSON)' }).click();
  const exportAnyway = page.getByRole('button', { name: 'Export Anyway' });
  const { skip } = surveyPrompt(page);
  for (;;) {
    const next = await Promise.race([
      downloadPromise.then(() => 'download' as const),
      whenVisible(exportAnyway, 'warning' as const),
      whenVisible(skip, 'survey' as const),
    ]);
    if (next === 'download') break;
    await (next === 'warning' ? exportAnyway : skip).click();
  }
  return readDownload(await downloadPromise);
}

/** Parse a downloaded schematic JSON file. */
export async function readDownload(download: Download): Promise<{ download: Download; json: ExportedSchematic }> {
  const json = JSON.parse(await readFile(await download.path(), 'utf8')) as ExportedSchematic;
  return { download, json };
}
