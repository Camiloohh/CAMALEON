import { sampleTypography } from './typography';
import { queryCatalog } from './catalogQuery';
import {assistedRoutes} from './assistedRoutes';
import {editingActions,type EditingCommand} from './editingRoutes';
import { actionsFor, type PanelCommand } from './panelRoutes';
import { dialogs, workspaceActions } from './workspaceRoutes';
import { corrections } from './visualLoop';
import { access, mcpTools, mcpActions, localReasons, mcpControl } from './mcpSession';
import { catalogVersion } from './recipe';
import { previewFields } from './effects';
import { PROFESSIONAL_FILTER_TYPES } from '../types/adjustments';
import { controls, configureFields, viewFields, transformFields, actionField, gestureFields } from './canvasCommands';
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
  shape: guide('Formas', doc, 'Elegir una variante y arrastrar en el lienzo. En formas cerradas con recorrido de 6 px o más, soltar con Ctrl o Cmd para permitir dimensiones desde 1 px. Sin modificador el mínimo es 8 px. Un gesto más corto inserta el tamaño predeterminado.', 'Verificar forma vectorial, relleno y contorno.'),
  text: guide('Texto', doc, 'Pulsar para texto libre, arrastrar para caja o pulsar el borde de una forma para seguirlo. Shift al pulsar crea texto independiente incluso sobre otro título o trazado.', 'Editar una letra y comprobar que se conserva el trazado.'),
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
  'gradient-fill': 'Crear una capa de relleno lineal o radial. Para dibujar con gestos usar la herramienta Degradado.',
} satisfies Record<AdjustmentType, string>;

type Spec = { localOnly?: boolean; title: string; category: CommandCategory; description: string; requires: string;
  verify: string; effect: 'read' | 'dialog' | 'history' | 'selection' | 'control';
  sample?: Record<string, unknown>; shortcut?: string;
  paramsSchema?: Record<string, CommandParamSchema> };
const idle = 'Documento abierto sin diálogo ni transformación pendiente.';
const requestId: CommandParamSchema = { type: 'string', required: true, description: 'UUID único de la operación. Repetir exactamente para consultar el mismo resultado.' };
const sampleId = '00000000-0000-4000-8000-000000000001';
function edit(title: string, description: string, verify: string,
  fields: Record<string, CommandParamSchema> = {}, sample: Record<string, unknown> = {}, shortcut?: string): Spec {
  return { title, description, verify, localOnly: true, category: shortcut ? 'edit' : 'layer',
    effect: 'history', shortcut, requires: idle + ' Leer doc.inspect y usar un UUID nuevo. Esperar confirmed y volver a leer. Si falla, consultar el plan de fase 3.',
    paramsSchema: { requestId, context: { type: 'string', required: true, description: 'context de doc.inspect para esta pestaña, revisión y destino.' }, ...fields },
    sample: { requestId: sampleId, context: '<doc.inspect.context>', ...sample } };
}
const filterId:CommandParamSchema = {type:'string',required:true,description:'ID de filters en el objeto inteligente activo. Selecciona solo su contenido, sin bloqueos.'};
const visibleFilter:CommandParamSchema = {type:'boolean',required:true,description:'true para activar y false para ocultar. Repetir el mismo estado conserva el historial.'};
const maskTarget: CommandParamSchema = { type:'string', required:true, enum:['mask','filter-mask'],
  description:'Miniatura activa de una sola capa desbloqueada. Usar effects.action con action target para seleccionarla. Requiere soporte de máscaras.' };
