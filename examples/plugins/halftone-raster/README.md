# Trama de Semitono (`halftone-raster`)

Plugin de código abierto bajo licencia **Apache-2.0** para **Camaleon Studio (SDK v2)**.

## Capacidades

- Contribuye el filtro raster **Semitono Editorial (SDK)**.
- Permite ajustar el tamaño de celda (`4–24 px`), color de tinta, color de papel o conservación del matiz original.
- Solo solicita `pixels:read` y `pixels:write`.

## Validación y empaquetado local

```bash
npm run plugin:validate -- examples/plugins/halftone-raster
npm run plugin:pack -- examples/plugins/halftone-raster
```
