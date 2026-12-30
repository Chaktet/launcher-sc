# Plan · Optimización de los 6 perfiles (Felix 03-12-2026)

## Automatic performance on desktop and Android

### What changes for players

Desktop 1.22.1 and Android 0.1.33 start with **Ajuste automático** enabled. Players can
press **Jugar** straight away. The launcher uses the three package identifiers internally.
To see **Prioridad**, turn off **Ajuste automático** in **Ajustes → Mods** on desktop or
**Ajustes** on Android. The choices are **Ahorrar memoria**, **Equilibrar consumo y detalle**
and **Priorizar los gráficos**. Selecting a different priority keeps the player's choices
for optional mods.

The new account screens and home use the same SC theme. For a still image, search for
**Animaciones de la interfaz** in **Ajustes** on desktop or clear **Animar entrada y paisaje**
on Android. Desktop search opens from **Buscar** or **Ctrl + K**. On a light desktop
installation the harbor used six moving layers in the foreground. In the signed app test
three remained active in an unfocused window. Minimizing, battery saving and reduced
motion stopped all of them. No new animation started during 12 seconds hidden for play.
The six layers resumed after restoring the window.

Existing installations keep their selected instance. Each desktop profile has a separate
Minecraft directory with its own settings, controls and saves. Moving a returning player
to a different instance could make that content appear to be missing. The launcher adapts
the workload within that instance. On Android a profile switch can also remove features,
so automatic adjustments preserve the installed set and the manual choices for each pack.

### Selection and adaptation

- Desktop uses installed memory, available processors, GPU type and maximum texture size.
  A missing renderer string alone cannot select PRO. Memory that is available at launch
  adjusts automatic Java heap sizing. The calculation leaves room for shared graphics and
  native allocations. An explicit memory limit or texture loading argument takes priority.
- The desktop launcher pauses background animation during play. Texture uploads can be paced
  on shared graphics, smaller machines and desktops with less than 5 GiB free.
- Android uses device memory, processor count, the renderer and the heap budget. The automatic
  mode can reduce load on a following launch after sustained low frame rates, severe thermal
  pressure or a memory warning. Sustained good sessions allow gradual recovery. Battery saving
  remains a separate preference. A profile change is always a player action once installed.
- Android's **Extras** control covers voice, emotes, minimap and world map. Included features
  remain in the base pack. Missing ones start off. Microphone permission and the optional
  buttons on the default touch layout are separate from the mod choices.

### Transfer and recovery

After a Windows update, the installer starts the executable it just installed. It repairs
retained launcher shortcuts in the Start menu and on the desktop, keeping custom arguments
intact. If a pinned icon still points to another installation, replace it from the Start menu.

