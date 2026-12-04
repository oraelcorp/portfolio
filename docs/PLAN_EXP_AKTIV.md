Vamos a trabajar un experimento por fases. Las reglas importan más que la velocidad:

REGLAS

- Todo se hace en la rama `exp/aktiv-barras-parallax`, creada desde main. No toques main ni hagas merge.
- Antes de empezar, guarda este prompt completo en `docs/PLAN_EXP_AKTIV.md` y agrégale al final una sección "Bitácora". Al inicio de CADA fase vuelve a leer ese archivo.
- Haz UNA fase a la vez. Al terminarla: commit en la rama, una línea en la Bitácora y un reporte con este formato:
  (1) qué cambiaste y en qué archivos, (2) números medidos de la referencia vs los nuestros, (3) rutas de capturas o videos, (4) dudas o desviaciones.
  Después DETENTE y espera a que te escriba "sigue". No empieces la siguiente fase por tu cuenta.
- Mide antes de cambiar. Si un número de este plan no coincide con lo que mides en good-fella.com, gana tu medición; repórtalo.
- Verifica viendo, no suponiendo: capturas o video lado a lado de la referencia y del nuestro (scripts/ ya tiene herramientas para eso).

FASE 0 — Contexto (no cambies código)
Crea la rama y el archivo del plan. Lee BarWipe.ts, barwipe.css, heroIntro.ts, hero.css, tokens.css, typography.css, SplitReveal.ts, recon/texto-entrada.txt, recon/tipografia.txt y el hero de recon/page-1440.html (fíjate en data-brand-rect, data-fg-rect y .split-line-mask). Resume en máximo 12 líneas cómo entra hoy el hero, qué hace distinto la referencia y qué scripts vas a reutilizar.

FASE 1 — Fuente gratuita parecida a Aktiv Grotesk (CAMBIO DE PLAN del 2026-12-03: no se usa Adobe ni Aktiv Grotesk)
Compara 3 candidatas gratis contra el h1 real de la referencia: Inter Display (usa el eje opsz si nuestro inter-var.woff2 lo tiene; si no, dime), Geist y Hanken Grotesk. Mantén Inter actual como línea base.

- Para cada una, renderiza "The digital landmark" a 87.6 px, peso 400, interletrado -0.035em, y compárala contra la referencia: ancho de la línea, altura de x, altura de mayúsculas y una superposición visual. Agrega una captura de nuestro hero con cada candidata.
- Dame una tabla con la diferencia en % y tu recomendación. NO cambies la fuente del sitio hasta que yo elija.
- La que elija se aloja en /public/fonts en woff2 (licencia OFL), igual que las actuales. Nada de CDN externos.

> Versión anterior de la Fase 1 (descartada): Aktiv Grotesk vía Adobe Fonts con preconnect a Typekit, sin alojar la fuente.

FASE 2 — Barrido del titular
La mecánica y las constantes T de BarWipe.ts se quedan. Cambia solo esto:

1. La segunda barra es del color del TEXTO de la sección (var(--on-surface)), no del fondo. La referencia usa bg-foreground: #EDEDED sobre oscuro. Hoy en el hero es invisible.
2. Las barras sobresalen 0.1em en los 4 lados (inset: -0.1em).
3. Mide el desfase entre líneas en el H1 de la referencia (adapta recon-texto.ts a data-line 0 y 1; mi video da ~0.13 s) y usa ese valor.
4. En el hero, las líneas son explícitas (inline-block + nowrap + <br>, como la referencia), sin autoSplit.
5. La animación arranca después de document.fonts.ready.
   Verifica con un video a 60 fps lado a lado, con cuadros a 0.15/0.30/0.50/0.70/0.90 s. Debe verse naranja → gris claro → naranja → texto. Con reduced-motion el texto se ve sin barras.

