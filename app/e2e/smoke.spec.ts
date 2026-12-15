import { expect, test, type Page } from '@playwright/test';

/** Open the app on Sibiu, the county the committed regression data is pinned to. */
async function openSibiu(page: Page): Promise<void> {
  await page.goto('./');
  await page.locator('#county').selectOption('SB');
  await expect(page.locator('#verdict')).toHaveText('Scrie media de admitere.');
}

test('opens on Sibiu and remembers another county', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#county')).toHaveValue('SB');
  await expect(page.locator('.verdict-sub')).toContainText('în Sibiu');
  await expect(page.locator('.chart .row h3').filter({ hasText: 'Brukenthal' }).first())
    .toContainText('Samuel von Brukenthal');

  await page.locator('#county').selectOption('CJ');
  await expect(page.locator('.verdict-sub')).toContainText('în Cluj');
  await page.reload();
  await expect(page.locator('#county')).toHaveValue('CJ');
  await expect(page.locator('.verdict-sub')).toContainText('în Cluj');
});

test('shows 2024 Sibiu cutoffs as unverified history only', async ({ page }) => {
  await openSibiu(page);
  await expect(page.locator('.epoch')).toContainText('praguri 2026 → estimare 2027');
  await page.locator('#search').fill('Gheorghe Lazăr" Sibiu');
  const row = page.locator('.chart .row').filter({ hasText: 'Matematică-Informatică' });
  await row.getByText('Istoric și surse').click();
  await expect(row.locator('tbody tr')).toHaveCount(3);
  await expect(row.locator('tbody tr').nth(2)).toContainText('2024 / — (neverificat)');
  await expect(row.locator('tbody tr').nth(2)).toContainText('9.57');
  await expect(row.locator('tbody tr').nth(2)).toContainText('necunoscut');
  await expect(row).toContainText('2024 · Neverificat: preluat din coloana „ultima medie din anul anterior” a tabelului oficial 2025');
});

test('answers for a typed admission average', async ({ page }) => {
  const failures: string[] = [];
  page.on('pageerror', (error) => failures.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') failures.push(message.text());
  });

  await openSibiu(page);
  await expect(page.locator('.group:visible .group-head').first()).toContainText('Specializările din Sibiu');

  await page.locator('#media').fill('8.60');
  await expect(page.locator('#verdict')).toHaveText(
    /^Cu 8\.60, ești peste pragul estimat la \d+ din \d+ (de )?specializări din Sibiu\.$/,
  );
  await expect(page.locator('.epoch')).toContainText(/bandă orientativă ±\d\.\d\d/);
  await expect(page.getByRole('heading', { name: /Aici ai șanse/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Aici pragul e peste media ta/ })).toBeVisible();
  await expect(page.locator('.you')).toBeVisible();

  // Every listed course carries a label; none is left unpainted.
  const rows = page.locator('.chart .row');
  expect(await rows.count()).toBeGreaterThan(50);
  expect(await page.locator('.chart .row .chance').count()).toBe(await rows.count());
  expect(failures).toEqual([]);
});

