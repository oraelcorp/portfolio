// scripts/recon-pastilla.ts — la pastilla "VIEW PROJECT" que sigue al cursor: la referencia y la
// nuestra. Experimento exp-preloader-pill, Fase 2.
//   npm run verify -- recon-pastilla            → mide todo (~1 min) → recon/pastilla.txt
//   SOLO=fps node scripts/recon-pastilla.ts     → cadencia y layout a velocidad real, en serie
//   SOLO=hz node scripts/recon-pastilla.ts      → ¿se inclina igual a 60 que a 144 Hz? (~40 s)
//   SOLO=video node scripts/recon-pastilla.ts   → vídeo de los dos paneles, real y ×4
//
// Se avanza CUADRO A CUADRO con un reloj propio: la página solo pinta cuando la sonda lo pide, y en
// cada cuadro el cursor (real, por CDP) está exactamente en el mismo punto del recorrido en las
// dos páginas. El reloj lento no sirve aquí: la referencia inclina la pastilla POR CUADRO, y con
// más cuadros por segundo de animación la inclinación sale más pequeña. Por eso se mide a 60 y a 144 Hz.
import { chromium, type Browser, type Page } from 'playwright';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gsap } from 'gsap';
import { startPreview } from './lib/preview.ts';
import { EASES, ajustarNombrado, med, type Ease, type Punto } from './lib/ajuste.ts';
import { comprobarWebm, ladoALadoWebm } from './lib/webm.ts';

const PUERTO = 4301;
const SOLO = process.env.SOLO ?? '';
const OUT = resolve('screenshots', 'pastilla');
const REF = 'https://good-fella.com/';
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

/** Bordes de la primera figura y hueco hasta la segunda, en px de pantalla. */
interface Zona {
  izq: number;
  abajo: number;
  hueco: number;
}
const FIN = 14_200;
/** Recorrido del cursor, igual para todos: posición en el ms `t`. */
function cursor(t: number, z: Zona): [number, number] {
  const m = z.abajo - 200;
  const x = (dx: number): [number, number] => [z.izq + dx, m];
  const tramo = (a: number, b: number, t0: number, t1: number): number =>
    a + (b - a) * Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  if (t < 600) return x(-200);
  if (t < 1800) return x(250); // salto de fuera a dentro
  if (t < 3000) return x(700); // salto dentro: respuesta del seguimiento
  if (t < 5400) return x(tramo(700, 200, 3000, 5000)); // lento, 250 px/s
  if (t < 7800) return x(475 - 275 * Math.cos(((t - 5400) / 800) * 2 * Math.PI)); // rápido, 2160 px/s
  if (t < 9700) return x(tramo(200, -220, 8400, 9100)); // sale a 600 px/s
  if (t < 11_000) return x(tramo(-220, 200, 9700, 10_400)); // entra a 600 px/s
  if (t < 12_200) {
    const u = ((t - 11_000) % 600) / 600; // sale y vuelve a entrar deprisa, dos veces
    return x(200 - 300 * (1 - Math.abs(2 * u - 1)));
  }
  if (t < 13_000) return [z.izq + tramo(200, 300, 12_600, 13_000), tramo(m, z.abajo - 150, 12_600, 13_000)];
  return [z.izq + 300, tramo(z.abajo - 150, z.abajo + z.hueco + 150, 13_000, 13_500)]; // al proyecto 2
}

