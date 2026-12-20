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
| Salida | TIFF ignoraba la conversión seleccionada y podía omitir el ICC integrado. | TIFF comparte la conversión de PNG, JPEG y WebP. La prueba de navegador compara los píxeles y el ICC de dos archivos descargados. EXR general parte de sRGB y pasa a luz lineal. AVIF utiliza sRGB cuando el navegador admite su codificación. |

El motor reutiliza LittleCMS con muestras RGB de 16 bits durante la conversión y conserva el alfa por separado. Si el motor no está disponible, la ruta de matrices y curvas se limita a perfiles integrados reconocibles. Una conversión que requiere un ICC ausente o ilegible devuelve un error.

## Límites y prioridades

1. **Precisión de extremo a extremo.** Las superficies del editor y el compuesto siguen siendo RGBA8. Un TIFF de 16 bits de salida no recupera precisión perdida. El [EXR de Camera Raw](CAMERA_RAW_PROFILES.md) permite extraer el resultado HDR del perfil antes de adaptar la imagen al lienzo SDR.
2. **Capas con perfiles diferentes.** La política de conservar mantiene las muestras y el perfil de origen. La composición no transforma automáticamente cada capa en cada fotograma. Conviene convertir las capas a un espacio común. Las tablas de Camera Raw se calculan para el espacio de trabajo activo. Si se cambia, vuelve a cargar el perfil.
3. **Dispositivos.** La salida gestionada de pantalla utiliza sRGB y depende del navegador y del sistema. Quedan pendientes la visualización HDR nativa, la composición de alta precisión y una ruta CMYK nativa. La simulación de papel requiere un perfil adecuado.
4. **Validación fotográfica.** Las pruebas sintéticas comprueban las funciones y las etiquetas. Para evaluar fidelidad con una cámara concreta hace falta una carta medida bajo las tres luces y una comparación colorimétrica con el revelado de referencia.

## Pruebas reproducibles

```sh
node --import tsx --test src/utils/colorManagement/pipeline.test.ts src/filters/dcpHdr.test.ts
npm run build
npm run test:e2e -- tests/e2e/colorProfiles.spec.ts tests/e2e/cameraRaw.spec.ts
```
