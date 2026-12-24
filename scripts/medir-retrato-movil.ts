// scripts/medir-retrato-movil.ts — ¿cuánto retrato queda debajo del texto en móvil? Experimento
// exp-aktiv, Fase 4b (2026-12-24). Uso: npm run verify -- medir-retrato-movil
//
// Mide las variantes del probador TEMPORAL `?m=` (index.html) a 390x844, 320x640 y 402x690 (el
// iPhone de Javier en Chrome: 402x690 es lo que reporta su `?diag`). Por variante y tamaño:
//   - % de la TINTA del retrato bajo texto o botones (líneas del H1 y del subtítulo con
//     `Range.getClientRects`, que ciñe la línea y no la caja del bloque; botones por su caja),
//     bajo los clientes y bajo "[click for ASCII]" si está visible;
//   - lo mismo solo para la CABEZA (ojos y hocico), con la caja medida aquí mismo (ver abajo);
//   - % de la cabeza fuera de la primera pantalla;
//   - si "[click for ASCII]" sale tras un TOQUE (en táctil el :hover se queda pegado) y si pisa a
//     los clientes.
// Las variantes con `f` fuerzan la FOTO DE RESPALDO (`?m=…,f`): su cabeza se mide con su propio
// perfil, porque no está donde la del vídeo.
// La tinta se lee de CAPTURAS con el texto oculto (`visibility: hidden`, no mueve el layout), no
// con `drawImage` del canvas WebGL: esa lectura devolvió una franja entera a cero a 402 px (sin
// `preserveDrawingBuffer` no está garantizada fuera del frame de dibujo). La captura pasa por el
// compositor. Se promedian FOTOGRAMAS repartidos por el loop del vídeo (el jaguar se mueve).
//
// CAJA DE LA CABEZA: se mide sobre la variante `actual` con el perfil de tinta por filas del
// canvas (en fracción de su alto, que no depende del aspecto mientras el canvas sea más alto que
// el clip; comprobado a los tres tamaños). Arriba: primera fila con tinta. Abajo: la fila donde
// la tinta del tercio izquierdo (bigotes y hocico, que no tiene cuerpo detrás) cae por debajo del
// 5 % de su pico. Se imprime para copiarla al probador.
//
// Mandos: ANCHOS=390x844,320x640 · VARIANTES=actual,a,b,c,a+b,c80,c85,b+c,f,a+b+f,a+b+fhoy ·
// FOTOGRAMAS=8
// Salida: recon/retrato-movil-<ancho>x<alto>.txt|json y screenshots/retrato-movil/ (más una hoja
// por tamaño). Los tres tamaños juntos pasan de los 7 min del guardián: córrelos de uno en uno.
import { chromium, type Page } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4221;
const OUT = 'screenshots/retrato-movil';
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const ANCHOS = (process.env.ANCHOS ?? '390x844,320x640,402x690').split(',').map((s) => {
  const [w, h] = s.split('x').map(Number);
  return { w: w ?? 390, h: h ?? 844 };
});
const CONSULTA: Record<string, string> = {
  actual: '',
  a: '?m=a',
  b: '?m=b',
  c: '?m=c',
  'a+b': '?m=a,b',
  c80: '?m=c&mc=0.80',
  c85: '?m=c&mc=0.85',
  'b+c': '?m=b,c',
  // `f` fuerza la foto de respaldo con el encuadre propuesto (1.4 · 0.3/0); `fhoy` con el de hoy.
  f: '?m=f',
  'a+b+f': '?m=a,b,f',
  'a+b+fhoy': '?m=a,b,f&mf=1,0.5,0.5',
};
const VARIANTES = (process.env.VARIANTES ?? 'actual,a,b,c,a+b,c80,c85,b+c,f,a+b+f,a+b+fhoy').split(',');
if (VARIANTES[0] !== 'actual')
  throw new Error('VARIANTES debe empezar por actual: de ahí sale la caja de la cabeza');
