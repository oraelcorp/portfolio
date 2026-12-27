// scripts/recon-preloader-salida.ts — cómo se va la capa de color del preloader: referencia y nuestro.
// Experimento exp-preloader-pill, Fase 1. Uso:
//   npm run verify -- recon-preloader-salida              → graba referencia + nuestro y analiza
//   SOLO=ref|nuestro|analisis node scripts/recon-preloader-salida.ts
//
// Dos preguntas, y cada una tiene su control:
//   1. ¿Qué se anima, el ÁNGULO del corte o su recorrido por los BORDES (en %)? Con una sola
//      proporción de pantalla las dos cosas encajan con algún ease. Por eso se graba a 1440×900,
//      900×900 y 390×844: lo que se anima de verdad es lo que NO cambia con la proporción.
//   2. ¿La capa se quita antes de aplastarse, o lo provoca el reloj lento (que no frena los
//      `setTimeout`)? Se graba a ×1 (velocidad real), ×3 y ×6: si el corte cae en el mismo
//      instante de animación en los tres, es del sitio.
//
// Se lee por MutationObserver (cada escritura del estilo en línea) y por rAF (estilo computado).
import { chromium, type Browser } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';
import { EASES, ajustarCurva, ajustarNombrado, med, type Punto } from './lib/ajuste.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4297;
const SOLO = process.env.SOLO ?? '';
const F = (q: string): string => resolve('recon', `preloader-salida-${q}.json`);

/** [ancho, alto, factor de reloj, corridas] */
/** `RAPIDO=1`: una corrida de los casos que deciden, ~1 min. */
const RAPIDO = process.env.RAPIDO === '1';
const CASOS: Array<[number, number, number, number]> = RAPIDO
  ? [
      [1440, 900, 6, 1],
      [390, 844, 6, 1],
      [1440, 900, 1, 3],
      [390, 844, 1, 2],
    ]
  : [
      [1440, 900, 6, 3],
      [900, 900, 6, 2],
      [390, 844, 6, 2],
      [1440, 900, 3, 2],
      [1440, 900, 1, 4],
      [390, 844, 1, 2],
    ];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Muestra {
  t: number;
  clip: string;
  tf: string;
  op: string;
  /** Opacidad del contenido (cuadritos + LOADING). */
  hijo: string;
}
interface Corrida {
  w: number;
  h: number;
  f: number;
  rafs: Muestra[];
  escrituras: Array<{ t: number; clip: string }>;
  fuera: number;
  como: string;
  h1: Punto[];
}

