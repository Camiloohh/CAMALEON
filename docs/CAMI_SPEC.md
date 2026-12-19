# Especificación Pública del Formato `.cami` (v2.0.0)

> Especificación normativa y versionada del formato nativo de proyectos de **Camaleon Studio**.
> Cualquier herramienta externa puede leer, validar o generar un archivo `.cami` compatible siguiendo únicamente este documento.

- **Versión del formato:** `2.0.0` (`CAMALEON_FORMAT_VERSION`)
- **Extensión oficial:** `.cami` (compatibilidad de lectura con archivos heredados `.camaleon` y manifiestos `1.x`)
- **Contenedor:** Archivo **ZIP** estándar (`application/zip`)

---

## 1. Estructura y Orden de Entradas del ZIP

El escritor (`src/utils/project/writer.ts`) emite las entradas en orden optimizado para carga progresiva y vista previa instantánea:

1. `manifest.json` — metadatos del documento, capas, selecciones guardadas y fuentes (`DEFLATE`, nivel `6`).
2. `preview-icon.svg` — icono vectorial oficial de Camaleon (`DEFLATE`, nivel `6`).
3. `thumbnail.png` — miniatura compuesta opcional (`STORE`, nivel `0`).
4. **Capas visibles** (`layers/*`, `pbr/*`): ordenadas antes que las ocultas para habilitar hidratación rápida.
5. **Capas ocultas** (`layers/*`, `pbr/*`): elegibles para carga diferida (`lazyHiddenLayers`).
6. **Selecciones guardadas** (`selections/sel_<id>.<ext>`).
7. **Fuentes personalizadas** (`fonts/font_<safeId>.<ext>`).

### Política de compresión por tipo de entrada

| Recurso | Ruta dentro del ZIP | Compresión | Nivel |
| :--- | :--- | :--- | :---: |
| Manifiesto JSON | `manifest.json` | `DEFLATE` | `6` |
| Icono y SVGs | `preview-icon.svg`, `layers/svg_*.svg`, `layers/smart_orig_svg_*.svg` | `DEFLATE` | `6` |
| Miniatura PNG | `thumbnail.png` | `STORE` | `0` |
| Superficies de tiles (`CTIL`) | `layers/layer_<id>.tiles`, `layers/mask_<id>.tiles`, `layers/fmask_<id>.tiles`, `selections/sel_<id>.tiles` | `STORE` | `0` |
| Imágenes rasterizadas | `layers/layer_<id>.(png\|jpg\|webp)`, `layers/smart_orig_<id>.(png\|jpg\|webp)` | `STORE` | `0` |
| Recursos PBR 16-bit (`CP16`) | `pbr/pbr_<id>.u16` | `STORE` | `0` |
| Fuentes `.woff` / `.woff2` | `fonts/font_<safeId>.(woff\|woff2)` | `STORE` | `0` |
| Fuentes `.ttf` / `.otf` / `.eot` | `fonts/font_<safeId>.(ttf\|otf\|eot)` | `DEFLATE` | `1` |

> **Importante (`smartObjectOriginalRasterFile`)**: el archivo original de un Objeto Inteligente rasterizado (`layers/smart_orig_<id>.<ext>`) debe almacenarse como imagen codificada estándar (**PNG**, **JPEG** o **WebP**), **no** como `CTIL`.

---

## 2. Esquema de `manifest.json`

Codificado en **UTF-8**. Propiedades raíz:

| Campo | Tipo | Obligatorio | Descripción |
| :--- | :--- | :---: | :--- |
| `version` | `string` (semver) | Sí | Versión del formato (`"2.0.0"`). |
| `camaleonVersion` | `string` | Recomendado | Versión de la aplicación generadora (ej. `"1.0.0"`). |
| `created` | `string` (ISO 8601) | Recomendado | Fecha de creación del proyecto. |
| `modified` | `string` (ISO 8601) | Recomendado | Fecha de última modificación. |
| `document` | `object` | Sí | Configuración global del lienzo (ver §2.1). |
| `previewIcon` | `string` | Opcional | Ruta segura al icono (`"preview-icon.svg"`). |
| `layers` | `LayerEntry[]` | Sí | Lista ordenada de capas (ver §2.2). |
| `savedSelections` | `SavedSelection[]` | Opcional | Canales alfa guardados (`id`, `name`, `width`, `height`, `createdAt`, `selectionFile`). |
| `customFonts` | `CustomFontEntry[]` | Opcional | Fuentes embebidas (`id`, `name`, `format`, `fileName`, `fileSize`, `dateAdded`, `fontFile`, `mimeType`). |

### 2.1 Objeto `document`

