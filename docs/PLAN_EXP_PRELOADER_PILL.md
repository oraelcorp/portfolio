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
- **2026-12-26 · Prueba de Javier en su iPhone** — carga bien, la capa cae sin tirones, el jaguar entra una sola vez y TAP FOR COLOR funciona.
- **2026-12-26 · Menú oculto en la caída y onda con retraso (decisión de Javier)** — MEDIDO a velocidad real (`recon-menu-onda`, 3 corridas por tamaño): en la referencia el menú arranca **270 ms** después de irse la capa y la onda **278 ms**, **igual a 1440 que a 390**. Corrige la observación anterior: los ~0.6 s de escritorio eran una deducción del código y no se cumplen. Menú: 0.4 s con `cubic-bezier(.34, 1.56, .64, 1)` (se pasa un 10 % y vuelve), desde -100 % y, por debajo de 64rem, -200 %. APLICADO: nuestro menú 264 ms y onda 272 ms en los dos tamaños; el H1 no se mueve. Suites: `check-phase2` 33/33 · `check-phase4` 21/21 · `audit-a11y` 22/22 · `check-phase8`, `check-jaguar-entrada`, `check-arranque-movil` OK · `check-toque-retrato` falló una vez corriendo en paralelo (2 puntos de 1687) y pasó 3/3 en solitario.
- **OBSERVACIÓN** — en móvil emulado y con la GPU en frío, el primer pintado de los botones cuesta 320–400 ms (a +0.56 s). Ya estaba antes, la referencia tiene 127–152 ms en el mismo punto, y en el iPhone no se ha notado. No se toca.

### Fase 2 — medición y probador (2026-12-26)

Mismo recorrido de cursor en las cuatro páginas (`recon-pastilla`, `recon/pastilla.txt`). Donde hay dos cifras: 60 Hz / 144 Hz.

|                        | Referencia                                                     | A            | B (la nuestra)                             | C                       |
| ---------------------- | -------------------------------------------------------------- | ------------ | ------------------------------------------ | ----------------------- |
| Seguimiento            | 0.7 s `expo.out`                                               | igual        | 0.32 s `power2`, reapuntado en cada cuadro | igual que la referencia |
| Retraso lento / rápido | 23 / 122 px                                                    | 23 / 122 px  | 28 / 145 px                                | 23 / 123 px             |
| Inclinación rápida     | 14.9° / 7.2°                                                   | 14.9° / 7.2° | 14.9° / 14.8°                              | 14.9° / 7.2°            |
| Estirado por velocidad | no                                                             | no           | ×1.29 / ×1.11                              | no                      |
| Aparece                | en el borde; escala 0 → 1, 0.35 s `back.out(1.7)`, sin fundido | igual        | genie, se ve desde ~40 px antes            | genie, igual que B      |
| Desaparece             | escala a 0, 0.25 s `power2.inOut`                              | igual        | se pliega en ~0.3 s                        | igual que B             |
| Entre proyectos        | texto igual; encoge y vuelve a salir                           | igual        | baja al 56 %                               | baja al 56 %            |
| Caja y desfase         | 111.6×28.6, centrada, 11.4 px encima                           | igual        | igual                                      | igual                   |

- La (a) calca a la referencia cuadro a cuadro: 0.7 px de posición, 0.01° de giro, tamaño idéntico.
- **La inclinación de la referencia va por cuadro, no por tiempo:** a 60 Hz inclina el doble que a 144. El probador (a y c) lo copia tal cual, para que en la misma pantalla se vea igual que su sitio. Si gana (a) o (c), falta decidir si se fija para que sea igual en todas las pantallas.
- Cadencia real a 144 Hz (`recon/pastilla-fps.txt`): 143 cuadros/s en a, b y c, ninguno por debajo de 60/s, 6 layouts en 6 s (la referencia, 164).
- Probador: `?pill=a|b|c#work` (`src/sections/probadorPastilla.ts`, TEMPORAL). Sin parámetro el sitio no cambia. `check-work` 20/20 · `check-touch` 6/6. Vídeos y cuadros en `screenshots/pastilla/`.
- **2026-12-26 · Javier elige la A.** Fijada en `work.ts`; borrados el probador y el genie. Frente a la referencia, cuadro a cuadro: 0.3 px de posición, 0.01° de giro, tamaño idéntico. 143 cuadros/s; 1 cuadro de 862 bajó de 60/s (la referencia, 6 de 804).
- **Dos fallos del probador corregidos al fijarla:** al irse de la sección de golpe la pastilla podía quedarse pintada, y si el scroll traía la figura bajo el cursor quieto salía donde no era. `check-work` los comprueba (falla en los dos si se reintroducen).
- Suites: `check-work` 19/19 (las 5 comprobaciones del genie, sustituidas) · `check-phase4` 21/21 · `check-touch` 6/6.
- **2026-12-26 · Inclinación igual en todas las pantallas (decisión de Javier)** — se calcula con el tiempo real entre cuadros, calibrada con lo que hace la referencia a 144 Hz, y con tope de 7° (antes 35°: a 144 Hz un tirón muy rápido llegaba a ~14°). MEDIDO (`SOLO=hz`): 6.96 / 6.93 / 6.94 / 6.94° a 30 / 60 / 90 / 144 Hz simulados, y a velocidad real 6.94° a 144 cuadros/s y 6.96° a 60. Desviación deliberada de la referencia.
- Decisión de Javier para la Fase 3: volver a grabar los vídeos lado a lado con todos los cambios.