const SONDA = `(() => {
  const d = (window.__s = { rafs: [], escrituras: [], fuera: 0, como: '', h1: [], fin: false });
  let el = null;
  const now = () => performance.now();
  const busca = () => {
    const p = document.querySelector('[data-preloader]');
    if (p) return p;
    for (const e of document.querySelectorAll('body > div, body > * > div')) {
      const cs = getComputedStyle(e);
      if (cs.position === 'fixed' && +cs.zIndex >= 1000 && /loading/i.test(e.textContent || '')) return e;
    }
    return null;
  };
  const paso = () => {
    const t = now();
    if (!el) {
      el = document.body && busca();
      if (el) new MutationObserver(() => d.escrituras.push({ t: now(), clip: el.style.clipPath })).observe(el, { attributes: true, attributeFilter: ['style'] });
    }
    if (el && !d.fuera) {
      const cs = getComputedStyle(el);
      const oculto = el.isConnected && (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0);
      if (!el.isConnected || oculto) { d.fuera = t; d.como = el.isConnected ? 'oculto' : 'fuera del documento'; }
      else { const c = el.firstElementChild; d.rafs.push({ t, clip: cs.clipPath, tf: cs.transform, op: cs.opacity, hijo: c ? getComputedStyle(c).opacity : '' }); }
    }
    const b = document.querySelector('[data-page-builder-section="heroSection"] h1 [data-line="0"] [data-brand-rect], [data-hero-title] .barwipe__b--acento');
    if (b) { const m = getComputedStyle(b).transform; d.h1.push([t, m === 'none' ? 1 : parseFloat(m.slice(7).split(',')[0])]); }
    if (d.fuera && t - d.fuera > 1500) { d.fin = true; return; }
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

async function grabar(browser: Browser, url: string): Promise<Corrida[]> {
  const out: Corrida[] = [];
  for (const [w, h, f, n] of CASOS)
    for (let i = 0; i < n; i++) {
      const movil = w < 600;
      const ctx = await browser.newContext({
        viewport: { width: w, height: h },
        isMobile: movil,
        hasTouch: movil,
      });
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Animation.enable');
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / f });
      if (f !== 1) await page.addInitScript(RELOJ_LENTO(f));
      await page.addInitScript(SONDA);
      await page.goto(url, { waitUntil: 'commit', timeout: 90_000 });
      await page.bringToFront();
      await page.waitForFunction(() => (window as unknown as { __s: { fin: boolean } }).__s.fin, null, {
        timeout: 120_000,
        polling: 300,
      });
      const r = (await page.evaluate(() => (window as unknown as { __s: unknown }).__s)) as Corrida;
      out.push({ ...r, w, h, f });
      await ctx.close();
      console.log(`   ${w}×${h} ×${f} corrida ${i + 1}: ${r.rafs.length} cuadros`);
    }
  return out;
}

/** Recorrido de la punta por el borde: 0 → 1 el de arriba, 1 → 2 el derecho. NaN si no es el corte. */
function recorrido(clip: string): number {
  const m = /^polygon\(([^)]*)\)/.exec(clip);
  if (!m) return NaN;
  const v = m[1]!.split(',').map((p) =>
    p
      .trim()
      .split(/\s+/)
      .map((x) => parseFloat(x)),
  );
  // Pivote abajo a la izquierda: el primer vértice es (0, 100).
  if (v[0]![0] !== 0 || v[0]![1] !== 100) return NaN;
  const [x, y] = v[1]! as [number, number];
  return y === 0 ? x / 100 : 1 + y / 100;
}
const angulo = (r: number, w: number, h: number): number =>
  Math.atan2(Math.min(r, 1) * w, (1 - Math.max(0, r - 1)) * h) / (Math.PI / 2);

function serie(c: Corrida): Punto[] {
  return c.rafs.map((m) => [m.t, recorrido(m.clip)] as Punto).filter(([, r]) => Number.isFinite(r));
}

function informe(nombre: string, cs: Corrida[]): void {
  say(`\n== ${nombre} ==`);
  say(
    '   caso           cuadros  punta en la esquina  capa fuera  último corte visto        cómo · hueco→H1',
  );
  const filas = cs.map((c) => {
    const s = serie(c);
    if (s.length < 5) return null;
    // Cero común: el cruce del 5 % del borde superior. El arranque real de un ease in-out es
    // invisible y el primer cuadro depende de la cadencia; el 5 % se interpola sin ambigüedad.
    const cr = (u: number): number => {
      const j = s.findIndex(([, r]) => r >= u);
      if (j < 1) return NaN;
      const [a, ra] = s[j - 1]!;
      const [b, rb] = s[j]!;
      return a + ((u - ra) / (rb - ra)) * (b - a);
    };
    const t0 = cr(0.05);
    const ult = s[s.length - 1]!;
    const bar = c.h1.filter(([t]) => t > c.fuera - 50);
    let hueco = NaN;
    const j = bar.findIndex(([, v]) => v > 0.02);
    // La barra es 0.45 s power3.inOut (Fase 2 de exp-aktiv): su inicio sale de los cuadros de subida.
    if (j > 0) {
      const sube = bar.slice(Math.max(0, j - 20)).filter(([t]) => t < bar[j]![0] + 380);
      hueco = ajustarNombrado(sube, EASES['power3.inOut']!, bar[j]![0] - 60, 450).s - c.fuera;
    }
    say(
      `   ${`${c.w}×${c.h} ×${c.f}`.padEnd(14)} ${String(s.length).padStart(6)}  ${(cr(1) - t0).toFixed(1).padStart(16)} ms  ${(c.fuera - t0).toFixed(1).padStart(7)} ms  recorrido ${ult[1].toFixed(3)} (${(angulo(ult[1], c.w, c.h) * 90).toFixed(1)}°, ${(c.fuera - ult[0]).toFixed(1)} ms antes)  ${c.como} · ${hueco.toFixed(1)} ms`,
    );
    return { c, s, t0 };
  });
  const ok = filas.filter((f) => f !== null);

  say('\n   ¿Qué NO cambia con la proporción? Valor a tiempos fijos desde el 5 % (corridas ×6):');
  const T = [50, 100, 150, 200, 250, 300, 350];
  say(`   ${'t (ms)'.padEnd(26)}${T.map((t) => String(t).padStart(8)).join('')}`);
  const en = (s: Punto[], t: number): number => {
    const j = s.findIndex(([x]) => x >= t);
    if (j < 1) return NaN;
    const [a, ra] = s[j - 1]!;
    const [b, rb] = s[j]!;
    return ra + ((t - a) / (b - a)) * (rb - ra);
  };
  for (const que of ['recorrido', 'ángulo'] as const)
    for (const [w, h] of [
      [1440, 900],
      [900, 900],
      [390, 844],
    ] as const) {
      const g = ok.filter((f) => f.c.w === w && f.c.h === h && f.c.f === 6);
      if (!g.length) continue;
      const v = T.map((t) =>
        med(
          g.map((f) => {
            const r = en(f.s, f.t0 + t);
            return que === 'recorrido' ? r : angulo(r, w, h) * 90;
          }),
        ),
      );
      say(
        `   ${`${que} ${w}×${h}`.padEnd(26)}${v.map((x) => x.toFixed(que === 'recorrido' ? 3 : 1).padStart(8)).join('')}`,
      );
    }

  say('\n   Ajuste de la curva (inicio relativo a la primera escritura del corte):');
  for (const que of ['recorrido', 'ángulo'] as const) {
    for (const f of ok.filter((x) => x.c.f === 6)) {
      const pts: Punto[] = f.s.map(([t, r]) => [
        t - f.s[0]![0],
        que === 'recorrido' ? r / 2 : angulo(r, f.c.w, f.c.h),
      ]);
      // El corte puede acabar antes del 100 %: `ajustarCurva` estima la duración con el cruce del
      // 99 %, que aquí no existe, así que la duración se barre a mano con todos los eases.
      const rank = Object.entries(EASES)
        .filter(([n]) => n.endsWith('inOut'))
        .map(([ease, e]) => ({ ease, ...ajustarNombrado(pts, e, 0, 900) }))
        .sort((a, b) => a.err - b.err);
      say(
        `   ${que.padEnd(10)} ${`${f.c.w}×${f.c.h}`.padEnd(9)} ${rank
          .slice(0, 3)
          .map((r) =>
            `${r.ease} ${r.d.toFixed(0)} ms, inicio ${r.s.toFixed(0)} (RMS ${r.err.toFixed(4)})`.padEnd(52),
          )
          .join(' ')}`,
      );
    }
  }

  say('\n   Contenido (cuadritos + LOADING): opacidad');
  for (const f of ok.filter((x) => x.c.f === 6 && x.c.w === 1440)) {
    const o: Punto[] = f.c.rafs
      .filter((m) => m.hijo !== '')
      .map((m) => [m.t - f.s[0]![0], 1 - parseFloat(m.hijo)]);
    if (Math.max(...o.map(([, v]) => v)) < 0.9) {
      say('   no se funde');
      continue;
    }
    const a = ajustarCurva(o.filter(([t]) => t > -1500 && t < 700)).nombrado;
    say(
      `   1 → 0 en ${a.d.toFixed(0)} ms ${a.ease}, inicio ${a.s.toFixed(0)} ms respecto al corte (RMS ${a.err.toFixed(4)})`,
    );
  }
}

try {
  if (SOLO !== 'analisis') {
    const browser = await chromium
      .launch({ channel: 'chrome', headless: false })
      .catch(() => chromium.launch({ headless: false }));
    if (SOLO !== 'nuestro') writeFileSync(F('ref'), JSON.stringify(await grabar(browser, REF)), 'utf8');
    if (SOLO !== 'ref') {
      const preview = startPreview(PUERTO);
      await sleep(2500);
      writeFileSync(F('nuestro'), JSON.stringify(await grabar(browser, preview.url)), 'utf8');
      preview.stop();
    }
    void browser.close();
  }
  say('== SALIDA DEL PRELOADER · tiempos en ms de ANIMACIÓN desde el 5 % del borde superior ==');
  informe('REFERENCIA', JSON.parse(readFileSync(F('ref'), 'utf8')) as Corrida[]);
  if (SOLO !== 'ref') informe('NUESTRO', JSON.parse(readFileSync(F('nuestro'), 'utf8')) as Corrida[]);
  writeFileSync(resolve('recon', 'preloader-salida.txt'), L.join('\n'), 'utf8');
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