FASE 3 — Entrada del resto del hero
En la referencia, el subtítulo entra por líneas dentro de .split-line-mask (overflow: clip), de translateY(100%) a 0, sin fade. Según mi video arranca ~0.12 s después del h1 y dura ~0.5 s. Hoy el nuestro es fade + y:20, delay 0.7 s, dura 1.2 s.
Muestrea a 60 Hz el subtítulo, los botones y la fila de clientes de la referencia (inicio, duración, ease y desfase respecto al h1), dame la tabla de diferencias y ajusta heroIntro.ts (reutiliza SplitReveal.ts si sirve). Al final lista qué otros párrafos del sitio usan .split-line-mask en la referencia y no en el nuestro, pero NO los cambies.

FASE 4 — Posiciones del hero (solo medir)
Compara a 1440/1024/390 la caja (top, left, ancho, alto) del h1, el subtítulo, los botones y los clientes, más los espacios entre ellos y hasta el borde inferior. Dame la tabla y propón cambios de CSS. NO apliques nada: te digo cuáles.

FASE 5 — Parallax del hero
Primero mide: en la referencia, haz scroll de 0 al alto del hero en pasos de 50 px y lee el transform de .grid-container dentro de [data-page-builder-section="heroSection"], el del retrato y la opacidad de ambos. Mi video sugiere que el contenido se mueve a ~65% de la velocidad del scroll (+0.35 × scroll). Dime si es lineal y qué pasa en móvil.
Luego implementa: un contenedor interno del hero animado con un ScrollTrigger con scrub (de top top a bottom top), con el hero en overflow: hidden para que la sección stats pase encima. El canvas ya tiene yPercent 15: si la referencia no mueve el retrato aparte, quítalo para que no se duplique. Debe funcionar con Lenis y apagarse con reduced-motion. Verifica con capturas a las mismas posiciones de scroll.

FASE 6 — Cierre
npm run lint, npm run verify y Lighthouse. Resumen del diff contra main, capturas finales a 1440/390 y lista de las desviaciones que queden. No hagas merge.

Empieza por la FASE 0.

RESPUESTAS A LAS DUDAS DE LA FASE 0 (2026-12-03)

