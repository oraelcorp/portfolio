// scripts/recon-hero-entrada.ts — la entrada completa del hero, referencia frente a nuestro.
// Experimento exp-aktiv, Fase 3. Uso:
//   npm run verify -- recon-hero-entrada              → graba referencia + nuestro y analiza
//   SOLO=nuestro npm run verify -- recon-hero-entrada → regraba solo el nuestro
//   SOLO=analisis node scripts/recon-hero-entrada.ts  → solo el análisis, sobre los JSON guardados
//   SOLO=ref … → graba solo la referencia · ANCHO=390 → móvil táctil emulado
//   RELOJ=1 … → a VELOCIDAD REAL. Hace falta para todo lo que la referencia lance con un
//     `setTimeout`, que el reloj lento no frena (así salió mal el hueco de 0.39 s).
//
// Se muestrea por rAF DESDE EL ARRANQUE DEL DOCUMENTO, con el reloj ×6:
//   · `RELOJ_LENTO` frena lo que corre en JS (GSAP, Lenis);
//   · `Animation.setPlaybackRate(1/6)` por CDP frena lo que corre en CSS (transiciones y
//     animaciones), por si la referencia anima algo así: los dos relojes van a la misma escala.
// Qué se graba en cada cuadro:
//   · el PRELOADER: cuánto del viewport sigue tapado. Se detecta solo, como la capa fija que cubre
//     la pantalla al cargar, y se mide por geometría (rect ∩ viewport, con clip-path `inset`),
//     no con elementFromPoint, que se salta las capas con pointer-events: none;
//   · las barras de acento del H1 (scaleX y ancho en px);
//   · subtítulo (y sus líneas si van en `.split-line-mask`), botones y clientes: opacidad,
//     translate y visibilidad de cada nodo.
// Análisis: cada cosa que cambia se ajusta (inicio, duración, ease — `lib/ajuste.ts`) y se
// expresa respecto al arranque del acento del H1 y respecto al final del preloader.
import { chromium, type Browser } from 'playwright';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { RELOJ_LENTO } from './lib/video.ts';
import { ajustarCurva, cruce, med, type Punto } from './lib/ajuste.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4294;
const LENTO = Number(process.env.RELOJ ?? 6);
const ANCHO = Number(process.env.ANCHO ?? 1440);
const SUFIJO = `${LENTO === 6 ? '' : `-x${LENTO}`}${ANCHO === 1440 ? '' : `-${ANCHO}`}`;
const CORRIDAS = 3;
/** Cuánto se graba tras el arranque del acento del H1, en tiempo de animación. */
const TRAS_H1_MS = 4000;
const SOLO = process.env.SOLO ?? '';
const F = (q: string): string => resolve('recon', `hero-entrada-${q}${SUFIJO}.json`);

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Nodo {
  o: number;
  tx: number;
  ty: number;
  v: number;
  h: number;
}
interface Muestra {
  t: number;
  pre: number[];
  crudo?: string[];
  b: Array<{ s: number; w: number }>;
  n: Record<string, Nodo>;
}
interface Corrida {
  candidatos: string[];
  m: Muestra[];
}

