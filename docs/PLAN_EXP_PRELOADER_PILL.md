Sesión nueva, experimento nuevo. Reglas iguales que en exp-aktiv: una fase a la vez, medir antes de cambiar (si mi número no coincide con tu medición, gana la tuya), verificar con capturas o video lado a lado, commit por fase y detenerte esperando mi "sigue".

Setup:

- Confirma que main está subido a GitHub con el tag antes-exp-aktiv. Si no, detente y dímelo.
- Crea la rama exp/preloader-pill desde main.
- Guarda este prompt en docs/PLAN_EXP_PRELOADER_PILL.md con una sección "Bitácora", y reléelo al empezar cada fase.

FASE 0 — Contexto (sin código)
Lee el preloader actual (src/core/preloader.ts y su CSS), la pastilla "VIEW PROJECT" de Work (work.ts, work.css) y lo ya medido en recon/ (preloader-seq, pill-box.json, hover-work.json). Resume en 10 líneas cómo funcionan hoy y qué vas a medir.

FASE 1 — Salida del preloader ("caída")
Mi análisis del video de la referencia: la capa de color sale con un clip-path polygon cuya línea de corte GIRA 90° alrededor de la esquina inferior izquierda, de vertical a horizontal. Primero la punta superior recorre el borde de arriba de izquierda a derecha (~0.25 s) y luego baja por el borde derecho hasta dejar una cuña aplastada abajo (~0.6 s más). Total ~0.85 s, ease in-out (lento, rápido, lento). Hoy la nuestra es un wipe recto.

1. Mide la referencia: muestrea a 60 Hz con el reloj ×6 el clip-path del overlay durante la salida (vértices en cada instante), saca la duración, la curva y si la geometría es una rotación pura alrededor de la esquina.
2. Replícala con nuestro verde. Comprueba que el hueco medido de 0.39 s antes del barrido del H1 siga igual.
3. Video lado a lado a 60 fps y cuadros clave. Que funcione también en móvil y se desactive con reduced-motion.

FASE 2 — Pastilla "VIEW PROJECT" que sigue al cursor

1. Mide la referencia en su sección de trabajos: retraso del seguimiento (curva y duración), si se inclina, estira o rota según la velocidad del cursor, cómo aparece y desaparece (escala, opacidad, duración, ease), cómo cambia el texto al pasar de un proyecto a otro, su tamaño y su desfase respecto al cursor.
2. Compáralo con la nuestra en una tabla y replícala. Tiene que ir a 60 fps (transform y opacity, nada que fuerce layout).
3. Video lado a lado moviendo el cursor rápido, lento y entrando y saliendo de la lista.

FASE 3 — Cierre
npm run lint, npm run verify, Lighthouse, resumen del diff contra main y lista de desviaciones. Sin merge.

Empieza por la FASE 0.

---

## Bitácora

