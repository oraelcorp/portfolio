// scripts/check-stats-300.ts — números de stats en peso 300 con cifras tabulares, como la referencia.
// Experimento exp-aktiv (decisión de Javier tras la Fase 2). Uso:
//   npm run verify -- check-stats-300            → referencia + nuestro build
//   SOLO_REF=1 npm run verify -- check-stats-300 → solo la medición de la referencia
//
// 1. REFERENCIA: se clona el "$50B+" real (odómetro en `span.text-h1.font-light`, columnas
//    `tabular-nums`), se le pone Inter 4 a peso 300 con cifras tabulares FORZADAS en todo el
//    árbol, y se barre el interletrado hasta igualar el ancho de su contenido con Aktiv.
// 2. NUESTRO BUILD: (a) que el peso 300 se pinte de verdad — si el @font-face no lo cubre, el
//    navegador lo pinta en 400 y el ancho a 300 sale IGUAL que a 400; (b) que el contador no
//    cambie de ancho mientras rueda, muestreado por rAF; (c) capturas de 400 vs 300 vs referencia.
import { chromium, type Page } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4291;
const INTER4 = resolve('public/fonts/inter-4-var.woff2');
const OUT = resolve('screenshots', 'stats300');
const SOLO_REF = process.env.SOLO_REF === '1';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};
const pct = (a: number, b: number): string => `${a >= b ? '+' : ''}${(((a - b) / b) * 100).toFixed(2)} %`;
const em = (v: number): string => `${v.toFixed(4)}em`;

/** El CSS anterior a este cambio, para la captura "antes". */
const CSS_ANTES = '.stats__value{font-weight:400;letter-spacing:-0.0115em;font-variant-numeric:normal}';

async function medirRef(page: Page): Promise<{ ls: number; w: number; objetivo: number }> {
  await page.evaluate(async (b64) => {
    const f = new FontFace('cf-inter4', `url(data:font/woff2;base64,${b64})`, { weight: '100 900' });
    document.fonts.add(f);
    await f.load();
  }, readFileSync(INTER4).toString('base64'));
  const sel = `[...document.querySelectorAll('span.text-h1')].find((s) => s.textContent.replace(/\\s/g,'').endsWith('B+'))`;
  await page.evaluate(`${sel}.scrollIntoView({ block: 'center' })`);
  await sleep(4000);

  const info = (await page.evaluate(`(() => {
    const e = ${sel}; const cs = getComputedStyle(e);
    const r = document.createRange(); r.selectNodeContents(e);
    const variantes = new Set(), pesos = new Set(), lss = new Set();
    for (const d of [e, ...e.querySelectorAll('*')]) {
      const c = getComputedStyle(d);
      variantes.add(c.fontVariantNumeric); pesos.add(c.fontWeight); lss.add(c.letterSpacing);
    }
    return { px: parseFloat(cs.fontSize), fam: cs.fontFamily.split(',')[0], ancho: r.getBoundingClientRect().width,
      variantes: [...variantes], pesos: [...pesos], lss: [...lss] };
  })()`)) as { px: number; fam: string; ancho: number; variantes: string[]; pesos: string[]; lss: string[] };
  say(`-- REFERENCIA · "$50B+" · ${info.fam} ${info.px.toFixed(2)} px`);
  say(
    `   en todo su árbol: font-variant-numeric ${JSON.stringify(info.variantes)} · peso ${JSON.stringify(info.pesos)} · letter-spacing ${JSON.stringify(info.lss)}`,
  );
  say(`   ancho del contenido (Range): ${info.ancho.toFixed(2)} px  ← objetivo`);

  // Clon con Inter 4: familia, peso y cifras tabulares en TODO el árbol (los hijos podrían
  // tener su propia clase), y el interletrado en todo el árbol por la misma razón.
  await page.evaluate(`(() => {
    const real = ${sel};
    const el = real.cloneNode(true);
    el.id = '__clon';
    el.style.cssText += ';position:fixed;left:0;top:0;visibility:hidden;display:inline-flex;width:auto';
    document.body.appendChild(el);
    const st = document.createElement('style'); st.id = '__st'; document.head.appendChild(st);
    window.__medir = (ls, tnum) => {
      st.textContent = '#__clon, #__clon * { font-family: "cf-inter4" !important; font-weight: 300 !important;'
        + ' letter-spacing: ' + ls + ' !important; font-variant-numeric: ' + (tnum ? 'tabular-nums' : 'normal') + ' !important; }';
      const r = document.createRange(); r.selectNodeContents(el);
      return r.getBoundingClientRect().width;
    };
  })()`);
  const medir = (ls: number, tnum: boolean): Promise<number> =>
    page.evaluate(
      ({ ls, tnum }) =>
        (window as unknown as { __medir: (l: string, t: boolean) => number }).__medir(ls, tnum),
      { ls: em(ls), tnum },
    );

  const barrer = async (tnum: boolean): Promise<{ ls: number; w: number; fino: string }> => {
    const grueso: Array<[number, number]> = [];
    for (let ls = -0.12; ls <= 0.02 + 1e-9; ls += 0.0025) grueso.push([ls, await medir(ls, tnum)]);
    const k = grueso.findIndex(([, w]) => w >= info.ancho);
    if (k <= 0) throw new Error('objetivo fuera del barrido');
    const fino: Array<[number, number]> = [];
    for (let ls = grueso[k - 1]![0]; ls <= grueso[k]![0] + 1e-9; ls += 0.0005)
      fino.push([ls, await medir(ls, tnum)]);
    const [mejor] = fino.reduce((a, b) =>
      Math.abs(b[1] - info.ancho) < Math.abs(a[1] - info.ancho) ? b : a,
    );
    const ls = Math.round(mejor * 10000) / 10000;
    return {
      ls,
      w: await medir(ls, tnum),
      fino: fino.map(([l, w]) => `${l.toFixed(4)}→${w.toFixed(2)}`).join('  '),
    };
  };

  const t = await barrer(true);
  say(
    `   Inter 4 · 300 · tabular-nums: ELEGIDO ${em(t.ls)} → ${t.w.toFixed(2)} px (${pct(t.w, info.ancho)})`,
  );
  say(`     fino: ${t.fino}`);
  const n = await barrer(false);
  say(`   (control) Inter 4 · 300 · cifras proporcionales: ${em(n.ls)} → ${n.w.toFixed(2)} px — no se usa`);
  return { ls: t.ls, w: t.w, objetivo: info.ancho };
}

