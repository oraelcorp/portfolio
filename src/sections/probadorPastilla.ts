// src/sections/probadorPastilla.ts — TEMPORAL: probador de la pastilla "VIEW PROJECT" por URL.
// Experimento exp-preloader-pill, Fase 2. `?pill=a|b|c`; sin parámetro el sitio no cambia (= b).
//   a · como la referencia   b · la nuestra (genie, aparece a 80 px)   c · seguimiento de la
//   referencia con nuestra entrada genie
// Cuando Javier elija se fija una y este archivo se borra.

import { gsap } from '../core/gsap.ts';
import { type Module } from '../core/utils.ts';

export type Variante = 'a' | 'b' | 'c';

export function variantePastilla(): Variante {
  const v = new URLSearchParams(window.location.search).get('pill');
  return v === 'a' || v === 'c' ? v : 'b';
}

/** Medido en good-fella (scripts/recon-pastilla.ts → recon/pastilla.txt). */
const REF = {
  seguir: 0.7,
  seguirEase: 'expo.out',
  /** Grados por px que avanza el cursor en un cuadro (velocidad suavizada), y su tope. */
  giro: 0.5,
  giroMax: 35,
  entra: 0.35,
  entraEase: 'back.out(1.7)',
  sale: 0.25,
  saleEase: 'power2.inOut',
} as const;

export interface SeguidorRef {
  mover(x: number, y: number): void;
  /** Coloca sin viaje: al volver a la sección el cursor puede estar en cualquier sitio. */
  colocar(x: number, y: number): void;
  /** Un cuadro: devuelve la inclinación en grados. Sin cartel a la vista, se endereza sola. */
  cuadro(activo: boolean): number;
}

/**
 * Seguimiento de la referencia. La inclinación va POR CUADRO y no por tiempo, igual que allí: así en
 * cada pantalla se ve lo mismo que en su sitio. A cambio, a 60 Hz inclina más que a 144.
 */
export function seguidorReferencia(follower: HTMLElement): SeguidorRef {
  let mx = 0;
  let antes = 0;
  let vel = 0;
  let rot = 0;
  return {
    mover(x, y) {
      mx = x;
      gsap.to(follower, { x, y, duration: REF.seguir, ease: REF.seguirEase, overwrite: true, force3D: true });
    },
    colocar(x, y) {
      mx = x;
      antes = x;
      vel = 0;
      gsap.set(follower, { x, y, overwrite: true });
    },
    cuadro(activo) {
      vel = 0.7 * vel + 0.3 * (mx - antes);
      antes = mx;
      const meta = gsap.utils.clamp(-REF.giroMax, REF.giroMax, vel * REF.giro);
      rot = activo ? rot + (meta - rot) * 0.2 : rot * 0.92;
      return rot;
    },
  };
}

/** Variante (a): el cartel crece desde su centro al entrar en la figura y encoge al salir. */
export function pastillaReferencia(
  follower: HTMLElement,
  pill: HTMLElement,
  figures: HTMLElement[],
): Module & { activar(si: boolean): void } {
  const seg = seguidorReferencia(follower);
  const escala = { s: 0 };
  let activo = false;
  let visto = false;
  let enMarcha = false;
  let x = 0;
  let y = 0;

  pill.style.opacity = '1';
  const pintar = (): void => {
    const giro = seg.cuadro(activo);
    // Gira sobre la base y escala sobre su propio centro, como los dos nodos anidados de allí.
    pill.style.transform =
      `translate(-50%, 0px) rotate(${giro.toFixed(3)}deg) ` +
      `translateY(-50%) scale(${escala.s.toFixed(4)}) translateY(50%)`;
  };
  pintar();

  const mover = (e: MouseEvent): void => {
    x = e.clientX;
    y = e.clientY;
    if (!enMarcha) return;
    if (visto) seg.mover(x, y);
    else seg.colocar(x, y);
    visto = true;
  };
  const entrar = (): void => {
    activo = true;
    gsap.fromTo(escala, { s: 0 }, { s: 1, duration: REF.entra, ease: REF.entraEase, overwrite: true });
  };
  const salir = (): void => {
    activo = false;
    gsap.to(escala, { s: 0, duration: REF.sale, ease: REF.saleEase, overwrite: true });
  };

  document.addEventListener('mousemove', mover, { passive: true });
  for (const f of figures) {
    f.addEventListener('mouseenter', entrar);
    f.addEventListener('mouseleave', salir);
  }

  return {
    activar(si) {
      enMarcha = si;
      if (si) {
        if (visto) seg.colocar(x, y);
        gsap.ticker.add(pintar);
      } else gsap.ticker.remove(pintar);
    },
    destroy() {
      document.removeEventListener('mousemove', mover);
      for (const f of figures) {
        f.removeEventListener('mouseenter', entrar);
        f.removeEventListener('mouseleave', salir);
      }
      gsap.ticker.remove(pintar);
      gsap.killTweensOf(escala);
    },
  };
}

/** Selector en pantalla para cambiar de variante sin escribir la URL. Solo con `?pill=`. */
export function selectorPastilla(actual: Variante): Module {
  if (!new URLSearchParams(window.location.search).has('pill')) return { destroy() {} };
  const barra = document.createElement('nav');
  barra.setAttribute('aria-label', 'Probador de la pastilla');
  barra.className = 't-mono-sm';
  barra.style.cssText =
    'position:fixed;z-index:60;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:2px;';
  for (const [v, rotulo] of [
    ['a', 'A · Referencia'],
    ['b', 'B · Genie'],
    ['c', 'C · Mezcla'],
  ] as const) {
    const a = document.createElement('a');
    a.href = `?pill=${v}#work`;
    a.textContent = rotulo;
    a.style.cssText = `padding:8px 12px;${
      v === actual ? 'background:#39ff6a;color:#0f0e0e' : 'background:#2a292a;color:#eee'
    }`;
    if (v === actual) a.setAttribute('aria-current', 'page');
    barra.append(a);
  }
  document.body.append(barra);
  return {
    destroy() {
      barra.remove();
    },
  };
}
