// src/sections/heroParallax.ts — el hero sube más lento que el scroll y la sección de cifras le
// pasa por encima. Experimento exp-aktiv, Fase 5 (2026-12-26).
//
// Medido en la referencia (`scripts/recon-parallax.ts`): un solo contenedor con todo el hero dentro,
// translateY = 0.35 × scroll, lineal (residuo 0.00 px), sin retardo, opacidad fija, e igual a 1440
// que a 390. El retrato no se mueve aparte. Nuestro Canvas 2D llevaba un parallax propio que se ha
// quitado para no sumar los dos: ahora los dos motores se mueven con esto.

import { gsap } from '../core/gsap.ts';
import type { Module } from '../core/utils.ts';

const FACTOR = 0.35;
const SIN_REDUCIR = '(prefers-reduced-motion: no-preference)';
/** La misma consulta del bloque vertical de `hero.css`. */
const VERTICAL = '(width < 64rem) and (orientation: portrait)';

/** `?parallax=0` lo apaga, para comparar. */
export function initHeroParallax(): Module {
  const hero = document.querySelector<HTMLElement>('[data-section="hero"]');
  const apagado = new URLSearchParams(window.location.search).get('parallax') === '0';
  if (!hero || apagado) return { destroy() {} };

  const mover = (selector: string): void => {
    gsap.fromTo(
      hero.querySelectorAll(selector),
      { y: 0 },
      {
        y: () => FACTOR * hero.offsetHeight,
        ease: 'none',
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: 'bottom top',
          scrub: true,
          invalidateOnRefresh: true,
        },
      },
    );
  };

  const mm = gsap.matchMedia();
  mm.add(`${SIN_REDUCIR} and (width >= 64rem)`, () => mover('[data-hero-inner]'));
  mm.add(`${SIN_REDUCIR} and (width < 64rem) and (orientation: landscape)`, () => mover('[data-hero-inner]'));
  // En vertical los clientes van DEBAJO de la primera pantalla: moviendo todo el hero, la sección
  // siguiente los taparía antes de que llegaran a verse. Se mueven solo el texto y el retrato; el
  // fundido, el rótulo ASCII y los clientes suben a velocidad normal y les pasan por encima.
  // Decisión de Javier, 2026-12-26.
  mm.add(`${SIN_REDUCIR} and ${VERTICAL}`, () => mover('[data-hero-text], [data-hero-visual]'));

  return { destroy: () => mm.revert() };
}
