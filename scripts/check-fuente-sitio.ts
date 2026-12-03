// scripts/check-fuente-sitio.ts — ¿qué cambia en NUESTRO sitio al pasar de Inter 3 a Inter 4?
// Experimento exp-aktiv, Fase 1. Se corre dos veces sobre el build: antes y después del cambio.
//
// La etiqueta sale del archivo presente en public/fonts (inter-var = antes, inter-4-var =
// después), no de un argumento: así no se puede guardar una medida con la etiqueta cambiada.
// Mide, a 1440/1024/390: cortes de línea del h1, del subtítulo y de todos los párrafos (por la
// posición real de cada palabra, no por la altura), el cuerpo de texto con el tamaño óptico
// automático frente a opsz 14 y 32, las fuentes descargadas de verdad y, a 1440, el ancho en em de
// las frases de la referencia pintadas con nuestras clases `.t-display/.t-h2/.t-h3`.
import { chromium, type Page } from 'playwright';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4285;
const ETIQUETA = existsSync(resolve('public/fonts/inter-4-var.woff2')) ? 'despues' : 'antes';
const OUT = resolve('recon');
const OUT_IMG = resolve('screenshots', 'fuente-sitio');
const ANCHOS = [1440, 1024, 390];
const FRASES: Array<[string, string]> = [
  ['t-display', 'The digital landmark'],
  ['t-h2', 'How we work.'],
  ['t-h3', 'Send us a brief.'],
];
const MUESTRA = 'I design systems where mechanics, electronics and machine learning meet';

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface PorAncho {
  h1: string[];
  sub: string[];
  parrafos: number[];
  cuerpo: { auto: number; opsz14: number; opsz32: number };
  fuentes: Array<{ archivo: string; bytes: number }>;
  frases?: Array<{ clase: string; px: number; ancho: number; em: number; ls: string }> | undefined;
}

