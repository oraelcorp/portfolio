// scripts/check-diag-fps.ts — ¿dicen la verdad los cuadros por segundo de `?diag`? (exp-aktiv, Fase 4b)
// Es lo que Javier leerá en su iPhone, así que se comprueba contra situaciones conocidas: normal,
// teléfono limitado a la mitad de cadencia (bajo consumo) y retrato lento a propósito. El panel tiene
// que distinguir "el teléfono da 30" de "el retrato va lento". También con `play()` rechazado.

import { chromium } from 'playwright';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4221;
const URL_ = `http://localhost:${PUERTO}/?diag`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
let fallos = 0;
const check = (txt: string, ok: boolean, det = ''): void => {
  if (!ok) fallos++;
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${txt}${det ? ` — ${det}` : ''}`);
};

const preview = startPreview(PUERTO);
const guardian = setTimeout(() => {
  console.error('GUARDIÁN: más de 150 s');
  preview.stop();
  process.exit(2);
}, 150_000);
for (let i = 0; i < 60; i++) {
  if (
    await fetch(URL_).then(
      (r) => r.ok,
      () => false,
    )
  )
    break;
  await sleep(300);
}
const browser = await chromium.launch({ channel: 'chrome' });

interface Lectura {
  retrato: number;
  libre: number;
  lentos: number;
  video: string;
  fuente: string;
  propio: number;
  muestreos: number;
  texto: string;
  errores: string[];
}

async function leer(modo: 'normal' | 'mitad' | 'lento' | 'sinplay'): Promise<Lectura> {
  const ctx = await browser.newContext({
    viewport: { width: 402, height: 690 },
    isMobile: true,
    hasTouch: true,
  });
  const p = await ctx.newPage();
  const errores: string[] = [];
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error' || /webgl/i.test(m.text())) errores.push(m.text());
  });
  await p.addInitScript((m) => {
    const raf = window.requestAnimationFrame.bind(window);
    if (m === 'mitad') window.requestAnimationFrame = (f) => raf(() => raf(f));
    if (m === 'sinplay')
      HTMLMediaElement.prototype.play = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
    // Contador independiente del panel: los cuadros de la página mientras dice MIDIENDO y se ve el canvas
    const w = window as unknown as { __n: number; __t0: number; __t1: number };
    w.__n = 0;
    const cuenta = (t: number): void => {
      const c = document.querySelector<HTMLElement>('[data-ascii]');
      if (c && c.style.display !== 'none' && document.body.innerText.includes('MIDIENDO')) {
        if (!w.__t0) w.__t0 = t;
        else w.__n++;
        w.__t1 = t;
      }
      window.requestAnimationFrame(cuenta);
    };
    window.requestAnimationFrame(cuenta);
  }, modo);
  await p.goto(URL_);
  if (modo === 'lento') {
    await p.waitForFunction(() => '__asciiGL' in window);
    await p.evaluate(() => {
      const g = (window as unknown as { __asciiGL: { draw: () => void } }).__asciiGL;
      const draw = g.draw.bind(g);
      g.draw = () => {
        const t = performance.now();
        while (performance.now() - t < 45);
        draw();
      };
    });
  }
  if (modo === 'mitad') {
    // Cambio de tamaño A MITAD de medición: en el iPhone de Javier dejó los muestreos en −2.8/s
    await p.waitForFunction(() => document.body.innerText.includes('MIDIENDO'), null, { timeout: 30_000 });
    await sleep(6000);
    await p.setViewportSize({ width: 402, height: 640 });
  }
  await p.waitForFunction(() => /RETRATO \d/.test(document.body.innerText), null, {
    timeout: 60_000,
    polling: 300,
  });
  await sleep(800);
  const r = await p.evaluate(() => {
    const texto = document.body.innerText;
    const w = window as unknown as { __n: number; __t0: number; __t1: number };
    const c = document.querySelector<HTMLElement>('[data-ascii]')!;
    return { texto, propio: (w.__n * 1000) / (w.__t1 - w.__t0), oculto: getComputedStyle(c).display };
  });
  // El motor tiene que seguir dibujando después de medir (el canvas se ocultó un momento)
  const viva = await p.evaluate(async () => {
    const g = (window as unknown as { __asciiGL: { cuadros: number } }).__asciiGL;
    const a = g.cuadros;
    await new Promise((ok) => setTimeout(ok, 500));
    return g.cuadros > a;
  });
  if (!viva || r.oculto === 'none') errores.push('el retrato no volvió tras medir');
  if (modo !== 'mitad') await p.screenshot({ path: `screenshots/diag-fps-${modo}.png` });
  await ctx.close();
  const n = (re: RegExp): number => Number(re.exec(r.texto)?.[1] ?? NaN);
  return {
    retrato: n(/FPS +RETRATO ([\d.]+)/),
    libre: n(/SIN RETRATO ([\d.]+)/),
    lentos: n(/lentos ([\d.]+)/),
    video: /video ([\d.-]+)\/s/.exec(r.texto)?.[1] ?? '?',
    fuente: /fuente=(\S+)/.exec(r.texto)?.[1] ?? '?',
    propio: r.propio,
    muestreos: n(/muestreos (-?[\d.]+)/),
    texto: r.texto,
    errores,
  };
}

try {
  const ver = (l: Lectura): string =>
    `retrato ${l.retrato} · sin retrato ${l.libre} · lentos ${l.lentos} % · vídeo ${l.video}/s · muestreos ${l.muestreos}/s · contador propio ${l.propio.toFixed(1)} · ${l.fuente}`;
  const cerca = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= b * tol;
  // Uno a uno los que miden cadencia real; una medición en paralelo robaría cuadros a la otra
  const normal = await leer('normal');
  check(
    'normal: coincide con un contador independiente',
    cerca(normal.retrato, normal.propio, 0.05),
    ver(normal),
  );
  const mitad = await leer('mitad');
  check(
    'teléfono a media cadencia: bajan los dos, no es culpa del retrato',
    cerca(mitad.retrato, normal.libre / 2, 0.15) && cerca(mitad.libre, normal.libre / 2, 0.15),
    ver(mitad),
  );
  check(
    'los muestreos no se rompen con un cambio de tamaño a mitad',
    [normal, mitad].every((l) => l.muestreos > 10 && l.muestreos < 32),
    `${normal.muestreos}/s sin cambio · ${mitad.muestreos}/s con cambio`,
  );
  const [lento, sinplay] = [await leer('lento'), await leer('sinplay')];
  check(
    'retrato lento a propósito (45 ms): baja solo el retrato',
    lento.retrato < 23 && lento.retrato > 10 && cerca(lento.libre, normal.libre, 0.15),
    ver(lento),
  );
  check(
    'play() rechazado: mide con la foto y lo dice',
    sinplay.fuente === 'foto' && sinplay.retrato > 0,
    ver(sinplay),
  );
  const errores = [normal, mitad, lento, sinplay].flatMap((l) => l.errores);
  check(
    'sin errores, sin contextos WebGL perdidos y el retrato vuelve',
    errores.length === 0,
    errores.join(' | '),
  );
} finally {
  await browser.close();
  preview.stop();
  clearTimeout(guardian);
}
console.log(fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
