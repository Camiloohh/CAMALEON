# Catálogo de CAMALEON para agentes

Generado con `npm run ai:generate`. Edita las fuentes indicadas en el [plan](../Plan-IA-CAMALEON.md).
Consulta [el JSON](../../public/ai/catalog.json) para ver parámetros y valores iniciales. El manifiesto de la sesión determina qué comandos están registrados.

## Comandos del editor

### Exportar · `app.openExport`

Solicita el diálogo de exportación. La descarga requiere confirmación.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente.

**Control** — Esperar el diálogo antes de elegir formato.

### Camera Raw · `app.openCameraRaw`

Abre el revelado de la capa activa.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Elegir una capa compatible.

**Control** — Detenerse si opened es false. Revisar la vista previa.

### Macros y lotes · `app.openMacros`

Abre el panel de macros sin ejecutar un lote.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente.

**Control** — Comprobar el diálogo macros-batch.

### Vista 3D PBR · `app.openPbr3dPreview`

Solicita una vista previa de materiales en 3D.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente.

**Control** — Comprobar el diálogo pbr-3d-preview.

### Configuración · `app.openSettings`

Abre las preferencias del editor.

**Requisito** — Sin otro diálogo abierto

**Control** — Comprobar el diálogo settings.

### Información del documento · `doc.getInfo`

Lee identificador, nombre, tamaño, DPI y recuentos del documento activo.

**Requisito** — Documento abierto

**Control** — Comparar id, width, height y layerCount con el documento esperado.

### Seleccionar capa · `layer.select`

Capas → clic. Reemplaza la selección o alterna con Ctrl. Activa el contenido de capa sin añadir historial.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.
- `layerId` (string, obligatorio) — ID existente en layers de la pestaña activa.
- `mode` (string, opcional) — replace selecciona solo esta capa. toggle equivale a Ctrl + clic.

```json
{"commandId":"layer.select","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>","layerId":"layer_star"}}
```

**Control** — Leer target.selectedLayerIds, activeLayerId y edit.

### Duplicar capas · `layer.duplicate`

Capa → Duplicar capa. Duplica las capas seleccionadas, incluso con selección de píxeles.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.

```json
{"commandId":"layer.duplicate","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>"}}
```

**Control** — Comprobar nuevos IDs seleccionados y un paso en el historial.

### Renombrar capa · `layer.rename`

Capas → doble clic en el nombre de la capa activa. Recorta espacios exteriores.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.
- `name` (string, obligatorio) — Nombre no vacío.

```json
{"commandId":"layer.rename","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>","name":"Contorno"}}
```

**Control** — Comprobar el nombre y la revisión.

### Cambiar opacidad · `layer.opacity`

Capas → Opacidad. Confirma el porcentaje en la capa activa.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.
- `percent` (number, obligatorio) — Porcentaje de opacidad de 0 a 100.

```json
{"commandId":"layer.opacity","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>","percent":65}}
```

**Control** — Comparar opacity con percent dividido por 100.

### Fijar visibilidad · `layer.visibility`

Capas → ojo de la capa activa. Si ya coincide, conserva el historial.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.
- `visible` (boolean, obligatorio) — Visibilidad propia deseada.

```json
{"commandId":"layer.visibility","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>","visible":false}}
```

**Control** — Consultar visible y effectiveVisible.

### Agrupar capas · `layer.group`

Capa → Agrupar capas. Requiere capa activa desbloqueada. Crea una carpeta raíz con la selección.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.

```json
{"commandId":"layer.group","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>"}}
```

**Control** — Verificar childIds de la nueva carpeta y los recortes.

### Deshacer · `history.undo`

Edición → Deshacer. Requiere paso anterior.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.

```json
{"commandId":"history.undo","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>"}}
```

**Control** — Comprobar índice anterior y nueva revisión.

### Rehacer · `history.redo`

Edición → Rehacer. Requiere paso posterior.

**Requisito** — Documento abierto sin diálogo ni transformación pendiente. Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.
- `context` (string, obligatorio) — context de doc.inspect para esta pestaña, revisión y destino.

