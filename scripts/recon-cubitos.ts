// scripts/recon-cubitos.ts — los cubitos del preloader, referencia y nuestro, cuadro a cuadro a velocidad
// real y con el navegador recién abierto. exp/cubitos. Uso: npm run verify -- recon-cubitos
// SOLO=ref|nuestro · RONDAS=3 · CALIENTE=1 (segunda carga) · MOVIL=1 (390 táctil) · CPU=4 (CPU frenada) ·
// RESUMEN=1 (una línea por carga: el cuadro más largo dentro de cada vuelco). Deja las series en recon/cubitos-<sitio>.json.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';
import { startPreview } from './lib/preview.ts';

export interface Cuadro {
  t: number;
  /** Por cubo: matriz [a,b,c,d,e,f], opacidad y recorte. */
  m: number[][];
  op: number[];
  clip: string[];
  txt: string;
  txtOp: number;
  corte: string;
}
interface Toma {
  s: Cuadro[];
  fuera: number;
  origen: string[];
  caja: string;
  fcp: number;
}

const RONDAS = Number(process.env.RONDAS ?? 3);
const pv = startPreview(4311);
await new Promise((r) => setTimeout(r, 1200));
const sitios = (
  [
    ['ref', 'https://good-fella.com/'],
    ['nuestro', pv.url],
  ] as const
).filter(([n]) => !process.env.SOLO || process.env.SOLO === n);

