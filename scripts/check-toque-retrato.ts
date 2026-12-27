// scripts/check-toque-retrato.ts — qué toques ponen el retrato en color (exp-aktiv, Fase 4b).
// En táctil el color solo se activa con el jaguar ya entero y tocando donde está dibujado, o con el
// botón "TAP FOR…". Antes, cualquier toque durante la carga lo dejaba en color antes de verse.
// Usa toques REALES por CDP: pasan por el hit-testing del navegador, como los de un dedo.

import { chromium, type Page } from 'playwright';
import { startPreview } from './lib/preview.ts';

const PUERTO = 4219;
const URL_ = `http://localhost:${PUERTO}/`;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
let fallos = 0;
const check = (txt: string, ok: boolean, det = ''): void => {
  if (!ok) fallos++;
  console.log(`${ok ? 'OK  ' : 'FAIL'}  ${txt}${det ? ` — ${det}` : ''}`);
};

interface Motor {
  source?: Partial<HTMLVideoElement>;
  tintaBajo(x: number, y: number): number;
}
interface Mano {
  p: Page;
  tocar(x: number, y: number): Promise<void>;
  bajar(x: number, y: number): Promise<void>;
  levantar(): Promise<void>;
  boton(): Promise<void>;
  cargando(v: string): Promise<unknown>;
  onda(min: number): Promise<unknown>;
}
interface Caso {
  nombre: string;
  espera: 'ascii' | 'color';
  hacer: (m: Mano) => Promise<void>;
  query?: string;
  raton?: boolean;
  reduced?: boolean;
}

/** Punto de la primera pantalla cuyo toque cae en el canvas, con más (o nada de) tinta alrededor. */
const punto = (p: Page, quiere: 'tinta' | 'negro'): Promise<[number, number]> =>
  p.evaluate((q) => {
    const m = (window as unknown as { __asciiGL: Motor }).__asciiGL;
    // El vídeo se congela: recorrer los puntos tarda casi 1 s y, si sigue, el jaguar ya no está donde
    // se eligió cuando llega el toque.
    if (m.source?.pause) {
      m.source.play = () => Promise.resolve();
      m.source.pause();
    }
    let mejor: [number, number] = [0, 0];
    let v = q === 'tinta' ? -1 : 2;
    for (let y = 10; y < innerHeight - 60; y += 12)
      for (let x = 10; x < innerWidth - 10; x += 12) {
        if (!document.elementFromPoint(x, y)?.matches('[data-ascii]')) continue;
        const t = m.tintaBajo(x, y);
        if (q === 'tinta' ? t > v : t < v) {
          v = t;
          mejor = [x, y];
        }
      }
    return mejor;
  }, quiere);

const casos: Caso[] = [
  { nombre: 'cargar sin tocar', espera: 'ascii', hacer: async () => {} },
  {
    nombre: 'tocar mientras se retira el preloader',
    espera: 'ascii',
    hacer: async (m) => {
      await m.cargando('false');
      await sleep(650);
      await m.tocar(100, 520);
    },
  },
  {
    nombre: 'tocar la pantalla aún negra',
    espera: 'ascii',
    hacer: async (m) => {
      await m.onda(0.03);
      await m.tocar(300, 470);
    },
  },
  {
    nombre: 'dedo apoyado en el preloader y levantado después',
    espera: 'ascii',
    hacer: async (m) => {
      await m.cargando('true');
      await m.bajar(300, 470);
      await m.onda(0.05);
      await m.levantar();
    },
  },
  {
    nombre: 'BOTÓN mientras se retira el preloader',
    espera: 'ascii',
    hacer: async (m) => {
      await m.cargando('false');
      await m.p.waitForFunction(() => !document.querySelector('[data-preloader]'), null, { polling: 10 });
      await m.boton();
    },
  },
  {
    nombre: 'BOTÓN a media onda',
    espera: 'ascii',
    hacer: async (m) => {
      await m.onda(0.4);
      await m.boton();
    },
  },
  {
    nombre: 'BOTÓN con el jaguar entero',
    espera: 'color',
    hacer: async (m) => {
      await m.onda(1);
      await m.boton();
    },
  },
  {
    nombre: 'el toque temprano no se queda pendiente: tocar después sí activa',
    espera: 'color',
    hacer: async (m) => {
      await m.onda(0.1);
      await m.tocar(300, 470);
      await m.onda(1);
      await m.tocar(...(await punto(m.p, 'tinta')));
    },
  },
  {
    nombre: 'negro vacío, con el jaguar entero',
    espera: 'ascii',
    hacer: async (m) => {
      await m.onda(1);
      await m.tocar(...(await punto(m.p, 'negro')));
    },
  },
  {
    nombre: 'jaguar entero, movimiento reducido',
    espera: 'color',
    reduced: true,
    hacer: async (m) => {
      await m.onda(1);
      await m.tocar(...(await punto(m.p, 'tinta')));
    },
  },
  {
    nombre: 'foto de respaldo: negro vacío',
    espera: 'ascii',
    query: '?glphoto',
    hacer: async (m) => {
      await m.onda(1);
      await m.tocar(...(await punto(m.p, 'negro')));
    },
  },
  {
    nombre: 'foto de respaldo: jaguar',
    espera: 'color',
    query: '?glphoto',
    hacer: async (m) => {
      await m.onda(1);
      await m.tocar(...(await punto(m.p, 'tinta')));
    },
  },
  {
    nombre: 'Canvas 2D: a media onda',
    espera: 'ascii',
    query: '?2d',
    hacer: async (m) => {
      await m.onda(0.2);
      await m.tocar(300, 470);
    },
  },
  {
    nombre: 'Canvas 2D: jaguar entero',
    espera: 'color',
    query: '?2d',
    hacer: async (m) => {
      await m.onda(1);
      await sleep(300);
      await m.tocar(300, 400);
    },
  },
  {
    nombre: 'PC (ratón): clic a media onda, como siempre',
    espera: 'color',
    raton: true,
    hacer: async (m) => {
      await m.onda(0.3);
      await m.p.mouse.click(1200, 550);
    },
  },
  {
    nombre: 'PC (ratón): clic en el negro, como siempre',
    espera: 'color',
    raton: true,
    hacer: async (m) => {
      await m.onda(1);
      await m.p.mouse.click(850, 200);
    },
  },
];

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

