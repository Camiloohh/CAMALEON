# CAMALEON · Plan para que una IA use el editor

**Objetivo** — Una persona debe poder abrir el proyecto, entender cómo se construyó, modificar cada elemento y repetir las operaciones con las herramientas del editor. La IA debe poder explicar qué hizo, sobre qué capa y cómo lo verificó.

**Estado actual** — Fases 1 a 3 implementadas. Quedan por desarrollar los gestos del lienzo, las operaciones avanzadas, el historial reproducible y la conexión MCP. Este documento es la lista de trabajo. Al cerrar una fase, registrar el cambio, las pruebas y lo que queda pendiente.

## Regla de trabajo

1. Identificar el resultado esperado y descomponerlo en acciones que una persona pueda repetir.
2. Consultar el catálogo de la versión instalada y el manifiesto de la sesión. Una guía describe una herramienta disponible en la interfaz. Solo un comando registrado se puede llamar con `execute`.
3. Leer el documento, la pestaña, la selección, el destino de edición y las restricciones. Detenerse ante un destino ambiguo.
4. Usar los mismos controladores, validaciones, previsualizaciones e historial que la interfaz. Si falta una herramienta, implementarla para todos, documentarla y probarla antes de continuar.
5. Conservar el original. Separar texto, contornos, máscaras, ajustes, filtros y texturas cuando cumplan funciones distintas. Mantener los vínculos útiles y permitir desvincularlos.
6. Comprobar el resultado de cada paso. Si falla, corregir la causa o deshacer solo el paso propio. Evitar repetir una acción cuyo resultado aún se desconoce.
7. Guardar desde CAMALEON, reabrir en otra pestaña y exportar desde el documento reabierto. Probar la edición en una copia.

Queda fuera del flujo de producción escribir el manifiesto del proyecto a mano, inyectar píxeles en el motor, combinar efectos para ocultar herramientas ausentes o presentar una captura como exportación. Se permiten archivos sintéticos para pruebas automatizadas claramente identificadas.

## Fase 1 · Inventario y documentación obligatoria

- [x] Reutilizar `CommandRegistry` y el puente del editor. Mantener los ocho comandos anteriores y añadir la consulta de solo lectura `catalog.get`.
- [x] Documentar las 29 herramientas de lienzo de `ToolType`, las 6 formas, los 29 filtros profesionales, los 13 tipos de ajuste y relleno y la creación de estela por capas. El relleno de degradado heredado se identifica por separado.
- [x] Generar el [manual](ia/Catalogo.md) y el [catálogo JSON](../public/ai/catalog.json) a partir de las mismas fuentes que consulta el editor.
- [x] Comprobar tipos, identificadores, campos obligatorios, filtros omitidos, versiones generadas y notas de cambio.
- [x] Probar la consulta, la separación entre guía y comando, y la apertura de Exportar en una compilación del editor.

**Cierre** — La primera versión reúne 78 fichas de interfaz y 9 comandos. Estas cifras son una línea base, no una medida del porcentaje automatizado. El catálogo vivo es la referencia. Aún falta inventariar las acciones secundarias de menús, paneles, gestos y complementos en las fases siguientes.

### Consulta desde una sesión abierta

Con un documento de ejemplo activo, en la consola del editor:

```js
const api = window.__CAMALEON_COMMANDS__
const catalogo = await api.execute('catalog.get')
const disponibles = api.getManifest()
console.table(catalogo.ui.filter(ficha => ficha.id.startsWith('text.')))
console.table(disponibles.map(({name, description}) => ({name, description})))
const documento = await api.execute('doc.getInfo')
console.log(documento.id, documento.width, documento.height, documento.layerCount)
```

Para el puente de mensajes existente usar `execute-command` con `commandId` igual a `catalog.get`. La consulta devuelve `schemaVersion`, `locale`, `commands` y `ui`. Los valores iniciales de filtros y ajustes ayudan a entender sus controles. No constituyen parámetros para ejecutar una guía. Por ejemplo, `app.openExport` abre un diálogo y todavía faltan la elección del formato y la confirmación de la descarga.

## Contrato de documentación

