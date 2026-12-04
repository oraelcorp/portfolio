// scripts/record-hero.ts — la entrada completa del hero, referencia y nuestro, grabada lado a lado.
// Experimento exp-aktiv, Fase 3. Uso: npm run verify -- record-hero
//
// Igual que `record-barrido.ts` (reloj ×6, cada captura marcada con TIEMPO DE ANIMACIÓN y el cero
// en el arranque de la barra de acento de la línea 0 del H1), pero el encuadre es la columna de
// texto entera —H1, subtítulo, botones y clientes— y la ventana empieza ANTES del cero, para que
// se vea la salida del preloader y el hueco hasta la barra. Además del reloj de JS se frena el de
// CSS (`Animation.setPlaybackRate`), por si la referencia anima algo por CSS.
import { chromium, type Browser } from 'playwright';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4296;
const LENTO = 6;
const OUT = resolve('screenshots', 'hero-entrada');
const TMP = join(OUT, 'tmp');
/** Ventana grabada, en ms de animación respecto al arranque del acento del H1. */
const DESDE = -700;
const HASTA = 1500;
const CUADROS = [-0.4, -0.1, 0.1, 0.25, 0.4, 0.6, 0.8, 1.0, 1.4];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Sitio {
  id: string;
  url: string;
  /** Acento de la línea 0 del H1. */
  acento: string;
  /** Elementos cuya unión forma el encuadre. */
  caja: string[];
}

interface Grabacion {
  frames: Array<{ t: number; archivo: string }>;
  t0: number;
}

const MARCADOR = (sel: string, hasta: number): string => `(() => {
  window.__t0 = null; window.__fin = false;
  const esc = (el) => { const m = getComputedStyle(el).transform; return m === 'none' ? 1 : parseFloat(m.slice(7).split(',')[0]); };
  const paso = () => {
    const a = document.querySelector(${JSON.stringify(sel)});
    const t = performance.now();
    if (window.__t0 === null && a && esc(a) > 0.01) window.__t0 = t;
    if (window.__t0 !== null && t - window.__t0 > ${hasta}) { window.__fin = true; return; }
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

async function grabar(browser: Browser, s: Sitio): Promise<Grabacion> {
  const dir = join(TMP, s.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / LENTO });
  await page.addInitScript(RELOJ_LENTO(LENTO));
  await page.addInitScript(MARCADOR(s.acento, HASTA + 100));
  await page.goto(s.url, { waitUntil: 'commit', timeout: 90_000 });
  await page.bringToFront();
  await page.waitForSelector(s.caja[0]!, { state: 'attached', timeout: 120_000 });
  // El encuadre se mide tras el split del subtítulo (puede cambiar la altura): se espera un poco.
  await sleep(1500);
  const caja = await page.evaluate((sels) => {
    const rs = sels
      .map((q) => document.querySelector(q)?.getBoundingClientRect())
      .filter(Boolean) as DOMRect[];
    const x0 = Math.min(...rs.map((r) => r.left)) - 40;
    const y0 = Math.min(...rs.map((r) => r.top)) - 40;
    const x1 = Math.max(...rs.map((r) => r.right)) + 40;
    const y1 = Math.max(...rs.map((r) => r.bottom)) + 40;
    return {
      x: Math.max(0, x0),
      y: Math.max(0, y0),
      width: Math.min(innerWidth, x1) - Math.max(0, x0),
      height: Math.min(innerHeight, y1) - Math.max(0, y0),
    };
  }, s.caja);
  caja.width = Math.floor(caja.width / 2) * 2;
  caja.height = Math.floor(caja.height / 2) * 2;

  const frames: Array<{ t: number; archivo: string }> = [];
  const limite = Date.now() + 300_000;
  for (let i = 0; Date.now() < limite; i++) {
    const tA = await page.evaluate(() => performance.now());
    const archivo = join(dir, `f${String(i).padStart(5, '0')}.jpg`);
    writeFileSync(
      archivo,
      await page.screenshot({ clip: caja, type: 'jpeg', quality: 85, animations: 'allow' }),
    );
    const tB = await page.evaluate(() => performance.now());
    frames.push({ t: (tA + tB) / 2, archivo });
    if (await page.evaluate(() => (window as unknown as { __fin: boolean }).__fin)) break;
  }
  const t0 = (await page.evaluate(() => (window as unknown as { __t0: number }).__t0)) as number;
  await ctx.close();
  const utiles = frames.filter((f) => f.t >= t0 + DESDE - 50 && f.t <= t0 + HASTA + 50);
  for (const f of frames) if (!utiles.includes(f)) rmSync(f.archivo, { force: true });
  return { frames: utiles, t0 };
}

function ff(args: string[]): void {
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

/** Secuencia a cadencia fija en tiempo de animación (fotograma más cercano) → mp4. */
function secuencia(g: Grabacion, id: string, fps: number, ralenti: number, alto: number): string {
  const dir = join(TMP, `seq-${id}-${ralenti}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const paso = 1000 / (fps * ralenti);
  let k = 0;
  for (let t = DESDE; t <= HASTA; t += paso, k++) {
    const f = g.frames.reduce((a, b) => (Math.abs(b.t - g.t0 - t) < Math.abs(a.t - g.t0 - t) ? b : a));
    copyFileSync(f.archivo, join(dir, `s${String(k).padStart(5, '0')}.jpg`));
  }
  const mp4 = join(TMP, `${id}-x${ralenti}.mp4`);
  ff([
    '-framerate',
    String(fps),
    '-i',
    join(dir, 's%05d.jpg'),
    '-vf',
    `scale=-2:${alto}:flags=lanczos,pad=ceil(iw/2)*2:ceil(ih/2)*2`,
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    mp4,
  ]);
  return mp4;
}