1. Adobe ya no aplica.
2. Fase 2: la secuencia es verde (#39FF6A) → gris claro → verde → texto. En secciones claras la segunda barra queda oscura (color del texto); así es la referencia y está bien.
3. El !important de barwipe.css no se toca en este experimento. Queda en la Bitácora como pendiente.
4. Fase 5: de acuerdo con lo del parallax del retrato. Los dos motores (WebGL y Canvas 2D) deben comportarse igual.

---

## Bitácora

- **2026-12-02 · Fase 0** — rama creada desde `main` (edeba3f) y plan guardado. Sin cambios de código. Desviación: el `yPercent 15` del retrato solo existe en el motor Canvas 2D (fallback); el motor WebGL, que es el de por defecto, no tiene parallax propio.
- **2026-12-03 · Fase 1** — plan cambiado (sin Adobe). Comparadas 4 fuentes contra Aktiv en el h1 real con `scripts/compare-fuentes.ts` → `recon/fuentes-h1.txt`. Tinta de la línea / altura de x / altura de H: Inter actual +4.9/+5.7/+1.7 %, Inter Display −4.2/0.0/+1.7 %, Geist +0.9/+2.3/−0.9 %, Hanken −0.4/−4.8/−2.6 %. `inter-var.woff2` NO tiene eje opsz. Fuente del sitio sin cambiar, a la espera de la elección de Javier.
- **2026-12-03 · Fase 1 (cierre)** — Javier elige Inter Display. `inter-var.woff2` (Inter 3) → `inter-4-var.woff2` (Inter 4, opsz+wght, OFL), opsz automático. Interletrado MEDIDO (`tune-tracking.ts`): display −0.0175em, h2 −0.0385em, h3 −0.0095em, los tres a ±0.05 % del ancho de Aktiv. h1 sin cambios de línea a 1440/1024/390; subtítulo cambia solo a 390 ("…people / actually use." → "…people actually / use."); el intro de Process pierde una línea a 1440 y 1024. Fuentes +24.7 KB; Lighthouse Perf 92–94 → 91–92.
- **2026-12-03 · Fase 1 (pendiente cerrado)** — letter-spacing a mano re-medidos (`tune-tracking-sueltos.ts`): wordmark del pie −0.045 → −0.01em (conserva el ancho de Inter 3, −0.02 %; el "GoodFella" de la referencia es un SVG, no hay valor que copiar), números de stats −0.04 → −0.0115em (conserva ancho, +0.04 %), cartel de work sin cambio (va en JetBrains Mono). Sin desborde horizontal a 1440/390.
- **PENDIENTE (decisión de Javier)** — los números de stats de la referencia van en **peso 300** (Aktiv Light) con cifras tabulares; los nuestros en 400. Igualar su ancho con peso 400 exige −0.079em (aplasta las cifras); con peso 300 basta −0.0555em. Aplicado provisionalmente "conservar ancho" (−0.0115em, peso 400).
- **PARA LA FASE 4** — el subtítulo del hero a 390 deja "use." solo en la última línea; evaluar `text-wrap: pretty`.
- **2026-12-03 · Fase 2** — segunda barra a `var(--on-surface)` (238,238,238 sobre oscuro, 20,19,20 sobre claro, igual que la referencia), barras `inset: -0.1em` (medido 0.102 em vs 0.103), H1 con líneas explícitas `[data-line]` + `<br>` + nowrap sin SplitText, arranque tras `document.fonts.ready`, desfase entre líneas MEDIDO 0.15 s (no 0.13: `recon-texto.ts --h1`, reloj ×6, 150.0 ms en 3 corridas) y verificado en nuestro build (150.0 ms). Reduced-motion: 0 barras, texto visible. `check-phase4` 21/21 · `check-phase2` 33/33. Desviaciones: (a) con T intacto, nuestra secuencia va 50–68 ms por delante de la referencia tras el arranque del acento (su acento arranca más lento); (b) nuestro H1 se solapa con la salida del preloader y a 0.15 s aún se ve el overlay; (c) a 320 px "Engineering that" llega justo al borde.
- **HALLAZGO de método (Fase 2)** — `RELOJ_LENTO` (`scripts/lib/video.ts`) solo escalaba la marca de rAF y el ticker de GSAP lee `Date.now()`: nunca ralentizó a GSAP. Corregido. `record-titular.ts` lo usaba; sus grabaciones anteriores corrían a velocidad real.
- **PARA LA FASE 4** — a 320 px la línea 0 del H1 (nowrap) toca el borde derecho y las barras quedan recortadas por el `overflow: hidden` del hero.
- **2026-12-04 · Stats a 300 (decisión de Javier)** — `font-weight: 300` + `tabular-nums` + interletrado MEDIDO −0.0555em (`check-stats-300.ts`: clon del "$50B+" con Inter 4 300 tabulares, 252.92 vs 252.94 px; el valor anterior se confirma). `@font-face` de Inter a `300 600`; comprobado que el 300 se pinta ("0123456789" 401.84 px a 400 vs 389.81 a 300). Contador sin cambio de ancho mientras rueda (84.84 px fijos a 1440, 47.13 a 390). Capturas en `screenshots/stats300/`. Cierra el PENDIENTE de stats.
- **2026-12-04 · BarWipe re-ajustado (decisión de Javier)** — `ajustar-barrido.ts` (reloj ×6, 3 corridas por titular): las cuatro fases de la referencia son 0.45 s `power3.inOut` a 0 / 0.1 / 0.5 / 0.6 s, giro a 0.5 s (RMS 0.004). H1 y h2 "How we work." comparten valores (RMS entre ellos 0.0043 ≤ ruido entre corridas 0.0041–0.0055): no se separan. Nuestro vs referencia: RMS 0.043 → 0.0046 (H1) y 0.045 → 0.0049 (h2); eventos a ≤3 ms. Cierra la desviación (a) de la Fase 2. Sin medir: el desfase entre líneas de un h2 de varias líneas (el de la referencia es de una sola); queda el 0.08 heredado.
- **2026-12-04 · Fase 3** — `recon-hero-entrada.ts` (×6 en JS y CSS, 3 corridas). Preloader de la referencia: capa naranja que sale con `clip-path: polygon` inclinado; del overlay fuera del todo a la barra del H1: **393 ms** (el nuestro iba −1001 ms: arrancaba al EMPEZAR el wipe de 1 s). Ahora `initHeroIntro(preloader.done)` + hueco 0.39 s → 393.9 ms. Subtítulo: líneas en `.split-line-mask` de 100 % a 0 sin fundido, +0.15 s, 0.05 entre líneas, 0.8 s `power3.out` (no ~0.12/~0.5 del vídeo: gana la medición); botones +0.3 s, y 20 px + fundido, 0.6 s; clientes +0.5 s, 0.08 entre cada uno, y 20 px + fundido, 0.5 s; todo `power3.out` y a ≤2 ms de la referencia. `check-phase4` cambia de contrato (titular tras el hueco, no durante la salida) 21/21 · `check-phase2` 33/33 · `check-phase8` OK. Vídeo y cuadros en `screenshots/hero-entrada/`. Párrafos con `.split-line-mask` en la referencia y no en el nuestro (NO cambiados): 6 respuestas del FAQ, el bloque de contacto ("contact@… / Working with teams worldwide."), y en el pie los correos, los enlaces legales y "Good Fella Studio GmbH. / Let the Fellas handle it.".
- **PARA LA FASE 4** — el subtítulo mide 30 px de línea contra 24 px en la referencia (otra escala de cuerpo), y nuestros clientes son 5 contra 4.
- **2026-12-04 · Desfase entre líneas de h2 (nota 1 de Javier)** — medido en "Selected / work." y "Common / questions" de la referencia: 150.0 ms en las 6 corridas, igual que el hero → default de `BarWipe` 0.08 → 0.15 s para todos. Verificado en nuestro "Let's build / something.": 150.0 ms ×3. Observación: nuestros "Selected work." y "Common questions" caben en UNA línea (a 1440 y a 390) porque se parten por ancho; en la referencia van en dos líneas explícitas.
- **PENDIENTE (fuera de este experimento, decisión de Javier)** — párrafos que en la referencia entran por líneas con `.split-line-mask` y en el nuestro no: las 6 respuestas del FAQ, el bloque de contacto ("contact@… / Working with teams worldwide.") y, en el pie, los correos, los enlaces legales y "Good Fella Studio GmbH. / Let the Fellas handle it.".
- **PARA LA FASE 6 (nota 3 de Javier)** — segunda visita en la misma sesión, sin preloader: medir qué hace la referencia y si el nuestro se comporta igual (hoy el hero arranca 0.39 s después de cargar y de `document.fonts.ready`).
- **2026-12-04 · Fase 4 (solo medir)** — `medir-hero-cajas.ts` → `recon/hero-cajas.txt`, capturas en `screenshots/hero-cajas/`. Escritorio: huecos h1→sub y sub→botones a ±5 px; la diferencia grande es que la referencia CLAVA los clientes a 32 px del borde inferior (nuestro 155 a 1440, 122 a 1024). Móvil: la referencia pone el retrato DETRÁS del texto y el hero mide un viewport con los clientes a 16 px del borde; el nuestro mide 1175 px (390) y los clientes quedan 291 px bajo el pliegue. Subtítulo: ref 16/24 (≥1024) y 14/20 (móvil), nuestro 20/30 → 17.4/26; "use." queda solo a 1024 Y a 390. 320 px: "Engineering that" a 0.2 px del borde, y el subtítulo también llega al borde (la columna se ensancha con la línea nowrap del H1). Desviación de método: Chrome de escritorio en Windows resta 15 px de barra de scroll al ancho (320 → 305) en los dos sitios; por debajo de 600 px se mide con móvil emulado. Propuestas P1–P7 en el reporte; NADA aplicado.
- **PENDIENTE (fuera de este experimento)** — `barwipe.css` usa `!important` en su bloque de reduced-motion, contra la convención de `CLAUDE.md`. No se toca aquí por decisión de Javier.
- **PENDIENTE (fuera de este experimento)** — `jetbrains-mono-400.woff2` y `jetbrains-mono-500.woff2` son el MISMO archivo (md5 b636a65d…): el peso 500 de la mono se pinta en 400. Detectado de paso en la Fase 1; no se toca.
