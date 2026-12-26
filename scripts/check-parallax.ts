// scripts/check-parallax.ts — el parallax del hero (exp-aktiv, Fase 5). ~80 s.
// Uso: npm run verify -- check-parallax   ·   SOLO=geometria | SOLO=fps
//
// Geometría (en paralelo): el texto y el retrato bajan 0.35 × scroll, la sección siguiente sube a
// velocidad normal, los clientes llegan a verse ENTEROS en algún momento, igual en WebGL y en `?2d`,
// y apagado con reduced-motion, con `?parallax=0` y (de momento) en móvil sin `?parallax=1`.
// Fluidez (en serie): móvil 402x690 a dpr 3 con la CPU ×4 más lenta, subiendo y bajando por el hero,
// alternando con y sin parallax; y el botón FPS CON SCROLL de `?diag`, que es lo que lee Javier.
import { chromium, type Browser, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4234;
const BASE = `http://localhost:${PUERTO}/`;
const OUT = 'screenshots/parallax';
const SOLO = process.env.SOLO ?? '';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
let fallos = 0;
const linea = (txt: string, ok: boolean, det = ''): string => {
  if (!ok) fallos++;
  return `${ok ? 'OK  ' : 'FAIL'}  ${txt}${det ? ` — ${det}` : ''}`;
};

interface Caso {
  w: number;
  h: number;
  q: string;
  activo: boolean;
  reducido?: boolean;
}
const CASOS: Caso[] = [
  { w: 1440, h: 900, q: '', activo: true },
  { w: 1024, h: 768, q: '', activo: true },
  { w: 1280, h: 600, q: '', activo: true },
  { w: 1440, h: 900, q: '?2d', activo: true },
  { w: 844, h: 390, q: '?parallax=1', activo: true },
  { w: 844, h: 390, q: '', activo: false },
  { w: 402, h: 690, q: '?parallax=1', activo: true },
  { w: 390, h: 844, q: '?parallax=1', activo: true },
  { w: 320, h: 640, q: '?parallax=1', activo: true },
  { w: 402, h: 690, q: '', activo: false },
  { w: 1440, h: 900, q: '?parallax=0', activo: false },
  { w: 1440, h: 900, q: '', activo: false, reducido: true },
];

async function abrir(browser: Browser, c: Caso, dpr = 2): Promise<{ page: Page; errores: string[] }> {
  const movil = c.w < 1000;
  const ctx = await browser.newContext({
    viewport: { width: c.w, height: c.h },
    ...(movil ? { isMobile: true, hasTouch: true, deviceScaleFactor: dpr } : {}),
    ...(c.reducido ? { reducedMotion: 'reduce' as const } : {}),
  });
  const page = await ctx.newPage();
  const errores: string[] = [];
  page.on('pageerror', (e) => errores.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errores.push(m.text());
  });
  await page.goto(BASE + c.q, { waitUntil: 'load' });
  await page.waitForFunction(
    () => {
      const d = document.querySelector<HTMLElement>('[data-ascii]')?.dataset;
      return d?.glReveal === '1.000' || d?.reveal === '1.000' || d?.reveal === '1';
    },
    null,
    { timeout: 45_000 },
  );
  await sleep(1800);
  return { page, errores };
}