| Campo | Tipo / Valores permitidos | Regla / Default |
| :--- | :--- | :--- |
| `id` | `string` (1..200 chars) | Requerido, no vacío. |
| `name` | `string` (0..500 chars) | Requerido. |
| `mode` | `'hybrid' \| 'raster' \| 'vector'` | Requerido. |
| `width`, `height` | `number` | Entero/finito `1..16384`; `width × height <= 80_000_000`. |
| `unit` | `'px' \| 'mm' \| 'cm' \| 'in'` | Requerido. |
| `dpi` | `number` | Finito `1..2400` (default `72`). |
| `backgroundColor` | `string` (<= 64 chars) | Ej. `'transparent'`, `'#ffffff'`. |
| `colorSpace` | `'srgb' \| 'display-p3'` | Requerido. |
| `workingProfile` | `string` (<= 128 chars) | Default igual a `colorSpace`. |
| `workingProfileName` | `string` (<= 200 chars) | Opcional. |
| `workingCustomIccBase64` | `string` | Perfil ICC incrustado opcional en Base64. |
| `blendColorPolicy` | `'srgb-companded' \| 'linear-rgb'` | Default `'srgb-companded'`. |
| `colorManagementVersion` | `number` (`1..1000`) | Default `1`. |

### 2.2 Entradas de `layers[]`

- **Identidad y orden:** cada capa requiere `id` único (1..200 chars), `name` (<= 500 chars) y `type`.
- **Tipos de capa permitidos (`ALLOWED_LAYER_TYPES`):**
  `empty`, `raster`, `vector`, `shape`, `text`, `group`, `adjustment`, `gradient`, `smart_object`.
- **Modos de fusión permitidos (`ALLOWED_BLEND_MODES`, 22 modos en v2.0.0):**
  `normal`, `dissolve`, `darken`, `multiply`, `color-burn`, `linear-burn`, `lighten`, `screen`, `color-dodge`, `linear-dodge`, `overlay`, `soft-light`, `hard-light`, `vivid-light`, `linear-light`, `pin-light`, `difference`, `exclusion`, `hue`, `saturation`, `color`, `luminosity`.
- **Geometría y composición:**
  - `visible` (`boolean`, default `true`), `locked` (`boolean`, default `false`).
  - `opacity` (`number`, `0..1`, default `1`).
  - `x`, `y` (`number`, `-1_000_000..1_000_000`, default `0`). Origen en píxeles de documento (esquina superior izquierda).
  - `width`, `height` (`number`, `0.01..maxImageDimension * 8`).
  - `surfaceWidth`, `surfaceHeight` (`number`, `1..16384`).
  - `rotation` (`-36000..36000` grados), `scaleX`, `scaleY` (`-1000..1000`).
  - `parentId` (`string | null`), `collapsed` (`boolean`), `folderColor` (solo `group`, <= 32 chars), `clippingMask` (`boolean`).
- **Máscaras (`mask`, `smartFiltersMask`):**
  - `id` (requerido), `width`, `height` (`1..16384`).
  - `enabled` (`boolean`, default `true`), `linked` (`boolean`, default `true`).
  - `density` (`0..100`, default `100`), `feather` (`0..500`, default `0`).
  - `expandContract` (`-100..100`), `smooth` (`0..100`).
  - `backgroundValue` (`0 | 255`, default `255`).
  - Archivos binarios: `maskFile` (`layers/mask_<id>.tiles` o PNG) y `smartFiltersMaskFile` (`layers/fmask_<id>.tiles` o PNG).
- **Objetos vectoriales y texto (`objects[]`):** máximo `10_000` objetos por capa; cada objeto exige `id`. El campo `svgMarkup` se sanitiza obligatoriamente.
- **Filtros Inteligentes (`smartFilters[]`):** máximo `64` por capa. Cada entrada contiene `id`, `type` (tipo de ajuste de píxel o filtro profesional registrado), `data` (objeto JSON de parámetros), `enabled`, `opacity` (`0..1`) y `blendMode`.
  - Los filtros profesionales (`isProfessionalFilterType`) se normalizan con `normalizeFilterData(sf.data, sf.type)`.
  - Los ajustes de píxel (`brightness-contrast`, `levels`, `curves`, `hue-saturation`, `color-balance`, `black-white`, `photo-filter`, `invert`, `posterize`, `threshold`) conservan su objeto `data` intacto.
