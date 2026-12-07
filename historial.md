# SC Launcher · historial

## 2026-12-07 ~17:20 RD · 1.17.31: el login de Microsoft reintenta los fallos pasajeros
- Pedido (Felix): ticket 0211, Norty_666 veía «Error desconocido al entrar» con su cuenta Microsoft; al reabrir el launcher entró. Eligió arreglar y publicar.
- Causa: falló uno de los 5 pasos del login (no se sabe cuál: no hay registro suyo). got no reintenta los POST (4 de los 5), el aviso no decía qué falló y «Reintentar» solo cerraba el aviso.
- Cambios: `scConReintento` (2 reintentos; el canje del código o del refresh_token solo si la petición no llegó a salir; el 429 no se repite); aviso con paso y código; «Reintentar» reabre el login; si falla el primer login se vuelve a las opciones; cancelar anula el intento (Codex).
- Verificado: 14 casos en el launcher con servidor HTTP falso, y «Reintentar» abre login.live.com. Codex CERRADO. Release firmada con 19 ficheros, los 4 `.yml` públicos = 1.17.31, exe en OVH-A con sha512 y tamaño por Cloudflare iguales. Novedad `2026-12-07-launcher-1.17.31`.
- Sin probar: un login real completo con una cuenta Microsoft ni la actualización automática desde la 1.17.30 instalada.
- Mejoras menores de Codex sin hacer: respetar `Retry-After`, avisar de esperar con un 429 y decir el paso en el aviso de los 60 s.
- PC nuevo: hubo que instalar SimplySign Desktop y preparar la caché de electron-builder (`docs/DISTRIBUCION.md`, paso 2 de la firma).
- Cierre: cerrada

## 2026-12-03 ~13:05 RD · Optimización de PC y móvil (bloques A-D), con vuelta a Sodium 0.6 por Bobby
- Pedido (Felix): optimizar de verdad PC (PRO, LITE, SUPER LITE) y móvil, con todo compatible. Eligió los 4 bloques.
- Publicado (12:38 RD) con `tools/cambia_mods.js`: 29 jars, Sodium 0.8.13, CobbleBoost 1.3.2, sc-memoria-cliente 1.9.2/1.8.2 (mixin `shouldSkipSpawn`), Dynamic FPS y actualizaciones.
  - Móviles: siguen en Sodium 0.6. 2.4.208, Lite r2 y PRO r12 llevan options.txt más ligero (nubes, AO, distancia de entidades).
- 13:05 RD, Felix: «Volver a Sodium 0.6 con Bobby», porque Bobby no tiene versión para Sodium 0.8. Vuelve la pila 0.6 con EBE, Bobby y Borderless, y el resto de mejoras se queda.
  - LITE lleva `bobby.conf` sin MD5 (16 chunks, 14 días).
- Verificado:
  - Cliente con 212 mods: sin errores de mixin, en la red en 63 s.
  - Manifiesto y jars por Cloudflare: 29 + 16 sin fallos.
  - Los 3 mrpack del móvil revisados con script: 0 fallos y hash igual por Cloudflare.
  - Novedades `…modpack-PC-el-juego-deja-de-forzar…` y `2026-12-03-movil-2.4.208`, con lector CLARO.
- Detalle y vuelta atrás: `docs/PLAN-OPTIMIZACION-2026-12.md`.
- Sin medir: FPS reales en PC y en un móvil de verdad.
- Pendiente: llevar Bobby (código de 5.2.11.1), EBE y Borderless a Sodium 0.8 para poder volver a 0.8; el A/B de ModernFix `dynamic_resources`.
- 13:35 RD: Bobby adaptado a Sodium 0.8 en `E:/PROYECTOS-MC/bobby-sc`, rama `sc/1.21.1-sodium08` (05a5854), jar `bobby-5.2.4.1-sc.1+mc1.21.jar`.
  - El cambio: el plugin salta `SodiumGameOptionPagesMixin` cuando Sodium no tiene esa clase.
  - Verificado: firmas de `ChunkTracker`/`ChunkTrackerHolder` iguales en 0.8.13; cliente con Sodium 0.8 y 209 mods, sin errores de mixin, dentro en 63 s.
  - Sin probar: que dibuje chunks guardados al moverse (en el Lobby no se puede mover al jugador de pruebas).
  - En Sodium 0.8 el tope de distancia de `bobby.conf` (16 en LITE) no se aplica: haría falta portar `SodiumConfigEntrypoint`.
- 14:00 RD: EBE (`E:/PROYECTOS-MC/ebe-sc`, 478f86e, 0.10.2-sc.1) y Borderless (`borderless-sc`, c3276ce, 2.4.1-sc.1) adaptados a Sodium 0.8, ramas `sc/1.21.1-sodium08` sin subir.
  - Cliente local con las 3 adaptaciones (212 mods): sin errores. Bobby guarda terreno al moverse con Sodium 0.8 (11 ficheros, 3,8 MB en `.bobby`).
  - Sin probar: abrir un cofre (EBE) y F11 (Borderless). El código fuente modificado (LGPL/GPL) debe publicarse antes de repartir los jars: preguntar a Felix.
- 14:25 RD · Aviso «set 6 GB» de CobbleBoost (Felix: «el pack lite tiene 4 gb de ram es lo que hay»): lo trajo CobbleBoost 1.3.2 (MemoryGuard), en inglés, a todo el que tenga < 6 GB.
  - sc-memoria-cliente 1.9.3 (PC, b522c37) y 1.8.3 (móvil, 77f181a): `CobbleBoostMemoryGuardMixin` anula `allocationAdvice()` y pasa sus otros dos mensajes a claves propias en español. La liberación de memoria sigue igual.
  - Verificado: reproducido con 1.9.2 a 3 GB; con 1.9.3 «CobbleBoostMemoryGuardMixin active» y sin aviso. Manifiesto PC 9b344c98 + jars por Cloudflare (0 fallos; copia `_backup-memoria193-20261203-181321`). Móvil 2.4.210, Lite r2 y PRO r12 llevan la versión nueva, tamaño igual por Cloudflare.
  - Sin ver en vivo: los dos mensajes en español (solo salen con la RAM casi llena).
- 14:41 RD · Felix: «Publicar código y subir 0.8». Código en GitHub público, forks enlazados a los originales con su licencia: `Chaktet/bobby-sc` (GPL-3.0), `Chaktet/ebe-sc` (LGPL-3.0), `Chaktet/borderless-sc` (GPL-3.0), rama por defecto `sc/1.21.1-sodium08`.
  - Probado en Pruebas con cliente (Sodium 0.8 + 3 adaptaciones + sc-memoria 1.9.3): cofre abierto y cerrado se sigue dibujando (EBE); F11 pasa a pantalla completa sin bordes y vuelve (Borderless, log `[FullscreenFix]`); sin errores. La plataforma de prueba (2000,199,2000) se quitó.
  - Publicado PC: Sodium 0.8.13, Iris 1.8.14-beta.1, Sodium Extra 0.9.4, Reese's 2.2.6, MoreCulling 1.0.11 y los 3 forks (15 jars). Manifiesto 78a33671 por Cloudflare, 15 jars sin fallos; copia `_backup-sodium08-20261203-184058`. Vuelta atrás: restaurar esa copia.
  - .mrpack 1.1.328 (PRO/LITE/SUPER LITE) APTO con la pila 0.8; Móvil PRO r12 sigue con su pila 0.6 del móvil.
  - Novedad `2026-12-03-modpack-Ya-no-sale-el-aviso-en-ingles-de-set-6-GB` (lector CLARO). El paso a Sodium 0.8 no lleva novedad (rendimiento invisible, sin FPS medidos).
  - FPS sin medir.
- 15:45 RD · Tope de 16 chunks de Bobby en LITE con Sodium 0.8 (Felix): Bobby 5.2.4.1-sc.2 (`Chaktet/bobby-sc` d48e5c1) trae el `SodiumConfigEntrypoint` de 5.2.11.1 en un source set `sodium08` (compila contra Sodium 0.8.13). Sin el salto de Iris ≤ 1.10 de upstream: con nuestro Iris 1.8.14-beta.1 la pantalla de vídeo abre sin errores.
  - Verificado en cliente: con `bobby.conf` de LITE el deslizador de Sodium pasa de `Range[2,32]` a `Range[2,16]`. Publicado en PRO y LITE (manifiesto 4bce51ba, 2 jars por Cloudflare sin fallos, copia `_backup-bobby2-20261203-194552`).
  - Ojo pruebas: `lanza.js` sobrescribe `config/bobby.conf` del cliente al arrancar; para probar el tope, escribirlo con el juego abierto (Bobby lo recarga solo).
- Cierre: cerrada

## 2026-12-03 ~10:05 RD · Novedades compactas y pestañas repartidas (1.17.30)
- Pedido (Felix): ver más novedades a la vez y que cada cosa salga en su pestaña (servidor / launcher y modpack).
- Causas: solo se guardaban las 40 últimas (136 en 14 días = menos de 2 días) en tarjetas grandes (1-2 a la vista); un `novedades.json` de más de 512 KB se rechazaba entero (hoy ~310 KB y creciendo); modpack, pack y móvil caían en «Novedades del servidor».
- Cambios (`novedades.js`, `scpokenav.css`, `_custom.toml`): hasta 600 entradas y 4 MB; una fila por novedad agrupada por día, se despliega al pulsar; filtros Todo / Lo nuevo / Cambios / Arreglos (retoque va con arreglos); «Ver N más antiguas» (21 días por tanda); «Launcher y modpack» = launcher + modpack + pack + móvil.
- Verificado: launcher de prueba por CDP a 1100x700: 7 filas a la vista, 0 desbordes, filtros y despliegue bien, cada pestaña con sus tipos. Release firmada v1.17.30 (publisher OK; Mac/Linux/Catalina de la ejecución de `main` bc765d8, la de la etiqueta canceló build-mac), los 4 `latest*.yml` = 1.17.30, exe versionado en el VPS (sha512 OK, Content-Length = local), aviso de launcher viejo puesto. Novedad `2026-12-03-launcher-1.17.30`.
- Ojo: los launchers < 1.17.30 siguen rechazando el fichero cuando pase de 512 KB (se ponen al día solos al abrirlos).
- Cierre: cerrada
## 2026-12-02 ~23:00 RD · Eventos anteriores en el launcher y «a veces no salen» (1.17.29)
- Pedido (Felix): ver los eventos y torneos antiguos y que la pestaña se actualice mejor.
- Causas: lo terminado se quitaba al momento; una consulta fallida vaciaba todo; reloj del PC adelantado = sin datos; al abrir la pestaña no se volvía a pedir.
- Cambios: apartado «Anteriores» + días pasados en el calendario (`eventos.js`); `servidor/sc-launcher-estado.py` publica `launcher/historial.json` (desplegado en OVH-A, copia `/home/ubuntu/_backups/sc-launcher-estado/*.20261202`; evento 78 «prueba insana» oculto).
- Verificado: launcher de prueba por CDP (99 eventos, fallos de red/consulta/reloj), Codex 9 hallazgos (5 arreglados, 4 aceptados), release firmada v1.17.29 con Win/Mac/Linux/Catalina, `latest*.yml` = 1.17.29, exe versionado en el VPS (sha512 = latest.yml), novedad `2026-12-02-launcher-1.17.29`.
- No incluido: raids legendarias y Community Days no entran en «Anteriores» (no hay registro de cuáles ocurrieron). Discord: lo decide Felix.
- Cierre: cerrada

## Estado actual
- **1.17.30 publicada (03-12 ~10:05 RD): Novedades en lista compacta por día con filtros; pack/modpack/móvil en «Launcher y modpack».**
- **1.17.29 publicada (02-12 ~23:00 RD): pestaña Eventos con «Anteriores» (`launcher/historial.json`, lo escribe el cron de OVH-A cada minuto si cambia).**
- **PRO sin Distant Horizons, con Bobby (02-12 ~00:40 RD, Felix: «Quitar DH, poner Bobby»).** distribution.json en
  vivo md5 e0495a3… (copia `distribution.json.bak-dhabobby-20261202`), Bobby por Cloudflare = manifiesto. El launcher
  arma la lista de mods desde la distribución, así que DH deja de cargarse solo. `scdhajuste.js` queda inerte (sin
  toml de la distribución); se puede quitar en la próxima versión del launcher. Lo de abajo sobre DH queda como historia.
  **Felix 02-12: ninguna novedad de Distant Horizons se publica.** Vistas previas descartadas en «diseño-pruebas»:
  1577485307442499636 («Ver más lejos en PRO y LITE»), 1577528797530427613 (1.17.27), 1577532654381834303 (1.17.28),
  1577544729686704149 («PRO: Bobby en lugar de DH»). Ninguna llegó a `novedades.json`. Notas de las releases
  v1.17.27/v1.17.28 en GitHub cambiadas a «Mejoras internas del launcher» + aviso (sin DH).
