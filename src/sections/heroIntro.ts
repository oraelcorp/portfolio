// src/sections/heroIntro.ts — entrada del hero tras el preloader (§6.4).
//
// Todo lo de aquí está MEDIDO en la referencia con el reloj ×6 (`scripts/recon-hero-entrada.ts`
// → recon/hero-entrada.txt, 3 corridas), en tiempo relativo al arranque de la barra de acento
// del H1. Hasta la Fase 3 de exp-aktiv el hero arrancaba cuando el overlay EMPEZABA a irse, y como
// el overlay es del color de la barra, el primer tercio del barrido quedaba tapado.

import { gsap } from '../core/gsap.ts';
import { prefersReducedMotion, type Module } from '../core/utils.ts';
import { barWipe } from '../components/BarWipe.ts';
import { splitReveal } from '../components/SplitReveal.ts';

/** Tiempos medidos, en segundos. */
const H = {
  /**
   * De la capa del preloader retirada al arranque de la barra de acento del H1. En la referencia es
   * un `setTimeout` de 250 ms y, desde 48rem, 0.35 s más. En pantalla salen ~0.61 y ~0.26 s, allí y
   * aquí, con lo que tarda en pintarse. El 0.39 anterior se midió a ×6, que no frena los temporizadores.
   */
  hueco: 0.6,
  huecoMovil: 0.25,
  /** Desfase entre las dos líneas del H1 (Fase 2: 150.0 ms en 3 corridas). */
  h1Lineas: 0.15,
  /** Subtítulo: líneas en `.split-line-mask`, de translateY(100 %) a 0, SIN fundido. */
  sub: 0.15,
  subLineas: 0.05,
  subDur: 0.8,
  /** Botones: el bloque entero sube 20 px y aparece. */
  botones: 0.3,
  botonesDur: 0.6,
  /** Clientes: cada logo sube 20 px y aparece, uno tras otro. */
  clientes: 0.5,
  clientesUno: 0.08,
  clientesDur: 0.5,
  /** Lo que suben botones y clientes, en px (20 en la referencia, en los dos casos). */
  y: 20,
} as const;
/** El mismo en las tres piezas: `power3.out`, RMS ≤ 0.004 contra las curvas reales. */
const EASE = 'power3.out';

/** `done` es el momento en que el overlay del preloader ya se ha ido del todo. */
export function initHeroIntro(done: Promise<void>): Module {
  const title = document.querySelector<HTMLElement>('[data-hero-title]');
  const sub = document.querySelector<HTMLElement>('[data-hero-sub]');
  const actions = document.querySelector<HTMLElement>('[data-hero-actions]');
  const clients = [...document.querySelectorAll<HTMLElement>('[data-hero-clients] > *')];

  if (!title) return { destroy() {} };

  const reduced = prefersReducedMotion();
  // El titular entra con el BARRIDO DE DOS BARRAS (`components/BarWipe.ts`).
  const reveal = barWipe(title, { trigger: 'manual', stagger: H.h1Lineas });
  // El subtítulo, por líneas enmascaradas. `splitReveal` ya resuelve el reduced-motion.
  const subReveal = sub
    ? splitReveal(sub, {
        trigger: 'manual',
        desde: 100,
        duration: H.subDur,
        ease: EASE,
        stagger: H.subLineas,
      })
    : null;

  if (reduced) {
    // Sin animación: todo en su estado final (§6.14)
    gsap.set([actions, ...clients].filter(Boolean), { autoAlpha: 1, y: 0 });
    return {
      destroy() {
        reveal.destroy();
        subReveal?.destroy();
      },
    };
  }

  // Estado inicial antes de que el preloader se vaya
  if (actions) gsap.set(actions, { autoAlpha: 0, y: H.y });
  gsap.set(clients, { autoAlpha: 0, y: H.y });

  let tl: gsap.core.Timeline | null = null;

  // Tras las fuentes, no solo tras el preloader: las barras miden la caja de cada línea, y con la
  // fuente de respaldo la caja es otra.
  void Promise.all([done, document.fonts.ready]).then(() => {
    // Una sola línea de tiempo con el hueco medido como retardo: así todo cuelga del mismo cero.
    const ancho = window.matchMedia('(width >= 48rem)').matches;
    tl = gsap.timeline({ delay: ancho ? H.hueco : H.huecoMovil });
    tl.call(() => reveal.play(), undefined, 0).call(() => subReveal?.play(), undefined, H.sub);
    if (actions) tl.to(actions, { autoAlpha: 1, y: 0, duration: H.botonesDur, ease: EASE }, H.botones);
    tl.to(
      clients,
      { autoAlpha: 1, y: 0, duration: H.clientesDur, ease: EASE, stagger: H.clientesUno },
      H.clientes,
    );
  });

  return {
    destroy() {
      tl?.kill();
      reveal.destroy();
      subReveal?.destroy();
      gsap.killTweensOf([actions, ...clients].filter(Boolean));
    },
  };
}
