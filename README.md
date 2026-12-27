<p align="center">
  <img src="public/icon.svg" alt="Camaleon Studio Logo" width="112" height="112" />
</p>

<h1 align="center">Camaleon Studio</h1>

<p align="center">
  <a href="https://camaleon.camiloh.co/">Abrir Camaleon Studio</a> · <a href="https://camaleon.camiloh.co/en/" lang="en">English</a>
</p>

<p align="center">
  Editor gráfico profesional en el navegador con compositor <strong>WebGL 2 / WebGPU</strong> por tiles, gestión de color <strong>ICC/DCP/HDR</strong>, <strong>Camera Raw</strong>, vista previa <strong>3D PBR</strong>, IA local y ecosistema de <strong>Plugins SDK v2</strong>.
</p>

<p align="center">
  <a href="https://ko-fi.com/T3S02CFG1E"><img src="https://ko-fi.com/img/githubbutton_sm.svg" alt="Support on Ko-fi" /></a>
  <img src="https://img.shields.io/badge/License-Apache--2.0-90de4d" alt="Apache-2.0 License" />
  <img src="https://img.shields.io/badge/Stack-React%2019%20%7C%20TypeScript%20%7C%20WebGL2%20%7C%20WebGPU-0f172a" alt="Tech Stack" />
  <img src="https://img.shields.io/badge/i18n-ES%20%7C%20EN-3b82f6" alt="Languages: ES / EN" />
</p>

> **English summary:** **Camaleon Studio** is an open-source, browser-first graphics, photo & PBR texture editor built with React 19, TypeScript, Tailwind CSS, a tiled WebGL 2 / WebGPU-ready compositor (with automatic Canvas 2D fallback), linear high-precision `RGBA16F` processing, **Camera Raw** with DCP/LCP/HDR camera & lens profiles, full ICC color management (LittleCMS WASM), lazy-loaded **Three.js 3D PBR preview**, local ONNX AI tools (selection, detection, inpainting & super-resolution), `.cami`/PSD/PDF/TIFF/EXR/RAW/AVIF workflows, headless command automation, macros & batch processing, Spanish/English interface (`es` / `en`), and a sandboxed Web Worker **Plugin SDK v2**.

---

## Automatización y documentación para IA

[Plan por fases](docs/Plan-IA-CAMALEON.md) · [Catálogo de herramientas](docs/ia/Catalogo.md) · [JSON](public/ai/catalog.json)

Cada cambio de implementación requiere una nota nueva en `docs/ia/cambios/`. Para cambios de comportamiento, actualiza la ficha y ejecuta `npm run ai:generate` y `npm run ai:check`. Consulta las reglas en [AGENTS.md](AGENTS.md).

## Ejemplo NEOBOT

En **Inicio → Abrir ejemplo** puedes probar [NEOBOT.psd](public/examples/NEOBOT.psd), una copia ligera del trabajo de Camilo Carreño. Se descarga al abrirlo y utiliza el mismo importador que los archivos locales.

La copia web conserva 31 entradas entre capas y grupos a 1280 × 720 y 8 bits por canal. El original es de 3840 × 2160 y 16 bits. Haz doble clic en la miniatura de un objeto inteligente para editar o reemplazar su imagen. Los ocho objetos comparten seis fuentes integradas en JPEG a escala reducida. Editar un destello actualiza sus copias. Se conserva la vista de Photoshop hasta editar la fuente. Los vínculos externos y formatos internos no compatibles solo permiten reemplazo. Las consultas de color se reconstruyen desde sus perfiles ICC con una tabla 3D y se pueden ajustar con curvas. En «Pasar a través», el grupo se compone sobre el fondo y su opacidad se aplica una sola vez. La claridad oculta de Photoshop no tiene equivalente editable. Guarda las ediciones en `.cami` para conservar los ajustes de Camaleon.

## Características principales

