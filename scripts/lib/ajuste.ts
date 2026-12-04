// scripts/lib/ajuste.ts — ajuste de curvas de animación medidas: inicio, duración y ease.
// Lo usan `ajustar-barrido.ts` (barras de los titulares) y `recon-hero-entrada.ts` (resto del
// hero). Una curva es una lista de [t, progreso 0→1]; se prueba cada ease con nombre de GSAP y
// una cubic-bezier libre (Nelder–Mead), y se devuelve el que menos error cuadrático deja.
import { gsap } from 'gsap';

export type Ease = (p: number) => number;
export type Punto = [number, number];

export const NOMBRES = [
  'none',
  ...['power1', 'power2', 'power3', 'power4', 'sine', 'expo', 'circ'].flatMap((n) => [
    `${n}.in`,
    `${n}.out`,
    `${n}.inOut`,
  ]),
];
export const EASES: Record<string, Ease> = Object.fromEntries(
  NOMBRES.map((n) => [n, gsap.parseEase(n) as Ease]),
);

/** cubic-bezier(x1,y1,x2,y2) evaluada en x, como CSS y como CustomEase. */
export function bezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const bx = (t: number): number => 3 * x1 * t * (1 - t) ** 2 + 3 * x2 * t * t * (1 - t) + t ** 3;
  const by = (t: number): number => 3 * y1 * t * (1 - t) ** 2 + 3 * y2 * t * t * (1 - t) + t ** 3;
  return (x: number): number => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (bx(m) < x) lo = m;
      else hi = m;
    }
    return by((lo + hi) / 2);
  };
}

export const rms = (pts: Punto[], e: Ease, s: number, d: number): number => {
  let acc = 0;
  for (const [t, v] of pts) {
    const p = Math.min(1, Math.max(0, (t - s) / d));
    acc += (e(p) - v) ** 2;
  }
  return Math.sqrt(acc / pts.length);
};

export interface Ajuste {
  ease: string;
  s: number;
  d: number;
  err: number;
}

export function ajustarNombrado(
  pts: Punto[],
  e: Ease,
  s0: number,
  d0: number,
): { s: number; d: number; err: number } {
  let best = { s: s0, d: d0, err: Infinity };
  // De grueso a fino: rejilla de paso ~d0/30 y dos refinados alrededor del mejor.
  const paso = Math.max(4, d0 / 30);
  for (let s = s0 - Math.max(120, d0 * 0.4); s <= s0 + 60; s += paso)
    for (let d = Math.max(40, d0 * 0.5); d <= d0 * 2.2 + 100; d += paso) {
      const err = rms(pts, e, s, d);
      if (err < best.err) best = { s, d, err };
    }
  for (const [radio, fino] of [
    [paso, paso / 4],
    [paso / 4, 0.5],
  ] as const) {
    const g = best;
    for (let s = g.s - radio; s <= g.s + radio; s += fino)
      for (let d = g.d - radio; d <= g.d + radio; d += fino) {
        const err = rms(pts, e, s, d);
        if (err < best.err) best = { s, d, err };
      }
  }
  return best;
}

/** Nelder–Mead mínimo. */
export function nelderMead(f: (x: number[]) => number, x0: number[], paso: number[], iter = 1500): number[] {
  const n = x0.length;
  let simplex = [x0, ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + paso[j]! : v)))];
  let vals = simplex.map(f);
  for (let k = 0; k < iter; k++) {
    const ord = vals.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
    simplex = ord.map(([, i]) => simplex[i]!);
    vals = ord.map(([v]) => v);
    const c = x0.map((_, j) => simplex.slice(0, n).reduce((a, p) => a + p[j]!, 0) / n);
    const peor = simplex[n]!;
    const xr = c.map((v, j) => v + (v - peor[j]!));
    const fr = f(xr);
    if (fr < vals[0]!) {
      const xe = c.map((v, j) => v + 2 * (v - peor[j]!));
      const fe = f(xe);
      if (fe < fr) [simplex[n], vals[n]] = [xe, fe];
      else [simplex[n], vals[n]] = [xr, fr];
    } else if (fr < vals[n - 1]!) [simplex[n], vals[n]] = [xr, fr];
    else {
      const xc = c.map((v, j) => v + 0.5 * (peor[j]! - v));
      const fc = f(xc);
      if (fc < vals[n]!) [simplex[n], vals[n]] = [xc, fc];
      else {
        simplex = simplex.map((p) => p.map((v, j) => simplex[0]![j]! + 0.5 * (v - simplex[0]![j]!)));
        vals = simplex.map(f);
      }
    }
  }
  return simplex[vals.indexOf(Math.min(...vals))]!;
}