- **1.17.28 publicada (01-12 ~23:55 RD, Felix: «Publicar ya los dos»): DH sin cave culling y calidad vertical HIGH.**
  Para el spawn de Kanto (y=-50, bajo techo) y la ciudad pintados como paredes/columnas de lejos. Toml en vivo (1394 B,
  md5 abe29ed…) y marcador `.sc-dh-ajuste-2` (llega también a quien tenía el -1). **Sin probar en un cliente** (sin RAM
  para el cliente de pruebas). Un jugador dice que lo arregló él en el menú de DH (botón junto al FOV): falta saber qué cambió.
- **Distant Horizons 3.3.3 en PRO y Bobby 5.2.4.1 en LITE (01-12 ~20:30 hora RD), los dos en `optionalon`.** Sin
  Vista previa de la novedad en «diseño-pruebas»; la publica Felix. Solo dibujan chunks que el servidor ya mandó:
  la distancia del servidor la lleva el plugin SCVistaDinamica (`E:/PROYECTOS-MC/SCVistaDinamica/historial.md`).
  Glitch de columnas estiradas de un jugador (RTX 4060, Complementary r5.6.1 HIGH, DH 3.3.3, D:6): **no reproducido**
  el 01-12 ~22:00 RD en Pruebas con DH + Complementary, distancia 6, de noche en hierba alta (capturas en
  `E:/tmp/vista-lejana/dh/`). Felix eligió «config prudente»: `config/DistantHorizons.toml` en PRO desde el 01-12
  ~22:20 RD (solo `overdrawPrevention = 0.4`, sin hash: llega a instalaciones nuevas y a quien no tenga el fichero).
  No está probado que quite el glitch (entrada de abajo).
- **1.17.27 publicada (01-12 ~23:25 RD, Felix: «Sí, sácala ahora»): DH más ligero en PRO.** Toml de la distribución
  en vivo (973 B, `?v=f206bad…`, comprobado por Cloudflare; copias `*.bak-dhligero-20261201`) y parche
  `scdhajuste.js` una vez a las instalaciones existentes. Release firmada (publisher ok), aviso puesto, exe versionado
  en OVH-A (sha512 = build, por Cloudflare 93.754.144 B). Estables siguen en la 1.17.24. Novedad: vista previa en «diseño-pruebas» (mensaje 1577528797530427613), la sube Felix.
- **1.17.26 publicada para Windows, Mac y Linux (27-11 ~17:55 hora RD): «Regiones en línea» al día.** Pide
  estado.json ~6 s después de cada escritura del servidor, también con el juego abierto si la ventana tiene el foco, y
  al volver a ella. Estables siguen en la 1.17.24. Sin novedad (Felix 27-11).
- **1.17.25 publicada para Windows, Mac y Linux (27-11 ~16:15 hora RD, Felix: «Sí, sácala ya»): apaga una vez el
  narrador a las instalaciones existentes.** Las nuevas ya traen `narrator:0`, `onboardAccessibility:false` y
  `guiScale:3` desde la distribución. Estables siguen congelados en la 1.17.24. Sin novedad (Felix 27-11).
- **1.17.24 publicada para Windows, Mac y Linux (17-11 ~22:00 hora RD, Felix: «Publícala ya»): fuera PowerShell/WMI,
  `tasklist` y `taskkill`.** Release v1.17.24 con 19 ficheros (CI run 44212669145 en verde), aviso de launcher viejo
  puesto, las cuatro fichas `latest*.yml`/`catalina-mac.yml` dicen 1.17.24 y sha512 = build. **Estables de la web
  CONGELADOS en la 1.17.24** (`SC-Launcher-setup.exe` y `-1.0.0.exe`, `chattr +i`; por Cloudflare 93.732.760 B, sha256
  `fcf96ab1…` = build, firma `Valid`; copia de la 1.17.22 en `_backups/launcher-exe-congelado-1.17.22`). Sin novedad
  (no cambia nada que el jugador vea). **Pendiente de Felix:** mandar ESE exe a Microsoft (WDSI) y a los antivirus, y
  no renovar el estable en semanas. **Sin probar antes de publicar:** una partida real desde la 1.17.24 (Felix eligió
  publicar ya): mirar SC-05/SC-14 y «juego abierto» en `stats.json` mañana. Regla nueva: ningún programa externo de
  Windows para mirar o matar procesos (`node tools/prueba-candados.js`). Entrada de hoy.
- **1.17.23 publicada para Windows, Mac y Linux (17-11 ~20:20 hora RD): el SC-90 dice qué recurso del pack no encontró
  Cobblemon** (`w` tipo, `b` = `tipo.nombre`, p. ej. `grupo.zeraora`). sc-stats.py y mc-monitor ya lo leen (desplegados).
  Pendiente: mirar los primeros `b` en `stats.json` → `informes.pistas_hoy.SC-90.b` (o el MD del monitor) y arreglar
  esos posers en el pack. Estables siguen en la 1.17.22. Sin novedad.
- **TooManyPlayers fuera de PRO, LITE y SUPER LITE (11-11 21:00 hora RD):** su NPE en los menús de FancyMenu llenaba el log. Sin novedad publicada (pendiente del OK de Felix si se quiere).
- **1.17.22 publicada para Windows, Mac y Linux (07-11 ~19:35 hora RD; Mac/Linux del CI run 42425717741, en verde, 19 ficheros): CAUSA REAL de «Actualizando el launcher… Casi listo» para siempre** (muchos jugadores, captura de LAUTIXDY676672L en la 1.17.20). Una marca `sc-vigilante/vivo-*.json` huérfana (PC apagado o juego muerto de golpe) apuntaba a un PID que Windows había dado a un servicio (EPERM, contado como vivo) u otro programa: `hayVigilanteVivo` = true para siempre, index.js no instalaba y la puerta (<=1.17.20) se quedaba sin botones. Release, exe por GitHub y Cloudflare con sha512 = build, estables de la web renovados a la 1.17.22 (Felix OK 07-11; copia de la 1.17.15 en `_backups/launcher-exe-congelado-1.17.15`). **Los atascados en <=1.17.21 no salen solos**: instalar a mano la 1.17.22 encima (aviso arriba de la release). Sin aviso en Discord ni en el launcher (Felix 07-11). Pendiente: volver a mandar el exe estable nuevo a Microsoft (WDSI) y antivirus.
- **1.17.21 publicada para Windows, Mac y Linux (06-11 ~19:40 hora RD, Felix: «Sí, publícala»):** la puerta ya no se
  queda para siempre en «Actualizando el launcher… / Casi listo» (jugador con PC lento; entrada de hoy). Firmada
  (`comprueba-publisher` ok, asar con el arreglo), release v1.17.21 con 19 ficheros (CI run 42311080545 en verde), aviso
  de launcher viejo puesto, las 4 fichas públicas = build, exe por GitHub y por Cloudflare con sha512 = build;
  `SC-Launcher-setup-1.17.21.exe` en OVH-A. Estables siguen en la 1.17.15. **Sin novedad** (Felix 06-11). `launcher_auto.js` renovó los 3 .dmg y el
  .AppImage a la 1.17.21 (23:37 UTC = 19:37 hora RD). El jugador atascado
  sigue en la versión vieja: cerrar el launcher en el Administrador de tareas e instalar encima el de la web.
- **1.17.20 publicada para Windows, Mac y Linux (06-11 ~12:20 hora RD):** la K de Iris enciende un shader aunque el jugador
  no haya elegido ninguno (entrada de hoy). Firmada (`comprueba-publisher` ok), release v1.17.20 con 19 ficheros (CI run
  42246443735 en verde), las 4 fichas públicas = build, exe por Cloudflare sha512 = build, versionado en OVH-A. Estables
  siguen en la 1.17.15. **Sin novedad** (Felix 06-11). **Sin probar en el juego** pulsando K.
- **1.17.19 publicada para Windows, Mac y Linux (06-11 ~09:05 hora RD, Felix: «Sí, publícala»):** el aviso «No se ha
  podido renovar tu sesión» trae el botón «Volver a iniciar sesión» y el motivo (paso · código). Primera de Windows desde
  la 1.17.16: lleva también `scRecorteInforme` (1.17.17). Firmada (`comprueba-publisher` ok; la primera vez falló con
  «No certificates were found» porque SimplySign no tenía sesión: con el certificado en el almacén `comprueba-certificado`
  dice `ConClave: True` igual, no prueba la sesión). Release v1.17.19 con 19 ficheros (CI run 42220442285, en verde),
  aviso de launcher viejo puesto, las 4 fichas `latest*.yml`/`catalina-mac.yml` públicas = build, exe por GitHub y por
  Cloudflare con sha512 = build; `SC-Launcher-setup-1.17.19.exe` en OVH-A. Estables siguen en la 1.17.15. **Sin novedad**
  (Felix 06-11). **Sin probar:** que un launcher 1.17.16 real se actualice solo a esta.
- **1.17.18 publicada SOLO para Mac y Linux (03-11 ~19:45 hora RD): CAUSA REAL del SC-12 del iMac con Catalina.**
  Los crash reports (Felix los pasó) dicen `UnsatisfiedLinkError` en `libawt.dylib` de Corretto 21.0.13: enlaza
  `/System/Library/Frameworks/JavaRuntimeSupport.framework`, que Catalina no tiene; FancyMenu carga AWT
  (`java.awt.Color`) y el juego muere al arrancar. **No era Ixeris** (quitado en Mac en la 1.17.17; no molesta).
  Medido en `libawt.dylib` (Mach-O): Corretto y Temurin 21.0.10+ = minos 11.0; Temurin 21.0.5/8/9 = minos 10.12 y
  enlazan JavaRuntimeSupport dentro de `JavaVM.framework`. Arreglo (`scjava.js`, `MAC_VIEJO` = Darwin < 20): se baja
  el JRE Temurin **21.0.9+10** (sha256 comprobado) y se deja de usar cualquier Java 21.0.10+ ya instalado (config y
  `elegir`). Probado simulando Darwin 19.6: 21.0.9 vale, Corretto 21.0.13 no. Commit 95afe9d, CI run 41728534016;
  release v1.17.18 con Windows 1.17.16 copiado (latest.yml idéntico). **Sin probar en el iMac:** que entre a jugar.
- **1.17.17 publicada SOLO para Mac y Linux (03-11 ~18:45 hora RD, Felix: «sácala», «no me cambies el Windows»):**
  el iMac 2013 con Catalina (launcher 1.17.16) daba SC-12: GLFW sin arrancar («GFLW Platform: <error>») y el informe
  cortado sin la excepción. Cambios: en macOS no se carga Ixeris (`processbuilder.js`; mueve ventana y dibujo a hilos
  distintos; ningún otro mod depende de él, 145 jars mirados); `scRecorteInforme` guarda el principio del crash report
  + el final; en Mac el SC-12 sale `errGraficosMac` sin botón de drivers (d03d753). Commits 99cce4b/dacdcb2, CI run
  41722524073 en verde (build-mac relanzado: GitHub sin máquina Mac libre). Release v1.17.17 = Mac, Catalina y Linux
  1.17.17 + **el exe, blockmap y `latest.yml` de la 1.17.16 copiados tal cual** (latest.yml idéntico byte a byte):
  Windows sigue en la 1.17.16 y no ve actualización. app.asar de Catalina comprobado (lleva los dos cambios).
  **Sin probar en el iMac:** que el juego arranque sin Ixeris; si vuelve a fallar, su informe ya trae la excepción.
  Sin novedad. Ojo: la próxima release de Windows llevará también `scRecorteInforme` (solo cambia el informe).
