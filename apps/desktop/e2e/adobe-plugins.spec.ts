import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// Settings → Adobe apps (E30.3): Font Fu's plugin in Photoshop, InDesign and Illustrator on
// the mock machine (Photoshop with the plugin, no InDesign, Illustrator without it). The
// buttons are the actions the core lists; one that turns into another keeps the focus.

const row = (page: Page, host: string) => page.getByTestId(`adobe-${host}`);

test('lists the three apps; Install and Remove turn into each other and keep the focus', async ({
  page,
}) => {
  await page.goto('/');
  await page.keyboard.press('ControlOrMeta+,');
  await page.getByRole('tab', { name: 'Adobe apps' }).click();
  await expect(page.getByRole('heading', { name: 'Adobe apps', level: 2 })).toBeFocused();

  await expect(row(page, 'photoshop')).toContainText('Photoshop 2025');
  await expect(row(page, 'photoshop')).toContainText('Font Fu plugin 0.1.0 is installed.');
  await expect(row(page, 'indesign')).toContainText('InDesign');
  await expect(row(page, 'indesign')).toContainText('Not on this computer.');
  await expect(row(page, 'indesign').getByRole('button')).toHaveCount(0);
  await expect(row(page, 'illustrator')).toContainText('Illustrator 2025');
  await expect(row(page, 'illustrator')).toContainText('The Font Fu plugin is not installed.');

  const install = page.getByRole('button', { name: 'Install in Illustrator' });
  await install.focus();
  await page.keyboard.press('Enter');
  const removeIllustrator = page.getByRole('button', { name: 'Remove from Illustrator' });
  await expect(removeIllustrator).toBeFocused();
  await expect(install).toHaveCount(0);
  await expect(row(page, 'illustrator')).toContainText('Font Fu plugin 0.1.0 is installed.');

  await page.getByRole('button', { name: 'Remove from Photoshop' }).click();
  const installPhotoshop = page.getByRole('button', { name: 'Install in Photoshop' });
  await expect(installPhotoshop).toBeVisible();
  await expect(installPhotoshop).toBeFocused();
  await expect(row(page, 'photoshop')).toContainText('The Font Fu plugin is not installed.');

  const axe = await new AxeBuilder({ page }).include('[role="tabpanel"]').analyze();
  expect(axe.violations).toEqual([]);
});

test('without the Creative Cloud installer it offers the plugin file', async ({ page }) => {
  await page.goto('/?mockAdobe=noInstaller#/settings?section=adobe');
  await expect(page.getByTestId('adobe-no-installer')).toContainText(
    'Installing needs the Creative Cloud desktop app 5.7 or later.',
  );
  await expect(page.getByRole('button', { name: 'Show file for Photoshop' })).toBeVisible();
  await page.getByRole('button', { name: 'Show file for Illustrator' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => (window as { __fmMockShownFolders?: string[] }).__fmMockShownFolders),
    )
    .toEqual(['/Applications/Font Fu.app/Contents/Resources/plugins']);
});

test('on Linux it says the apps are made only for Windows and macOS', async ({ page }) => {
  await page.goto('/?mockAdobe=linux#/settings?section=adobe');
  await expect(page.getByTestId('adobe-unsupported')).toHaveText(
    'Adobe makes Photoshop, InDesign and Illustrator only for Windows and macOS, so there is no plugin to install here.',
  );
  await expect(page.getByRole('tabpanel').getByRole('button')).toHaveCount(0);
});
