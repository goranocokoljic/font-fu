import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';

// E59.4: an error is said in the language of the app, in full, with its path or its name
// in it and its own code beside it, never translated. Three errors on the mock, in German:
// a folder that is not there, a name already in use, an export a license forbids.

test.use({ locale: 'de-DE' });

const fixture = readFileSync(
  fileURLToPath(
    new URL(
      '../../../fixtures/fonts/google-repo/asapsharp/AsapSharp[wdth,wght].ttf',
      import.meta.url,
    ),
  ),
);

/** The code shown with an error: monospace, quiet, after the message, named for a screen reader. */
async function expectCode(where: Locator, code: string): Promise<void> {
  const shown = where.getByTestId('error-code');
  await expect(shown.locator('code')).toHaveText(code);
  await expect(shown.locator('code')).toHaveAttribute('translate', 'no');
  await expect(shown).toContainText('Fehlercode');
  const style = await shown.evaluate((el) => {
    const s = getComputedStyle(el);
    return { font: s.fontFamily, user: s.userSelect };
  });
  expect(style.font).toMatch(/mono|Consolas|Menlo/i);
  expect(style.user).not.toBe('none');
  // After the message, so a screen reader reads it last.
  const last = await where.evaluate((el) =>
    el.textContent!.trim().endsWith(el.querySelector('code')!.textContent!),
  );
  expect(last).toBe(true);
}

/** With FM_SCREENS_DIR set, a screenshot of the error for the PR (1,280×800). */
async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.FM_SCREENS_DIR;
  if (dir) await page.screenshot({ path: `${dir}/errors-de-${name}-1280x800.png` });
}
/** Makes the next call of `method` fail with the error `key`, as the core would send it. */
async function failNext(page: Page, method: string, key: string, params: Record<string, string>) {
  await page.evaluate(
    (f) => {
      const w = window as unknown as { __fmMockFailNext?: unknown[] };
      (w.__fmMockFailNext ??= []).push(f);
    },
    { method, key, params },
  );
}

test('a folder that is not there: the German sentence with its path, and the code', async ({
  page,
}) => {
  await page.goto('/?mockSetup=first#/');
  const setup = page.getByRole('main', { name: 'Ersteinrichtung' });
  await expect(setup).toBeVisible();
  await page.evaluate(() => {
    const w = window as unknown as { __fmMockPickFolders?: string[] };
    (w.__fmMockPickFolders ??= []).push('/Volumes/Gone/Schriften');
  });
  await setup.getByRole('button', { name: 'Ordner hinzufügen…' }).click();
  const refusal = setup.getByTestId('setup-refused').getByRole('alert');
  await expect(refusal).toContainText('Der Ordner /Volumes/Gone/Schriften wurde nicht gefunden.');
  await expectCode(refusal, 'folder.notFound');
  await shot(page, 'folder-not-found');
});

test('a name already in use: the German sentence with the name, and the code', async ({ page }) => {
  await page.goto('/#/');
  const sidebar = page.getByRole('region', { name: 'Sammlungen' });
  for (let i = 0; i < 2; i++) {
    await sidebar.getByRole('button', { name: 'Neue Sammlung', exact: true }).click();
    const input = sidebar.getByRole('textbox', { name: 'Name der neuen Sammlung' });
    await input.fill('Kunden');
    await input.press('Enter');
  }
  const alert = page.getByRole('alert').filter({ hasText: 'Kunden' });
  await expect(alert).toContainText('Eine Sammlung namens „Kunden“ gibt es hier schon.');
  await expect(alert.locator('bdi')).toHaveText('Kunden');
  await expectCode(alert, 'collection.nameTaken');
  await shot(page, 'name-taken');
});

test('an export a license forbids: the German sentence with the font, and the code', async ({
  page,
}) => {
  await page.route('**/fmfont/*', (route) =>
    route.fulfill({ status: 200, contentType: 'font/ttf', body: fixture }),
  );
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/#/studio?face=1');
  const bar = page.getByTestId('studio-toolbar');
  const status = page.getByTestId('studio-status');
  await bar.getByRole('button', { name: 'Sichern', exact: true }).click();
  await expect(status).toContainText('Gesichert als');
  // The browser mock has no web export; the refusal is the core's, sent as it would be.
  await failNext(page, 'exportLayoutPng', 'export.licenseForbids', {
    reasons: 'Inter Bold: Einbetten eingeschränkt',
  });
  await bar.getByRole('combobox', { name: 'Exportieren', exact: true }).click();
  await page
    .getByRole('listbox', { name: 'Exportieren als' })
    .getByRole('option', { name: 'PNG 2×', exact: true })
    .click();
  await expect(status).toContainText(
    'Inter Bold: Einbetten eingeschränkt. Gib für die Familie eine Web-Lizenz an, um sie zu exportieren.',
  );
  await expectCode(status, 'export.licenseForbids');
  await shot(page, 'license-forbids');
});
