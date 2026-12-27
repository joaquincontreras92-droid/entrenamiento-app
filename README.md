# Entrenamiento (app)

Interfaz web de la app de entrenamiento: forma, fatiga y frescura al estilo TrainingPeaks,
con el objetivo de volver a 360 W en 20 minutos. Es una página estática, sin servidor propio:
lee tus datos de Supabase y exige iniciar sesión.

Este repositorio es **público** y no contiene datos personales ni claves secretas.
Los datos viven en Supabase (privados, con inicio de sesión) y la sincronización
está en el repositorio privado `entrenamiento-sync`.

## Puesta en marcha

1. Crea el proyecto de Supabase y las tablas (ver `entrenamiento-sync/README.md`).
2. Edita `js/config.js` y rellena `SUPABASE_URL` y `SUPABASE_ANON_KEY`
   (Supabase > Project Settings > API). Usa la clave **anon**, nunca la `service_role`.
3. Activa GitHub Pages: Settings > Pages > Source: *Deploy from a branch* > `main` / `(root)`.
4. Abre la dirección que te da GitHub Pages en Safari, inicia sesión y usa
   Compartir > *Añadir a pantalla de inicio* para instalarla como app.
5. En Ajustes (el engranaje) importa tu CSV de actividades de Garmin Connect.

## Cómo se calcula

- **FTP rodante**: 95 % de tu mejor potencia media de 20 min de los últimos 120 días.
  El TSS de Garmin usa un FTP fijo, por eso se recalcula aquí.
- **TSS** = horas × (NP / FTP)² × 100. Las salidas sin potencia (o con un NP imposible)
  se estiman con tu TSS medio por hora del último año, y se marcan con `~`.
- **CTL / ATL** = medias exponenciales de 42 y 7 días del TSS diario. **TSB** = CTL − ATL.
- El estado de la mañana usa el cierre de ayer si hoy aún no has salido.

## Estructura

- `index.html`, `styles.css`: página y estilos.
- `js/app.js`: pantallas, sesión y carga de datos.
- `js/metrics.js`: FTP, TSS, CTL/ATL/TSB.
- `js/csv.js`: lectura del CSV de Garmin (en español).
- `js/charts.js`: gráficos SVG.