async function correr(c: Caso): Promise<void> {
  const ctx = await browser.newContext(
    c.raton
      ? { viewport: { width: 1440, height: 900 } }
      : {
          viewport: { width: 402, height: 690 },
          isMobile: true,
          hasTouch: true,
          reducedMotion: c.reduced ? 'reduce' : 'no-preference',
        },
  );
  const p = await ctx.newPage();
  const errores: string[] = [];
  p.on('pageerror', (e) => errores.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errores.push(m.text());
  });
  const cdp = await ctx.newCDPSession(p);
  const bajar = async (x: number, y: number): Promise<void> => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  };
  const levantar = async (): Promise<void> => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const tocar = async (x: number, y: number): Promise<void> => {
    await bajar(x, y);
    await sleep(60);
    await levantar();
  };
  const onda = (min: number): Promise<unknown> =>
    p.waitForFunction(
      (m) => {
        const d = document.querySelector<HTMLElement>('[data-ascii]')?.dataset;
        return Number(d?.glReveal ?? d?.reveal ?? -1) >= m;
      },
      min,
      { polling: 20, timeout: 30_000 },
    );
  try {
    await p.goto(URL_ + (c.query ?? ''));
    await c.hacer({
      p,
      tocar,
      bajar,
      levantar,
      onda,
      cargando: (v) =>
        p.waitForFunction((x) => document.documentElement.dataset.loading === x, v, { polling: 20 }),
      boton: async () => {
        const b = (await p.locator('[data-ascii-toggle]').boundingBox())!;
        await tocar(b.x + b.width / 2, b.y + b.height / 2);
      },
    });
    await onda(1);
    await sleep(1300);
    const r = await p.evaluate(() => {
      const d = document.querySelector<HTMLElement>('[data-ascii]')!.dataset;
      const b = document.querySelector<HTMLElement>('[data-ascii-toggle]')!;
      return { modo: d.glMode ?? d.mode ?? 'ascii', rotulo: b.innerText, pulsado: b.ariaPressed };
    });
    check(
      `${c.nombre} → ${c.espera}`,
      r.modo === c.espera && r.pulsado === String(c.espera === 'color') && errores.length === 0,
      `${r.modo} · "${r.rotulo}"${errores.length ? ` · ${errores.join(' | ')}` : ''}`,
    );
  } catch (e) {
    check(c.nombre, false, (e as Error).message.split('\n')[0]);
  }
  await ctx.close();
}

