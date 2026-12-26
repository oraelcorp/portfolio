// scripts/medir-hero-cajas.ts — posiciones del hero, referencia frente a nuestro. SOLO MIDE.
// Experimento exp-aktiv, Fase 4. Uso: npm run verify -- medir-hero-cajas
//
// A 1440 / 1024 / 390 (y 320 para el borde del H1) se mide, con la entrada ya terminada:
//   · la caja de TINTA de h1, subtítulo, botones y clientes — unión de los rectángulos del texto,
//     o de los botones/logos —, no la del contenedor: los contenedores de uno y otro sitio no se
//     reparten igual y su caja no dice dónde está lo que se ve;
//   · los huecos entre ellas y hasta el borde inferior del hero;
//   · cuerpo y alto de línea del subtítulo, y cómo se parten sus líneas;
//   · el ancho de cada línea del H1 y lo que le queda hasta el borde derecho.
// Las PROPUESTAS se miden inyectando CSS en el HTML servido (no se toca el código): subtítulo con
// el cuerpo de la referencia, `text-wrap: pretty`, y un tope del H1 que garantiza el margen.
// Mandos (añadidos al aplicar la Fase 4): `ANCHOS=600x960,768x1024` · `VARIANTES=0` (sin CSS
// inyectado) · `SALIDA=hero-cajas-tablet` (nombre de recon/*.txt|json y de la carpeta de capturas)
// · `MOVIL_HASTA=1024` (emula móvil táctil por debajo de ese ancho; por defecto 600).
import { chromium, type Browser, type Page } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';

const REF = 'https://good-fella.com/';
const PUERTO = 4297;
const SALIDA = process.env.SALIDA ?? 'hero-cajas';
const OUT = resolve('screenshots', SALIDA);
const CON_VARIANTES = process.env.VARIANTES !== '0';
const MOVIL_HASTA = Number(process.env.MOVIL_HASTA ?? 600);
const ANCHOS: Array<[number, number]> = process.env.ANCHOS
  ? process.env.ANCHOS.split(',').map((x) => x.split('x').map(Number) as [number, number])
  : [
      [1440, 900],
      [1024, 768],
      [390, 844],
      [320, 640],
    ];
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Caja {
  top: number;
  left: number;
  width: number;
  height: number;
}
interface Medida {
  navAbajo: number;
  padTop: number;
  vw: number;
  vh: number;
  hero: Caja;
  cajas: Record<'h1' | 'sub' | 'botones' | 'clientes', Caja | null>;
  h1: {
    px: number;
    lh: number;
    lineas: Array<{ texto: string; ancho: number; derecha: number }>;
    gutter: number;
  };
  sub: { px: number; lh: number; ls: string; lineas: string[] };
  desborde: number;
}

const SELECTORES = {
  ref: {
    hero: '[data-page-builder-section="heroSection"]',
    h1: '[data-page-builder-section="heroSection"] h1',
    sub: '[data-page-builder-section="heroSection"] h1 + p',
    botones: '[data-page-builder-section="heroSection"] h1 + p + div a',
    clientes: '[data-page-builder-section="heroSection"] div:has(> h1) + div > div > *',
    lineaH1: '[data-page-builder-section="heroSection"] h1 [data-line-inner]',
  },
  nuestro: {
    hero: '[data-section="hero"]',
    h1: '[data-hero-title]',
    sub: '[data-hero-sub]',
    botones: '[data-hero-actions] > *',
    clientes: '[data-hero-clients] > *',
    lineaH1: '[data-hero-title] [data-line]',
  },
};

