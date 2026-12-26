// scripts/medir-retrato-movil.ts — ¿se ve la cabeza del jaguar en móvil, y chocan los controles?
// Experimento exp-aktiv, Fase 4b. Uso: npm run verify -- medir-retrato-movil
//
// Reescrita el 2026-12-26: antes comparaba las variantes del probador TEMPORAL `?m=` (está en el
// historial de git); ahora comprueba el diseño decidido. Congela el vídeo en 12 instantes del loop
// y mide sobre CAPTURAS (no `drawImage` del canvas WebGL, que devolvió franjas a cero):
//   - hueco entre los botones y la primera tinta;
//   - % de tinta de la CABEZA (franja 0.42–0.70 del alto del canvas) bajo texto, botones, clientes y
//     bajo el botón "tap for…"; este último, además, separando la CARA del lomo (ver CARA_X);
//   - el canvas cubre la primera pantalla sin asomar su borde inferior, y los clientes van debajo;
//   - el botón: visible, dentro de la franja del fundido, 44 px, sin pisar nada, y su rótulo.
// `foto` fuerza el respaldo rechazando `play()`, como el modo de bajo consumo.
// Mandos: ANCHOS=320x640,402x690 · Salida: screenshots/retrato-movil/final/ y recon/retrato-movil.txt
import { chromium, type Browser, type Page } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4221;
const OUT = 'screenshots/retrato-movil/final';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const TAMANOS = (process.env.ANCHOS ?? '320x640,375x553,390x844,402x690,430x932,768x1024,844x390')
  .split(',')
  .map((s) => s.split('x').map(Number) as [number, number]);
const INSTANTES = Array.from({ length: 12 }, (_, i) => +(i * 0.633 + 0.1).toFixed(2));
const FUNDIDO = 48;
const CABEZA = [0.42, 0.7] as const;
/** Ancho de la cara (hocico, ojos, mandíbula) en fracción del ALTO del canvas, que es lo que fija la
 *  escala. El jaguar se mueve de lado durante el loop, así que se cuenta desde el hocico de CADA
 *  instante: la primera columna con tinta densa. Leído de las capturas de los 12 instantes. */
const CARA_ANCHO = 0.14;
/** A 320x640 el rótulo roza la punta de la mandíbula, ya casi fundida (2.2 % en el peor instante):
 *  no hay otro sitio en esa pantalla. En los demás tamaños tiene que ser 0. */
const CARA_TOPE = (w: number): number => (w <= 320 ? 0.03 : 0);

type Caja = [number, number, number, number];
let fallos = 0;

async function congelar(page: Page, t: number): Promise<void> {
  await page.evaluate(async (tt) => {
    const g = (window as unknown as { __asciiGL: Record<string, unknown> }).__asciiGL;
    const v = g.clip as HTMLVideoElement;
    g.frozen = true;
    v.pause();
    await new Promise<void>((res) => {
      v.addEventListener('seeked', () => res(), { once: true });
      v.currentTime = tt;
      setTimeout(res, 1500);
    });
    g.lastSample = 0;
    g.sampleSeq = 0;
  }, t);
  await sleep(600); // con menos, la captura salía con la pose anterior
}

async function medir(page: Page, w: number, h: number, canvas: Caja, ui: Caja[], hint: Caja) {
  const b64 = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ({ b64, w, h, canvas, ui, hint, CABEZA, CARA_ANCHO }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const o = document.createElement('canvas');
      o.width = w;
      o.height = h;
      const x = o.getContext('2d')!;
      x.drawImage(img, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data;
      const en = (px: number, py: number, b: number[]): boolean =>
        px >= b[0]! && px < b[2]! && py >= b[1]! && py < b[3]!;
      const alto = canvas[3] - canvas[1];
      const tinta = (i: number, j: number): boolean => {
        const n = (j * w + i) * 4;
        return 0.2126 * d[n]! + 0.7152 * d[n + 1]! + 0.0722 * d[n + 2]! >= 26;
      };
      let hocico = 0;
      for (let i = 0; i < w; i++) {
        let col = 0;
        for (let j = Math.ceil(canvas[1] + 0.5 * alto); j < Math.min(h, canvas[1] + CABEZA[1] * alto); j++)
          if (tinta(i, j)) col++;
        if (col > 0.03 * alto) {
          hocico = i;
          break;
        }
      }
      const r = { hocico, primera: -1, cabeza: 0, bajoUI: 0, bajoHint: 0, caraBajoHint: 0 };
      for (let j = 0; j < h; j++) {
        let fila = 0;
        for (let i = 0; i < w; i++) {
          if (!tinta(i, j)) continue;
          fila++;
          const fy = (j - canvas[1]) / alto;
          if (fy < CABEZA[0] || fy > CABEZA[1]) continue;
          r.cabeza++;
          if (ui.some((b) => en(i, j, b))) r.bajoUI++;
          if (en(i, j, hint)) {
            r.bajoHint++;
            if (i < hocico + CARA_ANCHO * alto) r.caraBajoHint++;
          }
        }
        if (fila >= 2 && r.primera < 0) r.primera = j;
      }
      return r;
    },
    { b64, w, h, canvas, ui, hint, CABEZA, CARA_ANCHO },
  );
}

