# Desarrollo y automatización de CAMALEON

Antes de implementar una función consulta [el plan](docs/Plan-IA-CAMALEON.md) y [el catálogo](docs/ia/Catalogo.md).

1. Identifica la acción de interfaz, el destino, las restricciones, el historial y el resultado observable. Usa los mismos controladores para personas y agentes. No escribas directamente el manifiesto .cami ni sustituyas un documento editable por una imagen plana.
2. Cada función nueva o modificación visible exige una ficha en `src/core/editorCatalog.ts` o en su registro de origen. Incluye ruta, requisitos, pasos, resultado verificable y límites. Documenta parámetros y ejemplos de los comandos. Usa un ID estable. Registra comandos integrados mediante `registerEditorCommands`.
3. Si solo existe una interfaz, documenta el proceso como guía. No anuncies un comando hasta que el editor pueda ejecutarlo. Para retirar una función elimina su ficha y explica la migración en la nota.
4. Ejecuta `npm run ai:generate` y revisa las diferencias en Markdown y JSON. Incluye ambos archivos en el cambio. No los edites a mano.
5. Añade una nota JSON nueva por cambio lógico en `docs/ia/cambios/` siguiendo [el contrato](docs/Plan-IA-CAMALEON.md#contrato-de-documentación). Enumera todas las rutas modificadas, incluidas pruebas y configuración. Reserva `internal` para cambios sin comportamiento visible.
6. Ejecuta `npm run ai:check`, `npm run typecheck`, `npm test` y `npm run build`. Tras el commit ejecuta `npm run ai:check -- --base <SHA-base>` antes de publicar. No omitas un fallo de documentación.
7. Para tutoriales, abre el archivo en el editor, verifica las capas separadas y exporta desde la aplicación. Cambia un elemento en una copia y examina los efectos vinculados. Informa de los pasos pendientes o simulados.
8. Para cada alta o nueva asociación sigue la [fase 8](docs/Plan-IA-CAMALEON.md#fase-8--cobertura-continua). Registra en scripts/ai-coverage.ts pruebas distintas de paridad, rechazo y persistencia o justifica la naturaleza transitoria. Incluye docs/ia/Cobertura.md y docs/ia/cobertura.json al regenerar. La prueba de contrato por ID no demuestra paridad funcional.