/** Qué parte del canvas responde, a varios anchos: el negro no debe activar y el jaguar sí. */
async function mapa(w: number, h: number): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
  const p = await ctx.newPage();
  await p.goto(URL_);
  await p.waitForFunction(
    () => document.querySelector<HTMLElement>('[data-ascii]')?.dataset.glReveal === '1.000',
    null,
    { timeout: 30_000 },
  );
  await sleep(300);
  // El vídeo se pausa: la captura y el campo de tinta tienen que ser del mismo instante.
  await p.evaluate(() => {
    const m = (window as unknown as { __asciiGL: { source: HTMLVideoElement } }).__asciiGL;
    m.source.play = () => Promise.resolve();
    m.source.pause();
  });
  // Solo el retrato en la captura: los botones y el texto también son píxeles pintados. Con opacidad
  // y no con visibility, para no cambiar a quién le llega el toque.
  await p.addStyleTag({ content: '.nav, .hero__text, .hero__hint { opacity: 0 }' });
  await sleep(400);
  const foto = (await p.screenshot()).toString('base64');
  const r = await p.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const k = document.createElement('canvas');
    k.width = innerWidth;
    k.height = innerHeight;
    const g = k.getContext('2d')!;
    g.drawImage(im, 0, 0, innerWidth, innerHeight);
    const d = g.getImageData(0, 0, innerWidth, innerHeight).data;
    /** Fracción de píxeles pintados en pantalla a menos de `radio` del punto. */
    const pintado = (x: number, y: number, radio: number): number => {
      let n = 0;
      let t = 0;
      for (let j = Math.max(0, y - radio); j < Math.min(innerHeight, y + radio); j++)
        for (let i = Math.max(0, x - radio); i < Math.min(innerWidth, x + radio); i++) {
          const o = (j * innerWidth + i) * 4;
          t++;
          if (Math.max(d[o]!, d[o + 1]!, d[o + 2]!) > 60) n++;
        }
      return n / t;
    };
    const m = (window as unknown as { __asciiGL: Motor }).__asciiGL;
    const s = { canvas: 0, negro: 0, negroActiva: 0, jaguar: 0, jaguarNo: 0, peorNegro: 0, peorJaguar: 1 };
    const umbral = 0.1; // DEDO_TINTA
    // Hasta donde empieza el fundido: más abajo la tinta existe pero se ve apagada
    for (let y = 5; y < innerHeight - 48; y += 8)
      for (let x = 5; x < innerWidth; x += 8) {
        if (!document.elementFromPoint(x, y)?.matches('[data-ascii]')) continue;
        s.canvas++;
        const t = m.tintaBajo(x, y);
        if (pintado(x, y, 26) === 0) {
          s.negro++;
          s.peorNegro = Math.max(s.peorNegro, t);
          if (t >= umbral) s.negroActiva++;
        } else if (pintado(x, y, 12) > 0.12) {
          s.jaguar++;
          s.peorJaguar = Math.min(s.peorJaguar, t);
          if (t < umbral) s.jaguarNo++;
        }
      }
    // Bajo el corte de la primera pantalla el canvas sigue, tapado por el fondo: ahí no se ve jaguar,
    // así que tampoco debe responder
    const alto = innerHeight;
    document.documentElement.style.scrollBehavior = 'auto';
    window.scrollTo(0, 300);
    await new Promise((ok) => setTimeout(ok, 200));
    let tapado = 0;
    for (let y = alto - scrollY + 4; y < innerHeight; y += 8)
      for (let x = 5; x < innerWidth; x += 8)
        if (document.elementFromPoint(x, y)?.matches('[data-ascii]') && m.tintaBajo(x, y) >= umbral) tapado++;
    return { ...s, tapado, scroll: scrollY };
  }, foto);
  check(
    `${w}x${h}: el negro no activa y el jaguar sí`,
    r.negro > 0 && r.jaguar > 0 && r.negroActiva === 0 && r.jaguarNo === 0 && r.tapado === 0,
    `negro ${r.negroActiva}/${r.negro} activan (tinta máx ${r.peorNegro.toFixed(2)}) · jaguar ${r.jaguarNo}/${r.jaguar} no responden (tinta mín ${r.peorJaguar.toFixed(2)}) · puntos bajo el corte que activan: ${r.tapado} (scroll ${r.scroll})`,
  );
  await ctx.close();
}

try {
  const cola: (() => Promise<void>)[] = [
    ...(process.env.SOLO === 'mapa' ? [] : casos.map((c) => () => correr(c))),
    () => mapa(320, 640),
    () => mapa(390, 844),
    () => mapa(402, 690),
  ];
  // De tres en tres: más contextos a la vez estrangulan la onda y falsean los instantes
  await Promise.all(
    [0, 1, 2].map(async () => {
      for (let t = cola.shift(); t; t = cola.shift()) await t();
    }),
  );
} finally {
  await browser.close();
  preview.stop();
  clearTimeout(guardian);
}
console.log(fallos === 0 ? 'TODO OK' : `${fallos} FALLO(S)`);
process.exit(fallos === 0 ? 0 : 1);
