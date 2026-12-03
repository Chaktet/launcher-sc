# Plan · Optimización de los 6 perfiles (Felix 03-12-2026)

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
