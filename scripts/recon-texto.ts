// scripts/recon-texto.ts — ¿qué pasa EXACTAMENTE cuando entra el texto de una sección en la
// referencia?
//
// Javier lo describe a ojo —texto, recuadro, destello naranja, blanco, naranja, texto limpio— y
// avisa de que es demasiado rápido para fiarse de esa lectura. Así que no se reconstruye de la
// descripción: se mide.
//
// La técnica es la que funcionó con el preloader (`recon-spinner2.ts`): **muestrear estilos
// calculados dentro de la página**, no capturar pantallas. Motivos, todos aprendidos a golpes en
// este proyecto:
//   · la ráfaga de capturas contra la referencia llega a 8 fps, y un efecto de medio segundo se
//     queda en cuatro fotogramas;
//   · `recordVideo` de Playwright deja su página a medias (medido: el hero no llega a pintar);
//   · y un muestreo por rAF va a 60 Hz, ve el orden real y además da los VALORES —colores,
//     transformaciones, clip-path— en vez de hacer que los adivine el ojo.
//
// Dos fases: DESCUBRIR la estructura del bloque de texto (incluidos pseudo-elementos, que es
// donde suele vivir un "recuadro") y GRABAR la línea de tiempo de sus propiedades mientras entra.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { RELOJ_LENTO } from './lib/video.ts';

const URL = 'https://good-fella.com/';
const OUT = resolve('recon');
/** Cuánto se graba tras disparar la entrada. El efecto cabe de sobra. */
const GRABAR_MS = 2600;

const TOPE_MS = 6 * 60 * 1000;
const guardian = setTimeout(() => {
  console.error(`FATAL: la sonda pasó de ${TOPE_MS / 1000}s. Se corta para no dejar huérfanos.`);
  process.exit(1);
}, TOPE_MS);
guardian.unref?.();

const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

/** Propiedades que puede tocar un efecto de entrada de texto. Se muestrean todas. */
const PROPS = [
  'opacity',
  'transform',
  'clipPath',
  'backgroundColor',
  'color',
  'width',
  'height',
  'visibility',
  'filter',
  'mixBlendMode',
  'transformOrigin',
];

interface Muestra {
  t: number;
  v: Record<string, Record<string, string>>;
}

// ------------------------------------------------------------------ modo --h1 (exp-aktiv, Fase 2)
// El H1 del hero no entra por scroll sino al cargar, tras el preloader: hay que muestrear DESDE el
// arranque del documento. Se registran las dos líneas (`data-line` 0 y 1) y se mide el desfase
// entre ellas de dos formas independientes: por eventos (arranques, giro, retiradas) y alineando
// las curvas completas de scaleX con interpolación, que no depende de la cadencia del monitor
// (en esta máquina va a 48 Hz: una muestra cada 20.8 ms).
/** Cuánto se estira el reloj en el modo --h1. Con ×6 el monitor de 48 Hz da ~3.5 ms de resolución. */
const LENTO_H1 = 6;

interface MuestraH1 {
  t: number;
  l: Array<{ b: number; f: number; o: number; ob: string } | null>;
}

