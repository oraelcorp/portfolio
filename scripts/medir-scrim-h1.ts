// scripts/medir-scrim-h1.ts — ¿cuánto emborrona el scrim del nav la línea 0 del H1? SOLO MIDE.
// Experimento exp-aktiv, cierre del pendiente del scrim tras la Fase 4. Uso: npm run verify -- medir-scrim-h1
//
// Nitidez = media de |gradiente| de luminancia (diferencias hacia delante, módulo) dentro de la
// caja de TINTA de la línea, expresada en % de la misma medida con el scrim apagado. La línea 1
// del H1, que queda fuera del scrim, es el testigo: debe dar ~100 % en todos los estados.
// Tres estados en la MISMA carga, alternados por rondas para que el retrato vivo de detrás
// (por debajo de 64rem va detrás del texto) cambie lo menos posible entre uno y otro:
//   · actual  — el CSS servido, sin tocar;
//   · cola    — el scrim anterior, `inset-block: 0 -55%`, inyectado (el estado de antes);
//   · control — `.nav::before { display: none }`.
// Por debajo de 1024 px se emula móvil táctil (DPR 2), igual que `medir-hero-cajas` con MOVIL_HASTA=1024.
// Mandos: `ANCHOS=320x640,390x844` · `RONDAS=7`.
import { chromium, type Page } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4311;
const OUT = resolve('screenshots', 'scrim-h1');
const RONDAS = Number(process.env.RONDAS ?? 7);
const ANCHOS: Array<[number, number]> = process.env.ANCHOS
  ? process.env.ANCHOS.split(',').map((x) => x.split('x').map(Number) as [number, number])
  : [
      [320, 640],
      [390, 844],
      [768, 1024],
      [1023, 768],
    ];
const ESTADOS = {
  actual: '',
  cola: '.nav::before{inset-block:0 -55%}',
  control: '.nav::before{display:none}',
} as const;
type Estado = keyof typeof ESTADOS;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};
const mediana = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] ?? NaN) : ((s[m - 1] ?? NaN) + (s[m] ?? NaN)) / 2;
};

interface Caja {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Caja de tinta de una línea del H1: unión de los rects de sus nodos de texto (no de las barras). */
async function cajaLinea(page: Page, i: number): Promise<Caja> {
  return page.evaluate((idx) => {
    const linea = document.querySelector(`[data-hero-title] [data-line="${idx}"]`);
    if (!linea) throw new Error(`no encuentro la línea ${idx} del H1`);
    const w = document.createTreeWalker(linea, NodeFilter.SHOW_TEXT);
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const q of r.getClientRects()) {
        x0 = Math.min(x0, q.left);
        y0 = Math.min(y0, q.top);
        x1 = Math.max(x1, q.right);
        y1 = Math.max(y1, q.bottom);
      }
    }
    x0 = Math.max(0, Math.floor(x0));
    y0 = Math.max(0, Math.floor(y0));
    return { x: x0, y: y0, width: Math.ceil(x1) - x0, height: Math.ceil(y1) - y0 };
  }, i);
}