- **Mac con macOS 10.15 Catalina (02-11 ~21:30 hora RD, pedido por Felix):** un jugador con iMac 2013 veía el icono
  prohibido: Electron 39 pide macOS 12. Nuevo trabajo de CI `build-mac-catalina` (Intel, Electron 32.3.3, canal
  `catalina-mac.yml`; commits c628d6b, b9cb490) y la puerta ofrece su .dmg en Darwin < 21. Comprobado en CI (run
  41557227706): `LSMinimumSystemVersion` 10.15, Electron 32.3.3, arranca y sigue vivo a los 30 s en macOS Intel, y el
  actualizador pide `catalina-mac.yml`. Subidos a la release v1.17.15 (zip, dmg, blockmaps, yml) y
  `SC-Launcher-catalina-mac-x64.dmg` a `/var/www/packs` (por el enlace público sha512 = build). La guía web
  `/como-jugar/mac` (botón «Guía para Mac» de #como-entrar) tiene ahora tres botones. **Sin probar en un Catalina
  real**: falta que el jugador lo abra y entre a jugar (Java 21 y Minecraft en 10.15 tampoco se han probado).
- **Descargas de Mac y Linux, siempre la última (02-11 ~21:45 hora RD, Felix):** los .dmg y el AppImage fijos de
  `/var/www/packs` seguían en la 1.17.8. Nuevo `launcher_auto.js` en `descargas-auto` de OVH-A (cron cada 10 min,
  minuto 7, `launcher.log`; copia del crontab en `crontab.bak-launcher-20261102`): los cambia por los de la última
  release cuando el sha512 no coincide. Primera pasada: mac-x64, mac-arm64 y linux → 1.17.15; Catalina ya estaba.
  Comprobado por el enlace público (Cloudflare): los 4 dan el sha512 de la release.
- **Teclas de los mods (02-11): cero solapes de fábrica, `docs/TECLAS-MODS.md`.** En vivo: MaLiLib sin A→C, Inventory
  Profiles sin atajos salvo ordenar en ', PRO nuevo con guardar barra en 0 e Item Zoomer en Ç (manifiesto `5c43044c…`).
  Para quien ya jugaba salen en la **1.17.16, publicada (02-11 ~21:57 hora RD)**. **Sin novedad** (Felix 02-11).
- **1.17.15 publicada (02-11 ~17:50 hora RD, pedida por Felix): Punchy con animaciones en LITE y SUPER LITE** (el launcher
  escribía `file/punchy:punchy`; ahora lo pone bien y repara a quien ya lo tenía roto). Firmada (`comprueba-publisher` ok),
  release v1.17.15 con 14 ficheros (Mac/Linux del CI run 41530962104, en verde; commit fb40658), aviso de launcher viejo
  puesto, las tres `latest*.yml` dicen 1.17.15 y sha512 = build; `master` y `main` subidas. **Exe público CONGELADO en la
  1.17.15** (Felix 02-11): `SC-Launcher-setup.exe` y `-1.0.0.exe` = 1.17.15 (Cloudflare 93.702.048 B, sha256 `d224a87b…`,
  firma `Valid`) con `chattr +i`; desde ahora cada release sube solo el versionado (DISTRIBUCION.md paso 4). Felix manda
  ESTE exe a Microsoft y a los antivirus. **Sin novedad** (Felix 02-11).
- **1.17.14 publicada (02-11 ~11:15 hora RD, pedida por Felix): fuera lo que hacía que los antivirus marcaran el
  instalador.** McAfee y otros lo detectaban como virus. Quitado: exclusión de Defender por PowerShell elevado, oculto
  y codificado; lectura de exclusiones; lista de antivirus por WMI; `-ExecutionPolicy Bypass`. Ahora la exclusión la
  pone el jugador (el aviso copia la ruta, abre Seguridad de Windows y repara al pulsar «Ya la he añadido»). El antivirus
  se adivina por carpetas de Archivos de programa (en el PC de Felix hay una de Bitdefender desinstalado y McAfee no
  deja carpeta, así que siempre salen también los pasos de Defender). `q` ahora `sincarpeta`/`varios`/marca.
  Comprobado: prueba por CDP de los 3 pasos, asar firmado sin ninguno de esos textos, Codex (4 fallos arreglados),
  firma `Valid` y `comprueba-publisher` ok, release v1.17.14 con 14 ficheros (CI run 41466736751 en verde), las tres
  fichas `latest*.yml` dicen 1.17.14 y sha512 = build, los 3 exe de OVH-A renovados (por Cloudflare 93.700.208 B, sha256
  `b2057f4c…` = build, firma `Valid`). **Sin novedad (Felix 02-11: no se enseña como actualización;** la vista previa quedó solo en «diseño-pruebas»).
  **Pendiente:** Felix envía el exe
  1.17.14 como falso positivo (McAfee, Microsoft, Avast/AVG, Norton…; ya mandó el 1.17.13); `tools/comprueba-publisher.js`
  falla si se lanza desde pwsh 7 (hereda `PSModulePath`): lanzarlo con `PSModulePath` vacío.
- **Aviso para launchers 1.16.16-1.16.18 fijo en las releases (1-11, OK de Felix).** Cada release nueva: `node tools/notas-release.js vX.Y.Z --aplica`
  (DISTRIBUCION.md, paso 3b). Puesto en v1.17.13.
- **1.17.13 publicada (29-10 15:05 UTC, OK de Felix): el vigilante.** Con la partida cargada el launcher se cierra
  entero y un proceso Node de ~28 MB vigila el juego; al cerrarlo reabre el launcher con el diagnóstico. Medido en el
  PC de Felix con Minecraft real: 483 MB → 28 MB, 0 CPU. Plan + 3 revisiones de Codex: `docs/PLAN-VIGILANTE.md`.
  Firmada (`comprueba-publisher` ok), release v1.17.13 con 14 ficheros (Mac/Linux del CI run 40895716817, todo en
  verde; commit 3f78978); las tres fichas `latest*.yml` dicen 1.17.13 y el sha512 = build; `master` y `main` subidas;
  los 3 exe de OVH-A renovados (por Cloudflare 93.695.824 B, sha256 `02ae23bc…` = build, firma `Valid`). Novedad:
  `2026-10-29-launcher-1.17.13` publicada con el OK de Felix. Mirar en
  unos días: que no suban los SC-06 ni los avisos de juego duplicado; `sc-vigilante/vigilante.log` en los informes.

- **1.17.12 publicada (29-10 14:13 UTC, OK de Felix)**: aviso SC-12 con botón que abre la web del driver. Firmada (`comprueba-publisher` ok), release v1.17.12 con 14 ficheros (Mac/Linux del CI run 40887902351, todo en verde; commit dd1f784); las tres fichas `latest*.yml` dicen 1.17.12 y el sha512 = build; `master` y `main` subidas; los 3 exe de OVH-A renovados (por Cloudflare 93.685.912 B, sha256 `591c023a…` = build, firma `Valid`). Novedad `2026-10-29-launcher-1.17.12` publicada con el OK de Felix.
- **1.17.11 publicada (29-10 03:01 UTC, OK de Felix)**: SC-10 real = `_JAVA_OPTIONS` del sistema (el juego se lanza sin
  ella) + reparación automática de Java. Firmada (`comprueba-publisher` ok), release v1.17.11 con 14 ficheros
  (Mac/Linux del CI run 40808669709, todo en verde; commit 9359975); las tres fichas `latest*.yml` dicen 1.17.11 y el
  sha512 de `latest.yml` = build; `master` y `main` subidas; los 3 exe de OVH-A renovados (por Cloudflare 93.683.872 B,
  sha256 `d138efb5…` = build, firma `Valid`). Novedad: vista previa en «diseño-pruebas» (mensaje
  1565196038963339376), **sin publicar hasta el OK de Felix**. Mirar en unos días `x`/`f`/`u` de los SC-10.
  Ojo: tres worktrees con cambios en `landing.js` en sus ramas tendrán conflictos con esta versión.
- **iOS: CANCELADO (Felix, 27-10).** No se hace guía, app ni pruebas. Queda solo la investigación en
  `docs/INVESTIGACION-IOS.md` por si se retoma (la ruta gratis es Amethyst + SideStore/LiveContainer + StikDebug).
- **1.17.9 publicada (27-10, OK de Felix)**: falso SC-05, pistas nuevas de SC-03/14/90, RAM autoajustada (SC-08) y
  SC-19 «el antivirus borró archivos». Firmada (`Valid`, sello Certum, publisher ok), release v1.17.9 con 14 ficheros
  (Mac/Linux del CI run 40539470213, todo en verde); las tres fichas `latest*.yml` dicen 1.17.9; `master` y `main`
  subidas; los 3 exe de OVH-A renovados (por Cloudflare 93.673.816 B, sha256 `493a9130…` = build, firma `Valid`);
  novedad `2026-10-27-launcher-1.17.9`. Los `.dmg`/AppImage fijos de OVH-A siguen en 1.17.8 (Felix pidió solo los exe;
  se actualizan solos al abrir). `tools/sc-stats.py` instalado en OVH-A (27-10 16:34 UTC, permiso de Felix; copia
  `/usr/local/bin/sc-stats.py.bak-20261027`; `stats.json` regenerado, histórico intacto con 109 días). ⚠ El fichero del
  repo tiene CRLF: al subirlo, `sed -i 's/\r$//'` antes de instalar (el cron llama con `python3` delante y no le
  afecta, pero ejecutado a mano falla con `python3\r`). Mirar en unos días: SC-05 `ERR_IPC_DISCONNECTED` a cero, SC-19 por antivirus, `x` de los SC-14, `f`/`u` de los SC-90.
- **1.17.8 publicada (26-10): Windows, Mac y Linux** con el OK de Felix. Release v1.17.8 con 14 ficheros (exe firmado
  en local, `comprueba-publisher` ok; Mac/Linux del CI run 40403813368, todas las pruebas en verde); las tres fichas
  `latest*.yml` públicas dicen 1.17.8. OVH-A: `packs.conf` sirve `.dmg|.AppImage` con `no-cache` (copia en
  `/home/ubuntu/_backups/packs.conf.*`, Apache con `reload`); exe estable, 1.0.0 y versionado + `SC-Launcher-mac-arm64.dmg`,
  `-mac-x64.dmg` y `-linux.AppImage` bajados de GitHub con sha512 = fichas; por Cloudflare tamaño y sha256 = build (4/4).
  Novedad `2026-10-26-launcher-1.17.8`. Pendiente: que la sesión de la web publique las guías de Mac/Linux y el enlace
  de Discord; que un jugador con Mac y otro con Linux entren a jugar; la primera actualización real de Mac será la 1.17.9.
- **1.17.7 publicada (26-10)**: avisos de Windows con nombre «SC Launcher» (antes «electron.app.SC Launcher»).
  Firmada, release v1.17.7, `master` y `main` subidas, novedad `2026-10-26-launcher-1.17.7`. Los 3 exe
  de OVH-A renovados con el OK de Felix (por Cloudflare 93.660.392 B, sha256 `3628861d…` = local).
- **1.17.6 (25-10): fin del aviso SC-PREMIUM evitable.** Ver la entrada de abajo. Estado de la publicación al final de
  la entrada.
- **1.17.5 publicada (24-10)**: el aviso anónimo del SC-03 manda `k` y `n`. Firmada (`Valid`, sello Certum, publisher
  ok), release v1.17.5 (feed = local), `master` y `main` subidas, novedad `2026-10-24-launcher-1.17.5`. Los 3 exe de OVH-A
  renovados con el OK de Felix (sha512 = latest.yml; por Cloudflare 93.652.352 B, sha256 `44a1d090…` = local).
  Pendiente: mirar en `stats.json` los `k`/`n` de los SC-03 cuando lleguen.
- **1.17.4 publicada (23-10)**: «Abrir al encender el PC» con pregunta única. Release en GitHub, novedad y los 3 exe
  de OVH-A hechos. Sin probar: desinstalación real y arranque tras reiniciar Windows.
- Voice Chat 2.6.22 (23-10): modpack y Pruebas ya; Kanto y Kalos entran en su próximo reinicio (mirar `aplica.out`).
- **1.17.3 publicada (23-10)**: borra solos los SC-Pack viejos y afina las pistas de Voice Chat (`d` en «Could not
  initialize class») y de descargas (`k`, `n`). `sc-stats.py` nuevo instalado en OVH-A. Mirar en unos días: `d` de los
  SC-90 de Voice Chat, `k` de los SC-04 y que bajen los SC-93 `sc-viejo`.
- **Minimapa (04-11):** el launcher ya no pisa el radar del jugador (entrada del 04-11). Iconos sin TAB comprobados en
  cliente de pruebas con la config y los mods de LITE de Felix. Pendiente: Felix dijo que en su juego siguen sin salir en
  LITE y PRO; aquí no se reproduce y falta verlo en su cliente.
- **1.17.10 publicada (27-10 20:40 hora RD, OK de Felix)**: repone los paquetes oficiales cuando el juego vació la
  lista aunque ya haya entrado el SC-Pack solo. Firmada (`comprueba-publisher` ok), release v1.17.10 con 14 ficheros
  (Mac/Linux del CI run 40608709458, todo en verde), las tres fichas `latest*.yml` dicen 1.17.10; los 3 exe de OVH-A
  renovados (por Cloudflare 93.676.544 B, sha256 `3eda1a43…` = build). `.dmg`/AppImage fijos de OVH-A siguen en
  1.17.8 (como en la 1.17.9). Novedades `2026-10-27-launcher-1.17.10` y `2026-10-27-modpack-Iconos-de-Pokemon-en-el-minimapa`
  solo en vista previa en «diseño-pruebas»: pendientes del OK de Felix. Si SimplySign falla con «After Private Key
  filter, 0 certs», la sesión caducó aunque `comprueba-certificado.ps1` diga `ConClave: True`: Felix vuelve a entrar.
- **No Chat Reports 2.9.1 en el modpack (28-10)**: quita el aviso «Mensajes de chat no verificados» a quien entra con
  el launcher. Novedad `2026-10-28-modpack-Adios-al-aviso-de-chat-no-verificado` (arreglo) solo en vista previa en
  «diseño-pruebas» (mensaje 1564857375410757703). **Publicada en el launcher el 28-10 15:55 UTC** con la de las
  misiones de escanear (OK de Felix: launcher sí, Discord no). El modpack móvil SC-Movil no lo lleva.


## 2026-12-02 ~00:40 (hora RD) · PRO: fuera Distant Horizons, entra Bobby
- Pedido: con la 1.17.28 los jugadores siguen viendo partes transparentes («x-ray») y bloques falsos (captura: terreno
  que acaba en pared vertical sobre el río). Felix: «demasiados bugs», quiere algo que cargue los chunks bien.
- Causa: DH solo en cliente únicamente tiene datos de los chunks que el servidor mandó alguna vez (radio 6); lo demás
  sale vacío y lo antiguo sale como quedó. Voxy no tiene versión oficial para 1.21.1. Bobby dibuja los chunks reales
  ya recibidos, sin inventar nada (ya en LITE desde 01-12).
- Cambio: `E:/tmp/dh-a-bobby/cambia.js` (re-ejecutable) quita del perfil PRO el módulo DH y `DistantHorizons.toml` y
  pone Bobby 5.2.4.1 (mismo jar que LITE, copiado a la carpeta de PRO). Local: jar y toml de DH a
  `sc-distribution/servers/_retirados/dh-20261202/`; `distribution.json` local = vivo.
- Verificado: md5 del json en vivo y por Cloudflare = local; Bobby por Cloudflare 863.337 B y md5 = manifiesto. Bobby
  con los mods de PRO ya se probó el 01-12 (cliente de pruebas con DH + Bobby, 0 errores). Sin cliente nuevo (RAM 16 %).
- Cierre: cerrada (la novedad la sube Felix).

## 2026-12-01 ~23:55 (hora RD) · DH: spawn y ciudad pintados como paredes de lejos (1.17.28)
- Pedido: capturas del spawn de Kanto (y=-50 bajo techo) y la ciudad con LODs mal pintados. Felix: «Publicar ya los dos».
- Causa probable (hipótesis, sin probar): el cave culling de DH quita lo que no ve el cielo por debajo de y=60, y la
  calidad vertical MEDIUM rellena el hueco bajo techos y copas → paredes y columnas hasta que llegan los chunks normales.
- Cambio: `enableCaveCulling = false` y `verticalQuality = "HIGH"` en el toml de la distribución y en `scdhajuste.js`
  (marcador `.sc-dh-ajuste-2`). `prueba.js` → «AJUSTE DH OK (8 casos)».
- Verificado: release firmada (publisher ok), exe por Cloudflare 93.754.216 B, latest.yml 1.17.28, toml/json en vivo.
  NO verificado en un cliente (guardia-ram). El jugador de las capturas dice que lo arregló él en el menú de DH.
- Cierre: queda abierta — Felix: preguntar al jugador qué ajuste de DH cambió, para compararlo.

## 2026-12-01 ~23:20 (hora RD) · DH: «se inventa chunks», PC muy cargado, huecos que marean
- Pedido: Felix. Chunks inventados (spawn de Kanto «cerrado»), PC muy cargado al cargar y mundo a medias.
- Chunks: DH ya separa la caché por mundo (ids distintos para Lobby, Kanto y Kalos, comprobado con cliente). Pruebas
  comparte id con Kanto (su mundo es copia del de Kanto): quien entra en los dos ve terreno de uno en el otro. El
  plugin DHSupport no vale con DH 3.3.3 («Server is outdated»): retirado (`E:/PROYECTOS-MC/SCDhSqlite/historial.md`).
- Carga y huecos: DH venía con sus valores máximos y nuestro overdraw 0.4. Toml más ligero en la distribución y
  parche `app/assets/js/scdhajuste.js` (una vez por instalación; prueba `E:/tmp/dh-clave/ajuste/prueba.js`: 7 casos OK).
- Publicado: distribución + launcher 1.17.27 (Windows firmado, Linux y Mac del CI 46801776936).
- Cierre: cerrada

## 2026-12-01 ~22:20 (hora RD) · Config de Distant Horizons por defecto en PRO (glitch de columnas)
- Pedido: el jugador de la RTX 4060 (Complementary HIGH, D:6) ve columnas estiradas cerca. No reproducido en Pruebas
  (DH + Complementary, distancia 6, noche, hierba alta). Felix: «Publicar config prudente».
- Hecho: `files/config/DistantHorizons.toml` mínimo (`_version = 5` + `overdrawPrevention = "0.4"`; DH rellena el resto
  según el PC) como módulo `File` SIN MD5 en PRO, y en `untrackedFiles` de su servermeta. distribution.json en OVH-A
  85aa9882… → 6962bff5… (copia `distribution.json.bak-dhconfig-20261202`); diff = solo ese módulo en PRO.
- Verificado por Cloudflare: toml 200, 248 B, md5 e296d738… = local; la distro publicada lo lleva; local = publicado
  (`sincroniza_distro_completa.js --aplicar`). `auto.log` 02:23 UTC: .mrpack 1.1.265 APTO en los tres
  perfiles; el de PRO lleva `overrides/config/DistantHorizons.toml`.
- Límite: no pisa la config de quien ya tiene DH instalado (el jugador del glitch debe poner «Overdraw prevention» a
  mano); no está probado que lo arregle. Sin novedad (el jugador no lo ve).
- Cierre: cerrada

## 2026-12-01 ~20:30 (hora RD) · Más distancia de visión: Distant Horizons (PRO) y Bobby (LITE)
- Pedido: Felix quiere que los jugadores vean más lejos; eligió DH en PRO + Bobby en LITE.
- Hecho: jars de Modrinth (sha512 ok) en `fabricmods/optionalon/` de cada perfil (OVH-A y sc-distribution local);
  `distribution.json` = el publicado + 2 módulos (copia `distribution.json.bak-vista-lejana-20261202` en OVH-A);
  `movil_pro.js` QUITAR + DistantHorizons (copia `.bak-vista-lejana`). Script: `E:/tmp/vista-lejana/anade_mods.js`.
- Verificado: cliente de pruebas con los dos mods entra al Hub y a Pruebas, DH arranca en cada mundo, 0 errores de
  DH/Bobby; jars por Cloudflare con md5 y tamaño = manifiesto; `auto.log` 00:33 UTC: .mrpack 1.1.263 APTO (PRO con DH,
  LITE con Bobby, SUPER LITE sin ninguno), SC-Mods 1.1.131, Móvil PRO r9 sin DH; local = publicado.
- Límite: ningún mod de cliente ve chunks que el servidor no manda (view-distance Kanto 6, Kalos 5, Pruebas 6); DH
  y Bobby solo alargan lo ya recorrido.
- Novedad: vista previa enviada a «diseño-pruebas» (msg 1577485307442499636, «Ver más lejos en PRO y LITE», modpack,
  clase nuevo); la publica Felix con el resto de tarjetas.
- Distancia del servidor: plugin nuevo `E:/PROYECTOS-MC/SCVistaDinamica` (sube/baja view-distance en caliente según
  MSPT y jugadores; Felix eligió máximo 10, mínimo = la de arranque). Seguimiento en su propio historial.
- Visto 01-12: captura de un jugador con columnas estiradas cerca = LOD de DH antes de llegar los chunks reales (Felix
  lo ve bien). Si se repite: F3+A / «Overdraw prevention» / drivers (Intel integrada → desactivar DH).
- Cierre: queda abierta — publicar la novedad (Felix).

## 2026-11-27 ~17:55 (hora RD) · Jugadores en línea que no se actualizan (1.17.26)
- Pedido (Felix, captura): «Regiones en línea» no se actualiza sola.
- Causa: el servidor escribe estado.json cada minuto (segundo :01) y está bien. El launcher (a) no lo pedía nunca con
  el juego abierto, justo cuando el jugador mira el launcher, y (b) lo pedía cada 60 s desde que se abría, sin
  coordinarse con el servidor: hasta 2 min de retraso.
- Arreglo (`eventos.js`): pide ~6 s después de cada escritura (`scEsperaHastaEstado`, entre 10 y 60 s); con el juego
  abierto solo si la ventana tiene el foco; y en `focus` si la última petición tiene más de 15 s.
- Verificado con un launcher aislado por CDP: sin juego, peticiones a las :07 de cada minuto; juego simulado sin foco,
  0 peticiones en 130 s; al volver el foco, petición al momento con los datos del mismo minuto. Release v1.17.26
  firmada (publisher ok, arreglo en el app.asar), CI 46071289869 en verde, 19 ficheros, aviso puesto, 4 fichas =
  1.17.26, exe versionado en OVH-A con sha512 = build por Cloudflare.
- Sin novedad (Felix 27-11).
- Cierre: cerrada

## 2026-11-27 ~16:00 (hora RD) · Narrador encendido en la primera partida e interfaz demasiado grande
- Pedido (Felix): el narrador se enciende solo la primera vez y no hay forma de apagarlo; la interfaz de Minecraft sale muy grande.
- Causa: el `options.txt` de la distribución no llevaba `narrator:0` ni `onboardAccessibility:false` (la pantalla de
  accesibilidad de la primera partida enciende el narrador) y traía `guiScale:4`.
- Hecho: los tres perfiles (PRO, LITE, SUPER LITE) llevan `narrator:0`, `onboardAccessibility:false` y `guiScale:3`.
  Subidos a `/var/www/packs/launcher/servers/*/files/options.txt` y `distribution.json` parcheado en vivo (solo size y
  `?v=` de esas 3 entradas; copias `*.bak-narrador-20261127`). Comprobado por Cloudflare: 3/3 tamaño = manifiesto,
  `?v=` = MD5, y las tres claves dentro. Copia local de `sc-distribution/distribution.json` = viva.
- Jugadores existentes (Felix eligió): `scApagarNarradorUnaVez()` en landing.js pone `narrator:0` una vez (marcador
  `.sc-narrador-auto`). Probado con un arnés (CRLF, marcador, sin options.txt) y eslint limpio. La interfaz de los
  existentes no se toca (Felix: solo nuevos).
- Publicado como 1.17.25 (Felix: «Sí, sácala ya»): firmada (`comprueba-publisher` ok, parche dentro del app.asar), CI
  46060342410 en verde, release con 19 ficheros + aviso de launcher viejo; las 4 fichas `latest*.yml`/`catalina-mac.yml`
  dicen 1.17.25; `SC-Launcher-setup-1.17.25.exe` en OVH-A con sha512 = build por Cloudflare. Estables sin tocar.
- Sin probar en una partida real. El móvil no se tocó. Sin novedad (Felix 27-11).
- Cierre: cerrada

## 2026-11-27 · Tecla M para elegir inicial «a veces no va» (diagnóstico)
- Pedido: jugadores nuevos dicen que la M del launcher a veces no abre la elección de inicial.
- Visto: en vivo los 3 perfiles (PRO, LITE, SUPER LITE) traen `cobblemon.summary`=M y el mapa de Xaero en N; ninguna otra
  tecla en M. En Kanto dos nuevos eligieron inicial hoy por la pantalla de Cobblemon (POKE-LIBRO causa=inicial, 12:09 y
  12:24 UTC). Servidor y launcher bien.
- Causa probable de «a veces»: `options.txt` solo se pone en instalaciones nuevas (nunca se sobrescribe), así que quien ya
  tenía el juego conserva el mapa de Xaero en M (su valor por defecto) y la M abre el mapa; o pulsan M en el Lobby (sin
  Cobblemon) o con el chat abierto. Móvil sin mirar.
- Felix: «Sí, añádela» → plugin SCInicial (`/inicial`), ver `SCInicial/historial.md`.
- Cierre: cerrada

## 2026-11-17 noche (hora RD) · 1.17.24 preparada: antivirus, candados en vez de PowerShell/tasklist/taskkill
- Felix: Defender y otros antivirus siguen marcando el instalador aunque está firmado; «hemos hecho algo mal».
- Medido: VirusTotal 0/68 en la 1.17.22 (la que sirve el enlace estable) y 0/67 en la 1.17.15; Defender local limpio
  en la 1.17.23 y la 1.17.24. Hoy no es detección sino reputación (SmartScreen, fichero poco visto). Causas nuestras: el
  certificado firmó de la 1.16.16 a la 1.17.13 un launcher que tocaba Defender por PowerShell; 13 instaladores firmados
  en un mes (cada uno fichero nuevo, y la 1.17.15 enviada a Microsoft ya no es la que se sirve); señales que quedaban.
- Cambio: `sccandado.js` (ficheros abiertos en exclusiva, `UV_FS_O_EXLOCK` = 0x10000000; el juego hereda el suyo por
  stdio[3]). `scjuegoabierto.js`, `scvigilante.js`, `scvigilanteproceso.js` y `processbuilder.js` ya no lanzan
  PowerShell, `tasklist` ni `taskkill`: «¿sigue vivo?» lo dice el candado, no el PID. Reclamaciones con id de instancia
  al azar. `package.json`: autor «Servidor Cobblemon» (el exe decía «Daniel Scalzi» y la firma otro nombre).
- NO se hizo: quitar `elevate.exe` (electron-updater lo usa de respaldo; con él ya daba 0/68) ni firmar las DLL de
  Electron (sin firmar son las de serie, conocidas por todos; firmadas serían ficheros nuevos sin reputación).
- Verificado: `tools/prueba-candados.js` 33/33 con Node, Electron y el exe firmado empaquetado; Java real arranca con
  el candado heredado; lint de lo tocado; firma `Valid` y `comprueba-publisher` ok. Codex 5 rondas (`low`), todo
  arreglado salvo un caso que dejo a Felix: si el candado no se puede crear Y el vigilante muere justo tras lanzar
  Java, JUGAR no ve ese juego (Codex pide no lanzar sin candado; yo prefiero dejar jugar, antes tampoco se veía).
- Sin probar: una partida real lanzada desde la 1.17.24 instalada.

## 2026-11-17 ~20:20 (hora RD) · 1.17.23: el SC-90 dice qué recurso del pack no encontró Cobblemon
- **Pedido (Felix):** aviso del monitor de 5 SC-90 en una hora; elegido «añadirlo al launcher» para saber la causa.
- **Datos:** SC-90 de hoy 16 (normal: 11-21/día), pero `IllegalArgumentException` en `com.cobblemon.mod` sube (2, 4, 1,
  6). Los dos casos conocidos (Armarouge 04-11, Zeraora 16-11) eran `Unknown animation group`. Pista: chino18172 cayó
  en Kanto (19:01 RD) al entrar al Royale; otro a las 17:01 RD al empezar la Ditto Party (sin confirmar).
- **Cambio:** `scRecursoCobblemonQueFalta()` (landing.js), llamada desde `scAvisoCrashPartida()`: solo la línea entera
  de una IAE/ISE con mensaje de recurso de Cobblemon 1.8.3 (sacados de sus clases) cuyo primer marco es
  `com.cobblemon.mod.common.client.render.…` → `w` + `b`. Sin rutas, IP ni espacios; no recorta (si no cabe, solo el
  grupo o solo `w`). sc-stats.py: `w`/`b` solo en SC-90, `b` solo si casa con su `w`. Monitor: totales por tipo, nombres,
  Java `d` aparte. ERRORES.md al día.
- **Codex:** 3 rondas (low); arreglados 5 + 4 + 1 hallazgos. Abierto por decisión de Felix: «lista aprobada de nombres»
  (dejaría fuera justo un grupo que no existe en el pack).
- **Comprobado:** 23 casos del extractor (incl. rutas Windows/Linux, texto suelto, traza ajena, IP, nombres largos);
  sc-stats con peticiones falsas en OVH-A; texto del monitor simulado. Desplegados sc-stats (OVH-A, md5 a5ed115a, copia
  `.bak-20261117`) y monitor (Hetzner, md5 023ab189, copia `.bak-20261117`), una pasada de cada uno sin error.
  1.17.23 firmada (`comprueba-publisher` ok, asar con el cambio), release v1.17.23 con 19 ficheros (CI run 44202256348
  en verde), aviso de launcher viejo puesto, 4 fichas públicas = 1.17.23 y sha512 = build, exe versionado en OVH-A
  (Cloudflare 93.728.752 B = build). Commits launcher 4dc9e8a, cobblemon-web 917a5d49.
- **Sin probar:** un crash real que llegue con `b` (necesita que un jugador con 1.17.23 crashee así).
- **Trampa:** `comprueba-publisher.js` falla desde pwsh 7 («Get-AuthenticodeSignature … no pudo cargarse») por el
  `PSModulePath` heredado; quitarlo para esa llamada (`Remove-Item Env:PSModulePath`).

## 2026-11-11 21:00 (hora RD) · Quitado TooManyPlayers de los tres perfiles
- Pedido: log de un jugador (Dorkii39810) «crashea con el launcher». El log no tiene crash (se copió con el juego abierto),
  pero TooManyPlayers 1.1.5 lanzaba un NullPointerException en cada fotograma de los menús de FancyMenu que dibujan al
  jugador (`HidingAreas.getArea` mira `MinecraftClient.player`, que es null fuera del mundo): ~5.000 trazas en 3 min,
  tirones en el menú y un log de 18 MB. Felix: «Quítalo».
- Cambio: fuera el mod y su `toomanyplayers.json` de PRO, LITE y SUPER LITE en el `distribution.json` publicado (solo
  esas 6 entradas; copia `distribution.json.bak-sin-toomany-2026-11-12-0056` en OVH-A). El launcher pasa solo los mods
  del manifiesto a `--fabric.addMods`, así que deja de cargarse en el siguiente JUGAR.
- Verificado: MD5 por Cloudflare = el subido (80f74f9d…), 0 menciones de toomanyplayers; copia local igualada con
  `sincroniza_distro_completa.js --aplicar` (los ficheros, en `sc-distribution/_retirados/sync-2026-11-12T00-56-29`).
- Visto de paso: `C:\ProgramData\SCLauncher\natives-*` no existe en su PC y hace fallar el informe de crash de
  Minecraft («Negative index in crash report handler»): un crash real podría no dejar crash-report. Sin tocar.

## 2026-11-07 19:35 (hora RD) · 1.17.22: una marca de vigilante huérfana ya no bloquea la actualización
- Pedido: muchos jugadores no pueden actualizar ni jugar (puerta en «Casi listo» para siempre), «resuélvelo de por vida».
- Causa: `scvigilante.vive()` contaba EPERM como vivo y no miraba qué proceso era. Medido: `process.kill(4,0)` = EPERM; con el código 1.17.21 una marca con PID 4 da vigilante vivo = true.
- Arreglo (a3a9920): `esNuestro(pid)` = proceso del mismo usuario cuyo exe (tasklist) es el del launcher; la limpieza borra marcas huérfanas. La puerta pasa a «fallo» también con `realerror` durante «instalando» (electron-updater no lanza excepción, emite error).
- Verificado: 7/7 casos con procesos reales (PID 4, explorer.exe, inexistente, propio; marcas huérfana/reciclada/real), asar con el arreglo, firma y publisherName ok, latest.yml = 1.17.22, exe por Cloudflare = build, estables = 1.17.22.
- `tools/aviso-launcher-viejo.md` enlaza ahora el exe de cada versión (`{VERSION}`).
- Sin probar: un jugador real atascado reinstalando la 1.17.22.

## 2026-11-06 19:10 (hora RD) · 1.17.21: «Actualizando el launcher…» ya no se cuelga para siempre
- Felix: un jugador con un PC malo se queda en «Actualizando el launcher… · Casi listo, unos segundos más…» sin fin.
- Causa: en el estado `instalando` la puerta no tenía tiempo límite ni botones, e ignoraba todos los avisos. Si
  `installUpdateNow` no instalaba (vigilante visto vivo: `break` en silencio; o `quitAndInstall` sin cerrar el
  launcher, p. ej. antivirus) nadie lo decía. Al reabrir: «Terminando…» 3 min y vuelta a empezar (bucle).
- Arreglo: `index.js` manda `install-refused`/`install-failed`; la puerta pasa a `fallo` (Reintentar, web, Jugar sin
  actualizar) por ese aviso o a los max(90 s, 3x última duración); en `fallo` la comprobación de 5 min no relanza nada.
- Probado por CDP en un launcher de desarrollo (datos aparte, sin instalar nada): 8/8 (refused → fallo con nota de
  Minecraft, failed → fallo, eventos periódicos no lo quitan, 85 s sigue, 93 s fallo, «Jugar sin actualizar» lo oculta).
- Pendiente: publicar (firma). Sin probar con un instalador real bloqueado.

## 2026-11-06 (hora RD) · 1.17.20: la K de Iris por fin enciende shaders
- Felix: al pulsar K dice «desactivados» y no alterna; arreglarlo a todos por defecto.
- Causa (Iris 1.8.8 descompilado): la K solo cambia `enableShaders`; con `shaderPack=` vacío alterna «Cambiados los
  shaders a (off)» y «¡Shaders desactivados!». Casi nadie elige shader en Ajustes, y LITE/SUPER LITE no traían ninguno.
- Cambios: `ScRendimiento.shaderPorDefecto()` al pulsar JUGAR pone Complementary Reimagined (PRO) o superDuperVanilla
  APAGADO si no hay ninguno elegido; el elegido por el jugador no se toca (commit 78e7b98). Distribución en vivo:
  superDuperVanilla en LITE y SUPER LITE (`RESOURCE-MC/herramientas/shader-lite.js`, misma URL/MD5 que PRO; copia del
  zip también en las carpetas LITE/SL del servidor y de `sc-distribution`; backup
  `/home/ubuntu/_backups/distribution.json.bak-shader-lite-20261106`). Decisiones de Felix: Complementary Reimagined,
  superDuperVanilla en LITE, sacar release.
- Verificado: 9/9 casos de la función (vacío, sin fichero, `(internal)`, elegido, CRLF, sin shaders, re-ejecutar);
  manifiesto en vivo por Cloudflare (md5 aaaacbba…, los 3 perfiles con el zip, Content-Length y MD5 = manifiesto).
  **Sin probar en el juego** pulsando K tras el cambio (el código de Iris carga el pack elegido al encender).
- Release: firma falló una vez (SimplySign sin sesión), tras conectar Felix OK. `.mrpack` regenerados (1.1.109); el
  Móvil PRO deja fuera Iris y sus shaders como antes.

## 2026-11-06 08:50 (hora RD) · 1.17.19: «No se ha podido renovar tu sesión» con botón y motivo

- Felix: Nox_AZN (Kalos, launcher 1.17.16 de Windows) ve al pulsar JUGAR el aviso «No se ha podido renovar tu sesión».
  Ese aviso sale solo si la sesión ya caducó y la renovación falló SIN rechazo de Microsoft (red, 20 s sin respuesta,
  403/429/5xx). Los 5 servicios del login respondían bien desde aquí: el fallo está en su PC o su red. El aviso no decía
  por qué ni qué hacer (solo «Cerrar»).
- Cambios: botón «Volver a iniciar sesión» (abre el login de Microsoft directo; la cuenta no se quita antes, el login
  la sobrescribe por uuid) y «Cerrar»; el texto pide revisar conexión, hora del PC y antivirus/VPN; el motivo sale en
  el aviso y en launcher.log (`Xbox · ENOTFOUND`, `Minecraft · HTTP 429`, `sin respuesta en 20 s`) por intento
  (`validateSelected(margen, salida)`). Codex r1: una renovación colgada que respondía pasados los 20 s pisaba el login
  nuevo → ahora solo guarda si la cuenta sigue con los tokens del principio (`scFotoTokens`). r2 «Sin hallazgos».
- Comprobado con `electron .` + CDP, carpeta de datos aparte y helios simulado: ENOTFOUND, colgada (21 s), carrera con
  login nuevo (se queda el nuevo), tardía sin cambios (se guarda), normal (lanza), botón abre login.live.com, cerrar
  login vuelve con la cuenta, 401 igual que antes. **Sin probar con una sesión real caducada.**

## 2026-11-04 22:40 (hora RD) · Too Many Players también respeta al jugador
- Felix: «sí, respétalo». `config/toomanyplayers.json` sin hash en los 3 perfiles y en `untrackedFiles`.
- Verificado: manifiesto en vivo = local, sin MD5 en ese módulo.
- Riesgo aceptado por Felix: quien pulse la J sin querer sigue viendo jugadores invisibles al volver a entrar; se quita
  con la J otra vez. Si vuelven esos reportes, esa es la primera causa a mirar.

## 2026-11-04 22:30 (hora RD) · Revisión de configs con hash: 4 ajustes del jugador pasan a sin hash
- Pedido (Felix «sí, revísalos»): los otros config que el launcher repone en cada JUGAR.
- Sin hash ahora (se pueden cambiar en el juego): `sodium-extra-options` (LITE, SUPER LITE), `inventoryprofiles` y
  `soundphysics` (PRO), `malilib` (todos). 7 módulos, `RESOURCE-MC/herramientas/config-sin-hash.js`, y en `untrackedFiles`
  de los `servermeta.json` para que Nebula no se lo vuelva a poner.
- Se quedan con hash: `lithium` y `immediatelyfast` (sin pantalla de ajustes), `modernfix-mixins` (técnico, carga de
  LITE), `toomanyplayers` (decidido después: pasa a sin hash, entrada de arriba).
- Verificado: manifiesto en vivo = local `b326270d…`; `validateLocalFile` real de helios-core: fichero editado con hash
  distinto = se sobrescribe, sin hash = se respeta, sin hash y ausente = se baja.
- Sin probar: launcher real. Quien no haya abierto el juego desde el 02-11 conserva sus teclas viejas de IPN y MaLiLib.

## 2026-11-04 22:15 (hora RD) · Minimapa: el launcher borraba en cada JUGAR el radar que elige el jugador
- Pedido (Felix, reporte de un jugador): cada vez que entra se le quitan los ajustes del minimapa («solo pokes»); los
  ajustes de los jugadores se respetan siempre. Dice además que los iconos siguen sin salir sin TAB en LITE y PRO.
- Causa: Xaero guarda el radar del jugador en `profiles/entity_radar_categories/default.cfg.json` (lo lee si
  `profiles/default.cfg` tiene la línea `entity_radar_categories`). Lo repartíamos con hash desde el 28-10, así que cada
  JUGAR reponía el nuestro. La nota del 02-11 «Xaero no lo usa» era falsa: solo lo parecía sin esa línea.
- Cambio: módulo fuera del manifiesto en los 3 perfiles (`RESOURCE-MC/herramientas/quita-radar-perfil.js`), fichero fuera
  de `files/` local y en OVH-A (copia en `/home/ubuntu/retirados-radar-20261105`). Sigue el radar por defecto con hash.
  Sin launcher nuevo. Regla en la skill `publicar-pack` y en `docs/PAQUETES-Y-SHADERS.md`.
- Verificado: manifiesto en vivo = local y sin ese fichero; `.mrpack` PRO, LITE, SUPER LITE y Móvil PRO 2.4.31 regenerados
  solo con el de por defecto. Cliente de pruebas, mods de LITE: fichero con iconos 0 + la línea → puntos al arrancar y
  Xaero lo conserva; config de LITE de Felix sin la línea → caras sin TAB (Sableye, Charizard…).
- Sin probar: edición desde la pantalla de Xaero (simulada escribiendo el fichero), launcher real, y en producción.
- Pendiente: iconos en el cliente de Felix (no reproducido); quien ya perdió sus ajustes los configura una vez más.

## 2026-11-02 · 1.17.16 publicada: teclas sin choques para quien ya jugaba
- Felix: «Sí, sácala» (las dos teclas nuevas de `SC_TECLAS_EN_CONFLICTO`: guardar barra C→0, Item Zoomer Z→Ç). Lleva
  además el trabajo de Catalina ya commiteado (c628d6b, b9cb490: la puerta ofrece su .dmg en Darwin < 21).
- Firmada (`comprueba-publisher` ok, la app.asar lleva las dos teclas), release v1.17.16 con 19 ficheros (Mac, Catalina y
  Linux del CI run 41560851406, en verde; commit de06e9c), aviso de launcher viejo puesto; las 4 fichas `latest*.yml`
  y `catalina-mac.yml` dicen 1.17.16 y sha512 = build; `master` y `main` subidas; `SC-Launcher-setup-1.17.16.exe` en
  OVH-A (por Cloudflare 93.703.896 B, sha512 = build). Estables siguen congelados en la 1.17.15 (`chattr +i`).
- Ojo: `npm run dist:win:firmado` desde Git Bash falla con «SignTool Error: No certificates were found»; desde PowerShell
  firma bien (mismo SimplySign conectado).
- **Sin novedad** (Felix 02-11: no se enseña como actualización).

## 2026-11-02 · Teclas: cero solapes de fábrica (segunda revisión)
- Felix: que no quede ni un mod con teclas por defecto que se solapen.
- Barrido de los 89 jars por todas las formas de registrar teclas: no faltaba ningún mod (20 registran teclas).
- Cambios: Inventory Profiles (PRO) con todos sus atajos vacíos salvo ordenar en ' (`inventoryprofiles.json`, con hash,
  `?v=2`, md5 `34ccbf7a…`); guardar barra C→0 e Item Zoomer Z→Ç en el `options.txt` de PRO (`?v=c3c2e8b447`) y en
  `SC_TECLAS_EN_CONFLICTO`. Manifiesto `5c43044c…` en OVH-A (copias `*.bak-teclas-20261102` en OVH-A y local).