- **Degradados (`gradientData`):**
  - `shape`: `'linear' | 'radial' | 'angular' | 'reflected' | 'diamond' | 'star' | 'heart' | 'rectangular'`.
  - `mode`: `'smooth' | 'bands'`.
  - `interpolation`: `'rgb' | 'oklab'`.
  - `colorStops`: `2..64` paradas; `opacityStops`: `1..64` paradas.
  - `bandCount`: `2..64`; `bandHardness`: `0..100`.
- **Objetos Inteligentes (`smartObjectData`):**
  - `originalType`: `'empty' | 'raster' | 'vector' | 'shape' | 'text' | 'adjustment' | 'gradient'`.
  - `originalWidth`, `originalHeight`: `1..16384`.
  - Recursos opcionales: `smartObjectOriginalRasterFile` (PNG/JPEG/WebP) y `smartObjectOriginalSvgFile` (SVG sanitizado).
- **Estilos de capa (`layerStyles`) y capas especiales (`specialEffectMeta`):**
  - `specialEffectMeta.kind`: `'lens-flare' | 'glassmorphism'` con `data.type === kind`.
- **Mapas técnicos PBR (`technicalMapMeta`):**
  - `role`: `'height' | 'normal' | 'roughness' | 'ao' | 'curvature' | 'seamless' | 'packed'`.
  - `bitDepth`: `8 | 16`, `isNonColorData` (`boolean`), `autoUpdate` (`boolean`), `manuallyEdited` (`boolean` opcional).
  - `pbr16BitFile`: ruta segura a recurso `CP16` (`pbr/pbr_<id>.u16`).
- **Jerarquía de carpetas:** prohibidas referencias inexistentes, padres que no sean `group`, ciclos y profundidad `> 32`.

---

## 3. Formato Binario de Superficies por Tiles (`CTIL` v1)

Implementado en `src/utils/camiTilesFormat.ts`. Almacena únicamente los tiles de **`256×256 px`** distintos de `defaultFill`, preservando alfa **no premultiplicado** (sin pérdidas de redondeo de canvas) y máscaras de 1 canal a 1 byte/píxel.

Todos los enteros multibyte son **Little-Endian (LE)**.

### 3.1 Cabecera `CTIL` (28 bytes)

| Offset | Tamaño | Tipo | Valor / Significado |
| :---: | :---: | :--- | :--- |
| `0..3` | 4 | ASCII | Magic `"CTIL"` (`0x43 0x54 0x49 0x4C`) |
| `4` | 1 | `uint8` | Versión de formato (`1`) |
| `5` | 1 | `uint8` | Canales (`1` = gris/máscara, `4` = RGBA8) |
| `6..7` | 2 | `uint16 LE` | Tamaño de tile (`256`) |
| `8..11` | 4 | `uint32 LE` | Ancho de la superficie en píxeles (`width`) |
| `12..15` | 4 | `uint32 LE` | Alto de la superficie en píxeles (`height`) |
| `16..19` | 4 | `4 × uint8` | `defaultFill` RGBA (`[r, g, b, a]`) |
| `20..23` | 4 | `uint32 LE` | Número de tiles almacenados (`tileCount`) |
| `24..27` | 4 | `uint32 LE` | Reservado (`0`) |

### 3.2 Índice de tiles (`tileCount × 12` bytes)

| Offset | Tamaño | Tipo | Descripción |
| :---: | :---: | :--- | :--- |
| `+0..1` | 2 | `uint16 LE` | Columna del tile (`tx`) |
| `+2..3` | 2 | `uint16 LE` | Fila del tile (`ty`) |
| `+4` | 1 | `uint8` | Códec del payload (ver tabla inferior) |
| `+5..7` | 3 | `uint8[3]` | Reservado (`0`) |
| `+8..11` | 4 | `uint32 LE` | Longitud en bytes del payload (`payloadLen`) |

Inmediatamente después del índice se concatenan los `tileCount` payloads en el mismo orden.

| Código | Códec | Uso |
| :---: | :--- | :--- |
| `0` | `RAW` | Bytes sin comprimir (`tileW * tileH * channels`). |
| `1` | `PACKBITS32` | PackBits por píxel de 32 bits (RGBA8). |
| `2` | `DEFLATE_RAW` | Flujo Deflate (RFC 1951) sobre bytes crudos del tile. |
| `3` | `PACKBITS8` | PackBits de 8 bits para máscaras de 1 canal. |

---

## 4. Formato Binario PBR de 16 bits (`CP16`)

Implementado en `src/utils/project/format.ts` (`encodePbrU16Binary` / `decodePbrU16Binary`). Almacena datos técnicos no-color de alta precisión sin cuantizar vecinos.

### Cabecera `CP16` (16 bytes + muestras)