```json
{"commandId":"history.redo","params":{"requestId":"00000000-0000-4000-8000-000000000001","context":"<doc.inspect.context>"}}
```

**Control** — Comprobar índice posterior y nueva revisión.

### Consultar operaciones · `operations.list`

Lee los últimos 384 eventos de automatización de edición de la sesión sin nombres ni contenido.

**Requisito** — Ventana local del editor.

**Control** — Filtrar por requestId y comprobar el último estado.

### Cancelar operación pendiente · `operations.cancel`

Cancela antes de iniciar el controlador. Devuelve cancelled falso si ya empezó o no existe.

**Requisito** — Solicitud pendiente en la ventana local.

- `requestId` (string, obligatorio) — UUID único de la operación. Repetir exactamente para consultar el mismo resultado.

```json
{"commandId":"operations.cancel","params":{"requestId":"00000000-0000-4000-8000-000000000001"}}
```

**Control** — Consultar el estado final mediante operations.list.

### Inspeccionar sesión · `doc.inspect`

Obtener context para editar y consultar documento activo, revisión, árbol de capas y vínculos, selección, destino, historial, motor, diálogo y restricciones. Durante Inicio o carga solo devuelve estado.

**Requisito** — Ventana local de CAMALEON. Sin parámetros.

**Control** — Comparar tabId, document.id, revision y destino antes de intervenir. Revisar blocked, pending y modal.

### Miniatura de origen · `doc.thumbnail`

Leer una miniatura PNG de hasta 128 px de la fuente sin componer los efectos. Devuelve reason si falta la fuente.

**Requisito** — Documento activo estable en la ventana local.

- `layerId` (string, opcional) — ID de capa de esta pestaña. Omitir para usar el destino activo, incluida su máscara.

```json
{"commandId":"doc.thumbnail","params":{}}
```

**Control** — Comprobar layerId, kind y dataUrl. Nunca usar como exportación.

### Inventario de interfaz · `ui.inventory`

Listar acciones, gestos, atajos y diálogos con prueba de contrato. Para editar, comprobar context y los parámetros del comando asociado.

**Requisito** — Ventana local de CAMALEON. Sin parámetros.

**Control** — Usar solo command registrado para ejecutar. ui-only requiere intervención en pantalla.

### Consultar catálogo · `catalog.get`

Devuelve las guías de interfaz y los comandos documentados de esta versión.

**Requisito** — Puente de comandos activo

**Control** — Comprobar schemaVersion y consultar getManifest antes de actuar.

## Guías de interfaz

Estos identificadores sirven para consultar instrucciones. No los pases a execute.

### Mover y seleccionar · `tool.select`

Barra de herramientas · Documento abierto

Seleccionar el objeto y arrastrar. Shift limita el movimiento a un eje.

**Control** — Revisar posición y capas seleccionadas.

### Selección directa · `tool.direct-select`

Barra de herramientas · Trazado vectorial editable

Elegir un nodo y moverlo o ajustar sus tiradores.

**Control** — Comprobar la curva del segmento.

### Marco rectangular · `tool.marquee-rect`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Arrastrar entre esquinas opuestas.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Marco elíptico · `tool.marquee-ellipse`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Arrastrar la caja que contiene la elipse.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Varita mágica · `tool.magic-wand`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Ajustar tolerancia y contigüidad. Pulsar el color de muestra.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Pincel de selección · `tool.select-brush`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Elegir tamaño y dureza. Pintar la zona de interés.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Lazo · `tool.lasso`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Dibujar el borde a mano alzada y soltar.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Lazo poligonal · `tool.poly-lasso`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Marcar vértices y cerrar el polígono.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Lazo magnético · `tool.magnetic-lasso`

Barra de herramientas · Documento abierto. Revisar el modo de combinación y el desvanecimiento.

Ajustar contraste y ancho. Recorrer el borde y cerrar.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Selección inteligente · `tool.ai-select`

Barra de herramientas · Imagen y modelo disponible

Indicar el sujeto y esperar el resultado del modelo.

