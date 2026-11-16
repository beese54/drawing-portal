# Test audit — frontend end-to-end coverage (2026-11-13)

Pattern J (test suite hardener). The metric is "critical user flows that fail
loudly when broken", not coverage %. Before this change, the backend had 193
pytest tests on every push. The frontend had type-check, lint, build and the
import-validation harness, but **nothing exercised behaviour in a browser**.

## Phase 0 — critical-path inventory (frontend, user-facing)

| Path | Entry point | Existing tests before | Assessment |
|---|---|---|---|
| App loads, palette from API | `frontend/src/components/layout/AppLayout.tsx`, `hooks/useSymbols.ts` | NONE (build only) | a CSP or wiring break ships unseen |
| Place a drawing (template) | `components/common/TemplateModal.tsx`, `canvas/DrawingCanvas.tsx:1102` | NONE | |
| Evaluate flow | `components/panel/ActionPanel.tsx` (`runEvaluation`), `AcknowledgmentModal.tsx`, `EvaluationModal.tsx` | backend logic covered by pytest; UI flow NONE | API right but UI wrong would ship |
| Export Metadata (JSON) | `hooks/useMetadataExport.ts` | `metadataBuilder.ts` output checked against the backend schema via `tasks/repro/frontend_metadata_fixture.mjs` + `test_fuzz_inputs.py` | WEAK for the user flow: no button, no download, no check that what was drawn is what was exported |
| Import Schematic (JSON) | `hooks/useJsonImport.ts`, `utils/importValidation.ts` | `tasks/repro/import_validation.repro.mjs` (validation unit harness) | WEAK for the user flow: no file picker, no round trip |
| Clear Canvas | `ActionPanel.tsx` (`handleClear`) | NONE | |
| Export Diagram (PDF) | `utils/pdfVectorExport.ts` | NONE | deferred, see below |
| Export to Word | `EvaluationModal.tsx` → `/api/export/docx` | backend black-box fuzz only | deferred, see below |

## Phase 2 — tests added, with mutation proof

Suite: `e2e/tests/smoke.spec.ts` (Playwright 1.64.1, Chromium, against the
production image). Every test also asserts no browser console errors.
Re-run the proof with `cd e2e && npm run mutation-check`.

| # | Test added | Mutation applied | Failed as expected? |
|---|---|---|---|
| 1 | app loads with banner, header and a symbol palette served by the API | M1: `GET /api/symbols` returns 500 | ✅ palette assertion failed |
| 2 | inserting a template puts a drawing on the canvas and enables the actions | M2: template chosen, never placed on the canvas | ✅ buttons stayed disabled |
| 2 | (afterEach console guard) | M7: page logs a console error | ✅ "browser console errors" |
| 3 | Evaluate runs end to end and reports the known result for the reference drawing | M3: real response altered, Mode of Supply FAIL → PASS | ✅ "2 items need attention" not found |
| 3 | | M3b: `POST /api/evaluate` returns 500 | ✅ status assertion failed |
| 4 | Export Metadata downloads a JSON file containing everything that was drawn | M4: one element fewer in the drawing | ✅ `toHaveLength(226)` failed |
| 5 | a drawing exported from a template re-imports into a fresh session with nothing lost | M5: one pipe removed between export and import | ✅ `toHaveLength` failed |
| 6 | Clear Canvas, once confirmed, removes the drawing and disables the actions again | M6: dialog cancelled instead of confirmed | ✅ buttons stayed enabled |
| 7 | the footer links, in DSS order, go to the portal contact email and its feedback form (added 2026-11-16, 1.5.0) | M8: bundle served with a different Contact Us email | ✅ `href` assertion failed |
| 8 | "Take the survey and download" opens the feedback form in a new tab and still downloads the file (1.5.0) | M10: bundle served with a different form link | ✅ `href` assertion failed |
| 9 | "Skip and download" downloads the file, and "Don't ask me again" stops the prompt next time (1.5.0) | M9: `surveyPromptDismissed` stripped from what the browser saves | ✅ "the survey prompt came back…" |

11/11 mutants caught. No app code was edited for any mutation: they use
Playwright network interception (including rewriting the served JS bundle),
a browser init script, or a changed test step.

**Regression caught, 2026-11-16:** switching the pilot survey prompt on (1.5.0)
broke tests 4 and 5 before the tests were updated: the prompt now stands
between the Export click and the download. The behaviour change was intended,
so the shared `exportMetadata` helper now answers the prompt, and tests 8–9 pin
the prompt itself.

Pinned result for the reference drawing (`e2e/fixtures/two-storey-residential.json`,
226 elements / 132 pipes): **2 FAIL, 6 PASS**. The FAILs are *Mode of Supply* and
*Highest Direct Supply Fitting Marker*. A deliberate rule change that alters this
must update the test in the same MR.

## Phase 3 — flake sweep

`npm run flake-sweep` (5 × 6 tests): **30/30 passed**. No flakes.
Re-run 2026-11-16 with 9 tests: **45/45 passed**.

## Found while testing (not fixed here — no production code changed)

- **A11y:** the Sheet Setup and other modal dialogs have no `role="dialog"` /
  `aria-modal`, and their titles are styled `<div>`s rather than headings, so
  screen readers don't announce them as dialogs. Tests locate them by text instead.
- **Port clash:** the e2e default is `localhost:8090`. Port 8000 on this laptop is
  held by another project, and a suite pointed there would test the wrong app.
  `openApp` also asserts the page title text as a guard.

## Deferred (blast radius, highest first)

1. **Run the suite in CI**: GitLab job in the `dast` stage, image
   `mcr.microsoft.com/playwright:v1.64.1-noble`, app as a sidecar service (same
   pattern as `fuzz:blackbox`). Until then it is a manual pre-release check.
2. **Export Diagram (PDF)**: needs the title block filled through Sheet Setup;
   assert the download starts with `%PDF`.
3. **Export to Word** from the evaluation report: assert a valid .docx (zip) downloads.
4. **Mouse drawing**: place a single symbol and draw a pipe (canvas coordinates).