// ------------------------------------------------------------------ sonda en la página
const SONDA = `(() => {
  const W = () => innerWidth, H = () => innerHeight;
  const alfa = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return 0; const p = m[1].split(/[ ,\\/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
  // Opacidad EFECTIVA del elemento dentro de la capa (producto hasta la raíz); 0 si está oculto.
  // Así un fundido cuenta igual que un barrido: la cobertura es área × opacidad.
  const opacidad = (el, raiz) => {
    let o = 1;
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
      o *= parseFloat(cs.opacity);
      if (e === raiz) break;
    }
    return o;
  };
  // clip-path de un elemento como predicado (x, y) en coordenadas del viewport: entiende
  // inset() y polygon() — un barrido con borde inclinado suele ser un polygon.
  const dentroClip = (el) => {
    const c = getComputedStyle(el).clipPath;
    if (!c || c === 'none') return () => true;
    const b = el.getBoundingClientRect();
    const med = (x, ref) => (x.endsWith('%') ? (parseFloat(x) / 100) * ref : parseFloat(x));
    let m = c.match(/^inset\\(([^)]+)\\)/);
    if (m) {
      const v = m[1].split(/\\s+/).filter((x) => /^-?[\\d.]/.test(x));
      const [t, d = t, bb = t, i = d] = v;
      const x0 = b.x + med(i, b.width), x1 = b.right - med(d, b.width), y0 = b.y + med(t, b.height), y1 = b.bottom - med(bb, b.height);
      return (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
    }
    m = c.match(/^polygon\\(([^)]+)\\)/);
    if (m) {
      const P = m[1].split(',').map((p) => { const [a, z] = p.trim().split(/\\s+/); return [b.x + med(a, b.width), b.y + med(z, b.height)]; });
      return (x, y) => {
        let d = false;
        for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
          const [xi, yi] = P[i], [xj, yj] = P[j];
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
        }
        return d;
      };
    }
    return () => true; // forma desconocida: se registra el texto en clips para revisarla
  };
  // Cobertura = fracción de una rejilla de 48×30 puntos del viewport tapada, × opacidad.
  const cobertura = (raiz) => {
    if (!raiz.isConnected) return 0;
    let mejor = 0;
    const clipRaiz = dentroClip(raiz);
    for (const el of [raiz, ...raiz.querySelectorAll('*')].slice(0, 80)) {
      if (alfa(getComputedStyle(el).backgroundColor) < 0.5) continue;
      const op = opacidad(el, raiz);
      if (op <= 0) continue;
      const b = el.getBoundingClientRect();
      const clip = dentroClip(el);
      let n = 0, total = 0;
      for (let gx = 0; gx < 48; gx++)
        for (let gy = 0; gy < 30; gy++) {
          total++;
          const x = ((gx + 0.5) / 48) * W(), y = ((gy + 0.5) / 30) * H();
          if (x >= b.x && x <= b.right && y >= b.y && y <= b.bottom && clip(x, y) && clipRaiz(x, y)) n++;
        }
      mejor = Math.max(mejor, (op * n) / total);
    }
    return mejor;
  };
  const candidatos = [];
  const buscar = () => {
    if (!document.body) return;
    for (const el of document.body.querySelectorAll(':scope > *, :scope > * > *')) {
      if (candidatos.includes(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed') continue;
      const b = el.getBoundingClientRect();
      if (b.width < W() * 0.9 || b.height < H() * 0.9) continue;
      if (cobertura(el) < 0.9) continue;
      // Descripción tomada AHORA: al acabar la capa puede no estar ya en el documento.
      el.__desc = 'z=' + cs.zIndex + ' bg=' + cs.backgroundColor + ' hijos=' + el.children.length + ' texto="' + (el.textContent || '').trim().slice(0, 30) + '"';
      candidatos.push(el);
    }
  };
  const ref = location.host.includes('good-fella');
  const nodos = () => {
    const o = {};
    if (ref) {
      const h1 = document.querySelector('[data-page-builder-section="heroSection"] h1');
      if (!h1) return { h1: null, o };
      const p = h1.nextElementSibling, bot = p && p.nextElementSibling, cli = h1.parentElement && h1.parentElement.nextElementSibling;
      if (p) { o.sub = p; p.querySelectorAll('.split-line-mask').forEach((e, i) => (o['sub.mascara' + i] = e)); p.querySelectorAll('.split-line').forEach((e, i) => (o['sub.linea' + i] = e)); }
      if (bot) { o.botones = bot; [...bot.querySelectorAll('a')].forEach((e, i) => (o['botones.hijo' + i] = e)); if (bot.firstElementChild) o['botones.fila'] = bot.firstElementChild; }
      if (cli) { o.clientes = cli; const fila = cli.firstElementChild; if (fila) { o['clientes.fila'] = fila; [...fila.children].forEach((e, i) => (o['clientes.item' + i] = e)); } }
      return { h1, o };
    }
    const h1 = document.querySelector('[data-hero-title]');
    const p = document.querySelector('[data-hero-sub]'), bot = document.querySelector('[data-hero-actions]'), cli = document.querySelector('[data-hero-clients]');
    if (p) { o.sub = p; p.querySelectorAll('.split-line-mask').forEach((e, i) => (o['sub.mascara' + i] = e)); p.querySelectorAll('.split-line').forEach((e, i) => (o['sub.linea' + i] = e)); }
    if (bot) { o.botones = bot; [...bot.children].forEach((e, i) => (o['botones.hijo' + i] = e)); }
    if (cli) { o.clientes = cli; [...cli.children].forEach((e, i) => (o['clientes.item' + i] = e)); }
    return { h1, o };
  };
  const barras = (h1) => {
    if (!h1) return [];
    const ls = ref ? [...h1.querySelectorAll('[data-line] [data-brand-rect]')] : [...h1.querySelectorAll('.barwipe__b--acento')];
    return ls.map((b) => { const m = getComputedStyle(b).transform; const s = m === 'none' ? 1 : parseFloat(m.slice(7).split(',')[0]); return { s, w: b.getBoundingClientRect().width }; });
  };
  const leer = (el) => {
    const cs = getComputedStyle(el);
    const m = cs.transform === 'none' ? new DOMMatrix() : new DOMMatrix(cs.transform);
    return { o: parseFloat(cs.opacity), tx: m.m41, ty: m.m42, v: cs.visibility === 'visible' ? 1 : 0, h: el.offsetHeight };
  };
  window.__m = []; window.__fin = false;
  let tH1 = null;
  const t0 = performance.now();
  const paso = () => {
    if (window.__m.length < 400) buscar();
    const { h1, o } = nodos();
    const b = barras(h1);
    const n = {};
    for (const k in o) n[k] = leer(o[k]);
    const t = performance.now();
    // Texto crudo de clip-path y transform de cada capa y de sus hijos directos: para VER el
    // mecanismo de salida, no solo su cobertura.
    const crudo = candidatos.map((e) => !e.isConnected ? 'fuera del documento' : [e, ...e.children].map((x) => { const cs = getComputedStyle(x); return x.tagName + '{clip:' + cs.clipPath + ';tf:' + cs.transform + ';op:' + cs.opacity + '}'; }).join(' '));
    window.__m.push({ t, pre: candidatos.map(cobertura), crudo, b, n });
    if (tH1 === null && b.length && b[0].s > 0.001) tH1 = t;
    if ((tH1 !== null && t - tH1 > ${TRAS_H1_MS}) || t - t0 > 120000) {
      window.__candidatos = candidatos.map((e) => e.tagName + '.' + String(e.className).slice(0, 80) + ' · ' + (e.__desc || ''));
      window.__fin = true; return;
    }
    requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
})()`;

