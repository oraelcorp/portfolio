// scripts/ajustar-barrido.ts — re-ajusta las constantes T y las curvas de BarWipe contra la
// referencia, y comprueba si el H1 y el h2 comparten valores.
// Experimento exp-aktiv (decisión de Javier tras la Fase 2). Uso:
//   npm run verify -- ajustar-barrido                → graba referencia + nuestro y ajusta
//   SOLO=nuestro npm run verify -- ajustar-barrido   → regraba solo el nuestro (tras cambiar T)
//   SOLO=ajuste node scripts/ajustar-barrido.ts      → solo el ajuste, sobre los JSON guardados
//
// Graba con el reloj ×6 (`RELOJ_LENTO`, que ya frena a GSAP) el scaleX de las dos barras y la
// opacidad del texto de cada línea:
//   · H1 de la referencia al cargar, y "How we work." (h2) al hacer scroll;
//   · nuestro H1 y nuestro "How I work." igual.
// Ajuste, por fase (acento entra, fondo entra, fondo sale, acento sale): inicio y duración con
// cada ease de GSAP candidato y con una cubic-bezier libre (Nelder–Mead). Todos los tiempos,
// relativos al inicio AJUSTADO de la entrada del acento.
import { chromium, type Browser, type Page } from 'playwright';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ajustarCurva, cruce, med, type Ajuste, type Punto } from './lib/ajuste.ts';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4293;
/** `RELOJ=1` mide a velocidad real, en archivos aparte: ver la nota de recon-hero-entrada. */
const LENTO = Number(process.env.RELOJ ?? 6);
const SUFIJO = LENTO === 6 ? '' : `-x${LENTO}`;
const CORRIDAS = 3;
const SOLO = process.env.SOLO ?? '';
const F_REF = resolve('recon', `barrido-curvas-ref${SUFIJO}.json`);
const F_NUESTRO = resolve('recon', `barrido-curvas-nuestro${SUFIJO}.json`);

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

type Lin = { b: number; f: number; o: number } | null;
interface Muestra {
  t: number;
  l: Lin[];
}
type Grabacion = Record<'h1' | 'h2', Muestra[][]> & {
  /** Instante (tiempo de animación) en que se hizo el scroll que dispara el h2. */
  tScroll?: number[];
};

// ------------------------------------------------------------------ muestreo en la página
/** Instala `window.__grabar(raiz)`: muestrea por rAF las líneas de un titular hasta que acaban. */
const SONDA = `(() => {
  const escala = (el) => {
    if (!el) return -1;
    const m = getComputedStyle(el).transform;
    if (m === 'none') return 1;
    return parseFloat(m.slice(7).split(',')[0] ?? '1');
  };
  // Estructura de la referencia (data-line / data-brand-rect / data-fg-rect / data-line-inner) o
  // la nuestra (barwipe__l / --acento / --fondo / barwipe__t).
  const lineas = (raiz) => {
    const ref = [...raiz.querySelectorAll('[data-line]')].filter((l) => l.querySelector('[data-brand-rect]'));
    if (ref.length) return ref.map((l) => ({ b: l.querySelector('[data-brand-rect]'), f: l.querySelector('[data-fg-rect]'), o: l.querySelector('[data-line-inner]') }));
    return [...raiz.querySelectorAll('.barwipe__l')].map((l) => ({ b: l.querySelector('.barwipe__b--acento'), f: l.querySelector('.barwipe__b--fondo'), o: l.querySelector('.barwipe__t') }));
  };
  window.__grabar = (dameRaiz) => {
    window.__m = []; window.__fin = false;
    let visto = false;
    const t0 = performance.now();
    const paso = () => {
      const raiz = dameRaiz();
      const ls = raiz ? lineas(raiz) : [];
      const l = ls.map((x) => ({ b: escala(x.b), f: escala(x.f), o: x.o ? parseFloat(getComputedStyle(x.o).opacity) : -1 }));
      window.__m.push({ t: performance.now(), l });
      if (l.length && l.some((x) => x.b > 0.9)) visto = true;
      const ultima = l[l.length - 1];
      if (visto && ultima && ultima.b < 0.002 && ultima.o > 0.99) { setTimeout(() => (window.__fin = true), 300); return; }
      if (performance.now() - t0 > 60000) { window.__fin = true; return; }
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  };
})()`;

