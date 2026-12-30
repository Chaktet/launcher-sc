# SC Launcher · guía para agentes

> Router slim. El detalle está en `docs/`. No cargues todo: lee solo lo que pida la tarea.

Launcher oficial de `servidorcobblemon.es`. Fork de [Helios Launcher](https://github.com/dscalzi/HeliosLauncher)
(MIT) en Electron. Versión actual: mira `version` en [package.json](package.json).

**GitHub muestra la rama `main` por defecto** (es la que ve y descarga la gente, y la que enlaza Certum). Al subir,
sube `master` y `main` juntas: `git push origin master master:main` (Felix 18-10: `main` se quedó en la 1.7.2 un mes).

Infra del ecosistema: `E:\cobblemon-web\infra\INFRA-MAP.md` (del 22/05/2026, verifica antes de fiarte).

## Qué leer según la tarea

| Tarea | Lee |
|---|---|
| Cualquier cosa del launcher | [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md) |
| Paquetes de recursos, shaders, `options.txt`, teclas | [docs/PAQUETES-Y-SHADERS.md](docs/PAQUETES-Y-SHADERS.md) |
| Un jugador reporta un fallo con código SC-XX | [docs/ERRORES.md](docs/ERRORES.md) |
| Publicar modpack o instalador | [docs/DISTRIBUCION.md](docs/DISTRIBUCION.md) |

`docs/distro.md` y `docs/MicrosoftAuth.md` son heredados de Helios (upstream), no nuestros.

## Repos hermanos

| Ruta | Qué es |
|---|---|
| `E:\PROYECTOS-MC\sc-distribution` | Los ficheros reales del modpack (root de Nebula) |
| `E:\PROYECTOS-MC\sc-nebula` | Generador de `distribution.json` |
| `E:\PROYECTOS-MC\rpacks` | Paquetes de recursos sueltos, antes de entrar en la distribución |
| `E:\cobblemon-web` | Portal web + doc de infra. Worktree (rama `cobblemon/main`) del repo principal `E:\PROYECTOS-VERTIX\SAAS-VERTIX` |

## Convenciones

- **Prefijo `sc$` / `sc`** en todo lo que es nuestro. Sin prefijo = código heredado de Helios; tócalo
  lo mínimo para que los merges del upstream sigan siendo posibles.
- **Comentarios en español explicando el *porqué***, no el qué. Cada parche raro arregla un fallo
  real; si quitas el comentario, el siguiente lo revierte por "limpieza".
- **Cero cadenas literales de UI en el JS.** Todo a [_custom.toml](app/assets/lang/_custom.toml) vía
  `Lang.queryJS()`.
- **`sc$escapeHtml()` siempre** antes de meter algo en `innerHTML`: nombres de fichero elegidos por el
  jugador y datos remotos incluidos.
- Commits en español.

## Reglas duras

- **Windows web downloads stay frozen at 1.17.24** (Felix, 2026-12-30). Keep both permanent
  filenames immutable. A signature, an update release or a bandwidth saving does not authorize a
  replacement. Never suggest rotating them to save a download. See [distribution](docs/DISTRIBUCION.md).
- **Test the actual signed Windows installer** (2026-12-30). Before promotion, exercise a clean install
  and upgrades from the frozen installer and previous release with stale Start and Desktop links.
  Verify process path, version and data. After promotion, use the public updater and reopen from Start.
  Check the update offer clears. Test low-memory windowed Java startup alongside fullscreen.
- **Fondos del launcher: solo se publica un fondo que Felix haya validado** (Felix, 18-10-2026). El catálogo
  `launcher/fondos/fondos.json` de OVH-A tiene hoy solo **Valle Cobblemon** (`valle-2026-10`). Los fondos de
  `diseno-v*` (las rondas anteriores rechazadas) NO se publican. Para probar el selector con varios fondos, usa un
  catálogo local en una carpeta de datos aparte (`--user-data-dir`), nunca el de producción. Un fondo publicado se
  pone solo a todos los jugadores (`app/assets/js/scfondos.js`): nombre de fichero nuevo por fondo y sha256 en el
  catálogo.
- **No reiniciar ni tocar servidores de Minecraft de producción sin un "sí, reinicia" textual del usuario.**
  Desconecta a los jugadores; OVH-A aloja además el proxy Velocity, el Lobby y Hoenn.
- **`options.txt` no se toca con el juego abierto.** Minecraft lo reescribe entero al cerrarse y se
  pierde el cambio. Comprueba `sc$juegoAbierto()` antes de cualquier escritura. Ver
  [docs/PAQUETES-Y-SHADERS.md](docs/PAQUETES-Y-SHADERS.md).
- **No reemplaces un `.zip` del pack conservando el nombre.** Apache los sirve `immutable` con
  un año de caché: jugadores y Cloudflare seguirían dando el viejo. Versiona el nombre del fichero.
  Ver [docs/DISTRIBUCION.md](docs/DISTRIBUCION.md).
- **Publicar mods o pack = cambiar `distribution.json` Y firmarla** con
  `node E:/RESOURCE-MC/herramientas/firma-lista.js <distribution.nuevo.json>`. Sin la firma no llega a los launchers
  1.18.0 o posteriores. Ver [docs/DISTRIBUCION.md](docs/DISTRIBUCION.md) «La lista firmada».
- **Como mucho una versión del launcher por semana**, salvo urgencia (no se puede jugar o entrar, seguridad, pérdida de
  datos). Felix 07-12-2026.
- **Este repositorio es público.** `historial.md` no se sube (está en `.gitignore`; `commit.mjs` lo guarda en un
  repositorio local aparte, `.git/privado`). Nada de IP de servidores, claves ni rutas de acceso en docs o scripts.
- Al añadir un código de error nuevo, actualiza la tabla de [docs/ERRORES.md](docs/ERRORES.md): es la
  que usa soporte.

## Trampas conocidas

- **PRO y LITE tienen listas de mods distintas** (103 vs 61). Un cambio en el pack casi siempre hay
  que hacerlo dos veces.
- **El perfil se detecta por la subcadena `Lite` en el id del servidor.** Renombrar los ids rompe dos
  sitios; están listados en [docs/ARQUITECTURA.md](docs/ARQUITECTURA.md).
- **`options.txt` va sin hash en la distribución**: cambiarlo solo afecta a instalaciones nuevas. A
  los jugadores existentes hay que llegar con un parche desde el launcher.
- Test a fresh client and an existing installation for every change affecting installation or updates.
- **El vhost de descargas es el *default server* de Apache en OVH-A**, no tiene el `ServerName` real.
  Añadir otro vhost antes que `packs.conf` rompe las descargas sin tocar nada del launcher.

## Compilar

```bash
npm install
npm start          # desarrollo
npm run comprueba  # lint + pruebas, antes de cada commit
npm run dist:win   # instalador en dist/
```