### Fase 3 — cierre (2026-12-26)

- **En verde:** lint · `check-phase8` · `check-phase2` 33/33 · `check-phase4` 21/21 · `check-work` 19/19 · `check-cta` 15/15 · `check-faq-scramble` 9/9 · `check-touch` 6/6 · `check-seo` 24/24 · `audit-a11y` 22/22 · contraste y responsive sin hallazgos · `check-jaguar-entrada`, `check-arranque-movil`, `check-toque-retrato`, `check-gl-tamano` · paridad, paleta y sangría, sueltas.
- **ABIERTO · `verify -- all` no termina siempre en verde:** se para en `check-phase3` (Canvas 2D, el respaldo), en "el puntero aclara la zona que toca". Pide +5 % y sale entre +3.4 y +5.7: falla 3 de 4 aquí y 3 de 4 en `main`. El efecto está (el punto de control se mueve 0.2–0.5 %); lo que queda justo es el umbral. No se baja sin decidirlo.
- **Tres sondas fallaban por la sonda, no por el sitio, y se corrigen:** `check-cta` medía el botón con el menú aún bajando; `check-toque-retrato` tocaba donde el jaguar ya no estaba (ahora congela el vídeo al elegir el punto); `check-gl-parity` pedía ffmpeg, que aquí no está, y abría WebGL en lugar del Canvas 2D.
- **Lighthouse (3 corridas de cada):** 96 / 96 / 79 / 100 en la rama y en `main`. El 79 es por medir en HTTP local.
- **Vídeos regrabados:** `screenshots/preloader-salida/` (1440 y 390, ahora hasta 3 s: caída, menú, H1 y jaguar) y `screenshots/pastilla/` (animada a 144 Hz, la pantalla de Javier). `record-hero` necesita ffmpeg: la entrada del hero se ve en los del preloader.
- **Diff contra `main`:** en el sitio cambian 8 archivos (`preloader`, `Nav`, `gsap`, `main`, `heroIntro`, `AsciiPortraitGL`, `work.ts` y `work.css`). Ni contenido, ni assets, ni dependencias.
- **Desviaciones de la referencia:** la inclinación de la pastilla (tope 7° y por tiempo real; la suya, 35° y por cuadro) · con reduced-motion la capa se funde sin caída · de la onda del retrato solo se iguala el arranque; forma y duración son las nuestras.
- **Desviaciones del plan (gana la medida):** el corte no es una rotación con ease, sino un recorrido por los bordes · el hueco hasta el H1 no era 0.39 s sino 0.61 / 0.26 · el menú no tarda ~0.6 s en escritorio sino 0.27.
- **ABIERTO · tirón del menú en frío:** en un navegador recién abierto, a 1440, la página se congela 209–229 ms al arrancar el menú (en todas las corridas; en caliente, no). Sin esconder el menú el parón se va a +0.9 s (181–188 ms), donde la referencia tiene 90–111 ms. Quitar el desenfoque no lo arregla. En móvil emulado cae a +0.56 s (188–195 ms). No se toca en el cierre.
- **OBSERVACIÓN** — `check-gl-palette` da un RMS de 0.351 entre los dos motores, no los 0.0056 de septiembre. Sale idéntico en `main`.
- Sin merge.

### fix/paron-menu — el parón del menú en la primera carga (2026-12-26)