- Verificado: cálculo sin teclas repetidas en los 3 perfiles; cliente de pruebas carga la config de IPN sin avisos nuevos
  y acepta las teclas 0 y Ç; por Cloudflare los 3 ficheros = manifiesto; simulación del parche sobre un options.txt viejo.
- Pendiente: el parche para jugadores que ya existen sale con la próxima versión del launcher (no publicada).

## 2026-11-02 · Revisión de las teclas de todos los mods (solo informe)
- Felix: lista de todos los mods de PRO, LITE y SUPER LITE que añaden o necesitan teclas y qué choca a un jugador nuevo.
- Hecho: `docs/TECLAS-MODS.md`. Un script leyó los 89 jars (PRO 87, LITE/SL 57) y sacó teclas de Minecraft, atajos
  propios (MaLiLib, Litematica, Inventory Profiles) y lecturas directas del teclado; contrastado con el `options.txt` de
  las instancias de Felix y con el orden en que Minecraft reparte una tecla (acierta el choque ya conocido de la V).
- Resultado: con los arreglos ya hechos no queda ningún choque grave entre teclas de Minecraft. Quedan: A→C de MaLiLib
  (abre sus ajustes, los 3 perfiles), C del zoom contra «guardar barra» (solo creativo, PRO), R de Inventory Profiles
  contra R de JEI en inventarios (PRO, sin probar) y combinaciones R+… de Inventory Profiles. Nada cambiado.
