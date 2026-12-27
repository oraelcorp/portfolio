// scripts/perfil-frio.ts — ¿se congela la página al bajar el menú en la primera carga? fix/paron-menu.
// Cada medida abre un navegador nuevo (si no, el shader ya está compilado) y anota los cuadros de más de
// 40 ms y, del perfil de Chrome, cuándo se compila el shader del destello de los botones.
// Uso: npm run verify -- perfil-frio · SOLO=peor|natural|escalas|movil|ref (varios con comas) · RONDAS=3
//
// Que el parón caiga en el menú es una CARRERA: si al equipo le da tiempo a pintar el botón debajo de la
// capa, se compila antes y no se nota. «peor» la quita de en medio: los botones no se pintan hasta que
// la capa se va. «antes» = el mismo build con el adelanto apagado.
import { chromium } from 'playwright';
import { startPreview } from './lib/preview.ts';

const RONDAS = Number(process.env.RONDAS ?? 3);
const SOLO = (process.env.SOLO ?? 'peor,natural').split(',');
const REF = 'https://good-fella.com/';
const PEOR = ':root:has([data-preloader]) .btn-group{visibility:hidden}';
const ANTES = '.preloader__calentar{display:none!important}';

interface Marca {
  ts: number[];
  fuera: number;
}
interface Ev {
  name: string;
  ts: number;
  args: { desc?: string };
}
interface Caso {
  nombre: string;
  css?: string;
  url?: string;
  w?: number;
  h?: number;
  dpr?: number;
}

const pv = startPreview(4308);
await new Promise((r) => setTimeout(r, 1200));

async function medir(c: Caso): Promise<number> {
  const movil = (c.w ?? 1440) < 600;
  const b = await chromium.launch({ channel: 'chrome' });
  const ctx = await b.newContext({
    viewport: { width: c.w ?? 1440, height: c.h ?? 900 },
    deviceScaleFactor: c.dpr ?? 1,
    isMobile: movil,
    hasTouch: movil,
  });
  const p = await ctx.newPage();
  await p.addInitScript((css) => {
    document.addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style');
      s.textContent = css;
      document.head.append(s);
    });
    const d: Marca = { ts: [], fuera: 0 };
    (window as unknown as { __f: Marca }).__f = d;
    let visto = false;
    // La capa de la referencia no lleva atributo: es el `fixed` de z-index alto que dice LOADING.
    const capa = (): Element | undefined =>
      document.querySelector('[data-preloader]') ??
      [...document.querySelectorAll('body > div, body > * > div')].find((e) => {
        const s = getComputedStyle(e);
        return s.position === 'fixed' && Number(s.zIndex) >= 1000 && /loading/i.test(e.textContent);
      });
    const f = (t: number): void => {
      if (!d.fuera) {
        const el = capa();
        if (el) visto = true;
        else if (visto) d.fuera = t;
      }
      d.ts.push(t);
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  }, c.css ?? '');

  const cdp = await b.newBrowserCDPSession();
  const evs: Ev[] = [];
  cdp.on('Tracing.dataCollected', (d) => evs.push(...(d.value as unknown as Ev[])));
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: { includedCategories: ['disabled-by-default-skia.shaders', 'blink.user_timing'] },
  });
  await p.goto(c.url ?? pv.url);
  await p.waitForFunction(() => (window as unknown as { __f: Marca }).__f.fuera > 0, null, {
    timeout: 30_000,
  });
  await p.waitForTimeout(1500);
  const r = await p.evaluate(() => ({
    ...(window as unknown as { __f: Marca }).__f,
    fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0,
    reloj: performance.mark('reloj').startTime,
  }));
  const fin = new Promise<void>((ok) => cdp.once('Tracing.tracingComplete', () => ok()));
  await cdp.send('Tracing.end');
  await fin;
  await b.close();

  const largos: string[] = [];
  let tras = 0;
  for (let i = 1; i < r.ts.length; i++) {
    const t0 = r.ts[i - 1] ?? 0;
    const d = (r.ts[i] ?? 0) - t0;
    if (t0 >= r.fuera) tras = Math.max(tras, d);
    if (d > 40 && t0 - r.fuera > -900) largos.push(`${d.toFixed(0)} ms a ${(t0 - r.fuera).toFixed(0)}`);
  }
  const base = (evs.find((e) => e.name === 'reloj')?.ts ?? 0) / 1000 - r.reloj + r.fuera;
  const shader = evs
    .filter((e) => /AnalyticRRect.*LinearGradient4\+PreAlpha\]/.test(e.args.desc ?? ''))
    .map((e) => (e.ts / 1000 - base).toFixed(0));
  console.log(
    `${c.nombre.padEnd(26)} tras irse la capa: peor ${tras.toFixed(0).padStart(3)} ms · shader a ${shader.join(', ') || '—'} ms · ` +
      `FCP ${r.fcp.toFixed(0)} · capa fuera ${r.fuera.toFixed(0)} · largos: ${largos.join(', ') || 'ninguno'}`,
  );
  return tras;
}

const GRUPOS: Record<string, Caso[]> = {
  peor: [
    { nombre: 'peor · antes', css: PEOR + ANTES },
    { nombre: 'peor · después', css: PEOR },
  ],
  natural: [{ nombre: 'natural · antes', css: ANTES }, { nombre: 'natural · después' }],
  escalas: [1.25, 1.5, 1.75, 2].map((dpr) => ({ nombre: `peor · después · ${dpr * 100} %`, css: PEOR, dpr })),
  movil: [
    { nombre: 'móvil peor · antes', css: PEOR + ANTES, w: 390, h: 844, dpr: 3 },
    { nombre: 'móvil peor · después', css: PEOR, w: 390, h: 844, dpr: 3 },
  ],
  ref: [{ nombre: 'referencia', url: REF }],
};

const tabla = new Map<string, number[]>();
for (let k = 0; k < RONDAS; k++) {
  for (const c of SOLO.flatMap((g) => GRUPOS[g] ?? [])) {
    tabla.set(c.nombre, [...(tabla.get(c.nombre) ?? []), await medir(c)]);
  }
}
console.log('\nPeor cuadro tras irse la capa (ms), por corrida:');
for (const [n, v] of tabla) console.log(`  ${n.padEnd(26)} ${v.map((x) => x.toFixed(0)).join(' · ')}`);
pv.stop();
process.exit(0);
