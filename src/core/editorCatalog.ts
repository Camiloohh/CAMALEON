import { DEFAULT_KEYBOARD_SHORTCUTS as keys } from '../constants/shortcuts';
import { FILTER_MENU_CATEGORIES, FILTER_REGISTRY } from '../filters/registry';
import { isSpecialEffectLayerFilterType } from '../filters/creativeRegistry';
import { createDefaultAdjustmentData, getAdjustmentTypeName, PIXEL_ADJUSTMENT_TYPES } from '../types/adjustments';
import type { AdjustmentType } from '../types/adjustments';
import type { ShapeType, ToolType } from '../types/editor';
import { CommandRegistry } from './commandRegistry';
import type { CommandCategory, CommandParamSchema } from './commandRegistry';

type Guide = { title: string; requires: string; steps: string; verify: string };
function guide(title: string, requires: string, steps: string, verify: string): Guide {
  return { title, requires, steps, verify };
}
const doc = 'Documento abierto';
const paint = 'Destino pintable y desbloqueado. Comprobar máscara y selección activas.';
const select = 'Documento abierto. Revisar el modo de combinación y el desvanecimiento.';
const path = 'Trazado vectorial editable';
const checkSelection = 'Comprobar el contorno de la selección antes de modificar píxeles.';
const tools = {
  select: guide('Mover y seleccionar', doc, 'Seleccionar el objeto y arrastrar. Shift limita el movimiento a un eje.', 'Revisar posición y capas seleccionadas.'),
  'direct-select': guide('Selección directa', path, 'Elegir un nodo y moverlo o ajustar sus tiradores.', 'Comprobar la curva del segmento.'),
  'marquee-rect': guide('Marco rectangular', select, 'Arrastrar entre esquinas opuestas.', checkSelection),
  'marquee-ellipse': guide('Marco elíptico', select, 'Arrastrar la caja que contiene la elipse.', checkSelection),
  'magic-wand': guide('Varita mágica', select, 'Ajustar tolerancia y contigüidad. Pulsar el color de muestra.', checkSelection),
  'select-brush': guide('Pincel de selección', select, 'Elegir tamaño y dureza. Pintar la zona de interés.', checkSelection),
  lasso: guide('Lazo', select, 'Dibujar el borde a mano alzada y soltar.', checkSelection),
  'poly-lasso': guide('Lazo poligonal', select, 'Marcar vértices y cerrar el polígono.', checkSelection),
  'magnetic-lasso': guide('Lazo magnético', select, 'Ajustar contraste y ancho. Recorrer el borde y cerrar.', checkSelection),
  'ai-select': guide('Selección inteligente', 'Imagen y modelo disponible', 'Indicar el sujeto y esperar el resultado del modelo.', checkSelection),
  brush: guide('Pincel', paint, 'Elegir color y tamaño. Arrastrar o usar Shift y clic desde un punto previo.', 'Verificar trazo, opacidad y capa afectada.'),
  eraser: guide('Borrador', paint, 'Proteger el original. Arrastrar o conectar puntos con Shift y clic.', 'Revisar transparencia o máscara resultante.'),
  'clone-stamp': guide('Tampón de clonar', paint, 'Definir origen con Alt y clic. Pintar en destino.', 'Comprobar alineación de la muestra.'),
  'healing-brush': guide('Pincel corrector', paint, 'Seleccionar la muestra y pintar la imperfección.', 'Revisar la integración de textura y tono.'),
  fill: guide('Bote de pintura', paint, 'Elegir color y pulsar en la región de destino.', 'Comprobar los límites del relleno.'),
  gradient: guide('Degradado', doc, 'Elegir destino, tipo y paradas. Arrastrar del inicio al final.', 'Comprobar destino, dirección y transparencia.'),
  eyedropper: guide('Cuentagotas', doc, 'Pulsar el píxel que se quiere muestrear.', 'Leer el color frontal.'),
  pen: guide('Pluma', doc, 'Marcar anclas y arrastrar para definir tangentes.', 'Verificar nodos y cierre del trazado.'),
  'pen-freeform': guide('Pluma de forma libre', doc, 'Dibujar el recorrido y soltar.', 'Revisar los nodos generados.'),
  'pen-curvature': guide('Pluma de curvatura', doc, 'Marcar puntos sucesivos de la curva.', 'Revisar la interpolación.'),
  'pen-add-point': guide('Añadir punto de ancla', path, 'Pulsar un segmento.', 'Verificar un nodo adicional.'),
  'pen-delete-point': guide('Eliminar punto de ancla', path, 'Pulsar el ancla que se quiere retirar.', 'Verificar la continuidad restante.'),
  'pen-convert-point': guide('Convertir punto de ancla', path, 'Modificar la tangencia del nodo elegido.', 'Revisar los tiradores.'),
  shape: guide('Formas', doc, 'Elegir una variante y arrastrar en el lienzo.', 'Verificar forma vectorial, relleno y contorno.'),
  text: guide('Texto', doc, 'Pulsar para texto libre, arrastrar para caja o pulsar el borde de una forma para seguirlo.', 'Editar una letra y comprobar que se conserva el trazado.'),
  crop: guide('Recortar', doc, 'Ajustar el marco y confirmar después de revisar los bordes.', 'Comprobar dimensiones del documento.'),
  hand: guide('Mano', doc, 'Arrastrar la vista.', 'Verificar el encuadre sin mover las capas.'),
  'rotate-view': guide('Rotar lienzo', doc, 'Arrastrar para girar la vista.', 'Comprobar el ángulo de vista.'),
  zoom: guide('Zoom', doc, 'Pulsar sobre la zona de interés.', 'Leer la escala de visualización.'),
} satisfies Record<ToolType, Guide>;