test('rejects an average outside the grading scale', async ({ page }) => {
  await openSibiu(page);
  await page.locator('#media').fill('11');
  await expect(page.locator('#media')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#verdict')).toHaveText('Scrie media de admitere.');
  await page.locator('#media').fill('9.855');
  await expect(page.locator('#media')).toHaveAttribute('aria-invalid', 'false');
  await expect(page.locator('#verdict')).toContainText('Cu 9.85,');
});

test('filters the list by search and by filiera', async ({ page }) => {
  await openSibiu(page);
  const total = await page.locator('.chart .row').count();

  await page.locator('#search').fill('brukenthal');
  await expect(page.locator('.filter-note')).toContainText(/^Filtrul arată \d+ din /);
  const found = await page.locator('.chart .row').count();
  expect(found).toBeGreaterThan(0);
  expect(found).toBeLessThan(total);
  for (const name of await page.locator('.chart .row h3').allTextContents()) {
    expect(name.toLowerCase()).toContain('brukenthal');
  }

  await page.locator('#search').fill('zzzz');
  await expect(page.locator('p.empty')).toContainText('Nicio specializare nu se potrivește filtrului');

  await page.locator('#search').fill('');
  await page.getByRole('button', { name: 'Tehnologică' }).click();
  await expect(page.getByRole('button', { name: 'Tehnologică' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.filter-note')).toContainText('Filtrul arată');
  await page.getByRole('button', { name: 'Toate' }).click();
  await expect(page.locator('.filter-note')).toHaveText('');
  await expect(page.locator('.chart .row')).toHaveCount(total);
});

test('keeps a preference list across a reload', async ({ page }) => {
  await openSibiu(page);
  const status = page.locator('#preferinte [role=status]');
  await expect(status).toContainText('Lista este goală');

  const first = page.locator('.chart .row').first();
  const school = await first.locator('h3').textContent();
  await first.getByRole('button', { name: 'Adaugă în listă' }).click();
  await expect(first.getByRole('button', { name: 'În lista mea' })).toBeDisabled();
  await expect(status).toContainText('1 specializări');
  await expect(page.locator('#preferinte ol h3')).toHaveText(school ?? '');

  await page.reload();
  await expect(page.locator('#preferinte ol h3')).toHaveText(school ?? '');
  await page.locator('#county').selectOption('SB');
  await expect(page.locator('.chart .row').first().getByRole('button', { name: 'În lista mea' })).toBeDisabled();

  await page.locator('#preferinte').getByRole('button', { name: /^Elimină/ }).click();
  await expect(status).toContainText('Lista este goală');
  await expect(page.locator('.chart .row').first().getByRole('button', { name: 'Adaugă în listă' })).toBeEnabled();
});

test('estimates an average from school marks and uses it', async ({ page }) => {
  await openSibiu(page);
  await page.locator('.estimator summary').click();
  const result = page.locator('.est-result');
  const use = page.getByRole('button', { name: 'Folosește media estimată' });
  await expect(use).toBeDisabled();

  await page.locator('.est-subjects input[data-grade="8"]').fill('9.50');
  await expect(result).toContainText('Alege dacă elevul susține proba de limbă maternă');
  await page.locator('#est-mother-tongue').selectOption('yes');
  await expect(result).toContainText('Estimarea nu acoperă candidații');
  await expect(use).toBeDisabled();

  await page.locator('#est-mother-tongue').selectOption('no');
  await expect(result).toContainText('Media estimată la evaluare:');
  await use.click();
  await expect(page.locator('#media')).toHaveValue(/^\d\.\d\d$/);
  await expect(page.locator('.estimate-mark')).toContainText(/estimare ±\d\.\d\d/);
  await expect(page.locator('.verdict-sub')).toContainText('Media e estimată din note');

  // Typing an exam result replaces the estimate.
  await page.locator('#media').fill('9.00');
  await expect(page.locator('.estimate-mark')).toBeHidden();
  await expect(page.locator('.verdict-sub')).not.toContainText('Media e estimată din note');
});

test('offers a retry when a county fails to load', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('#verdict')).toHaveText('Scrie media de admitere.');

  await page.route('**/data/v1/*/CJ.json', (route) => route.abort());
  await page.locator('#county').selectOption('CJ');
  await expect(page.locator('#verdict')).toHaveText('Datele pentru Cluj nu s-au încărcat.');
  const retry = page.getByRole('button', { name: 'Încearcă din nou' });
  await expect(retry).toBeVisible();
  await expect(page.locator('.chart')).toBeHidden();

  await page.unroute('**/data/v1/*/CJ.json');
  await retry.click();
  await expect(page.locator('#verdict')).toHaveText('Scrie media de admitere.');
  await expect(page.locator('.verdict-sub')).toContainText('în Cluj');
  await expect(retry).toBeHidden();
});

test('works offline once the service worker has cached it', async ({ page, context }) => {
  await page.goto('./');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The worker precaches every county; wait until it controls the page.
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null), {
    timeout: 20_000,
  }).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await page.locator('#county').selectOption('TM');
  await expect(page.locator('.verdict-sub')).toContainText('în Timiș');
  await page.locator('#media').fill('9.20');
  await expect(page.locator('#verdict')).toContainText('Cu 9.20,');
});
