// scripts/record-preloader-salida.ts — la salida del preloader lado a lado, referencia y nuestro.
// Experimento exp-preloader-pill, Fase 1. Uso: npm run verify -- record-preloader-salida
//
// Pantalla completa a 1440×900 y a 390×844 (móvil táctil emulado), con el reloj ×8 y cada captura
// marcada con TIEMPO DE ANIMACIÓN; el cero es el primer cuadro con el corte puesto. Aquí se frenan
// también los `setTimeout`: la referencia retira su capa y lanza el H1 con dos de ellos (200 y
// 250 ms), y sin frenarlos la grabación la cortaría antes de tiempo (ver recon-preloader-salida).
// Además comprueba reduced-motion (ningún corte, solo fundido) y la cadencia real de la salida.
import { chromium, type Browser } from 'playwright';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';
import { comprobarWebm, ladoALadoWebm } from './lib/webm.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4298;
const LENTO = 8;
const OUT = resolve('screenshots', 'preloader-salida');
const TMP = join(OUT, 'tmp');
/** Ventana en ms de animación desde el arranque del corte: llega hasta la barra del H1. */
const DESDE = -60;
const HASTA = 1700;
const CUADROS = [250, 400, 480, 530, 580, 650, 750, 850, 900];
const VISTAS = [
  { id: '1440', w: 1440, h: 900, alto: 450 },
  { id: '390', w: 390, h: 844, alto: 640 },
];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

type Vista = (typeof VISTAS)[number];
interface Grabacion {
  frames: Array<{ t: number; archivo: string }>;
  fuera: number;
}

