// scripts/tune-tracking-sueltos.ts — los letter-spacing escritos a mano, re-medidos para Inter 4.
// Experimento exp-aktiv, cierre de la Fase 1. Uso: FUENTES=<carpeta> npm run verify -- tune-tracking-sueltos
//
// · Stats: SÍ hay equivalente en la referencia ("$50B+", un odómetro en `span.text-h1.font-light`
//   con el "$" suelto y columnas de dígitos `tabular-nums`). Para no adivinar esa estructura se
//   CLONA el elemento real y se le cambia la fuente: el objetivo es el ancho de su contenido.
// · Wordmark del pie: el "GoodFella" gigante de la referencia es un SVG, no texto — no hay
//   interletrado que igualar. Se conserva el ancho que tenía el nuestro con Inter 3.
// · Cartel de work: se comprueba que va en mono; si es así, Inter no le afecta.
// En los tres casos el ancho sale de renderizar, barriendo el interletrado.
import { chromium, type Page } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4287;
const DIR = process.env.FUENTES ?? process.argv[2];
if (!DIR) {
  console.error('Falta la carpeta de fuentes: FUENTES=<dir> npm run verify -- tune-tracking-sueltos');
  process.exit(1);
}
const INTER4 = resolve('public/fonts/inter-4-var.woff2');
const INTER3 = join(DIR, 'inter3/inter-var.woff2');

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};
const pct = (a: number, b: number): string => `${a >= b ? '+' : ''}${(((a - b) / b) * 100).toFixed(2)} %`;
const em = (v: number): string => `${v.toFixed(4)}em`;

const TOPE_MS = 6 * 60 * 1000;
setTimeout(() => {
  console.error('FATAL: la sonda pasó del tope y se corta para no dejar huérfanos.');
  process.exit(1);
}, TOPE_MS).unref();

async function cargar(page: Page): Promise<void> {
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
}

/** Instala en la página `window.__medir(fam, ls, peso)`: ancho del contenido de un elemento. */
async function instalar(page: Page, js: string): Promise<void> {
  await page.evaluate(js);
}

async function medir(
  page: Page,
  fam: string | null,
  ls: string | null,
  peso: string | null = null,
): Promise<number> {
  return page.evaluate(
    ({ fam, ls, peso }) =>
      (
        window as unknown as { __medir: (f: string | null, l: string | null, p: string | null) => number }
      ).__medir(fam, ls, peso),
    { fam, ls, peso },
  );
}

/** Barrido grueso (0.0025) y fino (0.0005) del interletrado hasta igualar `objetivo`. */
async function barrer(
  page: Page,
  fam: string,
  peso: string | null,
  objetivo: number,
): Promise<{ ls: number; w: number; fino: string }> {
  const grueso: Array<[number, number]> = [];
  for (let ls = -0.1; ls <= 0.02 + 1e-9; ls += 0.0025)
    grueso.push([ls, await medir(page, fam, em(ls), peso)]);
  const k = grueso.findIndex(([, w]) => w >= objetivo);
  if (k <= 0) throw new Error(`objetivo ${objetivo.toFixed(2)} fuera del barrido`);
  const fino: Array<[number, number]> = [];
  for (let ls = grueso[k - 1]![0]; ls <= grueso[k]![0] + 1e-9; ls += 0.0005)
    fino.push([ls, await medir(page, fam, em(ls), peso)]);
  const [mejor] = fino.reduce((a, b) => (Math.abs(b[1] - objetivo) < Math.abs(a[1] - objetivo) ? b : a));
  const ls = Math.round(mejor * 10000) / 10000;
  return {
    ls,
    w: await medir(page, fam, em(ls), peso),
    fino: fino.map(([l, w]) => `${l.toFixed(4)}→${w.toFixed(2)}`).join('  '),
  };
}