async function modoH1(corridas: number): Promise<void> {
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  say('== ENTRADA DEL H1 DE LA REFERENCIA · líneas data-line 0 y 1 ==');
  say(
    `   muestreo por rAF desde el arranque del documento · reloj ×${LENTO_H1} más lento (tiempos ya devueltos a tiempo de animación) · ${corridas} corridas`,
  );
  const resumen: number[][] = [];
  for (let c = 0; c < corridas; c++) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    // Reloj lento ANTES que todo: GSAP lee Date.now() y lo hace al cargar. El muestreo de abajo usa
    // el mismo performance.now() escalado, así que los tiempos salen en tiempo de ANIMACIÓN.
    await page.addInitScript(RELOJ_LENTO(LENTO_H1));
    await page.addInitScript(() => {
      const w = window as unknown as { __h1: unknown[]; __fin?: boolean };
      w.__h1 = [];
      let vista = false;
      const escala = (el: Element | null): number => {
        if (!el) return -1;
        const m = getComputedStyle(el).transform;
        if (m === 'none') return 1;
        return parseFloat(m.slice(7).split(',')[0] ?? '1');
      };
      const paso = (): void => {
        const lineas = [0, 1].map((i) => {
          const l = document.querySelector(`h1 [data-line="${i}"]`);
          if (!l) return null;
          const b = l.querySelector('[data-brand-rect]');
          return {
            b: escala(b),
            f: escala(l.querySelector('[data-fg-rect]')),
            o: parseFloat(getComputedStyle(l.querySelector('[data-line-inner]')!).opacity),
            ob: b ? getComputedStyle(b).transformOrigin : '',
          };
        });
        w.__h1.push({ t: performance.now(), l: lineas });
        // Fin: la línea 1 ya cubrió (acento > 0.9) y se retiró del todo, más un margen.
        const l1 = lineas[1];
        if (l1 && l1.b > 0.9) vista = true;
        if (vista && l1 && l1.b < 0.002 && l1.o > 0.99) {
          setTimeout(() => (w.__fin = true), 300);
          return;
        }
        requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    });
    await page.goto(URL, { waitUntil: 'load', timeout: 90_000 });
    await page.bringToFront();
    await page.waitForFunction(() => (window as unknown as { __fin?: boolean }).__fin === true, null, {
      timeout: 180_000,
      polling: 500,
    });
    const ms = (await page.evaluate(() => (window as unknown as { __h1: unknown[] }).__h1)) as MuestraH1[];
    await ctx.close();

    const serie = (i: number, k: 'b' | 'f' | 'o'): Array<[number, number]> =>
      ms.filter((m) => m.l[i]).map((m) => [m.t, m.l[i]![k]] as [number, number]);
    // Instante (interpolado) en que una serie cruza un umbral en una dirección, a partir de `desde`.
    const cruce = (s: Array<[number, number]>, u: number, sube: boolean, desde = 0): number => {
      for (let j = 1; j < s.length; j++) {
        const [t0, v0] = s[j - 1]!;
        const [t1, v1] = s[j]!;
        if (t1 < desde) continue;
        if (sube ? v0 < u && v1 >= u : v0 > u && v1 <= u) return t0 + ((u - v0) / (v1 - v0)) * (t1 - t0);
      }
      return NaN;
    };
    const eventos = (i: number): Record<string, number> => {
      const b = serie(i, 'b');
      const f = serie(i, 'f');
      const o = serie(i, 'o');
      const bIni = cruce(b, 0.01, true);
      return {
        'acento arranca (0.01)': bIni,
        'acento a la mitad': cruce(b, 0.5, true),
        'fondo arranca (0.01)': cruce(f, 0.01, true),
        'fondo a la mitad': cruce(f, 0.5, true),
        'texto se enciende (giro)': cruce(o, 0.5, true),
        'fondo sale a la mitad': cruce(f, 0.5, false, bIni + 300),
        'acento sale a la mitad': cruce(b, 0.5, false, bIni + 300),
        'acento termina (0.01)': cruce(b, 0.01, false, bIni + 300),
      };
    };
    const e0 = eventos(0);
    const e1 = eventos(1);
    say('');
    say(
      `-- corrida ${c + 1}: ${ms.length} muestras · cadencia mediana ${(() => {
        const d = ms
          .slice(1)
          .map((m, j) => m.t - ms[j]!.t)
          .sort((a, b) => a - b);
        return d[Math.floor(d.length / 2)]!.toFixed(1);
      })()} ms`,
    );
    say('   evento                       línea 0 (ms, rel. a su arranque)   línea 1 − línea 0 (ms)');
    const difs: number[] = [];
    for (const k of Object.keys(e0)) {
      const d = e1[k]! - e0[k]!;
      if (Number.isFinite(d)) difs.push(d);
      say(
        `   ${k.padEnd(28)} ${(e0[k]! - e0['acento arranca (0.01)']!).toFixed(1).padStart(10)}            ${d.toFixed(1).padStart(10)}`,
      );
    }
    // Alineación de curvas: el desfase que minimiza la diferencia entre la línea 1 y la 0 movida.
    const alinear = (k: 'b' | 'f'): number => {
      const s0 = serie(0, k);
      const s1 = serie(1, k);
      const en = (t: number): number => {
        if (t <= s0[0]![0]) return s0[0]![1];
        for (let j = 1; j < s0.length; j++)
          if (s0[j]![0] >= t) {
            const [ta, va] = s0[j - 1]!;
            const [tb, vb] = s0[j]!;
            return va + ((t - ta) / (tb - ta)) * (vb - va);
          }
        return s0[s0.length - 1]![1];
      };
      let mejor = 0;
      let err = Infinity;
      for (let d = 0; d <= 400; d += 0.5) {
        let e = 0;
        for (const [t, v] of s1) e += Math.abs(v - en(t - d));
        if (e < err) {
          err = e;
          mejor = d;
        }
      }
      return mejor;
    };
    const aB = alinear('b');
    const aF = alinear('f');
    say(`   alineación de curvas: acento ${aB.toFixed(1)} ms · fondo ${aF.toFixed(1)} ms`);
    say(
      `   origen de la barra de acento al empezar / al final: ${ms.find((m) => m.l[0])?.l[0]?.ob} / ${ms[ms.length - 1]?.l[0]?.ob}`,
    );
    resumen.push([aB, aF, ...difs]);
  }
  const todos = resumen.flat().sort((a, b) => a - b);
  const med = todos[Math.floor(todos.length / 2)]!;
  say('');
  say(
    `== DESFASE ENTRE LÍNEAS: mediana ${med.toFixed(1)} ms · rango ${todos[0]!.toFixed(1)}–${todos[todos.length - 1]!.toFixed(1)} ms (${todos.length} estimaciones) ==`,
  );
  writeFileSync(join(OUT, 'texto-entrada-h1.txt'), L.join('\n'), 'utf8');
  say(`Guardado en ${join(OUT, 'texto-entrada-h1.txt')}`);
  await browser.close();
}

