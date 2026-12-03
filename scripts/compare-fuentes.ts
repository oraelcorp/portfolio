// scripts/compare-fuentes.ts — ¿qué fuente libre se parece más a Aktiv Grotesk en el h1?
// Experimento exp-aktiv, Fase 1. Uso: FUENTES=<carpeta con los paquetes> npm run verify -- compare-fuentes
//
// Método, y por qué así:
//   · Las candidatas se cargan con `FontFace` DENTRO de la página de la referencia. Así Aktiv y las
//     candidatas se miden en el mismo navegador, contexto, DPR y construcción de caja: lo único que
//     cambia entre filas es la fuente.
//   · Alturas de x y de mayúsculas por PÍXELES (DPR 2, borde subpíxel por cobertura), no con
//     `measureText`: un canvas no acepta `font-variation-settings`, así que Inter Display (opsz 32)
//     no se podría medir igual que las demás.
//   · La superposición alinea las dos líneas por borde izquierdo de caja y por LÍNEA BASE.
//   · El hero se fotografía con la fuente inyectada en el HTML servido: el sitio no cambia.
import { chromium, type Page } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { startPreview } from './lib/preview.ts';
import { metricas } from './lib/woff2.ts';

const REF = 'https://good-fella.com/';
const TEXTO = 'The digital landmark';
const DPR = 2;
const PUERTO = 4283;
const OUT_TXT = resolve('recon', 'fuentes-h1.txt');
const OUT_IMG = resolve('screenshots', 'fuentes');
const DIR = process.env.FUENTES ?? process.argv[2];
if (!DIR) {
  console.error('Falta la carpeta de fuentes: FUENTES=<dir> npm run verify -- compare-fuentes');
  process.exit(1);
}

interface Fuente {
  id: string;
  nombre: string;
  archivo: string;
  vars?: string;
}

const CANDIDATAS: Fuente[] = [
  // El Inter 3 salió de public/fonts en la Fase 1; como línea base se lee de la carpeta de fuentes.
  { id: 'inter-actual', nombre: 'Inter 3.x (antes)', archivo: join(DIR, 'inter3/inter-var.woff2') },
  {
    id: 'inter-display',
    nombre: 'Inter Display (4, opsz 32)',
    archivo: join(DIR, 'inter/package/files/inter-latin-opsz-normal.woff2'),
    vars: "'opsz' 32",
  },
  {
    id: 'geist',
    nombre: 'Geist',
    archivo: join(DIR, 'geist/package/dist/fonts/geist-sans/Geist-Variable.woff2'),
  },
  {
    id: 'hanken',
    nombre: 'Hanken Grotesk',
    archivo: join(DIR, 'hanken/package/files/hanken-grotesk-latin-wght-normal.woff2'),
  },
];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const L: string[] = [];
const say = (s = ''): void => {
  console.log(s);
  L.push(s);
};

interface Caja {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Bloque {
  linea: Caja;
  base: number;
  anchoAvance: number;
  x: Caja;
  H: Caja;
  cargada: boolean;
}

/** Inyecta la línea y los glifos sueltos con una familia dada y devuelve sus cajas. */
async function montar(page: Page, familia: string, vars: string, px: number, ls: string): Promise<Bloque> {
  return page.evaluate(
    ({ familia, vars, px, ls, texto }) => {
      document.getElementById('__cf')?.remove();
      const raiz = document.createElement('div');
      raiz.id = '__cf';
      raiz.style.cssText =
        // El fondo negro tiene que cubrir TODO el recorte de la línea (11 em): si se queda corto,
        // la tinta de la página de detrás entra en el perfil y el ancho medido es el del recorte.
        'position:fixed;left:40px;top:120px;z-index:2147483647;background:#000;padding:40px 60px;width:1300px;box-sizing:border-box;display:flex;flex-direction:column;gap:30px;align-items:flex-start';
      const estilo = `font-family:${familia};font-size:${px}px;font-weight:400;letter-spacing:${ls};font-variation-settings:${vars};color:#fff;font-kerning:normal;`;
      const fila = document.createElement('div');
      fila.style.cssText = `position:relative;display:inline-block;${estilo}line-height:1.1`;
      const span = document.createElement('span');
      span.style.cssText = 'display:block;white-space:nowrap';
      span.textContent = texto;
      fila.appendChild(span);
      const glifo = (t: string): HTMLElement => {
        const g = document.createElement('div');
        g.style.cssText = `display:inline-block;${estilo}line-height:1.5;padding:0 12px`;
        g.textContent = t;
        return g;
      };
      const gx = glifo('x');
      const gH = glifo('H');
      raiz.append(fila, gx, gH);
      document.body.appendChild(raiz);
      const anchoAvance = span.getBoundingClientRect().width;
      const marca = document.createElement('i');
      marca.style.cssText = 'display:inline-block;width:0;height:0';
      span.appendChild(marca);
      const caja = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      const primera = familia.split(',')[0]!.replace(/["']/g, '').trim();
      return {
        linea: caja(fila),
        base: marca.getBoundingClientRect().top,
        anchoAvance,
        x: caja(gx),
        H: caja(gH),
        cargada: document.fonts.check(`400 ${px}px "${primera}"`),
      };
    },
    { familia, vars, px, ls, texto: TEXTO },
  );
}

interface Perfil {
  filas: number[];
  cols: number[];
}

/** Cobertura máxima por fila y por columna de un PNG claro sobre negro (0..1). */
async function perfil(an: Page, png: Buffer): Promise<Perfil> {
  return an.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const filas = new Array<number>(c.height).fill(0);
    const cols = new Array<number>(c.width).fill(0);
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const v = Math.max(d[i]!, d[i + 1]!, d[i + 2]!) / 255;
        if (v > filas[y]!) filas[y] = v;
        if (v > cols[x]!) cols[x] = v;
      }
    return { filas, cols };
  }, png.toString('base64'));
}