try {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));

  say('== STATS EN PESO 300 CON CIFRAS TABULARES ==');
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, bypassCSP: true });
  const page = await ctx.newPage();
  await page.goto(REF, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  await sleep(8000);
  const ref = await medirRef(page);
  // Captura de la tarjeta de la referencia, para el lado a lado.
  await page.evaluate(() => document.getElementById('__clon')?.remove());
  const tarjetaRef = await page.evaluateHandle(() => {
    const e = [...document.querySelectorAll('span.text-h1')].find((s) =>
      (s.textContent ?? '').replace(/\s/g, '').endsWith('B+'),
    );
    return e ?? null;
  });
  const elRef = tarjetaRef.asElement();
  if (elRef) await elRef.screenshot({ path: join(OUT, 'ref-1440.png') });
  await ctx.close();
  writeFileSync(resolve('recon', 'stats300.json'), JSON.stringify(ref, null, 2), 'utf8');

  if (!SOLO_REF) {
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
      say('');
      say(`== NUESTRO BUILD a ${ancho} ==`);
      for (const variante of ['antes', 'despues'] as const) {
        const cx = await browser.newContext({
          viewport: { width: ancho, height: ancho === 390 ? 844 : 900 },
        });
        const p = await cx.newPage();
        if (variante === 'antes')
          await p.route(preview.url, async (route) => {
            const r = await route.fetch();
            const html = (await r.text()).replace('</head>', `<style>${CSS_ANTES}</style></head>`);
            await route.fulfill({ response: r, body: html });
          });
        await p.goto(preview.url, { waitUntil: 'load' });
        await p.bringToFront();
        await sleep(5000);

        if (variante === 'despues') {
          // (a) ¿Se pinta 300 de verdad? Con la familia REAL del sitio, mismo texto a 300 y a 400.
          const pesos = await p.evaluate(() => {
            const v = document.querySelector<HTMLElement>('.stats__value')!;
            const cs = getComputedStyle(v);
            const s = document.createElement('span');
            s.style.cssText = `position:fixed;left:0;top:0;visibility:hidden;white-space:nowrap;font-family:${cs.fontFamily};font-size:${cs.fontSize}`;
            s.textContent = '0123456789';
            document.body.appendChild(s);
            const ancho = (w: string): number => {
              s.style.fontWeight = w;
              return s.getBoundingClientRect().width;
            };
            const r = { w300: ancho('300'), w400: ancho('400'), w200: ancho('200') };
            s.remove();
            return {
              ...r,
              peso: cs.fontWeight,
              ls: cs.letterSpacing,
              px: cs.fontSize,
              tnum: cs.fontVariantNumeric,
            };
          });
          say(
            `   computado: peso ${pesos.peso} · ${pesos.px} · ls ${pesos.ls} (${(parseFloat(pesos.ls) / parseFloat(pesos.px)).toFixed(4)} em) · font-variant-numeric ${pesos.tnum}`,
          );
          say(
            `   "0123456789" con la familia del sitio: 400 → ${pesos.w400.toFixed(2)} px · 300 → ${pesos.w300.toFixed(2)} px · 200 → ${pesos.w200.toFixed(2)} px`,
          );
          say(
            `   ${pesos.w300 !== pesos.w400 ? '✓ el 300 se pinta distinto del 400 (la cara lo cubre)' : '✗ el 300 sale igual que el 400: la cara NO lo cubre'}` +
              ` · ${pesos.w200 === pesos.w300 ? '200 se fija en 300 = límite inferior de la cara' : '200 aún varía'}`,
          );
        }

        // (b) Ancho durante el rodaje del contador, muestreado por rAF.
        await p.evaluate(() => {
          const vals = [...document.querySelectorAll<HTMLElement>('.stats__value')];
          const muestras: Array<{ t: number; w: number[]; y: number }> = [];
          (window as unknown as { __muestras: typeof muestras }).__muestras = muestras;
          const t0 = performance.now();
          const tick = (): void => {
            const strip = document.querySelector<HTMLElement>('.counter__strip');
            const m = strip ? new DOMMatrix(getComputedStyle(strip).transform) : null;
            // El <p> es de bloque (ocupa la tarjeta): lo que cuenta es lo que va del primer hijo
            // al último — las ranuras y el "+" fijo.
            muestras.push({
              t: performance.now() - t0,
              w: vals.map((v) => {
                const hijos = [...v.children].map((c) => c.getBoundingClientRect());
                if (hijos.length === 0) return 0;
                return Math.max(...hijos.map((r) => r.right)) - Math.min(...hijos.map((r) => r.left));
              }),
              y: m ? m.m42 : 0,
            });
            if (performance.now() - t0 < 4000) requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
        const stats = p.locator('[data-section="stats"]');
        await stats.scrollIntoViewIfNeeded();
        // Capturas a mitad del rodaje (solo a 1440, "después").
        if (ancho === 1440 && variante === 'despues') {
          const v0 = p.locator('.stats__value').first();
          for (const ms of [250, 600]) {
            await sleep(ms === 250 ? 250 : 350);
            await v0.screenshot({ path: join(OUT, `rodando-${ms}ms.png`) });
          }
        }
        await sleep(4200);
        const m = (await p.evaluate(
          () =>
            (window as unknown as { __muestras: Array<{ t: number; w: number[]; y: number }> }).__muestras,
        )) as Array<{ t: number; w: number[]; y: number }>;
        const moviendo = m.filter((s, i) => i > 0 && Math.abs(s.y - m[i - 1]!.y) > 0.01);
        const n = m[0]?.w.length ?? 0;
        const filas: string[] = [];
        for (let k = 0; k < n; k++) {
          const ws = moviendo.map((s) => s.w[k]!);
          const fin = m[m.length - 1]!.w[k]!;
          filas.push(
            `#${k}: ${ws.length ? `${Math.min(...ws).toFixed(2)}–${Math.max(...ws).toFixed(2)}` : 'sin movimiento'} · final ${fin.toFixed(2)}`,
          );
        }
        say(
          `   [${variante}] ancho de cada cifra MIENTRAS RUEDA (${moviendo.length} cuadros con la tira moviéndose, y ${m[0]?.y.toFixed(1)} → ${m[m.length - 1]?.y.toFixed(1)} px): ${filas.join(' · ')}`,
        );

        await sleep(300);
        await p
          .locator('.stats__card')
          .first()
          .screenshot({ path: join(OUT, `${ancho}-${variante}.png`) });
        await p
          .locator('.stats__value')
          .first()
          .screenshot({ path: join(OUT, `${ancho}-${variante}-cifra.png`) });
        await cx.close();
      }
    }
    preview.stop();

    // Mosaico: referencia | antes (400) | después (300), mismas alturas.
    const img = (f: string): string =>
      `data:image/png;base64,${readFileSync(join(OUT, f)).toString('base64')}`;
    const cx = await browser.newContext({ viewport: { width: 1500, height: 600 } });
    const p = await cx.newPage();
    await p.setContent(`<body style="margin:0;background:#111;color:#ddd;font:14px sans-serif;display:flex;gap:16px;padding:16px;align-items:flex-start">
      ${[
        ['referencia "$50B+" (Aktiv 300)', 'ref-1440.png'],
        ['antes: Inter 4 · 400', '1440-antes-cifra.png'],
        ['después: Inter 4 · 300 · tnum', '1440-despues-cifra.png'],
      ]
        .map(
          ([t, f]) =>
            `<figure style="margin:0"><figcaption>${t}</figcaption><img src="${img(f!)}" style="height:160px;background:#000"></figure>`,
        )
        .join('')}</body>`);
    await p.screenshot({ path: join(OUT, 'mosaico-1440.png'), fullPage: true });
    await cx.close();
  }

  writeFileSync(resolve('recon', 'stats300.txt'), L.join('\n'), 'utf8');
  say('');
  say(`Guardado en recon/stats300.{txt,json} · capturas en ${OUT}`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
