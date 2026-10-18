import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { chromium } from '@playwright/test';
const root = resolve('artifacts/stage-14/epub/EPUB');
const server = createServer((request, response) => {
  const path = resolve(
    root,
    '.' + decodeURIComponent(new URL(request.url, 'http://127.0.0.1').pathname),
  );
  if (!path.startsWith(root + '/') && !path.startsWith(root + '\\')) {
    response.writeHead(404).end();
    return;
  }
  void readFile(path).then(
    (data) => {
      const types = {
        '.xhtml': 'application/xhtml+xml',
        '.css': 'text/css',
        '.ttf': 'font/ttf',
        '.otf': 'font/otf',
      };
      response.writeHead(200, {
        'content-type': types[extname(path)] ?? 'application/octet-stream',
      });
      response.end(data);
    },
    () => response.writeHead(404).end(),
  );
});
await new Promise((accept) => server.listen(0, '127.0.0.1', accept));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 1000 } });
  await page.route('**/*', (route) =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort(),
  );
  await page.goto(origin + '/chapter.xhtml');
  await page.evaluate(() => document.fonts.ready);
  const errors = await page.evaluate(
    () => [...document.fonts].filter((font) => font.status === 'error').length,
  );
  if (errors) throw new Error('EPUB font failed to load');
  await page.screenshot({ path: 'artifacts/stage-14/epub-1.png', fullPage: true });
  console.log('Actual extracted EPUB chapter/fonts rendered');
} finally {
  await browser.close();
  await new Promise((accept) => server.close(accept));
}
