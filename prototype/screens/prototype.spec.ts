import { test, expect } from '@playwright/test';
test('two ProseMirror authors reconnect without losing offline changes', async ({ page }) => {
  await page.goto('/?prototype=collaboration');
  const a = page.getByRole('textbox', { name: 'Текст автора А' });
  const b = page.getByRole('textbox', { name: 'Текст автора Б' });
  await a.press('End');
  await a.pressSequentially(' ALPHA');
  await expect(b).toContainText('ALPHA');
  await page.getByRole('button', { name: 'Отключить / восстановить соединение' }).click();
  await b.press('End');
  await b.pressSequentially(' OFFLINE');
  await expect(a).not.toContainText('OFFLINE');
  await page.getByRole('button', { name: 'Снимок по барьеру' }).click();
  await expect(page.getByRole('status')).toContainText('неподтверждённый offline-текст не включён');
  await page.getByRole('button', { name: 'Отключить / восстановить соединение' }).click();
  await expect(a).toContainText('OFFLINE');
  await expect(b).toHaveText(await a.innerText());
  await page.getByRole('button', { name: 'Перенести сцену' }).click();
  await expect(page.getByText('Порядок сцен:', { exact: false })).toContainText('scene-b, scene-a');
  await page.screenshot({ path: 'artifacts/stage-12/two-authors.png', fullPage: true });
});
test('entire primary path can be completed using Tab and Enter', async ({ page }) => {
  await page.goto('/?prototype=studio');
  await page.getByRole('heading', { name: 'Вход', exact: true }).waitFor();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Электронная почта')).toBeFocused();
  await page.keyboard.type('keyboard@vega.test');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Пароль', { exact: true })).toBeFocused();
  await page.keyboard.type('synthetic-only');
  for (const name of [
    'Войти в демо',
    'Открыть проект',
    'Создать черновик',
    'Открыть режиссёрский сценарий',
    'Подготовить выпуск',
    'Подготовить демо-комплект',
  ]) {
    const button = page.getByRole('button', { name, exact: true });
    for (
      let i = 0;
      i < 30 && !(await button.evaluate((element) => document.activeElement === element));
      i++
    )
      await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('status')).toContainText('Файлы не экспортировались');
});
test('keyboard path and error preserve edits; Arabic and 200 percent reflow', async ({ page }) => {
  await page.goto('/?prototype=studio');
  await page.getByLabel('Электронная почта').fill('author@vega.test');
  await page.getByLabel('Пароль', { exact: true }).fill('synthetic-only');
  await page.getByRole('button', { name: 'Войти в демо' }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Открыть проект' }).click();
  await page.getByLabel('Замысел', { exact: true }).fill('');
  await page.getByRole('button', { name: 'Создать черновик' }).click();
  await expect(page.getByText('Добавьте замысел', { exact: false })).toBeVisible();
  await page.getByLabel('Замысел', { exact: true }).fill('Маяк возвращает свет.');
  await page.getByRole('button', { name: 'Создать черновик' }).click();
  await page.getByLabel('Текст первой сцены').fill('Сохранённый локальный текст');
  await page.getByRole('button', { name: 'Показать ошибку' }).click();
  await expect(page.getByLabel('Текст первой сцены')).toHaveValue('Сохранённый локальный текст');
  await page.getByRole('button', { name: 'Открыть режиссёрский сценарий' }).click();
  await expect(page.getByRole('table')).toContainText('Сохранённый локальный текст');
  await page.getByRole('button', { name: 'العربية / Русский' }).click();
  await expect(page.locator('[dir="rtl"]')).toBeVisible();
  await page.setViewportSize({ width: 640, height: 450 });
  await page.evaluate(() => {
    document.documentElement.style.zoom = '2';
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: 'artifacts/stage-11/arabic-200.png', fullPage: true });
  await page.getByRole('button', { name: 'Подготовить выпуск' }).click();
  await page.getByRole('button', { name: 'Подготовить демо-комплект' }).click();
  await expect(page.getByRole('status')).toContainText('Файлы не экспортировались');
});
test('empty project state is actionable', async ({ page }) => {
  await page.goto('/?prototype=studio&state=empty');
  await page.getByLabel('Электронная почта').fill('author@vega.test');
  await page.getByLabel('Пароль', { exact: true }).fill('synthetic-only');
  await page.getByRole('button', { name: 'Войти в демо' }).click();
  await expect(page.getByRole('button', { name: 'Создать демонстрационный проект' })).toBeVisible();
});
