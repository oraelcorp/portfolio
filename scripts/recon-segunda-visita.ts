// scripts/recon-segunda-visita.ts — la segunda carga en la misma sesión, referencia y nuestro.
// Experimento exp-aktiv, Fase 6 (nota 3 de Javier). Uso: npm run verify -- recon-segunda-visita
//
// Carga la página, espera a que acabe la entrada, RECARGA y mide desde el arranque del documento:
// ¿vuelve a salir el preloader?, ¿cuándo empieza la barra del H1? y cuánto tarda desde que el
// contenido está listo (load y fuentes). Tiempo real, 3 corridas; a 60 Hz el error es ~1 cuadro.
import { chromium, type Browser } from 'playwright';
import { writeFileSync } from 'node:fs';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4235;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const SONDA = `(() => {
  const m = window.__sv = { capa: [], vistas: new Map(), barra: null, load: null, fuentes: null };
  addEventListener('load', () => { m.load = performance.now(); });
  document.addEventListener('DOMContentLoaded', () => document.fonts.ready.then(() => { m.fuentes = performance.now(); }));
  const paso = () => {
    const t = performance.now();
    const h1 = document.querySelector('h1');
    if (h1 && m.barra === null) {
      for (const b of h1.querySelectorAll('[data-brand-rect], .barwipe__b--acento')) {
        const s = getComputedStyle(b), tr = s.transform === 'none' ? 1 : new DOMMatrix(s.transform).a;
        if (s.visibility !== 'hidden' && s.transform !== 'none' && tr > 0.002 && b.getBoundingClientRect().width > 0.5) m.barra = t;
      }
    }
    // Capa fija que tapa el centro de la pantalla: el preloader, si lo hay
    const tapan = new Set();
    for (const e of document.querySelectorAll('body *')) {
      const s = getComputedStyle(e);
      if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) continue;
      if (s.backgroundColor === 'rgba(0, 0, 0, 0)') continue;
      const r = e.getBoundingClientRect();
      if (r.width >= innerWidth * 0.95 && r.height >= innerHeight * 0.95) tapan.add(e);
    }
    for (const e of tapan) m.vistas.set(e, [...(m.vistas.get(e) ?? []), t]);
    // Lo que sigue tapando al final es una capa permanente (la referencia tiene una), no el preloader
    m.capa = [...m.vistas].filter(([e]) => !tapan.has(e)).flatMap(([, v]) => v).sort((a, b) => a - b);
    if (t < 9000) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

interface Medida {
  capa: number[];
  barra: number | null;
  load: number | null;
  fuentes: number | null;
}

async function medir(browser: Browser, quien: string, url: string): Promise<string[]> {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(SONDA);
  const L = [`\n== ${quien} ==`];
  for (let i = 0; i < 4; i++) {
    if (i === 0) await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    else await page.reload({ waitUntil: 'load', timeout: 45_000 });
    await sleep(8000);
    const m = await page.evaluate(() => {
      const { capa, barra, load, fuentes } = (window as unknown as { __sv: Medida }).__sv;
      return { capa, barra, load, fuentes };
    });
    const n = (v: number | null | undefined): string => (v === null || v === undefined ? '-' : v.toFixed(0));
    const listo = Math.max(m.load ?? 0, m.fuentes ?? 0);
    L.push(
      `${i === 0 ? 'primera visita' : `recarga ${i}     `}: preloader ${m.capa.length ? `SÍ (${n(m.capa[0])}–${n(m.capa.at(-1))} ms)` : 'no'} · load ${n(m.load)} · fuentes ${n(m.fuentes)} · barra del H1 ${n(m.barra)} ms${m.barra ? ` (${(m.barra - listo).toFixed(0)} tras estar listo)` : ''}`,
    );
  }
  await ctx.close();
  return L;
}

const preview = startPreview(PUERTO);
const guardian = setTimeout(() => {
  preview.stop();
  process.exit(2);
}, 110_000);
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
try {
  // Uno tras otro: se miden tiempos
  const txt = [
    ...(await medir(browser, 'REFERENCIA', 'https://good-fella.com/')),
    ...(await medir(browser, 'NUESTRO', `http://localhost:${PUERTO}/`)),
  ].join('\n');
  console.log(txt);
  writeFileSync('recon/segunda-visita.txt', `${txt}\n`);
} finally {
  await browser.close();
  preview.stop();
  clearTimeout(guardian);
}
process.exit(0);