async function esperarFin(page: Page): Promise<Muestra[]> {
  await page.waitForFunction(() => (window as unknown as { __fin?: boolean }).__fin === true, null, {
    timeout: 240_000,
    polling: 500,
  });
  return (await page.evaluate(() => (window as unknown as { __m: Muestra[] }).__m)) as Muestra[];
}

async function grabar(browser: Browser, url: string, h1: string, h2: string): Promise<Grabacion> {
  const out: Grabacion = { h1: [], h2: [], tScroll: [] };
  for (let c = 0; c < CORRIDAS; c++) {
    // H1: desde el arranque del documento.
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(RELOJ_LENTO(LENTO));
    await page.addInitScript(
      `${SONDA}; window.__grabar(() => document.querySelector(${JSON.stringify(h1)}))`,
    );
    await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
    await page.bringToFront();
    out.h1.push(await esperarFin(page));

    // h2: con la página ya asentada, se arranca la sonda y se lleva el titular a pantalla.
    await sleep(1500);
    await page.evaluate(`(() => {
      const h = [...document.querySelectorAll('h2')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(h2)}));
      window.__h2 = h;
      window.__grabar(() => window.__h2);
      const r = h.getBoundingClientRect();
      window.__tScroll = performance.now();
      window.scrollTo(0, window.scrollY + r.top - innerHeight * 0.5);
    })()`);
    out.h2.push(await esperarFin(page));
    out.tScroll!.push((await page.evaluate('window.__tScroll')) as number);
    await ctx.close();
    console.log(
      `   corrida ${c + 1}/${CORRIDAS} grabada (${url.includes('good-fella') ? 'referencia' : 'nuestro'})`,
    );
  }
  return out;
}

interface Fases {
  giro: number;
  acentoEntra: Punto[];
  fondoEntra: Punto[];
  fondoSale: Punto[];
  acentoSale: Punto[];
}

/** Separa la línea `i` de una grabación en las cuatro fases, como progreso 0→1. */
function fases(ms: Muestra[], i: number): Fases | null {
  const v = ms.filter((m) => m.l[i] && m.l[i]!.b >= 0);
  if (v.length < 20) return null;
  const b = v.map((m) => [m.t, m.l[i]!.b] as [number, number]);
  const f = v.map((m) => [m.t, m.l[i]!.f] as [number, number]);
  const o = v.map((m) => [m.t, m.l[i]!.o] as [number, number]);
  const giro = cruce(o, 0.5, true);
  if (!Number.isFinite(giro)) return null;
  const ventana = (serie: Array<[number, number]>, antes: boolean, sube: boolean): Punto[] => {
    const tramo = serie.filter(([t]) => (antes ? t < giro : t > giro));
    const prog = tramo.map(([t, x]) => [t, sube ? x : 1 - x] as Punto);
    const a = cruce(prog, 0.003, true);
    const z = cruce(prog, 0.997, true, a);
    const fin = Number.isFinite(z) ? z : tramo[tramo.length - 1]![0];
    return prog.filter(([t]) => t >= a - 120 && t <= fin + 120);
  };
  return {
    giro,
    acentoEntra: ventana(b, true, true),
    fondoEntra: ventana(f, true, true),
    fondoSale: ventana(f, false, false),
    acentoSale: ventana(b, false, false),
  };
}

interface Resultado {
  fase: string;
  nombrado: Ajuste;
  ranking: Ajuste[];
  bez: { b: number[]; s: number; d: number; err: number };
}

function ajustarFases(fs: Fases): { origen: number; giro: number; r: Resultado[] } {
  const r: Resultado[] = [];
  for (const fase of ['acentoEntra', 'fondoEntra', 'fondoSale', 'acentoSale'] as const)
    r.push({ fase, ...ajustarCurva(fs[fase]) });
  return { origen: r[0]!.nombrado.s, giro: fs.giro, r };
}

