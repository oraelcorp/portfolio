// scripts/recon-split-mask.ts — qué bloques de texto entran por líneas enmascaradas
// (`.split-line-mask`) en la referencia, y cuáles de ellos lo hacen también en el nuestro.
// Experimento exp-aktiv, Fase 3 (solo inventario: NO se cambia nada con esto).
// Uso: npm run verify -- recon-split-mask
//
// Se recorre la página entera haciendo scroll para que monte todo, y se agrupan las máscaras por
// el elemento que se partió (su padre). En el nuestro se buscan máscaras de SplitText con la
// misma clase o con cualquier `*-mask` que SplitText genere.
import { chromium, type Page } from 'playwright';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4295;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Bloque {
  seccion: string;
  tag: string;
  clase: string;
  lineas: number;
  texto: string;
}

async function recorrer(page: Page): Promise<void> {
  const alto = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < alto; y += 500) {
    await page.mouse.wheel(0, 500);
    await sleep(250);
  }
  await sleep(1500);
}

async function inventario(page: Page, seccion: string): Promise<Bloque[]> {
  return page.evaluate((selSeccion) => {
    const padres = new Map<Element, number>();
    for (const m of document.querySelectorAll('.split-line-mask, [class$="-mask"], [class*="-mask "]')) {
      const p = m.parentElement;
      if (p) padres.set(p, (padres.get(p) ?? 0) + 1);
    }
    return [...padres.entries()].map(([p, n]) => {
      const s = p.closest(selSeccion);
      return {
        seccion:
          s?.getAttribute('data-page-builder-section') ??
          s?.getAttribute('data-section') ??
          '¿fuera de sección?',
        tag: p.tagName.toLowerCase(),
        clase: String(p.className).slice(0, 60),
        lineas: n,
        texto: (p.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 70),
      };
    });
  }, seccion);
}

try {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));

  const cx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await cx.newPage();
  await p.goto(REF, { waitUntil: 'load', timeout: 90_000 });
  await p.bringToFront();
  await sleep(8000);
  await recorrer(p);
  const ref = await inventario(p, '[data-page-builder-section]');
  await cx.close();

  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  const cn = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pn = await cn.newPage();
  await pn.goto(preview.url, { waitUntil: 'load' });
  await pn.bringToFront();
  await sleep(6000);
  await recorrer(pn);
  const nuestro = await inventario(pn, '[data-section]');
  await cn.close();
  preview.stop();

  say('== BLOQUES QUE ENTRAN POR LÍNEAS ENMASCARADAS (.split-line-mask) · 1440 ==');
  say('');
  say(`-- REFERENCIA: ${ref.length} bloques`);
  for (const b of ref)
    say(`   ${b.seccion.padEnd(26)} <${b.tag}> ${String(b.lineas).padStart(2)} líneas · "${b.texto}"`);
  say('');
  say(`-- NUESTRO: ${nuestro.length} bloques`);
  for (const b of nuestro)
    say(`   ${b.seccion.padEnd(26)} <${b.tag}> ${String(b.lineas).padStart(2)} líneas · "${b.texto}"`);
  writeFileSync(resolve('recon', 'split-mask.json'), JSON.stringify({ ref, nuestro }, null, 2), 'utf8');
  writeFileSync(resolve('recon', 'split-mask.txt'), L.join('\n'), 'utf8');
  say('');
  say('Guardado en recon/split-mask.{txt,json}');
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