/** Con `CALIENTE=1` se tira una primera carga en el mismo navegador: la segunda ya no se traba. */
async function tomar(url: string): Promise<Toma> {
  const b = await chromium.launch({ channel: 'chrome' });
  if (process.env.CALIENTE) {
    const q = await b.newPage({ viewport: { width: 1440, height: 900 } });
    await q.goto(url);
    await q.waitForTimeout(3800);
    await q.context().close();
  }
  const p = await b.newPage(
    process.env.MOVIL
      ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 900 } },
  );
  if (process.env.CPU) {
    const cdp = await p.context().newCDPSession(p);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.CPU) });
  }
  await p.addInitScript(() => {
    const d: Toma = { s: [], fuera: 0, origen: [], caja: '', fcp: 0 };
    (window as unknown as { __c: Toma }).__c = d;
    const pista = (): HTMLElement | null =>
      document.querySelector<HTMLElement>('.preloader__track') ??
      [...document.querySelectorAll<HTMLElement>('body div')].find((e) => {
        const s = e.getAttribute('style') ?? '';
        return s.includes('width:70px') && s.includes('height:16px');
      }) ??
      null;
    let tr: HTMLElement | null = null;
    const f = (t: number): void => {
      tr = tr?.isConnected ? tr : pista();
      if (tr) {
        const cs = [...tr.children].map((e) => getComputedStyle(e));
        if (!d.origen.length) {
          d.origen = cs.map((c) => c.transformOrigin);
          const c = getComputedStyle(tr);
          d.caja = `${c.width}×${c.height} · overflow ${c.overflow} · clip ${c.clipPath}`;
        }
        const lab =
          document.querySelector<HTMLElement>('[data-loading-label]') ??
          tr.parentElement?.querySelector<HTMLElement>('span[aria-hidden][style*="absolute"]') ??
          null;
        let capa: HTMLElement | null = tr;
        while (capa && getComputedStyle(capa).position !== 'fixed') capa = capa.parentElement;
        d.s.push({
          t,
          m: cs.map((c) =>
            c.transform === 'none'
              ? [1, 0, 0, 1, 0, 0]
              : c.transform
                  .replace(/^matrix\(|\)$/g, '')
                  .split(',')
                  .map(Number),
          ),
          op: cs.map((c) => Number(c.opacity)),
          clip: cs.map((c) => c.clipPath),
          txt: lab?.textContent ?? '',
          txtOp: lab ? Number(getComputedStyle(lab).opacity) : 0,
          corte: capa ? getComputedStyle(capa).clipPath : '',
        });
      } else if (d.s.length && !d.fuera) d.fuera = t;
      if (!d.fuera) requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  await p.goto(url);
  await p.waitForFunction(() => (window as unknown as { __c: Toma }).__c.fuera > 0, null, {
    timeout: 30_000,
  });
  const r = await p.evaluate(() => {
    const c = (window as unknown as { __c: Toma }).__c;
    c.fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
    return c;
  });
  await b.close();
  return r;
}

for (const [n, url] of sitios) {
  const tomas: Toma[] = [];
  for (let k = 0; k < RONDAS; k++) tomas.push(await tomar(url));
  writeFileSync(`recon/cubitos-${n}${process.env.CALIENTE ? '-caliente' : ''}.json`, JSON.stringify(tomas));
  for (const [k, c] of tomas.entries()) {
    if (process.env.RESUMEN) {
      const g = (q: Cuadro | undefined, i: number): number =>
        (Math.atan2(q?.m[i]?.[1] ?? 0, q?.m[i]?.[0] ?? 1) * 180) / Math.PI;
      const pausas = [0, 1, 2, 3].map((i) =>
        Math.max(
          ...c.s.map((q, j) => {
            const a = c.s[j - 1];
            return a && g(q, i) > 0.05 && g(a, i) < 89.95 ? q.t - a.t : 0;
          }),
        ).toFixed(0),
      );
      const ini = c.s.find((q) => g(q, 0) > 0.05)?.t ?? 0;
      console.log(
        `${n} #${k + 1} · capa vacía ${(ini - c.fcp).toFixed(0)} ms · cuadro más largo por vuelco ${pausas.join(' / ')} ms · capa en pantalla ${(c.fuera - c.fcp).toFixed(0)} ms`,
      );
      continue;
    }
    console.log(
      `\n== ${n} #${k + 1} · FCP ${c.fcp.toFixed(0)} · primer cuadro con pista ${c.s[0]?.t.toFixed(0)} · fuera ${c.fuera.toFixed(0)}`,
    );
    if (!k) console.log(`   pista ${c.caja}\n   orígenes ${c.origen.join(' | ')}`);
    const ang = (m: number[]): number => (Math.atan2(m[1] ?? 0, m[0] ?? 1) * 180) / Math.PI;
    for (let i = 0; i < 4; i++) {
      const v = c.s.map((q) => ({ t: q.t, a: ang(q.m[i] ?? []), x: q.m[i]?.[4] ?? 0, y: q.m[i]?.[5] ?? 0 }));
      const fin = v.at(-1);
      const cambia = (g: (q: (typeof v)[0]) => number): string => {
        const ini = v.findIndex((q) => Math.abs(g(q) - g(v[0] ?? q)) > 0.05);
        if (ini < 0) return 'no cambia';
        let f = v.length - 1;
        while (f > 0 && Math.abs(g(v[f - 1] ?? v[0]!) - g(fin ?? v[0]!)) < 0.05) f--;
        const hueco = Math.max(...v.slice(ini, f + 1).map((q, j) => q.t - (v[ini + j - 1]?.t ?? q.t)));
        return `${g(v[0]!).toFixed(1)}→${g(fin!).toFixed(1)} de ${v[Math.max(0, ini - 1)]!.t.toFixed(0)} a ${v[f]!.t.toFixed(0)} (${(v[f]!.t - v[Math.max(0, ini - 1)]!.t).toFixed(0)} ms, cuadro máx ${hueco.toFixed(0)})`;
      };
      console.log(
        `   cubo ${i + 1}: giro ${cambia((q) => q.a)} · x ${cambia((q) => q.x)} · y ${cambia((q) => q.y)}`,
      );
    }
    const tx = c.s.filter((q, i) => i > 0 && q.txt !== c.s[i - 1]?.txt);
    console.log(
      `   texto: ${tx.length} estados de ${tx[0]?.t.toFixed(0)} a ${tx.at(-1)?.t.toFixed(0)} · ${tx
        .slice(0, 5)
        .map((q) => JSON.stringify(q.txt))
        .join(' ')} … ${JSON.stringify(c.s.at(-1)?.txt)}`,
    );
    console.log(`   corte empieza a ${c.s.find((q) => q.corte.startsWith('polygon'))?.t.toFixed(0)}`);
  }
}
pv.stop();
process.exit(0);