async function grabar(browser: Browser, url: string): Promise<Corrida[]> {
  const out: Corrida[] = [];
  for (let c = 0; c < CORRIDAS; c++) {
    const ctx = await browser.newContext({
      viewport: { width: ANCHO, height: ANCHO < 600 ? 844 : 900 },
      isMobile: ANCHO < 600,
      hasTouch: ANCHO < 600,
    });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / LENTO });
    await page.addInitScript(RELOJ_LENTO(LENTO));
    await page.addInitScript(SONDA);
    await page.goto(url, { waitUntil: 'commit', timeout: 90_000 });
    await page.bringToFront();
    await page.waitForFunction(() => (window as unknown as { __fin?: boolean }).__fin === true, null, {
      timeout: 300_000,
      polling: 1000,
    });
    const r = (await page.evaluate(() => ({
      candidatos: (window as unknown as { __candidatos: string[] }).__candidatos,
      m: (window as unknown as { __m: Muestra[] }).__m,
    }))) as Corrida;
    out.push(r);
    await ctx.close();
    console.log(
      `   corrida ${c + 1}/${CORRIDAS} (${url.includes('good-fella') ? 'referencia' : 'nuestro'}): ${r.m.length} muestras`,
    );
  }
  return out;
}

// ------------------------------------------------------------------ análisis
/** Solo el tramo en que la curva cambia, con margen: ajustar miles de muestras planas es lento. */
function ventana(pts: Punto[]): Punto[] {
  if (pts.length < 3) return pts;
  const a = cruce(pts, 0.003, true);
  const z = cruce(pts, 0.997, true, a);
  const fin = Number.isFinite(z) ? z : pts[pts.length - 1]![0];
  return pts.filter(([t]) => t >= a - 150 && t <= fin + 150);
}

interface Hitos {
  preIni: number;
  preFin: number;
  h1: number;
  h1px: number;
  h1Linea1: number;
  candidato: string;
  salida: string;
  salidaIni: number;
}