| Cambio | Acción obligatoria |
| --- | --- |
| Nueva herramienta o variante | Actualizar el tipo, la interfaz y la ficha en `src/core/editorCatalog.ts`. Añadir al menos una prueba que compruebe el resultado. |
| Filtro o ajuste | Revisar registro, categoría, disponibilidad, valores iniciales y ruta. Anotar unidades, límites y dependencias si afectan al uso. |
| Comando nuevo | Definir ID estable, categoría, efecto, requisitos, descripción, esquema, ejemplo válido y comprobación. Conectar el controlador de la interfaz en `src/App.tsx`. |
| Cambio visible o corrección | Actualizar la instrucción que debe seguir el agente, sus restricciones o el resultado esperado. Conservar el ID si sigue siendo compatible. |
| Retirada | Eliminar la ficha antigua. Indicar ID retirado, sustitución y migración en la nota. Para una retirada sin sustituto usar una nota interna de retirada con el motivo. |
| Refactor, infraestructura o prueba sin cambio visible | Registrar qué se modificó y cómo se verificó. No inventar una capacidad nueva. |

**Flujo de contribución**

1. Editar la fuente y ejecutar `npm run ai:generate`. Revisar los cambios en `src/core/uiBindings.ts`, `docs/ia/Catalogo.md` y `public/ai/catalog.json`.
2. Añadir una nota JSON con nombre único en `docs/ia/cambios/`. Consultar el [primer ejemplo](ia/cambios/001-catalogo.json). La ruta de cada archivo se expresa desde la raíz del repositorio.
3. Ejecutar `npm run ai:check`, `npm run typecheck`, `npm test` y `npm run build`. Tras hacer el commit, ejecutar `npm run ai:check -- --base <SHA-base>` para revisar el intervalo completo hasta HEAD.
4. Revisar que el agente pueda seguir las instrucciones y que los ejemplos funcionen. Actualizar esta lista de trabajo si cambia el alcance.

Ejemplo para un cambio futuro que modifica la ficha de texto:

```json
{
  "kind": "feature",
  "files": ["src/core/editorCatalog.ts", "src/components/toolOptions/TextOptions.tsx"],
  "capabilities": ["tool.text"],
  "change": "Se documenta cómo elegir el sentido del texto sobre un trazado.",
  "verification": "Invertir la dirección, guardar, reabrir y comprobar el sentido."
}
```

Las notas `feature` deben identificar fichas existentes y al menos una modificada respecto a la base. Cada ficha nueva o modificada debe quedar cubierta. Las notas `internal` pueden tener `capabilities` vacío. Para cambios exclusivamente documentales en Markdown o bajo `docs/` no se exige otra nota. El JSON generado se verifica por contenido.

**Alcance del control** — Las pruebas y la compilación detectan archivos generados desactualizados. La comparación de Git exige notas nuevas para los archivos de implementación, pruebas, recursos y configuración, incluso si se eliminan. La revisión humana debe detectar una clasificación interna incorrecta o instrucciones que no describan bien el comportamiento. Para bloquear fusiones, configurar en GitHub el trabajo de verificación de CI como obligatorio y restringir los envíos directos. Una comprobación posterior al envío solo informa del fallo.

## Fase 2 · Inspector de solo lectura

- [x] Inventariar menús, paneles, modales, atajos configurables, gestos y acciones contextuales. Asignar a cada acción un ID, estado de cobertura y prueba.
- [x] Consultar pestaña, ID y revisión del documento, motor de renderizado, dimensiones, unidades, color y herramienta activa.
- [x] Leer árbol de capas con orden, grupos, bloqueos, visibilidad, máscaras, destino activo, vínculos, filtros y ajustes. Distinguir selección de capas y selección de píxeles.
- [x] Exponer el estado de los diálogos, operaciones pendientes y motivos de deshabilitación. Ofrecer miniaturas bajo demanda y limitar los datos a la sesión autorizada.

**Cierre** — Identificar en Órbita las once capas, las tres estelas, el texto y el contorno vinculado sin modificar documento, historial ni pestaña. Distinguir un lienzo sin selección de otro con una máscara activa.

### Cómo inspeccionar antes de actuar

Desde la ventana local del editor, abrir el documento, esperar a que termine la carga y consultar la sesión. Este ejemplo sigue los vínculos por ID aunque se hayan renombrado las capas.