A [clean Windows runner](https://github.com/Chaktet/launcher-sc/actions/runs/52679397966)
installed the signed 1.22.1 and upgraded 1.17.24, 1.21.6 and 1.22.0. All four cases started
the correct executable. All three upgrades repaired stale Start menu and desktop links,
kept the custom arguments and preserved the test data. All 25 installed files matched
the verified package. These checks covered process startup for three seconds. They did
not launch the game or use real accounts.

The two Windows website links keep the signed 1.17.24 installer. The automatic update
channel delivers 1.22.1. In [three separate Windows tests](PRUEBA-INSTALADOR.md),
1.17.24, 1.21.6 and 1.22.0 discovered and installed 1.22.1 automatically. The update
check returned no further offer on restart or after reopening from Start.

The 1.22.1 desktop fix allows numeric window dimensions alongside JVM option strings. The
1.22.0 issue could stop startup with SC-06 on lower-end PCs, with little free RAM or when
battery saving was enabled. Java accepted all 21 dry runs across three separate installations.
The Windows game monitor also started Java and observed a clean exit in dry-run mode.

If Java 21 cannot start because its runtime is incomplete, use **Ayuda → Volver a descargar
Java**. Recovery checks the replacement before resuming. In the Windows test a missing
`lib/jvm.cfg` and an interrupted download were followed by a successful retry. Three
unrelated files survived, including a saved game, and a second check reused the working
runtime.

The installer can reuse complete payloads and unchanged archive members. Byte ranges require
a compatible server response. A rebuilt file must match the complete expected size and digest.
An interrupted transfer remains resumable. If a screen download fails after the signed
manifest is already available, the client checks the alternate server. It uses that route
for the remaining queue only after a successful size and SHA-256 check. A full download
remains available if the previous archive is missing or incompatible. Android's install journal preserves player
options and the set of managed mod and resource names across interrupted profile changes.
A retry can finish a different profile without keeping the other profile's extra mods.

Resource compression retains dimensions and decoded pixels. The Android producers use stored
PNG records for the shared menu and interface images so the launcher can reuse them between
profiles. SuperLite's emote catalog is a separate download bound to the index inside its
verified archive. Previously bundled assets can satisfy it locally.

### Interpreting the measurements

For the SC game instance, Android installs Spanish and English, the system locales and the
language in the player's options. **Ajustes → Extras → Todos los idiomas del juego** selects
every translation on the next launch. Unknown game locales and unreadable options retain
all translations. The original asset index and cached files are preserved.

The clean pack size is the sum of the default files a profile installs. The update measurement
uses the previous verified files as inputs and counts requested payload bytes. The figures
exclude Minecraft, Java, the launcher itself, manually selected extras and HTTP overhead.
The amount a player downloads depends on the files already on disk. A heap cap in a desktop
benchmark measures the Java allocation alone. The OS and native graphics also need RAM.

The download measurements compare PC 1.1.722 to 1.1.723 and Android 2.4.569 to
2.4.570, with the corresponding variants. The new builds retain PokéNav 2.44 features
and GTS 0.13.0. They include PokéNav 2.44.1 and SC 3.3.149.

On the tested package, the desktop downloader made 285 requests for a fresh Super Light
distribution and 290 for Light, including Fabric. Version 1.21.6 made 6,768 and 6,775
requests respectively. These counts come from the two implementations reading the same
local mirror protocol with the previous and new distributions. They exclude Minecraft
and the launcher. They do not measure download time on a player's network.

In that test, a new low-memory installation requested 1,008.5 MB instead of 1,130.7 MB.
The balanced installation requested 1,026.5 MB instead of 1,150.4 MB. With the complete
previous installation available, the two updates requested 208.6 MB and 210.9 MB,
respectively. A subsequent check requested no additional files. The Android packs used
676.1 MB for the smallest set, 811.6 MB for the intermediate set and 1,038.3 MB for the
largest one. The corresponding measured updates were 108.2 MB, 132.3 MB and 182.5 MB.
All figures use decimal MB. Downloads for other versions or missing files can be larger.

Spark is optional in all three desktop sets. Automatic selection skips the diagnostic tool
unless the player enables it. One controlled local benchmark used four logical processors,
an RTX 5070 Ti and 3 GiB for Java. Mean frame time fell from 9.46 to 7.42 ms on Super Light
and from 7.58 to 5.97 ms on Light. Resident memory rose by 73 and 42 MiB respectively. Two
passes per version with PokéNav 2.42 provide a local comparison. Physical Android hardware and
PCs with entry-level graphics may behave differently.

In the later two-processor comparison, both builds included Cine 1.0.0. The published
build used PokéNav 2.43.1, and the candidate used 2.43.2. The release includes Cine 1.0.1
with updated resources and unchanged Java classes. The timings below come from the earlier
runs with Cine 1.0.0. Both builds used identical render settings and the same scene with
36 Pokémon. Two runs per build gave these results.

| Mode and Java limit | Mean frame time, ms | P99, ms | Resident memory, MiB | Render allocations, MiB/s |
| --- | ---: | ---: | ---: | ---: |
| Super Light, 2 GiB | 7.47 → 6.17 | 18.05 → 12.30 | 4512 → 4632 | 737 → 303 |
| Light, 3 GiB | 7.16 → 7.11 | 14.50 → 16.85 | 6547 → 6439 | 766 → 253 |

Each frame time is the average of 16 readings per run and the two runs for that build.
The P99 column averages the individual runs' 99th percentiles. Resident memory averages the
medians during play. Render allocation rates are estimates from Java Flight Recorder.
The two new Light runs averaged 6.13 and 8.08 ms per frame. Host CPU usage averaged 29.7%
and 69.9% respectively, so this sample cannot isolate the effect of the update on long frames.
The four Light samples above 50 ms came from the second run. Both Super Light runs stayed
below 50 ms. Limiting the CPU count visible to Java leaves the host GPU and RAM unchanged.

A separate Windows comparison pinned the game process to two logical processors. The eight
runs covered 952 steps. Mean frame times were 14.90 and 7.57 ms for the old and new memory
saving configurations, and 16.65 and 11.43 ms for the balanced configurations. Samples
over 50 ms fell from 110 to 21 and from 156 to 43. Resident memory increased by 271 and
161 MiB, respectively. A drop in host CPU use on the memory saving runs makes it impossible
to attribute the full improvement to the update. These in-game runs preceded the launcher
redesign and used the same high-end GPU.

Android's startup screen uses the device viewport even when its unscaled artwork is wider.
The transfer counter updates separately from the download stage, keeping the time estimate
between percentages. The retry prompt leaves room for both progress bars on short screens.

Short entries in the bundled ARM64 Java 21 runtime no longer trigger fixed sleeps during
extraction. A local extraction test removed 6.65 seconds of artificial delay, preserving all
306 entries and link requests. Incomplete native libraries retain an installation marker.
The next attempt checks each component and can reuse the completed Java runtime. Progress
bars reflect the displayed percentage without interpolation as new events arrive.

## Original plan from December 3, 2026

Pedido: «busca a fondo cómo optimizar de verdad PC (PRO, LITE, SUPER LITE) y móvil (Móvil, Lite, PRO), todo compatible».
Investigación: `E:/tmp/movil-optim/investigacion.md` (versiones y fuentes; nada medido por nosotros). Felix eligió los 4
bloques. Ya hecho el 03-12: Móvil/Lite 2.4.206 con Enhanced Block Entities, Móvil PRO r10 sin 5 mods visuales.

## Cómo se publica
- PC: módulos de `launcher/distribution.json` (OVH-A `/var/www/packs/launcher`), jars en
  `servers/<perfil>/fabricmods/required/` (SUPER LITE usa la carpeta de LITE). Herramienta nueva
  `sc-launcher/tools/cambia_mods.js` (cambia varios módulos a la vez, MD5/size, carpeta por perfil) + subida con copia
  del manifiesto, comprobación de que no cambió entretanto y verificación por Cloudflare (como `sc-gts-cliente/publicar/publica.sh`).
- Los .mrpack de PC y Móvil PRO los rehace el cron de `descargas-auto` solo; Móvil y Lite con `--rehacer-movil`.
- Todo el PC sale en UNA publicación (lote grande, no goteo), después de la prueba en cliente.

## Bloques y su comprobación
| # | Qué | Perfiles | Comprobación |
|---|---|---|---|
| A | EntityCulling 1.12.2, MoreCulling 1.0.11, FerriteCore 7.0.3; PRO: EMF 3.3.15, ETF 7.2.8, Xaero 26.6.0/1.47.0, LambDynamicLights 4.8.11 | PC 3 + móvil 3 | `fabric.mod.json` sin `breaks` con lo que llevamos; cliente de prueba arranca, entra a Pruebas, log sin errores de mixin |
| B | CobbleBoost 1.1.2 → 1.3.2 | todos | ver en el jar si el limitador de partículas sigue igual o tiene ajuste; adaptar `CobbleBoostParticleLimiterMixin` (sc-memoria 1.9.x PC y 1.8.x móvil, ramas `fix/cobbleboost-particulas*`, sin fusionar); medir partículas de evolución como el 23-11 (nube ≤ 7 s) |
| C | Sodium 0.8.13 + Iris 1.8.14-beta.1 + Sodium Extra 0.9.5 + Reese's 2.2.4 | solo PC | revisar dependencias/`breaks` de todo lo que toca Sodium/Iris (EBE, MoreCulling, ImmediatelyFast, BadOptimizations, ScalableLux, EntityCulling, Distant Horizons, Continuity, LambDynamicLights, EMF/ETF, sc-muebles `FormatoIris`, sc-armor3d `IrisCompat`); cliente PRO con shaders encendidos y LITE: arranca, mundo, muebles, armaduras 3D, pantallas PokéNav; **Móvil PRO fija la pila de Sodium 0.6** (`movil_pro.js`) |
| D | Dynamic FPS 3.11.4 (PC); móvil: `entityDistanceScaling:0.5`, `ao:false`, nubes fuera; prueba A/B de ModernFix `dynamic_resources` en PC | PC 3 / móvil 3 | Dynamic FPS: FPS bajan al minimizar y vuelven; móvil: options.txt del modpack nuevo y cómo llega a instalaciones existentes (`ScPack.mergeOptions`); A/B: RAM y tiempo de carga medidos en el cliente de prueba, se activa solo si gana sin texturas perdidas |

## Riesgos y vuelta atrás
- Copia del `distribution.json` en `launcher/_backup-optim-<fecha>/`; los jars viejos se quedan en su carpeta → volver = reponer la copia.
- Iris 1.8.14 es beta: si los shaders fallan en la prueba, el bloque C no sale (A, B, D sí).
- Nada añade contenido al registro (bloques, objetos, entidades).

## Resultado (03-12-2026, publicado 16:38Z)
- Cambios frente al plan, por la comprobación de clases contra Sodium 0.8:
  - Sodium Extra **0.9.4**, porque la 0.9.5 pide fabricloader ≥ 0.20.1 y la red usa la 0.19.3.
  - Reese's 2.2.6 y MoreCulling 1.0.11, porque la 1.0.7 no casa con Sodium 0.8.
  - Fuera de PC:
    - **Enhanced Block Entities**: su mixin usa `ChunkUpdateType`, que ya no existe.
    - **BorderlessFullscreen**: usa `SodiumGameOptionPages`, que ya no existe, y no hay versión nueva.
    - **bobby**: su plugin apaga la parte de Sodium y se quedaba inútil.
- Los móviles se quedan en la pila de Sodium 0.6:
  - `FPS_MOVIL` ya no copia MoreCulling ni EBE del PC.
  - `movil_pro.js` (receta 11) toma Sodium, Sodium Extra, Reese's, MoreCulling y EBE del modpack del móvil y quita Dynamic FPS.
  - `AJUSTES_MOVIL` va en el options.txt del móvil, y solo llega a instalaciones nuevas.
- sc-memoria-cliente:
  - PC 1.9.2, rama `feat/cobbleboost-13`; móvil 1.8.2, rama `feat/cobbleboost-13-1.8`.
  - `CobbleBoostSpawnLimiterMixin` para `shouldSkipSpawn(II)Z` de CobbleBoost 1.3.
- Prueba en cliente con el set PRO candidato (88 mods):
  - Cargó sin errores de mixin y entró en la red en 59 s; el Lobby se ve bien.
  - MoreCulling 1.0.11: 40 formas comprobadas, 0 distintas.
  - Las 7 `NoSuchElementException` (aprijuice de JEI) también salen en el cliente con los mods de antes.
  - No se probaron shaders: la distribución no trae ninguno. Tampoco hay FPS medidos.
- Pendiente: la prueba A/B de ModernFix `dynamic_resources` (bloque D).
- Vuelta atrás: `launcher/_backup-optim-20261203-163802/distribution.json` y `descargas-auto/*.bak-optim-20261203`.

## Vuelta a Sodium 0.6 en PC (03-12-2026, 17:05Z; Felix: «Volver a Sodium 0.6 con Bobby»)
- Bobby 5.2.4.1, la última para 1.21.1, solo funciona con Sodium 0.6, y Felix lo había puesto el 02-12.
- Vuelven a los tres perfiles de PC: Sodium 0.6.13, Iris 1.8.8, Sodium Extra 0.6.0, Reese's 1.8.3, MoreCulling 1.0.7, EBE 0.10.2, Bobby (PRO y LITE) y BorderlessFullscreen (PRO).
- Se quedan: CobbleBoost 1.3.2, sc-memoria-cliente 1.9.2, EntityCulling 1.12.2, FerriteCore 7.0.3, ImmediatelyFast 1.6.15, EMF/ETF, Xaero 26.6.0/1.47.0, LambDynamicLights 4.8.11 y Dynamic FPS 3.11.4.
  - Las referencias que faltan contra Sodium 0.6 (ETF, minimapa de Xaero) ya salían igual en los jars de antes.
- LITE: `config/bobby.conf` sin MD5 (`files/config/bobby-lite-v1.conf`), con 16 chunks como máximo y limpieza a los 14 días. Solo llega a instalaciones nuevas y a quien aún no tiene el archivo.
- Herramientas: `E:/tmp/movil-optim/vuelve06.cjs` y `anade-bobby-conf.cjs`.
- Prueba: cliente con el set PRO (212 mods), sin errores de mixin, MoreCulling 1.0.7 con 0 formas distintas, dentro de la red en 63 s.
- Copia del manifiesto anterior: `launcher/_backup-sodium06-20261203-170552/`.
- Pendiente: volver a Sodium 0.8 cuando Bobby, EBE y BorderlessFullscreen funcionen con él.
  - Bobby 5.2.11.1 (MC 1.21.11) ya trae la parte de Sodium nuevo, y se podría llevar a 1.21.1 porque es LGPL.
- `movil_pro.js` receta 12: `renderClouds` también gana en Móvil PRO.