function hitos(c: Corrida): Hitos {
  const m = c.m;
  // El preloader es el candidato que empieza tapando y termina destapando.
  let k = -1;
  for (let i = 0; i < (m[0]?.pre.length ?? 0); i++) {
    const serie = m.filter((x) => x.pre[i] !== undefined).map((x) => x.pre[i]!);
    if (Math.max(...serie) > 0.9 && serie[serie.length - 1]! < 0.01) {
      k = i;
      break;
    }
  }
  // Los candidatos se van añadiendo: hay que buscar el índice en las últimas muestras.
  if (k < 0) {
    const n = m[m.length - 1]!.pre.length;
    for (let i = 0; i < n; i++) {
      const serie = m.filter((x) => x.pre[i] !== undefined).map((x) => x.pre[i]!);
      if (Math.max(...serie) > 0.9 && serie[serie.length - 1]! < 0.01) {
        k = i;
        break;
      }
    }
  }
  const pre = m.filter((x) => x.pre[k] !== undefined).map((x) => [x.t, x.pre[k]!] as [number, number]);
  const desde = pre.length
    ? pre[pre.map(([, v]) => v).lastIndexOf(Math.max(...pre.map(([, v]) => v)))]![0]
    : 0;
  // "Empieza a irse": cae un 1 % desde su máximo (el nuestro lleva skew y no llega a 0.999).
  const tope = Math.max(...pre.map(([, v]) => v));
  const preIni = cruce(pre, tope * 0.99, false, desde);
  const preFin = cruce(pre, 0.001, false, desde);
  // Cómo se va: ajuste de la curva de cobertura (1 − cobertura) en su tramo de salida.
  const sal = ajustarCurva(ventana(pre.filter(([t]) => t >= desde).map(([t, v]) => [t, 1 - v] as Punto)));
  // Barra de acento de la línea 0: inicio AJUSTADO (como en ajustar-barrido) y primer cuadro con ≥1 px.
  const entrada = (serie: Array<[number, number]>): Punto[] => {
    const lleno = cruce(serie, 0.999, true);
    return ventana(serie.filter(([t]) => t <= lleno + 60) as Punto[]);
  };
  const b0 = m.filter((x) => x.b[0]).map((x) => [x.t, x.b[0]!.s] as [number, number]);
  const h1 = ajustarCurva(entrada(b0)).nombrado.s;
  const px = m.find((x) => x.b[0] && x.b[0].w >= 1);
  const b1 = m.filter((x) => x.b[1]).map((x) => [x.t, x.b[1]!.s] as [number, number]);
  const h1Linea1 = b1.length ? ajustarCurva(entrada(b1)).nombrado.s : NaN;
  return {
    preIni,
    preFin,
    h1,
    h1px: px ? px.t : NaN,
    h1Linea1,
    candidato: c.candidatos[k] ?? '¿?',
    salida: `${sal.nombrado.ease} ${sal.nombrado.d.toFixed(1)} ms (RMS ${sal.nombrado.err.toFixed(3)}), inicio ajustado ${sal.nombrado.s.toFixed(1)}`,
    salidaIni: sal.nombrado.s,
  };
}

interface Canal {
  nodo: string;
  canal: 'opacidad' | 'translateY' | 'translateX' | 'visibilidad';
  desde: string;
  hasta: string;
  s: number;
  d: number;
  ease: string;
  err: number;
  bez: string;
}

