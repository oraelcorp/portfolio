// src/core/preloader.ts — overlay de acento con los cuatro cuadrados que vuelcan + "LOADING"
// y salida en "caída": un corte que gira sobre la esquina inferior izquierda. Fase 2; indicador
// remedido en exp/cubitos (scripts/recon-cubitos.ts); salida remedida en exp-preloader-pill, Fase 1.
// La referencia NO usa contador 000→100 (diff.md §B2) ni bloques que se rellenan: cada cubo sale de
// encima del anterior y RUEDA 90° sobre la esquina inferior derecha de ese, hasta llenar la pista (§6.1).

import { gsap } from './gsap.ts';
import { prefersReducedMotion, type Module } from './utils.ts';

const SESSION_KEY = 'javier:preloaded';

/** Medidas del indicador, tomadas de la referencia (§6.1). */
const BLOCK = 16; // px — lado del cubo
const GAP = 2; // px — aire entre cubos: lo único que avanza mientras vuelca
const STEP = BLOCK + GAP;
const TUMBLE = 0.5; // s — duración de un vuelco de 90°, con expo.inOut: a la vista son ~0.2 s
const STAGGER = 0.376; // s — cada cuánto arranca el siguiente
const SCRAMBLE = 0.8; // s — lo que tarda "LOADING" en resolverse; arranca con el primer cubo
/** Capa vacía antes del primer cubo, como mínimo: si la carga va con tirones, se alarga. */
const VACIO = 0.35; // s
/** Mismo repertorio que la rampa del retrato ASCII, para que la textura sea la del sitio. */
const SCRAMBLE_CHARS = '#%@8&0OZXYUJCLQ+-~:;/\\|1379ABDEF';

/**
 * Salida, MEDIDA en la referencia (`scripts/recon-preloader-salida.ts` → recon/preloader-salida.txt).
 * Un solo progreso 0 → 1 lleva la punta del corte por los BORDES de la pantalla: la primera mitad
 * recorre el de arriba y la segunda baja por el derecho, con el pivote fijo abajo a la izquierda.
 * Lo que se anima es ese recorrido en %, no el ángulo: es igual a 1440×900, 900×900 y 390×844,
 * mientras que el ángulo cambia con la proporción de la pantalla.
 */
const EXIT = {
  dur: 1.05,
  ease: 'expo.inOut',
  /** La capa se retira aquí, sin esperar a la cola del ease: queda una cuña del ~0.6 % del alto. */
  corte: 0.86,
  /** Los cuadrados y "LOADING" se funden al empezar, antes de que el corte los alcance. */
  contenido: 0.14,
  contenidoDur: 0.28,
} as const;

/**
 * Lo que la referencia espera, con la capa ya fuera, para lanzar el menú y la onda del retrato (y el H1
 * en móvil), en segundos. Es un `setTimeout` de 0.25 más lo que tarda en reaccionar: medido a velocidad real en `scripts/recon-menu-onda.ts`.
 */
export const TRAS_CAPA = 0.27;

/** Polígono de la capa para un progreso 0 → 1 de la salida. En %, así que vale al redimensionar. */
function cutPath(p: number): string {
  return p <= 0.5
    ? `polygon(0% 100%, ${p * 200}% 0%, 100% 0%, 100% 100%)`
    : `polygon(0% 100%, 100% ${(p - 0.5) * 200}%, 100% 100%)`;
}

/**
 * Espera a las fuentes (sin bloquear si fallan). Hasta el 2026-12-26 también precargaba
 * `portrait.png`, herencia del Canvas 2D: con el vídeo como fuente, cada visita bajaba una foto que
 * casi nunca se usa. Ahora la pide quien la necesita (respaldo, `?2d`, `?glphoto` o el pie), y los
 * dos motores ya esperan a su fuente antes de lanzar la onda.
 */
async function assetsReady(): Promise<void> {
  await document.fonts.ready.catch(() => undefined);
}

const cuadro = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

/**
 * Adelanta un trabajo de la GPU que congelaba la página al bajar el menú. El destello del texto de los
 * botones (`.btn__text`) es un degradado, y la primera vez que se pinta uno desalineado de la rejilla de
 * píxeles Chrome compila un shader de 230–400 ms (scripts/perfil-frio.ts). Se pinta aquí una letra con
 * el mismo degradado, casi transparente, mientras la capa está vacía; se va con ella. Dos cuadros
 * después de arrancar, para no retrasar el primer pintado.
 * Resuelve cuando la página lleva ASIENTO ms sin tirones: así ese trabajo nunca cae en un vuelco.
 */
const ASIENTO = 120;
const ASIENTO_MAX = 1500;
async function calentarDestello(el: HTMLElement): Promise<void> {
  await cuadro();
  const inicio = await cuadro();
  const s = document.createElement('span');
  s.className = 'btn__text preloader__calentar';
  s.ariaHidden = 'true';
  s.textContent = 'O';
  el.append(s);

  let previo = inicio;
  let tiron = inicio;
  while (previo - tiron < ASIENTO || previo - inicio < VACIO * 1000) {
    const t = await cuadro();
    if (t - previo > 40) tiron = t;
    previo = t;
    if (t - inicio > ASIENTO_MAX) return;
  }
}