async function caso(browser: Browser, url: string, w: number, h: number, foto: boolean): Promise<string[]> {
  const log = [`\n== ${w}x${h}${foto ? ' · foto de respaldo' : ''} ==`];
  const check = (n: string, ok: boolean, det = ''): void => {
    if (!ok) fallos++;
    log.push(`${ok ? 'OK  ' : 'FAIL'}  ${n}${det ? ` — ${det}` : ''}`);
  };
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  if (foto)
    await ctx.addInitScript(() => {
      HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('simulado', 'NotAllowedError'));
    });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(
    () => document.querySelector<HTMLElement>('[data-ascii]')?.dataset.glReveal === '1.000',
    null,
    { timeout: 60_000 },
  );
  await sleep(1800); // entrada del texto y de los clientes

  const g = await page.evaluate(() => {
    const c = (r: DOMRect): [number, number, number, number] => [r.left, r.top, r.right, r.bottom];
    const de = (s: string) => [...document.querySelectorAll(s)].map((e) => c(e.getBoundingClientRect()));
    const texto = [...document.querySelectorAll('.hero__title, .hero__sub')].flatMap((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return [...r.getClientRects()].map(c);
    });
    const b = document.querySelector<HTMLElement>('.hero__hint')!;
    return {
      scroll: scrollY,
      canvas: de('[data-ascii]')[0]!,
      hero: de('.hero')[0]!,
      texto,
      botones: de('.hero__text .hero__actions > *'),
      clientes: de('.hero__clients > *'),
      hint: c(b.getBoundingClientRect()),
      hintLinea: (() => {
        const r = document.createRange();
        r.selectNodeContents(b);
        return c(r.getBoundingClientRect());
      })(),
      hintOpacidad: Number(getComputedStyle(b).opacity),
      hintTexto: b.innerText,
      fuente: document.querySelector<HTMLElement>('[data-ascii]')!.dataset.glFuente,
      ancho: document.documentElement.scrollWidth,
      // Proporción con que se pinta la fuente: ancho/alto del recorte en píxeles REALES de la fuente
      // entre ancho/alto de la rejilla. 1 = sin deformar (la foto salía a 0.857 hasta el 2026-12-26).
      proporcion: (() => {
        const m = (window as unknown as { __asciiGL: Record<string, unknown> }).__asciiGL;
        const [, , rw, rh] = (m.srcRect as () => number[]).call(m);
        const s = m.video as HTMLImageElement & HTMLVideoElement;
        const [iw, ih] = m.isVideo ? (m.srcSize as number[]) : [s.naturalWidth, s.naturalHeight];
        const n = (k: string): number => m[k] as number;
        return (n('cols') * n('cw')) / (n('rows') * n('ch')) / ((rw! * iw!) / (rh! * ih!));
      })(),
    };
  });
  const vertical = h > w;
  const finBotones = Math.max(...g.botones.map((b) => b[3]));
  const ui = [...g.texto, ...g.botones, ...g.clientes];
  const slug = `${w}x${h}${foto ? '-foto' : ''}`;
  check('fuente esperada', g.fuente === (foto ? 'foto' : 'video'), g.fuente);
  check(
    'el jaguar no sale deformado',
    Math.abs(g.proporcion - 1) < 0.01,
    `ancho ×${g.proporcion.toFixed(3)}`,
  );
  check('sin desborde horizontal', g.ancho <= w, `${g.ancho} px`);

  const [hx0, hy0, hx1, hy1] = g.hint;
  const choca = ui.filter((b) => b[0] < hx1 && b[2] > hx0 && b[1] < hy1 && b[3] > hy0).length;
  check(
    'el botón ASCII se ve en la primera pantalla y mide ≥ 44 px',
    g.hintOpacidad > 0.99 && hy1 <= h && hy0 >= 0 && hx1 <= w && hy1 - hy0 >= 44,
    `"${g.hintTexto}" x ${hx0.toFixed(0)}–${hx1.toFixed(0)} · y ${hy0.toFixed(0)}–${hy1.toFixed(0)}`,
  );
  check('y no pisa texto, botones ni clientes', choca === 0, `${choca} choques`);
  if (vertical) {
    check('dentro de la franja del fundido', hy0 >= h - FUNDIDO);
    check(
      'el canvas cubre la primera pantalla (ni sube del hero ni asoma por abajo)',
      g.canvas[1] >= -0.5 && g.canvas[3] >= h - 0.5,
      `y ${g.canvas[1].toFixed(0)}–${g.canvas[3].toFixed(0)}`,
    );
    const yCli = Math.min(...g.clientes.map((b) => b[1]));
    check('los clientes van debajo de la primera pantalla', yCli >= h, `y=${yCli.toFixed(0)}`);
  }
  await page.screenshot({ path: `${OUT}/${slug}-pantalla.png` });
  await page.screenshot({
    path: `${OUT}/${slug}-hero.png`,
    fullPage: true,
    clip: { x: 0, y: 0, width: w, height: g.hero[3] + 40 },
  });

  if (vertical) {
    const css =
      '.hero__text,.hero__clients,.hero__hint,.nav{visibility:hidden}.hero__text *,.nav *{visibility:hidden}';
    const estilo = await page.addStyleTag({ content: css });
    const huecos: number[] = [];
    const s = { cabeza: 0, bajoUI: 0, bajoHint: 0, cara: 0, peorHint: 0, peorCara: 0, veces: 0 };
    for (const t of foto ? [0] : INSTANTES) {
      if (!foto) await congelar(page, t);
      const m = await medir(page, w, h, g.canvas, ui, g.hintLinea); // lo que se ve es la línea: no lleva caja
      huecos.push(m.primera - finBotones);
      s.cabeza += m.cabeza;
      s.bajoUI += m.bajoUI;
      s.bajoHint += m.bajoHint;
      s.cara += m.caraBajoHint;
      if (m.caraBajoHint > 0) s.veces++;
      s.peorHint = Math.max(s.peorHint, m.bajoHint / m.cabeza);
      s.peorCara = Math.max(s.peorCara, m.caraBajoHint / m.cabeza);
      // Con el botón puesto, para juzgar a ojo cada instante
      if (!foto && w === 320) {
        await estilo.evaluate((e) => ((e as HTMLStyleElement).disabled = true));
        await page.screenshot({ path: `${OUT}/320-instantes/${t.toFixed(2)}.png` });
        await estilo.evaluate((e) => ((e as HTMLStyleElement).disabled = false));
      }
    }
    huecos.sort((a, b) => a - b);
    const pc = (n: number): string => `${(100 * n).toFixed(1)} %`;
    log.push(
      `      hueco botones→tinta: mín ${huecos[0]!.toFixed(0)} · mediana ${huecos[huecos.length >> 1]!.toFixed(0)} · máx ${huecos.at(-1)!.toFixed(0)} px` +
        ` · fin de la cabeza a ${(h - g.canvas[1] - CABEZA[1] * (g.canvas[3] - g.canvas[1])).toFixed(0)} px del corte`,
    );
    check('la cabeza nunca toca los botones', huecos[0]! > 0);
    check('cabeza bajo texto, botones o clientes: 0', s.bajoUI === 0, pc(s.bajoUI / s.cabeza));
    check(
      'el botón ASCII no tapa la cara en ningún instante (a 320, tope 3 %)',
      s.peorCara <= CARA_TOPE(w),
      `cara, peor instante ${pc(s.peorCara)} (la roza en ${s.veces} de ${huecos.length}) · franja 0.42–0.70 entera (con lomo) media ${pc(s.bajoHint / s.cabeza)}, peor ${pc(s.peorHint)}`,
    );
    await estilo.evaluate((e) => (e as HTMLStyleElement).remove());
  }

  // El botón funciona al toque y cambia de rótulo
  await page.touchscreen.tap((hx0 + hx1) / 2, (hy0 + hy1) / 2);
  await sleep(1500);
  const tras = await page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('.hero__hint')!;
    return {
      texto: b.innerText,
      pressed: b.getAttribute('aria-pressed'),
      modo: document.querySelector<HTMLElement>('[data-ascii]')!.dataset.glMode,
    };
  });
  check(
    'al tocarlo pasa a color y cambia de rótulo',
    tras.modo === 'color' &&
      tras.pressed === 'true' &&
      /ascii/i.test(tras.texto) &&
      /color/i.test(g.hintTexto),
    `"${g.hintTexto}" → "${tras.texto}" · ${tras.modo}`,
  );
  await page.screenshot({ path: `${OUT}/${slug}-color.png` });
  await ctx.close();
  return log;
}

try {
  mkdirSync(`${OUT}/320-instantes`, { recursive: true });
  mkdirSync('recon', { recursive: true });
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(300);
  }
  // Geometría sobre fotogramas congelados: correr tamaños a la vez no altera la medida.
  const browser = await chromium.launch({ channel: 'chrome' });
  const casos = TAMANOS.flatMap(([w, h]) => [
    { w, h, foto: false },
    ...(w < 430 ? [{ w, h, foto: true }] : []),
  ]);
  const logs: string[][] = [];
  for (let i = 0; i < casos.length; i += 5)
    logs.push(
      ...(await Promise.all(casos.slice(i, i + 5).map((c) => caso(browser, preview.url, c.w, c.h, c.foto)))),
    );
  const txt = logs.map((l) => l.join('\n')).join('\n');
  console.log(txt);
  console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO(S)`);
  writeFileSync('recon/retrato-movil.txt', txt + '\n');
  await browser.close();
  preview.stop();
  process.exit(fallos === 0 ? 0 : 1);
} catch (e) {
  console.error(e);
  process.exit(1);
}
