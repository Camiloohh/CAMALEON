# Camaleon Studio — Línea Base de Rendimiento (Fase 3)

Resultados medidos tras completar la **Fase 3** (OPFS swap, backend progresivo WebGPU/WebGL2/Canvas 2D, pipeline lineal `RGBA16F` y códecs TIFF/OpenEXR/RAW lazy-loaded).

## Bundle y Lazy-Loading (`npm run build`)

| Artefacto | Tamaño sin comprimir | Notas |
| --- | --- | --- |
| `dist/assets/index-*.js` | 2,559,601 B (~2.5 MB, gzip **526,780 B**) | Bundle principal de arranque |
| `dist/assets/tiffCodec-*.js` | **12 KB** | Cargado bajo demanda (`import()`) al importar/exportar `.tif/.tiff` |
| `dist/assets/exrCodec-*.js` | **7.5 KB** | Cargado bajo demanda (`import()`) al importar/exportar `.exr` |
| `dist/assets/rawDecoder-*.js` | **1.6 KB** | Cargado bajo demanda (`import()`) al importar `.dng/.raw` |
| `dist/` total | 64 MB | Incluye runtimes WASM/IA (`ort-wasm`) en caché separada |

## Benchmark de Pincel (`npm run bench:brush` — 2048×1147 px)

| Herramienta | Tamaño | Dureza | `paintMs` | `packMs` | `uploadBytes` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pincel | 24 px | 0 | 23.71 ms | 4.46 ms | 444,492 B |
| Pincel | 160 px | 0 | 106.40 ms | 14.60 ms | 4,620,232 B |
| Pincel | 320 px | 100 | 200.72 ms | 48.22 ms | 16,624,024 B |
| Borrador | 500 px | 100 | 430.78 ms | 116.31 ms | 37,567,776 B |

## Pruebas Automatizadas

- Unit tests (`npm run test`): **571 / 571** aprobados (0 fallos).
- TypeScript (`npm run typecheck`): **0 errores**.
- Linter (`npm run lint`): **0 advertencias, 0 errores** (484 archivos).
- E2E Fase 3 (`tests/e2e/phase3-regression.spec.ts`): aprobado en Chromium sin errores de página.

> **Nota:** `npm run bench:editor` (métricas de carga fría/tibia con Service Worker y soak test de 60s) está disponible en el repositorio para ejecutarse por release en un entorno de producción con GPU real.