- Felix: prioridad a Cobblemon de fábrica (R, M) y luego al mapa; quitar A→C de MaLiLib. Nada les quita R, M ni el mapa.
- Arreglo: `config/malilib.json` con `openGuiConfigs` vacío (672 B, md5 `3966f35c…`), con hash y `?v=1` en los 3 perfiles
  (SL usa la URL de LITE), local y OVH-A, sin regenerar; copias `distribution.json.bak-malilib-20261102`. Cliente de
  pruebas: MaLiLib lo carga y lo reescribe idéntico al salir (no se re-descarga). Por Cloudflare: manifiesto `011ed542…`
  = local, el fichero 200, 672 B, md5 = manifiesto en PRO y LITE.

## 2026-11-02 · Minimapa: los iconos de Pokémon seguían saliendo solo con TAB
- Felix: en LITE salen puntos de colores; con TAB, las caritas. El arreglo del 28-10 no hacía nada.
- Causa: Xaero 25.3.12 no usa `profiles/entity_radar_categories/default.cfg.json` (estaba bien, con 2, y lo ignora);
  lee `config/xaero/minimap/default_radar_categories_client.json`, que seguía con `icons` 1 (solo con TAB).
- Cambio: ese fichero (el de Xaero con solo el `icons` raíz a 2, md5 `9ae88c2f…`, 5531 B) en `files/` de PRO y LITE,
  local y en OVH-A, con hash en los 3 perfiles (SUPER LITE usa la URL de LITE), `?v=1`, sin regenerar. Copias
  `distribution.json.bak-radar-default-20261102` en OVH-A y en local.