const RELOJ = `(() => {
  const raf = window.requestAnimationFrame.bind(window), pn = performance.now.bind(performance), dn = Date.now.bind(Date);
  let cola = [], manual = false, reloj = 0, base = 0;
  window.requestAnimationFrame = (f) => manual ? cola.push(f) : raf((t) => { if (manual) cola.push(f); else f(t); });
  performance.now = () => manual ? reloj : pn();
  Date.now = () => manual ? base + reloj : dn();
  window.__manual = () => { reloj = pn(); base = dn() - reloj; manual = true; };
  window.__auto = () => { manual = false; const q = cola; cola = []; q.forEach((f) => raf(f)); };
  window.__paso = (ms) => { reloj += ms; const q = cola; cola = []; q.forEach((f) => f(reloj)); };
  window.__leer = () => {
    const s = document.querySelector('[data-work-follower]') || [...document.querySelectorAll('div')].find((e) => typeof e.className === 'string' && e.className.includes('z-[9999]') && e.className.includes('will-change-transform'));
    if (!s) return null;
    const M = (e) => new DOMMatrixReadOnly(getComputedStyle(e).transform);
    const f = M(s), propia = s.querySelector('.work__pill');
    const giro = propia || s.firstElementChild, cartel = propia || giro.children[1];
    let m = M(giro); if (!propia) m = m.multiply(M(cartel));
    const r = cartel.getBoundingClientRect();
    return { x: f.e, y: f.f, rot: Math.atan2(m.b - m.c, m.a + m.d) * 180 / Math.PI, a: m.a, b: m.b, c: m.c, d: m.d, op: +getComputedStyle(s).opacity * +getComputedStyle(cartel).opacity, w: r.width, h: r.height, abajo: r.bottom, cx: r.left + r.width / 2, txt: cartel.textContent };
  };
})()`;
interface Lectura {
  t: number;
  mx: number;
  my: number;
  x: number;
  y: number;
  rot: number;
  a: number;
  b: number;
  c: number;
  d: number;
  op: number;
  w: number;
  h: number;
  abajo: number;
  cx: number;
  txt: string;
}
type Ventana = Window & {
  __manual(): void;
  __auto(): void;
  __paso(ms: number): void;
  __leer(): Omit<Lectura, 't' | 'mx' | 'my'> | null;
};

async function abrir(b: Browser, url: string): Promise<{ page: Page; z: Zona; cerrar: () => Promise<void> }> {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.addInitScript(RELOJ);
  await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
  await page.waitForTimeout(url === REF ? 4500 : 3800);
  const sel = url === REF ? 'a[data-cursor-text]' : '.work__figure';
  // Dos veces: al llegar, las figuras se mueven unos px mientras entran.
  for (let i = 0; i < 2; i++) {
    await page.evaluate((s) => {
      const f = [...document.querySelectorAll(s)].find((e) => e.getBoundingClientRect().width > 300)!;
      window.scrollTo({ top: f.getBoundingClientRect().bottom + scrollY - 480, behavior: 'instant' });
    }, sel);
    await page.waitForTimeout(1300);
  }
  const z = await page.evaluate((s) => {
    const f = [...document.querySelectorAll(s)]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 300);
    return { izq: f[0]!.left, abajo: f[0]!.bottom, hueco: f[1]!.top - f[0]!.bottom, ancho: f[0]!.width };
  }, sel);
  if (Math.abs(z.abajo - 480) > 10 || z.ancho < 800) throw new Error(`encuadre raro: ${JSON.stringify(z)}`);
  await page.mouse.move(z.izq - 200, z.abajo - 200);
  await page.waitForTimeout(1200);
  return { page, z, cerrar: () => ctx.close() };
}

async function recorrer(
  page: Page,
  z: Zona,
  hz: number,
  foto?: (i: number, t: number) => Promise<void>,
): Promise<Lectura[]> {
  const out: Lectura[] = [];
  const ms = 1000 / hz;
  await page.evaluate(() => (window as unknown as Ventana).__manual());
  let previo = '';
  for (let i = 0; i * ms <= FIN; i++) {
    const [mx, my] = cursor(i * ms, z);
    if (`${mx},${my}` !== previo) await page.mouse.move(mx, my);
    previo = `${mx},${my}`;
    const l = await page.evaluate((d) => {
      const w = window as unknown as Ventana;
      w.__paso(d);
      return w.__leer();
    }, ms);
    if (l) out.push({ t: i * ms, mx, my, ...l });
    if (foto) await foto(i, i * ms);
  }
  await page.evaluate(() => (window as unknown as Ventana).__auto());
  return out;
}

