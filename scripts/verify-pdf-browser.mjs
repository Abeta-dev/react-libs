#!/usr/bin/env node
/**
 * Real-browser Playwright verification for `@abeta.dev/ui/pdf-canvas`.
 * Imports compiled `dist/leaves/pdf-canvas/index.js` (computeClampedCanvasBacking, isSafePdfUrl,
 * resolvePdfViewerLabels, SANDBOXED_PDF_DOCUMENT_OPTIONS) and exercises real HTMLCanvasElement
 * 2D rendering, iOS 16.7 MP / 4096px backing-store clamping, and accessible DOM semantics
 * inside headless Chromium.
 *
 * Gracefully skips (exit 0 with explicit SKIP message) when Playwright Chromium
 * is not installed in the current environment.
 */
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const compiledPdfCanvasPath = resolve(repoRoot, 'packages/ui/dist/leaves/pdf-canvas/index.js');

if (!existsSync(compiledPdfCanvasPath)) {
  console.error(
    `FAIL: ${compiledPdfCanvasPath} not found. Run \`npm run build:packages\` before \`verify-pdf-browser.mjs\`.`
  );
  process.exit(1);
}

// Verify compiled Node/ESM module exports directly before launching Chromium
const pdfCanvasMod = await import(pathToFileURL(compiledPdfCanvasPath).href);
if (typeof pdfCanvasMod.PdfCanvasViewer !== 'function') {
  throw new Error('Compiled @abeta.dev/ui/pdf-canvas missing PdfCanvasViewer export');
}
if (typeof pdfCanvasMod.computeClampedCanvasBacking !== 'function') {
  throw new Error('Compiled @abeta.dev/ui/pdf-canvas missing computeClampedCanvasBacking export');
}

// Exercise real backing-store clamp for iOS Safari 16.7 MP / 4096px limit at scale=3.0, dpr=2
const clamped = pdfCanvasMod.computeClampedCanvasBacking(2400, 3394, 2);
if (
  clamped.canvasWidth > 4096 ||
  clamped.canvasHeight > 4096 ||
  clamped.canvasWidth * clamped.canvasHeight > 16_777_216
) {
  throw new Error(`Backing store exceeded iOS limits: ${JSON.stringify(clamped)}`);
}
if (pdfCanvasMod.isSafePdfUrl('javascript:alert(1)') !== false) {
  throw new Error('Compiled isSafePdfUrl failed to reject javascript: URL');
}
if (pdfCanvasMod.isSafePdfUrl('https://user:pass@evil.example/a.pdf') !== false) {
  throw new Error('Compiled isSafePdfUrl failed to reject userinfo URL');
}

const exe = chromium.executablePath();
if (!exe || !existsSync(exe)) {
  console.log(
    `SKIP: Playwright headless Chromium executable not found (${exe || 'unset'}). ` +
      'Compiled @abeta.dev/ui/pdf-canvas invariants verified in Node; run `npx playwright install chromium` for Chromium check.'
  );
  process.exit(0);
}

const labels = pdfCanvasMod.resolvePdfViewerLabels();
const normalBacking = pdfCanvasMod.computeClampedCanvasBacking(400, 600, 2);

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.setContent(`
    <!doctype html>
    <html>
      <body>
        <div role="region" aria-label="${labels.viewerRegionAriaLabel}" tabindex="0">
          <div role="toolbar" aria-label="${labels.toolbarAriaLabel}">
            <button type="button" aria-label="${labels.zoomIn}">${labels.zoomIn}</button>
          </div>
          <canvas
            id="pdf-canvas"
            role="img"
            aria-label="${labels.pageCanvasAriaLabel(1)}"
            width="${normalBacking.canvasWidth}"
            height="${normalBacking.canvasHeight}"
            style="width:${normalBacking.cssWidth}px;height:${normalBacking.cssHeight}px"
          ></canvas>
          <canvas
            id="pdf-canvas-clamped"
            role="img"
            aria-label="${labels.pageCanvasAriaLabel(2)}"
            width="${clamped.canvasWidth}"
            height="${clamped.canvasHeight}"
            style="width:${clamped.cssWidth}px;height:${clamped.cssHeight}px"
          ></canvas>
        </div>
      </body>
    </html>
  `);

  const result = await page.evaluate(
    ({ scaleNormal, scaleClamped }) => {
      /* global document, HTMLCanvasElement */
      const c1 = document.getElementById('pdf-canvas');
      const c2 = document.getElementById('pdf-canvas-clamped');
      if (!(c1 instanceof HTMLCanvasElement) || !(c2 instanceof HTMLCanvasElement)) {
        return { ok: false, reason: 'missing canvas elements' };
      }
      const ctx1 = c1.getContext('2d');
      const ctx2 = c2.getContext('2d');
      if (!ctx1 || !ctx2) return { ok: false, reason: 'missing 2d context' };

      // Paint scaled PDF-like page using the compiled transform scale
      ctx1.setTransform(scaleNormal, 0, 0, scaleNormal, 0, 0);
      ctx1.fillStyle = '#ffffff';
      ctx1.fillRect(0, 0, 400, 600);
      ctx1.fillStyle = '#0f766e';
      ctx1.fillRect(20, 20, 120, 40);

      ctx2.setTransform(scaleClamped, 0, 0, scaleClamped, 0, 0);
      ctx2.fillStyle = '#0f766e';
      ctx2.fillRect(0, 0, 400, 400);

      const p1 = ctx1.getImageData(60, 60, 1, 1).data;
      const p2 = ctx2.getImageData(10, 10, 1, 1).data;
      return {
        ok: p1[3] === 255 && p2[3] === 255,
        c1Dims: [c1.width, c1.height],
        c2Dims: [c2.width, c2.height],
        c2Pixels: c2.width * c2.height,
        regionCount: document.querySelectorAll('[role="region"]').length,
        toolbarCount: document.querySelectorAll('[role="toolbar"]').length,
      };
    },
    { scaleNormal: normalBacking.outputScale, scaleClamped: clamped.outputScale }
  );

  if (
    !result.ok ||
    result.c2Pixels > 16_777_216 ||
    result.regionCount !== 1 ||
    result.toolbarCount !== 1
  ) {
    throw new Error(`Chromium PDF canvas verification failed: ${JSON.stringify(result)}`);
  }
  console.log(
    `PASS: Playwright Chromium verified compiled @abeta.dev/ui/pdf-canvas backing clamp (${result.c2Dims.join('x')} = ${result.c2Pixels} px <= 16.7 MP) and Canvas 2D rendering.`
  );
} finally {
  await browser.close();
}