const layerMaskOnly:CommandParamSchema = {...maskTarget,enum:['mask'],description:'Selecciona la miniatura de máscara de capa. No admite la máscara de filtros.'};
const replaceMask:CommandParamSchema = {type:'boolean',required:true,description:'false exige un destino sin máscara. true exige una máscara existente y autoriza sustituirla.'};
const toolField: CommandParamSchema = { type: 'string', required: true, enum: Object.keys(tools), description: 'ID sin prefijo tool. Usar solo los parámetros indicados en la ficha de la herramienta.' };
function canvas(title: string, description: string, verify: string, fields: Record<string, CommandParamSchema>, sample: Record<string, unknown>): Spec {
  return { ...edit(title, description, verify, fields, sample), category: 'automation', effect: 'control',
    requires: 'Lienzo local disponible. Usar context actual y UUID nuevo. En transformación solo se permite ajustar, aplicar o cancelar. Por MCP iniciar la transformación desde la misma sesión.' };
}
const contextField: CommandParamSchema = { type:'string', required:true, description:'Contexto actual obtenido con doc.inspect.' };
function local(title:string,description:string,verify:string,fields:Record<string,CommandParamSchema>={},
  sample:Record<string,unknown>={},needsDoc=true):Spec {
  return {title,category:'automation',description,verify,effect:'control',localOnly:true,
    requires: needsDoc ? idle + ' Leer doc.inspect y resolver las vistas previas.' : 'Inicio o documento sin diálogo ni operación pendiente.',
    paramsSchema:needsDoc ? {context:contextField,...fields} : fields,
    sample:needsDoc ? {context:'<doc.inspect.context>',...sample} : sample};
}
const panelAction=(command:PanelCommand):CommandParamSchema=>({type:'string',enum:actionsFor(command),required:true,description:'Acción de params en ui.inventory.'});
const panelId:CommandParamSchema={type:'string',description:'Identificador actual consultado en panel.inspect.'};
const panelName:CommandParamSchema={type:'string',description:'Nombre de 1 a 120 caracteres.'};
const editingAction=(cmd:EditingCommand):CommandParamSchema=>({type:'string',required:true,enum:editingActions(cmd),description:'Acción de ui.inventory. Usar solo sus parámetros.'});
const paintColor:CommandParamSchema={type:'string',description:'Color #RRGGBB.'};
const coordinate:CommandParamSchema={type:'number',description:'Coordenada entera en píxeles.'};
const specs = {
  'editing.document':canvas('Documento y capas técnicas',
    'Cabecera y menú Imagen. rename cambia el nombre visible sin guardar. home abre Inicio. rotate afecta al documento entero y profile cambia el espacio de trabajo. working convierte la capa con perfil conservado o ausente. En Propiedades usar autoUpdate o recompute para mapas sin edición manual, intensity o locate para destellos y liquify con el ID del filtro existente. research abre información técnica y clearDetection limpia las detecciones.',
    'Leer document, editing, pending e historial. Revisar dimensiones, perfil y destino. Al entrar en Inicio el documento deja de estar disponible. Terminar Licuar manualmente.',{
      action:editingAction('editing.document'),name:{type:'string',description:'Nombre de 1 a 128 caracteres sin separadores de ruta.'},
      operation:{type:'string',enum:['cw90','ccw90','180','flip-h','flip-v'],description:'Rotación o volteo de todo el documento.'},
      space:{type:'string',enum:['srgb','display-p3'],description:'Perfil de trabajo del documento.'},
      enabled:{type:'boolean',description:'Actualización automática del mapa técnico.'},
      value:{type:'number',minimum:0,maximum:250,description:'Intensidad entera del destello en porcentaje.'},
      id:{type:'string',description:'Filtro Licuar de la capa activa.'},
    },{action:'rotate',operation:'cw90'}),
  'editing.pixels':canvas('Selección y portapapeles interno','Edición → Copiar, cortar, pegar o duplicar. Sin selección se usa la capa completa. El portapapeles es interno y pegar crea una capa. Por MCP copiar o cortar primero en la misma sesión. transparency selecciona desde el contenido de la capa, path desde un trazado o forma. invert invierte una capa raster.',
    'Verificar editing.clipboardReady, pixelSelection, historial y capa activa. Cortar puede crear una máscara. Deshacer recupera la edición.',{action:editingAction('editing.pixels')},{action:'copy'}),
  'editing.layers':edit('Transformar y combinar','Capas, Edición y Propiedades. Seleccionar contenido desbloqueado. Para merge seleccionar varias capas hermanas. mergeClip combina el recorte activo sin carpetas. rasterize convierte directamente. Duplicar antes para conservar el original. Los volteos también admiten máscaras activas.',
    'Revisar árbol, tipo, selección, máscaras, guías y revisión. range usa la última fila como ancla. smartTransform alterna la transformación guardada.',{
      action:editingAction('editing.layers'),id:{type:'string',description:'ID de la fila final para range.'},
      color:paintColor,x:coordinate,y:coordinate,density:{type:'number',description:'Densidad entera de la máscara activa, de 0 a 100.'},
      orientation:{type:'string',enum:['vertical','horizontal'],description:'Orientación de guía.'},position:coordinate,
    },{action:'guide',orientation:'vertical',position:10}),
  'editing.options':canvas('Ajustar herramientas y comparación','Color global, pinceles, cuentagotas, recorte y filtro seleccionado. color puede cambiar la capa. deleteBrush elimina un pincel personalizado del navegador. crop prepara un marco libre sin aplicarlo.',
    'Inspeccionar canvas, editing, panel.inspect y revisión. Revisar antes de aplicar el recorte.',{
      action:editingAction('editing.options'),id:panelId,color:paintColor,x:coordinate,y:coordinate,width:coordinate,height:coordinate,
      enabled:{type:'boolean',description:'Comparar con el original en compare.'},
      sample:{type:'string',enum:['layer-original','composited'],description:'Origen del cuentagotas.'},
    },{action:'eyedropper',sample:'composited'}),
  'editing.open':{...canvas('Abrir panel o confirmación','Archivo, Ventana, Imagen, Filtro y Capas. Solo abre la interfaz. saveAs muestra el diálogo interno. maskConflict exige máscara y selección. filterProperties excluye Camera Raw.',
    'Revisar panel visible o modal en doc.inspect. Resolver el diálogo manualmente antes de continuar.',{
      action:editingAction('editing.open'),id:{type:'string',description:'ID del filtro de la capa activa.'},
      tab:{type:'string',enum:['history','brushes','properties','color'],description:'Panel para sidebar.'},
      kind:{type:'string',enum:['brightness-contrast','levels','invert','hue-saturation','gaussian-blur','motion-blur','smart-sharpen','lens-flare','normal-map'],description:'Primeros cuatro para adjustment y restantes para filter.'},
    },{action:'sidebar',tab:'history'}),effect:'dialog'},
  'panel.inspect':{title:'Consultar paneles',category:'automation',effect:'read',localOnly:true,
    requires:idle,description:'Historial y Propiedades. Leer pinceles (brushes), pasos, versiones, comentarios, portapapeles de estilo disponible y presets de degradado.',
    verify:'Comprobar context con doc.inspect antes de usar un índice o ID. No se muestran los datos internos del estilo.'},
  'panel.layers':edit('Organizar capas','Capas y menú contextual. Usar el contenido activo sin bloqueos. addLayer crea una capa vacía. deleteSelectedLayers usa la selección completa. Evitar carpetas con hijos al eliminar. unpackSmartObject descarta los filtros. Para recortes comprobar todo el conjunto.',
    'Revisar orden, carpeta, folderColor, tipo, bloqueo y selección en doc.inspect. Deshacer recupera la edición.',{
      action:panelAction('panel.layers'),layerId:{type:'string',description:'Carpeta en setLayerParent o ancla distinta en reorderLayers y duplicateAndReorderLayers.'},
      direction:{type:'string',enum:['up','down'],description:'moveLayer entre vecinos del mismo nivel.'},
      position:{type:'string',enum:['above','below','inside-folder'],description:'Posición visual al arrastrar o copiar. inside-folder exige carpeta.'},
      color:{type:'string',description:'folderColor recibe #RRGGBB. Omitir para restaurar el predeterminado.'},
    },{action:'addFolder'}),
  'panel.styles':edit('Transferir estilos','Menú contextual de una capa sin bloqueo. copy requiere estilos configurados. paste usa la última copia del editor. clear borra los estilos.',
    'Comprobar styleCopied en panel.inspect y styles en doc.inspect. Solo pegar y borrar crean historial. Por MCP copiar primero en la misma sesión.',{
      action:panelAction('panel.styles'),replace:{type:'boolean',description:'Enviar true en paste si ya hay estilos que reemplazar.'},
    },{action:'copy'}),
  'panel.history':canvas('Historial, versiones y comentarios','Historial → Pasos, Versiones o Comentarios. jump restaura un paso de la pestaña. snapshot registra una referencia descriptiva. resolve alterna la resolución. Crear, resolver o borrar anotaciones marca el documento como modificado. Los comentarios y versiones se conservan al deshacer, rehacer y saltar sin añadir un paso.',
    'Consultar panel.inspect y comprobar el índice en doc.inspect. Guardar el proyecto para conservar los metadatos.',{
      action:panelAction('panel.history'),id:panelId,name:panelName,index:{type:'number',minimum:0,description:'Índice entero de steps para jump.'},
      text:{type:'string',description:'comment requiere texto de 1 a 1000 caracteres.'},
    },{action:'comment',text:'Revisar el contraste'}),
  'panel.gradient':canvas('Degradados y presets','Barra de degradado y Propiedades. create añade una capa. open muestra su editor. apply requiere modo capa. reverse invierte la capa. reset restablece la herramienta y, en modo capa, el degradado activo. save toma el degradado actual. Solo se pueden renombrar o eliminar presets personalizados.',
    'Releer capas y canvas.gradient en doc.inspect. Revisar presets en panel.inspect. Los presets son locales y no se deshacen con el historial.',{
      action:panelAction('panel.gradient'),id:panelId,name:panelName,
    },{action:'save',name:'Atardecer'}),
  'files.create': local('Crear documento en otra pestaña','Archivo → Nuevo. Por MCP solo como primer paso con edición y hasta 16 777 216 píxeles. Desde Inicio o una pestaña se autoriza únicamente el documento nuevo. Confirmar un lienzo híbrido sRGB de 8 bits a 150 ppp.',
    'Comprobar que tabId cambia y el documento tiene las dimensiones solicitadas.',{
      name:{type:'string',required:true,description:'Título sin ruta, hasta 128 caracteres.'},
      width:{type:'number',required:true,minimum:10,maximum:10000,description:'Ancho entero en píxeles.'},
      height:{type:'number',required:true,minimum:10,maximum:10000,description:'Alto entero en píxeles.'},
      background:{type:'string',description:'Color #RRGGBB o transparent por defecto.'}
    },{name:'Cartel',width:960,height:640,background:'#171524'},false),
  'files.open': local('Abrir proyecto autorizado','Archivo → Abrir. Entregar un File .cami, .camaleon o .psd ya elegido. Sin archivo, solicitar el selector del navegador mediante un gesto de usuario.',
    'Esperar una pestaña distinta, available verdadero y pending vacío. La solicitud al selector puede cancelarse.',
    {file:{type:'object',description:'Objeto File local. No se admiten rutas, URL ni identificadores de disco.'}},{},false),
  'files.importPng': local('Importar PNG en línea','Archivo → Importar imagen. Control de edición autorizado por MCP. Aporta bytes PNG en base64 sin prefijo, hasta 700 000 caracteres, 4096 por lado y 4 194 304 píxeles. Seleccionar una capa desbloqueada.',
    'Verificar status confirmed y layerId del objeto inteligente. Si aparece una consulta de color resolverla y revisar el documento antes de reintentar.',
    {png:{type:'string',required:true,description:'PNG base64 sin URL ni ruta.'}},{png:'<base64>'}),
  'files.atlas': local('Exportar atlas JSON','Solo local. Archivo → Exportar. Habilitar Atlas de Sprites y definir la cuadrícula a escala 1. Hasta 16 777 216 píxeles.',
    'Verificar la descarga atlas.json, grid y frames.',
    {cols:{type:'number',required:true,minimum:1,maximum:16,description:'Columnas enteras.'},rows:{type:'number',required:true,minimum:1,maximum:16,description:'Filas enteras.'}},{cols:4,rows:4}),
  'selection.ai': local('Procesar selección con IA','Solo local. Selección → Detectar objetos o rellenar una selección en una capa desbloqueada. Esperar el permiso de descarga si falta el modelo.',
    'Comprobar count o filled. Revisar la selección o el historial. La cancelación y los errores interrumpen el comando.',
    {action:{type:'string',required:true,enum:['detect','inpaint'],description:'Detección o relleno.'}},{action:'detect'}),
  'files.recovery': local('Recuperar borradores','Solo local. Archivo → Borradores. Con list consultar sesiones y fechas. Con open recuperar la versión elegida en otra pestaña. Usar startup exclusivamente en el diálogo de recuperación para restaurar sus pestañas.',
    'Comprobar opened y esperar una pestaña distinta disponible con las capas esperadas. No descarta borradores.',
    {action:{type:'string',required:true,enum:['list','open','startup'],description:'Consulta, apertura individual o recuperación inicial.'},sessionId:{type:'string',description:'Sesión para open.'},updatedAt:{type:'number',description:'Fecha exacta de list para open.'}},{action:'list'},false),
  'files.png': local('Descargar PNG','Archivo → Exportar. Renderizar el documento a escala 1 con fondo, perfil de trabajo y límite de 16 777 216 píxeles. Por MCP requiere permiso de archivos y un paso autorizado.',
    'Comprobar downloadRequested y bytes. Verificar la descarga fuera del editor. No cambia el estado de guardado.'),
  'files.save': local('Guardar con confirmación','Archivo → Guardar. Solo local. Confirmar la posible sobrescritura y resolver el selector si corresponde.',
    'Comprobar saved y el indicador de cambios. Una descarga requiere comprobar el archivo en el navegador.'),
  'files.asset': local('Incorporar recurso autorizado','Solo local. Elegir un File de imagen PNG/JPG/WebP/SVG para importar, una fuente para instalar y aplicar al texto seleccionado o una imagen/ABR para añadir pinceles y seleccionar el primero. Un archivo por llamada.',
    'Releer capas, familia o pinceles. Ante IMPORT_PENDING_OR_FAILED revisar el diálogo de perfil y los avisos antes de repetir.',
    {kind:{type:'string',required:true,enum:['image','brush','font'],description:'Tipo del recurso.'},file:{type:'object',required:true,description:'File local elegido por la persona. Sustituir el marcador vacío.'}},{kind:'image',file:{}}),
  'panel.closeMenu': local('Cerrar menú de capas','Cerrar exclusivamente el menú de capa o de ajustes abierto en Capas. Por MCP exige permiso de edición.',
    'Verificar closed y la desaparición del menú sin pasos de historial.',
    {menu:{type:'string',required:true,enum:['context-menu','adjustment-menu'],description:'Menú abierto.'}},{menu:'context-menu'}),
  'plugin.run': local('Ejecutar complemento habilitado','Solo local. Consultar ui.inventory y comprobar autor y permisos. Seleccionar una capa desbloqueada. Para filtros duplicar primero la capa raster y ejecutar fuera del diálogo con los valores deseados o los predeterminados.',
    'Revisar executed, el historial y los cambios en píxeles o guías. No instala complementos ni otorga permisos.',
    {kind:{type:'string',required:true,enum:['command','filter'],description:'Contribución.'},pluginId:{type:'string',required:true,description:'ID de complemento habilitado.'},id:{type:'string',required:true,description:'ID de la contribución registrada.'},values:{type:'object',description:'Solo filtros. Valores escalares según su esquema.'}},
    {kind:'command',pluginId:'camaleon-starter-social-guides',id:'add-social-safe-zone'}),
  'files.copy': local('Guardar una copia editable','Archivo → Guardar una copia. En MCP requiere permiso de archivos y se comprueba la autorización antes de descargar. Descargar un .cami sin modificar el archivo vinculado ni marcar el original como guardado.',
    'Verificar la descarga y reabrir la copia. El editor solo confirma el inicio de la descarga.'),
  'recipe.start': local('Empezar receta','Registrar hasta 128 pasos en memoria. Se admiten capas, selección, duplicación, orden y visibilidad de filtros inteligentes, inversión, relleno y eliminación de máscaras, efectos, newLayer y configuración o gestos de forma, texto, pincel, relleno y degradado. Empezar sin selección de píxeles y configurar la herramienta antes del gesto.',
    'Esperar recording y catalogVersion. No intercalar acciones manuales.'),
  'recipe.stop': local('Terminar receta','Devolver la receta local con parámetros, referencias y estados esperados. El texto y los nombres de capas pueden ser privados.',
    'Revisar steps antes de guardar o compartir. Usar discard para abandonar la grabación.',
    {discard:{type:'boolean',description:'Descartar la receta incluso si el destino cambió.'}}),
  'recipe.play': local('Reproducir receta revisada','Por MCP colocar a continuación en el plan cada comando de la receta, con repeticiones. Se excluyen effects.preview y effects.resolve. Un fallo parcial revoca la sesión. Repetir comandos del catálogo con referencias resueltas en la pestaña actual. Se detiene al primer requisito o resultado distinto.',
    'Leer ok, log y step. Los pasos ya confirmados quedan en el historial.',{
      recipe:{type:'object',required:true,description:'Objeto completo devuelto por recipe.stop. Los comandos editing.* y panel.* quedan fuera de recetas. Recetas 6.16 y anteriores desde 6.0 con los comandos de su versión. Desde 6.3 se permite smartFilter.select, duplicate, move, visibility y stackVisibility. canvas.workspace, copia y eliminación de filtros quedan fuera de recetas. Copiar, pegar, arrastrar, solicitar aplicación y cambiar la vista quedan fuera de las recetas.'}
    },{recipe:{from:'recipe.stop'}}),
  'review.preview': local('Ver el diseño compuesto','Con visual.reference se reciben diseño, referencia y mapa de diferencias, en ese orden. Revisar comparison.rmse, improvement, meanDeltaRGBA, layout.offset y comparison.effects (current y target con highlights, shadows, chroma y detail normalizados) antes de aceptar. Para comparar se requiere visual.reference.png en session.request. maxError limita la aceptación. En el ciclo visual MCP, esperar previewId y medir delta respecto a la vista anterior en píxeles de la miniatura. Usar session.decide con el ID vigente. Vista general del documento con fondo, capas y efectos confirmados. Requiere lectura por MCP. PNG de hasta 768 px por lado sin ampliar. Límite de 16 777 216 píxeles de origen.',
    'Revisar proporción, recortes, jerarquía y legibilidad. El cliente MCP recibe una imagen y dimensiones. No sustituye la referencia ni guarda archivos.'),
  'review.capture': local('Tomar referencia del proyecto','En MCP se usa una referencia separada con permiso de lectura. Guardar en memoria el árbol lógico, propiedades y render del exportador PNG a tamaño original. Sustituye la referencia anterior.',
    'Comprobar dimensiones, perfil, motor y número de capas. Máximo 16 777 216 píxeles.'),
  'review.compare': local('Comparar con la referencia','Tras reabrir, comparar árbol y render con review.capture. Solo en local se puede verificar también el PNG descargado sin tolerancia. Por MCP comparar con la captura de esta sesión.',
    'Revisar match, changedLayers, engines, profiles, render y file. Las diferencias de perfil impiden aprobar.',
    {png:{type:'object',description:'File PNG a escala 100 %, perfil del documento e ICC incrustado.'}}),

  'smartFilter.remove': edit('Eliminar un filtro','Capas → papelera del filtro. Requiere un objeto inteligente desbloqueado. El último filtro retira también la máscara compartida.',
    'Verificar filters y filterMask. Deshacer recupera el estado anterior.',{filterId},{filterId:'sf_1'}),
  'smartFilter.clear': edit('Eliminar todos los filtros','Menú contextual del objeto inteligente activo → Eliminar filtros inteligentes. Retira también la máscara compartida.',
    'Comprobar filters vacío y ausencia de filterMask. Usar history.undo para recuperar.',{},{}),
  'smartFilter.copyTo': edit('Copiar filtros a otra capa','Capas → arrastrar con Alt a otra capa desbloqueada. Omitir filterId para copiar la pila. Anexa las copias, conserva la máscara del destino o crea una blanca para un filtro y clona la de origen para la pila.',
    'Inspeccionar la nueva capa activa y los IDs de filters. El origen debe seguir intacto.',{
      layerId:{type:'string',required:true,description:'Otra capa compatible. Excluye grupos, ajustes y capas vacías.'},
      convert:{type:'boolean',description:'Requiere true para convertir el destino a objeto inteligente si todavía no lo es.'},
      filterId:{...filterId,required:false},
    },{layerId:'destino',filterId:'sf_1'}),
  'smartFilter.select': {...edit('Seleccionar filtro inteligente','Capas → fila de filtro. Omitir filterId para volver a Propiedades de la capa. No añade historial.',
    'Comprobar target.selectedSmartFilterId y la revisión.',{filterId:{...filterId,required:false}},{filterId:'sf_1'}),effect:'selection'},
  'smartFilter.duplicate': edit('Duplicar filtro inteligente','Capas → Duplicar filtro. La copia queda encima del original con ajustes independientes y la misma máscara compartida.',
    'Releer filters y target.selectedSmartFilterId para obtener el ID nuevo.',{filterId},{filterId:'sf_1'}),
  'smartFilter.move': edit('Reordenar filtros inteligentes','Capas → arrastrar una fila encima o debajo de otra. El panel invierte el orden de aplicación que devuelve filters. Soltar en la misma posición conserva el historial.',
    'Comprobar que ambos filtros son vecinos. above queda después del ancla en filters.',{filterId,
      anchorId:{type:'string',required:true,description:'Otro filtro del mismo objeto inteligente.'},
      position:{type:'string',required:true,enum:['above','below'],description:'Posición visual respecto al ancla.'}},
    {filterId:'sf_1',anchorId:'sf_2',position:'above'}),
  'smartFilter.visibility': edit('Visibilidad de un filtro','Capas → ojo de la fila o Propiedades → Activar filtro. Solo controla enabled. Para opacidad usar effects.preview y effects.resolve.',
    'Revisar enabled y filtersEnabled. El control general puede ocultar un filtro activo.',{filterId,visible:visibleFilter},{filterId:'sf_1',visible:false}),
  'smartFilter.stackVisibility': edit('Visibilidad de los filtros inteligentes','Capas → ojo general de Filtros inteligentes. Conserva el estado individual y la máscara.',
    'Comprobar filtersEnabled en la capa activa.',{visible:visibleFilter},{visible:true}),
  'smartFilter.collapse': {...edit('Plegar filtros inteligentes','Capas → flecha del objeto inteligente. Plegar no desactiva los filtros ni añade historial.',
    'Comprobar target.filtersCollapsed.',{collapsed:{type:'boolean',required:true,description:'true pliega y false despliega.'}},{collapsed:true}),effect:'control'},
  'mask.copy': {...edit('Copiar máscara', 'Propiedades o menú de Capas → Copiar máscara. Captura independiente de la miniatura activa para esta pestaña. No cambia el historial ni usa el portapapeles del sistema.',
    'Esperar COPIED. Si cambia el portapapeles o la pestaña repetir la copia.',{target:maskTarget},{target:'mask'}),effect:'control'},
  'mask.paste': edit('Pegar máscara','Capas → Pegar máscara copiada o Propiedades → Pegar. Requiere mask.copy en el documento actual con el mismo tamaño de lienzo. Para crear seleccionar la capa sin máscara. Para sustituir seleccionar la miniatura de destino. La máscara de filtros requiere objeto inteligente y máscara existente.',
    'Verificar destino, ID nuevo y doc.thumbnail. Se conservan tamaño y posición de la copia.',
    {target:{...maskTarget,description:'mask para la capa o filter-mask para la máscara compartida de filtros.'},replace:replaceMask},{target:'mask',replace:false}),
  'mask.copyTo': edit('Duplicar máscara en otra capa','Capas → Arrastrar la miniatura de la máscara a otra capa desbloqueada del documento. Conserva el portapapeles.',
    'Comprobar que se seleccionó la máscara independiente en la capa de destino.',
    {target:layerMaskOnly,layerId:{type:'string',required:true,description:'ID de otra capa que admita máscara.'},replace:replaceMask},{target:'mask',layerId:'layer_rect',replace:false}),
  'mask.requestApply': {...edit('Solicitar aplicación de máscara','Propiedades o menú de Capas → Aplicar máscara. Abre la confirmación humana para rasterizar la capa con el recorte. Duplicar antes para conservar el original. Excluye grupos, ajustes y máscaras de filtros.',
    'DIALOG_OPEN solo confirma la apertura. Esperar a que la persona cierre el diálogo y comprobar la capa y el historial.',
    {target:layerMaskOnly},{target:'mask'}),effect:'dialog'},
  'mask.invert': edit('Invertir máscara', 'Capas → menú contextual o Propiedades → Invertir. Invierte los grises de la máscara activa ya cargada. Conserva el vínculo.',
    'Comprobar doc.thumbnail, destino e historial. Deshacer para restaurar.', {target:maskTarget},{target:'mask'}),
  'mask.reset': edit('Rellenar máscara', 'Propiedades → Blanco o Negro. Sustituye todos los píxeles de la máscara activa cargada. Usar white para revelar y black para ocultar.',
    'Comprobar la miniatura y la composición. Deshacer para restaurar.', {target:maskTarget,
      color:{type:'string',required:true,enum:['white','black'],description:'Relleno uniforme de toda la máscara.'}},{target:'filter-mask',color:'white'}),
  'mask.delete': edit('Eliminar máscara', 'Capas → menú contextual o Propiedades → Eliminar máscara. Quita la máscara indicada sin aplicarla a la capa. Conservar una copia si interesa recuperar el recorte.',
    'Comprobar que falta solo esa máscara y que target.edit vuelve a layer. Permite deshacer.',{target:maskTarget},{target:'mask'}),
  'mask.view': {...edit('Ver máscara en el lienzo', 'Alt + clic en la miniatura o Propiedades → Vista de máscara. Fijar el estado deseado. La vista es temporal y no se graba en recetas.',
    'Leer target.maskViewMode en doc.inspect. El historial debe permanecer igual.',{target:maskTarget,
      visible:{type:'boolean',required:true,description:'true muestra los grises y false restaura la composición.'}},{target:'mask',visible:true}),effect:'control'},
  'effects.preview': { ...edit('Previsualizar efectos', 'Capas → Estilos, filtros inteligentes, máscaras, fusión o Propiedades → Mapa de degradado. Cambia solo el lienzo. Elegir style + style, filter + filterId (ambos con enabled o percent), mask/filterMask/reverse + enabled, blend + mode o stop + stopId + color.',
    'Revisar effectPreview y el lienzo. La revisión permanece igual. Resolver antes de continuar.', previewFields,
    { action:'style', style:'bevel', enabled:true }), effect:'control' },
  'effects.resolve': { ...edit('Resolver vista previa', 'Aplicar mediante el control de origen o cancelar. Releer context después de previsualizar.',
    'effectPreview debe quedar vacío. Solo aplicar crea historial.', {
      action:{type:'string',enum:['apply','cancel'],required:true,description:'Aplicar una vez o descartar.'} }, {action:'apply'}), effect:'control' },
  'effects.action': { ...edit('Operar sobre la capa activa', 'Capas → máscara, recorte, objeto inteligente, filtro o ajuste. target selecciona miniatura. link y clip alternan. text edita la frase y sincroniza copias desbloqueadas. separateTypography crea objetos inteligentes vinculados al único texto activo mediante settings. En Propiedades → Crear contorno, sombra, bisel y textura. separateTrail crea la estela por capas para texto en trazado sin copias previas. Duplicar antes de convertir. No rasterizar. Para editar, releer doc.inspect y usar action tune con kind, settings y filterId solo para filtros. Ejemplo de settings de motion-blur con angle 90 y distance 180.',
    'Comprobar target, máscara, clippingBaseId, filtros, texto y dependencias según la acción. target conserva el historial.', {
      action:{type:'string',required:true,enum:['mask','filterMask','link','filterLink','clip','smart','filter','adjustment','text','separateTrail','separateTypography','retouch','target','tune','liquify'],description:'En una sola capa desbloqueada crear máscara, alternar vínculo o recorte, convertir, añadir efecto, cambiar texto o destino.'},
      target:{type:'string',enum:['layer','mask','filter-mask'],description:'Miniatura para target.'},
      kind:{type:'string',enum:[...PIXEL_ADJUSTMENT_TYPES,'color-fill','gradient-fill',...PROFESSIONAL_FILTER_TYPES].filter(t => !['camera-raw','liquify'].includes(t)),description:'filter sobre objeto inteligente o adjustment para ajustes y rellenos. tune exige el tipo exacto del efecto. Usar el diálogo para Camera Raw. Para Licuar usar action liquify sin kind.'},
      points:{type:'array',description:'Solo liquify. Un trazo de 1 a 128 puntos {x,y} del documento en px. Empujar requiere al menos dos. Sin filterId añade un filtro inteligente. Con filterId modifica Licuar en la pila activa.'},
      filterId:{type:'string',description:'Para tune sobre un filtro, ID de la pila activa. Omitir en capas de ajuste.'},
      settings:{type:'object',description:'En separateTypography indicar uno o varios efectos. outline {size,color}, shadow {x,y,blur,color}, bevel {size,angle}, texture {amount}, liquid {length 1–2000,amount 1–100,seed 1–9999}, patina {amount,seed}. retouch reemplaza el único efecto liquid o patina del objeto inteligente activo. Ejemplo settings {liquid:{length:440,amount:80,seed:31}}. En liquify se admite tool (push, bloat, pucker, twirl, reconstruct, freeze, thaw), brushSize 10–400, brushStrength 5–100, brushHardness 0–100 y brushSpeed 10–100. En tune usar campos parciales según defaults de la ficha, sin type, version, referencias ni archivos. Filtros admiten campos escalares y field-blur admite pins. En ajustes se admiten también curvas por canal, ranges, tonos y stops ordenadas con position 0–100, color #RRGGBB y opacity 0–1.'},
      objectId:{type:'string',description:'Objeto de texto de la capa para text o separateTrail.'},
      text:{type:'string',description:'Frase para text, hasta 4096 caracteres.'},
    },{action:'adjustment',kind:'gradient-map'}), effect:'control' },
  'advanced.status': { title:'Disponibilidad de sesión',category:'automation',effect:'read',localOnly:true,
    description:'Con permiso de lectura, consultar caché local de modelos sin descargar, motor, tareas, diálogo y contribuciones activas de complementos.',
    requires:'Ventana local. Esperar la consulta asíncrona. Los permisos de descarga se resuelven en la interfaz.',
    verify:'Repetir si cambia la sesión. Un modelo ausente requiere consentimiento. Verificar pending en doc.inspect.' },
  'advanced.open': { ...edit('Abrir herramienta avanzada', 'Fuentes, paleta, ajuste, tamaño de lienzo y curvas sobre una capa raster desbloqueada. modifySelection abre Expandir y saveSelection requiere selección. loadSelection exige una guardada. Imagen → color, perfiles, tamaño y profundidad. Capa → Estilos. Archivo → PBR. Complementos → gestor o panel habilitado. Solo abre el diálogo. Confirmar allí las conversiones y descargas.',
    'Verificar modal. Aplicar o cancelar en la interfaz y esperar pending vacío antes de continuar.', {
      action:{type:'string',required:true,enum:['size','color','assign','convert','proof','styles','pbrExport','plugins','panel',...dialogs],description:'Diálogo de destino.'},
      pluginId:{type:'string',description:'Complemento de advanced.status para panel.'},
      panelId:{type:'string',description:'Panel de ese complemento.'},
    },{action:'size'}), effect:'dialog' },
  'canvas.workspace': canvas('Operar la vista, pinceles, máscaras y selección',
    'Vista, barra de opciones y Selección. Usar params de ui.inventory. zoomIn y zoomOut avanzan un paso, fit encaja el lienzo y resetView restablece giro y reflejos. Guías, ajuste, cuadrícula y modo de color se guardan como preferencias. Comparar con original se reinicia al recargar y un documento nuevo comienza sin espejo. Tamaño y dureza requieren pincel, borrador, clonación, corrector o pincel de selección. Colores solo al editar máscara. selectAll, invertSelection y deselect generan historial. Las dos últimas exigen selección.',
    'Leer canvas.view, canvas.workspace, canvas.settings, canvas.selection y pixelSelection. Esperar el ajuste de vista. No grabable en recetas.',{
      action:{type:'string',required:true,enum:workspaceActions,description:'Acción exacta del inventario. Las alternancias invierten el estado actual.'},
      color:{type:'string',description:'Solo maskForeground o maskBackground. #RRGGBB se convierte a gris.'},
    },{action:'gridToggle'}),
  'canvas.configure': canvas('Elegir herramienta y opciones', 'Barra de herramientas y opciones. Los campos omitidos conservan el valor actual. Las opciones de texto también editan el texto seleccionado y las de degradado en modo capa editan el degradado activo.',
    'Comprobar tool y canvas en doc.inspect antes del gesto.', { tool: toolField, ...configureFields }, { tool: 'brush', brushSize: 24 }),
  'canvas.gesture': canvas('Gesto en el lienzo', 'Pulsar en el primer punto, mover por los restantes y soltar en el último. Un punto equivale a clic. Con Texto usar shift:true para crear texto independiente. Cancelar con operations.cancel antes del inicio.',
    'INPUT_SENT confirma el envío. Verificar destino, geometría, diálogo y revisión. HISTORY_CHANGED indica que se movió el historial.', { tool: toolField, ...gestureFields },
    { tool: 'brush', points: [{ x: 120, y: 80 }], shift: true }),
  'canvas.view': canvas('Ajustar vista', 'Cambiar zoom, rotación y reflejos sin modificar el documento.', 'Consultar canvas.view antes de continuar.', viewFields, { zoom: 0.5 }),
  'canvas.action': canvas('Acción del lienzo', 'Crear capa vacía, iniciar o resolver una transformación, resolver el recorte o la pluma, enviar Enter o Escape al editor.',
    'Revisar canvas, target, pending e historial. Cada tecla depende de la herramienta activa.', { action: { ...actionField, required: true } }, { action: 'newLayer' }),
  'canvas.transform': canvas('Previsualizar transformación', 'Editar los campos de Transformación libre iniciada con startTransform. Con proporción bloqueada enviar una sola dimensión.',
    'Revisar canvas.transform y resolver con applyTransform o cancelTransform.', transformFields, { rotation: 15 }),
  'app.openExport': { title: 'Exportar', category: 'file', effect: 'dialog', requires: 'Resolver vistas previas, recetas y tareas de archivo. ' + idle,
    description: 'Archivo → Exportar como. Resolver grabaciones y tareas de archivo antes de abrir el diálogo. La descarga requiere confirmación.', verify: 'Esperar el diálogo antes de elegir formato.' },
  'app.openCameraRaw': { title: 'Camera Raw', category: 'filter', effect: 'dialog', requires: 'Resolver vistas previas, recetas y tareas de archivo. ' + idle + ' Elegir una capa compatible.',
    description: 'Abre el revelado de la capa activa.', verify: 'Detenerse si opened es false. Revisar la vista previa.' },
  'app.openMacros': { title: 'Macros y lotes', category: 'macro', effect: 'dialog', requires: 'Resolver vistas previas, recetas y tareas de archivo. ' + idle,
    description: 'Abre el panel de macros sin ejecutar un lote.', verify: 'Comprobar el diálogo macros-batch.' },
  'app.openPbr3dPreview': { title: 'Vista 3D PBR', category: 'view', effect: 'dialog', requires: 'Resolver vistas previas, recetas y tareas de archivo. ' + idle,
    description: 'Solicita una vista previa de materiales en 3D.', verify: 'Comprobar el diálogo pbr-3d-preview.' },
  'app.openSettings': { title: 'Configuración', category: 'view', effect: 'dialog', requires: 'Resolver vistas previas, recetas y tareas de archivo. Sin otro diálogo abierto',
    description: 'Abre las preferencias del editor.', verify: 'Comprobar el diálogo settings.' },
  'doc.getInfo': { title: 'Información del documento', category: 'file', effect: 'read', requires: doc,
    description: 'Lee identificador, nombre, tamaño, DPI y recuentos del documento activo.', verify: 'Comparar id, width, height y layerCount con el documento esperado.' },
  'layer.select': { ...edit('Seleccionar capa', 'Capas → clic. Reemplaza la selección o alterna con Ctrl. Activa el contenido de capa sin añadir historial.',
    'Leer target.selectedLayerIds, activeLayerId y edit.', {
      layerId: { type: 'string', required: true, description: 'ID existente en layers de la pestaña activa.' },
      mode: { type: 'string', enum: ['replace', 'toggle'], default: 'replace', description: 'replace selecciona solo esta capa. toggle equivale a Ctrl + clic.' },
    }, { layerId: 'layer_star' }), effect: 'selection' },
  'layer.duplicate': edit('Duplicar capas', 'Capa → Duplicar capa. Duplica las capas seleccionadas, incluso con selección de píxeles.',
    'Comprobar nuevos IDs seleccionados y un paso en el historial.'),
  'layer.rename': edit('Renombrar capa', 'Capas → doble clic en el nombre de la capa activa. Recorta espacios exteriores. Si ya coincide, confirma UNCHANGED sin crear historial.',
    'Comprobar el nombre y la revisión.', { name: { type: 'string', required: true, description: 'Nombre no vacío.' } }, { name: 'Contorno' }),
  'layer.opacity': edit('Cambiar opacidad', 'Capas → Opacidad. Confirma el porcentaje en la capa activa.',
    'Comparar opacity con percent dividido por 100.', { percent: { type: 'number', required: true, minimum: 0, maximum: 100, description: 'Porcentaje de opacidad de 0 a 100.' } }, { percent: 65 }),
  'layer.visibility': edit('Fijar visibilidad', 'Capas → ojo de la capa activa. Si ya coincide, conserva el historial.',
    'Consultar visible y effectiveVisible.', { visible: { type: 'boolean', required: true, description: 'Visibilidad propia deseada.' } }, { visible: false }),
  'layer.group': edit('Agrupar capas', 'Capa → Agrupar capas. Requiere capa activa desbloqueada. Crea una carpeta raíz con la selección.',
    'Verificar childIds de la nueva carpeta y los recortes.'),
  'history.undo': edit('Deshacer', 'Edición → Deshacer. Requiere paso anterior.', 'Comprobar índice anterior y nueva revisión.', {}, {}, 'Ctrl+' + keys.undo.toUpperCase()),
  'history.redo': edit('Rehacer', 'Edición → Rehacer. Requiere paso posterior.', 'Comprobar índice posterior y nueva revisión.', {}, {}, 'Ctrl+' + keys.redo.toUpperCase()),
  'operations.list': { title: 'Consultar operaciones', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Ventana local del editor.', description: 'Lee los últimos 384 eventos de automatización de edición de la sesión sin nombres ni contenido. En mask.* incluye el destino y, si procede, el relleno o la visibilidad.',
    verify: 'Filtrar por requestId y comprobar el último estado. Por MCP solo se ven operaciones de esta sesión.' },
  'operations.cancel': { title: 'Cancelar operación pendiente', category: 'automation', effect: 'control', localOnly: true,
    requires: 'Solicitud pendiente en la ventana local.', description: 'Cancela antes de iniciar el controlador. Devuelve cancelled falso si ya empezó o no existe.',
    paramsSchema: { requestId }, sample: { requestId: sampleId }, verify: 'Consultar el estado final mediante operations.list. Para descartar una previsualización ya creada usar effects.resolve.' },
  'doc.inspect': { title: 'Inspeccionar sesión', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Ventana local de CAMALEON. Sin parámetros.',
    description: 'Leer printEffect en copias de cromo y desgaste, settings en los filtros y adjustment en las capas de ajuste. Las curvas, tonos, rangos y pines se devuelven sin archivos incrustados. En editing leer detections, autoUpdate, manualMap y flare (centerX, centerY, intensity) para la capa activa. Revisar pending antes de actuar durante Licuar o consentimiento de IA. Leer editing para guías, disponibilidad del portapapeles interno, comparación de filtros, muestra y transformación inteligente. Consultar folderColor para carpetas y panel.inspect para metadatos locales. Leer canvas.workspace para espejo, ajuste, prueba de color, selecciones guardadas y colores de máscara. Leer filters en orden de aplicación y target.filtersCollapsed para la capa activa. Consultar relleno, trazo, opacidad y tipografía de objetos, tareas file y recipe en pending, color hexadecimal de ajustes, effectPreview, styleOpacity y paradas del mapa en adjustment.stops. Leer canvas con vista, opciones, recorte y transformación. Obtener context para editar y consultar documento activo, revisión, árbol de capas y vínculos, selección, destino, historial, motor, diálogo y restricciones. Durante Inicio o carga solo devuelve estado.',
    verify: 'Comparar tabId, document.id, revision y destino antes de intervenir. Revisar blocked, pending y modal.' },
  'doc.thumbnail': { title: 'Miniatura de origen', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Documento activo estable en la ventana local.',
    paramsSchema: { layerId: { type: 'string', description: 'ID de capa de esta pestaña. Omitir para usar el destino activo, incluida su máscara.' } },
    description: 'Leer una miniatura PNG de hasta 128 px de la fuente sin componer los efectos. Devuelve reason si falta la fuente.',
    verify: 'Comprobar layerId, kind y dataUrl. Nunca usar como exportación.' },
  'ui.inventory': { title: 'Inventario de interfaz', category: 'automation', effect: 'read', localOnly: true,
    requires: 'Ventana local de CAMALEON. Sin parámetros.',
    description: 'Por MCP filtrar con family o id. El campo mcp indica el comando remoto disponible para la ruta o null si falta acceso por esa vía. En rutas de efectos consultar params y el destino antes de usar effects.action. En editing.* y panel.* completar params.action con los campos requeridos por su ficha. Cuando exista params contiene un ejemplo contextual para la ruta. Adaptar herramienta, forma, color, giro o zoom al objetivo. Añadir context y requestId. Consultar docs/ia/Cobertura.md y la guía mcp.session. En onUpdateSmartFilter se cubre la visibilidad. Para pegar comprobar el portapapeles de la sesión, la miniatura y replace. Para mask.* usar maskTarget y seleccionar la miniatura indicada. Leer family, guide, status (executable, assisted, blocked o pending), reason y next. Incluye contribuciones registradas de plugins sin ejecutar su contenido. Listar acciones de archivos, efectos y diálogos avanzados, herramientas configurables, gestos, atajos y diálogos con prueba de contrato. Para editar, comprobar context y los parámetros del comando asociado.',
    verify: 'Comprobar reason con doc.inspect y volver a consultar tras resolverlo. Usar solo command registrado. assisted requiere seguir la guía y pending requiere revisión humana. La cobertura local no otorga acceso MCP. Verificar la variante y el permiso antes de ejecutar.' },
  'catalog.get': { title: 'Consultar catálogo', category: 'automation', effect: 'read', requires: 'Puente de comandos activo',
    paramsSchema:{effect:{type:'string',description:'Usar list para enumerar efectos automáticos o el ID exacto, por ejemplo filter.motion-blur, para obtener guide. Omitir para el catálogo completo.'}},
    description: 'Consultar con effect=list para descubrir los efectos o con effect igual al ID para obtener una sola ficha. Sin argumentos incluye guías, comandos, permisos MCP y los motivos de los límites locales en mcp.localReasons. Buscar en ui las fichas con command y params para ejecutar efectos con el contexto vigente. Consultar tools/list para los esquemas del adaptador. Los cambios de contrato de parámetros requieren otra versión de recetas en ai:check --base.', verify: 'Comprobar schemaVersion, catalogVersion y consultar getManifest antes de actuar.' },
} satisfies Record<string, Spec>;