const shapes = { rect: 'Rectángulo', ellipse: 'Elipse', triangle: 'Triángulo', star: 'Estrella', polygon: 'Polígono', line: 'Línea' } satisfies Record<ShapeType, string>;
const adjustments = {
  'brightness-contrast': 'Ajustar brillo y contraste revisando luces y sombras.',
  levels: 'Fijar puntos negro y blanco, gamma y niveles de salida.',
  curves: 'Elegir canal y mover puntos de la curva tonal.',
  'hue-saturation': 'Elegir rango cromático y ajustar tono, saturación y luminosidad.',
  'color-balance': 'Equilibrar los colores del intervalo tonal elegido.',
  'black-white': 'Ajustar la contribución de cada color al gris.',
  'photo-filter': 'Elegir filtro y densidad de color.',
  invert: 'Invertir los valores de los canales.',
  'gradient-map': 'Asignar colores por luminosidad mediante paradas. Revisar si se invierte el mapa.',
  posterize: 'Reducir la cantidad de niveles tonales.',
  threshold: 'Elegir el corte entre blanco y negro.',
  'color-fill': 'Elegir el color de la capa de relleno.',
  'gradient-fill': 'Para crear un degradado usar la herramienta Degradado. Conservar los rellenos anteriores.',
} satisfies Record<AdjustmentType, string>;

type Spec = { localOnly?: boolean; title: string; category: CommandCategory; description: string; requires: string;
  verify: string; effect: 'read' | 'dialog' | 'history'; shortcut?: string;
  paramsSchema?: Record<string, CommandParamSchema> };
const idle = 'Documento abierto sin diálogo ni transformación pendiente.';
const specs = {
  'app.openExport': { title: 'Exportar', category: 'file', effect: 'dialog', requires: idle,
    description: 'Solicita el diálogo de exportación. La descarga requiere confirmación.', verify: 'Esperar el diálogo antes de elegir formato.' },
  'app.openCameraRaw': { title: 'Camera Raw', category: 'filter', effect: 'dialog', requires: idle + ' Elegir una capa compatible.',
    description: 'Abre el revelado de la capa activa.', verify: 'Detenerse si opened es false. Revisar la vista previa.' },
  'app.openMacros': { title: 'Macros y lotes', category: 'macro', effect: 'dialog', requires: idle,
    description: 'Abre el panel de macros sin ejecutar un lote.', verify: 'Comprobar el diálogo macros-batch.' },
  'app.openPbr3dPreview': { title: 'Vista 3D PBR', category: 'view', effect: 'dialog', requires: idle,
    description: 'Solicita una vista previa de materiales en 3D.', verify: 'Comprobar el diálogo pbr-3d-preview.' },
  'app.openSettings': { title: 'Configuración', category: 'view', effect: 'dialog', requires: 'Sin otro diálogo abierto',
    description: 'Abre las preferencias del editor.', verify: 'Comprobar el diálogo settings.' },
  'doc.getInfo': { title: 'Información del documento', category: 'file', effect: 'read', requires: doc,
    description: 'Lee identificador, nombre, tamaño, DPI y recuentos del documento activo.', verify: 'Comparar id, width, height y layerCount con el documento esperado.' },
  'history.undo': { title: 'Deshacer', category: 'edit', effect: 'history', shortcut: 'Ctrl+' + keys.undo.toUpperCase(),
    requires: idle + ' Debe existir un paso anterior.', description: 'Solicita retroceder un paso del historial.', verify: 'Confirmar que cambió el historial. ok solo confirma la solicitud.' },
  'history.redo': { title: 'Rehacer', category: 'edit', effect: 'history', shortcut: 'Ctrl+' + keys.redo.toUpperCase(),
    requires: idle + ' Debe existir un paso posterior.', description: 'Solicita restaurar el siguiente paso deshecho.', verify: 'Confirmar el paso restaurado en el historial.' },
  'doc.inspect': { title: 'Inspeccionar sesión', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Ventana local de CAMALEON. Sin parámetros.',
    description: 'Consultar documento activo, revisión, árbol de capas y vínculos, selección, destino, historial, motor, diálogo y restricciones. Durante Inicio o carga solo devuelve estado.',
    verify: 'Comparar tabId, document.id, revision y destino antes de intervenir. Revisar blocked, pending y modal.' },
  'doc.thumbnail': { title: 'Miniatura de origen', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Documento activo estable en la ventana local.',
    paramsSchema: { layerId: { type: 'string', description: 'ID de capa de esta pestaña. Omitir para usar el destino activo, incluida su máscara.' } },
    description: 'Leer una miniatura PNG de hasta 128 px de la fuente sin componer los efectos. Devuelve reason si falta la fuente.',
    verify: 'Comprobar layerId, kind y dataUrl. Nunca usar como exportación.' },
  'ui.inventory': { title: 'Inventario de interfaz', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Ventana local de CAMALEON. Sin parámetros.',
    description: 'Listar IDs de acciones, gestos, atajos vigentes, diálogos y guías con cobertura y prueba de contrato.',
    verify: 'Usar solo command registrado para ejecutar. ui-only requiere intervención en pantalla.' },
  'catalog.get': { title: 'Consultar catálogo', category: 'automation', effect: 'read', requires: 'Puente de comandos activo',
    description: 'Devuelve las guías de interfaz y los comandos documentados de esta versión.', verify: 'Comprobar schemaVersion y consultar getManifest antes de actuar.' },
} satisfies Record<string, Spec>;