const MEDIDOR = (selector: string, clonar: boolean): string => `
  (() => {
    const real = ${selector};
    if (!real) throw new Error('elemento no encontrado: ' + ${JSON.stringify(selector)});
    let el = real;
    if (${clonar}) {
      el = real.cloneNode(true);
      el.style.cssText += ';position:fixed;left:0;top:0;visibility:hidden;display:inline-flex;width:auto';
      document.body.appendChild(el);
    }
    window.__real = real;
    window.__medir = (fam, ls, peso) => {
      const f0 = el.style.fontFamily, l0 = el.style.letterSpacing, p0 = el.style.fontWeight;
      if (fam) el.style.fontFamily = fam;
      if (ls) el.style.letterSpacing = ls;
      if (peso) el.style.fontWeight = peso;
      const r = document.createRange(); r.selectNodeContents(el);
      const w = r.getBoundingClientRect().width;
      el.style.fontFamily = f0; el.style.letterSpacing = l0; el.style.fontWeight = p0;
      return w;
    };
  })()`;

try {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  const resultado: Record<string, number> = {};

  // ------------------------------------------------------------- stats contra la referencia
  say('== LETTER-SPACING SUELTOS · re-medidos para Inter 4 ==');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
  const page = await ctx.newPage();
  await page.goto(REF, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  await sleep(8000);
  await cargar(page);
  const numero = (texto: string): string =>
    `[...document.querySelectorAll('span.text-h1')].find((s) => s.textContent.replace(/\\s/g,'').endsWith(${JSON.stringify(texto)}))`;
  // Que el odómetro haya rodado hasta su valor antes de medir.
  await page.evaluate(`${numero('B+')}.scrollIntoView({ block: 'center' })`);
  await sleep(4000);

  const ref = await page.evaluate(`(() => { const e = ${numero('B+')}; const cs = getComputedStyle(e);
    const r = document.createRange(); r.selectNodeContents(e);
    return { px: parseFloat(cs.fontSize), peso: cs.fontWeight, ls: cs.letterSpacing, fam: cs.fontFamily.split(',')[0], ancho: r.getBoundingClientRect().width }; })()`);
  const R = ref as { px: number; peso: string; ls: string; fam: string; ancho: number };
  await instalar(page, MEDIDOR(numero('B+'), true));
  const control = await medir(page, null, null);
  say('');
  say(
    `-- stats · "$50B+" en la referencia: ${R.fam} ${R.px.toFixed(2)} px · peso ${R.peso} · ls ${(parseFloat(R.ls) / R.px).toFixed(4)} em`,
  );
  say(
    `   ancho del contenido real ${R.ancho.toFixed(2)} px · clon sin tocar ${control.toFixed(2)} px (control)`,
  );
  const a300 = await barrer(page, '"cf-inter4"', '300', R.ancho);
  say(
    `   Inter 4 peso 300 (el de la referencia): ELEGIDO ${em(a300.ls)} → ${a300.w.toFixed(2)} px (${pct(a300.w, R.ancho)})`,
  );
  say(`     fino: ${a300.fino}`);
  const a400 = await barrer(page, '"cf-inter4"', '400', R.ancho);
  say(
    `   Inter 4 peso 400 (el NUESTRO):          ELEGIDO ${em(a400.ls)} → ${a400.w.toFixed(2)} px (${pct(a400.w, R.ancho)})`,
  );
  say(`     fino: ${a400.fino}`);
  for (const otro of ['M+', '0+']) {
    const ok = await page.evaluate(`!!${numero(otro)}`);
    if (!ok) continue;
    await instalar(page, MEDIDOR(numero(otro), true));
    const aktiv = await medir(page, null, null);
    const i4 = await medir(page, '"cf-inter4"', em(a400.ls), '400');
    say(
      `   misma ls en el número que acaba en "${otro}": Aktiv ${aktiv.toFixed(2)} · Inter 4 400 ${i4.toFixed(2)} px (${pct(i4, aktiv)})`,
    );
  }
  resultado.stats = a400.ls;
  resultado.stats300 = a300.ls;
  await ctx.close();

  // ------------------------------------------------------------- nuestro build
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  for (const ancho of [1440, 390]) {
    const cx = await browser.newContext({ viewport: { width: ancho, height: ancho === 390 ? 844 : 900 } });
    const pn = await cx.newPage();
    await pn.goto(preview.url, { waitUntil: 'load' });
    await pn.bringToFront();
    await sleep(6000);
    await cargar(pn);
    say('');
    say(`== NUESTRO SITIO a ${ancho} · ancho del texto de cada elemento (Range) ==`);

    // Wordmark: conservar el ancho de Inter 3. Se barre con la fuente REAL del sitio (Inter 4).
    await instalar(pn, MEDIDOR(`document.querySelector('.footer__wordmark')`, false));
    const fw3 = await medir(pn, '"cf-inter3"', '-0.045em');
    const fw4v = await medir(pn, null, '-0.045em');
    const fwActual = await medir(pn, null, null);
    let fls = resultado.footer;
    if (ancho === 1440) {
      const b = await barrer(pn, 'Inter', null, fw3);
      fls = b.ls;
      resultado.footer = b.ls;
      say(`   wordmark · fino: ${b.fino}`);
    }
    const fw4n = await medir(pn, null, em(fls!));
    say(
      `   wordmark "JAVIER" · Inter 3 −0.045em ${fw3.toFixed(2)} · Inter 4 −0.045em ${fw4v.toFixed(2)} (${pct(fw4v, fw3)}) · Inter 4 ${em(fls!)} ${fw4n.toFixed(2)} (${pct(fw4n, fw3)}) · CSS actual ${fwActual.toFixed(2)}`,
    );

    // Stats: nuestro primer número, antes y después.
    await instalar(pn, MEDIDOR(`document.querySelector('.stats__value')`, false));
    const s3 = await medir(pn, '"cf-inter3"', '-0.04em');
    const s4v = await medir(pn, null, '-0.04em');
    const s4n = await medir(pn, null, em(resultado.stats!));
    const sActual = await medir(pn, null, null);
    const txt = await pn.evaluate(() =>
      document.querySelector('.stats__value')?.getAttribute('data-counter'),
    );
    say(
      `   stats "${txt}" · Inter 3 −0.04em ${s3.toFixed(2)} · Inter 4 −0.04em ${s4v.toFixed(2)} (${pct(s4v, s3)}) · Inter 4 ${em(resultado.stats!)} (igual a la ref) ${s4n.toFixed(2)} (${pct(s4n, s3)}) · CSS actual ${sActual.toFixed(2)}`,
    );
    // Alternativa sin tocar el peso: conservar el ancho que tenía con Inter 3.
    if (ancho === 1440) {
      const b = await barrer(pn, 'Inter', null, s3);
      resultado.statsConserva = b.ls;
      say(`   stats · conservar ancho de Inter 3 · fino: ${b.fino}`);
    }
    const s4c = await medir(pn, null, em(resultado.statsConserva!));
    say(
      `   stats "${txt}" · Inter 4 ${em(resultado.statsConserva!)} (conserva ancho) ${s4c.toFixed(2)} (${pct(s4c, s3)})`,
    );

    // Cartel de work: ¿qué familia usa de verdad?
    const pill = await pn.evaluate(() => {
      const e = document.querySelector('.work__pill');
      return e ? getComputedStyle(e).fontFamily : 'NO ENCONTRADO';
    });
    say(`   cartel de work · familia computada: ${pill}`);
    await cx.close();
  }
  preview.stop();

  writeFileSync(resolve('recon', 'tracking-sueltos.json'), JSON.stringify(resultado, null, 2), 'utf8');
  writeFileSync(resolve('recon', 'tracking-sueltos.txt'), L.join('\n'), 'utf8');
  say('');
  say(`Resultado: ${JSON.stringify(resultado)} · guardado en recon/tracking-sueltos.{txt,json}`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