const PRELUDIO = `${RELOJ_LENTO(LENTO)};
(() => { const st = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) * ${LENTO}, ...a); })();
(() => {
  window.__c0 = null; window.__fuera = null;
  const paso = () => {
    const t = performance.now();
    const el = document.querySelector('[data-preloader]') || [...document.querySelectorAll('body > div, body > * > div')].find((e) => { const c = getComputedStyle(e); return c.position === 'fixed' && +c.zIndex >= 1000 && /loading/i.test(e.textContent || ''); });
    if (window.__c0 === null && el && getComputedStyle(el).clipPath.startsWith('polygon(0% 100%')) window.__c0 = t;
    if (window.__c0 !== null && window.__fuera === null && !el) window.__fuera = t;
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

async function grabar(browser: Browser, url: string, id: string, v: Vista): Promise<Grabacion> {
  const dir = join(TMP, `${id}-${v.id}`);
  mkdirSync(dir, { recursive: true });
  const movil = v.w < 600;
  const ctx = await browser.newContext({
    viewport: { width: v.w, height: v.h },
    isMobile: movil,
    hasTouch: movil,
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Animation.enable');
  await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / LENTO });
  await page.addInitScript(PRELUDIO);
  await page.goto(url, { waitUntil: 'commit', timeout: 60_000 });
  const estado = (): Promise<{ t: number; c0: number | null }> =>
    page.evaluate(() => ({
      t: performance.now(),
      c0: (window as unknown as { __c0: number | null }).__c0,
    }));
  const frames: Grabacion['frames'] = [];
  const limite = Date.now() + 120_000;
  let c0 = 0;
  for (let i = 0; Date.now() < limite; i++) {
    const a = await estado();
    const archivo = join(dir, `f${String(i).padStart(5, '0')}.jpg`);
    writeFileSync(archivo, await page.screenshot({ type: 'jpeg', quality: 80, animations: 'allow' }));
    const b = await estado();
    frames.push({ t: (a.t + b.t) / 2, archivo });
    if (b.c0 !== null) {
      c0 = b.c0;
      if (b.t - c0 > HASTA + 40) break;
    }
  }
  const fuera = await page.evaluate(() => (window as unknown as { __fuera: number }).__fuera);
  await ctx.close();
  return { frames: frames.map((f) => ({ ...f, t: f.t - c0 })).filter((f) => f.t > -200), fuera: fuera - c0 };
}

const cerca = (g: Grabacion, t: number): { t: number; archivo: string } =>
  g.frames.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));

async function montar(
  browser: Browser,
  g: Record<string, Grabacion>,
  v: Vista,
  ralenti: number,
): Promise<void> {
  const cuadros = (id: string): string[] => {
    const out: string[] = [];
    for (let t = DESDE; t <= HASTA; t += 1000 / (60 * ralenti)) out.push(cerca(g[id]!, t).archivo);
    return out;
  };
  const nombre = `salida-${v.id}-60fps${ralenti > 1 ? `-ralenti-x${ralenti}` : ''}.webm`;
  await ladoALadoWebm(
    browser,
    [
      { rotulo: 'REFERENCIA', cuadros: cuadros('ref') },
      { rotulo: 'NUESTRO', cuadros: cuadros('nuestro') },
    ],
    join(OUT, nombre),
    v.alto,
  );
  say(`   ${nombre}: ${await comprobarWebm(browser, join(OUT, nombre))}`);
}

/** reduced-motion: ni un solo cuadro con corte, solo el fundido, y el hero a la vista. */
async function reducido(browser: Browser, url: string): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const p = await ctx.newPage();
  await p.addInitScript(`(() => {
    const d = (window.__r = { cortes: 0, ops: [], n: 0, fuera: false });
    const paso = () => {
      const el = document.querySelector('[data-preloader]');
      if (el) { const c = getComputedStyle(el); d.n++; if (c.clipPath !== 'none' || c.transform !== 'none') d.cortes++; d.ops.push(+c.opacity); }
      else if (d.n) { d.fuera = true; return; }
      requestAnimationFrame(paso);
    };
    requestAnimationFrame(paso);
  })()`);
  await p.goto(url);
  await p.waitForFunction(() => (window as unknown as { __r: { fuera: boolean } }).__r.fuera, null, {
    timeout: 15_000,
  });
  const r = await p.evaluate(
    () => (window as unknown as { __r: { cortes: number; ops: number[]; n: number } }).__r,
  );
  const medios = r.ops.filter((o) => o > 0.05 && o < 0.95).length;
  const ok = r.cortes === 0 && medios > 3;
  say(
    `   reduced-motion: ${r.cortes} cuadros con corte de ${r.n}, ${medios} a medio fundido → ${ok ? 'OK' : 'FALLO'}`,
  );
  if (!ok) process.exitCode = 1;
  await p.screenshot({ path: join(OUT, 'reduced-motion.png') });
  await ctx.close();
}

/** Cadencia real de la salida, sin frenar nada, con la CPU del móvil a un cuarto. */
async function cadencia(browser: Browser, url: string): Promise<void> {
  for (const [w, h, cpu] of [
    [1440, 900, 1],
    [390, 844, 4],
  ] as const) {
    const ctx = await browser.newContext({
      viewport: { width: w, height: h },
      deviceScaleFactor: w < 600 ? 3 : 1,
    });
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    await p.addInitScript(`(() => {
      const d = (window.__f = { ts: [], fin: false }); let visto = false;
      const paso = (t) => {
        const el = document.querySelector('[data-preloader]');
        if (el && el.style.clipPath) { visto = true; d.ts.push(t); }
        if (visto && !el) { d.fin = true; return; }
        requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    })()`);
    await p.goto(url);
    await p.bringToFront();
    await p.waitForFunction(() => (window as unknown as { __f: { fin: boolean } }).__f.fin, null, {
      timeout: 30_000,
    });
    const ts = await p.evaluate(() => (window as unknown as { __f: { ts: number[] } }).__f.ts);
    const d = ts.slice(1).map((t, i) => t - ts[i]!);
    const media = 1000 / ((ts[ts.length - 1]! - ts[0]!) / d.length);
    say(
      `   cadencia ${w}×${h} CPU÷${cpu}: ${media.toFixed(0)} fps de media · cuadro más largo ${Math.max(...d).toFixed(1)} ms · cuadros > 25 ms: ${d.filter((x) => x > 25).length} de ${d.length}`,
    );
    await ctx.close();
  }
}

try {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  const preview = startPreview(PUERTO);
  await sleep(1500);
  const lanzar = (): Promise<Browser> =>
    chromium.launch({ channel: 'chrome', headless: false }).catch(() => chromium.launch({ headless: false }));

  // La cadencia se mide sola, ANTES de que las grabaciones ocupen la máquina.
  const b0 = await lanzar();
  await cadencia(b0, preview.url);
  await reducido(b0, preview.url);
  void b0.close();

  // Las grabaciones sí van a la vez: con el reloj ×8 y cada captura fechada desde la página, ir
  // más despacio solo cuesta densidad de cuadros, que se reporta.
  const g: Record<string, Record<string, Grabacion>> = {};
  await Promise.all(
    (['ref', 'nuestro'] as const).map(async (id) => {
      const b = await lanzar();
      for (const v of VISTAS) (g[v.id] ??= {})[id] = await grabar(b, id === 'ref' ? REF : preview.url, id, v);
      void b.close();
    }),
  );
  for (const v of VISTAS)
    for (const id of ['ref', 'nuestro']) {
      const x = g[v.id]![id]!;
      const d = x.frames.slice(1).map((f, i) => f.t - x.frames[i]!.t);
      say(
        `   ${v.id} ${id.padEnd(8)} ${x.frames.length} capturas (una cada ${(d.reduce((a, b) => a + b, 0) / d.length).toFixed(1)} ms de animación, máx ${Math.max(...d).toFixed(1)}) · capa fuera a ${x.fuera.toFixed(0)} ms`,
      );
    }
  const b = await chromium.launch({ channel: 'chrome' });
  for (const v of VISTAS) await Promise.all([1, 4].map((r) => montar(b, g[v.id]!, v, r)));

  for (const v of VISTAS) {
    const p = await b.newPage({ viewport: { width: v.w > 600 ? 1500 : 1620, height: 800 } });
    const fig = (id: string, t: number): string => {
      const f = cerca(g[v.id]![id]!, t);
      return `<figure><img src="data:image/jpeg;base64,${readFileSync(f.archivo).toString('base64')}"><figcaption>${id === 'ref' ? 'REF' : 'NUESTRO'} ${t} (${f.t.toFixed(0)}) ms</figcaption></figure>`;
    };
    const filas = ['ref', 'nuestro'].map((id) => CUADROS.map((t) => fig(id, t)).join('')).join('');
    const cuerpo = v.w > 600 ? CUADROS.map((t) => fig('ref', t) + fig('nuestro', t)).join('') : filas;
    await p.setContent(
      `<body style="margin:0;padding:8px;background:#333;color:#ddd;font:12px monospace;display:grid;grid-template-columns:repeat(${v.w > 600 ? 6 : CUADROS.length},1fr);gap:6px"><style>img{width:100%;display:block}figure{margin:0}</style>${cuerpo}</body>`,
    );
    await p.screenshot({ path: join(OUT, `cuadros-${v.id}.png`), fullPage: true });
    await p.close();
  }
  void b.close();
  preview.stop();
  rmSync(TMP, { recursive: true, force: true });
  writeFileSync(join(OUT, 'preloader-salida.txt'), L.join('\n'), 'utf8');
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
