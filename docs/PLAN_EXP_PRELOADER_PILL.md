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
