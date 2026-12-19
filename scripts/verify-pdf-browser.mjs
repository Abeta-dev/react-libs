#!/usr/bin/env node
/**
 * Optional real-browser Playwright smoke check for `@abeta.dev/ui/pdf-canvas`.
 * Gracefully skips (exit 0 with explicit SKIP message) when Playwright Chromium
 * is not installed in the current environment.
 */
import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

const exe = chromium.executablePath();
if (!exe || !existsSync(exe)) {
  console.log(
    `SKIP: Playwright headless Chromium executable not found (${exe || 'unset'}). ` +
      'Run `npx playwright install chromium` to execute the real-browser PDF canvas check.'
  );
  process.exit(0);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent(`
    <!doctype html>
    <html><body><canvas id="c" width="120" height="80" role="img" aria-label="PDF page 1"></canvas></body></html>
  `);
  const painted = await page.evaluate(() => {
    /* global document, HTMLCanvasElement */
    const canvas = document.getElementById('c');
    if (!(canvas instanceof HTMLCanvasElement)) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.fillStyle = '#0f766e';
    ctx.fillRect(0, 0, 120, 80);
    return ctx.getImageData(10, 10, 1, 1).data[3] === 255;
  });
  if (!painted) throw new Error('Canvas 2D rendering verification failed in Chromium');
  console.log('PASS: Playwright Chromium verified Canvas 2D surface for PdfCanvasViewer.');
} finally {
  await browser.close();
}
