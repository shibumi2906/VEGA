import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from '@playwright/test';
import { inspectMediaSample } from '../../../tools/acceptance/media-sample.mjs';
test('156 technical preparation: existing isolated FFmpeg decodes own fixture and Chrome plays it', async () => {
  const bytes = await readFile('tests/fixtures/studios/media/technical-decoder.mp4');
  const fixture = JSON.parse(
    await readFile('tests/fixtures/studios/media/technical-decoder.json', 'utf8'),
  );
  const report = await inspectMediaSample(bytes, fixture.spec);
  assert.equal(report.sha256, fixture.sha256);
  assert.equal(report.technicalStatus, 'PASS');
  assert.equal(report.humanAcceptance, 'NOT_RUN');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent('<video controls muted width="640"></video>');
    await page.locator('video').evaluate(
      async (video, src) => {
        const v = video as HTMLVideoElement;
        v.src = src;
        await v.play();
      },
      'data:video/mp4;base64,' + bytes.toString('base64'),
    );
    await page.waitForFunction(() => {
      const v = document.querySelector('video')!;
      return v.currentTime > 0.2 && !v.error;
    });
    await mkdir('artifacts/stage156', { recursive: true });
    await page.locator('video').screenshot({ path: 'artifacts/stage156/technical-playback.png' });
    await writeFile(
      'artifacts/stage156/technical-inspection.json',
      JSON.stringify({ ...report, playback: 'PASS', controlSample: false }, null, 2),
    );
  } finally {
    await browser.close();
  }
});
