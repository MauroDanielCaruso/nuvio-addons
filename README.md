# Addons para Nuvio

Addons propios para [Nuvio](https://github.com/tapframe) (compatibles con Stremio), publicados como
archivos estáticos en GitHub Pages. No hace falta ningún servidor prendido.

| Addon | Qué hace | URL para instalar |
|---|---|---|
| `iptv-ar` | TV en vivo desde [mi lista M3U](https://github.com/MauroDanielCaruso/iptv) | `https://maurodanielcaruso.github.io/nuvio-addons/iptv-ar/manifest.json` |

En Nuvio: agregar la URL del `manifest.json` en la sección de addons.

## Cómo funciona

El protocolo de addons de Stremio son pedidos `GET` a rutas `.json`
(`/manifest.json`, `/catalog/...`, `/meta/...`, `/stream/...`). Si el contenido no depende de lo que
escriba el usuario, esas respuestas se pueden generar de antemano: eso hace `scripts/build.js`.

El workflow `.github/workflows/pages.yml` construye y publica `dist/`:

- en cada push a `main`,
- cada 30 minutos (para tomar los cambios de las fuentes, como la lista M3U),
- a mano (`workflow_dispatch`) o desde otro repo (`repository_dispatch` tipo `rebuild`).

Limitación: no hay búsqueda por texto libre (necesitaría un servidor). Los filtros por género sí andan.

## Desarrollo

```bash
npm run build                 # genera dist/
npm run serve                 # genera y sirve en http://localhost:8080
```

Probar en Nuvio con `http://<ip-de-tu-pc>:8080/iptv-ar/manifest.json` (misma red).

## Agregar un addon nuevo

1. Crear `addons/<nombre>/build.js` que exporte `async build({ write })`.
2. Llamar a `write('ruta/relativa.json', objeto)` por cada respuesta del protocolo, empezando por
   `manifest.json`, y devolver `{ name, summary }`.
3. Queda publicado en `/<nombre>/manifest.json` y listado en la página índice.

Ver `addons/iptv-ar/` como ejemplo.