- Verificado: cliente de pruebas contra el servidor local (sin Xaero, como Kanto/Kalos) con la config del launcher:
  sin el fichero, Sableye = punto sin TAB y carita con TAB; con el fichero, carita sin TAB. Xaero no lo reescribe al
  arrancar. Por Cloudflare: manifiesto `bfd6443a…` = local, el fichero 200, 5531 B, MD5 = manifiesto en los 2 perfiles.
- Sin probar: en la instancia LITE de Felix (tenía el juego abierto; lo baja en su próximo JUGAR).

## 2026-11-02 · Punchy sin animaciones en LITE: «file/punchy:punchy» (arreglo en código, release pendiente)
- Felix: en LITE las animaciones de Punchy (al hacer clic con la mano) no salen; en PRO sí.
- Causa: `scActivarPacksInternosDeMods` activaba el paquete interno con `sc$togglePack`, que escribe `file/` delante:
  en LITE quedó `"file/punchy:punchy"` (instancia de Felix, marcador `.sc-packs-internos.json` ya puesto, así que no se
  reintenta). Minecraft no lo reconoce. En PRO no se notaba porque `punchy:punchy` venía bien en el options.txt nuevo.
- Distribución (en vivo, Cloudflare OK): options.txt de LITE y SUPER LITE con `punchy:punchy` antes del SC-Pack
  (`?v=52fd1a62fa` / `?v=8dff1c1678`, manifiesto 15a90912; copias `.bak-20261102` en OVH-A y `_retirados/options-punchy-20261102/`).
  Solo afecta a instalaciones nuevas (options.txt sin hash).
- Código: lo mete en `base` (sin `file/`) y repara el `file/<interno>` aunque el marcador lo dé por hecho. Simulación con
  el código real `E:/tmp/punchy-lite/sim.js` 7/7 (con el código viejo fallan 3); la de 28-10 sigue 7/7. Commit sin release.
- Publicado en la 1.17.15 (ver Estado actual).

## 2026-11-02 · Punchy también en LITE y SUPER LITE (PokéNav de espaldas y sin brazo)
- Felix: en LITE el PokéNav se ve de espaldas en primera persona y no se ve la mano; en PRO bien.
- Causa (corregida el mismo día tras medirlo): Punchy dibuja el PokéNav con la pose de tercera persona, así que el giro
  de SC-3.3.20 solo afectó a quien no lleva Punchy y lo dejó de espaldas; el arreglo de la pose va en el pack
  (RESOURCE-MC/historial.md 02-11 16:45). Punchy se añade igualmente porque sin él Minecraft no dibuja el brazo con un
  objeto en la mano.
- Cambio (método del 23-10, sin regenerar): `punchy-2.8e-fabric-1.21.1.jar` (md5 `53910a39…`, el mismo de PRO) en
  `optionalon/` de LITE, local y en OVH-A; entrada añadida a LITE y SUPER LITE (SUPER LITE usa la URL de LITE).
  Copia `distribution.json.bak-punchy-lite-20261102` en OVH-A y en local.
- Verificado por Cloudflare: JSON md5 `c527fd90…`, jar 1.878.473 B y MD5 = manifiesto. Sin probar en un cliente LITE.
- Pendiente: publicar SC-3.3.22 (pose original) para el móvil y quien apague Punchy.

## 2026-11-01 · «No se pudo descargar la actualización» otra vez: jugadores que vuelven
- Pedido de Felix: un jugador con v1.16.17 ve la puerta de error; arreglarlo de raíz.
- Causa: no es avería nueva. Es el `publisherName` roto de la 1.16.16-1.16.18 (`F�lix`, visto en el instalador real). Badasanji entró por última vez el 20-10, antes del mod 1.2.0, así que el arreglo automático nunca se ejecutó. Su botón de la web abre `releases/latest`, cuyas notas ya no lo explicaban.
- Hecho: `tools/aviso-launcher-viejo.md` + `tools/notas-release.js` (comprueba/pone el aviso, se puede repetir); paso 3b en DISTRIBUCION.md; aviso publicado en v1.17.13.
- Verificado: el script fallaba antes y pasa después; la página de `releases/latest` muestra aviso y enlace; 14 ficheros y `latest.yml` 1.17.13 intactos; `releases.atom` se lee con `parseXml` de electron-updater; el `.exe` estable por Cloudflare = 93.695.824 B (el tamaño de la 1.17.13).
- No verificado: instalar encima desde una 1.16.17 real hoy, ni la ruta «Jugar sin actualizar» (el `distribution.json` actual solo usa tipos de módulo conocidos). No hay telemetría de fallos del actualizador ni recuento de cuántos launchers rotos quedan.

## 2026-10-29 · Vigilante: el launcher deja de ocupar ~500 MB mientras se juega
- Pedido: Felix vio que el launcher se queda en ~500 MB con el juego abierto.
- Causa: al cargar el juego solo se ocultaba en la bandeja; Electron (main + GPU + renderer + red) seguía vivo porque
  el renderer era el padre de Java (tuberías y código de salida). Cerrar solo la ventana deja ~240 MB (la GPU no muere).
- Arreglo: `scvigilanteproceso.js` (el exe con `ELECTRON_RUN_AS_NODE`) es el padre del juego, drena la salida, lleva
  Discord, guarda `sc-vigilante/resultado-<runId>.json` y reabre el launcher; `scvigilante.js` lo lanza y reclama
  resultados (marca `hecho-<runId>`). Respaldo directo solo con prueba de que no quedó Java. Interruptor
  `settings.launcher.vigilante`. Solo Windows.