- **2026-12-26 · Fase 0** — `main` (d2de4a7) y el tag `antes-exp-aktiv` (edeba3f) confirmados en GitHub; rama creada desde `main` y plan guardado. Sin cambios de código. De los datos crudos ya guardados (`recon/hero-entrada-ref.json`, 2 corridas densas a ×6; la 3.ª solo trae 4 muestras): vértice fijo en la esquina inferior izquierda, la punta llega a la esquina superior derecha a ~528 ms y el overlay se QUITA a ~684 ms con la cuña aún al 87 % (85.5°), sin llegar a 90°. La curva queda SIN decidir: encajan igual de bien x+y con `expo.inOut` 1.05 s (RMS 0.004–0.006) y el ángulo con `power3.inOut` 0.85 s (RMS 0.004–0.005).
- **PARA LA FASE 1** — `RELOJ_LENTO` no escala `setTimeout`: comprobar a velocidad real si el corte al 87 % es de la referencia o de la sonda.
- **PARA LA FASE 2** — `recon/hover-work.json` mide el título del proyecto, no la pastilla. De la pastilla no hay medida de aparición/desaparición: en `work-behavior.json` sale con opacidad 1 en los 349 cuadros, también fuera de la media. Las 8 zonas `data-cursor-text` de la referencia dicen lo mismo: "VIEW PROJECT".
- **PENDIENTE (decisión de Javier, antes de replicar en la Fase 2)** — el "genie" y el acercamiento de 80 px de nuestra pastilla son diferenciadores suyos (`CLAUDE.md`); replicar la referencia los quitaría.
- **2026-12-26 · Fase 1** — `recon-preloader-salida.ts` (15 corridas de la referencia: 1440×900, 900×900 y 390×844, reloj ×6, ×3 y ×1) → `recon/preloader-salida.txt`. **Curva decidida:** un solo progreso de 1.05 s `expo.inOut` lleva la punta por los BORDES (primera mitad el de arriba, segunda el derecho), RMS 0.0007–0.003 en 13 de 15 corridas y 0.005 en las otras dos. No es una rotación con ease: el recorrido en % es el mismo en las tres proporciones y el ángulo no (a 200 ms: 51°, 39° y 21°). Su bundle lo confirma. Gana la medición al ~0.25 + ~0.6 s del vídeo; el total visible sí es ~0.86 s. **Corte:** a velocidad real la capa se quita a 857–875 ms con una cuña del ~0.6 % del alto (≈5 px): prácticamente aplastada. El 87 % de la Fase 0 era de la sonda (la quita un `setTimeout` de 200 ms, que el reloj lento no frena). Los cuadritos y LOADING se funden a +0.14 s, 0.28 s `power3.out`. **Aplicado en `preloader.ts`**, retirando la capa a 0.86 s. Nuestro vs referencia desde el 5 % del borde: punta en la esquina 217 vs 217 ms, capa fuera 555 vs 553–566 ms, igual a 390. Hueco → H1 sin cambio: 392–397 ms. Reduced-motion: 0 cuadros con corte, solo fundido. Móvil con CPU ÷4: 110 fps, ningún cuadro > 25 ms. `check-phase2` 33/33 · `check-phase4` 21/21 · `check-phase8` OK. Vídeos y cuadros en `screenshots/preloader-salida/`.
- **PENDIENTE (decisión de Javier) · el hueco de 0.39 s está mal medido** — se midió a ×6 en exp-aktiv y la referencia usa `setTimeout` de 200 y 250 ms. A velocidad real su hueco es **~0.61 s en escritorio** (603–611 ms, 4 corridas) y **~0.26 s en móvil** (255 y 263 ms). Se deja en 0.39 s porque el plan pide que siga igual.
- **PENDIENTE (decisión de Javier) · el jaguar se ve durante la salida** — aparece entero mientras cae la capa, desaparece al retirarse y vuelve a entrar con su onda. Ya pasaba en `main` (`screenshots/preloader-salida/main-durante.png` y `main-despues.png`): `AsciiPortraitGL.revealR` nace en 1e6. En la referencia esa zona está vacía hasta la onda. No se toca en esta fase.
- **OBSERVACIÓN** — en frío hay un cuadro de ~97 ms justo al empezar la salida (el corte aún no se ve) y un parón de ~650 ms al arrancar el preloader que se come parte de los vuelcos; los dos salen igual en `main`.
- **MÉTODO** — esta máquina no tiene ffmpeg: `scripts/lib/webm.ts` monta los vídeos con WebCodecs de Chrome, sin dependencias. Las grabadoras antiguas siguen necesitando ffmpeg.
- **PARA LA FASE 2 (instrucción de Javier)** — con las medidas hechas, armar un probador TEMPORAL por URL con (a) la pastilla como la referencia, (b) la nuestra con genie y aparición a 80 px, (c) el seguimiento de la referencia con nuestra entrada genie. Él elige en su navegador; no fijar ninguna antes.
- **2026-12-26 · Hueco del H1 corregido (decisión de Javier)** — `heroIntro.ts`: 0.39 → 0.6 s desde 48rem y 0.25 s por debajo, que en pantalla son 605 ms (referencia 603–611) y 251–257 (255–263). De dónde sale, en su código: `setTimeout(250)` que se reinicia al retirarse la capa + 0.35 s de GSAP solo desde `md` (48rem). `check-phase4` pasa a exigir 600–850 ms. En las recargas, sin preloader, el titular usa el mismo hueco: sale ~0.2 s más tarde que antes en escritorio y ~0.14 s antes en móvil.
- **2026-12-26 · Revisión de las medidas de exp-aktiv hechas a ×6 (punto 2 de Javier)** — leído el código de la referencia y remedido con `RELOJ=1` (3 corridas por caso, 1440 y 390). **Con temporizador:** solo el hueco preloader → H1, ya corregido. **Sin temporizador** (retardos de GSAP, frenados bien a ×6), y a velocidad real salen iguales: subtítulo 149.8 y 199.9 ms (390: 150.3 y 199.7), botones 300.1 (298.3), clientes 500.6 y +80 por logo (498.9), desfase entre líneas del H1 150 y de los h2 149–149.5, BarWipe 0 / 101.6 / 501.9 / 601.3 ms con 448–451 ms `power3.inOut`. No se cambia nada. Un atasco de carga de ~130 ms en la corrida 1 de cada tanda desplaza la línea 1 del H1 (290 ms): es ruido, las otras cuatro dan 150. Fuera del repaso, por ser anterior a exp-aktiv: `record-hover` (×4).
- **OBSERVACIÓN** — otros dos tiempos de la referencia que salen de la misma señal y que nosotros no copiamos: su nav está oculto durante la caída y aparece ~0.6 s después de irse la capa (0.25 s en móvil), y la onda de su retrato arranca ~0.25 s después de irse la capa (la nuestra, al momento).
- **2026-12-26 · El jaguar aparece una sola vez (decisión de Javier)** — `AsciiPortraitGL` nace sin nada a la vista hasta que `reveal()` lanza la onda; con reduced-motion sale completo y sin onda (antes también se borraba y volvía a entrar). `check-jaguar-entrada` (nueva): 6/6, y con el código anterior falla en 5. Capturas `jaguar-caida-*.png` en `screenshots/preloader-salida/`. Lo que queda durante la caída es el vídeo fuente al 1 % de opacidad (≤ 2 niveles de 255), que iOS necesita para dar fotogramas: no se toca. Suites: `check-phase2` 33/33 · `check-phase4` 21/21 · `check-phase8`, `check-arranque-movil`, `check-toque-retrato` y `check-gl-tamano` OK. **Falta la prueba de Javier en su iPhone, antes de la Fase 2.**