| Offset | Tamaño | Tipo | Valor / Significado |
| :---: | :---: | :--- | :--- |
| `0..3` | 4 | ASCII | Magic `"CP16"` (`0x43 0x50 0x31 0x36`) |
| `4..7` | 4 | `uint32 LE` | Ancho (`width`) |
| `8..11` | 4 | `uint32 LE` | Alto (`height`) |
| `12` | 1 | `uint8` | Canales (`1` o `4`) |
| `13` | 1 | `uint8` | Profundidad de bits nominal (`8` o `16`) |
| `14..15` | 2 | `uint8[2]` | Reservado (`0`) |
| `16..` | `W × H × C × 2` | `uint16 LE[]` | Muestras lineales de 16 bits en orden fila-mayor (*row-major*). |

---

## 5. Límites de Seguridad y Validación (`PROJECT_IMPORT_LIMITS`)

Definidos en `src/utils/projectLimits.ts` y exigidos antes de descomprimir o instanciar texturas:

| Límite | Valor por defecto |
| :--- | :---: |
| `maxArchiveBytes` | `150 MB` (`157_286_400`) |
| `maxEntryCount` | `500` entradas |
| `maxUncompressedBytes` | `300 MB` (`314_572_800`) |
| `maxEntryBytes` | `100 MB` (`104_857_600`) |
| `maxManifestBytes` | `16 MB` (`16_777_216`) |
| `maxCompressionRatio` | `200×` (protección contra *zip bombs*) |
| `maxImageDimension` | `16_384 px` por lado |
| `maxPixelsPerSurface` | `80_000_000 px` |
| `maxLayerCount` | `500` capas |
| `maxGroupDepth` | `32` niveles |
| `maxVectorObjectsPerLayer` | `10_000` objetos |
| `maxSavedSelections` | `100` selecciones |
| `maxCustomFonts` | `64` fuentes |

### Invariantes de seguridad adicionales

- **Rutas ZIP seguras (`assertSafeZipEntryPath`):** se rechazan rutas absolutas, `..` (*path traversal*), backslashes o caracteres de control.
- **Sanitización SVG (`sanitizeSvgMarkup`):** todo SVG externo o `svgMarkup` vectorial se limpia de scripts, manejadores inline y referencias peligrosas.
- **Miniaturas seguras (`isSafeThumbnailDataUrl`):** solo se aceptan URLs `data:image/(png|jpeg|webp);base64,...`.
- **Fuentes embebidas:** solo formatos `truetype`, `opentype`, `woff`, `woff2`, `embedded-opentype` y nombres de familia seguros (`isSafeFontFamilyName`).
- **Aislamiento de pestañas (`isolateCamiOpening`):** al abrir un `.cami` en el editor, los IDs de capa se remapean internamente preservando `workspaceOrigin.fileId` para evitar colisiones entre pestañas simultáneas sin alterar los IDs originales al volver a guardar.

---

## 6. Versionado Semántico y Migraciones

El módulo puro `src/utils/project/migrations.ts` parsea y migra de forma **inmutable y determinista** todo `manifest.json` antes de validarlo en `validateProjectManifest`:

- **Mayor `1` (`1.x` → `2.0.0`):**
  - Actualiza `version` a `"2.0.0"`.
  - Normaliza `document.dpi` (`72`), `document.workingProfile` (según `colorSpace`), `document.blendColorPolicy` (`'srgb-companded'`) y `document.colorManagementVersion` (`1`).
  - Completa defaults seguros en capas (`visible`, `locked`, `opacity`, `blendMode`, `x`, `y`, `rotation`, `scaleX`, `scaleY`, `parentId`, `collapsed`).
  - Completa defaults en `mask` y `smartFiltersMask` (`enabled: true`, `linked: true`, `density: 100`, `feather: 0`, `backgroundValue: 255`).
- **Mayor `2` (`2.x`):** compatible de forma nativa sin transformaciones destructivas.
- **Mayores `< 1` o `> 2`:** rechazados explícitamente con mensaje de versión incompatible.

---

## 7. Pruebas de Regresión "Golden"

Los archivos de referencia reproducibles viven en `tests/fixtures/` (`golden-scene-v2.cami`, `golden-scene-legacy-v1.cami`, `golden-scene.psd` y `golden-manifest.json`).

- Regeneración determinista: `npm run fixtures:golden` (`scripts/generate-golden-fixtures.ts`).
- Verificación automática: `src/utils/goldenRoundTrip.test.ts` y `src/utils/project/migrations.test.ts` validan hashes **SHA-256 exactos** de píxeles RGBA, máscaras de 1 canal, selecciones guardadas y buffers `CP16` de 16 bits en ciclos `abrir → editar → guardar → reabrir`.