- **Compositor GPU por tiles (`256×256 px`) y backend adaptable**: arquitectura modular (`src/engine/webgl/`, `src/engine/webgpu/`) con selector de backend (**WebGPU / WebGL 2 / Canvas 2D**), pipeline lineal `RGBA16F`, swap LRU en **OPFS** (`src/engine/opfsTileSwap.ts`), 22 modos de fusión W3C (incluyendo modos HSL), caché por capas y grupos y respaldo automático en Canvas 2D.
- **Capas y edición no destructiva**: capas rasterizadas, vectoriales/formas con operaciones booleanas, texto con soporte OpenType/trazado y fuentes personalizadas, grupos anidados, objetos inteligentes (raster y SVG) con **Filtros Inteligentes** apilables (incluyendo **Licuar** interactivo y **Camera Raw**), estilos de capa (`Drop Shadow`, `Outer/Inner Glow`, `Stroke`), capas de ajuste, capas de degradado, máscaras de capa/filtro con morfología y vista previa.
- **Camera Raw y gestión de color profesional**: revelador local (`src/components/Modals/CameraRaw/`) con perfiles de cámara **ICC/ICM** (LittleCMS WASM) y **DCP** (1, 2 o 3 iluminantes, LUTs HSV y modo **HDR** flotante con compresión suave de luces SDR), perfiles ópticos **LCP**, Soft Proofing con simulación de daltonismo, advertencia de gama y comparador interactivo **Antes / Después**. Consulta [`docs/CAMERA_RAW_PROFILES.md`](docs/CAMERA_RAW_PROFILES.md) y [`docs/COLOR_MANAGEMENT.md`](docs/COLOR_MANAGEMENT.md).
- **Pipeline PBR y vista previa 3D en tiempo real**: generación enlazada por grafo de dependencias (`src/pbr/`) para mapas `height`, `normal`, `roughness`, `ao`, `curvature`, `seamless` y `packed` (ORM), visor interactivo **Three.js / WebGL 2** de carga diferida (`Pbr3dPreviewModal`) con iluminación de estudio procedural, mallas primitivas o importación `.obj`/`.glb`/`.gltf`, controles UV/rugosidad/metálico/relieve y exportación por lotes de 16 bits.
- **Códecs profesionales y exportación moderna**: formato nativo `.cami` v2.0.0 (ZIP con validación estricta de integridad y migraciones versionadas), importación/exportación **Adobe Photoshop (`.psd`)**, **PDF** híbrido/vectorial con sangrado, marcas de corte y CMYK, **TIFF** (con compresión y perfil ICC incrustado), **OpenEXR** lineal HDR, **RAW/DNG**, **AVIF** con detección de capacidad nativa, **PNG/JPEG/SVG/WebP** y empaquetador de **Hojas de Sprites (PNG + JSON)**.
- **Ecosistema de Plugins Open Source (SDK v2)**: Web Workers aislados (`src/plugins/`), puerta de revisión de permisos, filtros raster con vista previa en vivo, comandos de documento, paneles flotantes, exportadores personalizados, instalación por `.zip`/`.cplug`/`.js` o URL HTTPS, 6 plugins starter oficiales + 2 comunitarios y consola de logs en vivo.
- **Automatización headless, Macros y Lotes**: núcleo desacoplado sin React (`src/core/`) con `CommandRegistry`, puente de automatización local y modal **Macros y lotes** para aplicar acciones repetibles sobre múltiples archivos.
- **IA local 100 % en navegador (ONNX Runtime Web / WebGPU + WASM)**: Web Worker dedicado (`src/ai/`) con verificación SHA-256 y caché local para **SlimSAM** (selección por puntos/cajas), **YOLOS-tiny** (detección de objetos), **LaMa INT4/INT8** (inpainting) y **Superresolución** local.
- **Espacio de trabajo multipestaña, plantillas e idiomas (`ES` / `EN`)**: pestañas simultáneas (`DocumentTabsBar`), recuperación automática en IndexedDB, historial con **Pasos**, **Versiones (snapshots)** y **Notas**, 5 **plantillas de proyecto** en Inicio, dinámica de stylus (`tilt`/`twist`), soporte **PWA offline** e interfaz completa bilingüe **Español / English** configurable desde *Configuración → Preferencias Generales*.

## Movimiento y trazos rectos

- Con **Mover**, mantén **Shift** antes o durante el arrastre para limitar el desplazamiento al eje horizontal o vertical desde el punto inicial. Suelta Shift para volver al movimiento libre.
- Con **Pincel** o **Borrador**, haz clic en el primer punto y después **Shift + clic** en cada vértice. Cambiar de herramienta o capa reinicia la cadena.

## Superresolución local

