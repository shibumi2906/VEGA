import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage();
  await page.route('**/*', (route) => route.abort());
  await page.setContent(await readFile('artifacts/stage-14/sample.html', 'utf8'));
  await page.evaluate(() => document.fonts.ready);
  await page.pdf({
    path: 'artifacts/stage-14/sample.pdf',
    printBackground: true,
    preferCSSPageSize: true,
  });
  console.log('Chromium PDF created with embedded subset fonts');
} finally {
  await browser.close();
}