**Control** — Comprobar el contorno de la selección antes de modificar píxeles.

### Pincel · `tool.brush`

Barra de herramientas · Destino pintable y desbloqueado. Comprobar máscara y selección activas.

Elegir color y tamaño. Arrastrar o usar Shift y clic desde un punto previo.

**Control** — Verificar trazo, opacidad y capa afectada.

### Borrador · `tool.eraser`

Barra de herramientas · Destino pintable y desbloqueado. Comprobar máscara y selección activas.

Proteger el original. Arrastrar o conectar puntos con Shift y clic.

**Control** — Revisar transparencia o máscara resultante.

### Tampón de clonar · `tool.clone-stamp`

Barra de herramientas · Destino pintable y desbloqueado. Comprobar máscara y selección activas.

Definir origen con Alt y clic. Pintar en destino.

**Control** — Comprobar alineación de la muestra.

### Pincel corrector · `tool.healing-brush`

Barra de herramientas · Destino pintable y desbloqueado. Comprobar máscara y selección activas.

Seleccionar la muestra y pintar la imperfección.

**Control** — Revisar la integración de textura y tono.

### Bote de pintura · `tool.fill`

Barra de herramientas · Destino pintable y desbloqueado. Comprobar máscara y selección activas.

Elegir color y pulsar en la región de destino.

**Control** — Comprobar los límites del relleno.

### Degradado · `tool.gradient`

Barra de herramientas · Documento abierto

Elegir destino, tipo y paradas. Arrastrar del inicio al final.

**Control** — Comprobar destino, dirección y transparencia.

### Cuentagotas · `tool.eyedropper`

Barra de herramientas · Documento abierto

Pulsar el píxel que se quiere muestrear.

**Control** — Leer el color frontal.

### Pluma · `tool.pen`

Barra de herramientas · Documento abierto

Marcar anclas y arrastrar para definir tangentes.

**Control** — Verificar nodos y cierre del trazado.

### Pluma de forma libre · `tool.pen-freeform`

Barra de herramientas · Documento abierto

Dibujar el recorrido y soltar.

**Control** — Revisar los nodos generados.

### Pluma de curvatura · `tool.pen-curvature`

Barra de herramientas · Documento abierto

Marcar puntos sucesivos de la curva.

**Control** — Revisar la interpolación.

### Añadir punto de ancla · `tool.pen-add-point`

Barra de herramientas · Trazado vectorial editable

Pulsar un segmento.

**Control** — Verificar un nodo adicional.

### Eliminar punto de ancla · `tool.pen-delete-point`

Barra de herramientas · Trazado vectorial editable

Pulsar el ancla que se quiere retirar.

**Control** — Verificar la continuidad restante.

### Convertir punto de ancla · `tool.pen-convert-point`

Barra de herramientas · Trazado vectorial editable

Modificar la tangencia del nodo elegido.

**Control** — Revisar los tiradores.

### Formas · `tool.shape`

Barra de herramientas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Texto · `tool.text`

Barra de herramientas · Documento abierto

Pulsar para texto libre, arrastrar para caja o pulsar el borde de una forma para seguirlo.

**Control** — Editar una letra y comprobar que se conserva el trazado.

### Recortar · `tool.crop`

Barra de herramientas · Documento abierto

Ajustar el marco y confirmar después de revisar los bordes.

**Control** — Comprobar dimensiones del documento.

### Mano · `tool.hand`

Barra de herramientas · Documento abierto

Arrastrar la vista.

**Control** — Verificar el encuadre sin mover las capas.

### Rotar lienzo · `tool.rotate-view`

Barra de herramientas · Documento abierto

Arrastrar para girar la vista.

**Control** — Comprobar el ángulo de vista.

### Zoom · `tool.zoom`

Barra de herramientas · Documento abierto

Pulsar sobre la zona de interés.

**Control** — Leer la escala de visualización.

### Rectángulo · `shape.rect`

Barra de herramientas → Formas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Elipse · `shape.ellipse`

Barra de herramientas → Formas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Triángulo · `shape.triangle`