- **Causa, vista en el perfil:** no es JavaScript, ni el vídeo, ni el retrato, ni el desenfoque del menú, ni las fuentes. Es la GPU compilando un shader: el del degradado del destello del texto de los botones (`.btn__text`), 243 ms en una sola tarea. Sin ese degradado, el parón no existe.
- **Por qué a veces no salía:** es una carrera. Si al equipo le da tiempo a pintar el botón debajo de la capa, el shader ya está listo. La sonda fuerza el peor caso (botones sin pintar hasta que la capa se va).
- **Arreglo:** `calentarDestello` en `preloader.ts` pinta una letra con el mismo degradado, casi transparente (2 de 255 de diferencia), mientras la capa tapa la pantalla. El shader se compila ahí. No se retrasa el primer pintado ni dura más el preloader.
- **Trampa:** solo sirve si la letra queda desalineada de la rejilla de píxeles; alineada, Chrome usa otro shader. Con `left` decimal acertaba a veces; con un `transform`, siempre.
- **Medido en frío, peor cuadro tras irse la capa** (`perfil-frio`): peor caso a 1440, antes 299–431 ms (6 corridas) → después 8–9 (6). Al 125 %, 8; al 150, 175 y 200 %, 63–83. Móvil emulado, 320–410 → 69–90. Referencia: 146–167.
- **Precio:** el trabajo no desaparece, se mueve. Los cuadrados del preloader pueden dar un salto en la primera carga; ya lo daban cuando el botón se pintaba debajo.
- **OBSERVACIÓN** — `check-phase8` falla a ratos con ventana: Chrome deja de repintarla (3 cuadros en vez de 361). Sin ventana pasa siempre. No es de este cambio.

### exp/cubitos — los cubitos del preloader ruedan (2026-12-27)

MEDIDO con `recon-cubitos` (7 corridas de la referencia, en frío y en caliente; reloj ×8 para los centros):

|                               | Referencia                                      | Antes                              | Ahora                    |
| ----------------------------- | ----------------------------------------------- | ---------------------------------- | ------------------------ |
| De dónde sale el cubo 2, 3, 4 | encima del anterior                             | del borde izquierdo, deslizándose  | encima del anterior      |
| Pivote                        | esquina inferior derecha del anterior           | esquina del propio cubo, en marcha | como la referencia       |
| Avance mientras gira          | 2 px                                            | 18 / 36 / 54 px                    | 2 px                     |
| Giro y curva                  | 90°, 0.5 s `expo.inOut` (a la vista, ~0.2 s)    | 90°, 0.49 s `power3.inOut`         | como la referencia       |
| Un vuelco cada                | 0.376 s                                         | 0.52 s                             | 0.376 s                  |
| "LOADING"                     | con el primer cubo, desde la izquierda, ~0.77 s | 0.35 s después, recentrándose      | como la referencia       |
| Del primer giro a la caída    | 1.63 s                                          | 2.12 s                             | 1.63 s                   |
| Capa vacía hasta el giro      | 0.16–0.44 s                                     | ninguna                            | 0.24–0.68 s (escritorio) |

- **Lo raro era el desplazamiento:** cada cubo cruzaba la pista girando en lugar de rodar. Los centros de los cuatro vuelcos caen ahora a ≤2 ms de los de la referencia.
- **Las pausas irregulares del vídeo no son del diseño:** el ritmo es fijo; lo irregular son los tirones de su carga (cuadros de hasta 181 ms en los dos primeros cubos). No se copian.
- **Los ~0.65 s vacíos** son la espera más el principio del giro, tan lento que aún no se ve.
- **Shader del destello:** se compila con la capa vacía, y el primer cubo espera a que la página lleve 120 ms sin tirones (tope 1.5 s). En frío, el cuadro más largo dentro de un vuelco: 21 ms en 13 de 14 cargas de escritorio (42 en la otra, al arrancar el primer cubo, cuando apenas gira) y 28 en móvil emulado (7). Con la CPU a un cuarto, 43 ms en 1 de 3.
- **El menú sigue sin parón** (`perfil-frio`): 8–14 ms a 1440, 42–49 en móvil.
- **Rótulo:** las letras fijadas salían tenues porque la opacidad del contenedor se multiplicaba; ahora oscuras. Las que bailan se ven más que en la referencia, donde casi no se distinguen del fondo.
- **Precio:** en frío la capa dura 2.7–3.2 s; antes del cambio, ~2.2. La referencia, 2.6–2.8.
- Vídeos y cuadros en `screenshots/cubitos/` (la espera vacía va fija a 0.5 s en los dos). En verde: lint, `check-phase2`, `4` y `8`, `check-cta`, `check-jaguar-entrada`, `check-touch`, `check-preloader`, `audit-a11y` y contraste.
- Sin merge.
