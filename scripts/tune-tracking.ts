// scripts/tune-tracking.ts — el interletrado de Inter 4 que iguala los titulares de la referencia.
// Experimento exp-aktiv, Fase 1. Uso: FUENTES=<carpeta> node scripts/tune-tracking.ts
//
// MEDIDO, no calculado: para cada rol (h1, h2, h3) se renderiza la frase real de la referencia
// con su tamaño y peso, y se barre `letter-spacing` midiendo el ancho de avance. Barrido grueso
// cada 0.0025 em, luego fino cada 0.0005 em dentro del tramo donde cruza el objetivo, y el valor
// elegido se vuelve a medir. Todo dentro de la página de la referencia, como `compare-fuentes`.
import { chromium, type Page } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const REF = 'https://good-fella.com/';
const DIR = process.env.FUENTES ?? process.argv[2];
if (!DIR) {
  console.error('Falta la carpeta de fuentes: FUENTES=<dir> node scripts/tune-tracking.ts');
  process.exit(1);
}
const INTER4 = resolve('public/fonts/inter-4-var.woff2');
const INTER3 = join(DIR, 'inter3/inter-var.woff2');
/** Interletrado que usa hoy cada rol en tokens.css (igual al medido en la referencia). */
const ROLES = [
  {
    rol: 'h1 · display',
    sel: 'h1 [data-line="0"] [data-line-inner]',
    texto: 'The digital landmark',
    lsAntes: -0.035,
  },
  { rol: 'h2', sel: 'h2', texto: 'How we work.', lsAntes: -0.05 },
  { rol: 'h3', sel: 'h3', texto: 'Send us a brief.', lsAntes: -0.025 },
];
const TOL = 0.01;

const TOPE_MS = 6 * 60 * 1000;
setTimeout(() => {
  console.error('FATAL: la sonda pasó del tope y se corta para no dejar huérfanos.');
  process.exit(1);
}, TOPE_MS).unref();

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Estilo {
  familia: string;
  px: number;
  peso: string;
  ls: string;
  vars?: string;
}

/** Ancho de avance de una frase con la misma construcción que la línea del h1 de la referencia. */
async function ancho(page: Page, texto: string, e: Estilo): Promise<number> {
  return page.evaluate(
    ({ texto, e }) => {
      const d = document.createElement('div');
      d.style.cssText = `position:fixed;left:0;top:0;visibility:hidden;display:inline-block;font-family:${e.familia};font-size:${e.px}px;font-weight:${e.peso};letter-spacing:${e.ls};font-variation-settings:${e.vars ?? 'normal'};font-kerning:normal`;
      const s = document.createElement('span');
      s.style.cssText = 'display:block;white-space:nowrap';
      s.textContent = texto;
      d.appendChild(s);
      document.body.appendChild(d);
      const w = s.getBoundingClientRect().width;
      d.remove();
      return w;
    },
    { texto, e },
  );
}

const pct = (a: number, b: number): string => `${a >= b ? '+' : ''}${(((a - b) / b) * 100).toFixed(2)} %`;
const em = (v: number): string => `${v.toFixed(4)}em`;