const FOTOGRAMAS = Number(process.env.FOTOGRAMAS ?? 8);
const PASO_MS = 900; // 8 x 0.9 s recorren el loop de 7.63 s

interface Caja {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
interface Cajas {
  canvas: Caja;
  hero: Caja;
  texto: Caja[];
  botones: Caja[];
  clientes: Caja[];
  hint: Caja[];
  vista: Caja;
}
/** Caja de la cabeza en fracciones del canvas. Se rellena con la medida de `actual`. */
interface Cabeza {
  y0: number;
  y1: number;
  x1: number;
}

async function cajas(page: Page): Promise<Cajas> {
  return page.evaluate(() => {
    const c = (r: DOMRect) => ({ x0: r.left, y0: r.top + scrollY, x1: r.right, y1: r.bottom + scrollY });
    const lineas = (sel: string): ReturnType<typeof c>[] => {
      const out: ReturnType<typeof c>[] = [];
      document.querySelectorAll(sel).forEach((el) => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (!n.textContent?.trim()) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const b of r.getClientRects()) if (b.width > 0 && b.height > 0) out.push(c(b));
        }
      });
      return out;
    };
    const de = (sel: string) => [...document.querySelectorAll(sel)].map((e) => c(e.getBoundingClientRect()));
    const hintEl = document.querySelector<HTMLElement>('.hero__hint');
    const hintVisible = hintEl && Number(getComputedStyle(hintEl).opacity) > 0.01;
    const q = (s: string) => c(document.querySelector(s)!.getBoundingClientRect());
    return {
      canvas: q('[data-ascii]'),
      hero: q('.hero'),
      texto: lineas('.hero__title, .hero__sub'),
      botones: de('.hero__actions > *'),
      clientes: de('.hero__clients > *'),
      hint: hintVisible ? de('.hero__hint') : [],
      vista: { x0: 0, y0: 0, x1: innerWidth, y1: innerHeight },
    };
  });
}

interface Cuenta {
  tinta: number;
  bajoTB: number;
  bajoClientes: number;
  bajoHint: number;
  cabeza: number;
  cabezaBajoUI: number;
  cabezaFuera: number;
  perfil: number[][]; // 50 filas x 3 tercios, en fracción del canvas
}

/** Una captura del recorte visible del canvas, con el texto oculto, contada en la página. */
async function contar(page: Page, k: Cajas, cab: Cabeza): Promise<Cuenta> {
  const x0 = Math.max(k.canvas.x0, k.hero.x0, 0);
  const y0 = Math.max(k.canvas.y0, k.hero.y0, 0);
  const x1 = Math.min(k.canvas.x1, k.hero.x1);
  const y1 = Math.min(k.canvas.y1, k.hero.y1);
  const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const png = await page.screenshot({ clip, fullPage: true, scale: 'css' });
  return page.evaluate(
    async ({ b64, clip, k, cab }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const o = document.createElement('canvas');
      o.width = img.naturalWidth;
      o.height = img.naturalHeight;
      const x = o.getContext('2d')!;
      x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, o.width, o.height).data;
      const sx = clip.width / o.width;
      const sy = clip.height / o.height;
      const dentro = (px: number, py: number, cs: typeof k.texto) =>
        cs.some((b) => px >= b.x0 && px < b.x1 && py >= b.y0 && py < b.y1);
      const ui = [...k.texto, ...k.botones, ...k.clientes, ...k.hint];
      const tb = [...k.texto, ...k.botones];
      const cw = k.canvas.x1 - k.canvas.x0;
      const ch = k.canvas.y1 - k.canvas.y0;
      const r: {
        tinta: number;
        bajoTB: number;
        bajoClientes: number;
        bajoHint: number;
        cabeza: number;
        cabezaBajoUI: number;
        cabezaFuera: number;
        perfil: number[][];
      } = {
        tinta: 0,
        bajoTB: 0,
        bajoClientes: 0,
        bajoHint: 0,
        cabeza: 0,
        cabezaBajoUI: 0,
        cabezaFuera: 0,
        perfil: Array.from({ length: 50 }, () => [0, 0, 0]),
      };
      for (let j = 0; j < o.height; j++) {
        for (let i = 0; i < o.width; i++) {
          const n = (j * o.width + i) * 4;
          const l = 0.2126 * (d[n] ?? 0) + 0.7152 * (d[n + 1] ?? 0) + 0.0722 * (d[n + 2] ?? 0);
          if (l < 26) continue;
          const px = clip.x + (i + 0.5) * sx;
          const py = clip.y + (j + 0.5) * sy;
          const fx = (px - k.canvas.x0) / cw;
          const fy = (py - k.canvas.y0) / ch;
          r.tinta++;
          r.perfil[Math.min(49, Math.max(0, Math.floor(fy * 50)))]![Math.min(2, Math.floor(fx * 3))]!++;
          if (dentro(px, py, tb)) r.bajoTB++;
          if (dentro(px, py, k.clientes)) r.bajoClientes++;
          if (dentro(px, py, k.hint)) r.bajoHint++;
          if (fy >= cab.y0 && fy <= cab.y1 && fx <= cab.x1) {
            r.cabeza++;
            if (dentro(px, py, ui)) r.cabezaBajoUI++;
            if (py > k.vista.y1) r.cabezaFuera++;
          }
        }
      }
      return r;
    },
    { b64: png.toString('base64'), clip, k, cab },
  );
}

