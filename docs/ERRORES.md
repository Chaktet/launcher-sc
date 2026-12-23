# Códigos de error de arranque (SC-01 … SC-19) y del juego (SC-90 … SC-98)

> Estado verificado: 2026-08-06. Definidos en [landing.js](../app/assets/js/scripts/landing.js),
> constante `SC_ERR`.

Antes, cualquier fallo enseñaba el mismo diálogo genérico y el jugador no tenía nada que aportar en
un ticket. Ahora **cada punto donde el arranque puede fallar tiene su propio código**, el jugador ve
una explicación en cristiano y un botón que copia un informe completo al portapapeles.

## Tabla de códigos

| Código | Constante | Qué ha pasado | Primera cosa que mirar |
|---|---|---|---|
| **SC-01** | `DISTRO` | No se pudo leer la lista de archivos del servidor | ¿Responde `descargas.servidorcobblemon.es`? |
| **SC-02** | `JAVA` | Fallo descargando o instalando Java | Red, o la API de Adoptium caída |
| **SC-03** | `VERIFICACION` | Fallo verificando archivos ya descargados | Disco lleno o antivirus: el aviso anónimo lo dice desde la 1.17.5 (`k`/`n`). `Failed to download 17 asset index` = sin red hacia Mojang; desde la 1.21.4 se usa la copia del disco |
| **SC-04** | `DESCARGA` | Fallo descargando mods o recursos | La línea `TLS:` del informe. Ver abajo |
| **SC-05** | `REPARACION` | El proceso de reparación murió | Permisos sobre el directorio de datos. Antes de la 1.17.9, un SC-05 con `x=ERR_IPC_DISCONNECTED` era falso: tapaba el SC-03/SC-04 real (ver «Avisos anónimos») |
| **SC-06** | `JVM` | El juego no llegó a arrancar (genérico) | El informe adjunto |
| **SC-07** | `LAUNCHWRAPPER` | Faltan librerías de arranque | Descarga incompleta; forzar reparación |
| **SC-08** | `RAM` | Memoria asignada imposible para este equipo | Desde la 1.17.9 el launcher pasa solo a RAM automática y avisa (cuenta como `x=autoajustada`, sin diálogo); el error solo sale si ni la mínima cabe |
| **SC-09** | `CUENTA` | Problema con la cuenta seleccionada | Volver a iniciar sesión |
| **SC-10** | `JAVA_ROTO` | La instalación de Java está incompleta o dañada | **Antivirus.** Ver abajo |
| **SC-11** | `MEMORIA` | El juego se quedó sin memoria | Subir RAM, o pasar a LITE |
| **SC-12** | `GRAFICOS` | Tarjeta gráfica o drivers: no se pudo crear la ventana | Actualizar drivers |
| **SC-13** | `DRIVER_SODIUM` | Sodium rechaza el driver por incompatible | Una versión **concreta**. Ver abajo |
| **SC-14** | `JAVA_BLOQUEADO` | Java se instaló pero no puede ejecutarse | **Antivirus.** Ver abajo |
| **SC-15** | `MOD_ILEGIBLE` | El juego no pudo abrir un archivo del pack | Que **reintente**. Ver abajo |
| **SC-16** | `DISCO` | No cabe en el disco lo que falta por descargar (más 512 MB de margen) | Liberar espacio; el mensaje dice cuánto queda y la carpeta |
| **SC-17** | `NATIVAS` | Falta `lwjgl.dll` (u otra nativa) al arrancar: Sodium muere en preLaunch con `UnsatisfiedLinkError: Failed to locate library` | Reintentar; si se repite, excluir la carpeta del launcher y `%TEMP%` del antivirus y cerrar limpiadores |
| **SC-18** | `MODS_PROPIOS` | Algo no casa (`NoSuchMethodError`, clase que falta, mixin, mod repetido) y el jugador tiene mods añadidos por su cuenta en `mods/` (Ajustes → Mods). Sale al arrancar y a media partida | El diálogo le lista sus mods: que los desactive y los active de uno en uno |
| **SC-19** | `BORRADOS` | Desde la última partida buena han desaparecido mods (`.jar` del perfil, opcionales incluidos) o Java: el antivirus los puso en cuarentena (`scborrados.js`, 1.17.9). Sale al pulsar JUGAR; «Jugar ya» sigue y la descarga los repone | «Que no vuelva a pasar»: pasos para excluir la carpeta; desde la 1.17.14 la pone el jugador (el launcher abre Seguridad de Windows) |

### App Android (SC Launcher móvil, desde 0.1.4)

Mismo canal anónimo (`informe.txt`), con `a=android`, `v` = versión de la app (0.1.x) y `p=movil|movilpro`. Código en
`E:/PROYECTOS-MC/sc-launcher-movil/FCL/src/main/java/com/tungsten/fcl/sc/ScAvisos.kt`. Se apaga en Ajustes de la app
(«Enviar errores anónimos»); el mismo interruptor pone `-Dsc.avisos` al juego, así que en el móvil también llegan
SC-90/91/92/93.

| Código | Qué pasa | Pistas |
|---|---|---|
| **SC-40** | No se pudo instalar o actualizar el modpack | `n` = clase del fallo de FCL; `k` = título del aviso. Desde la 0.1.21: `n` = causa del PRIMER paso que falló (antes salía solo `ModpackCompletionException`), `k` = clase de ese paso, `f` = archivo que bajaba, `h` = código HTTP si lo hubo. La 0.1.21 reintenta sola la instalación 3 veces antes de mostrar el error |
| **SC-41** | Una descarga se quedó a 0 B/s 3 minutos (el «se queda en 99 %») | `s` = paso/total donde se paró; `k` = paso que más llevaba corriendo (desde 0.1.16). Hasta la 0.1.15 también saltaba en pasos locales (descomprimir, `s=103-103`): falsa alarma. Una descarga cortada de verdad acaba en SC-40 (10 s sin datos × 3 reintentos) |
| **SC-42** | «Reparar archivos» falló | `k` |
| **SC-43** | Fallo inesperado preparando el juego (como el de `modpack.cfg` del 27-10) | `n` = clase de la excepción |
| **SC-44** | No hay espacio en el móvil para el modpack | — |
| **SC-45** | El juego se cerró solo (cierre inesperado), enviado automáticamente desde la 0.1.14 | modelo del móvil; perfil `p` |
| **SC-46** | La partida iba a tirones (menos de 20 FPS dos minutos) o el móvil se calentó; desde la 0.1.20 | `x` = fps/calor; `f` = FPS medio; `n` = escalón de rendimiento; `m` = modelo; `g` = gráfica. **Hasta la 0.1.23 `f` valía ~5× los FPS reales** (el contador se ponía a 0 en cada lectura y se leía cada 5 s; con «mostrar FPS» activado, menos): el umbral de 20 era ~4 FPS reales, y los `calor` con `f=0` eran de la pantalla de carga. Desde la 0.1.24 son FPS reales y se mide 2 min después del primer fotograma |
| **SC-47** | Preparar el juego (`u`) o abrirlo hasta el primer fotograma (`t`) tardó más de 2 min; desde la 0.1.21 | `t`, `u` = minutos (tope 60); `m` = modelo; `g` = gama baja/media/alta; `y` = GB de RAM |