async function geometria(browser: Browser, c: Caso): Promise<string[]> {
  const nombre = `${c.w}x${c.h}${c.q ? ` ${c.q}` : ''}${c.reducido ? ' reduced-motion' : ''}`;
  const { page, errores } = await abrir(browser, c);
  const leer = () =>
    page.evaluate(() => {
      const q = (s: string): DOMRect => document.querySelector(s)!.getBoundingClientRect();
      const hero = q('[data-section="hero"]');
      const cli = [...document.querySelectorAll('[data-hero-clients] > *')].map((e) =>
        e.getBoundingClientRect(),
      );
      const arriba = Math.min(...cli.map((r) => r.top));
      const abajo = Math.max(...cli.map((r) => r.bottom));
      return {
        y: scrollY,
        alto: hero.height,
        texto: q('[data-hero-text]').top - hero.top,
        retrato: q('[data-ascii]').top - hero.top,
        siguiente: q('[data-section="stats"]').top,
        // Enteros: dentro de la pantalla y sin que la sección siguiente los tape
        clientes: arriba >= 0 && abajo <= Math.min(innerHeight, hero.bottom),
        ancho: document.documentElement.scrollWidth,
      };
    });
  const cero = await leer();
  let peorTexto = 0;
  let peorRetrato = 0;
  let peorSig = 0;
  let clientes = cero.clientes;
  const k = c.activo ? 0.35 : 0;
  for (let y = 40; y <= cero.alto; y += 40) {
    // Se esperan CUADROS, no milisegundos: con varias páginas a la vez, 110 ms no garantizaban
    // ninguno y se leía la posición del paso anterior (14 px = 0.35 × 40).
    await page.evaluate(async (v) => {
      window.scrollTo(0, v);
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
    }, y);
    const l = await leer();
    peorTexto = Math.max(peorTexto, Math.abs(l.texto - cero.texto - k * l.y));
    peorRetrato = Math.max(peorRetrato, Math.abs(l.retrato - cero.retrato - k * l.y));
    peorSig = Math.max(peorSig, Math.abs(l.siguiente - (cero.siguiente - l.y)));
    clientes ||= l.clientes;
    if (c.w < 1000 && Math.abs(y - 0.35 * cero.alto) < 20)
      await page.screenshot({ path: `${OUT}/check-${c.w}x${c.h}${c.q.replace(/\W/g, '')}.png` });
  }
  await page.context().close();
  return [
    `\n== ${nombre} · hero ${cero.alto.toFixed(0)} px ==`,
    linea(
      c.activo ? 'texto y retrato bajan 0.35 × scroll, a la par' : 'apagado: nada se mueve aparte',
      peorTexto < 1.5 && peorRetrato < 1.5,
      `desvío máx: texto ${peorTexto.toFixed(2)} px · retrato ${peorRetrato.toFixed(2)} px`,
    ),
    linea('la sección de cifras sube a velocidad normal', peorSig < 1.5, `${peorSig.toFixed(2)} px`),
    linea('los clientes llegan a verse enteros', clientes),
    linea('sin desborde ni errores', cero.ancho <= c.w && errores.length === 0, errores.join(' | ')),
  ];
}

/** Cuadros por segundo durante `s` segundos de vaivén por el hero. */
function vaiven(page: Page, s: number) {
  return page.evaluate(async (dur) => {
    const hero = document.querySelector<HTMLElement>('[data-section="hero"]')!;
    const g = (window as unknown as { __asciiGL: { cuadros: number } }).__asciiGL;
    const d: number[] = [];
    const c0 = g.cuadros;
    const t0 = performance.now();
    let antes = t0;
    while (antes - t0 < dur * 1000) {
      const f = ((antes - t0) / 3000) % 1;
      window.scrollTo(0, (f < 0.5 ? f : 1 - f) * 2 * 0.85 * hero.offsetHeight);
      const t = await new Promise<number>((r) => requestAnimationFrame(() => r(performance.now())));
      d.push(t - antes);
      antes = t;
    }
    const seg = (antes - t0) / 1000;
    const o = [...d].sort((a, b) => a - b);
    return {
      fps: d.length / seg,
      retrato: (g.cuadros - c0) / seg,
      p95: o[Math.floor(0.95 * o.length)]!,
      lentos: (100 * d.filter((x) => x > 25).length) / d.length, // más de cuadro y medio a 60 Hz
    };
  }, s);
}

