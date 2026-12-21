# Auditoría de gestión de color

## Flujo recomendado

Elige un perfil de trabajo en **Nuevo proyecto**. Para web, sRGB es el punto de partida. Para una imagen etiquetada, comprueba el perfil detectado. Si vas a mezclar fuentes, selecciona la conversión al espacio de trabajo. Camaleon usa esa política en instalaciones nuevas y respeta las preferencias guardadas.

**Asignar perfil** cambia la interpretación de las muestras. **Convertir a perfil** recalcula las muestras para conservar la apariencia dentro de la gama de destino. La simulación de impresión y los avisos de gama afectan a la vista. Al exportar para web, activa la conversión a sRGB. Para entregar en otro espacio, elige el perfil de salida e incrústalo.

## Resultados

| Etapa | Problema encontrado | Corrección y verificación |
| --- | --- | --- |
| Importación | Dos ICC con el mismo nombre podían pasar por idénticos. Una imagen sin etiqueta podía quedar en sRGB dentro de un documento P3. | Se comparan los bytes de los perfiles. La política de archivos sin etiqueta se aplica antes de convertir. El rojo sRGB puro da aproximadamente 234, 51, 35 en Display P3. |
| Nuevo documento | El selector solo ofrecía dos espacios. Se repetía la decodificación al cambiar de destino. | Utiliza el catálogo integrado y los ICC RGB guardados. Los píxeles originales se convierten al confirmar. |
| Capas | Una segunda conversión podía aplicar de nuevo el ICC de origen. | El ICC asignado se distingue del incrustado original, incluso en proyectos antiguos convertidos. Se preservan alfa y metadatos de cámara. |
| Vista | Rec.709 omitía la transformación de pantalla. La caché de texturas identificaba perfiles por un prefijo compartido. | Se aplica la curva de Rec.709 y se renueva la textura al cambiar la tabla. El resultado de la tabla de pantalla se etiqueta como sRGB. |
| Prueba de color | La ruta alternativa podía enviar al monitor valores del dispositivo simulado. | La ruta RGB integrada vuelve del espacio de prueba al de pantalla. LittleCMS recibe la opción de simular el papel. |
| Lienzo | ImageData podía interpretar muestras P3 como sRGB. | Lecturas y escrituras usan el espacio real del contexto en las rutas de superficies, trabajadores y exportación. |
| Salida | TIFF ignoraba la conversión seleccionada y podía omitir el ICC integrado. | TIFF de 8 bits comparte la conversión de PNG, JPEG y WebP. La prueba de navegador compara los píxeles y el ICC de dos archivos descargados. En documentos de alta precisión EXR parte del compuesto lineal. AVIF utiliza sRGB cuando el navegador admite su codificación. |

El motor reutiliza LittleCMS con muestras RGB de 16 bits durante la conversión y conserva el alfa por separado. Si el motor no está disponible, la ruta de matrices y curvas se limita a perfiles integrados reconocibles. Una conversión que requiere un ICC ausente o ilegible devuelve un error.

## Profundidad y HDR

En **Nuevo proyecto → Bits por canal**, elige 8, 16 o 32 bits. Una imagen TIFF de 16 bits enteros propone 16. Un TIFF flotante o un EXR propone 32, incluso si el archivo utiliza HALF. En un documento abierto, usa **Imagen → Tamaño de imagen → Color y HDR**. La exposición se expresa en pasos EV. Con +1 EV se duplica la intensidad lineal y con −1 EV se reduce a la mitad. El ajuste afecta al compuesto y se conserva al guardar.

| Destino | Qué conserva |
| --- | --- |
| Proyecto `.cami` | Capas, muestras originales por bloque, profundidad, exposición y ajuste de vista. Las superficies de alta precisión usan CTIL v2. Esta versión también abre CTIL v1. |
| TIFF 16 | Enteros entre 0 y 65535 en el perfil de salida. Permite ICC y compresión ZIP sin pérdida. |
| TIFF 32 | RGB lineal flotante con valores negativos y por encima del blanco. Al incrustar el perfil, su curva es lineal. |
| EXR | Compuesto RGB lineal con primarias sRGB, en HALF o FLOAT. Usa FLOAT para conservar la precisión de 32 bits. |
| PNG, JPEG, WebP y AVIF | Vista SDR de 8 bits. En documentos de 32 bits se puede comprimir suavemente la parte alta del rango. |