En **Imagen → Tamaño de imagen → Superresolución IA**, elige una capa rasterizada o un objeto inteligente de imagen. El resultado se abre en una pestaña nueva sin guardar. Se usan los píxeles originales a resolución nativa, sin máscaras ni efectos. La salida admite hasta 10 000 px por lado.

| Modelo | Descarga | Procesamiento |
| --- | ---: | --- |
| [Sub-Pixel CNN ×3](https://huggingface.co/onnxmodelzoo/super-resolution-10) | 0,24 MB | Reconstruye la luminancia e interpola el color. |
| [Swin2SR Lightweight ×2](https://huggingface.co/caidas/swin2SR-lightweight-x2-64) · [ONNX](https://huggingface.co/Xenova/swin2SR-lightweight-x2-64) | 8,08 MB | Reconstruye los tres canales RGB. Puede tardar varios minutos en CPU. |

Ambos modelos tienen licencia Apache 2.0. El navegador descarga el modelo elegido y el motor de inferencia, verifica el SHA-256 del modelo y guarda los pesos en caché cuando está disponible. La imagen permanece en el dispositivo.

## Estructura del proyecto

```text
docs/
├── BENCHMARKS.md           # Línea base de rendimiento y lazy-loading (Fase 3)
├── CAMERA_RAW_PROFILES.md  # Perfiles ICC/DCP/LCP, 3 iluminantes y modo HDR
├── CAMI_SPEC.md            # Especificación pública del formato .cami v2.0.0
├── COLOR_MANAGEMENT.md     # Auditoría y políticas de gestión de color
├── CREATE_PLUGIN_GUIDE.md  # Guía rápida para crear tu primer plugin SDK v2
├── PLUGIN_SDK.md           # Referencia técnica completa de Plugins SDK v2
└── ROADMAP.md              # Plan de acción y estado de las 5 fases
examples/
└── plugins/                # Plugins open-source oficiales listos para empaquetar
public/
└── icon.svg                # Logotipo oficial de Camaleon Studio
scripts/
├── build-lens-catalog.py   # Generador del catálogo de lentes para Camera Raw
├── generate-golden-fixtures.ts # Generación de fixtures golden (.cami / .psd)
├── run-tests.mjs           # Descubrimiento y ejecución de pruebas unitarias
├── validate-plugin.mjs     # Validador CLI de manifiestos y paquetes .cplug/.zip
└── pack-plugin.mjs         # Empaquetador CLI a formato .cplug con SHA-256
src/
├── ai/                     # Web Worker ONNX/WebGPU y verificación SHA-256 de modelos
├── components/             # UI principal, navbar, pestañas, barra de herramientas, paneles y modales
│   ├── canvas/             # Lienzo interactivo y manejadores por herramienta (tools/)
│   ├── Home/               # Pantalla de inicio, recientes, favoritos y plantillas
│   ├── Modals/             # Camera Raw, PBR 3D, Exportar, Macros, Plugins, Configuración...
│   ├── navbar/             # Menús superiores y submenús
│   ├── RightPanel/         # Capas, Propiedades, Color, Pinceles e Historial
│   └── toolOptions/        # Barra contextual de opciones por herramienta
├── constants/              # Atajos, temas, presets y plantillas starter
├── core/                   # Núcleo headless sin React (CommandRegistry y automatización)
├── engine/                 # Compositor WebGL2, WebGPU, OPFS swap, TiledSurface y Workers
├── filters/                # Filtros pro, Camera Raw, DCP/LCP/HDR y campo de Licuar
├── hooks/                  # Ciclo de vida .cami, pestañas, atajos y operaciones de capa
├── i18n/                   # Sistema de internacionalización bilingüe (es / en)
├── pbr/                    # Grafo PBR, configuración 3D y empaquetado 16-bit
├── plugins/                # Runtime sandboxed SDK v2, pack starter oficial y catálogo
├── state/                  # Máquinas de estado explícitas (historial, modales, UI store)
├── types/                  # Tipos TypeScript estrictos del editor
└── utils/                  # Códecs (TIFF/EXR/RAW/AVIF), ICC/LittleCMS, PSD, PDF, SVG y .cami
tests/
├── e2e/                    # Pruebas E2E en navegador real con @playwright/test
└── fixtures/               # Escenas golden v1/v2 (.cami / .psd)
```

## Requisitos

- **Bun** `>= 1.1` o **Node.js** `>= 20` (recomendado Node `22`)

## Instalación y desarrollo

```bash
bun install
bun run dev
```

La aplicación se sirve en `http://localhost:3000` (con cabeceras `Cross-Origin-Opener-Policy` y `Cross-Origin-Embedder-Policy` habilitadas para multihilo WASM).

## Publicación e indexación

Publica `dist/` en la raíz del dominio. Sirve `index.html` en `/` y `en/index.html` en `/en/`. Conserva `robots.txt` y `sitemap.xml` en la raíz y devuelve 404 para las rutas inexistentes.

El build genera los metadatos de ambos idiomas desde [site.ts](src/i18n/site.ts). Si cambia el dominio, actualiza también [robots.txt](public/robots.txt), [sitemap.xml](public/sitemap.xml) y [las pruebas SEO](tests/e2e/seo.spec.ts). Tras el despliegue, envía [el sitemap](https://camaleon.camiloh.co/sitemap.xml) en Google Search Console.

## Scripts disponibles

| Script | Descripción |
| :--- | :--- |
| `bun run dev` | Inicia el servidor de desarrollo Vite en el puerto `3000`. |
| `bun run build` | Compila el bundle de producción en `dist/` con chunks diferidos. |
| `bun run preview` | Previsualiza el build de producción generado. |
| `bun run typecheck` | Ejecuta `tsc --noEmit` con modo estricto (`strict: true`). |
| `bun run lint` | Ejecuta `oxlint .`. |
| `bun run test` | Descubre y ejecuta todos los archivos `*.test.ts` bajo `src/`. |
| `bun run test:e2e` | Ejecuta la suite E2E de navegador con `@playwright/test`. |
| `bun run bench:brush` | Mide la pintura, la preparación de texturas y los bytes enviados por trazo. |
| `bun run bench:editor` | Mide el arranque, el primer trazo y las reservas de memoria en Chromium. |
| `bun run plugin:validate -- <ruta>` | Valida un directorio de plugin, `.js` o paquete `.cplug`/`.zip` contra SDK v2. |
| `bun run plugin:pack -- <dir> [salida.cplug]` | Empaqueta un plugin validado a `.cplug` con checksum SHA-256. |
| `bun run fixtures:golden` | Regenera los fixtures binarios de regresión `.cami` y `.psd`. |
| `bun run clean` | Elimina artefactos generados (`dist`). |

## Medir el rendimiento del editor

```bash
bunx playwright install chromium
bun run build
bun run bench:editor --soak > rendimiento.json
```

Consulta [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) para ver la línea base medida (bundle principal, chunks diferidos de códecs TIFF/EXR/RAW y benchmarks de pincel). Puedes cambiar `BENCH_RUNS`, `BENCH_DIST` y `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` para ajustar el entorno de prueba.

### Comparar pinceles y borrador

```bash
bun run bench:brush 2048 1147
bun run bench:brush 4096 4096
```

Cada prueba repite la misma curva en 32 pasos sobre una capa opaca y reporta la mediana de cinco repeticiones (`paintMs`, `packMs`, `uploadBytes`).

## Documentación y comunidad

- [`docs/ROADMAP.md`](docs/ROADMAP.md) — Hoja de ruta y estado de las 5 fases.
- [`docs/CAMI_SPEC.md`](docs/CAMI_SPEC.md) — Especificación del formato `.cami` v2.0.0.
- [`docs/CAMERA_RAW_PROFILES.md`](docs/CAMERA_RAW_PROFILES.md) — Perfiles DCP/LCP, tres iluminantes y flujo HDR.
- [`docs/COLOR_MANAGEMENT.md`](docs/COLOR_MANAGEMENT.md) — Auditoría y políticas de gestión de color.
- [`docs/PLUGIN_SDK.md`](docs/PLUGIN_SDK.md) y [`docs/CREATE_PLUGIN_GUIDE.md`](docs/CREATE_PLUGIN_GUIDE.md) — Referencia y guía rápida de Plugins SDK v2.
- [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md) — Métricas de rendimiento y carga diferida.
- [`CHANGELOG.md`](CHANGELOG.md) — Historial de versiones.
- [`CONTRIBUTING.md`](CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) y [`SECURITY.md`](SECURITY.md) — Guías de contribución, convivencia y seguridad.

Distribuido bajo licencia **Apache-2.0** (`LICENSE`).