Sin conexión no se avisa (es la red del jugador).

## El informe de diagnóstico

`scInformeDiagnostico()` genera un texto plano con:

```
=== INFORME SC LAUNCHER ===
Codigo / Fecha / Launcher (versión) / Version (PRO o LITE)
SO / CPU / RAM total y libre / RAM asignada al juego
Java (ruta del ejecutable) / Directorio de datos
--- ERROR ---
<stack real>
```

Se guarda además en `<dataDir>/informes/<CODIGO>-<timestamp>.txt` y el botón del diálogo abre esa
carpeta en el explorador. **Es lo que hay que pedir en un ticket.**

Si lo que falla es el launcher y no el juego (cuelgues, login, actualizaciones), lo que hace falta es
otra cosa: `<userData>/logs/launcher.log`, accesible desde **Ajustes → Ver registro del launcher**.

## Detección automática de causa

Cuando el juego se cierra con código distinto de 0 **y no llegó a conectar**,
`scAnalizarCierreDelJuego()` intenta averiguar por qué en vez de dejarlo en SC-06. Analiza la salida
acumulada del juego (últimos 200 fragmentos) **más el informe de fallo de Minecraft** si hay uno
reciente (menos de 5 minutos) en `crash-reports/`.

Ese informe hace falta porque **muchos fallos de gráficos no aparecen por la salida**: van
directamente al crash report.

> ⚠ **Se recoge de stdout Y de stderr.** Minecraft manda su registro (log4j) por **stdout**. Hasta la
> 1.5.9 solo se escuchaba stderr, así que el texto analizado llegaba casi siempre vacío y **todo
> acababa en el SC-06 genérico** aunque el mod hubiera explicado el motivo. Si vuelves a tocar los
> listeners de [landing.js](../app/assets/js/scripts/landing.js), no quites el `scAnotarSalida()` de
> `tempListener`: es el que lee el registro del juego.

### SC-12 · Gráficos

Minecraft 1.21 necesita OpenGL 3.2 y Sodium 4.3. Con drivers viejos, ausentes o los genéricos de
Windows, el juego ni siquiera crea la ventana.

`PATRONES_GRAFICOS` cubre: fallos de GLFW y de contexto OpenGL, el renderizador por software de
Windows (`GDI Generic`, `llvmpipe`, `swiftshader`), y los ICD de los tres fabricantes por generación
— NVIDIA (`nvoglv32/64`, `nvd3dum`, `nvapi`…), AMD (`atioglxx`, `amdvlk`, `aticfx`…) e Intel
(`ig4icd`/`ig7icd`/`ig9icd`/`igxelpicd`, Arc/Xe). También caídas con
`EXCEPTION_ACCESS_VIOLATION` dentro de una biblioteca gráfica, y avisos del propio Sodium o Iris.

Si se identifica el fabricante, el diálogo enseña un texto corto (`errGraficosCorto`) y **un solo botón
grande** con la web de drivers de su marca (`landing.launch.errGraficosNvidia` / `errGraficosAmd` /
`errGraficosIntel`); si no, `errGraficos` con un botón por marca. Son `<a class='sc-btn-driver'>` https que
`uicore.js` abre en el navegador: antes la web iba como texto y los jugadores no sabían copiarla (29-10).
Webs: NVIDIA `nvidia.com/es-es/drivers/`, AMD `amd.com/es/support/download/drivers.html` (detecta sola),
Intel `intel.com/content/www/es/es/support/detect.html` (Asistente; da 403 a curl, en navegador abre bien).

**En Mac no hay enlace de drivers** (desde 03-11-2026): los drivers vienen con macOS y esas webs solo dan los de
Windows; un iMac 2013 con GTX 775M y Catalina recibió el botón de NVIDIA. En Mac sale `errGraficosMac` (reabrir,
probar LITE/SUPER LITE, mandar el informe por ticket) y `scMarcaGraficos` no devuelve marca. La causa real de un SC-12
en Mac hay que leerla en el informe.

### SC-13 · Sodium rechaza el driver

Va **antes** que SC-12 a propósito. Sodium comprueba el driver antes de arrancar y se niega a seguir
con los que sabe que cuelgan el juego; muestra un diálogo nativo, lo registra y **se cierra con
código 1 sin generar crash report**. Aquí "actualiza los drivers" no vale: hace falta **una versión
concreta**, y en el caso de Intel **Windows Update entrega una más antigua**, así que hay que bajarla
a mano. Mandar al jugador a Windows Update es meterlo en un callejón sin salida.

El mensaje se detecta literal y se extraen las dos versiones para enseñárselas:

| Fabricante | Versión que exige Sodium | Dónde se baja |
|---|---|---|
| Intel Gen7 (HD 2500/4000, Ivy Bridge) | `10.18.10.5161` — paquete **15.33.53.5161** | `intel.com/content/www/us/en/download/18606` |
| NVIDIA | `536.23` | `nvidia.com/es-es/drivers` |

Si el instalador de Intel dice que no está validado para ese equipo (típico en portátiles de marca):
Administrador de dispositivos → Adaptadores de pantalla → Actualizar controlador → Buscar en mi PC →
Elegir de una lista → Usar disco.