```js
const editor = window.__CAMALEON_COMMANDS__
const state = await editor.execute('doc.inspect')
if (!state.available) throw Error(state.reason)
const byId = new Map(state.layers.map(l => [l.id, l]))
for (const layer of state.layers) {
  for (const obj of layer.objects.filter(o => o.type === 'text')) {
    console.log(layer.name, obj.dependentLayerIds.map(id => byId.get(id).name))
  }
}
const preview = await editor.execute('doc.thumbnail', { layerId: state.target.activeLayerId })
const targetPreview = await editor.execute('doc.thumbnail')
const inventory = await editor.execute('ui.inventory')
console.table(inventory.filter(row => row.id.startsWith('shortcut.')))
```

| Lectura | Interpretación y decisión |
| --- | --- |
| `tabId`, `document.id`, `revision`, `history` | Comparar pestaña, documento y versión de mutación del historial. La selección y el destino pueden cambiar sin crear un paso. Volver a leerlos antes de editar. |
| `document`, `renderer`, `tool` | Las dimensiones son píxeles. `unit` es la unidad de trabajo. Revisar DPI, modo, perfil, profundidad, motor y limitaciones. |
| `rootIds`, `layers`, `childIds` | Recorrer raíces e hijos de arriba abajo. Distinguir bloqueos y visibilidad propios y heredados. Comprobar recorte, máscaras, estilos, filtros y ajustes. Los parámetros son resúmenes, no permiten reconstruir el archivo. |
| `textSourceId`, `sourceId`, `mapSourceId` | El primero apunta al objeto de texto. El segundo identifica instancias compartidas y el tercero la capa fuente de un mapa técnico. El vínculo de texto mantiene independientes los filtros de cada copia. |
| `target`, `pixelSelection` | Leer las capas seleccionadas, la activa, objeto, filtro y destino efectivo (`layer`, `mask` o `filter-mask`). Una máscara activa permite que `pixelSelection.active` sea falso. |
| `modal`, `pending`, `blocked` | Resolver el diálogo o esperar importación, guardado, IA o transformación. Las restricciones cubren historial, transformación, combinación, copiar, cortar, selección, filtro de píxeles y soporte de máscaras y ajustes. Un valor nulo solo indica que esa comprobación no detectó un impedimento. |

**Privacidad y límites.** Las tres lecturas se ofrecen en la ventana del editor. El puente ignora sus solicitudes por mensaje desde otras ventanas. El inspector omite el documento en Inicio y durante transiciones. Nunca enviar a servicios externos los nombres, textos ni miniaturas sin autorización. Se excluyen las superficies internas, archivos, perfiles binarios e instantáneas. La miniatura es un PNG de origen de hasta 128 px sin composición final. Sin ID se respeta la máscara activa. Con ID se lee la capa indicada de la pestaña activa. Si falta una fuente compatible se recibe `reason` y `dataUrl: null`.

### Qué cubre el inventario

La fase 2 registra 576 entradas. Son rutas a funciones y guías, varias pueden llevar a la misma operación. Incluye 81 de menú, 275 de paneles y barras, 41 contextuales, 35 diálogos, 49 atajos configurables, 17 gestos y 78 guías. Cada entrada expone ID, acción, cobertura, comando asociado y prueba de contrato. Solo se pasa a `execute` el valor de `command` si está registrado. `ui-only` exige usar la interfaz. Las pruebas de contrato revisan identificación y correspondencia. La paridad funcional de cada variante y los complementos dinámicos se completarán en fases posteriores.

**Mantenimiento obligatorio.** Al crear un panel o menú, incluir su contrato en `scripts/ui-bindings.ts`. El generador lee las propiedades de acción y la unión de diálogos con Babel durante el desarrollo. Registrar gestos y asociaciones en `src/core/uiInventory.ts`, actualizar las fichas y añadir la prueba de comportamiento. Regenerar también `src/core/uiBindings.ts`. La comprobación falla si la salida quedó desactualizada. Incluir las rutas en una nota nueva.

