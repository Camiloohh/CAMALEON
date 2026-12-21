# Perfiles de Camera Raw

En **Filtro → Camera Raw → Perfiles**, elige el archivo de cámara y, si corresponde, el del lente. Cada perfil tiene sus propios controles y se puede quitar por separado. El procesamiento es local. El proyecto guarda la tabla de color calculada y las calibraciones ópticas necesarias para reabrir el filtro.

## Color de cámara

- **ICC / ICM** sigue usando LittleCMS. **DCP** comparte el cubo de color de 17 muestras por eje, el control de intensidad y las rutas de CPU y WebGL.
- El lector DCP admite ambos órdenes de bytes, tablas de tono y saturación, tablas de aspecto, curva tonal y compensación de exposición. Trabaja en ProPhoto RGB lineal con las codificaciones de valor lineal y sRGB. Admite uno, dos o tres iluminantes en los espacios RGB integrados.
- **Calibración de sensor** requiere un DNG compatible con datos lineales RGB o mosaico RGGB, balance de blancos AsShotNeutral, tiras de 8 o 16 bits en el directorio principal y niveles simples. Usa ForwardMatrix o la inversa de ColorMatrix con adaptación al blanco D50. En perfiles dobles estima la temperatura a partir del neutro de captura e interpola en temperatura recíproca. La capa intermedia usa RGB de 8 bits. El ajuste preestablecido genérico omite esta matriz específica de la toma.
- **Color RGB** aplica las tablas y la curva a imágenes ya reveladas, incluidas vistas previas JPEG. Toma como referencia el blanco del espacio de trabajo, D50 o D65. Rechaza los DCP que solo contienen matrices de sensor. Se admiten tres canales de cámara.

### Tres iluminantes

El panel muestra el peso de cada calibración, en el orden del archivo. Para DNG se estima el blanco a partir del neutro de captura. Se combinan las matrices y las tablas HSV con los mismos pesos, según la temperatura recíproca y el matiz. Los iluminantes personalizados admiten coordenadas xy o una distribución espectral integrada con el observador CIE 1931 de 2°. Se rechazan los conjuntos incompletos. Los pesos se calculan al cargar el DCP. Los controles de temperatura y matiz del filtro son correcciones posteriores.

### HDR

Un perfil que declara `ProfileDynamicRange` en modo HDR utiliza un cubo RGB lineal de 32 bits flotantes por canal. Las tablas con eje de valor y la curva se evalúan con la codificación reversible de DNG. La cifra junto a HDR expresa el máximo orientativo del perfil respecto al blanco de referencia. No limita la salida.

- **Comprimir luces en SDR** aplica una transición suave desde el 75 % del blanco, común a los tres canales. Al desactivarla se recorta la vista SDR. El proyecto conserva el cubo flotante en ambos casos.
- **EXR lineal · Perfil y exposición** exporta la superficie original de la capa a resolución nativa, con intensidad de perfil, exposición y balance de blancos. Usa primarias sRGB lineales, muestras FLOAT y alfa sin premultiplicar. Excluye los demás ajustes, máscaras, transformaciones y composición.
- En documentos de 16 y 32 bits, la exportación del perfil lee las muestras de alta precisión. Para incluir capas, máscaras y exposición del documento usa **Exportar → EXR** o **TIFF → 32 bits**. El panel de Camera Raw conserva una previsualización SDR. Los archivos de 8 bits y el revelado DNG básico siguen limitados por la precisión de entrada.

Consulta también la [auditoría de gestión de color](COLOR_MANAGEMENT.md).

## Corrección de lente

**LCP** admite perfiles XML/RDF de perspectiva y ojo de pez. La distancia focal EXIF sirve de punto de partida y se puede cambiar dentro del intervalo calibrado. Para muestras repetidas utiliza la apertura y distancia de enfoque disponibles. Interpola las calibraciones en escala logarítmica de distancia focal.

Los controles de distorsión, viñeteado polinómico y aberración cromática lateral aparecen cuando hay datos correspondientes. El perfil sustituye la corrección Lensfun activa para evitar duplicarla. Comprueba que el lente y el formato del sensor correspondan a la toma. Las imágenes ya corregidas pueden quedar sobrecompensadas.

## Referencias y pruebas

- [Adobe, Digital Negative Specification 1.7.1.0](https://helpx.adobe.com/content/dam/help/en/camera-raw/digital-negative/jcr_content/root/content/flex/items/position/position-par/download_section_733958301/download-1/DNG_Spec_1_7_1_0.pdf), perfiles, etiquetas y capítulo 6.
- [Adobe DNG SDK](https://helpx.adobe.com/camera-raw/digital-negative.html), referencia para la interpolación en temperatura y matiz. Tablas numéricas de `dng_temperature.cpp` y `dng_xy_coord.cpp` (Adobe Systems Incorporated). [Observador estándar CIE 1931](https://doi.org/10.25039/CIE.DS.xvudnb9b), CIE 018:2019, tabla 6.
- [RawTherapee, interpretación de modelos LCP](https://sources.debian.org/src/rawtherapee/5.11-2/rtengine/lcp.cc/) y [Lensfun, convertidor LCP](https://github.com/lensfun/lensfun/blob/master/apps/lensfun-convert-lcp).
- Las pruebas usan datos sintéticos en `tests/helpers/adobeProfiles.ts`. Los casos HDR y triples son sintéticos. Para comprobar perfiles externos SDR y LCP se usaron [Canon EOS 250D](https://github.com/RawTherapee/RawTherapee/tree/dev/rtdata/dcpprofiles) y [GoPro HERO6 Black](https://github.com/ChristophWurst/lcp). Los archivos externos no se distribuyen con el editor.