export type EditorHandlers = Record<Exclude<keyof typeof specs, 'catalog.get'>, (params: Record<string, unknown>) => unknown>;

export function registerEditorCommands(registry: CommandRegistry, handlers: EditorHandlers) {
  const all = { ...handlers, 'catalog.get': (p:Record<string,unknown>)=>queryCatalog(getEditorCatalog(),p.effect) };
  const disposers = (Object.keys(specs) as (keyof typeof specs)[]).map(id =>
    registry.register({ id, ...specs[id], execute: all[id] }));
  return () => disposers.forEach(dispose => dispose());
}

export function getEditorCatalog() {
  const commands = Object.entries(specs).map(([id, { sample, ...spec }]: [string, Spec]) => ({
    id, ...spec, paramsSchema: spec.paramsSchema ?? {}, example: { commandId: id, params: sample ?? {} },
  }));
  const ui = [
    ...assistedRoutes,
    ...Object.entries(tools).map(([id, entry]) => ({ id: 'tool.' + id, route: 'Barra de herramientas', ...entry, options: controls[id as ToolType], configure: 'canvas.configure', gesture: 'canvas.gesture' })),
    ...Object.entries(shapes).map(([id, title]) => ({ id: 'shape.' + id, route: 'Barra de herramientas → Formas', ...tools.shape, title })),
    ...Object.entries(adjustments).map(([id, steps]) => {
      const type = id as AdjustmentType;
      return { id: 'adjustment.' + id, title: getAdjustmentTypeName(type), steps,
        command:'effects.action', params:{action:'adjustment',kind:id},
        route: type === 'gradient-fill' || type === 'color-fill' ? 'Capas → Nueva capa de ajuste o de relleno' : 'Capa → Nueva capa de ajuste',
        requires: 'Una capa desbloqueada y soporte para capas de ajuste.',
        verify: 'Revisar la capa y sus propiedades. Alternar su visibilidad.',
        defaults: createDefaultAdjustmentData(type), pixelAdjustment: PIXEL_ADJUSTMENT_TYPES.some(t => t === type) };
    }),
    ...FILTER_MENU_CATEGORIES.flatMap(group => group.items.map(type => {
      const f = FILTER_REGISTRY[type];
      return { id: 'filter.' + f.id, title: f.name, route: type === 'camera-raw' ? 'Filtro → Camera Raw' : 'Filtro → ' + group.label,
        ...(type!=='camera-raw' && {command:'effects.action',params:type==='liquify' ? {action:'liquify'} : {action:'filter',kind:type}}),
        requires: isSpecialEffectLayerFilterType(type) ? doc : 'Capa compatible, desbloqueada y opción habilitada.',
        steps: f.description, verify: 'Revisar la previsualización y confirmar el destino antes de aplicar.',
        smartObject: f.supportsSmartObject, destructive: f.supportsDestructive, defaults: f.createDefaultData() };
    })),
    { id:'mcp.session',route:'Panel MCP → Solicitud de acceso',
      ...guide('Autorizar una sesión MCP','Abrir el editor desde el servidor local. Para crear desde Inicio pedir files.create al principio del plan.',
        'Usar session.scan con PNG y eng o spa para proponer cajas y texto. Revisar la transcripción antes de construir. Seleccionar la copia de cromo o desgaste y usar effects.action.retouch en el ciclo visual. Para corregir el color del objeto vectorial seleccionado permitir editing.layers.fillObject. Para comparar fuentes y detectar efectos de un título transcrito añadir analyze:true al elemento de texto. Revisar analysis y las capas propuestas. Para reconstruir desde cero usar session.blueprint con el PNG, revisar las capas, autorizar el plan con blueprintId y ejecutar session.build. Comprobar layerIds y revisar el resultado. Validar la miniatura de referencia y su tolerancia si se proporcionan. Si se pide visual, revisar las correcciones y el máximo de 1 a 12 antes de descargar. Tras cada ajuste pedir review.preview y decidir con session.decide. Revisar solicitante, plan y variantes de tools/list. La edición incluye historial, transformaciones y eliminación de capas. Marcar permisos de lectura, edición o archivos y autorizar. Cancelar o revocar para terminar.',
        'Comprobar paso actual e historial. Otra pestaña requiere una sesión nueva.') },
    { id:'text.separateTypography',command:'effects.action',params:{action:'separateTypography',settings:sampleTypography},
      route:'Propiedades → Texto',
      ...guide('Crear contorno, sombra, bisel y textura','Una capa desbloqueada con un solo texto sin copias vinculadas.',
        'Pulsar Crear contorno, sombra, bisel y textura o Crear cromo líquido y desgaste. Ajustar intensidad y longitud en Propiedades del objeto vinculado. Por comando se puede elegir un subconjunto de settings.',
        'Comprobar dependentLayerIds y ocultar cada copia por separado. Cambiar la frase desde el texto maestro.') },
    { id: 'text.separateTrail', command:'effects.action', params:{action:'separateTrail'}, route: 'Propiedades → Texto sobre trazado',
      ...guide('Crear estela por capas', 'Texto editable sobre trazado, capa desbloqueada.',
        'Pulsar Crear estela por capas. Ajustar los desenfoques inteligentes, la pluma y el semitono por separado.',
        'Editar la frase y verificar las tres estelas. Si había trazo, comprobar también Contorno.') },
  ];
  return structuredClone({ schemaVersion: 1, catalogVersion, mcp:{access,corrections,tools:mcpTools,actions:mcpActions,localReasons,control:mcpControl}, locale: 'es', commands, ui });
}
