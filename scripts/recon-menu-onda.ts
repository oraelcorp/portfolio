// scripts/recon-menu-onda.ts — cuándo y cómo aparecen el menú de arriba y la onda del retrato tras
// irse la capa del preloader: referencia y nuestro. Experimento exp-preloader-pill, entre Fases 1 y 2.
//   npm run verify -- recon-menu-onda        ·  SOLO=ref|nuestro node scripts/recon-menu-onda.ts
//
// A VELOCIDAD REAL: en la referencia los dos cuelgan de un `setTimeout`, que el reloj lento no frena.
// El cero es el cuadro en que la capa ya no está. Sin ventana (ver check-jaguar-entrada).
import { chromium, type Browser } from 'playwright';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { ajustarBezier, med, type Punto } from './lib/ajuste.ts';

const PUERTO = 4300;
const SOLO = process.env.SOLO ?? '';
const CORRIDAS = 3;
const JSONF = (q: string): string => resolve('recon', `menu-onda-${q}.json`);

/**
 * Nada de leer el canvas: esa lectura frenaba los cuadros y retrasaba lo que se medía. El arranque de
 * la onda se toma del número que la mueve, interceptando el uniforme del shader (`uProgress` en la
 * referencia, `u_revealR` en el nuestro). La barra del H1 va de control: 605 y 255 ms ya medidos.
 */