/** Ajuste de todas las corridas de un titular (línea 0), con la mediana de cada parámetro. */
function ajustarTitular(corridas: Muestra[][]): {
  T: Record<string, number>;
  eases: Record<string, string>;
  bez: Record<string, number[]>;
  errN: Record<string, number>;
  errB: Record<string, number>;
  por: Array<{ origen: number; giro: number; r: Resultado[] }>;
} {
  const por = corridas
    .map((c) => fases(c, 0))
    .filter((x): x is Fases => x !== null)
    .map(ajustarFases);
  const T: Record<string, number> = {};
  const eases: Record<string, string> = {};
  const bez: Record<string, number[]> = {};
  const errN: Record<string, number> = {};
  const errB: Record<string, number> = {};
  T.giro = med(por.map((p) => p.giro - p.origen));
  for (let k = 0; k < 4; k++) {
    const fase = por[0]!.r[k]!.fase;
    // Ease: el que gana en más corridas; tiempos: mediana con ESE ease.
    const votos = new Map<string, number>();
    for (const p of por) votos.set(p.r[k]!.nombrado.ease, (votos.get(p.r[k]!.nombrado.ease) ?? 0) + 1);
    eases[fase] = [...votos.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    T[fase] = med(por.map((p) => p.r[k]!.nombrado.s - p.origen));
    T[`${fase}Dur`] = med(por.map((p) => p.r[k]!.nombrado.d));
    errN[fase] = med(por.map((p) => p.r[k]!.nombrado.err));
    errB[fase] = med(por.map((p) => p.r[k]!.bez.err));
    bez[fase] = [0, 1, 2, 3].map((j) => med(por.map((p) => p.r[k]!.bez.b[j]!)));
  }
  return { T, eases, bez, errN, errB, por };
}

/**
 * Error de comparar dos titulares: la curva de `b` (otra grabación) contra la de `a`, alineadas
 * en el desfase que mejor las superpone. scaleX de las dos barras, línea 0. RMS.
 */
function errorCurvas(a: Muestra[], b: Muestra[]): { desfase: number; rms: number } {
  const serie = (ms: Muestra[], k: 'b' | 'f'): Array<[number, number]> =>
    ms.filter((m) => m.l[0] && m.l[0].b >= 0).map((m) => [m.t, m.l[0]![k]]);
  const en = (s: Array<[number, number]>, t: number): number => {
    if (t <= s[0]![0]) return s[0]![1];
    for (let j = 1; j < s.length; j++)
      if (s[j]![0] >= t) {
        const [ta, va] = s[j - 1]!;
        const [tb, vb] = s[j]!;
        return va + ((t - ta) / (tb - ta)) * (vb - va);
      }
    return s[s.length - 1]![1];
  };
  const aB = serie(a, 'b');
  const aF = serie(a, 'f');
  const bB = serie(b, 'b');
  const bF = serie(b, 'f');
  // Solo el tramo en que pasa algo en `a`.
  const ini = cruce(aB, 0.003, true) - 50;
  const fin = cruce(aB, 0.003, false, ini + 300) + 50;
  const tA = aB.filter(([t]) => t >= ini && t <= fin).map(([t]) => t);
  const b0 = cruce(bB, 0.003, true) - cruce(aB, 0.003, true);
  let mejor = { desfase: 0, rms: Infinity };
  for (let d = b0 - 80; d <= b0 + 80; d += 0.5) {
    let acc = 0;
    for (const t of tA) acc += (en(aB, t) - en(bB, t + d)) ** 2 + (en(aF, t) - en(bF, t + d)) ** 2;
    const r = Math.sqrt(acc / (2 * tA.length));
    if (r < mejor.rms) mejor = { desfase: d, rms: r };
  }
  return mejor;
}

/** Eventos de la línea 0 relativos al arranque del acento, para la tabla legible. */
function eventos(ms: Muestra[]): Record<string, number> {
  const v = ms.filter((m) => m.l[0] && m.l[0].b >= 0);
  const b = v.map((m) => [m.t, m.l[0]!.b] as [number, number]);
  const f = v.map((m) => [m.t, m.l[0]!.f] as [number, number]);
  const o = v.map((m) => [m.t, m.l[0]!.o] as [number, number]);
  const t0 = cruce(b, 0.01, true);
  return {
    'acento arranca (0.01)': 0,
    'acento a la mitad': cruce(b, 0.5, true) - t0,
    'fondo arranca (0.01)': cruce(f, 0.01, true) - t0,
    'fondo a la mitad': cruce(f, 0.5, true) - t0,
    'texto se enciende (giro)': cruce(o, 0.5, true) - t0,
    'fondo sale a la mitad': cruce(f, 0.5, false, t0 + 300) - t0,
    'acento sale a la mitad': cruce(b, 0.5, false, t0 + 300) - t0,
    'acento termina (0.01)': cruce(b, 0.01, false, t0 + 300) - t0,
  };
}

// ------------------------------------------------------------------ main
// ------------------------------------------------------------------ modo SOLO=lineas
// Desfase entre las líneas de un h2 de DOS líneas ("Selected / work.", "Common / questions"):
// el de "How we work." es de una sola y no lo dice. Se alinean las curvas de scaleX de la línea
// 1 con las de la 0 (acento y segunda barra a la vez), con interpolación: no depende de la
// cadencia del monitor.
/** `H2="Let's,Common"` cambia la lista (el nuestro de dos líneas es "Let's build / something."). */
const H2_DOS = (process.env.H2 ?? 'Selected,Common').split(',');
/** Ancho del viewport en este modo; el nuestro parte los h2 por ancho y a 1440 caben en una. */
const ANCHO = Number(process.env.ANCHO ?? 1440);
/** `SIN_REF=1`: solo el nuestro (p. ej. a un ancho en que sus h2 sí ocupan dos líneas). */
const SIN_REF = process.env.SIN_REF === '1';

async function grabarDosLineas(browser: Browser, url: string): Promise<Record<string, Muestra[][]>> {
  const out: Record<string, Muestra[][]> = Object.fromEntries(H2_DOS.map((t) => [t, []]));
  for (let c = 0; c < CORRIDAS; c++) {
    const ctx = await browser.newContext({ viewport: { width: ANCHO, height: ANCHO < 600 ? 844 : 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(RELOJ_LENTO(LENTO));
    await page.addInitScript(SONDA);
    await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
    await page.bringToFront();
    // Que el hero haya terminado: mientras el preloader está, el scroll está bloqueado, y con el
    // reloj ×6 eso son ~20 s reales. Se espera a que la línea 1 del H1 tenga el texto encendido.
    await page.waitForFunction(
      () => {
        const t = document.querySelector(
          'h1 [data-line="1"] [data-line-inner], [data-hero-title] [data-line="1"] .barwipe__t',
        );
        return !!t && getComputedStyle(t).opacity === '1';
      },
      null,
      { timeout: 180_000, polling: 500 },
    );
    await sleep(6000);
    for (const texto of H2_DOS) {
      // La referencia tiene cada h2 DOS veces (versión de escritorio y de móvil, una oculta): se
      // toma la que se ve.
      await page.evaluate(`(() => {
        const h = [...document.querySelectorAll('h2')].find((e) => e.textContent.trim().startsWith(${JSON.stringify(texto)}) && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
        window.__h2 = h;
        window.__grabar(() => window.__h2);
        const r = h.getBoundingClientRect();
        window.scrollTo(0, window.scrollY + r.top - innerHeight * 0.5);
      })()`);
      out[texto]!.push(await esperarFin(page));
      await sleep(500);
    }
    await ctx.close();
    console.log(`   corrida ${c + 1}/${CORRIDAS} (${url.includes('good-fella') ? 'referencia' : 'nuestro'})`);
  }
  return out;
}

/** Desfase (ms) que superpone la línea 1 sobre la 0, con las dos barras a la vez. */
function desfaseLineas(ms: Muestra[]): { lineas: number; d: number } {
  const lineas = Math.max(...ms.map((m) => m.l.length));
  if (lineas < 2) return { lineas, d: NaN };
  const serie = (i: number, k: 'b' | 'f'): Array<[number, number]> =>
    ms.filter((m) => m.l[i] && m.l[i]!.b >= 0).map((m) => [m.t, m.l[i]![k]]);
  const en = (s: Array<[number, number]>, t: number): number => {
    if (t <= s[0]![0]) return s[0]![1];
    for (let j = 1; j < s.length; j++)
      if (s[j]![0] >= t) {
        const [ta, va] = s[j - 1]!;
        const [tb, vb] = s[j]!;
        return va + ((t - ta) / (tb - ta)) * (vb - va);
      }
    return s[s.length - 1]![1];
  };
  const b0 = serie(0, 'b');
  const f0 = serie(0, 'f');
  const b1 = serie(1, 'b');
  const f1 = serie(1, 'f');
  let mejor = { d: NaN, e: Infinity };
  for (let d = 0; d <= 400; d += 0.5) {
    let e = 0;
    for (let j = 0; j < b1.length; j++) {
      const t = b1[j]![0] - d;
      e += Math.abs(b1[j]![1] - en(b0, t)) + Math.abs(f1[j]![1] - en(f0, t));
    }
    if (e < mejor.e) mejor = { d, e };
  }
  return { lineas, d: mejor.d };
}

if (SOLO === 'lineas') {
  try {
    const browser = await chromium
      .launch({ channel: 'chrome', headless: false })
      .catch(() => chromium.launch({ headless: false }));
    const ref = SIN_REF ? {} : await grabarDosLineas(browser, REF);
    const preview = startPreview(PUERTO);
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(preview.url)).ok) break;
      } catch {
        /* aún no */
      }
      await sleep(400);
    }
    const nuestro = await grabarDosLineas(browser, preview.url);
    preview.stop();
    await browser.close();
    say(`== DESFASE ENTRE LÍNEAS DE LOS h2 DE DOS LÍNEAS · reloj ×${LENTO}, ${ANCHO} px ==`);
    for (const [nombre, g] of [
      ['referencia', ref as Record<string, Muestra[][]>],
      ['nuestro', nuestro],
    ] as const)
      for (const texto of H2_DOS) {
        if (!g[texto]) continue;
        const r = g[texto].map(desfaseLineas);
        say(
          `   ${nombre.padEnd(10)} "${texto}…": ${r[0]?.lineas} líneas · desfase ${r.map((x) => x.d.toFixed(1)).join(' · ')} ms · mediana ${med(r.map((x) => x.d)).toFixed(1)}`,
        );
      }
    const sufijo = `${ANCHO}${SIN_REF ? '-nuestro' : ''}`;
    writeFileSync(resolve('recon', `barrido-lineas-h2-${sufijo}${SUFIJO}.txt`), L.join('\n'), 'utf8');
    writeFileSync(
      resolve('recon', `barrido-lineas-h2-${sufijo}${SUFIJO}.json`),
      JSON.stringify({ ref, nuestro }),
      'utf8',
    );
  } catch (e) {
    console.error('FATAL:', e);
    process.exitCode = 1;
  } finally {
    process.exit(process.exitCode ?? 0);
  }
}

