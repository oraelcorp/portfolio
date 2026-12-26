// src/core/diag.ts — panel de diagnóstico que corre EN EL TELÉFONO. Se activa con `?diag`.
//
// Por qué existe: el retrato no aparece en el iPhone de Javier y desde aquí no hay forma de
// mirar dentro de ESE teléfono — Safari Web Inspector remoto necesita un Mac con el móvil
// enchufado. Todas mis mediciones han salido de emuladores de escritorio, y por eso di por
// arreglado algo que en su móvil sigue roto. Esto lo sustituye: enseña en la propia pantalla el
// estado real del <video>, del canvas y de la consola, para que una captura valga como prueba.
//
// Lo que contesta, en este orden (que es el orden en que se puede romper):
//   1. ¿Está el teléfono viendo el build con el arreglo, o un `index.html` cacheado?
//   2. ¿Hay WebGL2, o se cayó al fallback de Canvas 2D?
//   3. ¿Está el <video> EN el DOM, y con qué estilo calculado? (el arreglo depende de eso)
//   4. ¿Ha cargado y está reproduciéndose, o `play()` fue rechazado?
//   5. ¿Llega tinta al canvas? — que es lo único que decide si se ve o no se ve.
//   6. ¿A cuántos cuadros por segundo va el retrato en ESTE teléfono? (medición de 10 s)

import type { Module } from './utils.ts';

const CSS = `
position:fixed;left:0;right:0;bottom:0;z-index:2147483647;max-height:70vh;overflow:auto;
background:#000;color:#0f0;font:11px/1.45 ui-monospace,SFMono-Regular,Menlo,monospace;
padding:8px 10px;border-top:2px solid #0f0;white-space:pre-wrap;word-break:break-word;
-webkit-user-select:text;user-select:text`;

/** Lo que el panel lee del motor del retrato. */
interface Motor {
  etapa?: string;
  avisosMedio?: string[];
  clip?: HTMLVideoElement | null;
  fuenteActual?: string;
  motivoFoto?: string | null;
  playError?: string;
  cuadros?: number;
  muestreos?: number;
  lastFrameMs?: number;
}
const elMotor = (): Motor | undefined => (window as unknown as { __asciiGL?: Motor }).__asciiGL;

const MEDIR_S = 10;
const LIBRE_S = 3;
/** Resultado de la última medición de cuadros por segundo, ya en texto. */
let fps: string[] = ['FPS       (se mide solo al terminar de aparecer el retrato)'];

/** Intervalos entre cuadros de la página durante `s` segundos. */
function intervalos(s: number, porCuadro: () => void = () => {}): Promise<number[]> {
  return new Promise((ok) => {
    const d: number[] = [];
    let t0 = 0;
    let antes = 0;
    const paso = (t: number): void => {
      if (t0 === 0) t0 = t;
      else {
        d.push(t - antes);
        porCuadro();
      }
      antes = t;
      if (t - t0 < s * 1000) requestAnimationFrame(paso);
      else ok(d);
    };
    requestAnimationFrame(paso);
  });
}

/**
 * Cuadros por segundo del retrato, y los que da el teléfono SIN él. Hacen falta los dos: con bajo
 * consumo iOS limita la página a 30, y sin la referencia ese tope parecería culpa del retrato.
 */