// El marcador verde del probador también: es tinta para el umbral y contaminaba la caja de la foto.
const OCULTAR = '.hero__text, .hero__clients, .hero__hint, .nav, [data-probador-marca]';
async function ocultarTexto(page: Page, si: boolean): Promise<void> {
  await page.evaluate(
    ({ sel, si }) => {
      document.querySelectorAll<HTMLElement>(sel).forEach((e) => {
        if (si) e.style.setProperty('visibility', 'hidden', 'important');
        else e.style.removeProperty('visibility');
      });
    },
    { sel: OCULTAR, si },
  );
}

/** Caja de la cabeza a partir del perfil por filas (ver cabecera). */
function cabezaDe(perfil: number[][]): Cabeza {
  const filas = perfil.map((f) => f.reduce((a, b) => a + b, 0));
  const total = filas.reduce((a, b) => a + b, 0);
  const y0i = filas.findIndex((v) => v > total * 0.002);
  const izq = perfil.map((f) => f[0] ?? 0);
  const pico = Math.max(...izq);
  const picoI = izq.indexOf(pico);
  let y1i = picoI;
  while (y1i < 49 && (izq[y1i + 1] ?? 0) >= pico * 0.05) y1i++;
  return { y0: y0i / 50, y1: (y1i + 1) / 50, x1: 1 };
}

const pct = (a: number, b: number): string => (b > 0 ? `${((100 * a) / b).toFixed(1)} %` : '—');

