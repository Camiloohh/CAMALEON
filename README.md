# Camaleon Studio

[![ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/T3S02CFG1E)

Editor gráfico profesional en el navegador construido con **React**, **TypeScript**, **Tailwind CSS** y un compositor **WebGL 2 por tiles** (con respaldo automático en Canvas 2D), diseñado para edición no destructiva rasterizada, vectorial, de materiales PBR, vista previa 3D PBR, IA local y un ecosistema extensible mediante **Plugins SDK v2**.

> **English summary:** **Camaleon Studio** is an open-source, browser-first graphics & PBR texture editor built with React, TypeScript, Tailwind CSS, a tiled WebGL2/WebGPU-ready compositor (with Canvas 2D fallback), lazy-loaded Three.js 3D PBR preview, local ONNX AI tools, `.cami`/PSD/PDF/TIFF/EXR/AVIF workflows, headless command automation, macros & batch processing, and a sandboxed Web Worker Plugin SDK v2. See [`docs/ROADMAP.md`](docs/ROADMAP.md), [`docs/CAMI_SPEC.md`](docs/CAMI_SPEC.md), [`docs/PLUGIN_SDK.md`](docs/PLUGIN_SDK.md), [`docs/CREATE_PLUGIN_GUIDE.md`](docs/CREATE_PLUGIN_GUIDE.md), [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md), and [`CHANGELOG.md`](CHANGELOG.md).

## Características principales

- **Compositor GPU WebGL 2 por tiles (`256×256 px`)**: arquitectura modular (`src/engine/webgl/`) con renderizado incremental de escenas, caché por capas y grupos, modos de fusión W3C, gestión de color con LUTs 3D (LittleCMS WASM), vista previa interactiva adaptable y respaldo automático en Canvas 2D.
- **Capas y edición no destructiva**: capas rasterizadas, vectoriales/formas, texto con fuentes personalizadas, grupos anidados, objetos inteligentes (raster y SVG) con **Filtros Inteligentes** apilables (incluyendo **Licuar** interactivo en vivo), estilos de capa (`Drop Shadow`, `Outer/Inner Glow`, `Stroke`), capas de ajuste, capas de degradado y máscaras de capa/filtro con morfología y vista previa.
- **Ecosistema de Plugins Open Source (SDK v2)**: Web Workers aislados (`src/plugins/`), Puerta de Revisión de Permisos, filtros raster con vista previa en vivo, comandos de documento, paneles flotantes interactivos, exportadores personalizados, instalación por archivo `.zip`/`.cplug`/`.js` o URL HTTPS, directorio comunitario integrado y consola de logs en vivo.
- **Pipeline de mapas PBR y exportación por lotes**: generación enlazada por grafo de dependencias (`src/pbr/`) para mapas `height`, `normal`, `roughness`, `ao`, `curvature`, `seamless` y `packed` (empaquetado ORM/channel-packed), con soporte de precisión de **16 bits** en archivos `.cami` y exportación por lotes.
- **IA local 100% en navegador (ONNX Runtime Web / WebGPU + WASM)**: Web Worker dedicado (`src/ai/`) con verificación de hashes SHA-256 y caché en navegador para **SlimSAM** (selección interactiva por puntos/cajas), **YOLOS-tiny** (detección de objetos) y **LaMa INT4/INT8** (inpainting de Fourier).
- **Espacio de trabajo multipestaña y recuperación local**: pestañas de documentos simultáneos (`DocumentTabsBar`), recuperación automática por pestaña en IndexedDB y proyectos recientes.
- **Formato `.cami`, PSD, PDF e instalación PWA**: serialización ZIP con validación estricta de integridad, importación/exportación **Adobe Photoshop (`.psd`)**, exportación **PDF** híbrida/vectorial con sangrado, marcas de corte y modo **CMYK**, exportación PNG/JPEG/SVG/WebP, y soporte **PWA offline** con cabeceras COOP/COEP para multihilo WASM.

## Movimiento y trazos rectos

- Con **Mover**, mantén **Shift** antes o durante el arrastre para limitar el desplazamiento al eje horizontal o vertical desde el punto inicial. Suelta Shift para volver al movimiento libre.
- Con **Pincel** o **Borrador**, haz clic en el primer punto y después **Shift + clic** en cada vértice. Cambiar de herramienta o capa reinicia la cadena.

## Superresolución local

En **Imagen → Tamaño de imagen → Superresolución IA**, elige una capa rasterizada o un objeto inteligente de imagen. El resultado se abre en una pestaña nueva sin guardar. Se usan los píxeles originales a resolución nativa, sin máscaras ni efectos. La salida admite hasta 10 000 px por lado.

| Modelo | Descarga | Procesamiento |
| --- | ---: | --- |
| [Sub-Pixel CNN ×3](https://huggingface.co/onnxmodelzoo/super-resolution-10) | 0,24 MB | Reconstruye la luminancia e interpola el color. |
| [Swin2SR Lightweight ×2](https://huggingface.co/caidas/swin2SR-lightweight-x2-64) · [ONNX](https://huggingface.co/Xenova/swin2SR-lightweight-x2-64) | 8,08 MB | Reconstruye los tres canales RGB. Puede tardar varios minutos en CPU. |

Ambos modelos tienen licencia Apache 2.0. El navegador descarga el modelo elegido y el motor de inferencia, verifica el SHA-256 del modelo y guarda los pesos en caché cuando está disponible. La imagen permanece en el dispositivo. El procesamiento usa bloques con márgenes compartidos y conserva la transparencia mediante interpolación del canal alfa.

## Estructura del proyecto

```text
docs/
├── CAMI_SPEC.md        # Especificación pública y versionada del formato .cami v2.0.0
├── PLUGIN_SDK.md       # Referencia técnica completa para creadores de plugins (SDK v2)
└── ROADMAP.md          # Plan de acción y hoja de ruta técnica de Camaleon Studio
examples/
└── plugins/            # Plugins open-source oficiales listos para probar y empaquetar
scripts/
├── run-tests.mjs       # Descubrimiento y ejecución de pruebas unitarias
├── validate-plugin.mjs # Validador CLI de manifiestos, permisos y paquetes .cplug/.zip
└── pack-plugin.mjs     # Empaquetador CLI a formato .cplug con checksum SHA-256
src/
├── ai/                 # Web Worker de inferencia local (ONNX/WebGPU), gestión y verificación de modelos
├── components/         # UI principal, barra superior, pestañas, paneles laterales, modales
│   └── canvas/         # Subsistema de lienzo y manejadores modulares por herramienta (tools/)
├── constants/          # Atajos de teclado sin conflictos, temas configurables, presets y constantes
├── engine/             # Compositor WebGL2, pases modulares (webgl/), TiledSurface, SurfaceStore, Workers
├── filters/            # Filtros profesionales, campo de desplazamiento de Licuar y shaders/CPU
├── hooks/              # Ciclo de vida .cami, pestañas, atajos globales y operaciones de capa (layerOps/)
├── pbr/                # Grafo de dependencias PBR, motores de normal/roughness/AO/tiling y empaquetado 16-bit
├── plugins/            # Runtime sandboxed de plugins SDK v2, catálogo comunitario y puente de estado
├── state/              # Máquinas de estado explícitas (historial con deltas comprimidos, modales, UI store)
├── types/              # Tipos TypeScript estrictos del editor, ajustes, degradados y extensiones globales
└── utils/              # Geometría, color ICC/LittleCMS, puente PSD, exportador PDF, sanitización SVG y .cami
tests/
└── e2e/                # Pruebas E2E en navegador real con @playwright/test
```

## Requisitos

- **Bun** `>= 1.1` o **Node.js** `>= 20` (recomendado Node `22`)

## Instalación y desarrollo

```bash
bun install
bun run dev
```

La aplicación se sirve en `http://localhost:3000` (con cabeceras `Cross-Origin-Opener-Policy` y `Cross-Origin-Embedder-Policy` habilitadas).

## Scripts disponibles

| Script | Descripción |
| :--- | :--- |
| `bun run dev` | Inicia el servidor de desarrollo Vite en el puerto `3000`. |
| `bun run build` | Compila el bundle de producción en `dist/` con separación automática de chunks. |
| `bun run preview` | Previsualiza el build de producción generado. |
| `bun run typecheck` | Ejecuta `tsc --noEmit` con modo estricto (`strict: true`). |
| `bun run lint` | Ejecuta `oxlint .`. La comprobación de tipos se ejecuta por separado con `bun run typecheck`. |
| `bun run test` | Descubre y ejecuta todos los archivos `*.test.ts` bajo `src/`. |
| `bun run test:e2e` | Ejecuta la suite E2E de navegador con `@playwright/test`. |
| `bun run bench:brush` | Mide la pintura, la preparación de texturas y los bytes enviados por trazo. |
| `bun run bench:editor` | Mide el arranque, el primer trazo y las reservas de memoria en Chromium. |
| `bun run plugin:validate -- <ruta>` | Valida un directorio de plugin, `.js` o paquete `.cplug`/`.zip` contra SDK v2. |
| `bun run plugin:pack -- <dir> [salida.cplug]` | Empaqueta un plugin validado a formato distribuible `.cplug` con SHA-256. |
| `bun run clean` | Elimina artefactos generados (`dist`). |

## Medir el rendimiento del editor

```bash
bunx playwright install chromium
bun run build
bun run bench:editor --soak > rendimiento.json
```

El script abre tres perfiles temporales de 1440 × 900. En cada uno compara la primera visita con otra tras activar el service worker. Crea una capa, elige el pincel y realiza un trazo. `firstStrokeMs` va desde el inicio de la navegación hasta dos fotogramas después de detectar nuevos bloques. Incluye la automatización. `strokeMs` mide desde justo antes de presionar el botón. Compara medianas en el mismo equipo, con el mismo motor gráfico y sin otras pruebas en paralelo. Comprueba `controlled` para saber si el service worker controló cada carga.

- `build` indica el tamaño publicado. `precache` suma los cuerpos almacenados por Workbox. `resourceBytes` suma los bytes transferidos de recursos del mismo origen observados por la página y excluye la navegación principal y las peticiones internas de los workers.
- `compositor.vramBytes` estima las reservas WebGL. `surfaceStore.ramBytes` cuenta los bloques de píxeles en CPU. `heap.usedSize` es una muestra del heap de JavaScript sin forzar la recolección de basura. `renderer` identifica si Chromium usa aceleración física o software.
- Con `--soak` se añade un perfil para observar los cambios de fecha de los borradores en IndexedDB durante 60 segundos de reposo y 60 de pinceladas. `finalSave` indica si hubo otra actualización en los 6,5 segundos posteriores. Durante la edición se solicita un autoguardado tras 4,5 segundos de pausa o 15 segundos de cambios continuos.

Puedes cambiar `BENCH_RUNS` para ajustar el número de pares de visitas, `BENCH_DIST` para probar otra compilación y `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` para elegir el ejecutable de Chromium.

### Comparar pinceles y borrador

```bash
bun run bench:brush 2048 1147
bun run bench:brush 4096 4096
```

Cada prueba repite la misma curva en 32 pasos sobre una capa opaca. Tras una pasada de calentamiento, informa la mediana de cinco repeticiones para pintar (`paintMs`) y preparar las texturas (`packMs`). `uploadBytes` cuenta los bytes que recibiría WebGL y `pixels` identifica el contenido final de los bloques modificados. El controlador gráfico y la presentación en pantalla quedan fuera de esta medición.

Para usar píxeles propios, añade como tercer argumento la ruta a un archivo RGBA8 sin cabecera ni compresión, con cuatro bytes por píxel. Mantén iguales las dimensiones y la entrada al comparar versiones.

## Contribuir y Ecosistema Open Source

Consulta [`docs/CAMI_SPEC.md`](docs/CAMI_SPEC.md) para la especificación del formato `.cami`, [`docs/PLUGIN_SDK.md`](docs/PLUGIN_SDK.md) y [`docs/CREATE_PLUGIN_GUIDE.md`](docs/CREATE_PLUGIN_GUIDE.md) para crear plugins SDK v2, [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) para resultados de rendimiento, [`CHANGELOG.md`](CHANGELOG.md) para el historial de versiones y [`docs/ROADMAP.md`](docs/ROADMAP.md) para la hoja de ruta del proyecto.

Lee [`CONTRIBUTING.md`](CONTRIBUTING.md) para consultar la guía de desarrollo y creación de plugins, [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) para las normas de convivencia y [`SECURITY.md`](SECURITY.md) para el modelo de aislamiento y reporte de vulnerabilidades.

Distribuido bajo licencia **Apache-2.0** (`LICENSE`).
