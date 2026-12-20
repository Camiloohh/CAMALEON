# Perfiles de Camera Raw

En **Filtro → Camera Raw → Perfiles**, elige el archivo de cámara y, si corresponde, el del lente. Cada perfil tiene sus propios controles y se puede quitar por separado. El procesamiento es local. El proyecto guarda la tabla de color calculada y las calibraciones ópticas necesarias para reabrir el filtro.

## Color de cámara

- **ICC / ICM** sigue usando LittleCMS. **DCP** comparte el cubo de color de 17 muestras por eje, el control de intensidad y las rutas de CPU y WebGL.
- El lector DCP admite ambos órdenes de bytes, tablas de tono y saturación, tablas de aspecto, curva tonal y compensación de exposición. Trabaja en ProPhoto RGB lineal con las codificaciones de valor lineal y sRGB. Admite uno o dos iluminantes y los espacios RGB integrados.
- **Calibración de sensor** requiere un DNG compatible con datos lineales RGB o mosaico RGGB, balance de blancos AsShotNeutral, tiras de 8 o 16 bits en el directorio principal y niveles simples. Usa ForwardMatrix o la inversa de ColorMatrix con adaptación al blanco D50. En perfiles dobles estima la temperatura a partir del neutro de captura e interpola en temperatura recíproca. La capa intermedia usa RGB de 8 bits. El ajuste preestablecido genérico omite esta matriz específica de la toma.
- **Color RGB** aplica las tablas y la curva a imágenes ya reveladas, incluidas vistas previas JPEG. Para tablas dobles toma como referencia D65. Rechaza los DCP que solo contienen matrices de sensor. No admite perfiles HDR, de tres iluminantes o de más de tres canales.

## Corrección de lente

**LCP** admite perfiles XML/RDF de perspectiva y ojo de pez. La distancia focal EXIF sirve de punto de partida y se puede cambiar dentro del intervalo calibrado. Para muestras repetidas utiliza la apertura y distancia de enfoque disponibles. Interpola las calibraciones en escala logarítmica de distancia focal.

Los controles de distorsión, viñeteado polinómico y aberración cromática lateral aparecen cuando hay datos correspondientes. El perfil sustituye la corrección Lensfun activa para evitar duplicarla. Comprueba que el lente y el formato del sensor correspondan a la toma. Las imágenes ya corregidas pueden quedar sobrecompensadas.

## Referencias y pruebas

- [Adobe, Digital Negative Specification 1.7.1.0](https://helpx.adobe.com/content/dam/help/en/camera-raw/digital-negative/jcr_content/root/content/flex/items/position/position-par/download_section_733958301/download-1/DNG_Spec_1_7_1_0.pdf), perfiles, etiquetas y capítulo 6.
- [RawTherapee, interpretación de modelos LCP](https://sources.debian.org/src/rawtherapee/5.11-2/rtengine/lcp.cc/) y [Lensfun, convertidor LCP](https://github.com/lensfun/lensfun/blob/master/apps/lensfun-convert-lcp).
- Las pruebas usan datos sintéticos en `tests/helpers/adobeProfiles.ts`. Para comprobar perfiles externos se usaron [Canon EOS 250D](https://github.com/RawTherapee/RawTherapee/tree/dev/rtdata/dcpprofiles) y [GoPro HERO6 Black](https://github.com/ChristophWurst/lcp). Los archivos externos no se distribuyen con el editor.