// ---------------------------------------------------------------- análisis
const CON_BACK: Record<string, Ease> = {
  ...EASES,
  ...Object.fromEntries(
    ['back.out(1.4)', 'back.out(1.7)', 'back.out(2)'].map((n) => [n, gsap.parseEase(n) as Ease]),
  ),
};
function mejorEase(pts: Punto[], s0: number, d0: number): string {
  const r = Object.entries(CON_BACK)
    .map(([n, e]) => ({ n, ...ajustarNombrado(pts, e, s0, d0) }))
    .sort((p, q) => p.err - q.err)[0]!;
  return `${r.d.toFixed(0)} ms ${r.n} (RMS ${r.err.toFixed(4)})`;
}
const pct = (xs: number[], p: number): number =>
  [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) * p)]!;
/** Tamaño aparente: raíz del área del cartel frente a su área final. */
const esc = (l: Lectura): number => Math.sqrt(Math.abs(l.a * l.d - l.b * l.c));

function analizar(n: string, ls: Lectura[], z: Zona, hz: number): Record<string, string> {
  const v = (t0: number, t1: number): Lectura[] => ls.filter((l) => l.t >= t0 && l.t < t1);
  const salto = v(1800, 3000);
  const x0 = z.izq + 250;
  const seguir = mejorEase(
    salto.filter((l) => l.t < 2700).map((l) => [l.t - 1800, (l.x - x0) / 450]),
    0,
    600,
  );
  const lag = (q: Lectura[]): number[] => q.map((l) => Math.hypot(l.mx - l.x, l.my - l.y));
  const quieto = v(2900, 2999).at(-1)!;
  const entra = v(600, 1300);
  const sale = v(9100 - 700, 9700);
  const dist = (l: Lectura): number => Math.max(0, z.izq - l.mx);
  const visible = (l: Lectura): boolean => esc(l) * l.op > 0.05;
  const asoma = v(9700, 10_400).find(visible);
  const seVa = [...sale].reverse().find(visible);
  const estira = (q: Lectura[]): number =>
    Math.max(
      ...q.map((l) => {
        // Valores singulares de la matriz: cuánto se deforma el cartel sin contar el giro.
        const s1 = l.a * l.a + l.b * l.b + l.c * l.c + l.d * l.d;
        const det = Math.abs(l.a * l.d - l.b * l.c);
        const r = Math.sqrt(Math.max(0, s1 * s1 - 4 * det * det));
        return Math.sqrt((s1 + r) / Math.max(1e-9, s1 - r));
      }),
    );
  const cruceMin = Math.min(...v(13_000, 13_700).map((l) => esc(l) * l.op));
  const s0 = sale.find((l) => l.mx < z.izq)?.t ?? NaN;
  return {
    variante: `${n} a ${hz} Hz`,
    caja: `${quieto.w.toFixed(1)}×${quieto.h.toFixed(1)}`,
    desfase: `centrada (${(quieto.cx - quieto.mx).toFixed(1)}), ${(quieto.my - quieto.abajo).toFixed(1)} px encima`,
    seguimiento: seguir,
    'retraso lento': `${med(lag(v(3300, 5000))).toFixed(1)} px`,
    'retraso rápido': `${med(lag(v(5600, 7800))).toFixed(0)} px (p95 ${pct(lag(v(5600, 7800)), 0.95).toFixed(0)})`,
    'inclinación lento': `${Math.max(...v(3300, 5000).map((l) => Math.abs(l.rot))).toFixed(1)}°`,
    'inclinación rápido': `${Math.max(...v(5600, 7800).map((l) => Math.abs(l.rot))).toFixed(1)}°`,
    'estirado rápido': `×${estira(v(5600, 7800)).toFixed(2)}`,
    aparece: `${asoma ? `a ${dist(asoma).toFixed(0)} px del borde` : 'no'} · escala ${mejorEase(
      entra.map((l) => [l.t - 600, esc(l)]),
      0,
      350,
    )}, máx ${Math.max(...entra.map(esc)).toFixed(2)} · opacidad mín ${Math.min(...entra.filter((l) => esc(l) > 0.3).map((l) => l.op)).toFixed(2)}`,
    desaparece: `deja de verse a ${seVa ? dist(seVa).toFixed(0) : '?'} px, ${seVa ? (seVa.t - s0).toFixed(0) : '?'} ms tras salir · ${mejorEase(
      sale.filter((l) => l.t >= s0 - 50 && l.t < s0 + 600).map((l) => [l.t - s0, 1 - Math.min(1, esc(l))]),
      0,
      250,
    )}`,
    'entre proyectos': `baja a ${(cruceMin * 100).toFixed(0)} % · texto ${JSON.stringify([...new Set(ls.filter(visible).map((l) => l.txt.trim().toUpperCase()))])}`,
  };
}

