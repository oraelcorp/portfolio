// scripts/check-arranque-movil.ts — el arranque del retrato con el comportamiento del iPhone.
// Experimento exp-aktiv, Fase 4b (2026-12-24). Uso: npm run verify -- check-arranque-movil
//
// Por qué existe: en el iPhone de Javier (iOS 27, Chrome = WebKit) el hero salía VACÍO desde la
// Fase 8 y ninguna sonda lo vio. Lo enseñó `?diag` en su teléfono: un <video> fuera del DOM y sin
// `play()` llega a `loadedmetadata` (rs=1) y se para — `loadeddata` no llega nunca, ni `error` —,
// y `init()` esperaba justo `loadeddata` antes de insertar el vídeo. Chrome y el WebKit de
// escritorio sí lo descodifican fuera del DOM, por eso en el emulador funcionaba.
//
// Aquí se SIMULA ese iPhone con un script de arranque (no hace falta un teléfono para fallar):
//   · fuera del DOM, `readyState` no pasa de 1 y se descartan loadeddata/canplay/canplaythrough;
// y encima, por escenario:
//   · iphone          — solo lo anterior: el motor debe arrancar con el VÍDEO;
//   · sin-rvfc        — además sin `requestVideoFrameCallback`: debe llegar al vídeo por el
//                       aviso de respaldo (`playing` + `timeupdate` con currentTime > 0);
//   · bajo-consumo    — `play()` rechazado (NotAllowedError, como el modo de bajo consumo): foto
//                       AL MOMENTO; tras un toque que ya permite reproducir, vuelta al vídeo;
//   · sin-fotogramas  — `play()` resuelve pero no reproduce: foto a los ~3 s; cuando el vídeo
//                       empieza a dar fotogramas, vuelta al vídeo.
// En todos se exige además tinta en el canvas: "arrancó" no vale si el retrato no se ve.
import { chromium, type Browser, type Page } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4213;
const OUT = resolve('screenshots', 'arranque-movil');
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let fallos = 0;
function check(nombre: string, ok: boolean, detalle = ''): void {
  if (!ok) fallos++;
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${nombre}${detalle ? ` — ${detalle}` : ''}`);
}

type Escenario = 'iphone' | 'sin-rvfc' | 'bajo-consumo' | 'sin-fotogramas';

/** Script de arranque: el iPhone simulado. Corre antes que cualquier script de la página. */
function simulador(esc: Escenario): string {
  return `(() => {
    const esc = ${JSON.stringify(esc)};
    window.__gesto = false;
    const P = HTMLMediaElement.prototype;
    // 1. Fuera del DOM no se pasa de los metadatos (lo que mostró ?diag en el iPhone).
    const rs = Object.getOwnPropertyDescriptor(P, 'readyState');
    Object.defineProperty(P, 'readyState', {
      configurable: true,
      get() { const r = rs.get.call(this); return this.isConnected ? r : Math.min(r, 1); },
    });
    const SUPRIMIDOS = new Set(['loadeddata', 'canplay', 'canplaythrough']);
    const add = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (tipo, fn, opts) {
      if (this instanceof HTMLMediaElement && SUPRIMIDOS.has(tipo) && typeof fn === 'function') {
        const el = this;
        const envuelto = function (e) { if (el.isConnected) return fn.call(this, e); };
        return add.call(this, tipo, envuelto, opts);
      }
      return add.call(this, tipo, fn, opts);
    };
    // 2. Variantes por escenario.
    if (esc === 'sin-rvfc') delete HTMLVideoElement.prototype.requestVideoFrameCallback;
    const play = P.play;
    if (esc === 'bajo-consumo') {
      P.play = function () {
        if (window.__gesto) return play.call(this);
        return Promise.reject(new DOMException('simulado: bajo consumo', 'NotAllowedError'));
      };
    }
    if (esc === 'sin-fotogramas') {
      P.play = function () { return window.__gesto ? play.call(this) : Promise.resolve(); };
    }
  })();`;
}

interface Estado {
  ready: string | undefined;
  fuente: string | undefined;
  etapa: string | undefined;
  reveal: string | undefined;
  tinta: number;
}

async function estado(page: Page): Promise<Estado> {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-ascii]');
    if (!c) throw new Error('sin canvas');
    let tinta = -1;
    if (c.width > 0 && c.height > 0) {
      const off = document.createElement('canvas');
      off.width = 120;
      off.height = Math.max(1, Math.round((c.height / c.width) * 120));
      const x = off.getContext('2d');
      if (x) {
        x.drawImage(c, 0, 0, off.width, off.height);
        const d = x.getImageData(0, 0, off.width, off.height).data;
        tinta = 0;
        for (let i = 0; i < d.length; i += 4)
          if (0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0) >= 26) tinta++;
      }
    }
    return {
      ready: c.dataset.glReady,
      fuente: c.dataset.glFuente,
      etapa: c.dataset.glEtapa,
      reveal: c.dataset.glReveal,
      tinta,
    };
  });
}

/** Sondea hasta que se cumple `cond` o vence el tope. Devuelve el estado y los ms desde `t0`. */
async function esperar(
  page: Page,
  cond: (e: Estado) => boolean,
  topeMs: number,
  t0: number,
): Promise<{ e: Estado; ms: number; ok: boolean }> {
  let e = await estado(page);
  while (!cond(e) && Date.now() - t0 < topeMs) {
    await sleep(100);
    e = await estado(page);
  }
  return { e, ms: Date.now() - t0, ok: cond(e) };
}

async function escenario(browser: Browser, url: string, esc: Escenario): Promise<void> {
  console.log(`\n-- ${esc}`);
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  await ctx.addInitScript(simulador(esc));
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  await page.bringToFront();
  const t0 = Date.now();

  const listo = await esperar(page, (e) => e.ready === '1', 15_000, t0);
  check(
    'el motor arranca (no se queda esperando)',
    listo.ok,
    `${listo.ms} ms tras load · etapa "${listo.e.etapa ?? '-'}"`,
  );
  if (!listo.ok) {
    await ctx.close();
    return;
  }

  const esperada = esc === 'iphone' || esc === 'sin-rvfc' ? 'video' : 'foto';
  check(
    `arranca con la fuente "${esperada}"`,
    listo.e.fuente === esperada,
    `fuente ${listo.e.fuente ?? '-'}`,
  );
  if (esc === 'bajo-consumo')
    check(
      'con play() rechazado la foto entra sin esperar el tope de 3 s',
      listo.ms < 2500,
      `${listo.ms} ms tras load`,
    );
  if (esc === 'sin-fotogramas')
    check(
      'sin fotogramas la foto entra al vencer el tope (~3 s)',
      listo.ms >= 2500,
      `${listo.ms} ms tras load`,
    );

  const visto = await esperar(page, (e) => e.reveal === '1.000' && e.tinta > 200, 20_000, t0);
  check('el retrato se ve (onda terminada y con tinta)', visto.ok, `tinta ${visto.e.tinta}`);
  await page.screenshot({ path: join(OUT, `${esc}.png`) });

  if (esc === 'bajo-consumo' || esc === 'sin-fotogramas') {
    await page.evaluate(() => {
      (window as unknown as { __gesto: boolean }).__gesto = true;
    });
    if (esc === 'bajo-consumo') {
      // Un toque de verdad, fuera del canvas (sobre el canvas cambiaría a modo color).
      await page.tap('[data-hero-title]');
    } else {
      // El vídeo empieza a dar fotogramas por su cuenta (p. ej. una red lenta que termina).
      await page.evaluate(() => {
        const gl = (window as unknown as { __asciiGL?: { clip: HTMLVideoElement | null } }).__asciiGL;
        void gl?.clip?.play();
      });
    }
    const t1 = Date.now();
    const vuelta = await esperar(page, (e) => e.fuente === 'video', 6000, t1);
    check(
      'vuelve al vídeo cuando hay fotogramas',
      vuelta.ok,
      `${vuelta.ms} ms · fuente ${vuelta.e.fuente ?? '-'}`,
    );
    await sleep(800);
    const tras = await estado(page);
    check('y el retrato sigue viéndose con el vídeo', tras.tinta > 200, `tinta ${tras.tinta}`);
  }
  await ctx.close();
}

try {
  mkdirSync(OUT, { recursive: true });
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
  console.log('== ARRANQUE DEL RETRATO CON EL iPHONE SIMULADO (390x844 táctil) ==');
  for (const esc of ['iphone', 'sin-rvfc', 'bajo-consumo', 'sin-fotogramas'] as const)
    await escenario(browser, preview.url, esc);
  console.log(`\nCapturas en ${OUT}`);
  console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLO(S)`);
  await browser.close();
  preview.stop();
  process.exit(fallos === 0 ? 0 : 1);
} catch (e) {
  console.error(e);
  process.exit(1);
}
