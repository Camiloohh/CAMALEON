## Resumen del Cambio

Describe brevemente qué resuelve o añade este Pull Request.

## Tipo de Cambio

- [ ] Corrección de error (`fix`)
- [ ] Nueva funcionalidad (`feat`)
- [ ] Ecosistema de plugins / SDK (`plugin`)
- [ ] Documentación o infraestructura (`docs` / `chore`)

## Verificación Local (Checklist)

- [ ] `npm run typecheck` pasa sin errores
- [ ] `npm run lint` pasa sin errores
- [ ] `npm test` pasa todas las pruebas unitarias
- [ ] `npm run build` compila limpio
- [ ] Si modifica o añade plugins en `examples/plugins/`, `npm run plugin:validate` pasa correctamente
- [ ] Si modifica flujos visuales o del lienzo, probado manualmente o con `npm run test:e2e`

## Seguridad y Permisos

- Sin `innerHTML`, `eval` ni secretos hardcodeados en el código cliente.
- Las nuevas capacidades de plugins respetan la Puerta de Permisos y el Worker sandbox.
