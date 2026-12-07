import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = [
  '/',
  '/stocks/APU',
  '/compare?t=APU,TDB',
  '/dividends',
  '/reviews',
  '/portfolio',
  '/methodology',
  '/status',
  '/dev/ui',
];

for (const theme of ['light', 'dark'] as const) {
  for (const path of PAGES) {
    test(`a11y (${theme}) ${path}`, async ({ page }) => {
      await page.addInitScript((t) => localStorage.setItem('mse-theme', t), theme);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .exclude('.tv-lightweight-charts') // canvas chart (aria-label-тай wrapper бий)
        .analyze();
      const serious = results.violations.filter(
        (v) => v.impact === 'serious' || v.impact === 'critical',
      );
      expect(
        serious.map(
          (v) =>
            `${v.id}: ${v.nodes.length} · ${v.nodes
              .slice(0, 3)
              .map((n) => n.target.join(' '))
              .join(' | ')}`,
        ),
      ).toEqual([]);
    });
  }
}