async function medirFps(conScroll = false): Promise<void> {
  const m = elMotor();
  const canvas = document.querySelector<HTMLCanvasElement>('[data-ascii]');
  if (!m || !canvas) {
    fps = ['FPS       no hay motor WebGL que medir'];
    return;
  }
  // Con scroll: la página sube y baja sola por el hero, un viaje cada 4 s, y así entra el parallax
  // en la cuenta. La parte sin retrato se mide con el mismo vaivén.
  const hero = document.querySelector<HTMLElement>('[data-section="hero"]');
  const y0 = window.scrollY;
  const inicio = performance.now();
  let maxY = 0;
  const vaiven = (): void => {
    if (!conScroll || !hero) return;
    const fase = ((performance.now() - inicio) / 4000) % 1;
    window.scrollTo(0, (fase < 0.5 ? fase : 1 - fase) * 2 * 0.85 * hero.offsetHeight);
    const caja = hero.querySelector<HTMLElement>('[data-hero-visual]');
    // Lo que se ha movido el retrato respecto a su sección: 0 = sin parallax
    if (caja) maxY = Math.max(maxY, caja.getBoundingClientRect().top - hero.getBoundingClientRect().top - y1);
  };
  const visual = hero?.querySelector<HTMLElement>('[data-hero-visual]');
  if (conScroll) window.scrollTo(0, 0);
  if (conScroll) await intervalos(0.5);
  const y1 = visual && hero ? visual.getBoundingClientRect().top - hero.getBoundingClientRect().top : 0;
  const cuadros0 = m.cuadros ?? 0;
  const muestreos0 = m.muestreos ?? 0;
  const ms: number[] = [];

  // Cuadros nuevos del vídeo, si está en marcha y el navegador los cuenta
  let delVideo = 0;
  let midiendo = true;
  const clip = m.clip?.isConnected && 'requestVideoFrameCallback' in m.clip ? m.clip : null;
  const alCuadro = (): void => {
    delVideo++;
    if (midiendo) clip?.requestVideoFrameCallback(alCuadro);
  };
  clip?.requestVideoFrameCallback(alCuadro);

  const d = await intervalos(MEDIR_S, () => {
    ms.push(m.lastFrameMs ?? 0);
    vaiven();
  });
  midiendo = false;
  const s = d.reduce((a, b) => a + b, 0) / 1000;
  const retrato = ((m.cuadros ?? 0) - cuadros0) / s;
  const muestreos = ((m.muestreos ?? 0) - muestreos0) / s;
  const fuente = m.fuenteActual ?? '?';

  // Sin caja, el motor para su bucle (y lo reanuda al volver): lo que queda es el resto de la página
  canvas.style.display = 'none';
  const libre = await intervalos(LIBRE_S, vaiven);
  canvas.style.display = '';
  if (conScroll) window.scrollTo(0, y0);

  const orden = (v: number[]): number[] => [...v].sort((a, b) => a - b);
  const pct = (v: number[], p: number): number => orden(v)[Math.floor(p * (v.length - 1))] ?? 0;
  const cadencia = pct(libre, 0.5);
  const lentos = d.filter((x) => x > cadencia * 1.5).length;
  const libreFps = libre.length / (libre.reduce((a, b) => a + b, 0) / 1000);
  const peor = Math.max(...d);
  fps = [
    `FPS       RETRATO ${retrato.toFixed(1)}  ·  SIN RETRATO ${libreFps.toFixed(1)}`,
    `          lentos ${((100 * lentos) / d.length).toFixed(1)} % · peor cuadro ${peor.toFixed(0)} ms · dibujo p90 ${pct(ms, 0.9).toFixed(1)} ms`,
    `          fuente=${fuente} · video ${clip ? (delVideo / s).toFixed(1) : '-'}/s · muestreos ${muestreos.toFixed(1)}/s · ${s.toFixed(0)} s · ${new Date().toLocaleTimeString()}`,
  ];
  if (conScroll)
    fps.push(`          CON SCROLL · parallax ${maxY > 1 ? `activo (${maxY.toFixed(0)} px)` : 'APAGADO'}`);
  if (peor > 1000)
    fps.push('          OJO: la página se quedó parada a mitad (¿otra app?). Repite con MEDIR FPS.');
}

/** Se pregunta UNA vez: crear un contexto por refresco agota los del navegador y tira el del retrato. */
let webgl2: string | null = null;
function hayWebgl2(): string {
  if (webgl2 === null) {
    try {
      webgl2 = document.createElement('canvas').getContext('webgl2') ? 'sí' : 'NO (fallback 2D)';
    } catch {
      webgl2 = 'excepción al pedirlo';
    }
  }
  return webgl2;
}

/** Tinta del canvas, submuestreada: en un teléfono no hace falta leer 700x797 enteros. */
function tinta(c: HTMLCanvasElement | null): number {
  if (!c || !c.width) return -1;
  try {
    const off = document.createElement('canvas');
    off.width = 100;
    off.height = Math.max(1, Math.round((c.height / c.width) * 100));
    const x = off.getContext('2d');
    if (!x) return -1;
    x.drawImage(c, 0, 0, off.width, off.height);
    const d = x.getImageData(0, 0, off.width, off.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0) >= 26) n++;
    }
    return n;
  } catch {
    return -2; // el canvas no se dejó leer (contexto perdido, o el navegador lo bloqueó)
  }
}