**Verificación.** En Órbita se encontraron once capas. El objeto de BLUR EFFECT TEXT alimenta Contorno y las estelas inicio, media y fondo. Las estelas conservan respectivamente uno, dos y dos filtros. La segunda lectura tras pedir la miniatura coincidió con la primera, incluido el historial limpio en el paso inicial. El archivo privado queda fuera del repositorio. [Pruebas sintéticas](../src/core/documentInspector.test.ts) comprueban grupos, vínculos, máscaras, restricciones y aislamiento. [Prueba de navegador](../tests/e2e/inspector.spec.ts) comprueba Inicio, destino, miniaturas, historial y selección de píxeles.

## Fase 3 · Comandos compartidos e historial

- [x] Conectar cada acción de esta fase a un controlador compartido. Declarar entradas, unidades, rangos, valores iniciales, efectos secundarios, resultado y errores recuperables.
- [x] Verificar documento, revisión y destino inmediatamente antes de actuar. Rechazar parámetros desconocidos y referencias obsoletas.
- [x] Distinguir solicitado, pendiente, confirmado, cancelado y fallido. Prevenir duplicados al reintentar. Registrar origen, parámetros, resultado y duración sin incluir contenido privado.
- [x] Implementar primero seleccionar capa, duplicar, renombrar, cambiar opacidad y visibilidad, agrupar, deshacer y rehacer.

**Cierre** — Repetir la misma secuencia con ratón y comandos. Comparar capas, historial y píxeles. Un error de destino no debe dejar cambios parciales.

### Contrato de edición

La fase 3 cubre ocho acciones. La ventana local expone ahora 20 comandos y 78 guías. El inventario contiene 578 entradas al separar el doble clic en el nombre y el control de opacidad de la actualización general de capa. Las fases 4 y 5 ampliarán los controladores compartidos al lienzo y a los efectos.

1. Consultar `doc.inspect`. Si `available` es falso, hay un diálogo o el editor está ocupado, resolverlo antes de continuar. Comprobar también la pestaña, el documento y la selección esperados por la tarea.
2. Enviar `context` exactamente como se recibió y un `requestId` UUID nuevo para cada intención. El contexto es opaco. Cambia con la pestaña, el documento, la revisión, las capas, la selección, el destino o el objeto y filtro seleccionados. Una lectura reciente no sustituye la comprobación humana del destino.
3. Esperar el resultado. Solo `status === 'confirmed'` acredita la operación. Verificar la revisión, las capas y el destino resultantes antes de preparar la orden siguiente. Un mensaje aceptado por el puente solo confirma la entrega.
4. Si se pierde la respuesta, recuperar el estado con `operations.list` o repetir la misma orden con los mismos parámetros, contexto y UUID. Si cambió la intención, volver a inspeccionar y generar otro UUID.

**Migración.** Desde esta fase `history.undo` y `history.redo` también requieren contexto y UUID. Las llamadas anteriores sin parámetros se rechazan. Los botones y atajos siguen usando sus controladores habituales. Los ejemplos del [catálogo](ia/Catalogo.md) muestran la estructura de cada solicitud. Sustituir los valores de ejemplo por los de la sesión.

| Comando | Equivalente y alcance | Historial |
| --- | --- | --- |
| `layer.select` | Clic en `layerId`. El modo predeterminado `replace` selecciona una capa. `toggle` equivale a Ctrl + clic y conserva al menos una. Vuelve al contenido de capa. | Sin paso |
| `layer.duplicate` | Capa → Duplicar capa o capas. Usa la selección de capas y activa las copias. La selección de píxeles se trata por separado. | Un paso |
| `layer.rename` | Doble clic en el nombre. Usa `name` sin espacios exteriores en la capa activa. | Un paso |
| `layer.opacity` | Confirmar `percent` entre 0 y 100 en Capas. El inspector devuelve una fracción de 0 a 1. | Un paso |
| `layer.visibility` | Ojo de la capa activa. Fija `visible` en verdadero o falso. La visibilidad heredada depende del grupo. | Un paso si cambia |
| `layer.group` | Capa → Agrupar capas. Crea una carpeta raíz y activa el grupo. Revisar los recortes tras el cambio de padre. | Un paso |
| `history.undo`, `history.redo` | Edición → Deshacer o Rehacer. Comprueban el paso disponible antes de restaurarlo. | Mueven el índice y aumentan la revisión |

### Ejemplo reproducible

En la demo básica, con el editor libre, seleccionar el rectángulo, duplicarlo y modificar solo la copia. Ejecutar una vez. El ejemplo se detiene si cambia la pestaña o la selección prevista.