/** Ajusta cada canal que cambia de cada nodo. Tiempos relativos al H1. */
function canales(c: Corrida, h: Hitos): Canal[] {
  const out: Canal[] = [];
  const claves = new Set<string>();
  for (const x of c.m) for (const k of Object.keys(x.n)) claves.add(k);
  for (const k of claves) {
    const s = c.m.filter((x) => x.n[k]).map((x) => ({ t: x.t, ...x.n[k]! }));
    if (s.length < 10) continue;
    for (const [canal, campo] of [
      ['opacidad', 'o'],
      ['translateY', 'ty'],
      ['translateX', 'tx'],
    ] as const) {
      const v = s.map((x) => x[campo]);
      // El punto de partida no es la primera muestra: una línea de SplitText nace en 0, la
      // animación la pone en 100 % y vuelve a 0, y comparar primera con última no vería nada.
      // Tampoco el valor más lejano de toda la grabación: un re-split bajo el preloader puede
      // dejar un cuadro suelto con otra geometría (pasó: una línea de dos alturas). Es la MESETA
      // de reposo justo antes del ÚLTIMO movimiento: se camina hacia atrás desde el final, se
      // cruza el movimiento mientras la distancia al valor final crece, y se para en la primera
      // meseta de ≥5 cuadros iguales.
      const v1 = v[v.length - 1]!;
      const dev = v.map((x) => Math.abs(x - v1));
      let j = v.length - 1;
      while (j > 0 && dev[j]! < 1e-6) j--; // reposo final
      // La meseta tiene que estar LEJOS del final: la cola de un power3.out también repite
      // valores y no es el reposo de partida.
      const lejos = 0.5 * Math.max(...dev);
      let iguales = 0;
      while (j > 0 && iguales < 5) {
        if (Math.abs(v[j - 1]! - v[j]!) < 1e-6) iguales = dev[j]! >= lejos ? iguales + 1 : 0;
        else if (dev[j - 1]! >= dev[j]!) iguales = 0;
        else break; // la distancia deja de crecer: ya es otra cosa
        j--;
      }
      j += iguales; // último cuadro de la meseta = arranque del movimiento
      const v0 = v[j]!;
      const umbral = canal === 'opacidad' ? 0.02 : 0.5;
      if (Math.abs(v1 - v0) < umbral) continue;
      const pts: Punto[] = s.slice(Math.max(0, j - 30)).map((x, i) => {
        const val = i < Math.min(30, j) ? v0 : x[campo];
        return [x.t - h.h1, (val - v0) / (v1 - v0)];
      });
      const a = ajustarCurva(ventana(pts));
      const alto = s[s.length - 1]!.h;
      const fmt = (x: number): string =>
        canal === 'opacidad'
          ? x.toFixed(2)
          : `${x.toFixed(1)}px${alto ? ` (${((x / alto) * 100).toFixed(0)}%)` : ''}`;
      out.push({
        nodo: k,
        canal,
        desde: fmt(v0),
        hasta: fmt(v1),
        s: a.nombrado.s,
        d: a.nombrado.d,
        ease: a.nombrado.ease,
        err: a.nombrado.err,
        bez: `${a.bez.b.map((x) => x.toFixed(2)).join(',')} (${a.bez.err.toFixed(3)})`,
      });
    }
    const vis = s.map((x) => x.v);
    if (vis[0] !== vis[vis.length - 1]) {
      const j = vis.findIndex((x) => x === vis[vis.length - 1]);
      out.push({
        nodo: k,
        canal: 'visibilidad',
        desde: String(vis[0]),
        hasta: String(vis[vis.length - 1]),
        s: s[j]!.t - h.h1,
        d: 0,
        ease: 'set',
        err: 0,
        bez: '',
      });
    }
  }
  return out;
}