try {
  mkdirSync(OUT, { recursive: true });
  mkdirSync('recon', { recursive: true });
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }

  const lineas: string[] = [];
  const say = (s = ''): void => {
    console.log(s);
    lineas.push(s);
  };
  const json: Record<string, unknown> = {};
  // Provisional hasta medir `actual` en cada tamaño: el perfil decide la caja de verdad.
  let cab: Cabeza = { y0: 0.4, y1: 0.7, x1: 1 };

  for (const { w, h } of ANCHOS) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    say(`\n== ${w}x${h} ==`);
    for (const v of VARIANTES) {
      const consulta = CONSULTA[v];
      if (consulta === undefined) throw new Error(`variante desconocida: ${v}`);
      await page.goto(preview.url + consulta, { waitUntil: 'load', timeout: 60_000 });
      await page.bringToFront();
      await page.waitForFunction(
        () => document.querySelector<HTMLElement>('[data-ascii]')?.dataset.glReveal === '1.000',
        null,
        { timeout: 30_000 },
      );
      await sleep(1500); // entrada del texto y de los clientes
      if (v.includes('f')) {
        await page.waitForFunction(() => document.documentElement.dataset.probadorFoto === '1', null, {
          timeout: 15_000,
        });
        await sleep(800);
      }
      const probador = await page.evaluate(() => document.documentElement.dataset.probador ?? '');
      if (consulta && !probador) throw new Error(`?m= no llegó al probador en ${v}`);
      // Arriba del todo: en una corrida la captura de `a` salió desplazada una pantalla (sin
      // efecto en los números, que van en coordenadas de página, pero sí en la imagen).
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(300);
      const sy = await page.evaluate(() => scrollY);
      if (sy !== 0) throw new Error(`${v}: la página sigue desplazada (scrollY ${sy})`);
      const k = await cajas(page);
      await page.screenshot({ path: `${OUT}/${w}/${VARIANTES.indexOf(v)}-${v}.png` });
      // Con `b` los clientes quedan bajo la primera pantalla: se fotografía el hero entero y el
      // arranque de la sección siguiente, para ver la franja de clientes y dónde se corta el cuerpo.
      if (v.includes('b')) {
        mkdirSync(`${OUT}/hero-completo`, { recursive: true });
        await page.screenshot({
          path: `${OUT}/hero-completo/${w}-${v}.png`,
          fullPage: true,
          clip: { x: 0, y: 0, width: w, height: k.hero.y1 + 80 },
        });
      }

      await ocultarTexto(page, true);
      const sum: Cuenta = {
        tinta: 0,
        bajoTB: 0,
        bajoClientes: 0,
        bajoHint: 0,
        cabeza: 0,
        cabezaBajoUI: 0,
        cabezaFuera: 0,
        perfil: Array.from({ length: 50 }, () => [0, 0, 0]),
      };
      // La caja de la cabeza sale de `actual`, que se mide primero; las demás la heredan.
      const cuentas: Cuenta[] = [];
      for (let f = 0; f < FOTOGRAMAS; f++) {
        cuentas.push(await contar(page, k, cab));
        await sleep(PASO_MS);
      }
      await ocultarTexto(page, false);
      for (const c of cuentas) {
        c.perfil.forEach((fila, j) => fila.forEach((n, i) => (sum.perfil[j]![i]! += n)));
      }
      // La foto tiene su propia cabeza: su caja sale de su propio perfil (el perfil va en
      // fracciones del canvas, así que no depende de dónde esté colocado). La del vídeo se
      // restaura para las variantes siguientes.
      const cabVideo = cab;
      if (v === 'actual' || v.includes('f')) {
        cab = cabezaDe(sum.perfil);
        say(
          `caja de la cabeza (fracción del canvas): y ${cab.y0.toFixed(2)}–${cab.y1.toFixed(2)} · ` +
            `perfil por tercios (izq/centro/der) cada 0.02:`,
        );
        sum.perfil.forEach((f, j) => {
          if (f.some((n) => n > 0))
            say(`   ${(j / 50).toFixed(2)} ${f.map((n) => String(n).padStart(6)).join('')}`);
        });
        // Con la caja ya medida, se recuentan los fotogramas de `actual`: el perfil no depende
        // de ella, solo los contadores de cabeza.
        cuentas.length = 0;
        await ocultarTexto(page, true);
        for (let f = 0; f < FOTOGRAMAS; f++) {
          cuentas.push(await contar(page, k, cab));
          await sleep(PASO_MS);
        }
        await ocultarTexto(page, false);
      }
      for (const c of cuentas) {
        sum.tinta += c.tinta;
        sum.bajoTB += c.bajoTB;
        sum.bajoClientes += c.bajoClientes;
        sum.bajoHint += c.bajoHint;
        sum.cabeza += c.cabeza;
        sum.cabezaBajoUI += c.cabezaBajoUI;
        sum.cabezaFuera += c.cabezaFuera;
      }
      // "[click for ASCII]" tras un TOQUE: en táctil el :hover se queda pegado (reproducido en la
      // emulación de Chrome). Se toca el centro del canvas visible y se mira si el hint sale y si
      // pisa a los clientes.
      // El punto se busca donde lo que queda encima es el canvas (con texto encima el toque no
      // llega al retrato y el :hover no se activa).
      const punto = await page.evaluate(() => {
        const c = document.querySelector('[data-ascii]')!;
        for (let y = innerHeight - 30; y > 0; y -= 20)
          for (let x = innerWidth * 0.7; x > 10; x -= 20)
            if (document.elementFromPoint(x, y) === c) return { x, y };
        return null;
      });
      if (!punto) throw new Error(`${v}: no hay punto del canvas sin nada encima para tocarlo`);
      const { x: cx, y: cy } = punto;
      await page.touchscreen.tap(cx, cy);
      await sleep(1200);
      const hint = await page.evaluate(() => {
        const e = document.querySelector<HTMLElement>('.hero__hint')!;
        const b = e.getBoundingClientRect();
        const visible = Number(getComputedStyle(e).opacity) > 0.01;
        const choca = [...document.querySelectorAll('.hero__clients > *')].some((c) => {
          const r = c.getBoundingClientRect();
          return r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
        });
        const hover = document.querySelector('.hero__visual')!.matches(':hover');
        return { visible, choca: visible && choca, hover };
      });
      const cabUsada = cab;
      if (v.includes('f')) cab = cabVideo;
      const peorTB = Math.max(...cuentas.map((c) => (c.tinta ? c.bajoTB / c.tinta : 0)));
      const peorCab = Math.max(...cuentas.map((c) => (c.cabeza ? c.cabezaBajoUI / c.cabeza : 0)));
      say(
        `${v.padEnd(7)} tinta bajo texto/botones ${pct(sum.bajoTB, sum.tinta).padStart(7)} (peor fotograma ${(100 * peorTB).toFixed(1)} %)` +
          ` · bajo clientes ${pct(sum.bajoClientes, sum.tinta).padStart(7)}` +
          ` · hint tras un toque en (${Math.round(cx)},${Math.round(cy)}): ${hint.visible ? (hint.choca ? 'VISIBLE y CHOCA con los clientes' : 'visible') : 'oculto'}${hint.hover ? '' : ' (sin :hover)'}` +
          ` · CABEZA bajo texto/botones/clientes ${pct(sum.cabezaBajoUI, sum.cabeza).padStart(7)} (peor ${(100 * peorCab).toFixed(1)} %)` +
          ` · cabeza fuera de la 1.ª pantalla ${pct(sum.cabezaFuera, sum.cabeza)}` +
          (v === 'actual' || v.includes('f')
            ? ` · caja ${cabUsada.y0.toFixed(2)}–${cabUsada.y1.toFixed(2)}`
            : '') +
          ` · canvas ${Math.round(k.canvas.x1 - k.canvas.x0)}x${Math.round(k.canvas.y1 - k.canvas.y0)} en y=${Math.round(k.canvas.y0)} · hero ${Math.round(k.hero.y1)} px`,
      );
      json[`${w}x${h}:${v}`] = {
        ...sum,
        perfil: undefined,
        peorTB,
        peorCab,
        cajas: k,
        cabeza: cabUsada,
        hint,
      };
    }
    await ctx.close();
    // Un archivo por tamaño: las tres medidas juntas pasan de los 7 min del guardián de
    // `startPreview`, así que se corren por separado (ANCHOS=402x690) sin pisarse.
    const propias = lineas.splice(0);
    writeFileSync(`recon/retrato-movil-${w}x${h}.txt`, propias.join('\n') + '\n');
    writeFileSync(`recon/retrato-movil-${w}x${h}.json`, JSON.stringify(json, null, 2));
    for (const clave of Object.keys(json)) delete json[clave];
    execFileSync(process.execPath, ['scripts/contact-sheet.ts', `${OUT}/${w}`, `${OUT}/hoja-${w}.png`, '8'], {
      stdio: 'ignore',
    });
  }

  await browser.close();
  preview.stop();
  process.exit(0);
} catch (e) {
  console.error(e);
  process.exit(1);
}