function informe(): string {
  const c = document.querySelector<HTMLCanvasElement>('[data-ascii]');
  const v = document.querySelector<HTMLVideoElement>('video');
  const build =
    document.querySelector<HTMLMetaElement>('meta[name="javier:build"]')?.content ?? '(sin sello)';
  const errores = ((window as unknown as { __errores?: string[] }).__errores ?? []).slice(-6);

  const L: string[] = [];
  const linea = (k: string, val: string | number | boolean | null | undefined): void => {
    L.push(`${k.padEnd(9)} ${String(val)}`);
  };

  const t = tinta(c);
  L.push(t > 200 ? '### RETRATO CON TINTA ###' : '### RETRATO VACIO ###');
  linea('TINTA', `${t}  (>200 = se ve algo)`);
  L.push(...fps);
  L.push('');
  linea('BUILD', build);
  linea('PANTALLA', `${window.innerWidth}x${window.innerHeight} dpr ${window.devicePixelRatio}`);
  linea('REDUCIDO', window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  linea('UA', navigator.userAgent);
  L.push('');

  // --- motor -------------------------------------------------------------------------
  linea('WEBGL2', hayWebgl2());
  linea('MOTOR', c?.dataset.glReady ? 'WebGL2' : c?.dataset.reveal !== undefined ? 'Canvas 2D' : '¿ninguno?');
  linea(
    'CANVAS',
    c
      ? `${c.width}x${c.height} · css ${Math.round(c.getBoundingClientRect().width)}x${Math.round(c.getBoundingClientRect().height)}`
      : 'NO EXISTE',
  );
  linea(
    'GL',
    c
      ? `ready=${c.dataset.glReady ?? '-'} reveal=${c.dataset.glReveal ?? '-'} grid=${c.dataset.glGrid ?? '-'} seq=${c.dataset.glSeq ?? '-'} ms=${c.dataset.glMs ?? '-'}`
      : '-',
  );
  L.push('');

  // --- arranque del motor (Fase 4b de exp-aktiv) ----------------------------------------
  // Sin esto, "sin motor y sin <video>" no dice en qué `await` se paró el arranque.
  const motor = elMotor();
  linea('ETAPA', motor ? (motor.etapa ?? '(sin dato)') : 'NO HAY MOTOR WebGL (¿no se creó?)');
  // Qué se está dibujando: el vídeo, o la foto de respaldo y por qué entró.
  linea(
    'FUENTE',
    motor
      ? `${motor.fuenteActual ?? '?'}${motor.motivoFoto ? `  (foto porque: ${motor.motivoFoto})` : ''}`
      : '-',
  );
  L.push('');

  // --- el <video>, que es donde estaba la causa raíz -----------------------------------
  const suelto = motor?.clip && !motor.clip.isConnected ? motor.clip : null;
  if (!v && suelto) {
    linea(
      'VIDEO',
      `FUERA DEL DOM rs=${suelto.readyState} net=${suelto.networkState} paused=${suelto.paused}`,
    );
    linea(
      '',
      `t=${suelto.currentTime.toFixed(2)} intrinseco=${suelto.videoWidth}x${suelto.videoHeight} err=${suelto.error?.code ?? '-'} buffered=${suelto.buffered.length ? suelto.buffered.end(0).toFixed(2) : '-'}s`,
    );
  } else if (!v) {
    linea('VIDEO', 'NO HAY <video> EN EL DOM  <-- el arreglo no ha llegado a este teléfono');
  } else {
    const cs = getComputedStyle(v);
    const r = v.getBoundingClientRect();
    linea('VIDEO', `conectado=${v.isConnected} rs=${v.readyState} net=${v.networkState} paused=${v.paused}`);
    linea(
      '',
      `t=${v.currentTime.toFixed(2)} intrinseco=${v.videoWidth}x${v.videoHeight} err=${v.error?.code ?? '-'}`,
    );
    // Esto es lo que no puedo ver desde fuera: cómo compone iOS ese elemento DE VERDAD.
    linea('V.ESTILO', `display=${cs.display} visibility=${cs.visibility} opacity=${cs.opacity}`);
    linea(
      '',
      `caja=${Math.round(r.width)}x${Math.round(r.height)} en (${Math.round(r.left)},${Math.round(r.top)})`,
    );
    linea(
      'V.ATTR',
      `muted=${v.muted} playsinline=${v.hasAttribute('playsinline')} webkit=${v.hasAttribute('webkit-playsinline')}`,
    );
    linea('PLAY()', motor?.playError ?? '(sin error)');
  }
  const avisos = motor?.avisosMedio ?? [];
  linea('AVISOS', avisos.length ? '' : '(ninguno del <video>)');
  // Los primeros: lo que importa es hasta qué aviso llegó el arranque, no los del bucle.
  for (const a of avisos.slice(0, 12)) L.push(`  ${a}`);
  L.push('');
  // Bug 2, comprobable a ojo en el propio teléfono: se abre el menú, se toca un enlace y se
  // mira si `y` cambia. `lenis-stopped` es la clase que Lenis pone en <html> mientras está
  // parado — que era justo la causa: con Lenis parado descartaba el scrollTo.
  const menu = document.querySelector<HTMLElement>('[data-menu]');
  linea(
    'SCROLL',
    `y=${Math.round(window.scrollY)} lenis=${document.documentElement.className.includes('lenis-stopped') ? 'PARADO' : 'en marcha'} menu=${menu?.dataset.open === 'true' ? 'abierto' : 'cerrado'}`,
  );

  L.push('');
  linea('ERRORES', errores.length);
  for (const e of errores) L.push(`  ${e}`);
  return L.join('\n');
}

export function initDiag(): Module {
  if (!new URLSearchParams(window.location.search).has('diag')) return { destroy() {} };

  const caja = document.createElement('div');
  caja.style.cssText = CSS;
  const cuerpo = document.createElement('div');
  const barra = document.createElement('div');
  barra.style.cssText = 'display:flex;gap:8px;margin-bottom:6px';

  const boton = (texto: string, alPulsar: () => void): HTMLButtonElement => {
    const b = document.createElement('button');
    b.textContent = texto;
    b.style.cssText =
      'flex:1;background:#0f0;color:#000;border:0;padding:9px 6px;font:bold 11px ui-monospace,monospace';
    b.addEventListener('click', alPulsar);
    return b;
  };

  // Reintentar `play()` con un gesto real: es la única forma de distinguir "la política de
  // autoplay lo bloquea" de "no dibuja pase lo que pase", y en un emulador no se puede probar.
  barra.append(
    boton('MEDIR FPS', () => void medir()),
    boton('FPS CON SCROLL', () => void medir(true)),
    boton('REINTENTAR PLAY', () => {
      const v = document.querySelector('video');
      void v?.play().catch((e: Error) => {
        (window as unknown as { __errores?: string[] }).__errores?.push(`play manual: ${e.name}`);
      });
    }),
    boton('COPIAR', () => {
      void navigator.clipboard?.writeText(informe()).catch(() => {});
    }),
    boton('OCULTAR', () => caja.remove()),
  );

  caja.append(barra, cuerpo);
  document.body.appendChild(caja);

  // Mientras se mide, el panel se queda en una línea y no se refresca: leer el canvas y taparlo
  // cambiarían justo lo que se está midiendo.
  let ocupado = false;
  let solo = false; // la medición automática ya se lanzó
  const medir = async (conScroll = false): Promise<void> => {
    if (ocupado) return;
    ocupado = true;
    barra.style.display = 'none';
    cuerpo.textContent = `MIDIENDO FPS… ${MEDIR_S + LIBRE_S} s. No toques la pantalla (al final el jaguar se oculta un momento).`;
    await medirFps(conScroll);
    barra.style.display = 'flex';
    ocupado = false;
    pintar();
  };
  const pintar = (): void => {
    if (ocupado) return;
    if (!solo && document.querySelector<HTMLElement>('[data-ascii]')?.dataset.glReveal === '1.000') {
      solo = true;
      void medir();
      return;
    }
    cuerpo.textContent = informe();
  };
  pintar();
  const id = window.setInterval(pintar, 700);

  return {
    destroy() {
      window.clearInterval(id);
      caja.remove();
    },
  };
}