function informe(nombre: string, cs: Corrida[]): Map<string, Canal[]> {
  say('');
  say(`== ${nombre} ==`);
  const hs = cs.map(hitos);
  say(`   preloader detectado: ${hs[0]!.candidato}`);
  say(`   candidatos de la última corrida: ${JSON.stringify(cs[cs.length - 1]!.candidatos)}`);
  // Mecanismo de salida, a la vista: los estados distintos del texto crudo en la corrida 1,
  // desde 300 ms antes de que empiece a irse hasta que termina.
  {
    const h = hs[0]!;
    let previo = '';
    let n = 0;
    for (const x of cs[0]!.m) {
      if (x.t < h.preIni - 300 || x.t > h.preFin + 50) continue;
      const c = (x.crudo ?? []).join(' ‖ ');
      if (c === previo) continue;
      previo = c;
      if (n++ < 14)
        say(
          `     t=${(x.t - h.h1).toFixed(1).padStart(8)} (rel. H1) · cobertura ${(x.pre.at(-1) ?? 0).toFixed(3)} · ${c.slice(0, 220)}`,
        );
    }
    if (n > 14) say(`     … ${n - 14} estados más`);
  }
  hs.forEach((h, i) => say(`   salida del preloader, corrida ${i + 1}: ${h.salida}`));
  say(
    `   acento del H1 desde el inicio AJUSTADO de la salida del preloader: mediana ${med(hs.map((h) => h.h1 - h.salidaIni)).toFixed(1)} ms`,
  );
  say(
    '   corrida   preloader empieza a irse   preloader termina   acento H1 (ajustado)   acento ≥1px   línea 1',
  );
  hs.forEach((h, i) =>
    say(
      `   ${String(i + 1).padStart(7)}   ${h.preIni.toFixed(1).padStart(22)}   ${h.preFin.toFixed(1).padStart(17)}   ${h.h1.toFixed(1).padStart(20)}   ${h.h1px.toFixed(1).padStart(11)}   ${(h.h1Linea1 - h.h1).toFixed(1).padStart(7)}`,
    ),
  );
  say(
    `   HUECO preloader fuera → acento del H1: mediana ${med(hs.map((h) => h.h1 - h.preFin)).toFixed(1)} ms (corridas ${hs.map((h) => (h.h1 - h.preFin).toFixed(1)).join(' · ')}); al primer px: ${med(hs.map((h) => h.h1px - h.preFin)).toFixed(1)} ms`,
  );
  say(
    `   salida del preloader (empieza → termina): mediana ${med(hs.map((h) => h.preFin - h.preIni)).toFixed(1)} ms · acento del H1 desde que EMPIEZA a irse: ${med(hs.map((h) => h.h1 - h.preIni)).toFixed(1)} ms`,
  );
  // Canales: por nodo y canal, mediana de las corridas.
  const todos = cs.map((c, i) => canales(c, hs[i]!));
  const porClave = new Map<string, Canal[]>();
  for (const lista of todos)
    for (const x of lista) {
      const k = `${x.nodo} · ${x.canal}`;
      porClave.set(k, [...(porClave.get(k) ?? []), x]);
    }
  say('');
  say(
    '   nodo · canal                        de → a                       inicio(H1)    dur   ease          RMS    bezier libre (RMS)',
  );
  for (const [k, xs] of [...porClave.entries()].sort(
    (a, b) => med(a[1].map((x) => x.s)) - med(b[1].map((x) => x.s)),
  )) {
    const x = xs[0]!;
    const eases = [...new Set(xs.map((y) => y.ease))].join('/');
    say(
      `   ${k.padEnd(36)} ${`${x.desde} → ${x.hasta}`.padEnd(28)} ${med(xs.map((y) => y.s))
        .toFixed(1)
        .padStart(9)} ${med(xs.map((y) => y.d))
        .toFixed(1)
        .padStart(
          7,
        )}   ${eases.padEnd(13)} ${med(xs.map((y) => y.err)).toFixed(3)}  ${x.bez}  [${xs.length}/${cs.length}]`,
    );
  }
  return porClave;
}

try {
  if (SOLO !== 'analisis') {
    const browser = await chromium
      .launch({ channel: 'chrome', headless: false })
      .catch(() => chromium.launch({ headless: false }));
    if (SOLO !== 'nuestro') writeFileSync(F('ref'), JSON.stringify(await grabar(browser, REF)), 'utf8');
    if (SOLO !== 'ref') {
      const preview = startPreview(PUERTO);
      for (let i = 0; i < 60; i++) {
        try {
          if ((await fetch(preview.url)).ok) break;
        } catch {
          /* aún no */
        }
        await sleep(400);
      }
      writeFileSync(F('nuestro'), JSON.stringify(await grabar(browser, preview.url)), 'utf8');
      preview.stop();
    }
    void browser.close();
  }
  if (!existsSync(F('ref')) || (SOLO !== 'ref' && !existsSync(F('nuestro'))))
    throw new Error('faltan las grabaciones');

  say(`== ENTRADA DEL HERO · reloj ×${LENTO} (JS y CSS) · ancho ${ANCHO} · tiempos en ms de ANIMACIÓN ==`);
  say('   "inicio(H1)": respecto al inicio ajustado de la barra de acento de la línea 0 del H1');
  informe('REFERENCIA', JSON.parse(readFileSync(F('ref'), 'utf8')) as Corrida[]);
  if (SOLO !== 'ref') informe('NUESTRO', JSON.parse(readFileSync(F('nuestro'), 'utf8')) as Corrida[]);

  const salida = resolve(
    'recon',
    `hero-entrada${SUFIJO}${SOLO === 'nuestro' ? '-despues' : SOLO === 'ref' ? '-ref' : ''}.txt`,
  );
  writeFileSync(salida, L.join('\n'), 'utf8');
  say(`\nGuardado en ${salida}`);
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