/** Media de |∇L| de un recorte de pantalla, decodificado en la propia página con un canvas. */
async function gradiente(page: Page, clip: Caja): Promise<number> {
  const b64 = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (src) => {
    const img = new Image();
    img.src = `data:image/png;base64,${src}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d');
    if (!g) throw new Error('sin contexto 2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const W = c.width,
      H = c.height;
    const lum = new Float32Array(W * H);
    for (let p = 0; p < W * H; p++)
      lum[p] = 0.2126 * (d[p * 4] ?? 0) + 0.7152 * (d[p * 4 + 1] ?? 0) + 0.0722 * (d[p * 4 + 2] ?? 0);
    let s = 0,
      n = 0;
    for (let y = 0; y < H - 1; y++)
      for (let x = 0; x < W - 1; x++) {
        const p = y * W + x;
        const gx = (lum[p + 1] ?? 0) - (lum[p] ?? 0);
        const gy = (lum[p + W] ?? 0) - (lum[p] ?? 0);
        s += Math.hypot(gx, gy);
        n++;
      }
    return n ? s / n : NaN;
  }, b64);
}

async function ponerEstado(page: Page, e: Estado): Promise<void> {
  await page.evaluate((css) => {
    let st = document.getElementById('sonda-scrim');
    if (!st) {
      st = document.createElement('style');
      st.id = 'sonda-scrim';
      document.head.append(st);
    }
    st.textContent = css;
  }, ESTADOS[e]);
  // Dos frames para que el compositor rehaga el backdrop-filter, y un margen.
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  );
  await sleep(60);
}

try {
  mkdirSync(OUT, { recursive: true });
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

  say(`== NITIDEZ DE LA LÍNEA 0 DEL H1 BAJO EL SCRIM · % frente al control sin scrim, ${RONDAS} rondas ==`);
  say('   ancho   línea 0: actual [rango]      cola [rango]       | línea 1 (testigo): actual   cola');
  const json: Record<string, unknown> = {};
  for (const [ancho, alto] of ANCHOS) {
    const movil = ancho < 1024;
    const ctx = await browser.newContext({
      viewport: { width: ancho, height: alto },
      ...(movil ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
    });
    const page = await ctx.newPage();
    await page.goto(preview.url, { waitUntil: 'load', timeout: 90_000 });
    await page.bringToFront();
    await sleep(9000); // preloader + entrada completa

    const c0 = await cajaLinea(page, 0);
    const c1 = await cajaLinea(page, 1);
    const geo = await page.evaluate(() => {
      const nav = document.querySelector('.nav');
      if (!nav) throw new Error('sin .nav');
      const r = nav.getBoundingClientRect();
      const b = getComputedStyle(nav, '::before');
      return { navAbajo: r.bottom, scrimAbajo: r.bottom - parseFloat(b.bottom), inset: b.insetBlock };
    });
    const ratios: Record<'l0' | 'l1', Record<'actual' | 'cola', number[]>> = {
      l0: { actual: [], cola: [] },
      l1: { actual: [], cola: [] },
    };
    for (let k = 0; k < RONDAS; k++) {
      const g: Record<Estado, { l0: number; l1: number }> = {} as never;
      for (const e of ['control', 'actual', 'cola', 'control'] as const) {
        await ponerEstado(page, e);
        const v = { l0: await gradiente(page, c0), l1: await gradiente(page, c1) };
        // El control se toma antes y después de los otros dos y se promedia: así la deriva del
        // retrato vivo durante la ronda afecta por igual a los dos estados que se comparan.
        g[e] =
          e === 'control' && g.control ? { l0: (g.control.l0 + v.l0) / 2, l1: (g.control.l1 + v.l1) / 2 } : v;
      }
      for (const l of ['l0', 'l1'] as const)
        for (const e of ['actual', 'cola'] as const) ratios[l][e].push((100 * g[e][l]) / g.control[l]);
    }
    for (const e of ['actual', 'cola'] as const) {
      await ponerEstado(page, e);
      await page.screenshot({
        path: join(OUT, `${ancho}-${e}.png`),
        clip: { x: 0, y: 0, width: ancho, height: Math.min(alto, c1.y + c1.height + 24) },
      });
    }
    const fila = (xs: number[]): string =>
      `${mediana(xs).toFixed(1).padStart(6)} % [${Math.min(...xs).toFixed(1)}–${Math.max(...xs).toFixed(1)}]`;
    say(
      `   ${String(ancho).padStart(5)}   ${fila(ratios.l0.actual)}   ${fila(ratios.l0.cola)} | ` +
        `${mediana(ratios.l1.actual).toFixed(1).padStart(6)} % ${mediana(ratios.l1.cola).toFixed(1).padStart(6)} %`,
    );
    say(
      `           línea 0 en y ${c0.y}–${c0.y + c0.height} px · nav hasta ${geo.navAbajo.toFixed(0)} px · ` +
        `scrim actual hasta ${geo.scrimAbajo.toFixed(0)} px (inset-block ${geo.inset})`,
    );
    json[String(ancho)] = { c0, c1, geo, ratios };
    await ctx.close();
  }
  say();
  say(`Capturas en ${OUT} (<ancho>-actual.png / <ancho>-cola.png).`);
  writeFileSync(resolve('recon', 'scrim-h1.txt'), L.join('\n') + '\n', 'utf8');
  writeFileSync(resolve('recon', 'scrim-h1.json'), JSON.stringify(json, null, 2), 'utf8');
  await browser.close();
  preview.stop();
  process.exit(0);
} catch (e) {
  console.error(e);
  process.exit(1);
}
