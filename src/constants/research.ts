export interface OpenSourceCandidate {
  name: string;
  category: string;
  license: string;
  active: boolean;
  technologies: string;
  strengths: string;
  limitations: string;
  suitabilityForCamaleon: string;
  roleInCamaleon: string;
}

export const OPEN_SOURCE_EVALUATION: OpenSourceCandidate[] = [
  {
    name: 'Fabric.js (v6)',
    category: 'Manipulación de objetos, Canvas 2D, SVG',
    license: 'MIT (Permisiva, uso comercial libre)',
    active: true,
    technologies: 'HTML5 Canvas 2D, TypeScript, SVG DOM Parser/Serializer',
    strengths:
      'Controladores de selección interactivos, serialización JSON nativa, importación/exportación SVG fidedigna, filtros WebGL/2D integrados, soporte para texto editable.',
    limitations:
      'Pesado para composición multicapa compleja si no se desacoplan las capas; manipulación de píxeles a bajo nivel (pinceles de retoque con texturas complejas) requiere buffers personalizados.',
    suitabilityForCamaleon: 'Muy alta para manipulación vectorial y renderizado híbrido.',
    roleInCamaleon: 'Inspiración principal para el modelo de objetos vectoriales interactivos, transformadores y serialización SVG.',
  },
  {
    name: 'Konva.js / react-konva',
    category: 'Árbol de nodos Canvas 2D interactivo',
    license: 'MIT',
    active: true,
    technologies: 'Canvas 2D, Stage/Layer/Shape architecture',
    strengths:
      'Excelente rendimiento con miles de nodos gráficos estáticos y animados, transformadores integrados, jerarquía por capas bien estructurada.',
    limitations:
      'No tiene parser SVG nativo que conserve trazados Bézier editables punto a punto; carece de motor de pinceles rasterizados avanzados.',
    suitabilityForCamaleon: 'Media; excelente para diagramas pero limitada para edición fotográfica profunda.',
    roleInCamaleon: 'Referencia para la jerarquía Stage/Layer y el aislamiento de redibujado en OffscreenCanvas.',
  },
  {
    name: 'Paper.js',
    category: 'Geometría vectorial y curvas Bézier',
    license: 'MIT',
    active: false,
    technologies: 'Canvas 2D, Vector Math Engine, Boolean operations',
    strengths:
      'El motor matemático Bézier más avanzado de JavaScript; operaciones booleanas reales (unión, diferencia, intersección) en trazados.',
    limitations:
      'Mantenimiento irregular, tamaño grande, acoplado al runtime propio "PaperScript", sin soporte para filtros de imagen o capas raster.',
    suitabilityForCamaleon: 'Alta para el subsistema de pluma Bézier y operaciones booleanas vectoriales.',
    roleInCamaleon: 'Base algorítmica para cálculo de tangentes, curvas cúbicas y transformaciones de nodos Bézier.',
  },
  {
    name: 'PixiJS (v8)',
    category: 'Renderizado acelerado WebGL / WebGPU',
    license: 'MIT',
    active: true,
    technologies: 'WebGL 2.0 / WebGPU, Shaders GLSL/WGSL',
    strengths:
      'Rendimiento masivo en GPU (60fps con millones de sprites), shaders de filtros en tiempo real ultrarrápidos.',
    limitations:
      'Orientado a videojuegos; carece de modelo vectorial de curvas Bézier editables y tipografía vectorial limpia para impresión.',
    suitabilityForCamaleon: 'Excelente como backend de aceleración de filtros, pero excesivo para MVP ligero.',
    roleInCamaleon: 'Arquitectura preparada para conectar shaders GLSL en Web Workers en fases avanzadas.',
  },
  {
    name: 'SVG-Edit',
    category: 'Editor vectorial SVG completo para web',
    license: 'MIT',
    active: true,
    technologies: 'SVG DOM directo, JavaScript',
    strengths:
      'Genera y edita SVG puro estándar sin transformarlo en bitmap; soporte para formas, textos, degradados y trazados.',
    limitations:
      'Arquitectura de código histórica con deuda técnica; manipulación DOM directa que colapsa con documentos complejos y carece de edición rasterizada.',
    suitabilityForCamaleon: 'Media; útil para exportación SVG estándar pero inadecuado como núcleo híbrido.',
    roleInCamaleon: 'Referencia para especificación de etiquetas y atributos SVG exportables.',
  },
  {
    name: 'Penpot',
    category: 'Suite de diseño vectorial abierta (Figma open source)',
    license: 'MPL 2.0 (Mozilla Public License)',
    active: true,
    technologies: 'ClojureScript, WebGL, SVG, Rust / WebAssembly',
    strengths:
      'Arquitectura profesional de nivel mundial para documentos vectoriales, componentes, tipografía y diseño colaborativo.',
    limitations:
      'Proyecto inmenso acoplado a un backend completo y stack ClojureScript; no es una librería que se pueda embeber en un paquete npm simple.',
    suitabilityForCamaleon: 'Excelente referencia arquitectónica para el modelo de datos de documentos gráficos.',
    roleInCamaleon: 'Inspiración para el sistema de capas, propiedades y panel de diseño UI.',
  },
  {
    name: 'OpenRaster (.ora) / ZIP Container',
    category: 'Formato abierto de intercambio multicapa',
    license: 'Estándar abierto (OpenRaster Specification)',
    active: true,
    technologies: 'ZIP container + stack.xml/manifest.json + PNG buffers',
    strengths:
      'Usado por Krita, GIMP, MyPaint y Paint.NET para guardar proyectos multicapa sin depender de formatos propietarios como .PSD.',
    limitations: 'Históricamente basado en XML; para web es más idóneo un manifiesto JSON estructurado.',
    suitabilityForCamaleon: 'Máxima para la persistencia de archivos .camaleon.',
    roleInCamaleon: 'Estructura exacta adoptada para el formato de archivo editable .camaleon (ZIP + JSON + PNG).',
  },
];