async function fluidez(browser: Browser): Promise<string[]> {
  const L = ['\n== CUADROS POR SEGUNDO · 402x690 dpr 3 · CPU ×4 más lenta · subiendo y bajando =='];
  const paginas: Array<{ con: boolean; page: Page }> = [];
  for (const con of [false, true]) {
    const { page } = await abrir(
      browser,
      { w: 402, h: 690, q: con ? '?parallax=1' : '?parallax=0', activo: con },
      3,
    );
    await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 4 });
    paginas.push({ con, page });
  }
  const res = { sin: [] as number[], con: [] as number[], lSin: [] as number[], lCon: [] as number[] };
  // Orden ABBA: si la segunda de cada ronda saliera peor por ir segunda, se compensa
  for (let ronda = 1; ronda <= 4; ronda++)
    for (const { con, page } of ronda % 2 ? paginas : [...paginas].reverse()) {
      await page.bringToFront();
      await sleep(400);
      const r = await vaiven(page, 5);
      (con ? res.con : res.sin).push(r.fps);
      (con ? res.lCon : res.lSin).push(r.lentos);
      L.push(
        `      ronda ${ronda} ${con ? 'CON parallax' : 'sin parallax'}: página ${r.fps.toFixed(1)} · retrato ${r.retrato.toFixed(1)} · p95 ${r.p95.toFixed(1)} ms · >25 ms ${r.lentos.toFixed(1)} %`,
      );
    }
  for (const { page } of paginas) await page.context().close();
  const med = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
  L.push(
    linea(
      'con parallax sigue por encima de 60 y sin más cuadros lentos',
      Math.min(...res.con) >= 60 && med(res.lCon) <= med(res.lSin) + 1,
      `media sin ${med(res.sin).toFixed(1)} → con ${med(res.con).toFixed(1)} cuadros/s · coste ${(1000 / med(res.con) - 1000 / med(res.sin)).toFixed(2)} ms por cuadro (de 16.7)`,
    ),
  );
  return L;
}

/** El botón que pulsará Javier en su iPhone. */
async function panel(browser: Browser): Promise<string[]> {
  const { page, errores } = await abrir(browser, { w: 402, h: 690, q: '?diag&parallax=1', activo: true });
  const espera = (re: string): Promise<unknown> =>
    page.waitForFunction((r) => new RegExp(r).test(document.body.innerText), re, {
      timeout: 40_000,
      polling: 300,
    });
  await espera('FPS +RETRATO \\d');
  await page.getByText('FPS CON SCROLL').click();
  await espera('CON SCROLL · parallax');
  const t = await page.evaluate(() => document.body.innerText);
  const lineas = /FPS +RETRATO[\s\S]*?CON SCROLL · parallax[^\n]*/.exec(t)?.[0] ?? '';
  const y = await page.evaluate(() => scrollY);
  await page.screenshot({ path: `${OUT}/diag-scroll.png` });
  await page.context().close();
  const esperado = Number(/activo \((\d+) px\)/.exec(lineas)?.[1] ?? NaN);
  return [
    '\n== ?diag · FPS CON SCROLL ==',
    lineas,
    linea('mide con el parallax activo y vuelve a su sitio', esperado > 100 && y === 0 && !errores.length),
  ];
}

mkdirSync(OUT, { recursive: true });
const preview = startPreview(PUERTO);
const guardian = setTimeout(() => {
  console.error('GUARDIÁN: más de 170 s');
  preview.stop();
  process.exit(2);
}, 170_000);
for (let i = 0; i < 60; i++) {
  if (
    await fetch(BASE).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await sleep(300);
}
const browser = await chromium.launch({ channel: 'chrome' });
try {
  if (SOLO !== 'fps')
    for (let i = 0; i < CASOS.length; i += 4)
      console.log(
        (await Promise.all(CASOS.slice(i, i + 4).map((c) => geometria(browser, c)))).flat().join('\n'),
      );
  if (SOLO !== 'geometria') {
    console.log((await fluidez(browser)).join('\n'));
    console.log((await panel(browser)).join('\n'));
  }
} finally {
  await browser.close();
  preview.stop();
  clearTimeout(guardian);
}
console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
