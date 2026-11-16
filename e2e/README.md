# End-to-end smoke tests (Playwright)

A real Chromium browser clicks through the portal the way a user does, against
the **production image** built from the repo-root `Dockerfile`. This is the
artefact GovPaaS runs. The suite covers the frontend behaviour that the backend
pytest suite can't see: the page loads, a drawing goes on the canvas, Evaluate
shows the right result, and files export and re-import.

| Test (the behaviour it guards) | What would make it fail |
|---|---|
| app loads with the government banner, header and a symbol palette served by the API | frontend not served, `/api/symbols` broken, symbol images not loading |
| the footer links, in DSS order, go to the portal contact email and its feedback form | wrong or reordered footer links, Contact Us email changed, an email link opening an empty tab |
| "Take the survey and download" opens the feedback form in a new tab and still downloads the file | survey link wrong, survey blocking the download |
| "Skip and download" downloads the file, and "Don't ask me again" stops the prompt next time | skip not downloading, the choice not remembered after a reload |
| inserting a template puts a drawing on the canvas and enables the actions | template placement broken, buttons never enable |
| Evaluate runs end to end and reports the known result for the reference drawing | any step of title-block → acknowledgment → `/api/evaluate` → report broken, **or the compliance result changes** |
| Export Metadata downloads a JSON file containing everything that was drawn | download missing, wrong file name, elements or pipes dropped |
| a drawing exported from a template re-imports into a fresh session with nothing lost | export/import round trip loses data, or an exported file no longer imports |
| Clear Canvas, once confirmed, removes the drawing and disables the actions again | Clear doesn't clear |

Every test also fails if the browser logs **any console error**. A CSP
violation, a failed asset load and a React crash all land there.

## Run it

```bash
# 1. Build and start the app under test (repo root). Port 8090, not 8000:
#    the dev stack and other local projects usually hold 8000.
docker build -t drawing-portal:e2e .
docker run -d --name wise-e2e -p 127.0.0.1:8090:8000 drawing-portal:e2e
curl -s http://localhost:8090/api/health          # {"status":"ok",...}

# 2. One-time setup (e2e/)
cd e2e
npm ci
npx playwright install chromium

# 3. Run
npm test                 # the suite, about 20 s
npm run test:headed      # same, with the browser window visible
npm run report           # open the HTML report of the last run

# 4. Clean up
docker rm -f wise-e2e
```

To test a different copy, set `BASE_URL`, e.g. `BASE_URL=http://localhost:5173 npm test`
for the dev server. **Never point it at GovPaaS.** These tests create and
evaluate drawings, and the live service is not a test target.

## When a test fails

1. Read the error. Playwright shows the expected and actual values and the line.
2. Open the trace: `npx playwright show-trace test-results/<test>/trace.zip`.
   It replays every step with a screenshot, the DOM, console and network calls,
   so you can see what the page looked like at the moment it failed.
3. Decide which is wrong, the app or the test. If a change was *meant* to alter
   behaviour (for example, a compliance rule now gives a different result for the
   reference drawing), update the test in the same change and say so in the MR.

## Proving the tests can fail

```bash
npm run mutation-check   # about 1 minute
npm run flake-sweep      # the whole suite 5 times; any failure is a flake to fix
```

`mutation-check` breaks each feature on purpose (a faked server error, a lost
pipe, a skipped click) in a temporary copy of the spec, then confirms the
matching test fails. A test that still passes when its feature is broken
"survives", and needs a stronger assertion. Run it after changing a test.

## How the tests are written (for anyone adding one)

- **Find things the way a user does:** `getByRole('button', { name: 'Evaluate Schematic' })`,
  `getByText(...)`. A role or label is part of the user-visible contract, while
  CSS classes change with styling. Names come from the DOM, not the screen: the
  palette heading *looks* like "WATER SUPPLY", but CSS uppercases "Water Supply".
- **The canvas is pixels.** Konva draws symbols on `<canvas>`, so they aren't
  DOM elements. Tests place drawings through **Browse Templates** (one click on
  the sheet) or **Import Schematic (JSON)**, and check results through the buttons,
  the evaluation report and the downloaded files.
- **No sleeps.** `expect(...)` and actions wait automatically, up to 10 s, for the
  page to reach the asserted state. A fixed `waitForTimeout` is slow when the page
  is fast and flaky when it is slow.
- **Fixed input for pinned results.** `fixtures/two-storey-residential.json` is the
  "2 Storey Residential" template, exported once. The Evaluate test imports it, not
  a mouse-placed template, because elevations (and so the compliance result)
  depend on where the drawing sits on the sheet. It also proves an older saved
  drawing still imports. The file is generated from template data only, with a
  blank title block.
- **Each test starts clean.** Every test gets a new browser context, and a drawing
  lives only in browser memory, so tests can't leak state into each other.

## Not covered yet

- Export Diagram (PDF) and Export to Word: both need a filled title block first.
- Drawing pipes and placing single symbols by mouse.
- Running in CI: planned as a GitLab job using the sidecar pattern of
  `fuzz:blackbox` (see `tasks/test_audit.md`).
