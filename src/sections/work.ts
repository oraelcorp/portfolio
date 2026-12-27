// src/sections/work.ts — showcase: la pastilla "VIEW PROJECT" sigue al cursor y el marcador
// de pestañas cae al proyecto activo (§6.7). Fase 4; pastilla igualada a la referencia en
// exp-preloader-pill (scripts/recon-pastilla.ts).
//
// Es UN seguidor `position: fixed` en coordenadas de viewport que no se desmonta al salir de la
// figura. La posición vive en el seguidor y el giro y la escala en el cartel: mezclarlos fue lo
// que dejaba la pastilla pegada al borde al salir y volver a entrar.

import { gsap, ScrollTrigger } from '../core/gsap.ts';
import { isTouch, prefersReducedMotion, type Module } from '../core/utils.ts';
/** Pastilla: valores medidos en good-fella (recon/pastilla.txt). */
const PILL = {
  follow: 0.7,
  followEase: 'expo.out',
  /**
   * Inclinación. La referencia la calcula por cuadro y a 60 Hz inclina el doble que a 144; aquí va
   * por tiempo real, calibrada con lo que ella hace a 144 Hz: 0.5° por px en 1/144 s = 3.472° por
   * px/ms, y sus factores por cuadro (0.7, 0.8 y 0.92) pasados a constantes de tiempo en ms.
   */
  tilt: 3.472,
  tiltMax: 7,
  tauVel: 19.5,
  tauTilt: 31.1,
  tauRest: 83.3,
  enter: 0.35,
  enterEase: 'back.out(1.7)',
  leave: 0.25,
  leaveEase: 'power2.inOut',
} as const;

/** Caída del marcador: duración de un salto de una posición, en segundos. */
const DROP_BASE = 0.5;
/** Altura de referencia de esa caída, en px. El resto escala como un cuerpo cayendo: t ∝ √h. */
const DROP_SPAN = 80;
/** Grados de tumbo por píxel de caída, acotado entre 7° y 20°: un giro sutil, no una voltereta. */
const SPIN_PER_PX = 0.12;