/** Bordes subpíxel de la tinta: el primer/último renglón parcial aporta su cobertura. */
function bordes(v: number[]): { ini: number; fin: number } {
  const U = 0.03;
  const i = v.findIndex((c) => c > U);
  let j = v.length - 1;
  while (j > 0 && v[j]! <= U) j--;
  return { ini: i + (1 - v[i]!), fin: j + v[j]! };
}

interface Resultado {
  nombre: string;
  anchoAvance: number;
  anchoTinta: number;
  xAlto: number;
  capAlto: number;
  png: Buffer;
  cargada: boolean;
}

async function medir(
  page: Page,
  an: Page,
  f: { nombre: string; familia: string; vars: string },
  px: number,
  ls: string,
): Promise<Resultado> {
  const b = await montar(page, f.familia, f.vars, px, ls);
  await sleep(150);
  // Recorte de la línea anclado a (borde izquierdo de caja, línea base): idéntico para todas las
  // fuentes, así las imágenes ya salen alineadas para superponerlas.
  const clip = { x: b.linea.x - 20, y: b.base - px * 1.0, width: px * 11, height: px * 1.3 };
  const png = await page.screenshot({ clip });
  const pl = await perfil(an, png);
  const ex = bordes(pl.cols);
  const alto = async (c: Caja): Promise<number> => {
    const p = await perfil(an, await page.screenshot({ clip: { x: c.x, y: c.y, width: c.w, height: c.h } }));
    const e = bordes(p.filas);
    return (e.fin - e.ini) / DPR;
  };
  return {
    nombre: f.nombre,
    anchoAvance: b.anchoAvance,
    anchoTinta: (ex.fin - ex.ini) / DPR,
    xAlto: await alto(b.x),
    capAlto: await alto(b.H),
    png,
    cargada: b.cargada,
  };
}

/** Superposición: referencia en rojo, candidata en cian; donde coinciden sale blanco. */
async function superponer(
  an: Page,
  ref: Buffer,
  filas: Array<{ titulo: string; png: Buffer }>,
): Promise<Buffer> {
  const b64 = await an.evaluate(
    async ({ ref, filas }) => {
      const cargar = async (s: string) => {
        const i = new Image();
        i.src = `data:image/png;base64,${s}`;
        await i.decode();
        const c = document.createElement('canvas');
        c.width = i.width;
        c.height = i.height;
        const x = c.getContext('2d')!;
        x.drawImage(i, 0, 0);
        return x.getImageData(0, 0, i.width, i.height);
      };
      const r = await cargar(ref);
      const cab = 44;
      const out = document.createElement('canvas');
      out.width = r.width;
      out.height = filas.length * (r.height + cab);
      const o = out.getContext('2d')!;
      o.fillStyle = '#000';
      o.fillRect(0, 0, out.width, out.height);
      for (let k = 0; k < filas.length; k++) {
        const c = await cargar(filas[k]!.png);
        const img = o.createImageData(r.width, r.height);
        for (let p = 0; p < r.width * r.height; p++) {
          const vr = Math.max(r.data[p * 4]!, r.data[p * 4 + 1]!, r.data[p * 4 + 2]!);
          const vc =
            p < c.width * c.height ? Math.max(c.data[p * 4]!, c.data[p * 4 + 1]!, c.data[p * 4 + 2]!) : 0;
          img.data[p * 4] = vr;
          img.data[p * 4 + 1] = vc;
          img.data[p * 4 + 2] = vc;
          img.data[p * 4 + 3] = 255;
        }
        const y0 = k * (r.height + cab);
        o.fillStyle = '#bbb';
        o.font = '600 26px system-ui, sans-serif';
        o.fillText(filas[k]!.titulo, 16, y0 + 32);
        o.putImageData(img, 0, y0 + cab);
      }
      return out.toDataURL('image/png').split(',')[1]!;
    },
    {
      ref: ref.toString('base64'),
      filas: filas.map((f) => ({ titulo: f.titulo, png: f.png.toString('base64') })),
    },
  );
  return Buffer.from(b64, 'base64');
}

