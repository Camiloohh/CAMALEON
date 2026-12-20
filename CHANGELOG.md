# Changelog

Todos los cambios notables de **Camaleon Studio** se documentan en este archivo siguiendo [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Semantic Versioning](https://semver.org/).

## [1.5.0] — Fase 5: Diferenciación Estratégica y Comunidad Open Source
### Added
- **Vista previa 3D PBR en tiempo real (`Pbr3dPreviewModal`)**: visor interactivo WebGL2/Three.js de carga diferida con iluminación de estudio procedural (`RoomEnvironment`), selección de malla (esfera, cubo, cilindro, plano, toroide), importación `.obj`/`.glb`/`.gltf`, controles de repetición UV / rugosidad / metálico / normal / relieve, asignación automática y manual de capas a slots PBR y barra inferior contraíble.
- **Ecosistema oficial de Plugins SDK v2 ampliado (6 plugins starter + 2 comunitarios)**: se añadieron Ruido Procedural y Grano, Armonías Cromáticas, Exportador Atlas de Sprites JSON y Guías de Zonas Seguras Sociales, además de la guía paso a paso `docs/CREATE_PLUGIN_GUIDE.md`.
- **Galería de plantillas de proyecto en Inicio**: 5 plantillas listas para editar (Post Redes Sociales, Miniatura YouTube, Póster Editorial A3, Material PBR 1K con mapas procedurales listos para 3D y UI Kit Escritorio).
- **Gobernanza Open Source**: plantillas de issues/PRs en `.github/`, `CHANGELOG.md` y resumen bilingüe (ES/EN) en `README.md`.

## [1.4.0] — Fase 4: Plataforma, Automatización e Internacionalización
### Added
- Núcleo *headless* desacoplado (`src/core/`) con `CommandRegistry`, puente de automatización local y prueba automática de frontera sin React (`headlessBoundary.test.ts`).
- Modal **Macros y lotes** con motor puro RGBA para aplicar acciones repetibles a múltiples archivos.
- Pestañas **Versiones** y **Notas** integradas en el panel de Historial y persistidas en archivos `.cami`.
- Exportación **AVIF** con detección de capacidad nativa y empaquetador de **Hoja de Sprites (PNG + JSON)**.
- Internacionalización base `es` / `en` con selector en *Configuración → Preferencias Generales*.

## [1.3.0] — Fase 3: Escala Web, WebGPU y Códecs Profesionales
### Added
- Swap de tiles/historial en OPFS con configuración LRU (`src/engine/opfsTileSwap.ts`).
- Selector de backend de cómputo (**WebGPU / WebGL2 / Canvas 2D**) con shaders WGSL base y pipeline lineal `RGBA16F`.
- Códecs de carga diferida **TIFF**, **OpenEXR** y **RAW/DNG** base, más documentación de benchmarks (`docs/BENCHMARKS.md`).

## [1.2.0] — Fase 2: Calidad Creativa Pro
### Added
- 22 modos de fusión incluyendo modos HSL.
- Dinámica de stylus (`tilt`/`twist`), Soft Proofing con simulación de daltonismo y divisor interactivo Antes/Después.
- Operaciones booleanas vectoriales y soporte de texto en trazado / OpenType.

## [1.1.0] — Fase 1: Fundaciones y Fiabilidad
### Added
- Especificación pública `docs/CAMI_SPEC.md`, migraciones versionadas y fixtures binarios golden `.cami` / `.psd` con pruebas de ida y vuelta.
