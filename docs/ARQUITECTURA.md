# Arquitectura del SC Launcher

> Estado verificado: 2026-12-07 · versión `1.18.0`.
> Actualiza este documento cuando cambie el flujo de arranque o se añada un módulo propio.

## Qué es

Fork de [Helios Launcher](https://github.com/dscalzi/HeliosLauncher) (MIT) adaptado a
`servidorcobblemon.es`. Electron + `helios-core`, sin framework de UI: HTML plano en plantillas
`.ejs`, jQuery para los fundidos y JS suelto por pantalla.

La lógica original de Helios se mantiene intacta siempre que se puede. **Todo lo que es nuestro
lleva el prefijo `sc$` (funciones auxiliares) o `sc` (variables y funciones de nivel superior)**, y va
comentado en español explicando *por qué* existe, no qué hace. Esa convención es lo que permite
distinguir de un vistazo el código heredado del propio y hacer merges del upstream sin dolor.

## Mapa de archivos

| Archivo | Responsabilidad |
|---|---|
| [index.js](../index.js) | Proceso principal de Electron. Ventana, auto-updater, ventanas OAuth de Microsoft. |
| [app/assets/js/preloader.js](../app/assets/js/preloader.js) | Se ejecuta antes que la UI: engancha el registro, carga la distribución con límite de tiempo, limpia el directorio de datos. |
| [app/assets/js/registro.js](../app/assets/js/registro.js) | **Propio.** Registro a disco + captura de errores globales. |
| [app/assets/js/sccandado.js](../app/assets/js/sccandado.js) | **Propio.** Candados de fichero (Windows): saber si el juego, el vigilante u otro launcher siguen vivos sin preguntar a Windows por procesos. **Nunca volver a PowerShell, WMI, `tasklist` ni `taskkill`**: los antivirus lo puntúan (1.17.24). Prueba: `node tools/prueba-candados.js`. |
| [app/assets/js/scjuegoabierto.js](../app/assets/js/scjuegoabierto.js) | **Propio.** PID del juego en `<instancias>/sc-juego.pid`: reconoce un Minecraft abierto de una sesión anterior del launcher. |
| [app/assets/js/distromanager.js](../app/assets/js/distromanager.js) | URL de la distribución remota y enganche de la lista firmada. |
| [app/assets/js/sclista.js](../app/assets/js/sclista.js) | **Propio (1.18.0).** Lista de ficheros firmada: baja el puntero, comprueba la firma y la fecha, y solo entonces la lista. Ver [DISTRIBUCION.md](DISTRIBUCION.md) «La lista firmada». Prueba: `tools/prueba-lista.js`. |
| [app/assets/js/configmanager.js](../app/assets/js/configmanager.js) | Configuración del jugador en disco (RAM, cuentas, servidor elegido, `perfilElegido`). |
| [app/assets/js/scsesion.js](../app/assets/js/scsesion.js) | **Propio (1.18.0).** Cifra las sesiones de `config.json` con la cuenta de Windows (`safeStorage`). Solo Windows: en Mac sin firma de Apple saldría el aviso del llavero y en Linux depende del escritorio. |
| [app/assets/js/scripts/uibinder.js](../app/assets/js/scripts/uibinder.js) | `switchView()` — transiciones entre pantallas. Arranque de la UI. |
| [app/assets/js/scripts/uicore.js](../app/assets/js/scripts/uicore.js) | Auto-actualización del launcher + insignia de versión. |
| [app/assets/js/scripts/landing.js](../app/assets/js/scripts/landing.js) | Pantalla principal y botón JUGAR. Desde la 1.18.0 el resto vive en los ficheros de la fila siguiente. |
| `scripts/sc*.js` | Cortados de landing.js: `scfallos` (diagnóstico de errores de arranque), `scinformes` (avisos anónimos), `scrutas` (ruta directa y modo lento), `scprevias` (comprobaciones antes de jugar y parches a `options.txt`), `scdescargajava`, `scarranque` (lanzar el juego), `scnoticiasvista`, `scportada`. **Comparten un solo ámbito global**: el orden de carga está en [landing.ejs](../app/landing.ejs) y un nombre repetido pisa al otro; `npm run lint` avisa de los que no existen. |
| [app/assets/js/scripts/settings.js](../app/assets/js/scripts/settings.js) | Ajustes: mods, **shaders**, **paquetes de recursos**, cuentas, Java, acerca de. |
| [app/assets/js/scripts/overlay.js](../app/assets/js/scripts/overlay.js) | Diálogos superpuestos y selector de versión PRO/LITE. |
| [app/assets/lang/_custom.toml](../app/assets/lang/_custom.toml) | Todos los textos. **Nada de cadenas literales en el JS de UI.** |
| [app/assets/css/rediseno.css](../app/assets/css/rediseno.css) | **Propio.** Diseño v2 de la portada (marcos 9-slice, Inter, unidad `--px`). |
| [app/assets/css/scpantallas.css](../app/assets/css/scpantallas.css) | **Propio.** Diseño v5 (1.16.9) de Ajustes, selector de perfil y de cuenta, avisos (`scTipoAviso()` en overlay.js), puerta de actualización y pantallas de entrada. Va la última y pisa launcher.css; unidad `--u` = 1 px a 1100×700. Nunca `display !important` en contenedores que jQuery oculta. |
| [app/assets/css/scpokenav.css](../app/assets/css/scpokenav.css) | **Propio.** Diseño PokéNav (rama `claude/rework-tienda-a39596`, 22-10): el launcher con la marca de la tienda (carcasa roja, pantalla crema, Silkscreen + Source Sans 3). Va la última de todas y pisa las anteriores; colores en `--pk-*`, recetas de la marca en `E:/RESOURCE-MC/marca-pokenav`. El fondo elegido entra por `--sc-fondo` (lo pone `scfondos.js`). `scskin.css` se carga después en tiempo de ejecución: lo de `#scSkin` lleva `!important`. |
| [app/scentrada.ejs](../app/scentrada.ejs) | **Propio.** Columna izquierda común de bienvenida, tipo de cuenta, login y espera de Microsoft. |

## Desktop profiles

All three IDs connect to the same network. The signed distribution supplies names and descriptions.

| Profile | Resource pack | Minimum / recommended Java heap |
|---|---|---|
| PRO | Full artwork with the complete mod selection | 4 / 6 GiB |
| LITE | Identical SC-Pack.zip with fewer mods | 3 / 4 GiB |
| SUPER LITE | Same resource paths with smaller textures | 2 / 3 GiB |

Automatic memory starts Java at 1 GiB. Before each launch, planRam limits growth using current
available memory, total memory, logical processors and shared graphics. It reserves space for
native memory and the OS and warns if the pack minimum exceeds the remaining budget. A valid
manual configuration stays manual. Settings show estimates because the available memory can change.
For stock automatic Java 21 launches on the two lighter profiles with a 1 GiB initial heap and
a 2–4 GiB maximum, use 2 MiB G1 regions, lower free-space targets and string deduplication.
On Windows only, use the system allocator for LWJGL native buffers in these launches.
Keep stored JVM options intact. Custom options or a manifest allocator opt out of this tuning.
Run node tools/prueba-ram.js to exercise desktop profiles and launch configuration.

El nivel se saca con `screndimiento.nivelDePerfil(id)` («SuperLite» antes que «Lite»); la recomendación
(`perfilRecomendado`) mira RAM, núcleos y la gráfica por WebGL (tamaño máximo de textura, integrada o no), y
`perfilDisponible` elige el más cercano que exista en el manifiesto. Al cerrar el juego, si su `latest.log` (de esa
partida y ese perfil) tiene un error de memoria, se ofrece pasar al perfil más ligero (`scOfrecerPerfilMasLigero`).

All profiles use Minecraft 1.21.1 · Fabric `0.19.3` · Java `>=21 <22`.

**La detección de perfil se hace por el nombre del id**, buscando la subcadena `Lite`. Si algún día
se renombran los ids hay que tocar estos puntos:

- `landing.js` — el aviso de perfil (`sel.includes('Lite')`)
- `settings.js:1734` — el aviso de la pestaña de shaders (`.toLowerCase().includes('lite')`)

### Elección en el primer arranque

Antes se asignaba PRO en silencio. Ahora, si `ConfigManager.getPerfilElegido()` es `false`,
[uibinder.js](../app/assets/js/scripts/uibinder.js) abre el selector 700 ms después de mostrar la
pantalla principal, con textos distintos (`overlay.serverSelectHeaderPrimera` y una pista visible).

La marca se pone **tanto si confirma como si cancela** (`scMarcarPerfilElegido()` en
[overlay.js](../app/assets/js/scripts/overlay.js)): ya se le ha preguntado, no se insiste.

## Flujo de arranque

```
index.js  →  crea ventana (backgroundThrottling:false)
   │
   └─ preloader.js
        ├─ Registro.engancharLoggers()      ← PRIMERO DE TODO, ver más abajo
        ├─ Registro.capturarErroresGlobales()
        ├─ ConfigManager.load()
        └─ DistroAPI.getDistribution()  ── con límite de 30 s ──┐
                                                                │
             éxito ──────────────────────────────────────────┐  │
             timeout → getDistributionLocalLoadOnly()  ──────┤  │
             fallo   → onDistroLoad(null) → error fatal      │  │
                                                             ▼  ▼
                                          uibinder.js · showMainUI()
                                                     │
                                    ¿perfilElegido? ─ no → selector PRO/LITE
                                                     │
                                              landing.js (JUGAR)
```

### Por qué el registro va el primero

Cada módulo de `helios-core` crea su logger **en el momento de ser importado**. Si
`registro.js` no se carga antes que todos, esos loggers ya existen sin transporte a fichero y se
pierde justo lo del arranque, que es lo que se necesita para diagnosticar. Por eso está en las
primeras líneas de `preloader.js`, antes incluso de `configmanager`.

El registro escribe en `<userData>/logs/launcher.log` (2 MB × 3 ficheros rotados, sin códigos de
color para que se pueda abrir con el bloc de notas). Además captura:

- `window.onerror`
- `unhandledrejection` — la causa de la mitad de los bloqueos que hemos encontrado
- `console.error` y `console.warn` del propio launcher

Se abre desde **Ajustes → Ver registro del launcher**.

## Decisiones de diseño que no son obvias

Cada una arregla un fallo real. No las revientes sin entender el porqué.

### `backgroundThrottling: false` ([index.js](../index.js))

Chromium frena los temporizadores cuando la ventana queda tapada (hasta una vez por minuto). Como
las transiciones entre pantallas dependen del final de una animación, el launcher se quedaba a
medias y sin responder en cuanto el jugador se iba a otra aplicación.

### Renderer memory at startup and before play

When the opening shield closes and when the distribution refresh completes,
`scSoltarMemoriaTemporal()` requests an idle callback to release unused Chromium
memory with `webFrame.clearCache()`. Requests that overlap share one callback.
The UI never waits for it. This leaves the disk cache, signed distribution,
sessions and active page intact. Do not repeat it on every focus change or tab
switch. On Windows, a successful handoff to the game watcher still closes the
launcher entirely. Other launches can hide the window until the game exits.

### `switchView()` es idempotente ([uibinder.js](../app/assets/js/scripts/uibinder.js))

Los seis contenedores son hermanos con `height:100%`. Si dos quedan visibles a la vez **se apilan** y
el segundo cae un viewport por debajo, fuera de la vista: pantalla en blanco sin un solo botón.
Pasaba al pulsar dos botones seguidos, porque el de salida sigue siendo clicable mientras se
desvanece.

La solución no confía en que `current` sea lo que de verdad se ve: corta todos los fundidos a medias
(`.stop(true,false)`) y oculta **todos** los contenedores menos el destino. Los callbacks van en
`try/catch` porque un fallo dentro dejaba el launcher con todo oculto.

### Límites de tiempo en todo lo que va por red

Una conexión **cortada** devuelve error enseguida; una **colgada** (wifi de colegio, portal cautivo,
antivirus con inspección SSL) no devuelve nunca. Sin límite explícito, la promesa se queda pendiente
y la pantalla de carga es definitiva. Hay estos:

| Dónde | Límite | Qué hace al agotarse |
|---|---|---|
| `preloader.js` · distribución | 30 s; 120 s si no hay copia local | Usa la copia local; sin ella sigue esperando hasta los 120 s y entonces, error de arranque |
| `landing.js` · refresco de la distribución al pulsar JUGAR (1.7.4) | 15 s | Sigue con la que ya está en memoria; la respuesta tardía se descarta (ni disco ni memoria); si no hay, SC-01 |
| `sclista.js` · puntero y lista firmada, por cada ruta (1.18.0) | 5 s DNS, 5 s conectar, 5 s TLS, 8 s sin datos (20 s la lista), 1 reintento | A los 4 s sin respuesta (o al fallar) pregunta también a la otra ruta; si ninguna, la última lista firmada guardada |
| `parche-helios.js` · cada descarga (`got.stream`) (1.7.4) | 10 s DNS, 15 s conectar, 30 s sin datos | `TimeoutError`, que ahora es reintentable: helios reintenta hasta 10 veces |
| `parche-helios.js` · API de Adoptium (Java) (1.7.4) | 10 s DNS, 15 s conectar, 30 s sin datos | Sin Java que ofrecer: SC-02 |
| `settings.js` · `scConTiempoLimite()` en el login de Microsoft | 60 s | Error y vuelta a la pantalla anterior |
| `authmanager.js` · `scConReintento()` en los 4 POST del login (el GET del perfil lo reintenta got) | 2 reintentos (1 s y 2,5 s) | Solo fallos pasajeros; el canje del código o del refresh_token, solo si no llegó a salir |
| `settings.js` · botón cancelar de la pantalla de espera | 1,5 s | Red de seguridad si la ventana OAuth ya no existía |

La copia local hay que pedirla **a mano** en el timeout: `helios-core` solo la intenta cuando la
descarga *falla*, y aquí la hemos cortado nosotros, así que ese camino no llega a ejecutarse.

Desde la 1.18.0 la copia local es la última lista **firmada** (`lista-firmada.json` + `.bin`). Un `distribution.json`
suelto, como el que deja un launcher anterior, no vale: sin red y sin lista firmada guardada, sale el error de arranque.

Dos parches de `tools/parche-helios.js` sostienen esto. El 10 hace que el aviso de error del proceso que descarga llegue
también en Mac y Linux. El 11 arregla `got` 11 con el Node de Electron 43: si no se llegaba a conectar, no reintentaba y
dejaba un error suelto (`ERR_SOCKET_CLOSED_BEFORE_CONNECTION`). Lo cubre `tools/prueba-reintentos.js`.

### La pantalla de espera tiene salida

Antes solo había un spinner: la única forma de salir era que el proceso principal respondiera al
cerrarse la ventana de Microsoft. Si esa ventana se abría detrás del launcher o en otro monitor, el
jugador se quedaba encerrado. Ahora hay un botón de cancelar que manda `MSFT_OPCODE.CANCEL`
([ipcconstants.js](../app/assets/js/ipcconstants.js)) y `scVistaVueltaEspera` recuerda a dónde volver.

### Modo conexión lenta ([landing.js](../app/assets/js/scripts/landing.js) · [tools/parche-helios.js](../tools/parche-helios.js))

`helios-core` descarga con 15 conexiones a la vez. En routers de operadora flojos, PLC o
repetidores eso tumba la red entera: a un jugador se le caían el cable y el wifi cada vez que el
launcher descargaba (1.6.3). Bajarlo para todos haría lenta la descarga de quien no tiene el
problema, así que:

- `tools/parche-helios.js` (se aplica en `postinstall`) hace que `DownloadEngine` lea
  `SC_DESCARGAS_PARALELAS`, y con `SC_MODO_LENTO=1` reintenta también los cortes de red
  (ECONNRESET, ETIMEDOUT, ENOTFOUND…) con 4 s de pausa. Si una versión nueva de `helios-core` no
  casa con el parche, el `npm install` **falla**: mejor eso que un parche que no se aplica en silencio.
- `dlAsync` pasa esas variables al proceso hijo con `spawnReceiver(env)`: 15 en modo normal, 3 en lento.
- Si la descarga falla por un corte de red en modo normal, se activa el modo lento **solo en ese PC**
  (`<launcher>/sc-conexion.json`), se espera 5 s y se reintenta sola, antes que la ruta directa.
  Caduca a los 30 días para volver a probar a toda velocidad.

### Descargas propias ([tools/helios/ScDescarga.js](../tools/helios/ScDescarga.js), 1.18.0)

Sustituye la cola de `helios-core` desde el parche 9 de [tools/parche-helios.js](../tools/parche-helios.js):

- La cola de helios era cuadrática: con ~14.000 ficheros la barra se quedaba quieta unos 45 s antes de empezar.
- Cada fichero que ya está, idéntico, en el otro perfil se **copia** del disco en vez de bajarlo (PRO y LITE comparten casi todo).
- Lo bajado se comprueba con su MD5. Si llega dañado se vuelve a bajar, hasta 3 veces; si sigue mal, `SC_HASH` (ver
  [ERRORES.md](ERRORES.md), SC-04). Antes se daba por bueno y el juego fallaba al abrir.

### Versión de Electron

Windows, Linux y Mac normal: **Electron 43** (desde la 1.18.0). No se salta a la 44 sin más: deja fuera macOS 12 y quita
`clipboard` de las páginas, que usan `scfallos.js` e `scinformes.js` para copiar el informe. Electron solo mantiene sus
tres últimas versiones: mirar la fecha de fin de la 43 en <https://endoflife.date/electron> y preparar el salto antes.
Mac con Catalina: Electron 32.3.3 para siempre (Node 20): nada de funciones de Node más nuevas en el código del launcher.

### Error fatal de arranque ofrece reintentar

La causa más habitual es un corte pasajero de conexión. Antes la única salida era cerrar y volver a
abrir a mano; ahora el botón principal hace `reload()` y el secundario cierra.

## Desarrollo

```bash
npm install
npm start          # modo desarrollo
npm run comprueba  # lint + pruebas; pasa solo antes de dist:win:firmado y en cada subida a GitHub
npm run dist:win   # instalador de Windows en dist/
```

Desde Electron 42 `npm install` ya no baja el programa: si `npm start` dice que falta, `npx install-electron`.

Node.js 22. El instalador de Windows se compila y firma en el PC de Felix; los de Mac y Linux, en GitHub Actions —
ver [DISTRIBUCION.md](DISTRIBUCION.md).

## Documentos hermanos

- [PAQUETES-Y-SHADERS.md](PAQUETES-Y-SHADERS.md) — paquetes de recursos, shaders y parches a `options.txt`
- [DISTRIBUCION.md](DISTRIBUCION.md) — cómo se genera y publica el modpack y el instalador
- [ERRORES.md](ERRORES.md) — códigos SC-01 … SC-12 para soporte
- [distro.md](distro.md) y [MicrosoftAuth.md](MicrosoftAuth.md) — documentación heredada de Helios (upstream)
