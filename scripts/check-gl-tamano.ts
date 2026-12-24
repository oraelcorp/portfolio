// scripts/check-gl-tamano.ts — el motor WebGL vigila el tamaño de su canvas. Experimento exp-aktiv,
// Fase 4b (2026-12-24). Uso: npm run verify -- check-gl-tamano
//
// Antes: `resize()` solo corría en `init()`. El canvas del pie, oculto por debajo de 64rem, no se
// dimensionaba nunca y su primer muestreo iba a un FBO sin textura (los dos
// `GL_INVALID_FRAMEBUFFER_OPERATION` de la consola en móvil), además de cargar la foto y dibujar
// cada fotograma sin que nadie lo viera; y al girar el teléfono el hero conservaba la rejilla del
// arranque. Aquí se comprueba, en una sola página que cambia de tamaño:
//   1. 390x844 táctil: sin errores GL, el pie NO pide su foto ni arranca, el hero sí se ve;
//   2. a 1280x800 el pie se hace visible: pide la foto, arranca y dibuja; el hero cambia de rejilla;
//   3. de vuelta a 390x844: el pie para su bucle (su `glMs` deja de cambiar);
//   4. "girado" a 844x390: el hero se redimensiona a la rejilla nueva y sigue con tinta;
//   5. en ningún momento hay errores de WebGL en la consola.
import { chromium, type Page } from 'playwright';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4217;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
let fallos = 0;
function check(nombre: string, ok: boolean, detalle = ''): void {
  if (!ok) fallos++;
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${nombre}${detalle ? ` — ${detalle}` : ''}`);
}

interface Lienzo {
  ready: string | undefined;
  etapa: string | undefined;
  fuente: string | undefined;
  grid: string | undefined;
  ms: string | undefined;
  buffer: string;
  tinta: number;
}

async function lienzo(page: Page, sel: string): Promise<Lienzo> {
  return page.evaluate((s) => {
    const c = document.querySelector<HTMLCanvasElement>(s);
    if (!c) throw new Error(`sin ${s}`);
    let tinta = -1;
    if (c.width > 0 && c.height > 0 && c.dataset.glReady) {
      const off = document.createElement('canvas');
      off.width = 120;
      off.height = Math.max(1, Math.round((c.height / c.width) * 120));
      const x = off.getContext('2d');
      if (x) {
        x.drawImage(c, 0, 0, off.width, off.height);
        const d = x.getImageData(0, 0, off.width, off.height).data;
        tinta = 0;
        for (let i = 0; i < d.length; i += 4)
          if (0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0) >= 26) tinta++;
      }
    }
    return {
      ready: c.dataset.glReady,
      etapa: c.dataset.glEtapa,
      fuente: c.dataset.glFuente,
      grid: c.dataset.glGrid,
      ms: c.dataset.glMs,
      buffer: `${c.width}x${c.height}`,
      tinta,
    };
  }, sel);
}

const HERO = '[data-ascii]';
const PIE = '[data-ascii-footer]';

try {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  const page = await ctx.newPage();
  const erroresGL: string[] = [];
  page.on('console', (m) => {
    if (/GL_INVALID|WebGL/i.test(m.text())) erroresGL.push(m.text().slice(0, 120));
  });
  // Se cuentan ASIGNACIONES de `src`, no peticiones de red: el preloader ya precarga la misma
  // foto (src/core/preloader.ts), así que la del pie sale de la caché y no deja petición propia.
  // La del preloader es siempre la primera; cualquier otra es del pie (el hero va con vídeo).
  await page.addInitScript(() => {
    const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    if (!d?.set || !d.get) return;
    const w = window as unknown as { __fotoSrc: number };
    w.__fotoSrc = 0;
    const set = d.set;
    Object.defineProperty(HTMLImageElement.prototype, 'src', {
      ...d,
      set(this: HTMLImageElement, v: string) {
        if (String(v).includes('/img/portrait/portrait.png')) w.__fotoSrc++;
        set.call(this, v);
      },
    });
  });
  const fotoDelPie = (): Promise<number> =>
    page.evaluate(() => Math.max(0, (window as unknown as { __fotoSrc: number }).__fotoSrc - 1));

  console.log('== EL MOTOR VIGILA EL TAMAÑO DE SU CANVAS ==');
  await page.goto(preview.url, { waitUntil: 'load', timeout: 60_000 });
  await page.bringToFront();
  await page.waitForFunction(
    (s) => document.querySelector<HTMLElement>(s)?.dataset.glReveal === '1.000',
    HERO,
    {
      timeout: 30_000,
    },
  );
  await sleep(500);

  console.log('\n-- 1. 390x844 táctil');
  const h1 = await lienzo(page, HERO);
  const p1 = await lienzo(page, PIE);
  check('el hero se ve', h1.tinta > 200, `rejilla ${h1.grid} · tinta ${h1.tinta}`);
  check(
    'el pie oculto NO arranca',
    p1.ready === undefined,
    `etapa "${p1.etapa ?? '-'}" · búfer ${p1.buffer}`,
  );
  const f1 = await fotoDelPie();
  check(
    'el pie oculto NO pide su foto',
    f1 === 0 && h1.fuente === 'video',
    `${f1} asignación(es) de src aparte de la del preloader · fuente del hero ${h1.fuente ?? '-'}`,
  );
  check('sin errores de WebGL en consola', erroresGL.length === 0, erroresGL.join(' | ') || 'ninguno');

  console.log('\n-- 2. 1280x800 (el pie pasa a verse)');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForFunction((s) => document.querySelector<HTMLElement>(s)?.dataset.glReady === '1', PIE, {
    timeout: 15_000,
  });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await sleep(1500);
  const p2 = await lienzo(page, PIE);
  const h2 = await lienzo(page, HERO);
  check('el pie arranca al hacerse visible', p2.ready === '1', `rejilla ${p2.grid} · búfer ${p2.buffer}`);
  const f2 = await fotoDelPie();
  check('y pide su foto entonces', f2 === 1, `${f2} asignación(es) de src aparte de la del preloader`);
  check('y dibuja', p2.tinta > 200, `tinta ${p2.tinta}`);
  check('el hero cambia de rejilla con el tamaño', h2.grid !== h1.grid, `${h1.grid} → ${h2.grid}`);

  console.log('\n-- 3. de vuelta a 390x844 (el pie se oculta)');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(800);
  const p3a = await lienzo(page, PIE);
  await sleep(700);
  const p3b = await lienzo(page, PIE);
  check('el pie oculto para su bucle', p3a.ms === p3b.ms, `glMs ${p3a.ms ?? '-'} → ${p3b.ms ?? '-'}`);
  const h3 = await lienzo(page, HERO);
  check('el hero vuelve a la rejilla de móvil', h3.grid === h1.grid, `${h3.grid} (al arrancar ${h1.grid})`);

  console.log('\n-- 4. girado a 844x390');
  await page.setViewportSize({ width: 844, height: 390 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(1200);
  const h4 = await lienzo(page, HERO);
  check(
    'el hero se redimensiona al girar',
    h4.grid !== h3.grid,
    `${h3.grid} → ${h4.grid} · búfer ${h4.buffer}`,
  );
  check('y sigue con tinta', h4.tinta > 200, `tinta ${h4.tinta}`);

  console.log('\n-- 5. toda la corrida');
  check('ningún error de WebGL en consola', erroresGL.length === 0, erroresGL.join(' | ') || 'ninguno');

  console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO(S)`);
  await ctx.close();
  await browser.close();
  preview.stop();
  process.exit(fallos === 0 ? 0 : 1);
} catch (e) {
  console.error(e);
  process.exit(1);
}