async function medir(page: Page, conFrases: boolean): Promise<PorAncho> {
  return page.evaluate(
    ({ conFrases, FRASES, MUESTRA }) => {
      // Líneas reales: se agrupan las palabras por la coordenada superior de su caja.
      const lineas = (el: Element | null): string[] => {
        if (!el) return [];
        const res: Array<{ top: number; w: string[] }> = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const t = n.textContent ?? '';
          const re = /\S+/g;
          for (let m = re.exec(t); m; m = re.exec(t)) {
            r.setStart(n, m.index);
            r.setEnd(n, m.index + m[0].length);
            const top = Math.round(r.getBoundingClientRect().top);
            const l = res.find((x) => Math.abs(x.top - top) < 4);
            if (l) l.w.push(m[0]);
            else res.push({ top, w: [m[0]] });
          }
        }
        return res.sort((a, b) => a.top - b.top).map((l) => l.w.join(' '));
      };

      const ancho = (estilo: string): number => {
        const s = document.createElement('span');
        s.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font-family:var(--ff-sans);font-size:16px;font-weight:400;${estilo}`;
        s.textContent = MUESTRA;
        document.body.appendChild(s);
        const w = s.getBoundingClientRect().width;
        s.remove();
        return w;
      };

      const fuentes = performance
        .getEntriesByType('resource')
        .filter((e) => /\.woff2(\?|$)/.test(e.name))
        .map((e) => ({
          archivo: e.name.split('/').pop() ?? e.name,
          bytes: (e as PerformanceResourceTiming).encodedBodySize,
        }));

      let frases;
      if (conFrases) {
        const hero = document.querySelector('[data-section="hero"]')!;
        frases = FRASES.map(([clase, texto]) => {
          const s = document.createElement('span');
          s.className = clase;
          s.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;display:inline-block';
          s.textContent = texto;
          hero.appendChild(s);
          // El estilo computado es VIVO: hay que leerlo antes de quitar el elemento o sale vacío.
          const cs = getComputedStyle(s);
          const px = parseFloat(cs.fontSize);
          const ls = cs.letterSpacing;
          const w = s.getBoundingClientRect().width;
          s.remove();
          return { clase, px, ancho: w, em: w / px, ls };
        });
      }

      return {
        h1: lineas(document.querySelector('[data-hero-title]')),
        sub: lineas(document.querySelector('[data-hero-sub]')),
        parrafos: [...document.querySelectorAll('main p')].map((p) => lineas(p).length),
        cuerpo: {
          auto: ancho(''),
          opsz14: ancho("font-variation-settings:'opsz' 14"),
          opsz32: ancho("font-variation-settings:'opsz' 32"),
        },
        fuentes,
        frases,
      };
    },
    { conFrases, FRASES, MUESTRA },
  );
}

try {
  mkdirSync(OUT_IMG, { recursive: true });
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));

  const res: Record<number, PorAncho> = {};
  for (const w of ANCHOS) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w === 390 ? 844 : 900 } });
    const page = await ctx.newPage();
    await page.goto(preview.url, { waitUntil: 'load' });
    await page.bringToFront();
    await page.evaluate(() => document.fonts.ready);
    await sleep(7000);
    res[w] = await medir(page, w === 1440);
    await page.screenshot({ path: join(OUT_IMG, `${ETIQUETA}-hero-${w}.png`) });
    await ctx.close();
  }

  // Recorte del cuerpo a DPR 2 para juzgar a ojo si sigue leyéndose como Inter de texto.
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(preview.url, { waitUntil: 'load' });
    await page.bringToFront();
    await sleep(7000);
    const sub = page.locator('[data-hero-sub]');
    await sub.screenshot({ path: join(OUT_IMG, `${ETIQUETA}-cuerpo.png`) });
    await ctx.close();
  }
  preview.stop();

  writeFileSync(join(OUT, `fuente-sitio-${ETIQUETA}.json`), JSON.stringify(res, null, 2), 'utf8');
  console.log(`== check-fuente-sitio · ${ETIQUETA} ==`);
  for (const w of ANCHOS) {
    const r = res[w]!;
    console.log(`  ${w}px · h1 ${r.h1.length} líneas: ${r.h1.map((l) => `"${l}"`).join(' / ')}`);
    console.log(`         sub ${r.sub.length} líneas: ${r.sub.map((l) => `"${l}"`).join(' / ')}`);
    console.log(
      `         cuerpo 16px (muestra): auto ${r.cuerpo.auto.toFixed(2)} · opsz14 ${r.cuerpo.opsz14.toFixed(2)} · opsz32 ${r.cuerpo.opsz32.toFixed(2)} px`,
    );
  }
  const r14 = res[1440]!;
  console.log(`  fuentes descargadas: ${r14.fuentes.map((f) => `${f.archivo} ${f.bytes} B`).join(' · ')}`);
  console.log(`    total ${r14.fuentes.reduce((a, f) => a + f.bytes, 0)} B`);
  for (const f of r14.frases ?? [])
    console.log(
      `  ${f.clase.padEnd(10)} ${f.px.toFixed(2)} px · ls ${f.ls} · ancho ${f.ancho.toFixed(2)} px = ${f.em.toFixed(4)} em`,
    );

  // Comparación, si ya existen las dos corridas.
  const pa = join(OUT, 'fuente-sitio-antes.json');
  const pd = join(OUT, 'fuente-sitio-despues.json');
  if (existsSync(pa) && existsSync(pd)) {
    const A = JSON.parse(readFileSync(pa, 'utf8')) as Record<number, PorAncho>;
    const D = JSON.parse(readFileSync(pd, 'utf8')) as Record<number, PorAncho>;
    console.log('\n== ANTES (Inter 3) → DESPUÉS (Inter 4) ==');
    for (const w of ANCHOS) {
      const a = A[w]!;
      const d = D[w]!;
      const igual = (x: string[], y: string[]): boolean => JSON.stringify(x) === JSON.stringify(y);
      console.log(
        `  ${w}px · h1 ${igual(a.h1, d.h1) ? 'SIN CAMBIOS' : `CAMBIA: ${a.h1.join(' / ')}  →  ${d.h1.join(' / ')}`}`,
      );
      console.log(
        `         sub ${igual(a.sub, d.sub) ? 'SIN CAMBIOS' : `CAMBIA:\n           antes:   ${a.sub.join(' / ')}\n           después: ${d.sub.join(' / ')}`}`,
      );
      const distintos = a.parrafos.filter((n, i) => d.parrafos[i] !== n).length;
      console.log(`         párrafos con otro número de líneas: ${distintos} de ${a.parrafos.length}`);
      console.log(
        `         cuerpo 16px: ${a.cuerpo.auto.toFixed(2)} → ${d.cuerpo.auto.toFixed(2)} px (${(((d.cuerpo.auto - a.cuerpo.auto) / a.cuerpo.auto) * 100).toFixed(2)} %)`,
      );
    }
    const ta = A[1440]!.fuentes.reduce((s, f) => s + f.bytes, 0);
    const td = D[1440]!.fuentes.reduce((s, f) => s + f.bytes, 0);
    console.log(`  fuentes descargadas: ${ta} → ${td} B (${td - ta >= 0 ? '+' : ''}${td - ta} B)`);
  }
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