export function initWork(): Module {
  const previews = [...document.querySelectorAll<HTMLElement>('[data-work-preview]')];
  const tabs = [...document.querySelectorAll<HTMLElement>('[data-work-tab]')];
  if (previews.length === 0) return { destroy() {} };

  const modules: Module[] = [];
  const reduced = prefersReducedMotion();

  // ---------------------------------------------------------------- marcador de pestañas
  const marker = document.querySelector<HTMLElement>('[data-work-marker]');
  let setActive = (i: number): void => {
    tabs.forEach((tab, j) => {
      tab.dataset.active = String(i === j);
    });
  };

  if (marker && tabs.length > 0) {
    const slotY = (i: number): number => {
      const slot = tabs[i]?.querySelector<HTMLElement>('.work__slot');
      const wrap = marker.parentElement;
      if (!slot || !wrap) return 0;
      return slot.getBoundingClientRect().top - wrap.getBoundingClientRect().top;
    };
    const slotX = (i: number): number => {
      const slot = tabs[i]?.querySelector<HTMLElement>('.work__slot');
      const wrap = marker.parentElement;
      if (!slot || !wrap) return 0;
      return slot.getBoundingClientRect().left - wrap.getBoundingClientRect().left;
    };

    let current = 0;
    let drop: gsap.core.Timeline | null = null;
    const place = (i: number, animate: boolean): void => {
      const y = slotY(i);
      const x = slotX(i);
      const from = gsap.getProperty(marker, 'y') as number;
      const dist = Math.abs(y - from);

      if (!animate || reduced || dist < 1) {
        drop?.kill();
        gsap.set(marker, { x, y, rotation: 0 });
        return;
      }

      // Caer y rebotar al aterrizar; subir es un salto que se pasa un poco y se asienta.
      // La referencia no anima este marcador (salta): es un diferenciador pedido por Javier.
      const falling = y > from;
      const dur = gsap.utils.clamp(0.35, 0.95, DROP_BASE * Math.sqrt(dist / DROP_SPAN));
      // Un cuadrado que cae tumba un poco sobre su eje y se endereza al posarse. El giro
      // crece con la caída y vuelve a cero con un pequeño rebasamiento al final.
      const spin = (falling ? 1 : -1) * gsap.utils.clamp(7, 20, dist * SPIN_PER_PX);

      drop?.kill();
      drop = gsap
        .timeline()
        .to(marker, { x, y, duration: dur, ease: falling ? 'bounce.out' : 'back.out(1.7)' }, 0)
        .to(marker, { rotation: spin, duration: dur * 0.55, ease: 'power1.in' }, 0)
        .to(marker, { rotation: 0, duration: dur * 0.5, ease: 'back.out(2.2)' }, dur * 0.55);
    };

    marker.dataset.placed = '';
    gsap.set(marker, { x: slotX(0), y: slotY(0) });

    setActive = (i: number): void => {
      tabs.forEach((tab, j) => {
        tab.dataset.active = String(i === j);
      });
      if (i !== current) {
        current = i;
        place(i, true);
      }
    };

    const onResize = (): void => place(current, false);
    window.addEventListener('resize', onResize);
    modules.push({
      destroy() {
        window.removeEventListener('resize', onResize);
        drop?.kill();
        gsap.killTweensOf(marker);
        marker.removeAttribute('data-placed');
        gsap.set(marker, { clearProps: 'all' });
      },
    });
  }

  // --- La pestaña activa sigue al proyecto que se está viendo
  if (tabs.length > 0) {
    const triggers = previews.map((preview, i) =>
      ScrollTrigger.create({
        trigger: preview,
        start: 'top 60%',
        end: 'bottom 40%',
        onToggle: (self) => {
          if (self.isActive) setActive(i);
        },
      }),
    );
    modules.push({
      destroy() {
        for (const t of triggers) t.kill();
      },
    });
  }

  // ---------------------------------------------------------------------------- la pill
  const follower = document.querySelector<HTMLElement>('[data-work-follower]');
  const pill = follower?.querySelector<HTMLElement>('.work__pill') ?? null;

  if (follower && pill && !reduced && !isTouch()) {
    follower.dataset.ready = '';
    const figures = previews
      .map((p) => p.querySelector<HTMLElement>('.work__figure'))
      .filter((f): f is HTMLElement => f !== null);

    const size = { s: 0 };
    let mx = 0;
    let my = 0;
    let prevX = 0;
    let vel = 0;
    let rot = 0;
    /** Se conoce la posición del cursor. */
    let seen = false;
    /** El cursor está sobre una figura. */
    let over = false;
    /** La sección está a la vista. */
    let live = false;
    let ticking = false;

    const paint = (): void => {
      // Gira sobre su base, como colgada del cursor, y crece desde su propio centro.
      pill.style.transform =
        `translate(-50%, 0px) rotate(${rot.toFixed(3)}deg) ` +
        `translateY(-50%) scale(${size.s.toFixed(4)}) translateY(50%)`;
    };
    paint();

    /** Coloca sin viaje: tras estar parada, la pastilla no debe cruzar la pantalla. */
    const place = (): void => {
      prevX = mx;
      vel = 0;
      gsap.set(follower, { x: mx, y: my, overwrite: true });
    };

    /** Parte del camino que se recorre en `dt` ms: igual a cualquier cadencia de pantalla. */
    const ease = (dt: number, tau: number): number => 1 - Math.exp(-dt / tau);

    const frame = (_t: number, delta: number): void => {
      const dt = Math.max(delta, 1);
      vel += ((mx - prevX) / dt - vel) * ease(dt, PILL.tauVel);
      prevX = mx;
      const goal = gsap.utils.clamp(-PILL.tiltMax, PILL.tiltMax, vel * PILL.tilt);
      rot = over ? rot + (goal - rot) * ease(dt, PILL.tauTilt) : rot * Math.exp(-dt / PILL.tauRest);
      paint();
      // Fuera de la sección se para, pero solo cuando el cartel ya ha terminado de encogerse: si
      // no, al irse de golpe (un enlace del menú) se quedaría pintado en mitad de la pantalla.
      if (!live && size.s === 0) {
        gsap.ticker.remove(frame);
        ticking = false;
      }
    };

    const onMove = (e: PointerEvent): void => {
      mx = e.clientX;
      my = e.clientY;
      if (!ticking) {
        seen = true;
        return;
      }
      if (!seen) place();
      else {
        gsap.to(follower, {
          x: mx,
          y: my,
          duration: PILL.follow,
          ease: PILL.followEase,
          overwrite: true,
          force3D: true,
        });
      }
      seen = true;
    };

    const onEnter = (e: MouseEvent): void => {
      over = true;
      if (!seen) {
        // El scroll ha traído la figura bajo un cursor que aún no se había movido.
        mx = e.clientX;
        my = e.clientY;
        seen = true;
        place();
      }
      gsap.fromTo(size, { s: 0 }, { s: 1, duration: PILL.enter, ease: PILL.enterEase, overwrite: true });
    };
    const onLeave = (): void => {
      over = false;
      gsap.to(size, { s: 0, duration: PILL.leave, ease: PILL.leaveEase, overwrite: true });
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    for (const f of figures) {
      f.addEventListener('mouseenter', onEnter);
      f.addEventListener('mouseleave', onLeave);
    }

    // Solo mientras el showcase está a la vista: fuera de él no hay nada que seguir.
    const st = ScrollTrigger.create({
      trigger: previews[0]?.closest('[data-section]') ?? previews[0] ?? document.body,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: (self) => {
        live = self.isActive;
        if (!live) {
          if (over) onLeave();
        } else if (!ticking) {
          ticking = true;
          if (seen) place();
          gsap.ticker.add(frame);
        }
      },
    });

    modules.push({
      destroy() {
        st.kill();
        window.removeEventListener('pointermove', onMove);
        for (const f of figures) {
          f.removeEventListener('mouseenter', onEnter);
          f.removeEventListener('mouseleave', onLeave);
        }
        gsap.ticker.remove(frame);
        gsap.killTweensOf([follower, size]);
        follower.removeAttribute('data-ready');
        gsap.set(follower, { clearProps: 'all' });
        // La pastilla no la gestiona GSAP: se limpia su estilo en línea a mano.
        pill.style.removeProperty('transform');
      },
    });
  }

  return {
    destroy() {
      for (const m of modules) m.destroy();
    },
  };
}
