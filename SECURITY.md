# Política de Seguridad

## Modelo de Seguridad de Camaleon Studio

Camaleon Studio ejecuta toda la edición gráfica, el compositor WebGL2, la inferencia IA local y los plugins de terceros completamente en el navegador del usuario, aplicando aislamiento por capas:

1. **Sandbox en Web Worker para plugins (`src/plugins/`)**:
   - Cada plugin se ejecuta en un Worker dedicado sin acceso directo al DOM, `window`, `document`, `localStorage` ni `IndexedDB`.
   - Las mutaciones devueltas se validan estrictamente en tipo, dimensiones y límites antes de aplicarse al estado del editor.
2. **Puerta de Revisión de Permisos**:
   - El usuario debe aprobar explícitamente los permisos declarados (`pixels:read`, `pixels:write`, `layers:read`, `layers:write`, `network`) antes de instalar o activar un plugin.
   - Si el plugin intenta leer o escribir píxeles/capas sin el permiso aprobado, el puente del host rechaza la operación.
3. **Validación de paquetes e instalación remota**:
   - Los archivos `.zip` / `.cplug` rechazan rutas con `..`, rutas absolutas o tamaños superiores a 5 MB (1 MB para el script principal).
   - La instalación por URL solo acepta `https://` hacia dominios públicos (bloqueando direcciones locales, privadas o con credenciales).
4. **Integridad de archivos `.cami`, SVG y modelos IA**:
   - Sanitización estricta de SVG, verificación de manifiestos `.cami` y validación SHA-256 de pesos ONNX descargados.

## Cómo Reportar una Vulnerabilidad

Si detectas una vulnerabilidad en el editor, un bypass de permisos en el SDK de plugins o un fallo en el analizador de archivos:

1. **No publiques los detalles ni exploits en un Issue público.**
2. Abre un reporte privado de seguridad en el repositorio o contacta directamente al equipo mantenedor adjuntando:
   - Descripción clara del impacto y versión afectada.
   - Pasos mínimos reproducibles (o manifiesto/archivo `.cami` de prueba).
   - Mitigación sugerida si la tienes.

Revisaremos el reporte y coordinaremos una corrección antes de publicar el aviso correspondiente.
