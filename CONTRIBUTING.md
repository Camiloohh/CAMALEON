# Guía para Contribuir a Camaleon Studio

¡Gracias por ayudar a construir **Camaleon Studio**! Este proyecto es de código abierto bajo licencia **Apache-2.0** y acepta contribuciones tanto al núcleo del editor como a nuevos plugins del ecosistema **SDK v2**.

---

## 1. Requisitos e Instalación Local

- **Node.js `>= 20`** (recomendado Node 22) o **Bun `>= 1.1`**

```bash
npm install
npm run dev
```

La aplicación estará disponible en `http://localhost:3000`.

## 2. Flujo de Calidad (Obligatorio antes de abrir PR)

Antes de enviar cualquier Pull Request al código base:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Si modificaste flujos de interfaz, canvas o plugins en navegador, ejecuta también:

```bash
npm run test:e2e
```

Y si agregas o actualizas plugins de ejemplo en `examples/plugins/`:

```bash
npm run plugin:validate -- examples/plugins/halftone-raster
npm run plugin:validate -- examples/plugins/grid-guides-pro
```

### Principios de Arquitectura e Interfaz

- **TypeScript estricto**: evita `any` innecesarios y mantén las cabeceras `SPDX-License-Identifier: Apache-2.0`.
- **Estado no destructivo**: toda mutación sobre capas o píxeles debe generar entradas coherentes en el historial (`pushHistory`).
- **Interfaz limpia**: usa Tailwind CSS, mantén etiquetas concisas de una sola línea, y renderiza metadatos en texto plano con separadores (`·`) sin envolverlos en cápsulas estáticas.
- **Seguridad en plugins**: nunca uses `innerHTML` ni `eval` en el hilo principal; los plugins deben comunicarse únicamente a través de contratos tipados y declarativos.

---

## 3. Cómo Contribuir un Plugin (SDK v2)

Puedes desarrollar plugins sin modificar el núcleo del editor:

1. Descarga la plantilla oficial desde **Ventana → Gestor de Plugins... → Plantilla SDK (.zip)** o consulta [`docs/PLUGIN_SDK.md`](docs/PLUGIN_SDK.md).
2. Usa `camaleon-plugin-sdk.d.ts` junto a tu `index.js` para obtener autocompletado completo en VS Code.
3. Prueba tu plugin localmente cargando el `.js`, `.zip` o `.cplug` en el **Gestor de Plugins** y revisando la salida en el cajón **Registro SDK**.
4. Valida y empaqueta tu plugin con las herramientas locales:

```bash
# Validar manifiesto, permisos, límites de tamaño y sintaxis
npm run plugin:validate -- ruta/a/mi-plugin

# Empaquetar a un archivo .cplug listo para distribuir
npm run plugin:pack -- ruta/a/mi-plugin dist-plugins/mi-plugin.cplug
```

### Checklist para Enviar un Plugin Comunitario

- [ ] `id` único en kebab-case (entre 2 y 49 caracteres, ej. `mi-filtro-creativo`).
- [ ] `version` en formato SemVer (`1.0.0`) y `apiVersion: 2`.
- [ ] Solicitar únicamente los permisos mínimos necesarios (`pixels:read`, `pixels:write`, `layers:read`, `layers:write`, `network`).
- [ ] Sin código ofuscado o minificado imposible de auditar, y peso total `<= 5 MB` (`index.js <= 1 MB`).
- [ ] Licencia open-source compatible (Apache-2.0, MIT, BSD-3-Clause) declarada en el `README.md` del plugin.

---

## 4. Envío de Cambios (Pull Requests)

1. Crea una rama descriptiva (`feat/mi-herramienta`, `fix/render-mascara`, `plugin/mi-extension`).
2. Mantén los commits claros y enfocados en un solo objetivo.
3. Completa la plantilla de Pull Request verificando todas las pruebas locales.