Barra de herramientas → Formas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Estrella · `shape.star`

Barra de herramientas → Formas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Polígono · `shape.polygon`

Barra de herramientas → Formas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Línea · `shape.line`

Barra de herramientas → Formas · Documento abierto

Elegir una variante y arrastrar en el lienzo.

**Control** — Verificar forma vectorial, relleno y contorno.

### Brillo / Contraste · `adjustment.brightness-contrast`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Ajustar brillo y contraste revisando luces y sombras.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Niveles · `adjustment.levels`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Fijar puntos negro y blanco, gamma y niveles de salida.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Curvas · `adjustment.curves`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Elegir canal y mover puntos de la curva tonal.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Tono / Saturación · `adjustment.hue-saturation`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Elegir rango cromático y ajustar tono, saturación y luminosidad.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Equilibrio de color · `adjustment.color-balance`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Equilibrar los colores del intervalo tonal elegido.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Blanco y negro · `adjustment.black-white`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Ajustar la contribución de cada color al gris.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Filtro de fotografía · `adjustment.photo-filter`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Elegir filtro y densidad de color.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Invertir · `adjustment.invert`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Invertir los valores de los canales.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Mapa de degradado · `adjustment.gradient-map`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Asignar colores por luminosidad mediante paradas. Revisar si se invierte el mapa.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Posterizar · `adjustment.posterize`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Reducir la cantidad de niveles tonales.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Umbral · `adjustment.threshold`

Capa → Nueva capa de ajuste · Documento abierto y soporte para capas de ajuste.

Elegir el corte entre blanco y negro.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Color uniforme · `adjustment.color-fill`

Capas → Nueva capa de ajuste o de relleno · Documento abierto y soporte para capas de ajuste.

Elegir el color de la capa de relleno.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Degradado · `adjustment.gradient-fill`

Degradado · Documento abierto

Para crear un degradado usar la herramienta Degradado. Conservar los rellenos anteriores.

**Control** — Revisar la capa y sus propiedades. Alternar su visibilidad.

### Desenfoque gaussiano · `filter.gaussian-blur`

Filtro → Desenfoque · Capa compatible, desbloqueada y opción habilitada.

Desenfoque separable preciso con control de bordes y transparencia limpia.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Desenfoque de campo · `filter.field-blur`

Filtro → Desenfoque · Capa compatible, desbloqueada y opción habilitada.

Ajusta el desenfoque por puntos.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Desenfoque de movimiento · `filter.motion-blur`

Filtro → Desenfoque · Capa compatible, desbloqueada y opción habilitada.

Simulación de movimiento Lineal, Radial o Zoom con punto focal editable en el lienzo.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Desenfoque Bokeh / Lente · `filter.bokeh-blur`

Filtro → Desenfoque · Capa compatible, desbloqueada y opción habilitada.

Simulación real de diafragma óptico (hexágono, octágono, anamórfico, estrella, corazón) con realce especular y mapa de profundidad.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Tilt-Shift · `filter.tilt-shift`

Filtro → Desenfoque · Capa compatible, desbloqueada y opción habilitada.

Plano focal selectivo lineal o radial con efecto maqueta miniatura, ángulo editable en lienzo y realce cromático.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Enfoque inteligente · `filter.smart-sharpen`

Filtro → Nitidez y ruido · Capa compatible, desbloqueada y opción habilitada.

Realce perceptual controlado con protección de bordes, reducción de halos y guardia contra ruido.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Reducir ruido · `filter.reduce-noise`

Filtro → Nitidez y ruido · Capa compatible, desbloqueada y opción habilitada.

Filtrado bilateral algorítmico con separación independiente de luminancia y crominancia.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Añadir ruido / Grano fotográfico · `filter.add-noise`

Filtro → Nitidez y ruido · Capa compatible, desbloqueada y opción habilitada.