```js
const api3 = window.__CAMALEON_COMMANDS__
const read3 = () => api3.execute('doc.inspect')
const start3 = await read3()
if (!start3.available || !start3.layers.some(l => l.id === 'layer_rect')) throw Error('Abrir la demo básica')
async function apply3(state, command, params = {}) {
  if (!state.available || state.tabId !== start3.tabId || state.document.id !== start3.document.id ||
      state.modal !== 'none' || state.pending.length) throw Error('Revisar la sesión')
  const request = { ...params, context: state.context, requestId: crypto.randomUUID() }
  const result = await api3.execute(command, request)
  if (result.status !== 'confirmed') throw Error(result.code ?? result.status)
  const next = await read3()
  if (!next.available || next.revision !== result.revision) throw Error('Revisar el historial')
  return next
}
let s3 = await apply3(start3, 'layer.select', { layerId: 'layer_rect' })
if (s3.target.activeLayerId !== 'layer_rect' || s3.target.selectedLayerIds.length !== 1) throw Error('Revisar selección')
s3 = await apply3(s3, 'layer.duplicate')
const copy3 = s3.target.activeLayerId
if (start3.layers.some(l => l.id === copy3)) throw Error('Verificar la copia')
s3 = await apply3(s3, 'layer.rename', { name: 'Reflejo' })
if (s3.target.activeLayerId !== copy3) throw Error('Cambió el destino')
s3 = await apply3(s3, 'layer.opacity', { percent: 42 })
console.log(s3.layers.find(l => l.id === copy3))
```

### Estados, privacidad y recuperación

`operations.list` devuelve hasta 384 eventos locales de edición de la sesión. Cada evento incluye origen, comando, UUID, estado, parámetros seguros (modo, porcentaje o visibilidad), duración en milisegundos, revisión y código cuando corresponde. Se omiten nombres, textos, IDs de capa e imágenes. Este registro es independiente del historial del proyecto. La caché privada de reintentos compara los argumentos de hasta 128 solicitudes en memoria. No se guarda en el archivo ni sobrevive a una recarga. Fuera de esa ventana, inspeccionar el resultado antes de decidir si hace falta otra operación.

Se registra `requested` al recibir una solicitud válida y `pending` mientras espera. Para cancelar antes de entrar al controlador, invocar `operations.cancel` con el mismo `requestId`. Si devuelve `cancelled: false`, comprobar el estado. Los estados finales son `confirmed`, `cancelled` y `failed`. Una segunda orden concurrente distinta recibe `BUSY`. La cancelación no revierte una operación confirmada.

| Señal | Qué hacer |
| --- | --- |
| Parámetro ausente, desconocido, tipo o rango incorrecto, UUID inválido | Corregir el esquema. El rechazo ocurre antes de ejecutar el controlador. |
| `STALE_CONTEXT`, `MISSING_LAYER`, `WRONG_TARGET` | Inspeccionar otra vez y confirmar el destino. Al editar una máscara, seleccionar explícitamente el contenido antes de actuar sobre la capa. |
| `BUSY`, `LOCKED` | Terminar el gesto, campo, diálogo u operación en curso. Revisar bloqueos y grupos sin desbloquearlos automáticamente. |
| `EMPTY_NAME`, `NO_UNDO`, `NO_REDO` | Corregir el nombre o revisar los pasos disponibles. |
| `REQUEST_CONFLICT` | El UUID ya identifica otra solicitud. Recuperar su resultado antes de crear una nueva. |
| `UNCHANGED` | La visibilidad solicitada ya estaba aplicada. No aumenta la revisión. |
| `VERIFY_STATE` | No se pudo confirmar la poscondición. Inspeccionar el documento y el historial. No reintentar a ciegas ni deshacer cambios ajenos. |

**Pruebas de cierre.** La [prueba de navegador](../tests/e2e/editCommands.spec.ts) compara dos sesiones de la demo. Ejecuta los ocho comandos y sus equivalentes en pantalla, compara la estructura y el índice tras cada paso, los nombres del historial y la captura final del lienzo. [Las pruebas de sesión](../src/core/editSession.test.ts) cubren concurrencia, cancelación, reintentos y cambios de destino. En una copia privada de Órbita se modificaron nombre y opacidad de la estela media, se deshizo y rehízo el último cambio y se comprobaron los dos filtros y los cuatro vínculos. Al cambiar de pestaña se rechazó una duplicación con el contexto anterior sin alterar el proyecto.

