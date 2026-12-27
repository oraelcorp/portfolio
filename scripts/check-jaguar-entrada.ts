// scripts/check-jaguar-entrada.ts — el jaguar aparece UNA sola vez, con su onda, y nunca antes de que
// se retire el preloader. Experimento exp-preloader-pill. Uso: npm run verify -- check-jaguar-entrada
//
// En cada cuadro lee del canvas, justo tras dibujarse, cuántos píxeles llevan tinta. Casos: vídeo a
// 1440 y a 390, foto de respaldo, `?2d`, recarga sin preloader y reduced-motion (completo y quieto).
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4299;
const OUT = resolve('screenshots', 'preloader-salida');
let fallos = 0;
const check = (ok: boolean, nombre: string, detalle: string): void => {
  console.log(`${ok ? 'OK   ' : 'FALLO'} ${nombre} — ${detalle}`);
  if (!ok) fallos++;
};

// Se cuelga de rAF antes que el sitio y re-encola su lectura en cada cuadro: lee dentro de la misma
// tarea en que el motor dibujó, que es cuando un canvas WebGL sin preserveDrawingBuffer se deja leer.
const SONDA = `(() => {
  const d = (window.__j = { m: [], fin: false });
  const c = document.createElement('canvas'); c.width = 120; c.height = 160;
  const g = c.getContext('2d', { willReadFrequently: true });
  const raf = window.requestAnimationFrame.bind(window);
  let pend = false, fuera = null;
  const leer = () => {
    pend = false;
    const t = performance.now(), el = document.querySelector('[data-ascii]');
    if (!el || d.fin) return;
    const capa = !!document.querySelector('[data-preloader]');
    if (!capa && fuera === null) fuera = t;
    g.clearRect(0, 0, 120, 160);
    let n = 0;
    if (el.width > 1) { g.drawImage(el, 0, 0, 120, 160); const p = g.getImageData(0, 0, 120, 160).data; for (let i = 3; i < p.length; i += 4) if (p[i] > 24) n++; }
    d.m.push({ t: fuera === null ? null : t - fuera, capa, n, corte: !!document.querySelector('[data-preloader]')?.style.clipPath });
    if (fuera !== null && t - fuera > 4200) d.fin = true;
  };
  window.requestAnimationFrame = (f) => raf((t) => { f(t); if (!pend) { pend = true; queueMicrotask(leer); } });
})()`;

interface M {
  t: number | null;
  capa: boolean;
  n: number;
  corte: boolean;
}

async function muestrear(page: Page): Promise<M[]> {
  await page.bringToFront();
  await page.waitForFunction(() => (window as unknown as { __j: { fin: boolean } }).__j.fin, null, {
    timeout: 30_000,
  });
  return page.evaluate(() => (window as unknown as { __j: { m: M[] } }).__j.m);
}

function juzgar(nombre: string, m: M[], quieto = false, hayCapa = true): void {
  const final = m[m.length - 1]!.n;
  const caida = m.filter((x) => x.corte);
  if (quieto) {
    const vis = m.filter((x) => x.t !== null).map((x) => x.n);
    const min = Math.min(...vis);
    check(
      final > 300 && min > final * 0.9,
      nombre,
      `tinta tras irse la capa: mínimo ${min}, final ${final} (no se vuelve a borrar)`,
    );
    return;
  }
  const antes = Math.max(0, ...m.filter((x) => x.capa).map((x) => x.n));
  // Una sola aparición: tras verse, la tinta no vuelve a casi cero. No se exige que solo suba, porque
  // el animal se mueve en el vídeo y su tinta cambia sola (a 390, hasta la tercera parte del pico).
  let tope = 0;
  let caidaMin = 1;
  for (const x of m) {
    tope = Math.max(tope, x.n);
    if (tope > 300) caidaMin = Math.min(caidaMin, x.n / tope);
  }
  const media = m.find((x) => x.t !== null && x.n > final / 2)?.t ?? NaN;
  check(
    antes === 0 && (!hayCapa || caida.length > 10) && final > 300 && caidaMin > 0.12,
    nombre,
    `con la capa puesta ${antes} (${caida.length} cuadros de caída) · mitad de la tinta a ${media.toFixed(0)} ms · final ${final} · lo mínimo tras aparecer, ${(caidaMin * 100).toFixed(0)} % del pico`,
  );
}

async function caso(
  b: Browser,
  url: string,
  nombre: string,
  w: number,
  h: number,
  extra: { reducido?: boolean; recarga?: boolean } = {},
): Promise<void> {
  const ctx = await b.newContext({
    viewport: { width: w, height: h },
    isMobile: w < 600,
    hasTouch: w < 600,
    reducedMotion: extra.reducido ? 'reduce' : 'no-preference',
  });
  const page = await ctx.newPage();
  const errores: string[] = [];
  page.on('console', (x) => x.type() === 'error' && errores.push(x.text()));
  page.on('pageerror', (e) => errores.push(e.message));
  await page.addInitScript(SONDA);
  await page.goto(url, { waitUntil: 'commit' });
  if (nombre.startsWith('vídeo')) {
    // Una captura a mitad de la caída, para mirarla: la zona del retrato tiene que estar vacía.
    await page.waitForFunction(
      () =>
        /100% [3-9]\d/.test(document.querySelector<HTMLElement>('[data-preloader]')?.style.clipPath ?? ''),
      null,
      { timeout: 20_000 },
    );
    await page.screenshot({ path: join(OUT, `jaguar-caida-${w}.png`) });
  }
  juzgar(nombre, await muestrear(page), extra.reducido);
  if (nombre.startsWith('vídeo')) await page.screenshot({ path: join(OUT, `jaguar-final-${w}.png`) });
  if (extra.recarga) {
    await page.reload();
    juzgar(`${nombre}, recarga sin preloader`, await muestrear(page), false, false);
  }
  if (errores.length) check(false, `${nombre}: consola`, errores.join(' | '));
  await ctx.close();
}

try {
  mkdirSync(OUT, { recursive: true });
  const preview = startPreview(PUERTO);
  await new Promise((r) => setTimeout(r, 1500));
  // Sin ventana a propósito: con la pantalla del equipo apagada, una ventana baja a 1 cuadro por
  // segundo y la caída se salta entera. Sin ventana usa la misma GPU y no depende de la pantalla.
  const b = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  await caso(b, preview.url, 'vídeo 1440', 1440, 900, { recarga: true });
  await caso(b, preview.url, 'vídeo 390 táctil', 390, 844);
  await caso(b, `${preview.url}?glrespaldo`, 'foto de respaldo 390', 390, 844);
  await caso(b, `${preview.url}?2d`, 'Canvas 2D 1440', 1440, 900);
  await caso(b, preview.url, 'reduced-motion 1440', 1440, 900, { reducido: true });
  preview.stop();
  console.log(fallos ? `${fallos} FALLO(S)` : 'TODO OK');
  process.exitCode = fallos ? 1 : 0;
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