Grano fílmico orgánico, ruido digital ISO y textura escaneada determinista en espacio documento (presets estilizados).

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Resplandor (Bloom) · `filter.bloom`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Halo luminoso multirresolución sobre altas luces respetando la gestión de color.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Semitono (Halftone) · `filter.halftone`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Trama gráfica en coordenadas del documento (puntos, líneas y simulación CMYK).

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Mosaico / Pixelado · `filter.mosaic`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Teselado uniforme estable en coordenadas del documento (cuadrados, rectángulos y hexágonos).

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Aberración cromática · `filter.chromatic-aberration`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Separación óptica y estilizada de canales R/G/B (óptico, lineal, radial o glitch) con bordes limpios.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Lens Flare · `filter.lens-flare`

Filtro → Efectos · Documento abierto

Destellos ópticos 100% procedurales con halos anamórficos, anillos de iris, rayos starburst y dispersión espectral.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Glassmorphism · `filter.glassmorphism`

Filtro → Efectos · Documento abierto

Cristal esmerilado con muestreo real del fondo detrás del elemento, refracción en bordes, reflejo especular y sombra.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Glow / Neon · `filter.neon-glow`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Resplandor neón interior y exterior sobre silueta alfa o luminancia con radio, expansión y mezcla independiente de Bloom.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Viñeta · `filter.vignette`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Viñeta óptica personalizable con centro móvil, redondez, suavidad y modos oscurecer, iluminar o teñir.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Duotono / Tritono · `filter.duotone-tritone`

Filtro → Efectos · Capa compatible, desbloqueada y opción habilitada.

Mapeo tonal artístico de sombras, medios tonos y altas luces en espacio perceptual OKLab o RGB con presets guardables.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Licuar · `filter.liquify`

Filtro → Distorsión · Capa compatible, desbloqueada y opción habilitada.

Deformación interactiva por campo de desplazamiento con reconstrucción y máscara congelada.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Vidrio · `filter.glass`

Filtro → Distorsión · Capa compatible, desbloqueada y opción habilitada.

Desplaza la imagen según una textura de luminosidad.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Glitch RGB · `filter.rgb-glitch`

Filtro → Distorsión · Capa compatible, desbloqueada y opción habilitada.

Corrupción digital discreta con bloques desplazados, desgarro RGB, bandas de interferencia y scanlines.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Prisma / Dispersión · `filter.prism-dispersion`

Filtro → Distorsión · Capa compatible, desbloqueada y opción habilitada.

Refracción geométrica multifaceta en cristal con dispersión espectral arcoíris.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Normal Map · `filter.normal-map`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Genera normales en Tangent Space (OpenGL Y+ / DirectX Y-) desde mapa de altura o luminancia.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Height Map · `filter.height-map`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Mapa de desplazamiento en escala de grises con curvas de altura, microdetalle y precisión de hasta 16 bits.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Roughness Map · `filter.roughness-map`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Estimación artística de rugosidad/brillo basada en varianza superficial y niveles editables.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Ambient Occlusion · `filter.ambient-occlusion`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Oclusión ambiental direccional (HBAO 2D) por trazado de horizontes sobre mapa de altura.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Curvature Map · `filter.curvature-map`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Curvatura diferencial convexa/cóncava desde altura o normales para máscaras de desgaste y suciedad.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Seamless Texture · `filter.seamless-texture`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Textura repetible H/V con separación de frecuencias y preservación de microdetalle sin desenfoque global.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Channel Packing · `filter.channel-packing`

Filtro → Mapas técnicos · Capa compatible, desbloqueada y opción habilitada.

Empaquetado exacto por canales (ORM, RMA, Unity/Unreal) en datos lineales sin alteración sRGB.

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Camera Raw · `filter.camera-raw`

Filtro → Camera Raw · Capa compatible, desbloqueada y opción habilitada.

Revelado fotográfico

**Control** — Revisar la previsualización y confirmar el destino antes de aplicar.

### Crear estela por capas · `text.separateTrail`

Propiedades → Texto sobre trazado · Texto editable sobre trazado, capa desbloqueada.

Pulsar Crear estela por capas. Ajustar los desenfoques inteligentes, la pluma y el semitono por separado.

**Control** — Editar la frase y verificar las tres estelas. Si había trazo, comprobar también Contorno.