- Verificado: exe empaquetado (`--dir`) con Minecraft real: 4 procesos/483 MB privados → 1/28 MB, 0 CPU; cierre →
  relanzado y resultado recogido; arnés con juego falso (cierre por juego, en vivo, Java roto). La 1.ª prueba real
  sacó un fallo (`loggerLaunchSuite` fuera de ámbito → SC-06 falso y 2.º Minecraft), corregido antes de la 2.ª.
- Sin probar: instalador NSIS real, crash a media partida con el diálogo al reabrir, Mac/Linux (siguen como antes).

## 2026-10-29 · SC-12: botón para descargar el driver

- Pedido: un jugador con AMD no sabía copiar la web del driver del aviso SC-12.
- Cambio: con marca detectada, texto corto + un botón grande `a.sc-btn-driver` (https, lo abre `uicore.js`) y pasos sencillos; sin marca, un botón por fabricante. CSS en `scpokenav.css`; doc en ERRORES.md.
- Verificado en `npm start` por CDP: AMD sale con 1 botón y sin scroll en ventana de 700 px; genérico 3 botones (solo el consejo LITE queda bajo scroll); el clic llama a `shell.openExternal` con la web de AMD. Las 3 webs abren (Intel da 403 a curl, en navegador bien).
- Publicado como 1.17.12 el mismo día (ver Estado actual). La primera firma falló por SimplySign sin sesión («After Private Key filter, 0 certs»): `comprueba-certificado.ps1` dice ConClave True igual; hay que pedir a Felix que inicie sesión.

## 2026-10-28 · 1.17.11 (publicada 29-10 03:01 UTC): SC-10 «Reparar Java» que no reparaba
- Felix: un jugador con SC-10 pulsa Reparar Java y sigue igual (antivirus quitado). Quiere que se arregle solo.
- **Causa de este jugador, confirmada con su ZIP de soporte:** variable de Windows `_JAVA_OPTIONS=-Xmx512M` (gana a
  nuestro -Xmx; con -Xms8G la JVM no nace). Arreglo: el juego se lanza sin `_JAVA_OPTIONS`/`JAVA_TOOL_OPTIONS`/
  `JDK_JAVA_OPTIONS` (`processbuilder.js`); probado con el Java real (con la variable falla igual, sin ella arranca).
- Además, tres fallos del código, corregidos: la reparación borraba solo nuestro runtime y el siguiente JUGAR elegía un Java 21 del sistema
  (roto) sin volver a bajar el nuestro; un fallo de memoria al arrancar salía como SC-10 (ahora SC-11 con consejo de
  bajar la RAM); y los mods con RuntimeException también. Lo dirán su ZIP o las pistas nuevas x/f/u.
- Arreglo: `app/assets/js/scjava.js` (nuestro Java primero, vetos, ficheros esenciales, clasificador) y `scJavaRoto()`:
  reparación automática con relanzado, comprobación antes de lanzar, aviso del antivirus si se repite. Detalle en
  `docs/ERRORES.md` (SC-10).
- Verificado: `node tools/prueba-java-roto.js` 29/29; Java real sin tzdb.dat → `tzdb`; launcher real (datos en
  E:/tmp/sc10) con nuestro Java roto: JUGAR lo quita, baja el nuestro entero y sigue; SC-10 simulado: 1.ª vez repara y
  relanza, 2.ª vez aviso del antivirus. Sin probar: el botón «Arreglarlo por mí» (cambia Defender) y Mac/Linux.
- Pendiente: OK de Felix para firmar y publicar la 1.17.11; luego mirar `x`/`f`/`u` de los SC-10 en `stats.json`.
  Sin hacer: con poco disco, si no cabe nuestro Java no se prueba el del sistema (sale SC-16); el orden memoria→Java
  dentro de scAnalizarCierreDelJuego solo está probado por partes (clasificador), no con un arranque real.

## 2026-10-28 · Modpack: No Chat Reports para quitar «Mensajes de chat no verificados»
- Felix: que el aviso de chat no verificado no salga a nadie en Lobby y regiones. Sale porque la red no exige chat
  firmado (cuentas no premium); exigirlo echaría a esos jugadores, así que se quita en el cliente.
- `NoChatReports-FABRIC-1.21.1-v2.9.1.jar` (Modrinth, sha512 comprobado, md5 `2dce5b67…`) en `required/` de PRO y
  LITE (SUPER LITE usa la URL de LITE). Su `hideWarningToast` ya viene a `true`: sin config. Método del 23-10: solo 3
  entradas añadidas al `distribution.json` publicado, sin regenerar; copia `distribution.json.bak-nochatreports-20261028`
  en OVH-A y en local. Por Cloudflare: JSON md5 `0227242d…` y los 3 jars = tamaño y MD5. Los .mrpack 1.1.59 y Móvil
  PRO se regeneraron solos (APTO). El filtro de mods de SCSinLauncher solo mira los requeridos: no le afecta.
- Probado con el cliente de pruebas en el servidor local: sin el mod sale el aviso, con el mod no.

## 2026-10-28 · 1.17.10: reponer los paquetes que vacía el juego (E19 apagado)
- Felix: arreglar que el pack E19 (iconos del minimapa) se quede apagado cuando el juego vacía la lista.
- Causa: `sc$repararPacksBorradosPorElJuego` solo actuaba con la lista vacía y corría en segundo plano;
  `sc$asegurarPackOficial` (antes de `pb.build`) metía el SC-Pack primero y la reposición ya no saltaba nunca.
- Cambio: núcleo síncrono `sc$reponerPacksVaciados` (vacía o solo SC-Pack = borrado del juego; respeta lo apagado en
  Ajustes; repone `vanilla`/`fabric` si faltan; SC-Pack el último), llamado también desde `sc$asegurarPackOficial`;
  `dlAsync` hace `await sc$officialPackNames()` antes de lanzar para tener la lista de oficiales al día.
- Verificado: simulación con el código real de settings.js sobre ficheros en `E:/tmp/minimapa/test/sim.js`, 7/7 OK
  (con el código anterior fallan 5); eslint y `node --check` limpios. Sin probar en el launcher compilado.

## 2026-10-28 · Minimapa: iconos de Pokémon siempre visibles
- Felix: en el minimapa del launcher de PC no salen los iconos de los Pokémon.
- Causa: Xaero 25.3.12 trae en su categoría raíz del radar `"icons": 1.0`, que es «Lista de jugadores» (0 = sin
  iconos, 1 = solo con TAB pulsado, 2 = siempre; orden de `EntityRadarCategorySettings`). Sin TAB se ven puntos.
- Cambio: `config/xaero/minimap/profiles/entity_radar_categories/default.cfg.json` (el que escribe Xaero, solo
  `icons` raíz a 2.0) en `files/` de PRO y LITE de sc-distribution, y a mano en el `distribution.json` de los tres
  perfiles (SUPER LITE usa la URL de LITE), `?v=1`. Va CON hash: se impone en cada arranque (el ajuste del radar del
  jugador se reinicia), es lo que hace que llegue también a los ya instalados.
- Verificado: fichero por Cloudflare y por directo 200, 5531 B, MD5 `2e7e0503…` = manifiesto; `distribution.json` en
  vivo `d4db2c1d…` = local (copia del anterior en `distribution.json.bak-20261028-radar` en OVH-A).
- Visto de paso: en la instancia de Felix el pack E19 está apagado (el juego vació la lista por un modelo de prueba y
  `sc$asegurarPackOficial` metió solo el SC-Pack, así que `sc$repararPacksBorradosPorElJuego` ya no ve la lista vacía).

## 2026-10-27 · Norma: novedades y Discord, primero vista previa con @chaktet y OK de Felix
- Pedido: antes de publicar novedades del launcher o posts de Discord, enseñárselo y dejarlo en «diseño-pruebas»
  hasta su OK, mencionándole (@chaktet, id `154597670688653312`).
- Cambios: `anade_novedad.js --muestra` (valida y manda el borrador a «diseño-pruebas», no publica);
  `publica_novedades.py` en Hetzner menciona a @chaktet en el modo `pruebas` (copia `.bak-2026-10-27`);
  `publica_anuncio_ruleta.py` (plantilla de anuncios) igual en `prueba`. Normas en `PROYECTOS-MC/CLAUDE.md`,
  `RESOURCE-MC/CLAUDE.md`, `NOVEDADES-GUIA.md`, skill `desplegar` y CLAUDE.md global.
- Verificado: vista previa de Discord (mensaje 1564746089922568363, Discord confirma la mención a chaktet) y del
  launcher (llegó a «diseño-pruebas», `novedades.json` publicado sin la entrada de prueba; mensaje de prueba borrado).
- Pendiente: 4 novedades esperan el OK de Felix para #actualizaciones (vista previa ya en «diseño-pruebas»).

## 2026-10-27 · Revisión de avisos anónimos: SC-05 falso, pistas nuevas y SC-19 (antivirus)

- Felix: revisar los avisos anónimos del launcher de PC, arreglar los puntos 1-4 de la revisión, dejar el 5 (SC-90)
  preparado para detectarlo, y «mucha gente tiene el antivirus borrándole archivos: que lo recupere mejor».
- Datos (registros de OVH-A, 19-27/10): SC-92 de Charizard y SC-93 de Shedinja `sc-viejo` ya a cero; SC-90 sigue
  siendo lo más común (mitad 0xC0000409 sin DLL).
- **SC-05 `ERR_IPC_DISCONNECTED` (11 avisos 24-25/10) era falso**: el receptor hace `process.exit(1)` justo tras mandar
  su error, helios llama `disconnect()` con el canal cerrado y el `'error'` pintaba SC-05 ENCIMA del SC-03 real.
  Reproducido 20/20; ahora se ignora ese código. SC-03: `k=json` y `n` = nombre del error o `sindetalle`.
- SC-08: RAM manual > 92 % del equipo → RAM automática + aviso, sin bloquear. SC-14: `scSondaJava()` (`x`) y antivirus
  (`q`). Todas: `a` procesador real, `s` build de Windows; `g` gráfica en SC-06/12/13/90; SC-90: `f`, `u`, y los cierres
  de Windows (0x40010004, 0xC000013A) ya no cuentan. Detalle: `docs/ERRORES.md`.
- **SC-19 nuevo** (`app/assets/js/scborrados.js`): huella de los .jar y Java al cargar la partida; si al JUGAR falta algo,
  aviso «Tu antivirus ha borrado archivos» con «Que no vuelva a pasar» (exclusión) o «Jugar ya». De paso,
  `scOfrecerArreglarAntivirus` abre el overlay (el botón «Revisar el antivirus» del SC-15 lo rellenaba detrás).
- Codex (high): 3 fallos de SC-19 falso o repetido, arreglados (reparar Java borraba el runtime de todos los perfiles;
  huella que no se puede guardar; reparación de módulo a medias). Ahora `olvidarBajo()` va antes del borrado y hay
  memoria de sesión.
- Comprobado: eslint; 14 casos de `scborrados.js` (los 3 de Codex incluidos); 14 de clasificación/pistas/sonda; el diálogo SC-19 en el launcher real
  por CDP (singular/plural, un solo aviso por borrado); el launcher arranca sin errores de script. NO probado: una
  partida real, la exclusión con UAC desde el SC-19, ni avisos reales en `stats.json` (falta publicar e instalar sc-stats).

## 2026-10-26 · 1.17.8: launcher para Mac y Linux (publicada)

- Felix: que el launcher funcione en Mac (.dmg) y Linux sin pagar nada, y que se actualice solo en los dos.
- Builds gratis en GitHub Actions (`build-mac`, `build-linux`). Mac: firma ad hoc, sin notarizar (primera vez «Abrir
  igualmente»); actualización propia `scactualizamac.js` (Squirrel.Mac exige firma de Apple): .zip + sha512 de
  latest-mac.yml, ditto, script que cambia el .app al cerrar. Linux: AppImage con electron-updater;
  `build/afterpack.js` quita el sandbox SOLO si el kernel lo bloquea (Ubuntu 24.04+ moría al abrir; decisión de Felix).
- Arreglos de paso: LWJGL usaba `C:\ProgramData` también en Mac/Linux; el enlace .dmg apuntaba a Helios.
- Codex (high): 6 fallos de la actualización de Mac arreglados (doble instalación, cambio a medias, descarga colgada,
  errores de disco, versión preparada borrada, instalar al cerrar).
- Comprobado en CI (run 40402020902): firma ad hoc válida; actualización de punta a punta en macOS arm64 (la app
  nueva queda abierta); AppImage vivo a los 40 s con y sin el bloqueo (sin él, sin `--no-sandbox`). Windows arranca en
  local. Sin probar: Mac/Linux reales con partida, y una actualización de Mac descargada de GitHub (será la 1.17.9).

## 2026-10-26 · Avisos de Windows con nombre «SC Launcher»