function ladoALado(a: string, b: string, destino: string): void {
  const F = 'C\\:/Windows/Fonts/consola.ttf';
  ff([
    '-i',
    a,
    '-i',
    b,
    '-filter_complex',
    `[0:v]pad=iw:ih+34:0:34:black,drawtext=fontfile='${F}':text='REFERENCIA':x=10:y=8:fontsize=20:fontcolor=white[a];` +
      `[1:v]pad=iw:ih+34:0:34:black,drawtext=fontfile='${F}':text='NUESTRO':x=10:y=8:fontsize=20:fontcolor=white[b];[a][b]hstack=inputs=2[o]`,
    '-map',
    '[o]',
    '-c:v',
    'libx264',
    '-crf',
    '18',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    destino,
  ]);
}

try {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  const g: Record<string, Grabacion> = {};
  g.ref = await grabar(browser, {
    id: 'ref',
    url: REF,
    acento: 'h1 [data-line="0"] [data-brand-rect]',
    caja: [
      '[data-page-builder-section="heroSection"] h1',
      '[data-page-builder-section="heroSection"] h1 + p',
      '[data-page-builder-section="heroSection"] h1 + p + div',
      '[data-page-builder-section="heroSection"] div:has(> h1) + div',
    ],
  });
  say(`  ref: ${g.ref.frames.length} capturas en ${(HASTA - DESDE) / 1000} s de animación`);

  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  g.nuestro = await grabar(browser, {
    id: 'nuestro',
    url: preview.url,
    acento: '[data-hero-title] [data-line="0"] .barwipe__b--acento',
    caja: ['[data-hero-title]', '[data-hero-sub]', '[data-hero-actions]', '[data-hero-clients]'],
  });
  say(`  nuestro: ${g.nuestro.frames.length} capturas`);

  // ---------------------------------------------------------------- cuadros sueltos
  const cerca = (gr: Grabacion, s: number): { t: number; archivo: string } =>
    gr.frames.reduce((a, b) => (Math.abs(b.t - gr.t0 - s * 1000) < Math.abs(a.t - gr.t0 - s * 1000) ? b : a));
  const filas: string[] = [];
  for (const s of CUADROS) {
    const celdas = ['ref', 'nuestro'].map((id) => {
      const f = cerca(g[id]!, s);
      return `<figure><img src="data:image/jpeg;base64,${readFileSync(f.archivo).toString('base64')}"><figcaption>${id === 'ref' ? 'REFERENCIA' : 'NUESTRO'} · ${s >= 0 ? '+' : ''}${s.toFixed(2)} s respecto a la barra (cuadro a ${((f.t - g[id]!.t0) / 1000).toFixed(3)})</figcaption></figure>`;
    });
    filas.push(...celdas);
  }
  {
    const p = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await p.setContent(
      `<body style="margin:0;padding:8px;background:#222;color:#ccc;font:13px monospace;display:grid;grid-template-columns:1fr 1fr;gap:8px">
       <style>img{width:100%;display:block}figure{margin:0}</style>${filas.join('')}</body>`,
    );
    await p.screenshot({ path: join(OUT, 'cuadros.png'), fullPage: true });
    await p.close();
  }

  // ---------------------------------------------------------------- vídeos a 60 fps
  for (const ralenti of [1, 4]) {
    const a = secuencia(g.ref, 'ref', 60, ralenti, 420);
    const b = secuencia(g.nuestro, 'nuestro', 60, ralenti, 420);
    ladoALado(a, b, join(OUT, ralenti === 1 ? 'hero-60fps.mp4' : 'hero-60fps-ralenti-x4.mp4'));
  }

  // ---------------------------------------------------------------- reduced-motion
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto(preview.url, { waitUntil: 'load' });
    await p.bringToFront();
    await sleep(4000);
    const rm = await p.evaluate(() => {
      const vis = (q: string): string =>
        [...document.querySelectorAll<HTMLElement>(q)]
          .map((e) => {
            const cs = getComputedStyle(e);
            const m = new DOMMatrix(cs.transform === 'none' ? undefined : cs.transform);
            return `${cs.visibility}/${cs.opacity}/y${m.m42.toFixed(0)}`;
          })
          .join(',');
      return {
        sub: vis('[data-hero-sub]'),
        lineasSub: vis('[data-hero-sub] .split-line'),
        botones: vis('[data-hero-actions]'),
        clientes: vis('[data-hero-clients] > *'),
      };
    });
    await p.locator('[data-section="hero"]').screenshot({ path: join(OUT, 'reduced-motion.png') });
    say(`   reduced-motion (nuestro, visibilidad/opacidad/y): ${JSON.stringify(rm)}`);
    await ctx.close();
  }

  preview.stop();
  rmSync(TMP, { recursive: true, force: true });
  writeFileSync(join(OUT, 'hero-entrada.txt'), L.join('\n'), 'utf8');
  say(`Salida en ${OUT}: cuadros.png, hero-60fps.mp4, hero-60fps-ralenti-x4.mp4, reduced-motion.png`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
