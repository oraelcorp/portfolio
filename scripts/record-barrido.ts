// scripts/record-barrido.ts — el barrido del H1, referencia y nuestro, medido y grabado lado a lado.
// Experimento exp-aktiv, Fase 2. Uso: npm run verify -- record-barrido
//
// Las dos páginas corren con el reloj ×6 (`RELOJ_LENTO`, que ya frena a GSAP) y cada captura se
// marca con el `performance.now()` escalado de su página, o sea con TIEMPO DE ANIMACIÓN. El cero
// es el instante en que la barra de acento de la línea 0 pasa de 0.01 de escala, leído por un
// muestreador rAF dentro de la página. Así se alinean las dos grabaciones por lo que pasa, no por
// el reloj de pared (lección de `alinear-onda.ts`).
import { chromium, type Browser } from 'playwright';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4289;
const LENTO = 6;
const OUT = resolve('screenshots', 'barrido');
const TMP = join(OUT, 'tmp');
const CUADROS = [0.15, 0.3, 0.5, 0.7, 0.9];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Sitio {
  id: string;
  url: string;
  titulo: string;
  linea: string;
  acento: string;
  fondo: string;
  texto: string;
}

interface Muestra {
  t: number;
  l: Array<{ b: number; f: number; o: number } | null>;
}

interface Grabacion {
  frames: Array<{ t: number; archivo: string }>;
  muestras: Muestra[];
  t0: number;
  geo: Record<string, unknown>;
}