> Existe `-Dsodium.checks.issue899=false` para saltarse la comprobación, confirmado en el `BugChecks`
> del jar. **No lo ofrezcas**: el [wiki de Sodium](https://github.com/CaffeineMC/sodium/wiki/Driver-Compatibility)
> dice que con esos drivers el juego se congela o peta al arrancar, así que solo cambia un mensaje
> claro por un cuelgue.

### SC-14 · Java instalado pero bloqueado

`discoverBestJvmInstallation()` de helios-core **no mira los ficheros: ejecuta** cada candidato
(`java -XshowSettings:properties -version`). Si no responde, lo descarta en silencio con un
`Skipping invalid JVM candidate` y devuelve `null` — exactamente el mismo resultado que si no
hubiera Java.

Hasta la 1.5.9 eso producía un **bucle**: el launcher ofrecía "Instalar Java", el jugador aceptaba,
se descargaba y extraía bien, se volvía a escanear, seguía sin validar, y **reaparecía el mismo
cuadro sin mensaje ni código**. Se podía repetir indefinidamente.

Ahora `downloadJava()` valida con `validateSelectedJvm()` **antes** de volver a escanear. Si el Java
recién instalado no arranca, corta y muestra SC-14 con la ruta.

La causa es casi siempre el **antivirus**, que bloquea lo recién descargado en `AppData`.

### El diálogo lo resuelve solo (desde 1.5.11)

Pedirle a un jugador que "añada una excepción en su antivirus" es pedirle demasiado. El diálogo
ahora se adapta al equipo:

1. `scDetectarAntivirus()` mira qué carpetas de antivirus conocidos hay en Archivos de programa
   (`Program Files` y `(x86)`). No lanza ningún proceso. Es solo una pista: la carpeta puede ser de un
   antivirus ya desinstalado y los de la Microsoft Store no dejan carpeta.
2. El aviso enseña los pasos de cada antivirus encontrado («si es el que usas…») y **siempre** los de
   Windows Defender. Botón *Abrir Seguridad de Windows*: copia la ruta y abre
   `windowsdefender://threatsettings`. El jugador pone la excepción él.
3. Segundo paso: *Ya la he añadido* → `opts.reparar()` (reinstala Java, repara el módulo o nada en SC-19).

Hay pasos concretos escritos para Avast, AVG, Kaspersky, Bitdefender, Norton, McAfee, ESET,
Malwarebytes y Panda (`landing.launch.av*` en `_custom.toml`).

> **Por qué ya no hay exclusión automática (1.17.14, Felix 02-11).** Hasta la 1.17.13 el launcher
> añadía la exclusión con PowerShell elevado, oculto, con el comando codificado, y preguntaba por WMI
> qué antivirus había. Es lo mismo que hace un virus para esconderse de Defender, y McAfee y otros
> marcaban el instalador. **No volver a meterlo**: ni exclusiones desde el launcher, ni consultas de
> antivirus por PowerShell, ni `-ExecutionPolicy Bypass`, `-EncodedCommand` u ocultar ventanas elevadas.
>
> ⚠ **Tras excluir hay que reparar, y por eso existe el segundo paso.** La exclusión evita bloqueos
> futuros pero **no devuelve lo que ya esté en cuarentena**: si solo se excluyera, el jugador seguiría
> sin poder jugar y creería que no ha servido de nada.

Alternativa que siempre funciona: instalar Java 21 x64 a mano desde `adoptium.net` con el **`.msi`**
— al quedar en Archivos de programa, los antivirus no suelen molestarlo.

No confundir con **SC-10** (`JAVA_ROTO`): ahí Java arranca pero le faltan ficheros; aquí no llega ni
a ejecutarse.

### SC-10 · Java roto — y su reparación

Patrones en `app/assets/js/scjava.js` (`motivoJavaRoto`, va a la pista `x`): `tzdb` (`tzdb.dat` o «Unable
to load TZDB time-zone rules»), `jvmcfg`, `jvm` (falta `jvm.dll`/`libjvm`), `clasebase`
(`NoClassDefFoundError: java/…`), `inicializador` y `fichero` (solo con la ruta `\runtime\` o `\jdk-N`), `iniciovm`,
`modruntime` (SC-15 con el `.jar` dentro de runtime) y `proceso` (el proceso ni nace). Pruebas:
`node tools/prueba-java-roto.js`.

Causa casi siempre: **el antivirus ha puesto ficheros del JDK en cuarentena**, o una extracción
interrumpida.

**Causa real del informe del 28-10 (ZIP de soporte):** el jugador tenía en Windows la variable de entorno
`_JAVA_OPTIONS=-Xmx512M`. Java la aplica sola a todo lo que arranca y gana a nuestro `-Xmx`: con `-Xms8G` la JVM
no nace («Picked up _JAVA_OPTIONS: -Xmx512M / Error occurred during initialization of VM / Initial heap size set
to a larger value than the maximum heap size»). Ni Java roto ni antivirus. **Desde la 1.17.11 el juego se lanza
sin `_JAVA_OPTIONS`, `JAVA_TOOL_OPTIONS` ni `JDK_JAVA_OPTIONS`** (`ScJava.entornoSinOpcionesJava`, en
`processbuilder.js`; queda en el registro «Variables de Java del sistema ignoradas para el juego»). Probado con
el Java real: con la variable falla igual que el jugador, sin ella arranca.

**1.17.11, además:** tres fallos que hacían inútil el botón «Reparar Java»:
1. La reparación borraba solo NUESTRO runtime y el siguiente JUGAR escaneaba el sistema: cogía cualquier Java 21
   de JAVA_HOME, Archivos de programa o el registro, roto incluido, y no volvía a bajar el nuestro. Y con el nuestro
   presente, Helios prefería a igual versión una ruta sin «jdk» (la nuestra es `jdk-21…`).
2. «Could not reserve enough space for …KB object heap» sale bajo la misma línea «Error occurred during
   initialization of VM»: un fallo de memoria se clasificaba como SC-10. Ahora la memoria se mira antes (SC-11).
3. Con la `/i`, `runtime` casaba con `java.lang.RuntimeException`: un mod con un inicializador roto salía como SC-10.

Cómo funciona ahora (sin botón; `scJavaRoto()` en landing.js):
- **Elección** (`ScJava.elegir`): siempre el nuestro. Sin el nuestro se descarga directamente (ya no se pregunta
  «¿instalar Java?»). Uno del sistema solo si la descarga falla o tras un SC-14 / SC-10 repetido (un día, para que
  el `.msi` de Adoptium que se sugiere funcione), y nunca uno vetado ni uno incompleto.
- **Antes de lanzar**: si al Java configurado le faltan `bin/java(w).exe`, `java.dll`, `server/jvm.dll`,
  `lib/modules`, `tzdb.dat` o `jvm.cfg` (o pesan 0), se repara sin esperar al SC-10 (aviso anónimo `x=previo`).
  Tras extraer Java se mira lo mismo: si falta algo es un SC-14 con `x=faltan-<fichero>`.
- **SC-10, primera vez**: se repara solo (veta el Java si era del sistema; nunca borra nada fuera de
  `<datos>/runtime`; si `runtime` no se deja borrar se aparta como `runtime-roto-<fecha>` y se limpia en el
  siguiente JUGAR), sale el aviso «Estamos reinstalando Java» y se relanza solo.
- **SC-10 repetido en menos de 2 h**: diálogo del antivirus (`scOfrecerArreglarAntivirus`: el jugador excluye `runtime`
  y, al volver, se repara) más la salida del `.msi`.
- Estado en `<launcher>/sc-java.json` (`vetados`, `reparaciones`, `propioBloqueado`). Pistas: `x` motivo, `f`
  `propio`/`sistema`/`ninguno`, `u` `primero`/`repetido`.

También se dispara desde `proc.on('error')`: si el proceso **ni siquiera llega a nacer** (ejecutable
borrado por el antivirus, permisos, ruta rota), Node emite `error` y **nunca** emite `close`. Sin ese
listener el botón JUGAR no volvía nunca y la guarda anti doble clic bloqueaba todos los intentos
siguientes — el launcher quedaba inservible hasta reiniciarlo.

### SC-17 · Falta lwjgl.dll al arrancar (1.16.13)

Informe de un jugador del 18-10-2026: `UnsatisfiedLinkError: Failed to locate library: lwjgl.dll` dentro de
`SodiumPreLaunch` → `GraphicsAdapterProbe`. El launcher extrae las librerías nativas en
`%TEMP%WCNatives<aleatorio>` en cada arranque, y Helios lo hacía con `fs.writeFile` sin esperar:
con disco lento o antivirus revisando cada DLL, Java arrancaba antes de que existiera `lwjgl.dll`.

- **Arreglo (1.16.13):** `sc$escribirNativa()` en `processbuilder.js` escribe cada nativa de forma síncrona y,
  en Windows, se registra en el log si `lwjgl.dll` no está tras extraer.
- **Lo que queda:** antivirus o limpiador que borra/bloquea la DLL en `%TEMP%`. `scAnalizarCierreDelJuego`
  lo reconoce (antes caía al genérico SC-06) y enseña `errNativas`, reintentable.

### SC-16 · No cabe lo que falta por descargar (1.7.4)

`scHayEspacioPara()` mide con `fs.statfsSync` el disco de la carpeta de datos (o de la primera carpeta que exista hacia arriba, en una instalación nueva) y solo bloquea si **lo pendiente no cabe**: los bytes que faltan por bajar (los manda el receptor de helios parcheado, `scBytesPendientes`) más 512 MB de margen (`SC_DISCO_MARGEN`); para Java, tres veces el tamaño del `.zip` (descarga + extraído). Con todo descargado no se comprueba nada. Antes la descarga moría a medias con un `ENOSPC` o con ficheros truncados que luego no pasaban el hash.

### Cosas que paran JUGAR sin código SC (1.7.4)

- **Juego abierto de otra sesión.** Al lanzar se anota el PID en `<instancias>/sc-juego.pid`; si el launcher se reabre con ese Minecraft aún abierto (en Windows, desde la 1.17.24, lo dice el candado de fichero que el juego hereda al nacer, `sc-vigilante/juego-<id>.lock`: ocupado = sigue abierto, sin mirar el PID ni lanzar PowerShell; en Mac y Linux se comprueba que el proceso sea java y que su `--gameDir` esté dentro de nuestras instancias), JUGAR avisa en vez de lanzar otro, y no se tocan `options.txt` ni se repara nada. Ver `app/assets/js/scjuegoabierto.js`.
- **Fallo inesperado preparando el arranque.** `dlAsync()` es un envoltorio con `try/catch`: cualquier excepción no prevista sale como **SC-06** con Reintentar, en vez de dejar la barra de progreso puesta para siempre.

### SC-08 · RAM imposible (comprobación previa)

`scComprobacionesPrevias()` corre **antes** de lanzar. Si la RAM máxima configurada supera el 92% de
la memoria física, la JVM no va a arrancar: se avisa con las dos cifras en el mensaje en vez de
dejar que falle con un error incomprensible.

### SC-11 · Sin memoria

`OutOfMemoryError`, `Could not reserve enough space`, `Failed to allocate`.

## Añadir un código nuevo

1. Añade la constante a `SC_ERR` con un comentario de una línea.
2. Añade el texto explicativo a `[landing.launch]` en [_custom.toml](../app/assets/lang/_custom.toml).
3. Llama a `scFalloArranque(SC_ERR.X, Lang.queryJS('landing.launch.errX'), err)`.
4. **Añádelo a la tabla de arriba** — es la que usa soporte.

`scFalloArranque()` ya se encarga de generar el informe, guardarlo, escribir en el registro, montar
el diálogo con el botón de copiar y devolver el botón JUGAR (`toggleLaunchArea(false)`).

### SC-15 · El juego no pudo abrir un archivo del pack

Fabric muere en el descubrimiento de mods porque **un `.jar` está pero no se deja leer**:

```
ModResolutionException: Mod discovery failed!
Error analyzing [...\common\mods\fabric\generated\fabricmod\fullscreenfix\2.4.1\fullscreenfix-2.4.1.jar]
java.io.FileNotFoundException: ... (Access is denied)
```

Antes esto salía como **SC-06**, y ese mensaje es *activamente dañino*: le dice al jugador que baje
la RAM cuando la JVM había arrancado perfectamente. Volvería a fallar igual.

> ⛔ **La detección NO se ancla en `Access is denied`.** Ese texto lo escribe Windows en el **idioma
> del sistema**: en español es `Acceso denegado`. Un patrón sobre él fallaría en silencio para la
> mayor parte de nuestra base de jugadores. Se ancla en `ModResolutionException` / `Mod discovery
> failed` más la clase de excepción de Java, que son invariantes de idioma. **No lo cambies.**

Va **antes** del bloque de gráficos: `scUltimoCrashReport()` pega cualquier informe de los últimos
5 minutos, y un cierre gráfico anterior desviaría este caso a SC-12. Y si la ruta ilegible cae dentro
de `runtime/` o contiene `jdk-`, se cede a **SC-10** con una marca explícita, no confiando en el orden.

#### La escalera de acciones

Lo más probable es que el antivirus estuviera **escaneando** el archivo justo cuando el juego lo
abrió — un bloqueo momentáneo, típico del primer arranque tras instalar. Eso se arregla reintentando.
Por eso **no se pide administrador de entrada**: mandar a alguien a bajar defensas para un problema
que se resolvía solo es el peor desenlace posible.

| Intento | Botón | Qué hace | ¿Permisos? |
|---|---|---|---|
| 1º | *Reintentar* | Relanza sin más | No |
| 2º | *Descargarlo de nuevo* | Borra la carpeta de versión y redescarga | No |
| 3º | *Revisar el antivirus* | Pasos para que el jugador ponga la exclusión; luego repara | No (la pone él) |

`scIntentosPorFichero` (un `Map` por ruta) lleva la cuenta. **Máximo un reintento y una reparación
por archivo y sesión**: sin ese tope la escalera es un bucle — borrar, redescargar, el antivirus
vuelve a escanear el archivo recién escrito, mismo fallo.

Las sondas (`lstatSync`) sirven **solo para descartar, nunca para confirmar**: bajo la hipótesis
principal el launcher abre el archivo sin problema mientras `javaw.exe` no puede, así que un "todo
correcto" no significa nada y no condiciona el diálogo. Detectan tres casos que el launcher sí
arregla solo y sin permisos: que sea una carpeta, que esté vacío, o que haya desaparecido.

> No copies el archivo a `%TEMP%` para "comprobar si se puede leer". Es el patrón de dropper de
> manual y puedes provocar la detección que intentabas descartar.

El mensaje es **factual, no causal**: el mismo error de Windows lo producen el antivirus, un borrado
a medias y unos permisos rotos. Solo se nombra al antivirus si `scDetectarAntivirus()` devolvió algo
**y** ya fallaron los pasos anteriores. Enseñar a añadir exclusiones para problemas que no son del
antivirus es a la vez un arreglo incorrecto y una rebaja de seguridad.

#### Alcance de la exclusión

Cuando se llega al tercer escalón se excluye `<commonDir>\mods`, **no** el directorio de datos
entero. Ahí es donde aterrizan los `.jar` que sirve nuestro CDN, así que cuanto más estrecha sea la
exclusión, menos superficie se abre si algún día la distribución se compromete.

#### Lo que el launcher no puede hacer

- **Sacar un archivo de cuarentena.** Excluir no devuelve lo ya secuestrado; por eso toda exclusión
  va seguida de redescarga, y aun así puede hacer falta restaurarlo desde el propio antivirus.
- **Leer el historial de detecciones de Defender.** `Get-MpThreat` exige elevación, y devuelve vacío
  sin distinguirse de "no hay detecciones". Eso lo tiene que mirar el jugador.
- **Poner exclusiones.** Desde la 1.17.14 tampoco en Defender: hacerlo por PowerShell elevado hacía que
  los antivirus marcaran el instalador como virus (ver «Por qué ya no hay exclusión automática»).

#### Atajo para soporte

Si el archivo que falla es un mod **opcional**, el jugador puede desactivarlo en **Ajustes → Mods** y
jugar de inmediato: `resolveModConfiguration()` lo saca de la lista `--fabric.addMods` y Fabric ni lo
abre. No es reparación —el launcher lo sigue descargando— pero desbloquea al momento.

### Al jugador se le desactivan los paquetes de recursos

No lleva código SC: no es un fallo del launcher, y por eso conviene reconocerlo. En su `latest.log`:

```
Caught error loading resourcepacks, removing all selected resourcepacks
```

Minecraft, ante un error cargando CUALQUIER paquete, los desactiva **todos** y los borra de
`options.txt`. Quién lo provocó está en las líneas de justo encima. El 2026-09-16 era Cobblemon:

```
java.lang.IllegalStateException: Unable to load model cobblemon:shedinja_Mahoraga.geo for cobblemon:shedinja
```

precedido de avisos `Expected BEGIN_ARRAY but was BEGIN_OBJECT ... .uv`: modelos con **UV por cara**,
que el lector de Cobblemon no admite. Se corrigió sacando la SC-3.2.18, y `tools/validar_pack.js` ya
no deja publicar un pack así.

Dos cosas más que mirar cuando se repita:

- **¿La región le fuerza un pack?** `resource-pack=` en su `server.properties` gana al del launcher, y
  si apunta a una versión vieja el jugador carga esa. Ver [DISTRIBUCION.md](DISTRIBUCION.md).
- **El launcher lo repone solo** al abrir, salvo que el jugador lo apagara a propósito desde Ajustes
  (ver [PAQUETES-Y-SHADERS.md](PAQUETES-Y-SHADERS.md)). Con versiones anteriores hay que decirle:
  **Ajustes → Paquetes** y activar SC-Pack.

### SC-04 · Fallo de descarga, y el bloqueo de los operadores

El texto de SC-04 depende de la causa que resume helios-core (`displayable` en el informe):

| Causa | Qué es | Qué hace el launcher |
|---|---|---|
| `ETIMEDOUT` y familia | No llegan los paquetes. Movistar y O2 durante los partidos | Cambia solo a la ruta directa, si responde con certificado válido |
| `HTTP Response 520`-`524` (desde la 1.21.5) | Cloudflare no logró hablar con el origen (caído, lleno o lento). Visto el 17-12-2026 con 769 jugadores arrancando a la vez | Igual que `ETIMEDOUT`: la ruta directa no pasa por Cloudflare |
| `ERR_SSL_WRONG_VERSION_NUMBER`, `EPROTO` | Contesta HTTP normal en el 443: portal cautivo (wifi de hotel o tren) o página de bloqueo sin TLS | Igual que `ETIMEDOUT` |
| Error de certificado | Alguien contesta con un certificado que no es el nuestro | Diagnostica los dos caminos (abajo) |
| `ENOSPC` | Disco lleno | Mensaje propio |
| `SC_HASH` (1.18.0) | El fichero llega, pero dañado o cambiado por el camino: su MD5 no es el de la lista | Lo baja hasta 3 veces; si sigue mal, mensaje propio que pide mirar el antivirus y la red. Muchos a la vez con el mismo fichero = lo publicado no coincide con la lista: comprobar el MD5 por Cloudflare |

El cambio a la ruta directa es **automático**: si se arregla solo, el jugador no llega a ver el error, y si has recibido un informe SC-04 es que no se pudo. Una vez cambiada, la ruta directa **se mantiene mientras funcione**; si es ella la que falla **y la normal ya responde**, el launcher vuelve a la normal para el siguiente intento (ver [DISTRIBUCION.md](DISTRIBUCION.md)). Si fallan las dos a la vez, lo más probable es que el jugador se haya quedado sin conexión, y no se toca nada. La línea `Ruta:` del informe dice por cuál fue el intento que falló, por cuál va ahora y cuántos cambios automáticos lleva la sesión. Hasta la 1.6.0 había que pulsar Reintentar y **solo** se probaba con timeouts, así que a los clientes de Digi no les saltaba nunca.

> Mientras falla la descarga, el proceso hijo sale con código 1. Ese cierre **ya no pinta SC-05**: el fallo lo gestiona SC-04. Si ves un SC-05 con `exited with code 1` justo después de un fallo de descarga en un informe de la 1.6.0, era eso.

#### Diagnóstico de certificado

Con un fallo de certificado, `scDiagnosticarTls()` lee el certificado que presenta cada una de nuestras dos rutas y prueba la directa con validación completa. Las dos rutas están en proveedores distintos con autoridades distintas (Google Trust Services en Cloudflare, Let's Encrypt en la directa), así que comparar dice dónde está el problema:

| `TLS:` en el informe | Significa | Qué ve el jugador |
|---|---|---|
| `bloqueo` | La directa valida y la normal no (certificado ajeno o sin conexión): depende de la IP, es el operador. **Digi** durante los partidos contesta por la IP bloqueada con su propio certificado para enseñar un aviso | Nada: cambia de ruta y sigue. Si llega un informe con `bloqueo`, es que ya iba por la directa y falló también, o se agotó el tope: el mensaje del operador |
| `local` | Hay pruebas de un programa: su nombre en el emisor de un certificado que no valida, o las dos rutas re-firmadas (error de **cadena**) por el **mismo** emisor | Qué programa es, por el emisor (Avast, Kaspersky, ESET, Bitdefender...), y qué opción desactivar |
| `reloj` | Los dos fallan por fecha, con emisores distintos | Que corrija la hora de Windows |
| `intermitente` | Ahora funcionan los dos | El mensaje del operador, con Reintentar |
| `desconocido` | Cualquier otra combinación. Incluye a Digi interceptando **también** la ruta directa (el mismo autofirmado en las dos) y un fallo de certificado de **nuestra** ruta directa (renovación caducada, vhost mal puesto), o un wifi con portal que da en las dos un certificado real de otro nombre | El mensaje del operador |
| `(sin comprobar)` | El fallo de este intento no fue de certificado | Lo que diga su causa |

> ⚠ Un fallo **solo** en la ruta directa no se da nunca por "antivirus". Si nuestro certificado de `directo` falla, a un cliente de Digi se le mandaría a tocar el antivirus: el mismo error de la 1.6.0. Si ves `desconocido` con `directo=` y un error de fecha o de nombre, **mira primero nuestro certificado** (`certbot certificates` en OVH-A).

> ⚠ Añadir el launcher a la **lista blanca** del antivirus no desactiva su análisis de HTTPS. Un jugador del 2026-09-12 lo hizo, siguió igual y el mensaje antiguo le había mandado ahí. Su caso era un bloqueo de operador, en casa, en sábado de partido.

> 🔒 `scLeerCertificado()` usa `rejectUnauthorized: false` **solo para leer el emisor**: hace el apretón de manos TLS y cierra, sin enviar ninguna petición ni usar datos de esa conexión. La decisión de cambiar de ruta la toma `scSondearRutaDirecta()`, que valida de forma normal: si alguien intercepta también la ruta directa, no se cambia nada. **No relajes nunca esa sonda.** Y el nombre del emisor lo controla quien intercepta: se escapa, se recorta y se sustituye con función antes de pintarlo.

Máximo dos cambios automáticos de ruta por sesión (`SC_MAX_CAMBIOS_RUTA`), para que un fallo que no se arregla así no se convierta en un bucle. Volver a la normal cuando falla la directa no cuenta como cambio, y con el tope agotado se sigue diagnosticando, para que el mensaje sea del fallo actual.

## Se queda parado sin ningún error (desde 1.21.6)

«Comprobando el sistema 0 %» para siempre en la 1.21.5 o anterior (ticket #0415) es la búsqueda de Java esperando a un
PowerShell estropeado. No son los drivers ni el perfil. Que instale la versión nueva a mano: en esos PC la actualización
automática también falla (`Get-AuthenticodeSignature` en `launcher.log`).

Desde la 1.21.6 cada paso tras JUGAR tiene un tiempo máximo y acaba en un código:

| Paso | Máximo | Sale como |
|---|---|---|
| Buscar Java del sistema (solo si el nuestro falla) | 20 s | se sigue sin él |
| Comprobar que Java arranca | 60 s | SC-14 si es el recién instalado |
| Extraer Java | 10 min | SC-02 |
| Verificar archivos sin noticias | 6 min | SC-03 |
| Descargar sin avanzar un 1 % | 15 min | SC-04 |
| Minecraft abierto sin escribir nada | 150 s | aviso «está tardando en abrir», sin código |
| Descarga de la actualización del launcher parada | 2 min | «Reintentar» / web / «Jugar sin actualizar» |

En `launcher.log`, tras «Launching game..» sale siempre «Buscando Java..» o «Validating files.».

## Avisos anónimos de error (desde 1.16.12)

Cada fallo de arranque (`scFalloArranque`) envía, además de guardar el informe, una petición
`GET /launcher/informe.txt?c=SC-04&v=1.16.12&p=pro&r=normal&t=red` a un fichero vacío: primero por
`directo.servidorcobblemon.es` (funciona con el bloqueo de LaLiga) y, si falla, por la ruta normal. Un
mismo código cuenta una vez por minuto. Se apaga en Ajustes → Launcher (`enviarErrores`).

- **Recuento:** `tools/sc-stats.py` (OVH-A, cada 5 min) cuenta jugadores DISTINTOS por código y día en
  `packs_cf.log*` y `packs_directo.log*`, sin guardar las IP, y lo publica en `stats.json` → `informes`
  (`hoy`, `ayer`, `versiones_hoy`, `directa_hoy`, `ultima_hora`). `SC-99` es el código de pruebas y no cuenta.
- **Alerta:** `/opt/mc-monitor/monitor.py` (Hetzner, cada 2 min) manda un privado a Felix cuando 5 o más
  jugadores distintos tienen el mismo código en la última hora; no repite hasta que ese código baja de 2.
- **SC-90 (interno, no se enseña al jugador):** el juego se cerró con error DESPUÉS de entrar. Lleva además
  `m` (paquete del primer marco de la traza que no es de Java, Minecraft ni Fabric, p. ej. `com.cobblemon.mod`),
  `x` (tipo de excepción) y `e` (código de salida), sacados por `scPistaCrash()` del crash report más reciente.
  En `stats.json`: `crash_mods_hoy` y `crash_excepciones_hoy`. Nunca el mensaje ni el informe: llevan rutas y usuario.
- **Pistas (desde 1.16.18).** Con solo el código no se podía arreglar casi nada (revisión del 20-10: 2 `NoSuchMethodError`
  en LITE sin saber qué método, SC-04 «otro», SC-05 y SC-06 sin más dato). Ahora SC-90 y todos los fallos de arranque
  llevan, cuando los hay y siempre como identificadores limpios (`[A-Za-z0-9._-]`, 60 caracteres):

  | Campo | Qué es | De dónde sale |
  |---|---|---|
  | `d` | Lo que falta en un `NoSuchMethodError`, `NoClassDefFoundError`… (`…battle.BattleGUI.renderTypeIcon`) | `scPistaCrash()` |
  | `w` | Solo SC-90, desde la 1.17.23 (17-11): qué recurso del pack no encontró Cobblemon: `grupo`, `animacion`, `poser`, `modelo`, `textura` o `pose`. Solo cuenta la línea entera de una `IllegalArgumentException`/`IllegalStateException` cuyo primer marco es el render de Cobblemon (`com.cobblemon.mod.common.client.render.…`) | `scRecursoCobblemonQueFalta()`, desde `scAvisoCrashPartida()` |
  | `b` | Solo SC-90, desde la 1.17.23: `tipo.nombre` de ese recurso (`grupo.zeraora`, `animacion.medicham.ground_idle`; sin recortar: si no cabe en 60, solo el grupo, y si tampoco, nada). El servidor solo lo cuenta si su tipo es el `w` de la misma petición | `scRecursoCobblemonQueFalta()` (llamada desde `scAvisoCrashPartida()`), de los mensajes `Unknown animation group: …`, `Animation … not found in animation group …`, `Unable to find a poser/model/texture for …`, `No poser found for name: …`, `Unknown pose type …` |
  | `y` | Mod del mixin que mete código en la clase que falla (`cobblemonextendedbattleui`) | «Mixins in Stacktrace» o `handler$zxx000$modid$` |
  | `l` | DLL donde murió Java (`nvoglv64.dll` = driver NVIDIA) | `Problematic frame` de `hs_err_pid*.log` (`scHsErrDe()`) |
  | `x` | En arranque, el error del sistema (`ECONNRESET`, `EPERM`…) o la excepción Java | `scPistaError()` |
  | `e` / `h` | Código de salida / estado HTTP | `scPistaError()` |
  | `z` | Cuántos mods propios activos tiene en `mods/` (solo el número, máx. 99) | `scModsPropios()` |
  | `k` | SC-04 y SC-03 (desde la 1.17.5): clase fija del fallo de descarga (`bloqueado`, `hash`, `http`, `cortada`, `nofichero`, `tamano`, `proceso`, `codigo`, `red`, `cert`, `disco`, `otro`) | `scTipoFalloDescarga()`, del mensaje y el código, no de la pila |
  | `n` | SC-04: nombre del error (`HTTPError`, `RequestError`…). SC-03: código de Node (`EPERM`, `EBUSY` = antivirus o bloqueo; `ENOSPC` = disco; `ENOENT` = falta un fichero) | `err.name` / `scCodigoErrorNode()` |

  Desde la versión siguiente a la 1.17.2 (23-10): `d` también sale en `NoClassDefFoundError: Could not initialize
  class X` (los SC-90 de Voice Chat de 21-23/10 llegaban sin clase), y `k`/`n` existen porque los SC-04 de 19-23/10
  eran casi todos `t=otro` sin código ni HTTP. `sc-stats.py` los guarda desde esa misma fecha (`CAMPOS_PISTA`).

  `sc-stats.py` los guarda como `inf_p_<código>_<campo>_<valor>` (tope de 50 valores por código, campo y día) y publica
  `informes.pistas_hoy` / `pistas_ayer` (`{código: {campo: {valor: jugadores}}}`) e `informes.serie` (30 días de jugadores
  por código, para ver si un arreglo hace bajar un fallo).
- **Cierres nativos (desde 1.16.18).** Los códigos de salida `3221226505` (0xC0000409), `3221225477` (0xC0000005) y
  `3221225725` (0xC00000FD), y sus formas negativas, son un cierre de golpe sin crash report: driver gráfico o una
  superposición (Discord, RivaTuner, barra de juego). Antes del 20-10 el jugador no veía nada a media partida y SC-06
  genérico al arrancar; ahora sale el aviso de gráficos (SC-12, texto `errCierreNativo`) con el enlace de su marca si la
  DLL la delata. A media partida no se manda un segundo aviso: ya cuenta como SC-90.
- **SC-09 (desde 1.16.18):** sin cuenta seleccionada, JUGAR abre directamente la pantalla de iniciar sesión (y vuelve a la
  principal al terminar) en vez del error que mandaba a Ajustes → Cuenta. Se sigue contando con `x=sincuenta`.
- **Pistas del equipo y nuevas (1.17.9, revisión de avisos del 27-10).** En todos los avisos del launcher: `a` procesador
  real (`x64`, `arm64`: un Windows ARM ejecuta el launcher emulado y `os.arch()` mentía) y `s` compilación de Windows
  (`19045` = Win 10 22H2, `22631` = Win 11 23H2). En SC-06, SC-12, SC-13 y SC-90: `g` marca de la gráfica
  (`nvidia`, `amd`, `intel`, `otra`, `desconocida`). En SC-90: `f` qué dejó el juego (`crash`, `hserr`, `nada`) y
  `u` minutos jugados por tramos (`0m`, `2m`, `5m` … `240m`). En SC-14: `x` = por qué no arranca Java según
  `scSondaJava()` (`borrado`, `vacio`, `EPERM`/`EACCES`/`UNKNOWN`, `colgado`, `salidaN`, `ok`) y `q` antivirus como
  clase fija (`defender`, `avast`, `kaspersky`…, `otro`, `ninguno`). Desde la 1.17.14 `q` sale de las carpetas de
  Archivos de programa (`sincarpeta` = ninguna de terceros: Defender o uno de la Microsoft Store; `varios` = más de
  una), no del registro de Windows: puede ser un antivirus ya desinstalado. En SC-03: `k=json` (un JSON local a medias) y `n`
  también con el nombre del error (`TypeError`) o `sindetalle` si el receptor no supo describirlo.
- **SC-19 (1.17.9):** `n` cuántos archivos (máx. 99), `t` `mods`/`java`/`ambos`, `q` antivirus. La huella
  (`<launcher>/sc-huella.json`) se escribe cuando la partida carga; solo cuenta lo que la distribución sigue pidiendo,
  y lo que borra el propio launcher (reparar un módulo SC-15, reparar Java) se quita antes.
- **SC-05 falso (arreglado en la 1.17.9):** el receptor manda su error y sale con `process.exit(1)`; helios-core hace
  `disconnect()` al recibirlo y, con el canal ya cerrado, Node emite `ERR_IPC_DISCONNECTED`, que pintaba SC-05 encima
  del SC-03/SC-04 real (11 avisos el 24-25/10). Ahora ese `'error'` se ignora; una muerte real sigue saliendo por el `close`.
- **Cierres hechos por Windows (1.17.9):** `0x40010004` (1073807364) y `0xC000013A` ya no cuentan como SC-90 ni
  enseñan nada: es Windows terminando el juego (apagado, cerrar sesión). `0xCFFFFFFF` (3489660927) sí cuenta: suele ser
  un cuelgue que el jugador cierra a la fuerza; `f` y `u` dirán más.
- **Privacidad:** viaja solo lo de arriba. Está en `PRIVACY.md`.

## Recursos rotos dentro del juego: SC-91, SC-92 y SC-93 (desde 1.16.13)

El launcher no ve nada de lo que pasa dentro del juego. El mod **SC Avisos Cliente**
(`E:/PROYECTOS-MC/sc-avisos-cliente`, en los tres perfiles) mira desde dentro y avisa por el mismo canal
anónimo, con códigos que **no se enseñan al jugador**:

| Código | Qué ha pasado | Campos | Primera cosa que mirar |
|---|---|---|---|
| **SC-89** | El juego dibuja las pantallas pero ninguna letra (sc-avisos-cliente 1.10.0, 19-12): tras cada carga de recursos pinta una caja negra con texto blanco en una esquina, lee los píxeles y, si la caja vuelve negra sin un píxel claro tres veces seguidas, avisa y deja `.sc-sin-letras` en la carpeta del juego | `g` = gráfica (`GL_RENDERER` con `-` en lugar de espacios y paréntesis) | En el móvil la app (`ScLetras`, desde la versión que lo lleve) lee la marca antes de la siguiente partida y prueba otro renderizador. El log del juego lleva siempre `[SC Avisos] letters test: ok / no letters / unclear` |
| **SC-91** | Tras cargar recursos, el SC-Pack no está activo | `x`: `error` (el juego los quitó todos tras un fallo), `apagado` (está pero no activado), `falta` (no hay `SC-Pack.zip`) | `error`: el SC-93 del mismo rato dice qué modelo lo tumbó. `apagado`/`falta`: la reposición de `sc$repararPacksBorradosPorElJuego()` |
| **SC-92** | Texturas que faltan en los packs cargados, aparte de las conocidas | `n` (cuántas; `5000-mas` si pasa del tope), `m` (namespace de la primera), `t` (la primera, con `:` y `/` como `.`) | Que la textura `t` exista en el pack publicado |
| **SC-93** | Un modelo de Cobblemon falla o tumba el juego | `x`: `parte` (`Can't find part`, el crash de Wartortle del 15-09), `modelo` (`Unable to load model … for …`), `pose` (`Failed to deserialize pose`), `geo` (un `.geo.json` que no se lee); `m`: hueso, modelo, grupo de animación o fichero | `herramientas/crash_item_clase.js` y `validar_pack.js` sobre el pack publicado |
| **SC-95** | El juego se cierra con un crash que pasa por TouchController (mod táctil del móvil, alpha; desde sc-avisos-cliente 1.6.0, 11-11) | `k` = clase de la excepción; `f` = primera clase.método de TouchController (`top.fifthlight.*`, con `-` en lugar de `$`) | Buscar `f` en el código de TouchController (LGPL, github.com/TouchController/TouchController); los cierres del móvil sin esta causa siguen llegando como SC-45 |
| **SC-96** | Una excepción que pasa por TouchController quedó en el log y el juego siguió | `k`, `f` como SC-95 | Igual que SC-95 |
| **SC-97** | El juego estuvo congelado 5 s o más estando en un mundo (sc-avisos-cliente 1.8.0, 27-11; primer congelón de la sesión). **Aviso de rendimiento, no un fallo:** ~110 jugadores al día, 5-6 por hora (28-11); el vigía solo avisa desde 15 en una hora | `d` segundos, `m` memoria máxima MB, `u` memoria usada MB al congelarse, `a` 1 = móvil, `f` 1 = ventana con foco. Desde la 1.9.0 (08-12): `e` punto del código donde estaba parado, `s` segundos desde que apareció el mundo, `n` número de mundo desde que abrió el juego, `o` pantalla abierta, `i` 1 = con shaders | `Congelones.java`; qué los causa: `sc-avisos-cliente/herramientas/lugares-sc97.sh`; mirar si `u` va pegada a `m` (falta memoria) o `d` muy largo con `f=0` (ventana minimizada) |
| **SC-98** | Desconexión por «Timed out» (sc-avisos-cliente 1.8.0) | `t` 1 = hubo congelón en los 2 min previos, `m`, `a` como SC-97 | Comparar con SC-97 del mismo día: cuántos timeouts explica un congelón |

- **Cuándo mira:** al terminar cada carga de recursos (al arrancar, F3+T o al cambiar packs: cuando se quita la
  pantalla de carga), al vaciar el juego los packs por un error (`clearResourcePacksOnError`) y justo antes de
  cerrarse por un crash (`Minecraft.crash`, el envío espera hasta 6 s). Cada código sale **una vez por partida**.
- **Ruido conocido, que NO cuenta** (calibrado en 149 registros reales de julio a octubre y en los clientes de prueba
  PRO/LITE/SUPER LITE con la SC-3.2.75): las 7 texturas que faltan en todos los PRO al arrancar
  (`minecraft:item/shield`, `crossbow`, `butterfree_bonnet`, `guis/pixel`, y los namespaces `_iainternal` y `myitems`
  de objetos de plugins) y los `Unable to load model: 'zcrystals:item/tera_orb' referenced from …` de modelos de
  objetos. Si se arregla o aparece ruido nuevo de ese tipo, se cambia `Detector.BASE` / `NS_IGNORADOS`.
- **Si el jugador apagó el SC-Pack a propósito** (Ajustes → Paquetes, `.sc-packs-apagados.json`) no hay SC-91.
- **Copias viejas del SC-Pack (`o=sc-viejo`), borradas solas** (Felix, 23-10): antes de cada partida
  `sc$quitarPacksScViejos()` (settings.js) borra de `resourcepacks/` todo `.zip` que empiece por `SC-` o `SC ` salvo
  `SC-Pack.zip` y lo que liste la distribución, y lo quita de `options.txt` y de la lista de apagados. No hace nada sin
  `SC-Pack.zip` descargado ni con el juego abierto. Motivo: los SC-93 de `shedinja_anime2026` de 19-23/10 venían todos
  de copias viejas (está en la 3.1.6, 3.1.8 y 3.2.71, no en la 3.2.90).
- **SC-94 (mod 1.2.0):** `x=arreglado` cuando el mod corrige el `app-update.yml` roto de un launcher 1.16.16–1.16.18 (ver
  `DISTRIBUCION.md`, incidente del 21/10). Debe subir unos días y luego quedarse a cero. Solo se manda con los avisos
  anónimos activos (`-Dsc.avisos=1`): hasta el 21/10 06:00 no había llegado ninguno. Desde el mod **1.2.1**, si el
  launcher que lanzó el juego aún tiene el nombre roto en memoria, se reinicia solo al cerrar el juego (mismo apartado).
- **Origen del recurso (`o`, mod 1.1.0).** SC-92 y SC-93 (`geo` y `modelo`) dicen qué clase de pack sirve el fichero:
  `sc` (nuestro `SC-Pack.zip`), `sc-viejo` (otro zip `SC-…` en la carpeta del jugador: una copia vieja nuestra),
  `otro` (un pack que añadió el jugador), `mod`, `juego` o `nada` (nadie lo trae). Nunca el nombre del pack. Motivo: los
  primeros avisos (18-20/10: `shedinja_anime2026` ×3, una pose de Greninja, Sudowoodo) no estaban en NINGÚN SC-Pack
  publicado (3.2.73–3.2.77 comprobados) ni fallaban en el cliente de Felix; sin `o` parecían fallos nuestros.
- **SC-91 `apagado` (mod 1.1.0):** además del aviso, el jugador ve una notificación en pantalla, una vez por partida, que
  le dice que sin el SC-Pack no verá skins ni menús y dónde activarlo. El launcher ya lo reactiva antes de cada partida
  desde la 1.16.15, así que esto cubre al que lo apaga a media partida desde la pantalla de paquetes del juego.
- **Interruptor:** el launcher pasa `-Dsc.avisos=1` solo con «Enviar avisos de error anónimos» activado
  (`sc$argsAvisos()` en `processbuilder.js`, junto a `-Dsc.launcher` y `-Dsc.perfil`). Sin esa propiedad (otro
  launcher, la 1.16.12 o anteriores) el mod no envía nada. Además, `config/sc_avisos_cliente.properties` →
  `enviar=false` lo apaga en ese PC. Lo que detecta siempre queda en `latest.log` con `[SC Avisos]`.
- **Recuento y alerta:** `sc-stats.py` los cuenta como los demás y además publica `informes.recursos_hoy`
  (`{código: {x|m|t|o: {valor: jugadores}}}`); `mc-monitor` manda el privado con los tres valores más repetidos.
