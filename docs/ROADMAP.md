# Camaleon Studio — Plan de Acción y Hoja de Ruta

> Guía viva para llevar a **Camaleon Studio** a un nivel sólido, profesional y competitivo frente a proyectos open source como **ArtCraft**, manteniendo una arquitectura **100% Web / PWA en TypeScript**.

## Principios y Alcance

- **100% Web-first (sin Rust y sin app de escritorio por ahora):** toda evolución técnica aprovechará APIs modernas del navegador (WebGL2, WebGPU, Web Workers, OPFS, IndexedDB, Pointer Events, Service Worker/PWA).
- **No se planifica por ahora:** migración del motor a Rust ni empaquetado como programa nativo de escritorio (Tauri/Electron).
- **Confianza antes que volumen:** priorizar fidelidad de archivos, estabilidad en capas/máscaras y rendimiento predecible antes de sumar funciones llamativas.
- **Diferenciación real:** potenciar lo que pocos editores 2D open source integran de fábrica: grafo **PBR** de 16 bits, **IA local** en el navegador y **Plugins SDK v2** aislado en Web Workers.

---

## Base Actual (Ya implementado en el repositorio)

Para evitar duplicar trabajo, este plan parte de lo que Camaleon **ya tiene**:

- Compositor GPU **WebGL 2 por tiles (`256×256 px`)** (`src/engine/WebGL2Compositor.ts`, `src/engine/webgl/`) con caché por capas/grupos, compresión de deltas (`src/engine/tileDeltaCompression.ts`), exportador GPU y respaldo en Canvas 2D.
- Gestión de color con **LittleCMS WASM (`lcms-wasm`)** y LUTs 3D.
- Formato nativo **`.cami` v2.0.0** (`src/utils/project/`) con recursos binarios `CP16` (16 bits), carga diferida (`deferred.ts`), límites de seguridad y recuperación automática en IndexedDB.
- Capas no destructivas: raster, vector/formas, texto, carpetas anidadas, objetos inteligentes, filtros inteligentes apilables (incl. Licuar), estilos de capa, degradados, ajustes y máscaras con morfología.
- **Transformación Libre** (`FreeTransformBar.tsx`, `src/engine/transformProjection.ts`) con perspectiva y volteo.
- Pincel con **`pointerrawupdate`**, **`getCoalescedEvents()`**, estabilizador exponencial (`src/utils/brushEngine.ts`) y parser de pinceles **`.abr`** (`src/utils/abrParser.ts`).
- **Grafo PBR** (`src/pbr/`) para `height`, `normal`, `roughness`, `ao`, `curvature`, `seamless` y empaquetado ORM.
- **IA local** en Web Worker (`src/ai/`) con `onnxruntime-web/webgpu` (SlimSAM, YOLOS-tiny, LaMa, Superresolución Sub-Pixel CNN / Swin2SR).
- **Ecosistema de Plugins SDK v2** (`src/plugins/`, `docs/PLUGIN_SDK.md`) con 2 ejemplos oficiales (`grid-guides-pro`, `halftone-raster`), validador y empaquetador CLI.
- Importación/exportación **PSD** (`ag-psd`) y **PDF** (`jspdf` con CMYK/sangrado/marcas de corte).
- Infraestructura de calidad: pruebas unitarias (`bun run test`), E2E (`tests/e2e/`), benchmarks (`bench:brush`, `bench:editor`), licencia Apache-2.0, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md` y `SECURITY.md`.

---

## Fase 1 — Confiabilidad y Fidelidad de Archivos (Prioridad Inmediata)

El factor #1 para que un artista confíe en un editor open source es saber que sus archivos complejos se abren, editan y guardan sin perder información ni corromper capas.

- [x] **Suite de pruebas "golden" para `.cami` v2 y `.psd`**
  - Reunir fixtures pequeños y reproducibles en `tests/fixtures/` que cubran: carpetas anidadas, máscaras de capa y de filtro, capas de ajuste, degradados, texto editable, estilos de capa, objetos inteligentes y modos de fusión.
  - Verificar en test automatizado el ciclo **abrir → editar → guardar → reabrir** comparando manifiesto y hash/diferencia de píxeles renderizados (tolerancia controlada).
  - Criterio de cierre: ningún cambio futuro en `src/utils/project/`, `src/engine/` o el puente PSD pasa CI si degrada un fixture golden.
- [x] **Especificación pública y versionada de `.cami` (`docs/CAMI_SPEC.md`)**
  - Documentar estructura del ZIP, `manifest.json`, recursos binarios `CP16`, convenciones de coordenadas/alfa premultiplicado, límites de seguridad y política de compatibilidad hacia atrás.
  - Centralizar y probar migraciones explícitas entre versiones (`1.x → 2.0.0 → futuras`).
  - Criterio de cierre: un desarrollador externo puede leer o generar un `.cami` válido leyendo únicamente `docs/CAMI_SPEC.md`.
- [x] **Regresión visual E2E de flujos críticos**
  - Ampliar `tests/e2e/` para cubrir edición con máscara (pintar/invertir/desactivar), múltiples capas (selección, borrado, agrupación), filtros inteligentes no destructivos y cambio entre temas oscuros/claros.
  - Criterio de cierre: suite E2E estable y rápida en CI sin falsos positivos.

---

## Fase 2 — Profundidad Profesional en Pintura, Color, Vector y Tipografía

Cerrar las brechas funcionales diarias que más notan ilustradores, fotógrafos y diseñadores gráficos.

### Pintura y Tableta Gráfica
- [x] **Dinámicas completas de lápiz óptico**
  - Leer `tiltX`, `tiltY` y `twist` de `PointerEvent` y permitir mapearlos (junto con presión) a tamaño, opacidad, flujo, ángulo y redondez del pincel (`src/utils/stylusDynamics.ts` + popover **Dinámicas** en `BrushOptions.tsx`).
  - Añadir `getPredictedEvents()` como opción de baja latencia configurable para trazos rápidos.
- [x] **Motor de pincel avanzado**
  - Mezcla húmeda / *smudge* realista (arrastre de pigmento y carga de color en `TiledBrushSession.stampSmudgeDab`).
  - Dinámicas de dispersión (*scatter*) y textura/grano continuo (pinceles dobles quedan pendientes como mejora futura).
  - Ampliar compatibilidad del importador `.abr` (`src/utils/abrParser.ts`) para importar metadatos `8BIM desc` de espaciado, dureza, redondez, ángulo y dispersión cuando estén presentes.

### Color y Composición
- [x] **Ampliar modos de fusión W3C / Photoshop**
  - Centralizado en `src/utils/blendModes.ts`: 22 modos incluyendo los no separables HSL (**`hue`**, **`saturation`**, **`color`**, **`luminosity`**), más **`linear-dodge` (Add)**, **`linear-burn`**, **`vivid-light`**, **`linear-light`**, **`pin-light`** y **`dissolve`**.
  - Actualizados shaders WebGL2, fallback Canvas 2D, validación `.cami`, `docs/CAMI_SPEC.md`, `smartFilterEngine`, `gradientEngine`, SVG exporter y mapeo PSD.
- [x] **Vista de comparación Antes/Después y Pruebas de color**
  - Modo de pantalla dividida deslizable (`SplitCompareOverlay.tsx`) integrado en el diálogo de ajustes raster.
  - Simulación de daltonismo (deuteranopia, protanopia, tritanopia) vía filtro SVG `<feColorMatrix>` (`src/utils/colorManagement/colorProofing.ts`) y aviso de gamut (*gamut warning*) en Soft Proofing.

### Vector y Tipografía
- [x] **Operaciones booleanas sólidas en trazados y formas**
  - Unir, Restar, Intersectar y Excluir sobre formas y paths cerrados (`src/utils/vectorBoolean.ts` + controles en `PropertiesPanel.tsx` con soporte `evenodd` para agujeros/XOR).
- [x] **Tipografía de producción**
  - Texto sobre trazado (*text on path*) con presets y desplazamiento en exportación SVG (`<textPath>`).
  - Controles **OpenType** avanzados (ligaduras, alternativas estilísticas, kerning automático/métrico/desactivado y eje variable `wght`) en `PropertiesPanel.tsx` y `src/utils/typographyOpenType.ts`.
  - Round-trip de **importación/exportación SVG** preservando grupos, gradientes, `stroke-dasharray`, máscaras, reglas `evenodd`, `textPath` y metadatos tipográficos.

---

## Fase 3 — Rendimiento y Escalabilidad Web (Sin Rust)

Aumentar la capacidad de manejar archivos grandes y edición fluida usando capacidades nativas del **propio navegador**.

- [x] **Swap de tiles e historial a OPFS (Origin Private File System)**
  - Implementado `src/engine/opfsTileSwap.ts` y `src/engine/opfsSwapConfig.ts` con respaldo real en `navigator.storage.getDirectory()`, política LRU, pinning de tiles activos y fallback en RAM.
  - Controles integrados en *Configuración → Preferencias Generales → Rendimiento, OPFS y GPU* (toggles de tiles/historial, presupuesto RAM, límite OPFS, lectura de uso y vaciado manual).
- [x] **Backend de renderizado y cómputo WebGPU (progresivo)**
  - Abstracción `WebGPU → WebGL2 → Canvas 2D` en `src/engine/computeBackend.ts` y `src/engine/rendererCapabilities.ts`.
  - Shaders WGSL compilables en `src/engine/webgpu/wgslShaders.ts` (**desenfoque gaussiano**, **morfología de máscaras**, **Licuar** y **composición de tiles**) con kernels determinísticos de respaldo en `src/engine/webgpu/webgpuComputeEngine.ts` (el dispatch GPU directo sobre WebGPU queda listo para ampliarse en hardware dedicado).
- [x] **Pipeline de precisión lineal 16-bit / 32-bit float**
  - Detección de `EXT_color_buffer_float` / `EXT_color_buffer_half_float` y helpers IEEE-754 float16 / sRGB↔Lineal en `src/engine/webgl/precisionPipeline.ts`.
  - Soporte opcional `RGBA16F` en `glPrimitives.ts` (con fallback seguro si el framebuffer no es completo y lectura `gl.FLOAT` en `sampleDocPixelFromCompositor`), contabilización exacta de VRAM en `WebGL2Compositor.ts` y selector **Precisión lineal GPU (RGBA16F)** en *Configuración*.
- [x] **Formatos profesionales adicionales (lazy-loaded sin inflar el arranque)**
  - **TIFF 8/16-bit** (`src/utils/codecs/tiffCodec.ts`, chunk de **12 KB**): importación y exportación sin pérdida / PackBits con DPI y passthrough ICC.
  - **OpenEXR** (`src/utils/codecs/exrCodec.ts`, chunk de **7.5 KB**): importación y exportación scanline sin comprimir **HALF (16-bit float)** y **FLOAT (32-bit float)**.
  - **RAW / DNG base** (`src/utils/codecs/rawDecoder.ts`, chunk de **1.6 KB**): detección de contenedores TIFF/RAW, extracción de vista previa JPEG embebida y demosaicing RGGB Bayer bilineal (formatos RAW propietarios comprimidos quedan como mejora futura opcional vía WASM).
- [x] **Optimización continua del bundle y arranque**
  - Los 3 códecs profesionales se cargan únicamente mediante `import()` dinámico en `ExportModal.tsx` y `useImageImport.ts`.
  - Línea base registrada en `docs/BENCHMARKS.md` (`bench:brush`, tamaños de bundle y chunks lazy).

---

## Fase 4 — Arquitectura Headless, Automatización y Flujos Pro

Preparar el código para crecer sin convertirse en un monolito frágil y habilitar flujos reproducibles.

- [x] **Separar núcleo headless de la UI React**
  - Barrel headless `src/core/index.ts` sin imports de `react` ni `react-dom`.
  - Frontera protegida por `src/core/headlessBoundary.test.ts` (verifica `src/core`, `src/engine`, `src/filters`, `src/pbr`, `src/plugins` y `src/utils/project`).
- [x] **Sistema de Acciones / Macros y Procesamiento por Lotes**
  - Motor puro `src/utils/macros/actionMacroEngine.ts` (redimensionado, brillo, contraste, escala de grises, inversión, opacidad, marca de agua) persistido en `camaleon_macros_v1`.
  - Ventana lazy `MacrosBatchModal` accesible desde *Ventana → Macros y lotes...* con procesamiento por lotes en navegador y descarga ZIP.
- [x] **Scripting y API de automatización / puente MCP (opcional)**
  - `src/core/commandRegistry.ts`: registro tipado de comandos con validación de parámetros y manifiesto compatible con herramientas (`toToolManifest()`).
  - Puente local seguro del mismo origen (`window.__CAMALEON_COMMANDS__` + `postMessage` sin `eval`; un servidor daemon MCP externo en Node queda como extensión opcional futura).
- [x] **Historial de versiones ligero y comentarios en `.cami`**
  - Snapshots nombrados y notas/comentarios persistidos opcionalmente en `document.snapshots` / `document.comments` (`src/utils/project/versionSnapshots.ts`), sanitizados en `manifest.ts` sin alterar fixtures legacy.
  - Pestañas **Versiones** y **Notas** integradas en `HistoryPanel.tsx`.
- [x] **Exportación moderna y flujos de entrega**
  - Detección de capacidad nativa **AVIF** (`isAvifEncodeSupported`) y exportación integrada en `ExportModal.tsx` (deshabilitada con aviso si el navegador no codifica AVIF).
  - Empaquetador de **Hoja de Sprites (PNG + JSON)** y utilidades de grid slices en `src/utils/codecs/modernExport.ts`.
- [x] **Internacionalización (i18n) y Accesibilidad (a11y)**
  - Diccionarios `es` (por defecto) / `en` (`src/i18n/translations.ts`, hook `useI18n`) con selector en *Configuración → Preferencias Generales* aplicado a barra superior, menús principales y panel de historial.
  - Roles `tablist`/`tab`/`aria-selected`, etiquetas `aria-label` y foco visible (`focus-visible:outline-2`) en los nuevos controles.

---

## Fase 5 — Diferenciación Estratégica y Comunidad Open Source

Consolidar lo que hace único a Camaleon frente a ArtCraft y facilitar que otros desarrolladores y artistas contribuyan.

- [x] **Vista previa 3D PBR en tiempo real (tu diferenciador frente a editores 2D)**
  - Visor interactivo WebGL2/Three.js lazy-loaded (`src/components/Modals/Pbr3dPreviewModal.tsx` + `src/pbr/pbrPreviewConfig.ts`) con esfera, cubo, cilindro, plano, toroide e importación `.obj`/`.glb`/`.gltf`, iluminación de estudio procedural (`RoomEnvironment` con 4 presets; archivos `.hdr` externos quedan pendientes opcionales), rotación orbital, dock inferior contraíble y sincronización automática/manual de mapas `albedo/normal/roughness/ao/height/metallic`.
- [x] **Ecosistema de Plugins SDK v2 más fuerte**
  - Ampliado a **6 plugins oficiales de ejemplo** (8 en el catálogo integrado): Duotono y Marco, Kit Studio Pack, Ruido Procedural y Grano, Armonías Cromáticas, Exportador Atlas de Sprites JSON y Guías de Zonas Seguras Sociales, además de Semitono Editorial y Retícula Modular.
  - Guía paso a paso de creación y empaquetado publicada en `docs/CREATE_PLUGIN_GUIDE.md`.
- [x] **Galería de proyectos de ejemplo y plantillas**
  - 5 plantillas multicapa listas desde Inicio (`src/constants/starterTemplates.ts`: Post Redes Sociales, Miniatura YouTube, Póster Editorial A3, Material PBR 1K con mapas procedurales y UI Kit Escritorio).
- [x] **Gobernanza y adopción en GitHub**
  - `CHANGELOG.md` con versionado semántico, plantillas de issues/PRs en `.github/` y enlace a `docs/ROADMAP.md`.
  - Resumen bilingüe español/inglés en `README.md` (capturas/GIFs promocionales externos quedan para publicación en repo).

---

## Checklist de Calidad por Cada Entrega

Antes de dar por cerrada cualquier tarea de este plan:

1. `bun run typecheck` — cero errores de TypeScript (`strict: true`).
2. `bun run lint` — cero advertencias y cero errores (`oxlint`).
3. `bun run test` — pruebas unitarias (incluyendo golden tests aplicables) en verde.
4. `bun run test:e2e` — flujos afectados verificados en Chromium real.
5. `bun run bench:brush` / `bun run bench:editor` — sin regresiones graves cuando se toque `src/engine/`, pinceles, caché o carga inicial.
6. Verificación manual de UI en escritorio (y temas claro/oscuro si se añaden controles).

---

## Orden Sugerido de Ejecución

1. **Bloque A (Fundaciones):** Golden tests `.cami`/`.psd` + `docs/CAMI_SPEC.md` + `tilt/twist` en pincel.
2. **Bloque B (Calidad Creativa):** Modos de fusión HSL + comparación Antes/Después + booleanas vectoriales + SVG limpio.
3. **Bloque C (Escala Web):** Swap de tiles en OPFS + pipeline 16F + primeros compute shaders WebGPU + TIFF/EXR.
4. **Bloque D (Plataforma & Diferenciación):** Core headless desacoplado + Macros/Batch + Visor 3D PBR en vivo + i18n `es/en` + nuevos plugins SDK v2.
