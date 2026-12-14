# Camaleon Studio — Documentación del Plugin SDK v2

El **Plugin SDK v2** permite crear **filtros raster**, **comandos sobre el documento**, **paneles flotantes interactivos** y **exportadores de formato** que corren dentro de un **Web Worker aislado** con revisión explícita de permisos por parte del usuario.

---

## 1. Estructura de un Paquete `.cplug` / `.zip`

```text
mi-plugin/
├── manifest.json          # Metadatos, permisos y contribuciones
├── index.js               # Código ejecutado dentro del Web Worker
├── camaleon-plugin-sdk.d.ts # Opcional (autocompletado TypeScript en editor externo)
└── README.md              # Documentación y licencia del plugin
```

También puedes distribuir plugins compactos en **un solo archivo `.js`** incluyendo la cabecera:

```js
/* @camaleon-plugin { "id": "mi-plugin", "name": "Mi Plugin", ... } */
```

---

## 2. Esquema de `manifest.json`

```json
{
  "id": "mi-plugin-estudio",
  "name": "Mi Plugin de Estudio",
  "version": "1.0.0",
  "apiVersion": 2,
  "author": "Tu Nombre",
  "description": "Descripción concisa de lo que aporta al flujo de trabajo.",
  "entry": "index.js",
  "permissions": ["pixels:read", "layers:read", "layers:write"],
  "contributes": {
    "filters": [],
    "commands": [],
    "panels": [],
    "exporters": []
  }
}
```

### Permisos disponibles (`permissions`)

| Permiso | Nivel | Capacidad habilitada |
| :--- | :--- | :--- |
| `pixels:read` | Bajo | Leer píxeles RGBA de la capa activa en filtros, comandos (`readsActiveLayerPixels`) o paneles. |
| `pixels:write` | Medio | Escribir el buffer RGBA procesado o ejecutar mutaciones `update-layer-pixels` (deshacible con `Ctrl+Z`). |
| `layers:read` | Bajo | Consultar tamaño del lienzo, DPI, límites de selección activa y lista segura de capas. |
| `layers:write` | Medio | Ejecutar mutaciones `create-raster-layer`, `create-text-layer`, `create-shape-layer`, `update-layer-meta` y `delete-layer`. |
| `network` | Alto | Declarado si el plugin realiza peticiones remotas explícitas desde el Worker. |

### Parámetros declarativos (`paramsSchema`)

Todos los filtros, paneles y exportadores generan automáticamente controles nativos en Camaleon Studio a partir de `paramsSchema` (máximo 16 parámetros por contribución):

- `range`: `{ key, label, type: 'range', min, max, step?, default, unit? }`
- `select`: `{ key, label, type: 'select', options: [{ value, label }], default }`
- `color`: `{ key, label, type: 'color', default: '#90de4d' }`
- `toggle`: `{ key, label, type: 'toggle', default: true }`

---

## 3. API Global en el Worker (`camaleon`)

### `camaleon.registerFilter(id, handler)`

Recibe `{ width, height, data, params }` con `data` (`Uint8ClampedArray` RGBA). Puede mutar `data` directamente o devolver un nuevo `Uint8ClampedArray` de la misma longitud.

### `camaleon.registerCommand(id, handler)`

Recibe `doc` (`SafePluginDocumentSnapshot`: `name`, `width`, `height`, `dpi`, `activeLayerId`, `selectionBounds`, `layers` y opcionalmente `activeLayerPixels`) y devuelve un arreglo de mutaciones (`PluginCommandMutation[]`).

### `camaleon.registerPanel(id, handler)`

Las contribuciones en `contributes.panels` abren una ventana flotante en el estudio y envían `{ actionId, doc, params, activeLayerPixels }` al pulsar cualquiera de sus `actions`.

El handler puede devolver:

```js
return {
  blocks: [
    { type: 'metric', label: 'Cobertura', value: '42.5%' },
    { type: 'text', title: 'Resumen', body: 'Texto informativo plano.' },
    { type: 'swatches', title: 'Muestras', colors: [{ hex: '#90de4d', label: '54%' }] },
    { type: 'code', title: 'CSS', language: 'css', content: '--color-1: #90de4d;' },
  ],
  mutations: [
    {
      type: 'create-shape-layer',
      name: 'Guía',
      shapeType: 'rect',
      x: 40,
      y: 40,
      width: 300,
      height: 200,
      fill: '#90de4d',
      stroke: '#ffffff',
      strokeWidth: 2,
      opacity: 0.25,
    },
  ],
};
```

### `camaleon.registerExporter(id, handler)`

Aparece dentro del modal **Exportar → Formatos de Plugins**. Recibe `{ width, height, data, name, params }` y devuelve:

```js
return {
  bytes: new TextEncoder().encode(salidaTexto),
  mimeType: 'text/plain;charset=utf-8',
  extension: 'txt',
};
```

### `camaleon.log(...args)`

Envía mensajes sanitizados en tiempo real al cajón **Registro SDK** dentro del **Gestor de Plugins** (búfer circular de hasta 50 entradas por plugin).

---

## 4. Validación y Empaquetado Local (CLI)

```bash
# Validar carpeta de plugin, script .js con cabecera o archivo .cplug/.zip
npm run plugin:validate -- examples/plugins/halftone-raster

# Generar paquete distribuible .cplug con checksum SHA-256
npm run plugin:pack -- examples/plugins/halftone-raster dist-plugins/halftone-raster.cplug
```

Límites de seguridad aplicados tanto por el CLI como por Camaleon Studio:
- Tamaño máximo del paquete `.cplug`/`.zip`: **5 MB**.
- Tamaño máximo del script de entrada `.js`: **1 MB**.
- Solo rutas relativas seguras sin traversal (`..`) ni rutas absolutas.
