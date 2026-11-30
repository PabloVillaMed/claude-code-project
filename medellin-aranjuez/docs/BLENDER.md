# Modelos 3D con Blender + Claude (blender-mcp)

Claude Code puede abrir, editar y exportar los modelos del juego controlando
Blender a través de [blender-mcp](https://github.com/ahujasid/blender-mcp).

## Piezas

| Pieza | Dónde vive | Qué hace |
| --- | --- | --- |
| Servidor MCP | `.mcp.json` en la raíz (`uvx blender-mcp`) | Claude Code lo arranca solo; le da a Claude las herramientas de Blender. |
| Addon de Blender | `addon.py` del repositorio de blender-mcp | Abre un socket **solo en `localhost:9876`** y ejecuta en Blender lo que pide el servidor. |

Requisitos: Blender 3.0 o superior y [`uv`](https://docs.astral.sh/uv/).

## Puesta en marcha (una vez por PC)

1. Descarga `addon.py` de <https://github.com/ahujasid/blender-mcp>.
2. En Blender: *Edit → Preferences → Add-ons → Install from Disk…*, elige
   `addon.py` y activa **MCP for Blender**.
3. En la vista 3D pulsa `N`, abre la pestaña **BlenderMCP** y pulsa
   **Connect to Claude** (o *Start MCP Server*).
4. Abre Claude Code en la raíz del repositorio y acepta el servidor `blender`
   de `.mcp.json` cuando lo pregunte.

Solo puede haber un cliente MCP conectado al addon a la vez (no lo abras desde
Claude Desktop y Claude Code al mismo tiempo).

## Flujo de trabajo con los modelos

- Los modelos que usa el juego son `.glb` en `public/models/<categoría>/`
  (armas, personajes, utileria, vegetacion, vehiculos). `dist/` es una copia
  generada por el build: **no se edita a mano**.
- Los archivos fuente de Blender (`.blend`) van en `assets-src/<categoría>/`
  con el mismo nombre que el `.glb`. Las copias `*.blend1` están ignoradas.
- Exporta a glTF binario (`.glb`) con *+Y Up*, escala 1 = 1 m, y comprueba el
  peso: los personajes actuales rondan 0,4–0,5 MB.
- Un cambio de modelos = una rama y commits pequeños por categoría
  (por ejemplo `modelos: vehiculos con llantas nuevas`). Prueba el juego en
  local antes de subirlo.

> Versión probada (nov. 2026): Blender 5.3 con el addon **MCP for Blender
> 2.0** (protocolo 17). Para actualizar el addon:
> `uvx mcp-for-blender install-addon` y reactivarlo en Blender.

## Utilería nueva (piezas de calle y de fachada)

Así se hicieron las piezas de la zona piloto (`assets-src/utileria/`:
señales, baranda, jardinera; ver `docs/FACHADAS.md`):

- **Orientación:** Blender trabaja con Z arriba. Al exportar con *+Y Up*, el
  −Y de Blender queda como +Z en el juego, así que el frente de una señal
  mira a −Y en Blender. La base va en z = 0 y el centro de la huella en el
  origen.
- **Niveles de detalle:** las mallas van bajo un vacío llamado `cerca` y,
  opcionalmente, otro `lejos` con la versión reducida (`render/props.js`
  `propTemplate`).
- **Materiales:** pocos. El juego fusiona por material y cada material
  cuesta una llamada de dibujo por trozo de ciudad. Para piezas de varios
  colores, el color va en un atributo de color por vértice (`Col`) conectado
  al *Base Color*, se exporta con `export_vertex_color='MATERIAL'` y queda
  un solo material.
- **UV:** todas las mallas de un mismo material deben tener UV, o ninguna
  (si no, `mergeGeometries` falla). Las mallas hechas con `bmesh` o con
  texto convertido no traen UV: se agrega con `mesh.uv_layers.new()`.
- **Exportar desde un script** después de `open_mainfile`: hay que darle
  contexto (`bpy.context.temp_override(window=…, active_object=…)`).
- **Registro:** ficha en `public/models/utileria/manifest.json` (`file`,
  `use`, `name`, `sources`, `authors`, `license`, `triangles`, `bytes`,
  `extras.size`), fila en `ASSETS-CREDITS.md`, nombre en `PROP_MODELS` y un
  tipo en `SMALL` (`render/props.js`). Si son pocas piezas fijas, con
  `fixed: true` se funden en una malla estática.
- **Comprimir** después de exportar: `node scripts/assets/comprimir.mjs <archivos.glb>`
  (suelda vértices y comprime con meshopt; la araucaria pasó de 285 a 77 KB).
- `scripts/assets/utileria.mjs` regenera el manifest solo con los modelos de
  Poly Haven. Si se vuelve a correr, hay que conservar las fichas de las
  piezas hechas en Blender.

## Seguridad

El addon ejecuta código Python dentro de Blender. Guarda el `.blend` antes de
pedirle cambios grandes a Claude y no abras el puerto 9876 fuera de tu PC.