const pct = (a: number, ref: number): string => {
  const d = ((a - ref) / ref) * 100;
  return `${d >= 0 ? '+' : ''}${d.toFixed(1)} %`;
};

try {
  mkdirSync(OUT_IMG, { recursive: true });
  const browser = await chromium
    .launch({ channel: 'chrome', headless: false })
    .catch(() => chromium.launch({ headless: false }));

  // ------------------------------------------------------------ medidas sobre la referencia
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: DPR,
    bypassCSP: true,
  });
  const page = await ctx.newPage();
  await page.goto(REF, { waitUntil: 'load', timeout: 90_000 });
  await page.bringToFront();
  await sleep(9000);
  await page.evaluate(() => document.fonts.ready);
  const an = await ctx.newPage();
  await page.bringToFront();

  const h1 = await page.evaluate(() => {
    const h = document.querySelector('h1')!;
    const cs = getComputedStyle(h);
    const l0 = document.querySelector<HTMLElement>('h1 [data-line="0"] [data-line-inner]');
    return {
      familia: cs.fontFamily,
      px: parseFloat(cs.fontSize),
      ls: cs.letterSpacing,
      peso: cs.fontWeight,
      texto0: l0?.textContent ?? '',
      ancho0: l0?.getBoundingClientRect().width ?? 0,
    };
  });
  const lsEm = parseFloat(h1.ls) / h1.px;
  const ls = `${lsEm.toFixed(4)}em`;
  say('== FUENTE DEL H1 · Aktiv Grotesk (referencia) contra candidatas libres ==');
  say(`   referencia: ${REF} · viewport 1440x900 · DPR ${DPR}`);
  say(
    `   h1 real: familia "${h1.familia}" · ${h1.px} px · peso ${h1.peso} · interletrado ${h1.ls} (${lsEm.toFixed(4)} em)`,
  );
  say(`   línea 0 real: "${h1.texto0}" · ancho de avance ${h1.ancho0.toFixed(2)} px`);
  say('');

  const fuentes: Array<{ nombre: string; familia: string; vars: string }> = [
    { nombre: 'Aktiv Grotesk (ref)', familia: h1.familia, vars: 'normal' },
  ];
  for (const c of CANDIDATAS) {
    const fam = `cf-${c.id}`;
    await page.evaluate(
      async ({ fam, b64 }) => {
        const f = new FontFace(fam, `url(data:font/woff2;base64,${b64})`, { weight: '100 900' });
        document.fonts.add(f);
        await f.load();
      },
      { fam, b64: readFileSync(c.archivo).toString('base64') },
    );
    fuentes.push({ nombre: c.nombre, familia: `"${fam}"`, vars: c.vars ?? 'normal' });
  }

  const res: Resultado[] = [];
  for (const f of fuentes) res.push(await medir(page, an, f, h1.px, ls));
  await page.evaluate(() => document.getElementById('__cf')?.remove());
  const ref = res[0]!;

  say(`   "${TEXTO}" · ${h1.px} px · peso 400 · ${ls} · alturas medidas en píxeles a DPR ${DPR}`);
  say(
    '   fuente                        avance px   Δ        tinta px    Δ        x px    Δ        H px    Δ       x/H',
  );
  for (const r of res) {
    const fila = [
      r.nombre.padEnd(28),
      r.anchoAvance.toFixed(1).padStart(9),
      (r === ref ? '—' : pct(r.anchoAvance, ref.anchoAvance)).padStart(8),
      r.anchoTinta.toFixed(1).padStart(10),
      (r === ref ? '—' : pct(r.anchoTinta, ref.anchoTinta)).padStart(8),
      r.xAlto.toFixed(1).padStart(7),
      (r === ref ? '—' : pct(r.xAlto, ref.xAlto)).padStart(8),
      r.capAlto.toFixed(1).padStart(7),
      (r === ref ? '—' : pct(r.capAlto, ref.capAlto)).padStart(8),
      (r.xAlto / r.capAlto).toFixed(3).padStart(7),
    ];
    say(`   ${fila.join(' ')}${r.cargada ? '' : '   ⚠ fonts.check=false'}`);
  }
  say('');
  say('   Control: el avance de la línea inyectada con Aktiv debe coincidir con el del h1 real.');
  say(
    `   real ${h1.ancho0.toFixed(2)} px · inyectada ${ref.anchoAvance.toFixed(2)} px · Δ ${(ref.anchoAvance - h1.ancho0).toFixed(2)} px`,
  );
  say('');
  say('   Métricas de DISEÑO (OS/2), para contrastar con las medidas:');
  for (const c of CANDIDATAS) {
    const m = metricas(c.archivo);
    say(
      `   ${c.nombre.padEnd(28)} x/em ${((m.xHeight ?? 0) / m.upm).toFixed(4)} · cap/em ${((m.capHeight ?? 0) / m.upm).toFixed(4)} · ejes ${m.ejes.map((e) => `${e.tag} ${e.min}–${e.max}`).join(', ')}`,
    );
  }

  for (const [i, r] of res.entries())
    writeFileSync(join(OUT_IMG, `linea-${i}-${CANDIDATAS[i - 1]?.id ?? 'ref'}.png`), r.png);
  const sup = await superponer(
    an,
    ref.png,
    res.slice(1).map((r) => ({
      titulo: `${r.nombre}  ·  rojo = Aktiv (ref) · cian = candidata · blanco = coinciden`,
      png: r.png,
    })),
  );
  writeFileSync(join(OUT_IMG, 'superposicion.png'), sup);

  // Hero de la referencia, para el lado a lado.
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(800);
  await ctx.close();
  const ctxR = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const pr = await ctxR.newPage();
  await pr.goto(REF, { waitUntil: 'load', timeout: 90_000 });
  await pr.bringToFront();
  await sleep(9000);
  await pr.screenshot({ path: join(OUT_IMG, 'hero-1440-0-referencia.png') });
  await ctxR.close();

  // ------------------------------------------------------------ nuestro hero con cada fuente
  const preview = startPreview(PUERTO);
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(preview.url)).ok) break;
    } catch {
      /* aún no */
    }
    await sleep(400);
  }
  say('');
  say('   Nuestro hero con cada candidata (fuente inyectada en el HTML servido; el sitio no cambia):');
  say('   fuente                        líneas del h1 a 1440 / 1024 / 390');
  for (const [k, c] of CANDIDATAS.entries()) {
    const lineas: number[] = [];
    for (const ancho of [1440, 1024, 390]) {
      const cx = await browser.newContext({ viewport: { width: ancho, height: ancho === 390 ? 844 : 900 } });
      const p = await cx.newPage();
      const b64 = readFileSync(c.archivo).toString('base64');
      await p.route(preview.url, async (route) => {
        const r = await route.fetch();
        const html = (await r.text()).replace(
          '</head>',
          `<style>@font-face{font-family:'cf-${c.id}';src:url(data:font/woff2;base64,${b64}) format('woff2');font-weight:100 900;font-display:block}:root{--ff-sans:'cf-${c.id}','Inter',sans-serif}</style></head>`,
        );
        await route.fulfill({ response: r, body: html });
      });
      await p.goto(preview.url, { waitUntil: 'load' });
      await p.bringToFront();
      await sleep(7000);
      lineas.push(
        await p.evaluate(() => {
          const t = document.querySelector<HTMLElement>('[data-hero-title]')!;
          return Math.round(t.getBoundingClientRect().height / parseFloat(getComputedStyle(t).lineHeight));
        }),
      );
      if (ancho !== 1024) await p.screenshot({ path: join(OUT_IMG, `hero-${ancho}-${k + 1}-${c.id}.png`) });
      await cx.close();
    }
    say(`   ${c.nombre.padEnd(28)} ${lineas.join(' / ')}`);
  }
  preview.stop();

  writeFileSync(OUT_TXT, L.join('\n'), 'utf8');
  say('');
  say(`Texto en ${OUT_TXT} · imágenes en ${OUT_IMG}`);
  await browser.close();
} catch (e) {
  console.error('FATAL:', e);
  process.exitCode = 1;
} finally {
  process.exit(process.exitCode ?? 0);
}