const SONDA = `(() => {
  const d = (window.__k = { m: [], onda: [], fin: false });
  const P = WebGL2RenderingContext.prototype, loc = P.getUniformLocation, u1 = P.uniform1f;
  const nombres = new WeakMap();
  P.getUniformLocation = function (pr, n) { const l = loc.call(this, pr, n); if (l && /uProgress$|^u_revealR$/i.test(n)) nombres.set(l, n); return l; };
  P.uniform1f = function (l, v) { if (l && nombres.has(l) && !this.canvas.closest?.('footer')) d.onda.push([performance.now(), v]); return u1.call(this, l, v); };
  let fuera = null, capa = null, nav = null, h1 = null;
  const busca = () => document.querySelector('[data-preloader]') || [...document.querySelectorAll('body > div, body > * > div')].find((e) => { const s = getComputedStyle(e); return s.position === 'fixed' && +s.zIndex >= 1000 && /loading/i.test(e.textContent || ''); });
  const paso = () => {
    const t = performance.now();
    if (document.body) {
      capa ||= busca() || null;
      if (capa && fuera === null && !capa.isConnected) fuera = t;
      nav = document.querySelector('header, [data-nav]');
      h1 = document.querySelector('[data-page-builder-section="heroSection"] h1 [data-line="0"] [data-brand-rect], [data-hero-title] .barwipe__b--acento');
      const tr = h1 ? getComputedStyle(h1).transform : 'none';
      const r = nav ? nav.getBoundingClientRect() : null;
      d.m.push({ t, top: r ? r.top : null, alto: r ? r.height : null, h1: tr === 'none' ? null : parseFloat(tr.slice(7)) });
      if (fuera !== null && t - fuera > 1600) { d.m.forEach((x) => { x.t -= fuera; }); d.onda.forEach((x) => { x[0] -= fuera; }); d.fin = true; return; }
    }
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

interface Corrida {
  ancho: number;
  m: Array<{ t: number; top: number | null; alto: number | null; h1: number | null }>;
  onda: Array<[number, number]>;
}

async function grabar(b: Browser, url: string): Promise<Corrida[]> {
  const out: Corrida[] = [];
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
  ] as const)
    for (let i = 0; i < CORRIDAS; i++) {
      const ctx = await b.newContext({
        viewport: { width: w, height: h },
        isMobile: w < 600,
        hasTouch: w < 600,
      });
      const page = await ctx.newPage();
      await page.addInitScript(SONDA);
      await page.goto(url, { waitUntil: 'commit', timeout: 60_000 });
      await page.waitForFunction(() => (window as unknown as { __k: { fin: boolean } }).__k.fin, null, {
        timeout: 45_000,
        polling: 200,
      });
      const r = await page.evaluate(() => (window as unknown as { __k: Omit<Corrida, 'ancho'> }).__k);
      out.push({ ancho: w, m: r.m, onda: r.onda });
      await ctx.close();
    }
  return out;
}

const L: string[] = [];
const say = (s: string): void => {
  console.log(s);
  L.push(s);
};
const f0 = (x: number): string => (Number.isFinite(x) ? x.toFixed(0) : '—');

function informe(nombre: string, cs: Corrida[]): void {
  for (const ancho of [1440, 390]) {
    say(`\n== ${nombre} · ${ancho} ==`);
    const arr: number[] = [];
    const onda: number[] = [];
    for (const c of cs.filter((x) => x.ancho === ancho)) {
      const fin = c.m[c.m.length - 1]!;
      const pre = c.m.filter((x) => x.t < 0 && x.top !== null);
      const alto = fin.alto ?? 1;
      const oculto = pre.at(-1)?.top ?? NaN;
      const post = c.m.filter((x) => x.t >= 0 && x.top !== null);
      // Último cuadro aún quieto: el arranque está entre ese y el siguiente.
      const k = post.findIndex((x) => Math.abs(x.top! - oculto) > 0.5);
      const t0 = k > 0 ? post[k - 1]!.t : NaN;
      const llega = [...post].reverse().find((x) => Math.abs(x.top! - fin.top!) > 0.5)?.t ?? NaN;
      const pico = Math.max(...post.map((x) => x.top!));
      // La onda está quieta hasta que su número cambia respecto al que tenía con la capa puesta.
      const quieto = [...c.onda].reverse().find(([t]) => t < 0)?.[1] ?? 0;
      const j = c.onda.findIndex(([t, v]) => t >= 0 && v !== quieto && v > -1e5);
      const t1 = c.onda[j]?.[0] ?? NaN;
      const kh = post.findIndex((x) => x.h1 !== null && x.h1 > 0.002 && x.h1 < 1);
      const th = post[kh]?.t ?? NaN;
      const cad = med(post.slice(1).map((x, i) => x.t - post[i]!.t));
      const peor = Math.max(...post.slice(1).map((x, i) => x.t - post[i]!.t));
      let ajuste = '';
      if (k > 0) {
        const pts: Punto[] = post
          .slice(k - 1)
          .filter((x) => x.t < t0 + 550)
          .map((x) => [x.t, (x.top! - oculto) / (fin.top! - oculto)]);
        const a = ajustarBezier(pts, t0, 0.4 * 1000);
        ajuste = ` · bezier ${JSON.stringify(a)}`;
      }
      arr.push(t0);
      onda.push(t1);
      say(
        `  menú: oculto en ${f0(oculto)} px (alto ${f0(alto)}) · arranca ${f0(t0)} ms · asienta ${f0(llega)} ms · se pasa ${f0(pico - fin.top!)} px` +
          ` | onda: arranca ${f0(t1)} ms (${c.onda
            .slice(j, j + 3)
            .map(([, v]) => v.toFixed(3))
            .join(' ')}) | H1 ${f0(th)} ms | cuadro ${cad.toFixed(1)}, peor ${f0(peor)} ms`,
      );
      if (ajuste) say(`   ${ajuste.slice(0, 260)}`);
    }
    say(`  MEDIANA menú ${f0(med(arr))} ms · onda ${f0(med(onda))} ms`);
  }
}

const guardian = setTimeout(() => {
  console.error('FATAL: tope de tiempo');
  process.exit(1);
}, 170_000);
try {
  const b = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
  if (SOLO !== 'nuestro')
    writeFileSync(JSONF('ref'), JSON.stringify(await grabar(b, 'https://good-fella.com/')));
  if (SOLO !== 'ref') {
    const pv = startPreview(PUERTO);
    await new Promise((r) => setTimeout(r, 1200));
    writeFileSync(JSONF('nuestro'), JSON.stringify(await grabar(b, pv.url)));
    pv.stop();
  }
  for (const q of ['ref', 'nuestro'])
    if (existsSync(JSONF(q))) informe(q, JSON.parse(readFileSync(JSONF(q), 'utf8')) as Corrida[]);
  writeFileSync(resolve('recon', 'menu-onda.txt'), L.join('\n') + '\n');
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  clearTimeout(guardian);
  process.exit(process.exitCode ?? 0);
}
