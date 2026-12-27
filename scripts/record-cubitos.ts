// scripts/record-cubitos.ts — los cubitos del preloader lado a lado, referencia y nuestro, de cerca.
// exp/cubitos. Uso: npm run verify -- record-cubitos → screenshots/cubitos/ (60 fps, real y ralentí ×4).
//
// Se graba con el reloj ×8 y el cero es el primer cuadro en que gira el primer cubo, en los dos sitios.
// La espera con la capa vacía depende de la carga y el reloj lento la encoge: en el vídeo es un cuadro
// fijo de 0.5 s igual para los dos. La de verdad la mide recon-cubitos.
import { chromium, type Browser } from 'playwright';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';
import { comprobarWebm, ladoALadoWebm } from './lib/webm.ts';

const LENTO = 8;
const DESDE = -500;
const HASTA = 2300;
const CUADROS = [-20, 200, 260, 320, 400, 580, 630, 700, 960, 1010, 1080, 1340, 1390, 1500, 2100, 2220];
const OUT = resolve('screenshots', 'cubitos');
const TMP = join(OUT, 'tmp');

interface Cuadro {
  t: number;
  archivo: string;
}

const PRELUDIO = `${RELOJ_LENTO(LENTO)};
(() => { const st = window.setTimeout.bind(window); window.setTimeout = (f, ms, ...a) => st(f, (ms || 0) * ${LENTO}, ...a); })();
(() => {
  window.__c0 = null;
  let tr = null;
  const paso = (t) => {
    tr = tr?.isConnected ? tr : document.querySelector('.preloader__track') ?? [...document.querySelectorAll('body div')].find((e) => /width:70px;height:16px/.test(e.getAttribute('style') ?? ''));
    const m = tr?.firstElementChild && getComputedStyle(tr.firstElementChild).transform.match(/matrix\\(([^)]+)/);
    if (m && Math.abs(+m[1].split(',')[1]) > 0.0005) { window.__c0 = t; return; }
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

async function grabar(url: string, id: string): Promise<Cuadro[]> {
  const dir = join(TMP, id);
  mkdirSync(dir, { recursive: true });
  const b = await chromium.launch({ channel: 'chrome' });
  const p = await b.newPage({ viewport: { width: 320, height: 180 }, deviceScaleFactor: 3 });
  await p.addInitScript(PRELUDIO);
  await p.goto(url, { waitUntil: 'commit' });
  const estado = (): Promise<{ t: number; c0: number | null }> =>
    p.evaluate(() => ({
      t: performance.now(),
      c0: (window as unknown as { __c0: number | null }).__c0,
    }));
  const cs: Cuadro[] = [];
  const limite = Date.now() + 60_000;
  let c0 = 0;
  for (let i = 0; Date.now() < limite; i++) {
    const a = await estado();
    const archivo = join(dir, `${String(i).padStart(5, '0')}.jpg`);
    writeFileSync(archivo, await p.screenshot({ type: 'jpeg', quality: 88, animations: 'allow' }));
    const d = await estado();
    cs.push({ t: (a.t + d.t) / 2, archivo });
    if (d.c0 !== null) {
      c0 = d.c0;
      if (d.t - c0 > HASTA + 30) break;
    }
  }
  await b.close();
  return cs.map((c) => ({ ...c, t: c.t - c0 })).filter((c) => c.t > -25);
}

try {
  rmSync(TMP, { recursive: true, force: true });
  const pv = startPreview(4312);
  await new Promise((r) => setTimeout(r, 1200));
  const [ref, nuestro] = await Promise.all([
    grabar('https://good-fella.com/', 'ref'),
    grabar(pv.url, 'nuestro'),
  ]);
  const cerca = (g: Cuadro[], t: number): Cuadro =>
    g.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a));
  for (const [n, g] of [
    ['referencia', ref],
    ['nuestro', nuestro],
  ] as const) {
    const h = g.slice(1).map((c, i) => c.t - g[i]!.t);
    console.log(
      `${n}: cero a ${g[0]!.t.toFixed(1)} · ${g.length} capturas, una cada ${(h.reduce((a, c) => a + c, 0) / h.length).toFixed(1)} ms de animación (máx ${Math.max(...h).toFixed(1)})`,
    );
  }

  const b: Browser = await chromium.launch({ channel: 'chrome' });
  await Promise.all(
    [1, 4].map(async (ralenti) => {
      const tiempos: number[] = [];
      for (let t = DESDE; t <= HASTA; t += 1000 / (60 * ralenti)) tiempos.push(t);
      const destino = join(OUT, `cubitos-60fps${ralenti > 1 ? `-ralenti-x${ralenti}` : ''}.webm`);
      await ladoALadoWebm(
        b,
        [
          { rotulo: 'REFERENCIA', cuadros: tiempos.map((t) => cerca(ref, t).archivo) },
          { rotulo: 'NUESTRO', cuadros: tiempos.map((t) => cerca(nuestro, t).archivo) },
        ],
        destino,
        360,
      );
      console.log(`${destino}: ${await comprobarWebm(b, destino)}`);
    }),
  );

  const p = await b.newPage({ viewport: { width: 1560, height: 800 } });
  const fig = (g: Cuadro[], t: number): string =>
    `<img src="data:image/jpeg;base64,${readFileSync(cerca(g, t).archivo).toString('base64')}">`;
  await p.setContent(
    `<body style="margin:0;padding:8px;background:#333;color:#ddd;font:12px monospace;display:grid;grid-template-columns:repeat(8,1fr);gap:6px"><style>img{width:100%;display:block;margin-bottom:2px}</style>${CUADROS.map((t) => `<div>${fig(ref, t)}${fig(nuestro, t)}${t} ms</div>`).join('')}</body>`,
  );
  await p.screenshot({ path: join(OUT, 'cuadros.png'), fullPage: true });
  await b.close();
  pv.stop();
  rmSync(TMP, { recursive: true, force: true });
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