const guardian = setTimeout(() => {
  console.error('FATAL: tope de tiempo');
  process.exit(1);
}, 280_000);
try {
  mkdirSync(OUT, { recursive: true });
  const pv = startPreview(PUERTO);
  await new Promise((r) => setTimeout(r, 1200));
  const sitios: Array<[string, string]> = [
    ['referencia', REF],
    ['nuestro', pv.url],
  ];
  const b = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());

  if (SOLO === '' || SOLO === 'medir') {
    // Con reloj propio la carga del equipo no cambia el resultado: las dos van a la vez.
    const todo = await Promise.all(
      sitios.map(async ([n, url]) => {
        const { page, z, cerrar } = await abrir(b, url);
        const r60 = await recorrer(page, z, 60);
        await page.mouse.move(z.izq - 200, z.abajo - 200);
        await page.waitForTimeout(1500);
        const r144 = await recorrer(page, z, 144);
        await cerrar();
        return { n, z, r60, r144 };
      }),
    );
    writeFileSync(resolve('recon', 'pastilla.json'), JSON.stringify(todo));
    for (const q of todo) {
      say(`\n== ${q.n} == hueco entre proyectos ${q.z.hueco.toFixed(0)} px`);
      const f = analizar(q.n, q.r60, q.z, 60);
      const g = analizar(q.n, q.r144, q.z, 144);
      for (const k of Object.keys(f))
        if (k !== 'variante') say(`  ${k.padEnd(19)} ${f[k]}${f[k] === g[k] ? '' : `   | 144 Hz: ${g[k]}`}`);
    }
    const ref = todo[0]!;
    say('\n== diferencia con la referencia, cuadro a cuadro (60 / 144 Hz) ==');
    for (const q of todo.slice(1)) {
      const d = (hz: 'r60' | 'r144', fn: (l: Lectura, z: Zona) => number): number => {
        const k = Math.min(q[hz].length, ref[hz].length);
        let s = 0;
        let c = 0;
        for (let i = 0; i < k; i++) {
          if (ref[hz][i]!.t >= 12_600) break; // después, el recorrido depende del hueco entre proyectos
          s += (fn(q[hz][i]!, q.z) - fn(ref[hz][i]!, ref.z)) ** 2;
          c++;
        }
        return Math.sqrt(s / c);
      };
      const par = (fn: (l: Lectura, z: Zona) => number, u: string): string =>
        `${d('r60', fn).toFixed(3)} / ${d('r144', fn).toFixed(3)}${u}`;
      say(
        `  ${q.n}: posición ${par((l, z) => l.x - z.izq, ' px')} · giro ${par((l) => (esc(l) > 0.05 ? l.rot : 0), '°')} · tamaño ${par((l) => esc(l) * l.op, '')}`,
      );
    }
    writeFileSync(resolve('recon', 'pastilla.txt'), L.join('\n') + '\n');
  }

  if (SOLO === 'hz') {
    // 1) Pantalla simulada: mismo recorrido a varias cadencias exactas, comparado en el mismo ms.
    const giros = await Promise.all(
      [30, 60, 90, 144].map(async (hz) => {
        const { page, z, cerrar } = await abrir(b, pv.url);
        const ls = await recorrer(page, z, hz);
        await cerrar();
        return { hz, ls };
      }),
    );
    const enT = (ls: Lectura[], t: number): number => {
      const i = Math.max(
        1,
        ls.findIndex((l) => l.t >= t),
      );
      const p = ls[i - 1]!;
      const q = ls[i]!;
      return p.rot + ((q.rot - p.rot) * (t - p.t)) / (q.t - p.t);
    };
    const maxEn = (ls: Lectura[], t0: number, t1: number): number =>
      Math.max(...ls.filter((l) => l.t >= t0 && l.t < t1).map((l) => Math.abs(l.rot)));
    const base = giros.at(-1)!.ls;
    say('== inclinación a distintas cadencias (pantalla simulada) ==');
    for (const { hz, ls } of giros) {
      let s = 0;
      let n = 0;
      // Hasta 9.1 s: movimiento continuo y saltos dentro de la figura, sin contar la entrada.
      for (let t = 1300; t < 9100; t += 10, n++) s += (enT(ls, t) - enT(base, t)) ** 2;
      const rms = Math.sqrt(s / n);
      const lento = maxEn(ls, 3300, 5000);
      const rapido = maxEn(ls, 5600, 7800);
      const tope = Math.max(...ls.map((l) => Math.abs(l.rot)));
      const ok = tope <= 7.01 && (hz < 60 || (rms < 0.4 && Math.abs(rapido - maxEn(base, 5600, 7800)) < 0.3));
      if (!ok) process.exitCode = 1;
      say(
        `  ${ok ? 'OK  ' : 'FAIL'} ${String(hz).padStart(3)} Hz: lento ${lento.toFixed(2)}° · rápido ${rapido.toFixed(2)}° · máximo ${tope.toFixed(2)}° · RMS contra 144 Hz ${rms.toFixed(2)}°`,
      );
    }
    // 2) A velocidad real, en serie: la pantalla del equipo y la misma con los cuadros a 60/s.
    say('== a velocidad real ==');
    for (const n of [0, 60]) {
      const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      if (n > 0)
        await page.addInitScript(`(() => {
          const raf = window.requestAnimationFrame.bind(window); let sig = 0, ult = -1;
          const espera = (f) => raf((t) => { if (t === ult) return f(t); if (t < sig) return espera(f); ult = t; sig = Math.max(sig + 1000 / ${n}, t - 1000 / ${n}); f(t); });
          window.requestAnimationFrame = espera;
        })()`);
      await page.goto(pv.url, { waitUntil: 'load' });
      await page.waitForTimeout(3800);
      await page.evaluate(() => {
        const f = document.querySelector('.work__figure')!;
        window.scrollTo({ top: f.getBoundingClientRect().bottom + scrollY - 480, behavior: 'instant' });
      });
      await page.waitForTimeout(1500);
      const z = await page.evaluate(() => {
        const r = document.querySelector('.work__figure')!.getBoundingClientRect();
        const w = window as unknown as { __g: Array<[number, number]> };
        w.__g = [];
        const p = document.querySelector('.work__pill')!;
        const f = (): void => {
          const m = new DOMMatrixReadOnly(getComputedStyle(p).transform);
          w.__g.push([performance.now(), (Math.atan2(m.b, m.a) * 180) / Math.PI]);
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
        return { izq: r.left, abajo: r.bottom, hueco: 0 };
      });
      const t0 = Date.now();
      for (let t = 0; t < 5600; t = Date.now() - t0) await page.mouse.move(...cursor(5400 + (t % 2400), z));
      const g = (
        await page.evaluate(() => (window as unknown as { __g: Array<[number, number]> }).__g)
      ).slice(30);
      const d = g.slice(1).map((x, i) => x[0] - g[i]![0]);
      // Pico de cada medio vaivén (400 ms): la mediana no depende de un tirón suelto.
      const picos: number[] = [];
      for (let t = g[0]![0] + 400; t < g.at(-1)![0] - 400; t += 400)
        picos.push(Math.max(...g.filter((x) => x[0] >= t && x[0] < t + 400).map((x) => Math.abs(x[1]))));
      say(
        `  ${(1000 / (d.reduce((a, x) => a + x, 0) / d.length)).toFixed(0)} cuadros/s: pico mediano ${med(picos).toFixed(2)}° · máximo ${Math.max(...g.map((x) => Math.abs(x[1]))).toFixed(2)}°`,
      );
      await ctx.close();
    }
    writeFileSync(resolve('recon', 'pastilla-hz.txt'), L.join('\n') + '\n');
  }

  if (SOLO === 'fps') {
    // A velocidad real y en serie. Cuenta cuadros y layouts mientras el cursor no para.
    for (const [n, url] of sitios) {
      const { page, z, cerrar } = await abrir(b, url);
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Performance.enable');
      const metr = async (): Promise<Record<string, number>> =>
        Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
      await page.evaluate(() => {
        const w = window as unknown as { __c: number[] };
        w.__c = [];
        const f = (): void => {
          w.__c.push(performance.now());
          requestAnimationFrame(f);
        };
        f();
      });
      const m0 = await metr();
      const t0 = Date.now();
      for (let t = 0; t < 6000; t = Date.now() - t0) {
        const [x, y] = cursor(5400 + (t % 6800), z);
        await page.mouse.move(x, y);
      }
      const m1 = await metr();
      const c = await page.evaluate(() => (window as unknown as { __c: number[] }).__c);
      const d = c.slice(1).map((x, i) => x - c[i]!);
      const largos = d.filter((x) => x > 17.5).length;
      say(
        `${n.padEnd(11)} ${(1000 / med(d)).toFixed(0)} cuadros/s (mediana ${med(d).toFixed(1)} ms, p99 ${pct(d, 0.99).toFixed(1)}, peor ${Math.max(...d).toFixed(0)}) · cuadros por debajo de 60/s: ${largos} de ${d.length} · layouts ${m1.LayoutCount! - m0.LayoutCount!} (${((m1.LayoutDuration! - m0.LayoutDuration!) * 1000).toFixed(1)} ms)`,
      );
      await cerrar();
    }
    writeFileSync(resolve('recon', 'pastilla-fps.txt'), L.join('\n') + '\n');
  }

  if (SOLO === 'video') {
    const TMP = join(OUT, 'tmp');
    const paneles = await Promise.all(
      sitios.map(async ([n, url]) => {
        const dir = join(TMP, n);
        mkdirSync(dir, { recursive: true });
        const { page, z, cerrar } = await abrir(b, url);
        // Playwright no pinta el cursor: se dibuja una cruz donde está.
        await page.evaluate(() => {
          const c = document.createElement('div');
          c.id = '__cur';
          c.style.cssText =
            'position:fixed;left:-9px;top:-9px;width:18px;height:18px;border:2px solid #fff;border-radius:50%;background:#0008;z-index:99999;pointer-events:none';
          document.body.append(c);
          addEventListener(
            'mousemove',
            (e) => (c.style.transform = `translate(${e.clientX}px,${e.clientY}px)`),
            true,
          );
        });
        const cuadros: string[] = [];
        // Se anima a 144 Hz, la pantalla de Javier, y se captura el cuadro más cercano a cada 1/60 s: a
        // 60 Hz la referencia inclina el doble de lo que él ve.
        await recorrer(page, z, 144, async (i, t) => {
          if (t < (cuadros.length * 1000) / 60 - 3.5) return;
          const ruta = join(dir, `${i}.jpg`);
          writeFileSync(
            ruta,
            await page.screenshot({
              type: 'jpeg',
              quality: 80,
              animations: 'allow',
              clip: { x: Math.max(0, z.izq - 260), y: 100, width: 1100, height: 720 },
            }),
          );
          cuadros.push(ruta);
        });
        await cerrar();
        return { rotulo: n.toUpperCase(), cuadros };
      }),
    );
    const versiones = [
      ['pastilla-60fps', 1],
      ['pastilla-60fps-ralenti-x4', 4],
    ] as const;
    const montar = async ([nombre, k]: (typeof versiones)[number]): Promise<void> => {
      const ruta = join(OUT, `${nombre}.webm`);
      await ladoALadoWebm(
        b,
        paneles.map((p) => ({
          ...p,
          cuadros: k === 1 ? p.cuadros : p.cuadros.flatMap((c) => Array<string>(k).fill(c)),
        })),
        ruta,
        480,
      );
      say(`${nombre}: ${await comprobarWebm(b, ruta)}`);
    };
    await Promise.all(versiones.map(montar));
    rmSync(TMP, { recursive: true });
  }
  pv.stop();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  clearTimeout(guardian);
  process.exit(process.exitCode ?? 0);
}
