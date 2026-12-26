// scripts/recon-parallax.ts — ¿cómo se mueve el hero al hacer scroll? Referencia y nuestro.
// Experimento exp-aktiv, Fase 5. Uso:
//   npm run verify -- recon-parallax            → los dos sitios, 1440x900 y 390x844
//   SOLO=ref|nuestro · ANCHOS=1440x900,402x690 · QUERY='?parallax=1' (solo el nuestro)
//
// Recorre el scroll de 0 al alto del hero en pasos de 50 px, deja asentar cada parada y apunta TODO
// nodo del hero cuyo `transform` u opacidad cambie con el scroll: no se da por hecho quién se mueve.
// Para cada uno ajusta translateY = k·scroll y da el residuo (si es lineal, ~0). Después salta de
// golpe 400 px y muestrea por cuadro cuánto tarda en alcanzar su sitio (¿scrub con retardo?).
import { chromium, type Browser } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4233;
const REF = 'https://good-fella.com/';
const OUT = 'screenshots/parallax';
const SOLO = process.env.SOLO ?? '';
const TAMANOS = (process.env.ANCHOS ?? '1440x900,390x844')
  .split(',')
  .map((s) => s.split('x').map(Number) as [number, number]);
/** Posiciones con captura, en fracción del alto del hero: las mismas en los dos sitios. */
const FOTOS = [0, 0.25, 0.5, 0.75];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

interface Serie {
  nodo: string;
  ty: number[];
  otros: boolean;
  op: number[];
}
interface Medida {
  alto: number;
  y: number[];
  series: Serie[];
  siguiente: number[];
  contenedor: string;
}

/** Se inyecta como texto: identifica nodos y lee su transform y opacidad en una parada. */
const SONDA = `(() => {
  const sec = document.querySelector('[data-page-builder-section="heroSection"], [data-section="hero"]');
  const nodos = [sec, ...sec.querySelectorAll('*')].filter((e) => !(e instanceof SVGElement) || e.tagName === 'svg');
  const nombre = (e) => {
    const c = (e.getAttribute('class') || '').split(/\\s+/).slice(0, 3).join('.');
    return e.tagName.toLowerCase() + (c ? '.' + c : '') + (e === sec ? ' (sección)' : '');
  };
  window.__pl = {
    sec, nodos,
    nombres: nodos.map(nombre),
    leer: () => ({
      y: scrollY,
      v: nodos.map((e) => {
        const s = getComputedStyle(e);
        const m = s.transform === 'none' ? new DOMMatrix() : new DOMMatrix(s.transform);
        const t = s.translate && s.translate !== 'none' ? parseFloat(s.translate.split(' ')[1] || '0') : 0;
        return [m.m42 + t, Number(s.opacity), m.m41, m.a, m.d];
      }),
      sig: sec.nextElementSibling ? sec.nextElementSibling.getBoundingClientRect().top : NaN,
    }),
  };
  return { alto: sec.getBoundingClientRect().height, overflow: getComputedStyle(sec).overflow };
})()`;

