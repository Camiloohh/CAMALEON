# Guía rápida: Crea tu primer plugin (`create-camaleon-plugin`)

Esta guía explica paso a paso cómo crear, validar y empaquetar un plugin para **Camaleon Studio (SDK v2)** en menos de 5 minutos.

## 1. Estructura mínima

Crea una carpeta para tu plugin con dos archivos:

```text
mi-plugin/
├── manifest.json
└── index.js
```

## 2. Escribe `manifest.json` (API v2)

```json
{
  "id": "mi-plugin-ejemplo",
  "name": "Mi Plugin de Ejemplo",
  "version": "1.0.0",
  "apiVersion": 2,
  "author": "Tu Nombre",
  "description": "Ajusta brillo cálido en tiempo real desde un Web Worker aislado.",
  "entry": "index.js",
  "permissions": ["pixels:read", "pixels:write"],
  "contributes": {
    "filters": [
      {
        "id": "warm-tint",
        "name": "Tinte Cálido",
        "category": "Color",
        "paramsSchema": [
          { "key": "amount", "label": "Fuerza", "type": "range", "min": 0, "max": 100, "step": 1, "default": 35, "unit": "%" }
        ]
      }
    ]
  }
}
```

## 3. Escribe `index.js`

```js
camaleon.registerFilter('warm-tint', function (ctx) {
  const k = Math.max(0, Math.min(1, Number(ctx.params.amount ?? 35) / 100));
  const data = ctx.data;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = Math.min(255, Math.round(data[i] + 32 * k));
    data[i + 2] = Math.max(0, Math.round(data[i + 2] - 18 * k));
  }
});
```

## 4. Capacidades oficiales de referencia (6 plugins starter + 2 comunitarios)

Explora los plugins integrados en **Ventana → Gestionar plugins → Directorio**:

- **Filtros**: Duotono Cinemático (`camaleon-starter-duotone`), Ruido Procedural y Grano (`camaleon-starter-procedural-noise`), Semitono Editorial (`halftone-raster`).
- **Paneles interactivos**: Extractor de Paleta (`camaleon-starter-studio-pack`), Armonías Cromáticas (`camaleon-starter-color-harmonies`), Retícula Modular (`grid-guides-pro`).
- **Exportadores**: ASCII / RGB565 (`camaleon-starter-studio-pack`), Atlas de Sprites JSON (`camaleon-starter-sprite-atlas`).
- **Comandos de estudio**: Guías de Zonas Seguras Sociales (`camaleon-starter-social-guides`).

## 5. Valida y empaqueta a `.cplug`

```bash
npm run plugin:validate -- mi-plugin
npm run plugin:pack -- mi-plugin dist/mi-plugin-1.0.0.cplug
```

Luego ábrelo en **Ventana → Gestionar plugins → Instalar desde archivo** y revisa sus permisos en la puerta de seguridad.

## 6. Referencias

- Referencia completa de la API: [`docs/PLUGIN_SDK.md`](PLUGIN_SDK.md)
- Tipos TypeScript: `camaleon-plugin-sdk.d.ts` (descargable desde la pestaña *Contribuir* dentro del Gestor de Plugins)
