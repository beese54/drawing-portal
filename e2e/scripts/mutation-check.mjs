// Mutation check: proves each smoke test can actually fail.
//
// A test that passes is only worth something if it would FAIL when the thing it
// guards breaks. For each mutant below, this script writes a temporary copy of
// tests/smoke.spec.ts with one deliberate break (a faked server error, a lost
// pipe, a skipped click), runs only the targeted test, and expects it to FAIL.
// No app code is touched; the copy is deleted after each run.
//
// Usage (app under test running, as for `npm test`):  npm run mutation-check
// Exit code 1 if any mutant SURVIVES — that test needs a stronger assertion.
// If a mutant reports "anchor missing", smoke.spec.ts changed: update its
// `from` text here so the mutation still applies.
import { readFileSync, writeFileSync, rmSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const e2e = join(dirname(fileURLToPath(import.meta.url)), '..');
const spec = readFileSync(join(e2e, 'tests', 'smoke.spec.ts'), 'utf8');

const mutants = [
  {
    id: 'M1', test: 'app loads',
    what: 'GET /api/symbols returns 500 (API not wired / broken)',
    from: '  pageErrors = collectPageErrors(page);\n  await openApp(page);',
    to: "  pageErrors = collectPageErrors(page);\n  await page.route('**/api/symbols', (r) => r.fulfill({ status: 500, body: '' }));\n  await openApp(page);",
  },
  {
    id: 'M2', test: 'inserting a template',
    what: 'template chosen but never lands on the canvas (no canvas click)',
    from: "  await insertTemplate(page);\n  for (const action of contentActions(page)) await expect(action).toBeEnabled();",
    to: "  await page.getByRole('button', { name: 'Browse Templates' }).click();\n  await page.getByRole('button', { name: 'Insert Template' }).first().click();\n  for (const action of contentActions(page)) await expect(action).toBeEnabled();",
  },
  {
    id: 'M3', test: 'Evaluate runs end to end',
    what: 'backend silently stops flagging Mode of Supply (FAIL -> PASS in a real response)',
    from: "  await importSchematic(page, FIXTURE);\n  await page.getByRole('button', { name: 'Evaluate Schematic' }).click();",
    to: "  await page.route('**/api/evaluate', async (route) => {\n    const res = await route.fetch();\n    const body = await res.json();\n    body.check2_supply_mode.status = 'PASS';\n    body.check2_supply_mode.issues = [];\n    await route.fulfill({ response: res, json: body });\n  });\n  await importSchematic(page, FIXTURE);\n  await page.getByRole('button', { name: 'Evaluate Schematic' }).click();",
  },
  {
    id: 'M3b', test: 'Evaluate runs end to end',
    what: 'POST /api/evaluate returns 500',
    from: "  await importSchematic(page, FIXTURE);\n  await page.getByRole('button', { name: 'Evaluate Schematic' }).click();",
    to: "  await page.route('**/api/evaluate', (r) => r.fulfill({ status: 500, body: 'boom' }));\n  await importSchematic(page, FIXTURE);\n  await page.getByRole('button', { name: 'Evaluate Schematic' }).click();",
  },
  {
    id: 'M4', test: 'Export Metadata downloads',
    what: 'one element lost between canvas and exported file',
    from: "const FIXTURE = fileURLToPath(new URL('../fixtures/two-storey-residential.json', import.meta.url));",
    to: "import { readFileSync as _r, writeFileSync as _w } from 'node:fs';\nconst _src = fileURLToPath(new URL('../fixtures/two-storey-residential.json', import.meta.url));\nconst FIXTURE = _src.replace('.json', '.mutant.json');\n{ const j = JSON.parse(_r(_src, 'utf8')); j.elements.pop(); _w(FIXTURE, JSON.stringify(j)); }",
  },
  {
    id: 'M5', test: 're-imports into a fresh session',
    what: 'a pipe lost on the way out and back in (lossy round trip)',
    from: "  await download.saveAs(file);\n",
    to: "  await download.saveAs(file);\n  { const fs = await import('node:fs'); const j = JSON.parse(fs.readFileSync(file, 'utf8')); j.pipes.pop(); fs.writeFileSync(file, JSON.stringify(j)); }\n",
  },
  {
    id: 'M6', test: 'Clear Canvas',
    what: 'Clear does nothing (dialog dismissed instead)',
    from: "  await page.getByRole('button', { name: 'Clear', exact: true }).click();",
    to: "  await page.getByRole('button', { name: 'Cancel', exact: true }).click();",
  },
  {
    id: 'M7', test: 'inserting a template',
    what: 'the page logs a console error (the afterEach guard)',
    from: "  await insertTemplate(page);\n  for (const action of contentActions(page)) await expect(action).toBeEnabled();",
    to: "  await insertTemplate(page);\n  await page.evaluate(() => console.error('simulated CSP violation'));\n  for (const action of contentActions(page)) await expect(action).toBeEnabled();",
  },
  // M8 and M10 rewrite the app's JavaScript bundle as the browser receives it,
  // the same as shipping a build with the wrong value in it.
  {
    id: 'M8', test: 'footer links, in DSS order',
    what: 'the build ships the wrong Contact Us email',
    from: '  pageErrors = collectPageErrors(page);\n  await openApp(page);',
    to: "  pageErrors = collectPageErrors(page);\n  await page.route('**/assets/*.js', async (route) => {\n    const res = await route.fetch();\n    await route.fulfill({ response: res, body: (await res.text()).replaceAll('ow_zhao_hui@pub.gov.sg', 'someone.else@pub.gov.sg') });\n  });\n  await openApp(page);",
  },
  {
    id: 'M9', test: 'stops the prompt next time',
    what: '"Don\'t ask me again" not saved in the browser (missing from the persist allowlist)',
    from: '  pageErrors = collectPageErrors(page);\n  await openApp(page);',
    to: "  pageErrors = collectPageErrors(page);\n  await page.addInitScript(() => {\n    const real = Storage.prototype.setItem;\n    Storage.prototype.setItem = function (key, value) {\n      if (key === 'schematic-ui') { const v = JSON.parse(value); v.state.surveyPromptDismissed = false; value = JSON.stringify(v); }\n      return real.call(this, key, value);\n    };\n  });\n  await openApp(page);",
  },
  {
    id: 'M10', test: 'opens the feedback form in a new tab',
    what: 'the survey points at the wrong form',
    from: '  pageErrors = collectPageErrors(page);\n  await openApp(page);',
    to: "  pageErrors = collectPageErrors(page);\n  await page.route('**/assets/*.js', async (route) => {\n    const res = await route.fetch();\n    await route.fulfill({ response: res, body: (await res.text()).replaceAll('wise-feedback-form', 'old-feedback-form') });\n  });\n  await openApp(page);",
  },
];

const results = [];
const mutantPath = join(e2e, 'tests', '_mutant.spec.ts');
const mutantFixture = join(e2e, 'fixtures', 'two-storey-residential.mutant.json');
for (const m of mutants) {
  if (!spec.includes(m.from)) {
    results.push({ ...m, verdict: 'ANCHOR MISSING' });
    console.log(`${m.id} BAD  ${m.test} | anchor missing: smoke.spec.ts changed, update this mutant`);
    continue;
  }
  let out;
  try {
    writeFileSync(mutantPath, spec.replace(m.from, m.to));
    // One command string (test names are fixed strings above): Windows needs a
    // shell to run npx, and Node warns when an args array is joined by a shell.
    const run = spawnSync(`npx playwright test _mutant -g "${m.test}" --reporter=line --trace=off`,
      { cwd: e2e, encoding: 'utf8', shell: true });
    out = run.stdout + run.stderr;
  } finally {
    rmSync(mutantPath, { force: true });
    rmSync(mutantFixture, { force: true });
  }
  const ran = /1 (passed|failed)/.test(out);
  const failed = /1 failed/.test(out);
  const firstError = (out.match(/Error: .*/) || [''])[0].slice(0, 150);
  const verdict = !ran ? 'DID NOT RUN' : failed ? 'FAILED as expected' : 'SURVIVED (test is weak)';
  results.push({ id: m.id, test: m.test, what: m.what, verdict, firstError });
  console.log(`${m.id} ${ran && failed ? 'OK  ' : 'BAD '} ${m.test} | ${m.what}
     -> ${ran ? firstError : out.slice(-300)}`);
}
mkdirSync(join(e2e, 'test-results'), { recursive: true });
writeFileSync(join(e2e, 'test-results', 'mutation-results.json'), JSON.stringify(results, null, 2));
const bad = results.filter((r) => r.verdict !== 'FAILED as expected');
console.log(bad.length ? `
${bad.length} mutant(s) not caught.` : `
All ${results.length} mutants caught.`);
process.exit(bad.length ? 1 : 0);