/** Mide en la página. `S` son los selectores del sitio. */
async function medir(page: Page, S: (typeof SELECTORES)['ref']): Promise<Medida> {
  return page.evaluate((S) => {
    const caja = (r: { top: number; left: number; right: number; bottom: number } | null) =>
      r ? { top: r.top + scrollY, left: r.left, width: r.right - r.left, height: r.bottom - r.top } : null;
    const unir = (rs: DOMRect[]) => {
      const v = rs.filter((r) => r.width > 0 && r.height > 0);
      if (!v.length) return null;
      return {
        top: Math.min(...v.map((r) => r.top)),
        left: Math.min(...v.map((r) => r.left)),
        right: Math.max(...v.map((r) => r.right)),
        bottom: Math.max(...v.map((r) => r.bottom)),
      };
    };
    // Tinta de texto: un Range por nodo de texto (no por elemento: las líneas de SplitText son
    // bloques de ancho completo y su caja no es la del texto).
    const tintaTexto = (el: Element | null) => {
      if (!el) return null;
      const rs: DOMRect[] = [];
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (!n.textContent?.trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        rs.push(...r.getClientRects());
      }
      return unir(rs);
    };
    const elementos = (q: string) =>
      unir([...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()));
    const h1 = document.querySelector(S.h1)!;
    const sub = document.querySelector(S.sub);
    const hero = document.querySelector(S.hero)!.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const cs1 = getComputedStyle(h1);
    const cs2 = sub ? getComputedStyle(sub) : null;
    const lineasSub = sub
      ? [...sub.querySelectorAll('.split-line')].map((l) => (l.textContent ?? '').trim())
      : [];
    const gutter = parseFloat(getComputedStyle(document.querySelector(S.hero)!).paddingLeft) || 0;
    // Dónde acaba lo VISIBLE del nav: el borde inferior del botón "MENU" (los dos lo tienen).
    const menu = [...document.querySelectorAll('button, a')].find((e) => {
      const t = (e.textContent ?? '').trim().toUpperCase();
      return t.startsWith('MENU') && t.length < 20 && e.getClientRects().length > 0;
    });
    const navAbajo = menu ? menu.getBoundingClientRect().bottom : NaN;
    return {
      navAbajo,
      padTop: parseFloat(getComputedStyle(document.querySelector(S.hero)!).paddingTop) || 0,
      vw,
      vh: innerHeight,
      hero: caja(hero)!,
      cajas: {
        h1: caja(tintaTexto(h1)),
        sub: caja(tintaTexto(sub)),
        botones: caja(elementos(S.botones)),
        clientes: caja(elementos(S.clientes)),
      },
      h1: {
        px: parseFloat(cs1.fontSize),
        lh: parseFloat(cs1.lineHeight),
        gutter,
        lineas: [...document.querySelectorAll(S.lineaH1)].map((l) => {
          const r = tintaTexto(l)!;
          return { texto: (l.textContent ?? '').trim(), ancho: r.right - r.left, derecha: vw - r.right };
        }),
      },
      sub: {
        px: cs2 ? parseFloat(cs2.fontSize) : 0,
        lh: cs2 ? parseFloat(cs2.lineHeight) : 0,
        ls: cs2?.letterSpacing ?? '',
        lineas: lineasSub,
      },
      desborde: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    };
  }, S) as Promise<Medida>;
}

/** Dibuja las cajas medidas encima de la página para la captura. */
async function dibujar(page: Page, m: Medida): Promise<void> {
  await page.evaluate((m) => {
    const colores: Record<string, string> = {
      h1: '#ff2bd6',
      sub: '#00e5ff',
      botones: '#ffe600',
      clientes: '#7CFF6B',
    };
    for (const [k, c] of Object.entries(m.cajas)) {
      if (!c) continue;
      const d = document.createElement('div');
      d.style.cssText = `position:absolute;z-index:99999;pointer-events:none;left:${c.left}px;top:${c.top}px;width:${c.width}px;height:${c.height}px;outline:2px solid ${colores[k]};`;
      document.body.appendChild(d);
    }
  }, m);
}