export type EditorHandlers = Record<Exclude<keyof typeof specs, 'catalog.get'>, (params: Record<string, unknown>) => unknown>;

export function registerEditorCommands(registry: CommandRegistry, handlers: EditorHandlers) {
  const all = { ...handlers, 'catalog.get': getEditorCatalog };
  const disposers = (Object.keys(specs) as (keyof typeof specs)[]).map(id =>
    registry.register({ id, ...specs[id], execute: all[id] }));
  return () => disposers.forEach(dispose => dispose());
}

export function getEditorCatalog() {
  const commands = Object.entries(specs).map(([id, spec]: [string, Spec]) => ({
    id, ...spec, paramsSchema: spec.paramsSchema ?? {}, example: { commandId: id, params: {} },
  }));
  const ui = [
    ...Object.entries(tools).map(([id, entry]) => ({ id: 'tool.' + id, route: 'Barra de herramientas', ...entry })),
    ...Object.entries(shapes).map(([id, title]) => ({ id: 'shape.' + id, route: 'Barra de herramientas → Formas', ...tools.shape, title })),
    ...Object.entries(adjustments).map(([id, steps]) => {
      const type = id as AdjustmentType;
      return { id: 'adjustment.' + id, title: getAdjustmentTypeName(type), steps,
        route: type === 'gradient-fill' ? 'Degradado' : type === 'color-fill' ? 'Capas → Nueva capa de ajuste o de relleno' : 'Capa → Nueva capa de ajuste',
        requires: type === 'gradient-fill' ? doc : 'Documento abierto y soporte para capas de ajuste.',
        verify: 'Revisar la capa y sus propiedades. Alternar su visibilidad.',
        defaults: createDefaultAdjustmentData(type), pixelAdjustment: PIXEL_ADJUSTMENT_TYPES.some(t => t === type) };
    }),
    ...FILTER_MENU_CATEGORIES.flatMap(group => group.items.map(type => {
      const f = FILTER_REGISTRY[type];
      return { id: 'filter.' + f.id, title: f.name, route: type === 'camera-raw' ? 'Filtro → Camera Raw' : 'Filtro → ' + group.label,
        requires: isSpecialEffectLayerFilterType(type) ? doc : 'Capa compatible, desbloqueada y opción habilitada.',
        steps: f.description, verify: 'Revisar la previsualización y confirmar el destino antes de aplicar.',
        smartObject: f.supportsSmartObject, destructive: f.supportsDestructive, defaults: f.createDefaultData() };
    })),
    { id: 'text.separateTrail', route: 'Propiedades → Texto sobre trazado',
      ...guide('Crear estela por capas', 'Texto editable sobre trazado, capa desbloqueada.',
        'Pulsar Crear estela por capas. Ajustar los desenfoques inteligentes, la pluma y el semitono por separado.',
        'Editar la frase y verificar las tres estelas. Si había trazo, comprobar también Contorno.') },
  ];
  return structuredClone({ schemaVersion: 1, locale: 'es', commands, ui });
}