**Comprimir luces en vista SDR** adapta el resultado a pantalla desde el 75 % del blanco. No afecta las muestras guardadas en el proyecto ni las exportaciones flotantes. Al pasar a enteros se recortan los valores fuera del intervalo. La reducción a 8 bits también restablece la exposición. Guarda el proyecto de alta precisión antes de reducirlo.

### Motor y compatibilidad

- La superficie de 16 bits guarda enteros con la curva del espacio de trabajo. La de 32 bits guarda valores lineales flotantes. El alfa se maneja por separado. La composición en ambos modos trabaja en luz lineal y divide en bandas las escenas simples grandes.
- El pincel y el borrador conservan las muestras al terminar el trazo. Deshacer y rehacer restauran los bloques anteriores. Se conservan la precisión de giros y reflejos, el remuestreo, la rasterización de capas de imagen y la combinación. Al combinar, la exposición global queda editable.
- Brillo y contraste, niveles y curvas reutilizan sus funciones continuas. Camera Raw aplica perfil DCP HDR, balance de blancos y exposición global y local antes de preparar la vista. Para entradas superiores al blanco, Camaleon normaliza por el canal máximo al consultar el cubo DCP y repone la intensidad. Es una aproximación para el dominio limitado del cubo.
- Para el flujo flotante usa los espacios RGB integrados. La ruta de 16 bits puede transformar ICC con LittleCMS sin cuantizar el alfa. Los perfiles de trabajo personalizados y las fuentes flotantes con primarias distintas a las declaradas requieren verificación externa. El lector EXR supone primarias sRGB. Mantiene la convención de alfa recto del editor.
- TIFF admite la primera imagen del directorio clásico en RGB o gris, con alfa opcional, tiras o bloques, canales juntos o separados, ambos órdenes de bytes, muestras enteras de 8 y 16 bits y flotantes de 16 y 32 bits. Lee sin compresión, PackBits, LZW (5) y Deflate (8 y 32946), con predicción horizontal entera o flotante. No incluye BigTIFF, JPEG interno, CMYK ni documentos multipágina. EXR admite líneas RGB/RGBA sin compresión, ZIP y ZIPS.
- En pruebas externas, 24 TIFF generados por LibTIFF coincidieron muestra a muestra con TIFFReadScanline. Se contrastó EXR HALF con la biblioteca OpenEXR 3.1 en los tres modos de lectura. Las pruebas de Chromium incluyen guardado y reapertura del proyecto y comparación numérica de los archivos exportados.

Referencias técnicas de [TIFF 6.0, secciones 13 y 14](https://www.itu.int/itudoc/itu-t/com16/tiff-fx/docs/tiff6.pdf), [LibTIFF](https://libtiff.gitlab.io/libtiff/functions/TIFFSetField.html), [OpenEXR](https://openexr.com/en/latest/TechnicalIntroduction.html) y [estructura de bloques EXR](https://openexr.com/en/latest/OpenEXRFileLayout.html).

## Límites y prioridades

1. **Herramientas pendientes.** Los efectos espaciales heredados, parte de Camera Raw, los estilos, el texto y los vectores aún usan etapas RGBA8. Algunos modos de fusión limitan el intervalo. Las máscaras usan cobertura de 8 bits. Las herramientas antiguas pueden cuantizar los canales que modifican. Un archivo de 8 bits no recupera detalle al aumentar su profundidad.
2. **Capas con perfiles diferentes.** La política de conservar mantiene las muestras y el perfil de origen. La composición no transforma automáticamente cada capa en cada fotograma. Conviene convertir las capas a un espacio común. Las tablas de Camera Raw se calculan para el espacio de trabajo activo. Si se cambia, vuelve a cargar el perfil.
3. **Dispositivos.** La salida gestionada de pantalla utiliza sRGB y depende del navegador y del sistema. Quedan pendientes la visualización HDR nativa del monitor y una ruta CMYK nativa. La simulación de papel requiere un perfil adecuado.
4. **Validación fotográfica.** Las pruebas sintéticas comprueban las funciones y las etiquetas. Para evaluar fidelidad con una cámara concreta hace falta una carta medida bajo las tres luces y una comparación colorimétrica con el revelado de referencia.

## Pruebas reproducibles

```sh
node --import tsx --test src/utils/colorManagement/pipeline.test.ts src/filters/dcpHdr.test.ts src/engine/highPrecision.test.ts src/utils/codecs/tiffCompression.test.ts src/utils/codecs/codecs.test.ts
npm run build
npm run test:e2e -- tests/e2e/colorProfiles.spec.ts tests/e2e/cameraRaw.spec.ts tests/e2e/hdr.spec.ts
```