async function abrir(
  browser: Browser,
  url: string,
  ancho: number,
  alto: number,
  css = '',
): Promise<{ page: Page; cerrar: () => Promise<void> }> {
  // Móvil EMULADO por debajo de 600 px: en Chrome de escritorio en Windows la barra de scroll
  // clásica se come 15 px del ancho (medido: 320 → 305 en los DOS sitios), y un teléfono usa
  // barras superpuestas que no ocupan sitio. En escritorio se deja: la ve el usuario real.
  const movil = ancho < MOVIL_HASTA;
  const ctx = await browser.newContext({
    viewport: { width: ancho, height: alto },
    ...(movil ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
  });
  const page = await ctx.newPage();
  if (css)
    await page.route(url, async (route) => {
      const r = await route.fetch();
      const html = (await r.text()).replace('</head>', `<style>${css}</style></head>`);
      await route.fulfill({ response: r, body: html });
    });
  await page.goto(url, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  await sleep(9000); // preloader + entrada completa en los dos sitios
  return { page, cerrar: () => ctx.close() };
}

const f = (x: number | undefined): string => (x === undefined || Number.isNaN(x) ? '—' : x.toFixed(1));
const cajaTxt = (c: Caja | null): string =>
  c
    ? `${f(c.top).padStart(6)} ${f(c.left).padStart(6)} ${f(c.width).padStart(6)} ${f(c.height).padStart(6)}`
    : '   —      —      —      —  ';

function huecos(m: Medida): Record<string, number> {
  const c = m.cajas;
  const abajo = (x: Caja | null): number => (x ? x.top + x.height : NaN);
  return {
    'borde sup. hero → h1': (c.h1?.top ?? NaN) - m.hero.top,
    'h1 → subtítulo': (c.sub?.top ?? NaN) - abajo(c.h1),
    'subtítulo → botones': (c.botones?.top ?? NaN) - abajo(c.sub),
    'botones → clientes': (c.clientes?.top ?? NaN) - abajo(c.botones),
    'clientes → borde inf. hero': m.hero.top + m.hero.height - abajo(c.clientes),
    'clientes → borde inf. viewport': m.vh - abajo(c.clientes),
  };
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

  const resultado: Record<string, unknown> = {};
  for (const [ancho, alto] of ANCHOS) {
    // ---------------------------------------------------------------- referencia
    const r = await abrir(browser, REF, ancho, alto);
    const ref = await medir(r.page, SELECTORES.ref);
    await dibujar(r.page, ref);
    await r.page.screenshot({ path: join(OUT, `${ancho}-ref.png`) });
    await r.cerrar();

    // ---------------------------------------------------------------- nuestro + variantes
    // K = ancho en em de la línea más larga del H1: con él, un tope `min(fs-display, (100vw −
    // 2·gutter) / K)` garantiza que la línea quepa con el mismo margen a los dos lados.
    const n0 = await abrir(browser, preview.url, ancho, alto);
    const nuestro = await medir(n0.page, SELECTORES.nuestro);
    await dibujar(n0.page, nuestro);
    await n0.page.screenshot({ path: join(OUT, `${ancho}-nuestro.png`) });
    await n0.cerrar();
    const K = Math.max(...nuestro.h1.lineas.map((l) => l.ancho)) / nuestro.h1.px;

    const variantes: Array<{ id: string; css: string }> = !CON_VARIANTES
      ? []
      : [
          {
            id: 'A-sub-como-ref',
            css: `.hero__sub{font-size:${ref.sub.px}px;line-height:${ref.sub.lh}px}`,
          },
          { id: 'pretty', css: '.hero__sub{text-wrap:pretty}' },
        ];
    if (CON_VARIANTES && ancho <= 390) {
      variantes.push({
        id: 'A+pretty',
        css: `.hero__sub{font-size:${ref.sub.px}px;line-height:${ref.sub.lh}px;text-wrap:pretty}`,
      });
      variantes.push({
        id: 'h1-tope',
        css: `.hero__title{font-size:min(var(--fs-display), calc((100vw - 2 * var(--gutter)) / ${K.toFixed(4)}))}`,
      });
    }
    // Estructura: la referencia CLAVA los clientes abajo (32 px del borde en escritorio, 16 en
    // móvil) y en móvil pone el retrato DETRÁS del texto, ocupando el hero entero. Se prueba lo
    // mismo con el hueco inferior de la referencia y, en móvil, un padding superior que deja el
    // H1 a la altura del suyo (se comprueba contra el nav).
    const abajoRef = huecos(ref)['clientes → borde inf. hero']!;
    if (!CON_VARIANTES) {
      /* solo referencia y nuestro tal cual */
    } else if (ancho >= 1024)
      variantes.push({
        id: 'clientes-abajo',
        css: `.hero__inner{grid-template-rows:1fr auto;align-content:stretch;padding-bottom:${abajoRef.toFixed(0)}px}.hero__text{align-self:center}.hero__clients{margin-top:0;align-self:end}`,
      });
    else {
      const pt = nuestro.padTop - ((nuestro.cajas.h1?.top ?? 0) - (ref.cajas.h1?.top ?? 0));
      variantes.push({
        id: 'movil-como-ref',
        css: `.hero__inner{grid-template-rows:auto 1fr;align-content:stretch;padding-top:${pt.toFixed(0)}px;padding-bottom:${abajoRef.toFixed(0)}px}.hero__visual{position:absolute;inset:0;width:100%;height:auto;margin-top:0}.hero__clients{margin-top:0;align-self:end}`,
      });
    }
    const medidasVar: Record<string, Medida> = {};
    for (const v of variantes) {
      const p = await abrir(browser, preview.url, ancho, alto, v.css);
      medidasVar[v.id] = await medir(p.page, SELECTORES.nuestro);
      await dibujar(p.page, medidasVar[v.id]!);
      await p.page.screenshot({ path: join(OUT, `${ancho}-nuestro-${v.id}.png`) });
      await p.cerrar();
    }
    resultado[ancho] = { ref, nuestro, variantes: medidasVar, K };

    // ---------------------------------------------------------------- informe
    say('');
    say(`== ${ancho}×${alto} ==   (cajas de TINTA en px de documento: top left ancho alto)`);
    say(
      `   elemento     referencia                     nuestro                        Δ top   Δ left  Δ ancho Δ alto`,
    );
    for (const k of ['h1', 'sub', 'botones', 'clientes'] as const) {
      const a = ref.cajas[k];
      const b = nuestro.cajas[k];
      const d = (x: keyof Caja): string => (a && b ? f(b[x] - a[x]).padStart(7) : '      —');
      say(
        `   ${k.padEnd(11)}  ${cajaTxt(a)}    ${cajaTxt(b)}    ${d('top')} ${d('left')} ${d('width')} ${d('height')}`,
      );
    }
    const hr = huecos(ref);
    const hn = huecos(nuestro);
    say(`   hueco                              ref    nuestro      Δ`);
    for (const k of Object.keys(hr))
      say(
        `   ${k.padEnd(32)} ${f(hr[k]).padStart(7)} ${f(hn[k]).padStart(9)} ${f(hn[k]! - hr[k]!).padStart(8)}`,
      );
    say(
      `   hero: ref ${f(ref.hero.height)} px de alto · nuestro ${f(nuestro.hero.height)} (viewport ${alto}) · borde inf. del botón MENU: ref ${f(ref.navAbajo)} · nuestro ${f(nuestro.navAbajo)} · padding sup. del hero nuestro ${f(nuestro.padTop)}`,
    );
    say(
      `   H1: ref ${f(ref.h1.px)}/${f(ref.h1.lh)} px · nuestro ${f(nuestro.h1.px)}/${f(nuestro.h1.lh)} px · margen dcho. de cada línea: ref ${ref.h1.lineas.map((l) => `"${l.texto}" ${f(l.derecha)}`).join(', ')} · nuestro ${nuestro.h1.lineas.map((l) => `"${l.texto}" ${f(l.derecha)}`).join(', ')} (gutter ${f(nuestro.h1.gutter)}) · desborde horizontal ref ${ref.desborde} / nuestro ${nuestro.desborde}`,
    );
    say(
      `   subtítulo: ref ${f(ref.sub.px)}/${f(ref.sub.lh)} px, ${ref.sub.lineas.length} líneas · nuestro ${f(nuestro.sub.px)}/${f(nuestro.sub.lh)} px, ${nuestro.sub.lineas.length} líneas`,
    );
    say(`      ref:     ${ref.sub.lineas.map((x) => `[${x}]`).join(' ')}`);
    say(`      nuestro: ${nuestro.sub.lineas.map((x) => `[${x}]`).join(' ')}`);
    for (const [id, m] of Object.entries(medidasVar)) {
      const h = huecos(m);
      say(
        `   VARIANTE ${id}: subtítulo ${f(m.sub.px)}/${f(m.sub.lh)} px, caja ${cajaTxt(m.cajas.sub)} · H1 ${f(m.h1.px)} px, top ${f(m.cajas.h1?.top)}, margen dcho. ${m.h1.lineas.map((l) => f(l.derecha)).join('/')} · ${Object.entries(
          h,
        )
          .map(([k, v]) => `${k} ${f(v)}`)
          .join(' · ')} · hero ${f(m.hero.height)} · MENU abajo ${f(m.navAbajo)}`,
      );
      say(`      líneas: ${m.sub.lineas.map((x) => `[${x}]`).join(' ')}`);
    }
  }
  preview.stop();

  // Lado a lado por ancho: referencia | nuestro.
  const img = (p: string): string => `data:image/png;base64,${readFileSync(join(OUT, p)).toString('base64')}`;
  for (const [ancho] of ANCHOS) {
    const pg = await browser.newPage({ viewport: { width: ancho < 1024 ? 900 : 1600, height: 600 } });
    await pg.setContent(
      `<body style="margin:0;padding:8px;background:#222;color:#ccc;font:13px monospace;display:grid;grid-template-columns:1fr 1fr;gap:8px">
       <style>img{width:100%;display:block}figure{margin:0}</style>
       <figure><figcaption>REFERENCIA ${ancho}</figcaption><img src="${img(`${ancho}-ref.png`)}"></figure>
       <figure><figcaption>NUESTRO ${ancho} · h1 magenta · subtítulo cian · botones amarillo · clientes verde</figcaption><img src="${img(`${ancho}-nuestro.png`)}"></figure></body>`,
    );
    await pg.screenshot({ path: join(OUT, `lado-a-lado-${ancho}.png`), fullPage: true });
    await pg.close();
  }

  writeFileSync(resolve('recon', `${SALIDA}.json`), JSON.stringify(resultado, null, 2), 'utf8');
  writeFileSync(resolve('recon', `${SALIDA}.txt`), L.join('\n'), 'utf8');
  say('');
  say(`Guardado en recon/${SALIDA}.{txt,json} · capturas en ${OUT}`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