try {
  if (SOLO !== 'ajuste') {
    const browser = await chromium
      .launch({ channel: 'chrome', headless: false })
      .catch(() => chromium.launch({ headless: false }));
    if (SOLO !== 'nuestro') {
      const ref = await grabar(browser, REF, 'h1', 'How we work');
      writeFileSync(F_REF, JSON.stringify(ref), 'utf8');
    }
    const preview = startPreview(PUERTO);
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(preview.url)).ok) break;
      } catch {
        /* aún no */
      }
      await sleep(400);
    }
    const nuestro = await grabar(browser, preview.url, '[data-hero-title]', 'How I work');
    writeFileSync(F_NUESTRO, JSON.stringify(nuestro), 'utf8');
    preview.stop();
    await browser.close();
  }

  if (!existsSync(F_REF) || !existsSync(F_NUESTRO)) throw new Error('faltan las grabaciones');
  const ref = JSON.parse(readFileSync(F_REF, 'utf8')) as Grabacion;
  const nuestro = JSON.parse(readFileSync(F_NUESTRO, 'utf8')) as Grabacion;

  say(`== AJUSTE DEL BARRIDO · reloj ×${LENTO}, línea 0, ${CORRIDAS} corridas por titular ==`);
  say('   tiempos en ms de ANIMACIÓN, relativos al inicio ajustado de la entrada del acento');
  const aj = { h1: ajustarTitular(ref.h1), h2: ajustarTitular(ref.h2) };
  for (const k of ['h1', 'h2'] as const) {
    const a = aj[k];
    say('');
    say(`-- REFERENCIA · ${k === 'h1' ? 'H1 (al cargar)' : 'h2 "How we work." (por scroll)'}`);
    say(`   giro (texto a 0.5): ${a.T.giro!.toFixed(1)}`);
    for (const fase of ['acentoEntra', 'fondoEntra', 'fondoSale', 'acentoSale']) {
      const ranking = a.por[0]!.r.find((r) => r.fase === fase)!.ranking;
      say(
        `   ${fase.padEnd(12)} inicio ${a.T[fase]!.toFixed(1).padStart(6)} · dur ${a.T[`${fase}Dur`]!.toFixed(1).padStart(6)} · ${a.eases[fase]!.padEnd(13)} RMS ${a.errN[fase]!.toFixed(4)}` +
          ` | bezier(${a.bez[fase]!.map((x) => x.toFixed(3)).join(', ')}) RMS ${a.errB[fase]!.toFixed(4)}` +
          ` | top3 corrida 1: ${ranking.map((r) => `${r.ease} ${r.err.toFixed(4)}`).join(' · ')}`,
      );
    }
    say(`   por corrida (origen→giro): ${a.por.map((p) => (p.giro - p.origen).toFixed(1)).join(' · ')}`);
  }

  // ¿Comparten valores el H1 y el h2? Curvas directamente, sin modelo de por medio.
  say('');
  say('-- ¿H1 y h2 de la referencia son el mismo barrido? (RMS de scaleX, curvas superpuestas)');
  const dentro: number[] = [];
  for (let i = 0; i < ref.h1.length; i++)
    for (let j = i + 1; j < ref.h1.length; j++) dentro.push(errorCurvas(ref.h1[i]!, ref.h1[j]!).rms);
  const cruzado: number[] = [];
  for (const a of ref.h1) for (const b of ref.h2) cruzado.push(errorCurvas(a, b).rms);
  const dentroH2: number[] = [];
  for (let i = 0; i < ref.h2.length; i++)
    for (let j = i + 1; j < ref.h2.length; j++) dentroH2.push(errorCurvas(ref.h2[i]!, ref.h2[j]!).rms);
  say(
    `   H1 vs H1 (ruido entre corridas): ${med(dentro).toFixed(4)} · h2 vs h2: ${med(dentroH2).toFixed(4)} · H1 vs h2: ${med(cruzado).toFixed(4)}`,
  );

  // Retardo entre el scroll que dispara el h2 y el arranque (ajustado) del acento.
  say('');
  for (const [nombre, g] of [
    ['referencia', ref],
    ['nuestro', nuestro],
  ] as const) {
    if (!g.tScroll?.length) continue;
    const a = ajustarTitular(g.h2);
    const r = a.por.map((p, i) => p.origen - g.tScroll![i]!);
    say(
      `-- h2 · ${nombre}: del scroll al arranque ajustado del acento ${r.map((x) => x.toFixed(1)).join(' · ')} ms (incluye ≤1 cuadro de detección: ~2.8 ms con el reloj ×6)`,
    );
  }

  // Nuestro frente a la referencia.
  say('');
  say('-- NUESTRO frente a la referencia (RMS de scaleX de las dos barras, curvas superpuestas)');
  for (const k of ['h1', 'h2'] as const) {
    const errs = ref[k].flatMap((a) => nuestro[k].map((b) => errorCurvas(a, b).rms));
    say(`   ${k}: mediana ${med(errs).toFixed(4)} (${errs.length} pares)`);
  }
  say('');
  say('-- Eventos de la línea 0 (mediana de corridas, ms desde que arranca el acento)');
  say(
    `   ${'evento'.padEnd(28)} ${['ref H1', 'ref h2', 'nuestro H1', 'nuestro h2'].map((s) => s.padStart(11)).join('')}`,
  );
  const ev = [ref.h1, ref.h2, nuestro.h1, nuestro.h2].map((cs) => cs.map(eventos));
  for (const nombre of Object.keys(ev[0]![0]!))
    say(
      `   ${nombre.padEnd(28)} ${ev
        .map((cs) =>
          med(cs.map((e) => e[nombre]!))
            .toFixed(1)
            .padStart(11),
        )
        .join('')}`,
    );

  const salida = resolve('recon', `barrido-ajuste${SUFIJO}${SOLO === 'nuestro' ? '-despues' : ''}.txt`);
  writeFileSync(salida, L.join('\n'), 'utf8');
  writeFileSync(
    resolve('recon', `barrido-ajuste${SUFIJO}.json`),
    JSON.stringify(
      {
        h1: { T: aj.h1.T, eases: aj.h1.eases, bez: aj.h1.bez },
        h2: { T: aj.h2.T, eases: aj.h2.eases, bez: aj.h2.bez },
      },
      null,
      2,
    ),
    'utf8',
  );
  say(`Guardado en ${salida} y recon/barrido-ajuste${SUFIJO}.json`);
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
