# Distribución: modpack e instalador

> Estado verificado: 2026-08-03, inspeccionando el servidor en vivo (solo lectura).

Hay dos cosas que se publican y siguen caminos distintos:

| Qué | Se genera con | Acaba en |
|---|---|---|
| **El modpack** (`distribution.json` + mods + packs) | Nebula → `sc-distribution` | `descargas.servidorcobblemon.es/launcher/` |
| **El instalador** (`SC-Launcher-setup.exe`) | `npm run dist:win:firmado` (Certum); Mac y Linux, GitHub Actions | Releases de GitHub + `descargas.servidorcobblemon.es/` |

Actualizar el modpack **no** requiere publicar un launcher nuevo, y al revés. Son ciclos
independientes, y conviene tener claro por qué, porque es una confusión fácil:

| Canal | Qué transporta | ¿Versión nueva del launcher? |
|---|---|---|
| `distribution.json` → `descargas.servidorcobblemon.es` | Mods, paquetes de recursos, configs, `options.txt` | **No** |
| electron-updater → releases de GitHub | El launcher en sí: código, imágenes, `.ejs`, CSS | **Sí** |

El contenido llega **sin publicar nada**: en cada arranque
[preloader.js](../app/assets/js/preloader.js) descarga el `distribution.json` de la URL fija de
[distromanager.js](../app/assets/js/distromanager.js), **sin mirar qué versión de launcher es**. Al
pulsar Jugar, `verifyFiles()` compara el MD5 de cada fichero contra esa lista y `download()` se trae
lo que no cuadre ([landing.js](../app/assets/js/scripts/landing.js)). Así que un jugador con la 1.5.2
instalada recibe el pack nuevo igual que uno con la última.

Desde la 1.7.0 el hash no se recalcula en cada arranque: tras un hash correcto se guarda tamaño +
fecha + hash esperado de cada fichero en `<userData>/sc-cache-validacion.json`, y un fichero que no
ha cambiado se da por bueno sin leerlo. **Cambiar el MD5 de un módulo en la distribución sigue
forzando la comprobación y la descarga**: el hash esperado forma parte de la clave. La caché se
tira sola tras cualquier fallo del juego o del arranque y al reparar. El parche vive en
[tools/parche-helios.js](../tools/parche-helios.js) y [tools/helios/ScCacheValidacion.js](../tools/helios/ScCacheValidacion.js).

Lo que **sí** exige versión nueva es tocar el propio launcher — y eso incluye el fondo
`app/assets/images/backgrounds/0.jpg`, que por convención es la portada del pack vigente.

### La lista firmada (desde la 1.18.0)

**Publicar = cambiar `distribution.json` Y firmarla.** Los launchers 1.18.0 o posteriores no leen `distribution.json`:
leen `launcher/lista.json` (403 bytes: huella, tamaño, fecha, Java y firma) y, si la huella cambió,
`launcher/listas/<sha256>.bin` (la misma lista comprimida, 1,4 MB). Así nadie que entre en el servidor de descargas
puede meter un programa en el PC de los jugadores: la clave privada solo está en el PC de Felix.

```bash
# justo después de que el script de publicación cambie distribution.json, con el fichero que montaste TÚ
node E:/RESOURCE-MC/herramientas/firma-lista.js <distribution.nuevo.json>
node E:/RESOURCE-MC/herramientas/firma-lista.js --estado    # FIRMADA / SIN FIRMAR (sale con 3)
```

- Imprime cada fichero que cambia frente a la última lista firmada. **Hay que leerlo**: tienen que ser tus cambios.
- **Nunca** se firma una lista bajada del servidor: sería firmar lo que haya puesto un intruso. Si hace falta una base
  limpia, `--baja <fichero>` da la última firmada, ya comprobada.
- Un script que edita la lista **publicada** comprueba antes que es la firmada: `firma-lista.js --base <bajada.json>`
  (sale con 3 si no). Sin ese paso firmaría también lo que otro hubiera metido en ella.
- Sin firmar no se rompe nada, pero los launchers nuevos se quedan en la lista anterior. Lo avisan el hook `firma-falta`
  al terminar la conversación y el vigilante `mc-monitor` a Felix si pasa una hora.
- **Volver atrás:** publicar la `distribution.json` antigua y firmarla otra vez. El launcher rechaza una fecha de firma
  más vieja que la que ya tiene, no un contenido más viejo.
- `distribution.json` se sigue publicando igual: la usan los launchers anteriores y las descargas sin launcher.
- El Java de Windows va dentro de la firma; la herramienta comprueba antes su huella contra la de Adoptium. Si es idéntico al de la
  última lista firmada (nombre, tamaño y SHA-256) no vuelve a preguntar (Felix 24-12: Adoptium apagó su API por un incidente de
  seguridad y no se podía firmar nada). Un Java distinto sigue exigiendo la respuesta de Adoptium.
- **Clave:** `~/.sc-secrets/launcher-ed25519.pem` (copia en el respaldo diario). Si se pierde, hay que sacar una versión
  del launcher con otra clave pública en `sclista.js`; hasta instalarla, los jugadores siguen con la última lista firmada.

---

## 1. El modpack

### Piezas