async function medir(browser: Browser, quien: 'ref' | 'nuestro', w: number, h: number): Promise<string[]> {
  const L = [`\n== ${quien === 'ref' ? 'REFERENCIA' : 'NUESTRO'} · ${w}x${h} ==`];
  const movil = w < 768;
  const ctx = await browser.newContext({
    viewport: { width: w, height: h },
    ...(movil ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  const page = await ctx.newPage();
  await page.goto(quien === 'ref' ? REF : `http://localhost:${PUERTO}/${process.env.QUERY ?? ''}`, {
    waitUntil: 'domcontentloaded',
    timeout: 45_000,
  });
  if (quien === 'nuestro')
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>('[data-ascii]')?.dataset.glReveal === '1.000',
      null,
      { timeout: 45_000 },
    );
  await sleep(quien === 'ref' ? 9000 : 1200);
  const info = (await page.evaluate(SONDA)) as { alto: number; overflow: string };

  const m: Medida = { alto: info.alto, y: [], series: [], siguiente: [], contenedor: info.overflow };
  const lecturas: Array<{ y: number; v: number[][]; sig: number }> = [];
  const fotos = new Set(FOTOS.map((f) => Math.round((f * info.alto) / 50) * 50));
  for (let y = 0; y <= info.alto; y += 50) {
    await page.evaluate((yy) => window.scrollTo(0, yy), y);
    // Asentado = dos lecturas iguales; el tope evita esperar a un bucle ambiental
    let antes = '';
    for (let i = 0; i < 14; i++) {
      await sleep(90);
      const ahora = await page.evaluate(() => {
        const p = (window as unknown as { __pl: { leer(): { y: number; v: number[][] } } }).__pl.leer();
        return `${p.y}|${p.v.map((n) => n[0]!.toFixed(1)).join()}`;
      });
      if (ahora === antes) break;
      antes = ahora;
    }
    lecturas.push(
      await page.evaluate(() =>
        (window as unknown as { __pl: { leer(): { y: number; v: number[][]; sig: number } } }).__pl.leer(),
      ),
    );
    if (fotos.has(y)) await page.screenshot({ path: `${OUT}/${quien}-${w}-y${y}.png` });
  }
  const nombres = await page.evaluate(
    () => (window as unknown as { __pl: { nombres: string[] } }).__pl.nombres,
  );
  m.y = lecturas.map((l) => l.y);
  m.siguiente = lecturas.map((l) => l.sig);
  nombres.forEach((nodo, i) => {
    const ty = lecturas.map((l) => l.v[i]![0]!);
    const op = lecturas.map((l) => l.v[i]![1]!);
    const otro = lecturas.map((l) =>
      l.v[i]!.slice(2)
        .map((n) => n.toFixed(3))
        .join(),
    );
    const rango = (v: number[]): number => Math.max(...v) - Math.min(...v);
    if (rango(ty) > 0.5 || rango(op) > 0.02 || new Set(otro).size > 1)
      m.series.push({ nodo, ty, op, otros: new Set(otro).size > 1 });
  });

  L.push(`alto del hero ${info.alto.toFixed(0)} px · overflow ${info.overflow}`);
  L.push(
    `sección siguiente: top − (alto − scroll) = ${Math.max(...m.siguiente.map((s, i) => Math.abs(s - (m.alto - m.y[i]!)))).toFixed(1)} px como máximo (0 = sube a velocidad normal)`,
  );
  if (m.series.length === 0) L.push('NADA dentro del hero cambia con el scroll');
  for (const s of m.series) {
    const sy = m.y.reduce((a, y) => a + y * y, 0);
    const k = m.y.reduce((a, y, i) => a + y * (s.ty[i]! - s.ty[0]!), 0) / sy;
    const res = Math.max(...m.y.map((y, i) => Math.abs(s.ty[i]! - s.ty[0]! - k * y)));
    L.push(
      `${s.nodo}\n    translateY = ${k.toFixed(4)} · scroll (residuo máx ${res.toFixed(2)} px) · final ${s.ty.at(-1)!.toFixed(1)} px = ${((100 * s.ty.at(-1)!) / m.alto).toFixed(1)} % del hero · opacidad ${s.op[0]!.toFixed(2)} → ${s.op.at(-1)!.toFixed(2)}${s.otros ? ' · también cambia x/escala' : ''}`,
    );
  }
  const principal = [...m.series].sort((a, b) => Math.abs(b.ty.at(-1)!) - Math.abs(a.ty.at(-1)!))[0];
  if (principal) {
    L.push(
      `    scroll: ${m.y.filter((_, i) => i % 3 === 0).join(' ')}\n    ty:     ${principal.ty
        .filter((_, i) => i % 3 === 0)
        .map((v) => v.toFixed(0))
        .join(' ')}`,
    );
    // Salto de golpe: con scrub sin retardo, el transform va en el mismo cuadro que el scroll
    const idx = nombres.indexOf(principal.nodo);
    await page.evaluate(() => window.scrollTo(0, 0));
    await sleep(1500);
    const r = await page.evaluate(
      async ({ idx }) => {
        const p = (window as unknown as { __pl: { nodos: Element[] } }).__pl;
        const filas: Array<[number, number, number]> = [];
        const t0 = performance.now();
        window.scrollTo(0, 400);
        for (let i = 0; i < 90; i++) {
          await new Promise(requestAnimationFrame);
          const s = getComputedStyle(p.nodos[idx]!);
          filas.push([
            performance.now() - t0,
            scrollY,
            s.transform === 'none' ? 0 : new DOMMatrix(s.transform).m42,
          ]);
        }
        return filas;
      },
      { idx },
    );
    const fin = r.at(-1)![2];
    const llega = (i: 1 | 2, meta: number): string => {
      const f = r.find((x) => Math.abs(x[i] - meta) <= Math.max(1, Math.abs(meta) * 0.02));
      return f ? `${f[0].toFixed(0)} ms` : 'no llega';
    };
    L.push(
      `    salto de 400 px: el scroll llega en ${llega(1, r.at(-1)![1])} y el transform en ${llega(2, fin)}`,
    );
  }
  await ctx.close();
  writeFileSync(`recon/parallax-${quien}-${w}.json`, JSON.stringify(m));
  return L;
}

mkdirSync(OUT, { recursive: true });
const preview = SOLO === 'ref' ? null : startPreview(PUERTO);
const guardian = setTimeout(() => {
  console.error('GUARDIÁN: más de 150 s');
  preview?.stop();
  process.exit(2);
}, 150_000);
if (preview)
  for (let i = 0; i < 60; i++) {
    if (
      await fetch(`http://localhost:${PUERTO}/`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await sleep(300);
  }
const browser = await chromium.launch({ channel: 'chrome' });
let codigo = 0;
try {
  const quienes = (['ref', 'nuestro'] as const).filter((q) => !SOLO || SOLO === q);
  const partes = await Promise.all(
    quienes.flatMap((q) =>
      TAMANOS.map(([w, h]) =>
        medir(browser, q, w, h).catch((e: Error) => {
          codigo = 1;
          return [`\n== ${q} ${w}x${h} == ERROR ${e.message.split('\n')[0]}`];
        }),
      ),
    ),
  );
  const txt = partes.flat().join('\n');
  console.log(txt);
  writeFileSync(`recon/parallax${SOLO ? `-${SOLO}` : ''}.txt`, `${txt}\n`);
} finally {
  await browser.close();
  preview?.stop();
  clearTimeout(guardian);
}
process.exit(codigo);
