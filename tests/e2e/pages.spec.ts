import { expect, test, type Page } from '@playwright/test';

/** client:load island-ууд hydrate хийгдэхийг хүлээнэ (машин ачаалалтай үед товч эрт дарагдахаас сэргийлнэ) */
async function hydrated(page: Page) {
  await page.waitForFunction(
    () => document.querySelectorAll('astro-island[client="load"][ssr]').length === 0,
    null,
    { timeout: 30_000 },
  );
}

const DISCLAIMER = 'зөвхөн мэдээллийн зорилготой бөгөөд хөрөнгө оруулалтын зөвлөгөө биш';

test.describe('нийтлэг', () => {
  for (const path of [
    '/',
    '/stocks/APU',
    '/compare',
    '/dividends',
    '/portfolio',
    '/methodology',
    '/status',
    '/about',
  ]) {
    test(`${path} ачаалагдаж, footer-т анхааруулгатай`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('body > footer')).toContainText(DISCLAIMER);
      expect(errors).toEqual([]);
    });
  }

  test('theme toggle localStorage-д хадгалагдана', async ({ page }) => {
    await page.goto('/');
    await hydrated(page);
    const html = page.locator('html');
    const before = await html.getAttribute('data-theme');
    await page.getByRole('button', { name: /горим руу шилжих/ }).click();
    const after = before === 'dark' ? 'light' : 'dark';
    await expect(html).toHaveAttribute('data-theme', after);
    await page.reload();
    await expect(html).toHaveAttribute('data-theme', after);
  });
});

test('нүүр: бодит макро болон жишээ өгөгдлийн баннер', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Бодит өгөгдөл')).toBeVisible();
  await expect(page.getByRole('note').filter({ hasText: 'Жишээ өгөгдөл' })).toBeVisible();
  await expect(page.getByText('Бодлогын хүү').first()).toBeVisible();
  // ханш жишээ үед ханшийн хөдөлгөөнийг mse.mn-ийн бодит мэдээнээс харуулна
  const movers = page.locator('section[aria-labelledby="movers-title"]');
  await expect(movers.getByText('Хамгийн их өссөн')).toBeVisible();
  await expect(movers.getByRole('link', { name: 'mse.mn арилжааны мэдээ' })).toBeVisible();
});

test('жишээ өгөгдлийн баннер: дэлгэрэнгүй нээгдэж, хаавал санагдана', async ({ page }) => {
  await page.goto('/stocks/APU');
  const banner = page.getByRole('note').filter({ hasText: 'Жишээ өгөгдөл' });
  await banner.getByText('Дэлгэрэнгүй', { exact: true }).click();
  await expect(banner.getByText(/Бусад нь бодит: TOP-20 индекс/)).toBeVisible();
  await banner.getByRole('button', { name: /анхааруулгыг хаах/ }).click();
  await expect(banner).toHaveCount(0);
  await page.goto('/compare');
  await expect(page.getByRole('note').filter({ hasText: 'Жишээ өгөгдөл' })).toHaveCount(0);
});

test('хувьцааны хуудас: chart, tooltip-д томьёо', async ({ page }) => {
  await page.goto('/stocks/APU');
  await page.locator('#chart').scrollIntoViewIfNeeded();
  await expect(page.locator('#chart canvas').first()).toBeVisible();
  const tip = page.getByRole('button', { name: /Үнэ\/Ашиг \(P\/E\): тайлбар/ });
  await tip.focus();
  await expect(page.getByRole('tooltip').filter({ hasText: 'Ханш ÷ EPS' })).toBeVisible();
  await expect(page.locator('#factors')).toBeVisible();
});