export const ARCHITECTURE_RECOMMENDATION = {
  title: 'Arquitectura Modular Híbrida de Camaleon',
  summary:
    'En lugar de atar la aplicación a un único framework monolítico que comprometa la edición rasterizada o vectorial, Camaleon adopta una arquitectura de motores desacoplados coordinados por un Document State Manager centralizado:',
  subsystems: [
    {
      name: '1. Modelo de Documento y Capas (Core Document Model)',
      description:
        'Estructura de datos tipada en TypeScript donde cada capa tiene tipo explícito ("raster", "vector", "text", "adjustment"), modos de composición global ("multiply", "screen", etc.), opacidad, visibilidad y bloqueo.',
    },
    {
      name: '2. Motor de Composición y Renderizado Multicapa',
      description:
        'Canvas 2D de alta precisión con buffers OffscreenCanvas para capas rasterizadas y capa SVG superpuesta para elementos vectoriales interactivos. Mantiene el redibujado quirúrgico y óptimo.',
    },
    {
      name: '3. Motor Rasterizado y Pinceles',
      description:
        'Trazos con interpolación de puntero, borrador de composición alfa, algoritmo de Flood Fill (bote de pintura) 4-way con tolerancia cromática Euclidean, y muestreador de color cuentagotas.',
    },
    {
      name: '4. Motor Vectorial y Pluma Bézier',
      description:
        'Trazados paramétricos con puntos de ancla y manejadores tangentes Bézier (handleIn, handleOut). Formas primitivas (rectángulo, elipse, polígonos, estrellas, líneas) y textos vectoriales escalables exportables a SVG estándar.',
    },
    {
      name: '5. Pipeline de Ajustes y Curvas Tonales',
      description:
        'Manipulación directa de ImageData mediante Lookup Tables (LUTs) de curvas polinómicas suaves, ajustes de brillo, contraste, saturación, tono, balance y filtros de convolución (desenfoque y enfoque).',
    },
    {
      name: '6. Persistencia y Contenedor .camaleon',
      description:
        'Basado en la filosofía OpenRaster: contenedor comprimido ZIP (JSZip) con manifest.json de metadatos/geometría vectorial, imágenes PNG para capas de píxeles y miniatura de previsualización thumbnail.png.',
    },
  ],
};