## Fase 4 · Herramientas del lienzo

- [ ] Unificar coordenadas de documento, zoom, rotación, presión, modificadores y gestos de inicio, movimiento, fin y cancelación.
- [ ] Cubrir movimiento, transformación, navegación, recorte, selección, pluma, formas, texto, degradados, pintura y retoque.
- [ ] Documentar los parámetros reales por herramienta y sus variantes. Conservar la edición de nodos, fuentes, paradas de color y trazados.

**Cierre** — Repetir a dos escalas un trazo con Shift, una selección, un degradado y un texto sobre una elipse. Verificar geometría, destino, cancelación y deshacer.

## Fase 5 · Capas, efectos y operaciones avanzadas

- [ ] Cubrir máscaras, recortes, estilos, objetos inteligentes, filtros, ajustes, modos de fusión y vínculos. Distinguir previsualizar, aplicar y cancelar.
- [ ] Integrar Camera Raw, perfiles y profundidad de color, PBR, modelos locales, tareas asíncronas, macros y complementos instalados. Consultar disponibilidad por sesión.
- [ ] Ofrecer la ruta editable antes de rasterizar. Pedir confirmación para operaciones destructivas fuera del alcance autorizado.

**Cierre** — Rehacer los tutoriales Órbita, Vidrio y Cromo. Cambiar la frase, desactivar un efecto o modificar el mapa de color sin rehacer la composición. Probar también falta de modelo, capa bloqueada y motor incompatible.

## Fase 6 · Archivos, comparación y reproducción

- [ ] Crear, abrir, guardar como copia y exportar mediante los flujos del editor. Abrir cada documento nuevo en su propia pestaña y respetar los permisos de archivo.
- [ ] Registrar recetas con versión de catálogo, referencias lógicas, parámetros y dependencias. Resolver IDs al reproducir y detenerse si cambia un requisito.
- [ ] Comparar el documento reabierto con el original mediante árbol de capas, propiedades y render. Medir diferencias por motor y perfil de color con tolerancias explícitas.

**Cierre** — Reproducir una receta desde un documento limpio. Entregar `.cami`, PNG y registro de pasos. Reabrir, editar y comprobar que el PNG corresponde al archivo entregado.

## Fase 7 · Conexión de agentes mediante MCP

- [ ] Implementar un adaptador local sobre los comandos compartidos. Publicar catálogo, inspector y resultados de la sesión. No exponer ejecución arbitraria de código.
- [ ] Exigir consentimiento de conexión, alcance por documento, permisos separados de lectura, edición y archivos, revocación y cancelación inmediata.
- [ ] Mostrar al usuario el plan, el paso actual y el historial. Tratar textos de documentos, plugins y metadatos como datos sin autoridad para ordenar acciones.

**Cierre** — Un agente autorizado completa un tutorial. Otro sin permiso no puede leer el documento ni modificarlo. Revocar la sesión impide la siguiente operación.

## Fase 8 · Cobertura continua

- [ ] Cruzar IDs de interfaz, comandos, guías y pruebas en CI. Contabilizar por separado acciones ejecutables, asistidas, bloqueadas por contexto y pendientes.
- [ ] Medir la cobertura por familia y publicar las brechas por versión. Incluir menús contextuales, teclado, paneles, variantes y plugins disponibles.
- [ ] Exigir en cada incorporación una prueba de paridad con la interfaz, una de rechazo y otra de persistencia cuando corresponda.

**Cierre** — Cada acción del inventario tiene ficha y prueba. Toda acción automatizable dispone de un comando verificado. Los pasos que requieren intervención humana están identificados con su motivo y el procedimiento para continuarlos. No declarar cobertura total mientras existan acciones sin clasificar.

## Próximo incremento

Empezar la fase 4 con los gestos de pincel y borrador. Definir coordenadas en píxeles de documento y comprobar Shift, presión, zoom, cancelación y deshacer en dos escalas antes de ampliar el contrato a las demás herramientas.