test('харьцуулалт: URL-ийн компаниуд, KPI, харагдац, хүснэгт', async ({ page }) => {
  await page.goto('/compare?t=APU,TDB,KHAN');
  await hydrated(page);
  const table = page.locator('#table-title').locator('xpath=ancestor::section');
  await expect(table.locator('tbody tr')).toHaveCount(4); // 3 компани + зах зээлийн медиан
  await expect(table).toContainText('Зах зээлийн медиан');
  await expect(page.getByText('Медиан ROE')).toBeVisible();
  await expect(page.getByRole('img', { name: /^ROE:/ })).toBeVisible();

  await page.getByRole('radio', { name: /Багана/ }).click();
  await expect(page).toHaveURL(/v=bar/);
  await page.getByRole('radio', { name: /Цэвэр ашиг/ }).click();
  await expect(page).toHaveURL(/m=netIncome/);
  await page.getByRole('radio', { name: '2023' }).click();
  await expect(page.locator('#table-title')).toContainText('2023');

  await page.getByRole('button', { name: 'TDB-г хасах' }).click();
  await expect(page).toHaveURL(/t=APU%2CKHAN|t=APU,KHAN/);
});

test('харьцуулалт: 5-аас олон компани сонгохгүй, ханш=100 харагдац', async ({ page }) => {
  await page.goto('/compare');
  await hydrated(page);
  const checked = page.locator('aside input[type=checkbox]:checked');
  await expect(checked).toHaveCount(5);
  await expect(page.locator('aside input[type=checkbox]:disabled').first()).toBeVisible();
  await page.getByRole('radio', { name: /Ханш = 100/ }).click();
  await expect(page.locator('canvas').first()).toBeVisible();
});

test('ногдол ашиг: dashboard, түүх, жилийн сонголт, хүүгийн chart', async ({ page }) => {
  await page.goto('/dividends');
  await hydrated(page);
  const history = page.locator('#history-title').locator('xpath=ancestor::section');
  await expect(history.locator('tbody tr')).toHaveCount(5);
  await expect(page.locator('aside input[type=checkbox]:checked')).toHaveCount(5);
  const prevYear = page.getByRole('radiogroup', { name: 'Тайлант жил' }).getByRole('radio').nth(-2);
  await prevYear.click();
  await expect(page).toHaveURL(/y=\d{4}/);
  await page.getByRole('radio', { name: 'Нийт дүн' }).click();
  await expect(page).toHaveURL(/m=total/);
  await expect(page.getByRole('radio', { name: /Дугуй/ })).toBeEnabled();
  await page.locator('#rates').scrollIntoViewIfNeeded();
  await expect(page.locator('#rates canvas').first()).toBeAttached({ timeout: 20_000 });
});

test('багц: профайл, дүн өөрчлөхөд хязгаарлалт хангагдана', async ({ page }) => {
  await page.goto('/portfolio');
  await hydrated(page);
  await expect(page.getByText('энэ бол хөрөнгө оруулалтын зөвлөгөө биш')).toBeVisible();
  await page.getByRole('radio', { name: 'Эрсдэл даах' }).click();
  await page.getByLabel(/Хөрөнгө оруулах дүн/).fill('50000000');
  const rows = page.locator('#alloc-title').locator('xpath=ancestor::section').locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  const n = await rows.count();
  expect(n).toBeGreaterThanOrEqual(5);
  const weights = await rows.locator('td:nth-child(3)').allInnerTexts();
  for (const w of weights) expect(Number(w.replace('%', ''))).toBeLessThanOrEqual(20.05);
});

test('status: job-уудын төлөв', async ({ page }) => {
  await page.goto('/status');
  await expect(page.getByText(/Хэвийн|Алдаатай/).first()).toBeVisible();
  await expect(page.locator('#datasets table tbody tr')).not.toHaveCount(0);
});

test('mobile: доод цэс @mobile', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Доод цэс' })).toBeVisible();
});

test('mobile: хэвтээ scroll байхгүй @mobile', async ({ page }) => {
  for (const path of [
    '/',
    '/stocks/APU',
    '/compare',
    '/compare?v=bar',
    '/dividends',
    '/portfolio',
    '/methodology',
    '/status',
  ]) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow, `${path} хэвтээ чиглэлд ${overflow}px хальж байна`).toBeLessThanOrEqual(0);
  }
});