if (process.argv.includes('--h1')) {
  try {
    mkdirSync(OUT, { recursive: true });
    await modoH1(3);
  } catch (e) {
    console.error('FATAL:', e);
    process.exitCode = 1;
  } finally {
    process.exit(process.exitCode ?? 0);
  }
}

try {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(URL, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  await page.waitForTimeout(9000);

  // ---------------------------------------------------------------- 1. descubrir
  const mapa = (await page.evaluate(`(() => {
    const fuera = [];
    const vistos = new Set();
    for (const el of document.querySelectorAll('h1, h2, h3, [class*=title], [class*=heading]')) {
      const r = el.getBoundingClientRect();
      if (r.width < 40 || r.height < 10) continue;
      const texto = (el.textContent || '').trim().slice(0, 48);
      if (!texto || vistos.has(texto)) continue;
      vistos.add(texto);
      const antes = getComputedStyle(el, '::before');
      const despues = getComputedStyle(el, '::after');
      const pseudo = (p) => ({
        content: p.content,
        bg: p.backgroundColor,
        w: p.width,
        h: p.height,
        transform: p.transform,
        opacity: p.opacity,
        position: p.position,
      });
      fuera.push({
        tag: el.tagName,
        cls: el.className && el.className.toString().slice(0, 80),
        texto,
        yPagina: Math.round(r.top + window.scrollY),
        enPantalla: r.top < innerHeight && r.bottom > 0,
        hijos: Array.from(el.children).map((c) => c.tagName + '.' + (c.className || '').toString().slice(0, 40)).slice(0, 6),
        before: pseudo(antes),
        after: pseudo(despues),
        overflow: getComputedStyle(el).overflow,
        clip: getComputedStyle(el).clipPath,
      });
    }
    return fuera;
  })()`)) as Array<Record<string, unknown>>;

  say('== ESTRUCTURA DE LOS BLOQUES DE TEXTO DE LA REFERENCIA ==');
  for (const m of mapa) {
    say(
      `   ${String(m.tag).padEnd(3)} y=${String(m.yPagina).padStart(6)} ${m.enPantalla ? '(en pantalla)' : '             '} "${m.texto}"`,
    );
    say(`       clases: ${m.cls}`);
    if (Array.isArray(m.hijos) && m.hijos.length) say(`       hijos:  ${m.hijos.join(' · ')}`);
    const b = m.before as Record<string, string>;
    const a = m.after as Record<string, string>;
    if (b.content !== 'none') say(`       ::before ${JSON.stringify(b)}`);
    if (a.content !== 'none') say(`       ::after  ${JSON.stringify(a)}`);
    if (m.clip !== 'none') say(`       clip-path: ${m.clip}`);
  }
  say('');

  // ---------------------------------------------------------------- 2. grabar la entrada
  // Se elige el primer bloque que AÚN NO haya entrado en pantalla: el efecto se dispara una vez.
  const objetivo = (mapa.find((m) => !m.enPantalla) ?? mapa[mapa.length - 1]) as Record<string, unknown>;
  say(`== LÍNEA DE TIEMPO DE LA ENTRADA · objetivo: "${objetivo.texto}" (y=${objetivo.yPagina}) ==`);
  say(`   muestreo por requestAnimationFrame · ${GRABAR_MS} ms`);
  say('');

  const datos = (await page.evaluate(
    `(({ texto, props, ms }) => new Promise((resolve) => {
    const raiz = Array.from(document.querySelectorAll('h1, h2, h3, [class*=title], [class*=heading]'))
      .find((e) => (e.textContent || '').trim().slice(0, 48) === texto);
    if (!raiz) return resolve({ error: 'no se encontró el objetivo' });

    // Se vigila la raíz, sus descendientes y los pseudo-elementos de cada uno: el "recuadro"
    // puede ser cualquiera de las tres cosas.
    const nodos = [raiz, ...Array.from(raiz.querySelectorAll('*'))].slice(0, 24);
    const etiqueta = (el, i) => i === 0 ? 'raiz' : (el.tagName + '#' + i + '.' + (el.className || '').toString().trim().split(/\\s+/)[0] || '').slice(0, 34);

    const muestras = [];
    const leer = () => {
      const v = {};
      nodos.forEach((el, i) => {
        for (const [suf, pseudo] of [['', null], ['::before', '::before'], ['::after', '::after']]) {
          const cs = getComputedStyle(el, pseudo);
          if (pseudo && cs.content === 'none') continue;
          const o = {};
          for (const p of props) o[p] = cs[p];
          if (pseudo) o.content = cs.content;
          v[etiqueta(el, i) + suf] = o;
        }
      });
      return v;
    };

    // El disparo: se lleva el bloque a pantalla. Se graba desde ANTES para tener el estado de
    // partida, que es justo lo que se pierde si uno mira cuando ya ha empezado.
    const t0 = performance.now();
    muestras.push({ t: 0, v: leer() });
    raiz.scrollIntoView({ behavior: 'instant', block: 'center' });
    const paso = () => {
      const t = performance.now() - t0;
      muestras.push({ t, v: leer() });
      if (t < ms) requestAnimationFrame(paso);
      else resolve({ muestras });
    };
    requestAnimationFrame(paso);
  }))(${JSON.stringify({ texto: objetivo.texto, props: PROPS, ms: GRABAR_MS })})`,
  )) as { muestras?: Muestra[]; error?: string };

  if (datos.error || !datos.muestras) {
    say(`   ERROR: ${datos.error}`);
  } else {
    const ms = datos.muestras;
    say(`   ${ms.length} muestras en ${ms[ms.length - 1]!.t.toFixed(0)} ms`);
    say('');
    // Se reporta solo lo que CAMBIA: una tabla de valores constantes no dice nada.
    const claves = new Set<string>();
    for (const m of ms) for (const k of Object.keys(m.v)) claves.add(k);
    for (const k of [...claves].sort()) {
      for (const p of [...PROPS, 'content']) {
        const serie = ms.map((m) => ({ t: m.t, val: m.v[k]?.[p] }));
        const definidos = serie.filter((s) => s.val !== undefined);
        if (definidos.length === 0) continue;
        const distintos = [...new Set(definidos.map((s) => s.val))];
        if (distintos.length < 2) continue;
        say(`   ${k} · ${p}`);
        let anterior: string | undefined;
        for (const s of definidos) {
          if (s.val === anterior) continue;
          anterior = s.val;
          say(`       ${s.t.toFixed(0).padStart(6)} ms   ${String(s.val).slice(0, 96)}`);
        }
      }
    }
    writeFileSync(join(OUT, 'texto-entrada.json'), JSON.stringify(datos.muestras), 'utf8');
  }

  writeFileSync(join(OUT, 'texto-entrada.txt'), L.join('\n'), 'utf8');
  say('');
  say(`Guardado en ${join(OUT, 'texto-entrada.txt')}`);
  await ctx.close();
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