| Ruta | Qué es |
|---|---|
| `E:\PROYECTOS-MC\sc-nebula` | [Nebula](https://github.com/dscalzi/Nebula), el generador de `distribution.json` |
| `E:\PROYECTOS-MC\sc-distribution` | El *root*: los ficheros reales del modpack |
| `E:\PROYECTOS-MC\rpacks` | Paquetes de recursos sueltos, antes de entrar en la distribución |

Configuración de Nebula (`sc-nebula/.env`):

```properties
ROOT=E:\PROYECTOS-MC\sc-distribution
BASE_URL=https://descargas.servidorcobblemon.es/launcher/
```

`BASE_URL` es lo que se escribe dentro de `distribution.json` como prefijo de descarga de cada
módulo. **Si cambia el dominio de descargas, se cambia aquí y se regenera** — no vale editar el JSON
a mano.

### Estructura del root

```
sc-distribution/
├─ distribution.json                     ← lo que consume el launcher (generado)
├─ news.xml                              ← RSS de novedades
├─ servericon.png
├─ meta/distrometa.json                  ← rss (editable a mano)
├─ schemas/                              ← generados por Nebula
├─ repo/                                 ← Fabric loader, intermediary, ASM… (generado)
└─ servers/
   ├─ ServidorCobblemon-1.21.1/          ← PRO
   │  ├─ servermeta.json                 ← nombre, RAM, dirección, versión de Fabric
   │  ├─ fabricmods/
   │  │  ├─ required/                    ← obligatorios
   │  │  ├─ optionalon/                  ← opcionales, activados de fábrica
   │  │  └─ optionaloff/                 ← opcionales, desactivados de fábrica
   │  ├─ libraries/
   │  └─ files/                          ← se vuelca tal cual en la raíz de la instancia
   │     ├─ options.txt
   │     ├─ servers.dat                 ← sin hash: solo se instala si falta
   │     ├─ config/
   │     ├─ shaderpacks/                 ← se distribuye vacía
   │     └─ resourcepacks/               ← paquetes oficiales
   ├─ ServidorCobblemonLite-1.21.1/      ← LITE, misma estructura
   └─ _retirados/                        ← lo que se ha sacado del pack (no lo lee Nebula)
```

⚠️ Los paquetes de recursos cuelgan de **`files/resourcepacks/`**, no de `resourcepacks/` a la altura
del perfil. Todo lo que hay en `files/` se copia a la raíz de la instancia del jugador.

Las tres carpetas de `fabricmods/` son **la única forma** de marcar un mod como opcional. Un mod en
`required/` no se puede desactivar desde Ajustes.

### Regenerar

```bash
cd E:\PROYECTOS-MC\sc-nebula
npm run start -- generate distro
```

Para probar en local antes de publicar, se instala una copia en la carpeta de datos del launcher:

```bash
npm run start -- generate distro distribution_dev --installLocal
```

Nebula calcula los MD5 de cada fichero. **Ese hash es lo que hace que el launcher actualice.**

### La excepción: `options.txt`, `servers.dat` y `config/sodium-options.json`

Están en `untrackedFiles` de los `servermeta.json` (`config/sodium-options.json` solo en LITE, que es
el único perfil que lo distribuye):

```json
"untrackedFiles": [
  { "appliesTo": ["files"], "patterns": ["options.txt", "downloads/**", "servers.dat", "config/sodium-options.json", "config/emotecraft.json", "config/malilib.json", "..."] }
]
```

`config/emotecraft.json` (los dos perfiles, desde el 2026-10-04) lleva la rueda de emotes ya rellena
(10 páginas de 8). Va sin hash para que la rueda que se monte cada jugador no se le borre en cada
arranque. Los emotes en sí van en `files/emotes/sc/` (formato binario `.emotecraft` + icono `.png`),
**con** hash: son nuestros y se actualizan solos. No van en ningún resourcepack: Emotecraft 2.4.12 solo
lee su carpeta `emotes/`. Cómo se montan: [tools/emotes/README.md](../tools/emotes/README.md).

`servers.dat` y `sodium-options.json` los reescriben Minecraft y Sodium en cada partida: con MD5 no
cuadraban nunca y el launcher los volvía a descargar en CADA arranque (hasta la 1.7.0). No metas en
la distribución con hash ningún fichero que el juego reescriba.

Desde el 04-11-2026 van también sin hash los ajustes que el jugador puede cambiar dentro del juego:
`sodium-extra-options.json` (LITE y SUPER LITE), `inventoryprofiles.json` y `soundphysics.properties` (PRO) y
`malilib.json` y `toomanyplayers.json` (todos). Un cambio en ellos solo llega a instalaciones nuevas.
Desde el 01-12-2026 también `DistantHorizons.toml` (PRO): trae solo los valores ligeros nuestros (`threadRunTimeRatio`,
`overdrawPrevention`, calidad, radio 128, `SINGLE_PASS`, sin cave culling y calidad vertical `HIGH` desde la 1.17.28);
DH completa el resto según el PC (número de hilos, memoria), por eso no se distribuye el fichero entero. A las
instalaciones existentes les llega una vez por `scdhajuste.js` (marcador `.sc-dh-ajuste-2`; cambiar un valor = subir
el número del marcador), con los mismos valores.
Siguen con hash a propósito, por ser técnicos o de protección: `lithium.properties`, `modernfix-mixins.properties`
y `immediatelyfast.json`. ImmediatelyFast y ModernFix reescriben el suyo al arrancar, así que se
descargan en cada JUGAR (pocos KB).

`files/downloads/` (el pack del servidor pre-sembrado, 132,6 MB) se retiró el 24-09-2026 a
`servers/_retirados/`: el servidor ya no manda pack y sc-lockserver lo rechaza. Para aplicar estos
cambios a un `distribution.json` sin regenerar con Nebula: `node tools/distro_arranque_rapido.js <json> --aplicar`.

Sin hash → **se instala la primera vez y nunca se sobrescribe**. Es intencionado: si no, cada
actualización le borraría al jugador sus ajustes de vídeo, sus teclas y sus paquetes activos.

La consecuencia es que **cambiar `options.txt` en la distribución solo afecta a instalaciones
nuevas**. Para arreglar a los jugadores que ya existen hay que parchear desde el launcher — es
exactamente lo que hacen `scCorregirTeclasEnConflicto()`, `scApagarNarradorUnaVez()` (27-11: el narrador que encendía la
pantalla de accesibilidad de la primera partida; desde ese día el options.txt lleva `narrator:0`,
`onboardAccessibility:false` y `guiScale:3`) y `sc$activarPacksOficialesNuevos()`,
explicados en [PAQUETES-Y-SHADERS.md](PAQUETES-Y-SHADERS.md).

### Checklist para tocar el modpack

1. Meter/quitar el `.jar` o el `.zip` en la carpeta que toca, en **cada perfil** que corresponda.
   Recuerda que PRO y LITE tienen listas distintas (103 vs 61 mods).
2. ¿Es un mod opcional? Decide `optionalon` u `optionaloff`.
3. ¿Es un paquete de recursos oficial nuevo? No hay que tocar el launcher: se auto-activa solo.
4. ¿Choca alguna tecla del mod nuevo? Revisa `SC_TECLAS_EN_CONFLICTO`.
5. **Validar el pack**: `node tools/validar_pack.js <pack-descomprimido> --mod <Cobblemon-fabric-*.jar>`.
   Si sale NO APTO, comprueba antes si el fallo ya venía en la versión publicada — un defecto heredado
   no bloquea, uno nuevo sí. Sin `--mod` no se comprueban las referencias de los resolvers.
6. Regenerar con Nebula.
7. **Reponer el `?v=`**: `node tools/romper_cache_pack.js <versión>`. Nebula lo borra siempre.
   Para los que no cambian (Cobblemon, el pack si no se toca), copiarlos de lo publicado:
   `node tools/reponer_v.js <distribution publicado> <distribution nuevo> --aplicar` (avisa si el MD5 cambió).
8. Subir (⚠️ ver más abajo).
9. Probar con un cliente limpio **y** con uno ya existente — los fallos de actualización solo salen
   en el segundo caso.
10. ¿Alguna región **fuerza** el pack desde su `server.properties`? Ese gana al del launcher. Ver
   abajo.

### El pack que fuerza cada región (`server.properties`)

Además del pack que instala el launcher, **cada región puede enviar el suyo al entrar**, con
`resource-pack=` y `resource-pack-sha1=`. Ese manda mientras el jugador está conectado, y se sirve
desde `packs.vertix.lat`, que no tiene nada que ver con `descargas.servidorcobblemon.es` ni con el
`?v=` de la distribución.

Lo que había el 2026-09-16, con el launcher instalando ya la 3.2.18:

| Región | Servidor | Forzaba |
|---|---|---|
| Hub / Lobby | OVH-A `/home/ubuntu/Lobby/` | `SC-3.2.9.zip` |
| Kanto | OVH-B `/home/ubuntu/Kanto/` | `SC-3.2.10.zip` |
| Kalos | OVH-C `/home/ubuntu/KalosFabric/` | `SC-3.2.10.zip` |
| Hoenn | OVH-A `/home/ubuntu/HoennFabric/` | `SC-3.2.9.zip` |

Las tres primeras se vaciaron a petición del owner (`resource-pack=` y `resource-pack-sha1=` en
blanco, con copia `.bak-sinpack-*` al lado). **`server.properties` solo se lee al arrancar: no hay
efecto hasta que se reinicie esa región.**

⚠️ Si se vuelve a usar, hay que actualizar URL y `sha1` en CADA región con CADA versión del pack
(`herramientas/set_pack_region.py`, en RESOURCE-MC, lo hace con respaldo). Un `sha1` que no cuadre, o
un zip que el juego no sepa cargar, deja al jugador sin ningún paquete: ver
[PAQUETES-Y-SHADERS.md](PAQUETES-Y-SHADERS.md).

---

## 2. El instalador

Flujo en [.github/workflows/build.yml](../.github/workflows/build.yml), sobre `windows-latest`:

1. Dispara en push a `master`/`main`, en tags `v*`, o a mano (`workflow_dispatch`).
2. `npm ci` + `npx electron-builder --win --x64 --publish never`.
3. Sube `dist/*.exe`, `*.blockmap` y `latest.yml` como artefacto **sin firmar**.
4. Si existe el secreto `SIGNPATH_API_TOKEN`, manda el artefacto a SignPath
   (proyecto `sc-launcher`, política `release-signing`) y publica el firmado.

**A día de hoy los pasos de firma se saltan**: SignPath Foundation aún no ha aprobado el proyecto,
el secreto no existe y `SIGNPATH_CONFIGURADO` evalúa a `false`. El flujo sigue siendo válido; el
`.exe` de CI sale sin firmar. **Las releases se compilan y firman en local** con `npm run dist:win:firmado` (ver abajo); el artefacto de CI no se publica.

**La release se publica a mano** (`--publish never` es deliberado): el `.exe` firmado se sube después.

### Firma con el certificado Certum (desde 2026-10-19)

Certificado **Certum Open Source Code Signing in the cloud**, `CN=Open Source Developer Félix Pareja Valdivia`,
válido del **2026-10-19 al 2027-10-19** (renovar antes), huella `BCC98A0B2259C3B97404980830D97999981DB769`. La
clave privada vive en la nube de SimplySign; Windows solo la ve con **SimplySign Desktop conectado** (código de la
app SimplySign del móvil de Felix + PIN). Por eso la firma va en un config aparte,
[electron-builder.firmado.yml](../electron-builder.firmado.yml), que hereda del principal: `npm run dist:win` y
GitHub Actions siguen compilando sin firmar.

1. Felix conecta SimplySign Desktop; `pwsh -File tools/comprueba-certificado.ps1` debe listar el certificado con
   `ConClave: True`. **Ojo: eso NO prueba que la sesión esté abierta** (06-11): el certificado sigue en el almacén con
   la sesión caducada y signtool falla igual con «No certificates were found… The following certificates were
   considered: Certum Code Signing 2021 CA». Ese error = pedir a Felix que entre en SimplySign Desktop, no otra causa.
2. `npm run dist:win:firmado` en lugar de `npm run dist:win`, **desde PowerShell** (desde Git Bash signtool no ve el
   certificado: «No certificates were found», 02-11) (firma solo SHA-256, sello de tiempo de Certum). Si
   SimplySign no está conectado falla con `Cannot find certificate BCC98A…`.
   Antes, `$env:ELECTRON_BUILDER_CACHE='E:\cache\electron-builder'`. En un PC nuevo, si falla con «Cannot create symbolic
   link» (07-12), no es la firma: `winCodeSign-2.6.0.7z` trae enlaces de Mac que Windows no deja crear. Se descomprime a
   mano con `node_modules/7zip-bin/win/x64/7za.exe x <7z> -oE:/cache/electron-builder/winCodeSign/winCodeSign-2.6.0 "-xr!darwin"`.
   SimplySign Desktop se baja de https://support.certum.eu/en/cert-offer-software-and-libraries/
3. **`node tools/comprueba-publisher.js`** (sale con 1 → NO publicar): firma `Valid` y que el `publisherName` de
   `dist/win-unpacked/resources/app-update.yml` sea EXACTAMENTE el CN del firmante, sin caracteres rotos.
   Desde PowerShell 7 falla con «Get-AuthenticodeSignature … el módulo no pudo cargarse» (el `powershell.exe` 5 que
   lanza hereda el `PSModulePath` de pwsh): `Remove-Item Env:PSModulePath` antes de llamarlo (17-11).
   Primera release firmada: **1.16.16** (19/10/2026), verificada también descargándola por Cloudflare.

Al firmar, electron-builder escribe `publisherName` en `app-update.yml`: a partir de la primera versión firmada,
electron-updater **rechaza** actualizaciones que no vengan firmadas con ese mismo nombre (compara el CN exacto).
Desde entonces todas las releases tienen que salir firmadas (y una renovación debe mantener el mismo CN).

> ⛔ **Incidente 21/10/2026.** De la 1.16.16 a la 1.16.18 electron-builder sacó el nombre del certificado leyendo la
> salida de PowerShell con la codificación equivocada y grabó `F�lix` en vez de `Félix`. Esos launchers rechazan
> TODA actualización (`ERR_UPDATER_INVALID_SIGNATURE`; el jugador ve «No se pudo descargar la actualización»).
> Arreglo: `publisherName` fijo en `electron-builder.firmado.yml` (1.16.19) y el paso 3. Los ~140 jugadores que
> pasaron por esas versiones tienen que instalar la 1.16.19 a mano UNA vez («Descargar el launcher desde la web»
> abre la release, cuyas notas lo explican; novedad `2026-10-20-launcher-1.16.19`). No hay forma de arreglarlo desde
> fuera: la comprobación la hace el launcher viejo con su propio `app-update.yml`.
> **Arreglo automático (21/10, aprobado por Felix):** el mod `sc-avisos-cliente` 1.2.0 (`ArreglaActualizador`), al abrir
> el juego, corrige SOLO ese nombre en `%LOCALAPPDATA%\Programs\SC Launcher\resources\app-update.yml`; la próxima vez
> que el jugador abre el launcher, se actualiza solo (probado en el PC de Felix). Cuenta en `SC-94 x=arreglado`.
> Desde la 1.16.19 el error del actualizador queda en `launcher.log` («Fallo de actualización [código]: …»).
> **Por qué el 1.2.0 no bastaba (21/10, reproducido en `E:/tmp/launcher-urgente` con el 1.16.18 publicado):**
> electron-updater lee `app-update.yml` UNA vez al arrancar (`configOnDisk`, perezoso) y lo guarda en memoria. Mientras
> se juega, el launcher espera escondido en la bandeja; al cerrar el juego vuelve EL MISMO proceso, que sigue rechazando
> la 1.16.19, y la puerta sale otra vez cada 5 min o al volver a la ventana (`update-available` pone
> `scPuertaSinActualizar=false`), bloqueando JUGAR aunque le dieran a «Jugar sin actualizar». Abrir el launcher otra
> vez solo trae al frente ese proceso. Medido: mismo proceso tras el arreglo → error de firma; reiniciado → «Signature
> validated» y la 1.16.19 lista en 6 s. **Mod 1.2.1** (`ReiniciaLanzador` + `AyudanteReinicio`): si el launcher que
> lanzó el juego arrancó ANTES de la última escritura del `app-update.yml`, una JVM pequeña (`javaw` del propio juego,
> solo el jar del mod) espera a que se cierre el juego, cierra ese launcher y lo vuelve a abrir con los mismos
> argumentos; un aviso en el juego lo explica. Un launcher arrancado después del arreglo nunca se toca. Probado
> separado y sin separar (`launchDetached`), y que una segunda partida ya no reinicia nada. Un primer borrador con
> PowerShell oculto por WMI se descartó: Defender tiene una regla que bloquea procesos creados por WMI (Codex).
> **Ojo al probar actualizaciones:** un launcher aislado con `--user-data-dir` instala igual en la carpeta del
> registro (la de verdad); bloquea `scPuertaInstalar`/`scInstalarAhora` por CDP antes de que llegue a «lista» y mata
> cualquier `*setup*` que salga de la carpeta de prueba (el 21/10 se reinstaló así la 1.16.19 del PC de Felix).
> Además, una descarga ya validada en `sclauncher-updater/pending` se acepta sin volver a comprobar la firma: bórrala
> entre pruebas.
> **Jugadores que vuelven (1/11/2026).** Quien no ha abierto el juego desde el 21/10 sigue con el launcher roto: el arreglo
> del mod actúa solo al abrir el juego, y «Reintentar» no puede funcionar. Su botón de la web abre la release más reciente
> de GitHub, que es lo único que se puede cambiar para ellos: **cada release lleva arriba el aviso con el enlace al `.exe`
> estable** (`tools/aviso-launcher-viejo.md`, `node tools/notas-release.js`; paso 3b de abajo).
> **1.16.20 (21/10):** «Jugar sin actualizar» dura hasta cerrar el launcher. `autoDownload` va a `false` y la descarga la
> arranca `index.js` en `update-available`, salvo para la versión saltada (`skipVersion` por IPC; llega
> `update-skipped` y la insignia dice «Actualización pendiente · pulsa para reintentar»). Reintentar, el botón de
> Ajustes y la insignia la borran. Probado con un feed `generic` local (`E:/tmp/launcher-urgente/tools/feed.js`) y un
> `app-update.yml` de prueba: saltar → 3 comprobaciones sin bajar nada; insignia → vuelve a bajar; versión más nueva →
> puerta; firma buena → «lista». Codex: arreglados un error síncrono de `downloadUpdate` y la descarga que termina
> tras saltarla (ya no tapa JUGAR; se instala al cerrar).

### `latest.yml` y la auto-actualización

El launcher se auto-actualiza con `electron-updater`, que lee `latest.yml` del feed de releases de
GitHub. Al publicar hay que subir **los tres** ficheros — `.exe`, `.blockmap` y `latest.yml`. Si
falta `latest.yml`, nadie recibe la actualización; si falta el `.blockmap`, la descarga diferencial
se cae y baja el instalador entero.

Subir la versión en [package.json](../package.json) es lo que dispara todo.

### Cada cuánto se publica

**Como mucho una versión por semana**, con todo lo que haya listo, salvo algo urgente: que no se pueda jugar o entrar, un
fallo de seguridad o la pérdida de datos de un jugador (Felix, 07-12-2026). Cada versión obliga a todos a descargar
~100 MB y empieza de cero la reputación del fichero en los antivirus. Mods, packs y textos no necesitan versión.

### Publicar una versión, paso a paso

```bash
# 1. subir version en package.json, commit y push (master y main)
# 2. los de Mac y Linux, en GitHub (desde la 1.18.0 NO se compilan en cada subida: hay que pedirlo)
gh workflow run build.yml -R Chaktet/launcher-sc --ref master
# 2b. Windows, firmado, desde PowerShell con SimplySign Desktop conectado (pasa antes lint y pruebas)
npm run dist:win:firmado

# 3. release de GitHub con los TRES ficheros (es lo que alimenta el auto-update)
gh release create vX.Y.Z --repo Chaktet/launcher-sc \
  --title "SC Launcher X.Y.Z" --notes-file notas.md \
  dist/SC-Launcher-setup-X.Y.Z.exe \
  dist/SC-Launcher-setup-X.Y.Z.exe.blockmap \
  dist/latest.yml

# 3b. el aviso para los launchers 1.16.16-1.16.18 arriba de las notas (obligatorio: sale con 1 si falta)
node tools/notas-release.js vX.Y.Z --aplica && node tools/notas-release.js vX.Y.Z

# 4. el .exe al VPS: SOLO el versionado (SC-Launcher-setup-X.Y.Z.exe), que el VPS baja de GitHub.
#    ⛔ Los estables (SC-Launcher-setup.exe y -1.0.0.exe) están CONGELADOS en la 1.17.24 (Felix 02-11 en la 1.17.15;
#    renovados el 07-11 a la 1.17.22 porque la 1.17.15 se atasca con la marca de vigilante huérfana, y el 17-11 a la
#    1.17.24, la primera sin PowerShell/tasklist/taskkill; chattr +i; copias de las anteriores en
#    /home/ubuntu/_backups/launcher-exe-congelado-1.17.15/ y -1.17.22/). Para que gane reputación NO se cambia en
#    semanas: las versiones siguientes del launcher llegan por la actualización automática, no por este enlace.
#    los antivirus y Microsoft aprueban por fichero exacto. Quien lo instala se actualiza solo al abrirlo. No se
#    renuevan sin que Felix lo pida (entonces: sudo chattr -i, renovar, sudo chattr +i y volver a mandarlo a los antivirus).

# 5. la entrada para jugadores en «Novedades del servidor» (launcher/novedades.json)
node E:/RESOURCE-MC/herramientas/anade_novedad.js --tipo launcher --version X.Y.Z \
  --titulo "..." --punto "..."
```

`servidor/novedades.json` es la copia maestra de esas novedades (la publica y la comprueba el
script; ver «Release notes for players» en `E:/PROYECTOS-MC/CLAUDE.md`). Cada actualización que
notan los jugadores lleva su entrada: packs, móvil, mods y plugins, launcher.

Comprobación de que el auto-update lo ve:

```bash
curl -sL https://github.com/Chaktet/launcher-sc/releases/latest/download/latest.yml
```

Las notas van **en español y orientadas al jugador**, no al desarrollador: qué le cambia, no qué
función se tocó. Mira las de la 1.5.7, 1.5.8 y 1.5.9 como referencia.

> Antes de publicar, confirma que lo que has cambiado ha entrado en el empaquetado. Los recursos van
> dentro de `dist/win-unpacked/resources/app.asar`; se puede leer su cabecera y comparar el tamaño de
> la entrada con el del fichero fuente.

### Mac y Linux (desde la 1.17.8)

Se compilan **solo en GitHub Actions** (`build-mac` en `macos-latest`, `build-linux` en `ubuntu-latest`; gratis porque
el repo es público). Cada ejecución prueba además la actualización de Mac de punta a punta
([tools/prueba-actualiza-mac.js](../tools/prueba-actualiza-mac.js)) y que el AppImage arranca, con y sin el bloqueo
del sandbox. Si una prueba falla, no se publica.

| Sistema | Ficheros (nombre SIN versión, a propósito) | Actualización |
|---|---|---|
| Mac Apple (arm64) e Intel (x64) | `SC-Launcher-mac-<arch>.dmg` (instalar), `.zip` (actualizar), `latest-mac.yml` | Propia: [scactualizamac.js](../app/assets/js/scactualizamac.js). Squirrel.Mac exige firma de Apple (99 $/año) y el .app va con firma ad hoc. Si el .app no se puede sustituir (abierto desde el .dmg o desde Descargas), la puerta ofrece el .dmg a mano. |
| Linux x64 | `SC-Launcher-linux.AppImage`, `latest-linux.yml` | La de electron-updater (sustituye el AppImage). |

- **Primera instalación en Mac:** macOS lo bloquea por no estar notarizado; Ajustes del Sistema → Privacidad y
  seguridad → «Abrir igualmente». Las actualizaciones no vuelven a preguntar (lo que baja el launcher no lleva la marca
  de cuarentena).
- **Linux, sandbox:** Ubuntu 24.04+ impide el sandbox de Electron dentro de un AppImage y el launcher moría al abrir.
  [build/afterpack.js](../build/afterpack.js) mete un script de arranque que añade `--no-sandbox` SOLO cuando el kernel
  lo bloquea (decisión de Felix, 26-10-2026).
- **Publicar:** la release de GitHub lleva los ficheros de Windows (firmados en local) **y** los de Mac y Linux del
  artefacto de CI del mismo commit: sin `latest-mac.yml` / `latest-linux.yml` esos jugadores no se actualizan.

```bash
gh run download <run-id> -R Chaktet/launcher-sc -n instalador-mac -D dist/ci
gh run download <run-id> -R Chaktet/launcher-sc -n instalador-linux -D dist/ci
gh release upload vX.Y.Z -R Chaktet/launcher-sc dist/ci/*.dmg dist/ci/*.zip dist/ci/*.blockmap \
  dist/ci/latest-mac.yml dist/ci/SC-Launcher-linux.AppImage dist/ci/latest-linux.yml
```

- **Mac Intel con macOS 10.15 Catalina (desde 02-11-2026):** el Electron normal pide macOS 12, así que el trabajo
  `build-mac-catalina` (`macos-15-intel`) saca aparte `SC-Launcher-catalina-mac-x64.{dmg,zip}` con Electron 32.3.3 (el
  último que arranca en 10.15; ya sin parches de seguridad) y canal propio `catalina-mac.yml`: esos Mac se actualizan
  entre ellos y nunca bajan la versión normal. **Cada release lleva también estos ficheros** (artefacto
  `instalador-mac-catalina`); sin `catalina-mac.yml` esos jugadores no se actualizan. Si `hdiutil` falla con «Resource
  busy» es el runner: relanzar el trabajo (`gh run rerun <id> --failed`). Al subir Electron por encima de lo que
  soporta 10.15 nada cambia aquí: el canal Catalina sigue en la 32.

**Release solo para Mac y Linux** (Windows sin tocar, como la 1.17.17): no se compila Windows; la release lleva los
ficheros nuevos de Mac/Catalina/Linux del CI y **el `.exe`, `.blockmap` y `latest.yml` de la release anterior copiados
tal cual** (`gh release download vANTERIOR -p "SC-Launcher-setup-*" -p latest.yml`). Sin `latest.yml` los launchers de
Windows darían error de actualización; con el de la anterior ven que ya tienen la última.

```bash
gh run download <run-id> -R Chaktet/launcher-sc -n instalador-mac-catalina -D dist/ci
gh release upload vX.Y.Z -R Chaktet/launcher-sc dist/ci/SC-Launcher-catalina-mac-x64.* dist/ci/catalina-mac.yml
```

- **Servidor de descargas:** los mismos nombres fijos en `/var/www/packs/` (también `SC-Launcher-catalina-mac-x64.dmg`,
  que enlaza la guía `servidorcobblemon.es/como-jugar/mac`) (la web y la puerta de Mac enlazan
  `https://descargas.servidorcobblemon.es/SC-Launcher-mac-<arch>.dmg` y `/SC-Launcher-linux.AppImage`). **Se renuevan
  solos, siempre a la última release** (Felix 02-11: en Mac y Linux no hay certificado que esperar):
  `/home/ubuntu/descargas-auto/launcher_auto.js` en OVH-A (cron cada 10 min, minuto 7; log `launcher.log`; fuente
  `E:/RESOURCE-MC/herramientas/descargas-auto/`) lee `latest-mac.yml`, `catalina-mac.yml` y `latest-linux.yml` de la
  última release y cambia cada .dmg/.AppImage cuyo sha512 no coincida. Nunca a mano. Una release sin alguna de esas
  fichas deja ese fichero como estaba y lo avisa en el log. El `.exe` de Windows no entra: va congelado aparte. **Antes de subirlos por primera vez**, `packs.conf`
  debe servir `.dmg` y `.AppImage` con `no-cache` como los `.exe`: Cloudflare cachea los `.dmg` por extensión y el nombre
  fijo serviría la versión vieja.

---

## 3. El servidor de descargas

### Cómo llega una petición

```
descargas.servidorcobblemon.es
        │  DNS → Cloudflare (104.21.81.136 / 172.67.189.156)
        ▼
   Cloudflare  ── termina el TLS ──┐
                                   │  HTTP plano al origen, puerto 80
                                   ▼
   OVH-A · Apache 2
        │
        └─ vhost /etc/apache2/sites-enabled/packs.conf
              ServerName packs.vertix.lat   ← ¡no es "descargas"!
              DocumentRoot /var/www/packs
```

El vhost se llama `packs.vertix.lat` por motivos históricos, pero es el **default server** de `*:80`
en esa máquina, así que cualquier host que no coincida con otro vhost —`descargas.servidorcobblemon.es`
incluido— acaba sirviéndose desde `/var/www/packs`. Funciona, pero es frágil: **si algún día se añade
otro vhost antes que `packs.conf`, las descargas se rompen sin que nadie toque nada del launcher.**

El otro vhost de la máquina (`redireccion_tienda.conf`) solo redirige `servidorcobblemon.es` a
`store.servidorcobblemon.es` con un 301.

> Cloudflare **sí** está en uso, al contrario de lo que dice `DNS-RECORDS.md` en `E:\cobblemon-web`
> (ese documento es de mayo de 2026 y se quedó viejo).

### Contenido de `/var/www/packs/`

```
/var/www/packs/
├─ launcher/                        ← lo que consume el launcher
│  ├─ distribution.json             ← generado por Nebula
│  ├─ news.xml
│  ├─ servericon.png
│  ├─ repo/  ·  servers/            ← mods, packs, librerías
│  ├─ stats.json  ·  historico.json ← generados en el servidor, NO se suben
│  └─ stats.html
├─ movil/                           ← versión móvil
├─ pruebas/  ·  .congelado/         ← pruebas y material congelado
├─ SC-Launcher-setup.exe            ← SIEMPRE la última versión (desde el 18/10/2026, ver abajo)
├─ SC-Launcher-setup-<version>.exe  ← histórico, uno por versión
└─ SC-<version>.zip                 ← paquetes sueltos
```

> **`SC-Launcher-setup.exe` (y su gemelo `SC-Launcher-setup-1.0.0.exe`) se renuevan en CADA versión desde la 1.16.11**
> (Felix, 18/10/2026). Estuvo congelado en la 1.5.2 (`sha256 f8b4fd56…`, copia en
> `/home/ubuntu/_backups/launcher-exe-congelado-1.5.2/` de OVH-A) para acumular reputación de SmartScreen por hash,
> pero el jugador nuevo instalaba la 1.5.2, con sus pantallas viejas, y nada más abrirla se actualizaba y se
> volvía a instalar. Felix eligió que no se instale dos veces aunque el aviso *"Windows protegió su PC"* salga
> mientras el exe no esté firmado. Desde la **1.16.16 (19/10/2026)** sale firmado con Certum: la reputación de SmartScreen va al editor y se conserva entre versiones.
>
> Ya **no** llevan `chattr +i` (lo tenían para que nadie los pisara mientras estaban congelados). Se sustituyen
> copiando el versionado a `<nombre>.nuevo` con el dueño y permisos del actual, y `mv -f` encima: así una
> descarga en curso no recibe un fichero a medias. Comprobar después por Cloudflare que `Content-Length`
> coincide con el del versionado (el vhost manda `no-cache` para los .exe).

Al publicar se suben **el versionado y los dos estables**.

### ⚠️ La caché: la trampa importante

`packs.conf` fija estas cabeceras:

| Patrón | `Cache-Control` |
|---|---|
| `*.zip` | `public, max-age=31536000, immutable` — **un año** |
| `*.exe`, `*.mrpack` | `no-cache` |
| todo lo demás (incluido `distribution.json`) | por defecto · Cloudflare lo trata como `DYNAMIC` (no cachea en el borde) |

> ⛔ **Un `.zip` reemplazado conservando el nombre NO llega al jugador por sí solo.** Está marcado
> `immutable` durante un año: Cloudflare y los jugadores que ya lo tengan seguirán sirviendo el viejo,
> y ni siquiera un cambio de MD5 en `distribution.json` lo arregla. Peor aún: el launcher entraría en
> **bucle de descarga** (valida contra el MD5 nuevo, recibe el zip viejo, falla, redescarga).

Hay dos formas de esquivarlo, y para `SC-Pack.zip` **solo vale la segunda**:

| | Cuándo | Cómo |
|---|---|---|
| Versionar el nombre | Mods y librerías: ya llevan la versión en el nombre | Renombrar en `sc-distribution` y regenerar |
| **Versionar la URL** | **`SC-Pack.zip`**, que conserva el nombre a propósito | `?v=<versión>` en `artifact.url` |

`SC-Pack.zip` **no se puede renombrar**. El nombre está acoplado a tres sitios: la constante
`SC_PACK_OFICIAL` de [settings.js](../app/assets/js/scripts/settings.js), y la línea `resourcePacks:`
de los `options.txt` de los dos perfiles. Como `options.txt` va sin hash y no se sobrescribe nunca,
renombrar el zip **desactivaría el pack a todos los jugadores ya instalados**.

La solución es tocar solo la `url` y dejar el `path` quieto:

```json
"artifact": {
  "url":  ".../resourcepacks/SC-Pack.zip?v=2.1.1",   ← Cloudflare lo mete en la clave de caché → MISS
  "path": "resourcepacks/SC-Pack.zip"                ← en disco NO cambia: options.txt sigue válido
}
```

Cloudflare incluye la query en la clave de caché, así que fuerza ir al origen; Apache la ignora al
servir un estático.

> ⛔ **Nebula borra el `?v=` en cada `generate distro`.** Hay que volver a ponerlo *después* de
> generar, siempre. Es el paso que más fácil se olvida y el que hace que la actualización no llegue.
> Script: `romper_cache_pack.js <versión>` (ver abajo).

Arreglo de fondo pendiente: excluir `files/**` de la regla `immutable` en `packs.conf`. Mientras siga
así, cada actualización del pack necesita subir el `?v=`.

Los `.exe` van con `no-cache`, así que ahí sí se puede reemplazar en sitio.

### Subida

> Verificado ejecutándolo el 2026-08-05 publicando el pack 2.1.1.

El acceso al servidor está en la documentación interna (`INFRA-MAP.md`), no en este repositorio, que es público.
`conectar` es esa conexión.

El zip es **idéntico en PRO y LITE**, así que se sube una sola vez y se copia dentro del servidor.
Subirlo dos veces es tirar 143 MB para nada:

```bash
DEST=/var/www/packs/launcher
PRO=$DEST/servers/ServidorCobblemon-1.21.1/files/resourcepacks/SC-Pack.zip
LITE=$DEST/servers/ServidorCobblemonLite-1.21.1/files/resourcepacks/SC-Pack.zip

# 1. el zip, una vez, y se comprueba el MD5 en destino
cat SC-Pack.zip | conectar "cat > /home/ubuntu/SC-Pack-nuevo.zip && md5sum /home/ubuntu/SC-Pack-nuevo.zip"

# 2. a los dos perfiles
conectar "sudo cp /home/ubuntu/SC-Pack-nuevo.zip $PRO && sudo cp /home/ubuntu/SC-Pack-nuevo.zip $LITE && rm /home/ubuntu/SC-Pack-nuevo.zip"

# 3. el distribution.json (con el ?v= ya repuesto)
tar czf - distribution.json | conectar "cat > /home/ubuntu/d.tgz && sudo tar xzf /home/ubuntu/d.tgz -C $DEST && rm /home/ubuntu/d.tgz"

# 4. la firma: sin ella no llega a los launchers 1.18.0 o posteriores
node E:/RESOURCE-MC/herramientas/firma-lista.js distribution.json
```

Es solo copiar ficheros estáticos: **no reinicia Apache ni nada más**, y no desconecta a ningún jugador.

### Herramientas · [tools/](../tools)

| Script | Para qué |
|---|---|
| `validar_pack.js <carpeta>` | **Puerta obligatoria antes de publicar.** Texturas por encima del tope de GPU, JSON rotos, fuentes sin textura. Sale con código 1 si no es apto |
| `escanear_texturas.js <carpeta> [tope]` | Barrido de PNG por dimensiones. Por defecto 4096 |
| `redimensionar_frames.ps1` | Reduce una textura **animada** sin perder fotogramas (escala cada uno por separado para que no se mezclen) |
| `romper_cache_pack.js <versión>` | Repone el `?v=` tras cada `generate distro` |
| `subir_pack.sh` | Sube zip + `distribution.json` a los dos perfiles |

**Sigue pendiente de confirmar con Felix:**

- [ ] Qué genera `stats.json` / `historico.json` y con qué frecuencia. Se sabe que sale del log de
      accesos: `packs.conf` escribe `packs_cf.log` con formato propio `sccf`
      (`%{CF-Connecting-IP}i` — la IP real del jugador, porque Apache solo ve la de Cloudflare). Los
      dos ficheros se regeneran solos cada pocos minutos.
- [ ] Qué es el servicio `rp-server.service` ("Resource Pack HTTP Server"), que corre en la misma
      máquina en paralelo a Apache

### Al publicar, comprobar

```bash
# la lista está firmada
node E:/RESOURCE-MC/herramientas/firma-lista.js --estado

# distribution.json actualizado (mira Last-Modified)
curl -sI https://descargas.servidorcobblemon.es/launcher/distribution.json

# el instalador responde y NO viene cacheado
curl -sI https://descargas.servidorcobblemon.es/SC-Launcher-setup.exe
```

> ⛔ OVH-A no es solo el servidor de descargas: aloja también el proxy Velocity, el Lobby y la región
> Hoenn. No reinicies nada ahí, ni Apache, sin un "sí, reinicia" explícito de Felix.

---

## 4. La ruta directa · escape al bloqueo de Cloudflare en España

> Verificado el 2026-08-16 diagnosticando una caída masiva de jugadores españoles.

### El problema

Los operadores españoles (Movistar, Vodafone, Orange, DIGI, MasOrange) bloquean por orden judicial
**rangos enteros de IPs** durante los partidos de fútbol, para cortar emisiones piratas. Los bloqueos
van **por IP concreta, no por proveedor**, y Cloudflare se lleva la peor parte porque miles de
dominios comparten cada IP. Nuestros dominios están detrás de Cloudflare, así que caen con ellos.

El 16/08/2026, con la temporada recién empezada, media base española no podía descargar **ni abrir la
web**, con la infraestructura intacta: los 180 artefactos sirviendo 200 con el tamaño correcto, DNS y
certificado correctos, origen al 30% de disco y sin errores en Apache.

Cómo se reconoce en un informe de soporte:

| `displayable` en el informe | Qué es |
|---|---|
| `ETIMEDOUT`, `ENOTFOUND`, `ENETUNREACH`, `Request timed out (5006ms).` | **El bloqueo.** Los paquetes no llegan. El último es el `TimeoutError` de got tal como lo escribe helios-core, sin código: hasta la 1.16.10 no se reconocía y la ruta directa no saltaba (informe del 18/10/2026, "cambios automaticos 0/2") |
| `DEPTH_ZERO_SELF_SIGNED_CERT` y otros de certificado | **También el bloqueo**, en Digi: contesta por la IP bloqueada con su propio certificado. O un antivirus o proxy que abre el HTTPS. El launcher lo distingue (ver SC-04 en [ERRORES.md](ERRORES.md)) |

### Cómo lo esquiva el launcher (desde 1.5.15, automático desde 1.6.1)

Un host que apunta **directo al origen**, con la nube de Cloudflare desactivada y su propio
certificado. El launcher solo lo usa cuando el camino normal ha fallado.

**Desde el arranque (1.18.0):** si la lista firmada falla o tarda más de 4 s por la ruta normal, `sclista.js` la pide también por la directa. La
que responde queda en `DistroAPI.remoteUrl`, y de ahí la toman las descargas y Java. Antes, con Cloudflare bloqueado,
una instalación nueva no pasaba de la pantalla de carga.

**Si la lista llega pero falla una descarga:**

1. Falla la descarga con un error de red o de certificado. **Todavía no se enseña nada.**
2. Con error de red, `scProbarRutaDirecta()` hace un HEAD con 8 s de plazo contra
   `directo.servidorcobblemon.es`. Con error de certificado, `scDiagnosticarTls()` además compara
   los certificados de las dos rutas. **Si la directa no valida, no se toca nada** y sale SC-04.
3. Si valida, `scActivarRutaDirecta()` reescribe el host en las 180 `artifact.url` de la copia
   local de `distribution.json`, apunta el refresco de la distribución a la directa, y reintenta.

Funciona porque helios-core **cachea el `distribution.json` en el directorio del launcher** y de ahí
lo lee el proceso hijo que descarga: cambiando el host en esa copia se redirigen las 180 descargas de
golpe, sin tocar helios-core.

> **Se mantiene mientras funcione, y se deshace sola.** Mientras tanto `dlAsync()` vuelve a aplicar
> la reescritura después de cada refresco. Hasta la 1.6.0 se dejaba que el siguiente refresco por
> Cloudflare la deshiciera, pero con un bloqueo por IP que va y viene ese refresco colaba justo antes
> de reintentar y las descargas volvían a la IP bloqueada. Si después es **la directa** la que falla
> (su IP también bloqueada, el certificado, el origen caído) **y Cloudflare ya responde**, `scDesactivarRutaDirecta()` devuelve la
> copia y el refresco a Cloudflare para el siguiente intento, sin gastar cambios. Al abrir el launcher
> otra vez todo vuelve a Cloudflare igualmente: no hay nada que revertir a mano, ni cron ni horarios.
>
> ⚠ La reescritura toca **solo `artifact.url`**. El `path` NO se toca, igual que con el `?v=`: si
> cambiara, a los jugadores ya instalados se les desactivaría el pack.

### Estado: ACTIVA desde el 2026-08-16

Desplegada y verificada:

| Comprobación | Resultado |
|---|---|
| Certificado | Let's Encrypt para `directo.servidorcobblemon.es`, hasta el 14/11/2026 |
| TLS | Valida sin `-k` — el launcher lo acepta |
| Contenido | MD5 del `distribution.json` idéntico al de la ruta normal |
| ¿Esquiva Cloudflare? | 0 cabeceras `cf-*`; responde `Server: Apache/2.4.52` |
| Renovación | `certbot.timer` activo, `certbot renew --dry-run` correcto |
| Ruta normal | Intacta, sigue sirviendo 200 |

Se desplegó con [tools/desplegar-ruta-directa.sh](../tools/desplegar-ruta-directa.sh) y el vhost de
[tools/directo-vhost.conf](../tools/directo-vhost.conf). Tres decisiones que conviene no revertir:

- **`certbot certonly --webroot`, nunca `--apache`.** Con `--apache`, certbot reescribe vhosts, y
  `packs.conf` es el *default server* de `*:80` del que depende que `descargas.servidorcobblemon.es`
  siga sirviendo. Así no se toca ninguno.
- **El vhost va en `:443`**, otro socket, para no alterar el orden del default server de `:80`.
- **`reload` graceful, nunca `restart`.** El proceso maestro de Apache conservó sus 15 días de uptime,
  así que no se cortó ninguna descarga ni se tocó Velocity, el Lobby ni Hoenn.

El cortafuegos no hizo falta tocarlo: `ufw` tiene `Default: allow (incoming)`.

El vhost escribe su propio `packs_directo.log` (con `%a`, porque aquí no hay `CF-Connecting-IP`), que
es la forma de medir cuánta gente está usando el escape. ⚠️ `sc-launcher-stats.sh` **no lo cuenta**:
sigue leyendo solo `packs_cf.log`.

Contrapartidas que hay que aceptar antes de hacerlo:

- **Se expone la IP real de OVH-A**, que además aloja Velocity, el Lobby y Hoenn. Pierde el escudo
  DDoS de Cloudflare para ese nombre.
- **Las descargas por la ruta directa no llevan caché**: el pack de 143 MB saldría íntegro de OVH.
  Asumible, porque solo la usan los bloqueados y la mayoría ya tiene el pack.
- OVH también aparece en las listas de bloqueo, aunque con muchas menos IPs y siempre por emisiones
  concretas. Un dedicado nuestro tiene un riesgo de arrastre mucho menor que una IP compartida.

> ⚠ Al añadir el vhost, cuidado con el orden: `packs.conf` es el **default server** de `*:80`. El
> vhost nuevo va en `:443`, que es otro socket, pero conviene copiar la configuración antes y usar
> `apache2ctl configtest` + `systemctl reload` (graceful, no corta descargas en curso).

---

## 5. Peso de la primera instalación (medido el 22-10-2026)

Felix preguntó por qué «el launcher pesa 1,46 GB la primera vez». Esa cifra es la **descarga del juego con el perfil
LITE** (1.451,7 MB), sin contar Java ni el propio launcher. Medido con el helios-core parcheado sobre una carpeta
vacía (`FullRepair.verifyFiles`, los bytes pendientes que ve el jugador):

| Pieza | Antes | Después (versión siguiente a la 1.16.20) | ¿Necesaria? |
|---|---|---|---|
| Instalador `.exe` | 101,3 MB | 93,5 MB | Sí |
| Launcher instalado (`%LOCALAPPDATA%\Programs\SC Launcher`) | 346 MB | 303 MB | Sí; −43 MB al dejar solo los idiomas de Chromium `es`, `es-419`, `en-US` (`electronLanguages`) |
| Java 21 (descarga / en disco) | JDK 205 / 329 MB | JRE 49 / 146 MB | Solo el JRE; el JDK trae compilador y `jmods` que el juego no usa |
| Recursos de Minecraft (`common/assets`) | 826 MB | 743 MB | Música de fondo 545 MB + discos 55 MB: Felix decidió **dejarla**. Idiomas: 130 de 143 eran de otros idiomas (−83 MB) |
| Cliente + librerías de Minecraft y Fabric | ~100 MB | igual | Sí |
| Modpack PRO / LITE / SUPER LITE (`distribution.json`) | 651 / 532 / 445 MB | igual | Ver abajo |
| **Juego total PRO / LITE / SUPER LITE** | 1.571 / 1.452 / 1.364 MB | 1.488 / 1.369 / 1.281 MB | |
| **Total primera instalación LITE** (descarga, con Java e instalador) | ~1.758 MB | ~1.511 MB | −247 MB |

Dentro del modpack PRO lo más gordo es Cobblemon (139 MB), `SC-Pack.zip` (125 MB), AmbientSounds (85 MB, opcional
pero se baja aunque esté desactivado: helios valida todos los módulos; Felix decidió dejarlo), los layouts `.txt` de
FancyMenu (88 MB en 6.048 ficheros) y sus imágenes (55 MB en 3.704). Duplicados por hash: ninguno relevante.

Cómo se aplica:
- **Idiomas del juego**: parche 6 de [tools/parche-helios.js](../tools/parche-helios.js). Solo se bajan
  `minecraft/lang/es_*` y `en_*` (`en_us` va dentro del `client.jar`). Otro idioma elegido en el juego sale en inglés.
  Lo ya descargado no se borra.
- **JRE**: `scJavaDesdeCdn` (landing.js) lee primero `windows-x64-jre` del `java/manifest.json`; si no está, el
  `windows-x64` (JDK) de siempre. La reserva de Adoptium (parche 7) también pide JRE antes que JDK. Los que ya tienen
  Java no cambian. ⚠️ **Al publicar la versión que lleve esto hay que ejecutar antes `servidor/sc-java-cdn.py` en OVH-A** (sudo; se
  puede repetir): ahora espeja el JDK y el JRE y añade `windows-x64-jre` al manifiesto. Sin eso el launcher nuevo
  sigue bajando el JDK de nuestro CDN (funciona, pero sin el ahorro).
- **Idiomas de Chromium**: `electronLanguages` en [electron-builder.yml](../electron-builder.yml).

Comprobado: el launcher compilado arranca y carga la distribución; Minecraft 1.21.1 + Fabric + los mods del PRO
arrancan con el JRE 21.0.12.1 y `lang:es_es` sobre una instalación desde cero (scripts de prueba en
`E:/tmp/launcher-peso/scripts/`: `instalar.js` baja una instalación con el helios del worktree, `lanzar.js` arranca el
juego sin cuenta).