- Felix: las notificaciones del launcher salen en Windows como «electron.app.SC Launcher».
- Causa: nunca se llamaba a `app.setAppUserModelId`; Electron usa entonces `electron.app.<productName>`, que no
  coincide con ningún acceso directo, y Windows enseña el ID en crudo sin icono.
- Arreglo: `index.js` fija el ID `es.servidorcobblemon.sclauncher` (= `appId` de electron-builder.yml, el que el NSIS
  graba en el acceso directo del menú Inicio) antes del bloqueo de instancia única.
- Comprobado: el acceso directo instalado tiene ese AUMID; un Electron de prueba con ese ID muestra el aviso, Windows lo
  registra con ese ID y `shell:AppsFolder` lo resuelve como «SC Launcher». eslint limpio.
- Publicada como **1.17.7** (Felix: «publica»): `dist:win:firmado` (exe y `SC Launcher.exe` `Valid`, sello Certum
  Timestamp 2026, `comprueba-publisher` ok, el `app.asar` lleva el ID y la versión 1.17.7), release v1.17.7 con exe +
  blockmap + latest.yml (el `latest.yml` público ya dice 1.17.7), `master` y `main` subidas, novedad
  `2026-10-26-launcher-1.17.7`. Los 3 exe de OVH-A renovados con el OK de Felix (sha512 = latest.yml; por
  Cloudflare 93.660.392 B, sha256 `3628861d…` = local). Felix confirma que el aviso real ya sale como «SC Launcher».

## 2026-10-25 · 1.17.6: sesión premium renovada al JUGAR y aviso de nombre premium

- Felix: el aviso SC-PREMIUM («Error al iniciar sesión… aviso SC-PREMIUM») le sale a mucha gente, también a él.
  El texto es del SC-Pack (`disconnect.loginFailedInfo.invalidSession`); el juego lo muestra cuando el servidor pide la
  verificación premium y Mojang no la acepta.
- Causas: (1) premium: la sesión de Minecraft dura 24 h y el launcher solo la renovaba al abrirse; con él abierto un día
  se jugaba con ella muerta. (2) No Premium con un nombre que es premium en Mojang: SCLogin fuerza la verificación,
  que nunca pasa; el texto prometía «pulsa JUGAR otra vez», cierto con JPremium, falso con SCLogin.
- Cambios: `scSesionLista()` (landing.js) renueva antes de lanzar si caduca en < 1 h; si Microsoft la rechaza pide
  volver a entrar, si no hay red y ya caducó no lanza (aviso «No se ha podido renovar tu sesión»). `validateSelected`
  con una sola renovación a la vez y 20 s máximo. Al añadir cuenta No Premium se consulta Mojang: si es premium, aviso
  con 3 nombres libres; «Ya jugaba con este nombre» deja seguir (cuentas antiguas). Escape = elegir otro nombre.
- Codex (xhigh): 4 fallos del launcher arreglados (sin tiempo límite, caducada sin red, doble renovación, Escape).
- Comprobado con `electron .` + CDP y carpeta de datos aparte: aviso con nombres libres, Escape no crea cuenta, «Ya
  jugaba» la crea, nombre libre pasa directo; renovación: lejos de caducar no toca la red, rechazo de Microsoft → pedir
  entrar, sin red caducada → no lanza, colgada → se libera a los 20 s (2 seguidas, 40 s). La prueba pilló un
  `loggerLaunchSuite` fuera de su ámbito (arreglado). Sin probar con una sesión real caducada.

## 2026-10-24 · 1.17.5: el SC-03 dice por qué falla

- Felix: un jugador da SC-03 «por el antivirus»; que el aviso anónimo traiga el tipo de error, como el SC-04. Hasta
  ahora 6 avisos SC-03 (~3 jugadores, 1.16.20 y 1.17.4), todos sin pista.
- Causa: `FullRepairReceiver.parseError` de helios solo traduce errores de red; un EPERM/ENOENT del disco llegaba como
  `displayable: undefined`. Parche 8 en `tools/parche-helios.js`: manda «Local error (CÓDIGO): mensaje». En
  `scEnviarAvisoError` el SC-03 lleva `k` (`scTipoFalloDescarga`) y `n` = código de Node (`scCodigoErrorNode`); el
  mensaje (rutas) no viaja. De paso, un SC-04 por error local ahora trae texto (antes también salía vacío).
- Comprobado: parche idempotente (2.ª pasada «ya aplicado»); prueba con el receptor parcheado y las funciones reales de
  landing.js: EPERM/EBUSY → `bloqueado`, ENOENT → `nofichero`, ENOSPC → `disco`, TypeError → `codigo` sin `n`; lint ok.
  `sc-stats.py` ya guardaba `k`/`n` de cualquier código: solo cambia su comentario. Sin probar con un SC-03 real.

## 2026-10-23 · 1.17.4: «Abrir al encender el PC» con permiso del jugador

- Felix: que el launcher se abra con Windows. Elegido: preguntar UNA vez (nunca activarlo sin un sí, tampoco a los
  que ya lo tenían) y abrir con la ventana normal. Ajuste `abrirConWindows` (apagado) + `abrirConWindowsPreguntado`;
  interruptor en Ajustes → Launcher; IPC `sc-abrir-con-windows` en index.js (`setLoginItemSettings`, nombre fijo
  «SC Launcher», solo instalado); `build/installer.nsh` lo borra al desinstalar pero no al actualizar (`isUpdated`).
  PRIVACY.md: sección nueva (no recoge datos nuevos). Las páginas legales de la web no hablan del launcher: sin cambios.
- Verificado: entrada del registro creada y borrada por Electron con ese nombre; en una copia de datos
  (`--user-data-dir`) la pregunta sale en la portada, «Sí» guarda y no vuelve a salir, Ajustes apaga y guarda. Firmada
  (publisher ok), release v1.17.4 (feed = local), `master` y `main` subidas, novedad `2026-10-23-launcher-1.17.4`.
- Sin probar: la desinstalación real (que quite la entrada) y el arranque real tras reiniciar Windows.
- Exe de OVH-A (con el OK de Felix tras el bloqueo del modo automático): `SC-Launcher-setup{,-1.0.0,-1.17.4}.exe` en
  `/var/www/packs` renovados (sha512 = latest.yml, `.nuevo` + `mv -f`); por Cloudflare los 3 dan 93.649.976 B y sha256
  `7f653bf5…` = compilación local.

## 2026-10-23 · Voice Chat 2.6.22 en servidores y modpack, configuración sin IP fija

- Felix: sincronizar Voice Chat con el servidor y dejar la configuración bien (se le «desconfiguraba»). Antes: servidores
  2.6.12, modpack 2.6.17 (protocolo 20 los dos). Elegida la 2.6.22 (última estable; 2.6.23-25 son beta), arregla audio
  roto y fugas de OpenAL. Jar de Modrinth con sha512 comprobado (md5 dccfc2a4…).
- Modpack: solo las 3 entradas de Voice Chat del distribution.json publicado (PRO, LITE, SUPER LITE), sin regenerar;
  copia `distribution.json.bak-voicechat-20261023` en OVH-A; por Cloudflare JSON y jars = tamaño y MD5. Copia local de
  sc-distribution igual (2.6.17 en `_retirados/voicechat-2026-10-23`). Novedad `2026-10-23-modpack-Chat-de-voz-mas-estable`.
- Servidores: Pruebas reiniciado con 2.6.22 + config nueva (arranca, «Compatibility version 20», voz en 24455, sin
  errores). Kanto y Kalos ARMADOS con aplica_al_reiniciar (jar + config) para su reinicio diario
  (`_pendiente-reinicio/mods-20261023-voicechat-<región>/`, config vieja en `.bak-20261023`).
- Config: `bind_address=*`, `voice_host=mc.servidorcobblemon.es` (antes la IP a mano: la mudanza del 21-09 la rompió;
  vacío no vale por el SRV de servidorcobblemon.es). Regla en `_infra-context-servidorcobblemon.md` §6.
- Pendiente: tras el reinicio, `aplica.out` OK y «Voice chat server started» en Kanto (24454) y Kalos (25565). Sin probar
  hablando en el juego.

## 2026-10-23 · Errores de jugadores revisados: packs SC viejos fuera y mejores pistas

- **Publicado como 1.17.3** (mismo día): rama juntada en master (el rediseño y el peso ya habían salido en la
  1.17.1/1.17.2); firmada (exe y programa `Valid` con sello, publisher ok); release v1.17.3 con exe, blockmap y
  latest.yml (feed público = local); `master` y `main` subidas; los 3 exe de OVH-A con sha512 del latest.yml y la
  descarga por Cloudflare = 93.647.208 B y mismo sha256; novedad `2026-10-23-launcher-1.17.3`; `sc-stats.py` instalado
  (copia `.bak-20261023`, stats.json regenerado bien). Lo de «Pendiente» de abajo ya está hecho.

- Pedido de Felix: cuánta gente tiene errores y cómo se corrigen. Datos de `stats.json`/`historico.json` (avisos
  anónimos): ~250-300 jugadores/día; 6-10 con un fallo de arranque visible, 6-10 cierres a media partida (SC-90, la
  mitad `0xC0000409` = driver/superposición). Pico SC-92 21-22/10 (129 y 187 jugadores): textura
  `sc_armor3d:armor3d/charizard/boots_left_leg` del SC-Pack; el 23-10 con la 3.2.90 ya sale 0 veces.
- Rama `fix/packs-viejos-pistas` (sobre master 1.17.2, SIN publicar: falta la firma con SimplySign de Felix):
  `sc$quitarPacksScViejos()` borra antes de cada partida los `SC-*.zip` viejos y deja solo `SC-Pack.zip`
  (los SC-93 de `shedinja_anime2026` venían de copias 3.1.6/3.1.8/3.2.71); `scPistaCrash` saca la clase en
  «Could not initialize class X» (Voice Chat 2/día sin clase); SC-04 lleva `k` (tipo fijo) y `n` (nombre del error).
  `tools/sc-stats.py` cuenta `k` y `n`.
- Comprobado: lint; prueba con carpeta falsa (borra los 3 SC viejos, respeta SC-Pack.zip, carpetas, packs ajenos y
  oficiales, `options.txt` con CRLF intacto, no borra nada sin SC-Pack.zip); clasificación y pistas con 10 casos; el
  launcher arranca sin errores de script. NO probado: una partida real lanzada con el cambio.
- Pendiente: instalar `sc-stats.py` en OVH-A (`/usr/local/bin`, el modo automático no me dejó escribir allí);
  publicar la versión (junto con las ramas de rediseño y de peso si salen a la vez). Sudowoodo «modelo» (SC-93
  `o=nada`): no lo pide ningún pack nuestro (3.2.90, SUPERLITE, extras, ni copias viejas) ni Cobblemon 1.8.2: viene
  de un pack del jugador; nada que arreglar en el nuestro.

## 2026-10-22 · Rediseño del launcher con el estilo de la tienda (PokéNav)

- Pedido de Felix (22-10): que el launcher se vea como store.servidorcobblemon.es. Mismas funciones y textos.
- Diseño: Codex hizo 31 maquetas HTML (`E:/codex-work/launcher-rework/`, `FICHA.md`, láminas en `laminas/`). Felix
  eligió la **variante A** («PokéNav completo»: la ventana es el aparato, pantalla crema, el fondo elegido dentro de un
  marco arriba). Base: el sistema de diseño `E:/RESOURCE-MC/marca-pokenav/` (los mismos colores y recetas que la tienda).
- Hecho: `app/assets/css/scpokenav.css` (nueva, la última en `app.ejs`) pisa launcher.css, rediseno.css, scpantallas.css
  y scskin.css; no cambia IDs ni JS de pantallas. Letras Silkscreen y Source Sans 3 en woff2 recortado al alfabeto latino
  (60 KB en total, licencia OFL en `fonts/PokeNav-fonts-LICENSE.txt`). `scfondos.js` pone además la variable `--sc-fondo`
  para que el fondo elegido salga en el marco de la portada y de la entrada.
- Comprobado con la app arrancada (carpeta de datos aparte en `E:/tmp/launcher-rework/ud`, capturas en
  `E:/tmp/launcher-rework/v/`): portada (normal, descargando, con cuenta), Eventos, Novedades (3 pestañas), Galería, las
  9 pestañas de Ajustes, selector de perfil, de cuenta, avisos (info y error), puerta de actualización (descargando y
  error), bienvenida, tipo de cuenta, login, espera de Microsoft, «Cambiar skin», pantalla de carga; a 900×540, 1100×700
  y 1600×1000.
- Pendiente / ideas: los PNG del diseño anterior (`images/ui`, 2,1 MB) y `Inter.woff2` (343 KB) ya casi no se ven;
  quitarlos (y sus referencias en las hojas viejas) bajaría el peso. No hecho aquí para no pisar la rama de peso.
  Los textos «Termina a las 07:45» y «Horas de España» del calendario siguen enseñando horas fijas (regla del 21-10).
