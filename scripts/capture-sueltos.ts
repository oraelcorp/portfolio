// scripts/capture-sueltos.ts — stats y pie con Inter 3, Inter 4 sin ajustar e Inter 4 ajustado.
// Experimento exp-aktiv, cierre de la Fase 1. Uso: FUENTES=<carpeta> npm run verify -- capture-sueltos
// Las variantes se inyectan en el HTML servido; el build es el actual (Inter 4 ajustado).
import { chromium } from 'playwright';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4288;
const DIR = process.env.FUENTES ?? process.argv[2];
if (!DIR) {
  console.error('Falta la carpeta de fuentes: FUENTES=<dir> npm run verify -- capture-sueltos');
  process.exit(1);
}
const OUT = resolve('screenshots', 'sueltos');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const inter3 = readFileSync(join(DIR, 'inter3/inter-var.woff2')).toString('base64');

const VARIANTES: Array<{ id: string; css: string }> = [
  {
    id: '1-inter3',
    css: `@font-face{font-family:'cf-inter3';src:url(data:font/woff2;base64,${inter3}) format('woff2');font-weight:100 900}
      :root{--ff-sans:'cf-inter3',sans-serif}.stats__value{letter-spacing:-0.04em}.footer__wordmark{letter-spacing:-0.045em}`,
  },
  {
    id: '2-inter4-sin-ajustar',
    css: '.stats__value{letter-spacing:-0.04em}.footer__wordmark{letter-spacing:-0.045em}',
  },
  { id: '3-inter4-ajustado', css: '' },
];

try {
  mkdirSync(OUT, { recursive: true });
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  for (const ancho of [1440, 390]) {
    for (const v of VARIANTES) {
      const cx = await browser.newContext({ viewport: { width: ancho, height: ancho === 390 ? 844 : 900 } });
      const p = await cx.newPage();
      await p.route(preview.url, async (route) => {
        const r = await route.fetch();
        const html = (await r.text()).replace('</head>', `<style>${v.css}</style></head>`);
        await route.fulfill({ response: r, body: html });
      });
      await p.goto(preview.url, { waitUntil: 'load' });
      await p.bringToFront();
      await sleep(5000);
      const stats = p.locator('[data-section="stats"]');
      await stats.scrollIntoViewIfNeeded();
      await sleep(3500);
      await stats.screenshot({ path: join(OUT, `${ancho}-stats-${v.id}.png`) });
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await sleep(3500);
      await p.locator('footer').screenshot({ path: join(OUT, `${ancho}-footer-${v.id}.png`) });
      const desborde = await p.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      console.log(`  ${ancho} · ${v.id.padEnd(22)} desborde horizontal: ${desborde} px`);
      await cx.close();
    }
  }
  preview.stop();
  console.log(`Capturas en ${OUT}`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