/** Muestreador rAF de las dos líneas; marca __t0 (arranque del acento 0) y __fin. */
const MUESTREADOR = (s: Sitio): string => `(() => {
  const S = ${JSON.stringify(s)};
  const w = window;
  w.__m = []; w.__t0 = null; w.__fin = false;
  let vista = false;
  const esc = (el) => {
    if (!el) return -1;
    const m = getComputedStyle(el).transform;
    return m === 'none' ? 1 : parseFloat(m.slice(7).split(',')[0]);
  };
  const paso = () => {
    const l = [0, 1].map((i) => {
      const e = document.querySelector(S.linea.replace('#', i));
      if (!e) return null;
      const tx = e.querySelector(S.texto);
      return { b: esc(e.querySelector(S.acento)), f: esc(e.querySelector(S.fondo)), o: tx ? parseFloat(getComputedStyle(tx).opacity) : -1 };
    });
    const t = performance.now();
    w.__m.push({ t, l });
    if (w.__t0 === null && l[0] && l[0].b > 0.01) w.__t0 = t;
    if (l[1] && l[1].b > 0.9) vista = true;
    if (vista && l[1] && l[1].b < 0.002 && l[1].o > 0.99) { setTimeout(() => (w.__fin = true), 400); return; }
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

async function grabar(browser: Browser, s: Sitio): Promise<Grabacion> {
  const dir = join(TMP, s.id);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(RELOJ_LENTO(LENTO));
  await ctx.addInitScript(MUESTREADOR(s));
  const page = await ctx.newPage();
  await page.goto(s.url, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  // Con el reloj lento la referencia monta el H1 después de `load`: se espera a su línea 0.
  await page.waitForSelector(s.linea.replace('#', '0'), { state: 'attached', timeout: 120_000 });
  const caja = await page.evaluate((sel) => {
    const e = document.querySelector(sel)!;
    const r = e.getBoundingClientRect();
    const px = parseFloat(getComputedStyle(e).fontSize);
    const m = Math.ceil(px * 0.25);
    return {
      x: Math.max(0, r.x - m),
      y: Math.max(0, r.y - m),
      width: r.width + 2 * m,
      height: r.height + 2 * m,
    };
  }, s.titulo);
  caja.width -= caja.width % 2;
  caja.height -= caja.height % 2;

  const frames: Array<{ t: number; archivo: string }> = [];
  const limite = Date.now() + 240_000;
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
  const datos = (await page.evaluate(() => {
    const w = window as unknown as { __m: Muestra[]; __t0: number };
    return { m: w.__m, t0: w.__t0 };
  })) as { m: Muestra[]; t0: number };

  // Geometría y color de las barras, con la animación ya terminada.
  const geo = await page.evaluate((s) => {
    const l = document.querySelector<HTMLElement>(s.linea.replace('#', '0'))!;
    const a = l.querySelector<HTMLElement>(s.acento)!;
    const f = l.querySelector<HTMLElement>(s.fondo)!;
    const px = parseFloat(getComputedStyle(l).fontSize);
    return {
      colorAcento: getComputedStyle(a).backgroundColor,
      colorSegunda: getComputedStyle(f).backgroundColor,
      colorTexto: getComputedStyle(l).color,
      sobresaleX: +(-a.offsetLeft / px).toFixed(3),
      sobresaleY: +(-a.offsetTop / px).toFixed(3),
      anchoExtra: +((a.offsetWidth - l.offsetWidth) / px).toFixed(3),
      altoExtra: +((a.offsetHeight - l.offsetHeight) / px).toFixed(3),
      lineaNowrap: getComputedStyle(l.querySelector(s.texto)!).whiteSpace,
    };
  }, s);
  await ctx.close();
  // Solo interesa la ventana del efecto; el resto de la ráfaga se borra.
  const t0 = datos.t0;
  const utiles = frames.filter((f) => f.t >= t0 - 150 && f.t <= t0 + 1400);
  for (const f of frames) if (!utiles.includes(f)) rmSync(f.archivo, { force: true });
  return { frames: utiles, muestras: datos.m, t0, geo };
}

function eventos(g: Grabacion): { ev: Record<string, number>; desfase: { b: number; f: number } } {
  const serie = (i: number, k: 'b' | 'f' | 'o'): Array<[number, number]> =>
    g.muestras.filter((m) => m.l[i]).map((m) => [m.t - g.t0, m.l[i]![k]] as [number, number]);
  const cruce = (s: Array<[number, number]>, u: number, sube: boolean, desde = -1e9): number => {
    for (let j = 1; j < s.length; j++) {
      const [ta, va] = s[j - 1]!;
      const [tb, vb] = s[j]!;
      if (tb < desde) continue;
      if (sube ? va < u && vb >= u : va > u && vb <= u) return ta + ((u - va) / (vb - va)) * (tb - ta);
    }
    return NaN;
  };
  const b = serie(0, 'b');
  const f = serie(0, 'f');
  const o = serie(0, 'o');
  const alinear = (k: 'b' | 'f'): number => {
    const s0 = serie(0, k);
    const s1 = serie(1, k);
    const en = (t: number): number => {
      for (let j = 1; j < s0.length; j++)
        if (s0[j]![0] >= t) {
          const [ta, va] = s0[j - 1]!;
          const [tb, vb] = s0[j]!;
          return va + ((t - ta) / (tb - ta)) * (vb - va);
        }
      return s0[s0.length - 1]?.[1] ?? 0;
    };
    let mejor = 0;
    let err = Infinity;
    for (let d = 0; d <= 400; d += 0.5) {
      let e = 0;
      for (const [t, v] of s1) e += Math.abs(v - (t - d < (s0[0]?.[0] ?? 0) ? (s0[0]?.[1] ?? 0) : en(t - d)));
      if (e < err) {
        err = e;
        mejor = d;
      }
    }
    return mejor;
  };
  return {
    ev: {
      'acento a la mitad': cruce(b, 0.5, true),
      'segunda barra arranca': cruce(f, 0.01, true),
      'segunda barra a la mitad': cruce(f, 0.5, true),
      'texto se enciende (giro)': cruce(o, 0.5, true),
      'segunda barra sale a la mitad': cruce(f, 0.5, false, 300),
      'acento sale a la mitad': cruce(b, 0.5, false, 300),
      'acento termina': cruce(b, 0.01, false, 300),
    },
    desfase: { b: alinear('b'), f: alinear('f') },
  };
}

function ff(args: string[]): void {
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'ignore', 'pipe'],
  });
}

/** Secuencia a cadencia fija en tiempo de animación (fotograma más cercano) → mp4. */
function secuencia(g: Grabacion, id: string, fpsSalida: number, ralenti: number, alto: number): string {
  const dir = join(TMP, `seq-${id}-${ralenti}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const paso = 1000 / (fpsSalida * ralenti);
  let k = 0;
  for (let t = -120; t <= 1250; t += paso, k++) {
    const f = g.frames.reduce((a, b) => (Math.abs(b.t - g.t0 - t) < Math.abs(a.t - g.t0 - t) ? b : a));
    copyFileSync(f.archivo, join(dir, `s${String(k).padStart(5, '0')}.jpg`));
  }
  const mp4 = join(TMP, `${id}-x${ralenti}.mp4`);
  ff([
    '-framerate',
    String(fpsSalida),
    '-i',
    join(dir, 's%05d.jpg'),
    '-vf',
    `scale=-2:${alto}:flags=lanczos`,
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

  const sitios: Sitio[] = [
    {
      id: 'ref',
      url: REF,
      titulo: 'h1',
      linea: 'h1 [data-line="#"]',
      acento: '[data-brand-rect]',
      fondo: '[data-fg-rect]',
      texto: '[data-line-inner]',
    },
    {
      id: 'nuestro',
      url: preview.url,
      titulo: '[data-hero-title]',
      linea: '[data-hero-title] [data-line="#"]',
      acento: '.barwipe__b--acento',
      fondo: '.barwipe__b--fondo',
      texto: '.barwipe__t',
    },
  ];
  const g: Record<string, Grabacion> = {};
  for (const s of sitios) {
    g[s.id] = await grabar(browser, s);
    say(
      `  ${s.id}: ${g[s.id]!.frames.length} capturas en la ventana del efecto (${(g[s.id]!.frames.length / 1.55) | 0} por segundo de animación)`,
    );
  }

  // ---------------------------------------------------------------- números
  const er = eventos(g.ref!);
  const en = eventos(g.nuestro!);
  say('');
  say(
    `== BARRIDO DEL H1 · reloj ×${LENTO}, tiempos de animación en ms desde que arranca el acento de la línea 0 ==`,
  );
  say('   evento (línea 0)                    referencia   nuestro    Δ');
  for (const k of Object.keys(er.ev)) {
    const a = er.ev[k]!;
    const b = en.ev[k]!;
    say(
      `   ${k.padEnd(34)} ${a.toFixed(1).padStart(9)} ${b.toFixed(1).padStart(9)} ${(b - a).toFixed(1).padStart(7)}`,
    );
  }
  say(
    `   desfase línea 0 → 1 (curva acento)  ${er.desfase.b.toFixed(1).padStart(9)} ${en.desfase.b.toFixed(1).padStart(9)} ${(en.desfase.b - er.desfase.b).toFixed(1).padStart(7)}`,
  );
  say(
    `   desfase línea 0 → 1 (curva 2ª)      ${er.desfase.f.toFixed(1).padStart(9)} ${en.desfase.f.toFixed(1).padStart(9)} ${(en.desfase.f - er.desfase.f).toFixed(1).padStart(7)}`,
  );
  say('');
  say(`   geometría y color · referencia: ${JSON.stringify(g.ref!.geo)}`);
  say(`   geometría y color · nuestro:    ${JSON.stringify(g.nuestro!.geo)}`);

  // ---------------------------------------------------------------- cuadros sueltos
  const cerca = (gr: Grabacion, s: number): { t: number; archivo: string } =>
    gr.frames.reduce((a, b) => (Math.abs(b.t - gr.t0 - s * 1000) < Math.abs(a.t - gr.t0 - s * 1000) ? b : a));
  const celdas: string[] = [];
  for (const id of ['ref', 'nuestro']) {
    for (const s of CUADROS) {
      const f = cerca(g[id]!, s);
      const b64 = readFileSync(f.archivo).toString('base64');
      celdas.push(
        `<figure><img src="data:image/jpeg;base64,${b64}"><figcaption>${id === 'ref' ? 'REFERENCIA' : 'NUESTRO'} · ${s.toFixed(2)} s (cuadro a ${((f.t - g[id]!.t0) / 1000).toFixed(3)} s)</figcaption></figure>`,
      );
    }
  }
  {
    const p = await browser.newPage({ viewport: { width: 1800, height: 600 } });
    await p.setContent(
      `<body style="margin:0;padding:8px;background:#222;color:#ccc;font:13px monospace;display:grid;grid-template-columns:repeat(5,1fr);gap:8px">
       <style>img{width:100%;display:block}figure{margin:0}</style>${celdas.join('')}</body>`,
    );
    await p.screenshot({ path: join(OUT, 'cuadros.png'), fullPage: true });
    await p.close();
  }

  // ---------------------------------------------------------------- vídeos a 60 fps
  for (const ralenti of [1, 4]) {
    const a = secuencia(g.ref!, 'ref', 60, ralenti, 260);
    const b = secuencia(g.nuestro!, 'nuestro', 60, ralenti, 260);
    ladoALado(a, b, join(OUT, ralenti === 1 ? 'barrido-60fps.mp4' : 'barrido-60fps-ralenti-x4.mp4'));
  }

  // ---------------------------------------------------------------- reduced-motion
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto(preview.url, { waitUntil: 'load' });
    await p.bringToFront();
    await sleep(4000);
    const rm = await p.evaluate(() => {
      const t = document.querySelector<HTMLElement>('[data-hero-title]')!;
      const barras = [...t.querySelectorAll<HTMLElement>('.barwipe__b')].filter(
        (b) => getComputedStyle(b).display !== 'none',
      );
      const lineas = [...t.querySelectorAll<HTMLElement>('[data-line]')];
      return {
        barrasVisibles: barras.length,
        opacidadTitulo: getComputedStyle(t).opacity,
        visibilidad: getComputedStyle(t).visibility,
        lineas: lineas.map((l) => l.textContent?.trim()),
      };
    });
    await p.locator('[data-hero-title]').screenshot({ path: join(OUT, 'reduced-motion.png') });
    say('');
    say(`   reduced-motion (nuestro): ${JSON.stringify(rm)}`);
    await ctx.close();
  }

  preview.stop();
  rmSync(TMP, { recursive: true, force: true });
  writeFileSync(join(OUT, 'barrido.txt'), L.join('\n'), 'utf8');
  say('');
  say(`Salida en ${OUT}: cuadros.png, barrido-60fps.mp4, barrido-60fps-ralenti-x4.mp4, reduced-motion.png`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