export function ajustarBezier(
  pts: Punto[],
  s0: number,
  d0: number,
): { b: number[]; s: number; d: number; err: number } {
  const f = (x: number[]): number => {
    const [s, d, x1, y1, x2, y2] = x as [number, number, number, number, number, number];
    if (x1 < 0 || x1 > 1 || x2 < 0 || x2 > 1 || d < 20 || y1 < -0.5 || y1 > 1.5 || y2 < -0.5 || y2 > 1.5)
      return 9;
    return rms(pts, bezier(x1, y1, x2, y2), s, d);
  };
  let mejor: number[] = [];
  let err = Infinity;
  // Tres arranques (simétrico, entrada lenta, salida lenta) bastan: los cinco de antes daban lo mismo.
  for (const ini of [
    [0.5, 0, 0.5, 1],
    [0.2, 0.6, 0.35, 1],
    [0.6, 0, 0.9, 0.5],
  ]) {
    const x = nelderMead(f, [s0, d0, ...ini], [6, 12, 0.1, 0.1, 0.1, 0.1], 600);
    const e = f(x);
    if (e < err) [mejor, err] = [x, e];
  }
  if (mejor.length === 0) return { b: [NaN, NaN, NaN, NaN], s: NaN, d: NaN, err: NaN };
  const [s, d, ...b] = mejor as [number, number, ...number[]];
  return { b, s, d, err };
}

/** Cruce interpolado de una serie con un umbral, en una dirección, a partir de `desde`. */
export function cruce(pts: Array<[number, number]>, u: number, sube: boolean, desde = -Infinity): number {
  for (let j = 1; j < pts.length; j++) {
    const [t0, v0] = pts[j - 1]!;
    const [t1, v1] = pts[j]!;
    if (t1 < desde) continue;
    if (sube ? v0 < u && v1 >= u : v0 > u && v1 <= u) return t0 + ((u - v0) / (v1 - v0)) * (t1 - t0);
  }
  return NaN;
}

/** Mediana de una lista. */
export const med = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
};

/** Ajuste completo de una curva de progreso: ranking de eases con nombre + bezier libre. */
export function ajustarCurva(pts: Punto[]): {
  nombrado: Ajuste;
  ranking: Ajuste[];
  bez: { b: number[]; s: number; d: number; err: number };
} {
  // Como mucho ~200 puntos: con el reloj ×6 una curva de 500 ms trae ~170 muestras, pero una
  // ventana larga puede traer miles y el ajuste crece con ellas sin ganar precisión.
  const paso = Math.max(1, Math.ceil(pts.length / 200));
  const p = pts.filter((_, i) => i % paso === 0);
  const s0 = cruce(p, 0.01, true);
  const z = cruce(p, 0.99, true, s0);
  const d0 = (Number.isFinite(z) ? z : (p[p.length - 1]?.[0] ?? NaN)) - s0;
  if (p.length < 3 || !Number.isFinite(s0) || !(d0 > 0)) {
    const nada = { ease: '¿?', s: NaN, d: NaN, err: NaN };
    return { nombrado: nada, ranking: [], bez: { b: [NaN, NaN, NaN, NaN], s: NaN, d: NaN, err: NaN } };
  }
  const todos = NOMBRES.map((n) => ({ ease: n, ...ajustarNombrado(p, EASES[n]!, s0, d0) })).sort(
    (a, b) => a.err - b.err,
  );
  const nombrado = todos[0]!;
  return { nombrado, ranking: todos.slice(0, 3), bez: ajustarBezier(p, nombrado.s, nombrado.d) };
}