try {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
  const page = await ctx.newPage();
  await page.goto(REF, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  await sleep(9000);
  await page.evaluate(() => document.fonts.ready);

  for (const [fam, ruta] of [
    ['cf-inter4', INTER4],
    ['cf-inter3', INTER3],
  ] as const) {
    await page.evaluate(
      async ({ fam, b64 }) => {
        const f = new FontFace(fam, `url(data:font/woff2;base64,${b64})`, { weight: '100 900' });
        document.fonts.add(f);
        await f.load();
      },
      { fam, b64: readFileSync(ruta).toString('base64') },
    );
  }

  say('== INTERLETRADO DE INTER 4 QUE IGUALA LOS TITULARES DE LA REFERENCIA (medido) ==');
  say(`   ${REF} · viewport 1440 · tamaño óptico automático (sin font-variation-settings)`);
  say('');

  const elegido: Record<string, number> = {};
  const finales: string[] = [];
  for (const r of ROLES) {
    const real = await page.evaluate(
      ({ sel, texto }) => {
        const el = [...document.querySelectorAll<HTMLElement>(sel)].find(
          (e) => e.textContent?.trim() === texto,
        );
        if (!el) return null;
        const cs = getComputedStyle(el);
        const rg = document.createRange();
        rg.selectNodeContents(el);
        return {
          familia: cs.fontFamily,
          px: parseFloat(cs.fontSize),
          peso: cs.fontWeight,
          ls: cs.letterSpacing,
          anchoReal: rg.getBoundingClientRect().width,
        };
      },
      { sel: r.sel, texto: r.texto },
    );
    if (!real) throw new Error(`No encontré "${r.texto}" con ${r.sel} en la referencia`);
    const lsRef = parseFloat(real.ls) / real.px;
    const objetivo = await ancho(page, r.texto, {
      familia: real.familia,
      px: real.px,
      peso: real.peso,
      ls: real.ls,
    });
    const conLs = (fam: string, ls: number, vars?: string): Promise<number> =>
      ancho(page, r.texto, {
        familia: `"${fam}"`,
        px: real.px,
        peso: real.peso,
        ls: em(ls),
        ...(vars ? { vars } : {}),
      });

    say(
      `-- ${r.rol}: "${r.texto}" · ${real.px.toFixed(2)} px · peso ${real.peso} · ls ref ${lsRef.toFixed(4)} em`,
    );
    say(
      `   Aktiv: ancho ${objetivo.toFixed(2)} px (control contra el elemento real: ${real.anchoReal.toFixed(2)} px)`,
    );

    // Comprobación de que el tamaño óptico automático está actuando en este tamaño.
    const auto = await conLs('cf-inter4', r.lsAntes);
    const o14 = await conLs('cf-inter4', r.lsAntes, "'opsz' 14");
    const o32 = await conLs('cf-inter4', r.lsAntes, "'opsz' 32");
    say(
      `   opsz automático: ${auto.toFixed(2)} px · forzado 14: ${o14.toFixed(2)} · forzado 32: ${o32.toFixed(2)}`,
    );

    const grueso: Array<[number, number]> = [];
    for (let ls = -0.08; ls <= 0.01 + 1e-9; ls += 0.0025) grueso.push([ls, await conLs('cf-inter4', ls)]);
    const i = grueso.findIndex(([, w]) => w >= objetivo);
    if (i <= 0) throw new Error(`El objetivo ${objetivo} queda fuera del barrido de ${r.rol}`);
    say(
      `   barrido grueso (em → px): ${grueso
        .slice(Math.max(0, i - 3), i + 3)
        .map(([ls, w]) => `${ls.toFixed(4)}→${w.toFixed(1)}`)
        .join('  ')}`,
    );
    const fino: Array<[number, number]> = [];
    for (let ls = grueso[i - 1]![0]; ls <= grueso[i]![0] + 1e-9; ls += 0.0005)
      fino.push([ls, await conLs('cf-inter4', ls)]);
    say(
      `   barrido fino:             ${fino.map(([ls, w]) => `${ls.toFixed(4)}→${w.toFixed(2)}`).join('  ')}`,
    );
    const [mejorLs] = fino.reduce((a, b) => (Math.abs(b[1] - objetivo) < Math.abs(a[1] - objetivo) ? b : a));
    const lsFinal = Math.round(mejorLs * 10000) / 10000;
    const wFinal = await conLs('cf-inter4', lsFinal);
    const w3 = await conLs('cf-inter3', r.lsAntes);
    const ok = Math.abs(wFinal - objetivo) / objetivo <= TOL;
    say(
      `   ELEGIDO ${em(lsFinal)} → re-medido ${wFinal.toFixed(2)} px (${pct(wFinal, objetivo)}) ${ok ? 'dentro de ±1 %' : 'FUERA DE ±1 %'}`,
    );
    say('');
    elegido[r.rol] = lsFinal;
    finales.push(
      `   ${r.rol.padEnd(13)} ${objetivo.toFixed(1).padStart(8)}   ${w3.toFixed(1).padStart(7)} ${pct(w3, objetivo).padStart(9)} ${em(r.lsAntes).padStart(10)}   ${auto.toFixed(1).padStart(7)} ${pct(auto, objetivo).padStart(9)}   ${wFinal.toFixed(1).padStart(7)} ${pct(wFinal, objetivo).padStart(9)} ${em(lsFinal).padStart(10)}`,
    );
  }

  say('== TABLA FINAL ==');
  say(
    '   rol            Aktiv px   ANTES: Inter 3 (ls actual)      Inter 4 con ls actual   DESPUÉS: Inter 4 (ls nuevo)',
  );
  say(
    '                             px        Δ         ls          px        Δ             px        Δ         ls',
  );
  for (const f of finales) say(f);

  writeFileSync(resolve('recon', 'tracking.txt'), L.join('\n'), 'utf8');
  writeFileSync(resolve('recon', 'tracking.json'), JSON.stringify(elegido, null, 2), 'utf8');
  say('');
  say('Guardado en recon/tracking.txt y recon/tracking.json');
  await ctx.close();
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