export interface Preloader extends Module {
  /**
   * Resuelve cuando el overlay ARRANCA su salida. El hero ya no cuelga de aquí sino de `done`
   * (exp-aktiv, Fase 3: la referencia deja un hueco medido tras irse el overlay); se conserva
   * para quien necesite el instante en que empieza a irse.
   */
  readonly exiting: Promise<void>;
  /** Resuelve cuando el overlay ya se ha ido: aquí arrancan el barrido del retrato (§6.3) y,
      tras el hueco medido, la entrada del hero. */
  readonly done: Promise<void>;
}

export function initPreloader(): Preloader {
  const el = document.querySelector<HTMLElement>('[data-preloader]');

  if (!el) {
    return { exiting: Promise.resolve(), done: Promise.resolve(), destroy() {} };
  }

  // Solo la primera visita de la sesión (§6.1)
  if (sessionStorage.getItem(SESSION_KEY) === '1') {
    el.remove();
    return { exiting: Promise.resolve(), done: Promise.resolve(), destroy() {} };
  }

  // Se avisa en cuanto empieza la salida, para que el hero entre por debajo mientras se va
  let startExit = (): void => {};
  const exiting = new Promise<void>((resolve) => {
    startExit = resolve;
  });

  // El overlay ya viene visible del HTML (ver el script en línea de index.html): aquí solo
  // se marca que la carga está en curso, para el CSS que congela el scroll de fondo.
  document.documentElement.dataset.loading = 'true';

  const reduced = prefersReducedMotion();
  const blocks = [...el.querySelectorAll<HTMLElement>('[data-block]')];
  const label = el.querySelector<HTMLElement>('[data-loading-label]');
  let tl: gsap.core.Timeline | null = null;

  const done = (async (): Promise<void> => {
    const asentada = calentarDestello(el);
    let rodados: Promise<unknown> = new Promise((r) => setTimeout(r, 300));

    if (reduced) {
      // Estado final directo: la pista llena, sin vuelcos ni scramble.
      gsap.set(blocks, { rotate: 90, x: (i: number) => STEP * i - BLOCK });
      if (label) {
        label.textContent = 'LOADING';
        label.dataset.resolved = '';
      }
    } else {
      await asentada;
      // Cada cubo aparece justo encima del anterior, que lo tapa, y vuelca sobre su esquina: el pivote
      // es la inferior derecha de los dos. El primero sale de detrás del borde izquierdo de la pista.
      const rodar = gsap.timeline();
      tl = rodar;
      blocks.forEach((b, i) => {
        const x = STEP * i - BLOCK;
        if (i > 0) rodar.set(b, { x: x - GAP }, i * STAGGER);
        rodar.to(b, { rotate: 90, x, duration: TUMBLE, ease: 'expo.inOut' }, i * STAGGER);
      });

      if (label) {
        rodar.to(
          label,
          {
            duration: SCRAMBLE,
            ease: 'none',
            // `speed` por defecto: con 0.6 la cola apenas cambiaba y salían 6 estados frente
            // a los ~20 de la referencia. El juego de caracteres sale de la rampa del retrato
            // ASCII, para que la textura del scramble sea la misma del resto del sitio.
            scrambleText: { text: 'LOADING', chars: SCRAMBLE_CHARS, newClass: 'is-set' },
            // El plugin deshace el envoltorio .is-set al acabar, así que el estado final
            // necesita su propia marca o el texto se queda tenue para siempre.
            onComplete: () => {
              label.dataset.resolved = '';
            },
          },
          0,
        );
      }
      rodados = new Promise((r) => rodar.eventCallback('onComplete', r));
    }

    await assetsReady();

    // El overlay nunca se va a media secuencia: espera a que los cuatro hayan aterrizado.
    await rodados;

    tl?.kill();
    tl = null;

    sessionStorage.setItem(SESSION_KEY, '1');
    document.documentElement.dataset.loading = 'false';

    // A partir de aquí el hero puede entrar: lo hará por debajo del overlay que se va (§6.1)
    startExit();

    if (reduced) {
      await gsap.to(el, { autoAlpha: 0, duration: 0.3, ease: 'none' });
    } else {
      const cut = { p: 0 };
      const exit = gsap
        .timeline()
        .to(cut, {
          p: 1,
          duration: EXIT.dur,
          ease: EXIT.ease,
          onUpdate: () => {
            el.style.clipPath = cutPath(cut.p);
          },
        })
        .to(
          [...el.children],
          { opacity: 0, duration: EXIT.contenidoDur, ease: 'power3.out' },
          EXIT.contenido,
        );
      tl = exit;
      await new Promise<void>((resolve) => {
        exit.call(resolve, undefined, EXIT.corte);
      });
      exit.kill();
      tl = null;
    }

    el.remove();
  })();

  return {
    exiting,
    done,
    destroy() {
      tl?.kill();
      gsap.killTweensOf(el);
      el.remove();
      document.documentElement.dataset.loading = 'false';
    },
  };
}
