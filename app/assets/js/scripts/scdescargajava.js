/**
 * Buscar, descargar e instalar Java.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
/* System (Java) Scan */

// Son ~150 MB en 100 ficheros: de sobra para un disco duro lento con el antivirus analizando.
const SC_EXTRAER_JAVA_MS = 10 * 60 * 1000

/**
 * Asynchronously scan the system for valid Java installations.
 * 
 * @param {boolean} launchAfter Whether we should begin to launch after scanning. 
 */
async function asyncSystemScan(effectiveJavaOptions, launchAfter = true){

    setLaunchDetails(Lang.queryJS('landing.systemScan.checking'))
    // Con esto el ZIP de soporte dice dónde se paró (en el #0415 no había ni una línea).
    loggerLanding.info('Buscando Java..')
    toggleLaunchArea(true)
    setLaunchPercentage(0, 100)

    // Nuestro Java primero; uno del sistema solo si el nuestro no está, y nunca uno vetado
    // o al que le falten ficheros (scjava.js). Antes Helios elegía cualquier Java 21 del
    // sistema por delante del nuestro, roto incluido, y «Reparar Java» no servía de nada.
    const jvmDetails = await ScJava.elegir(
        ConfigManager.getDataDirectory(),
        ConfigManager.getLauncherDirectory(),
        effectiveJavaOptions.supported,
        JavaGuardSc
    )

    loggerLanding.info(jvmDetails == null ? 'Sin Java propio válido: se descarga.' : `Java elegido: ${jvmDetails.path}`)

    if(jvmDetails == null) {
        // Sin Java válido se descarga el nuestro directamente (1.17.11): preguntar «¿instalar
        // Java?» solo paraba al jugador; la única respuesta útil era que sí.
        setLaunchDetails(Lang.queryJS('landing.systemScan.javaDownloadPrepare'))
        try {
            await downloadJava(effectiveJavaOptions, launchAfter)
        } catch(err) {
            loggerLanding.error('Unhandled error in Java Download', err)
            // Sin red hacia nuestro servidor ni Adoptium: si hay un Java del sistema sano, se
            // juega con él antes que quedarse sin jugar.
            const delSistema = await ScJava.elegir(ConfigManager.getDataDirectory(), ConfigManager.getLauncherDirectory(),
                effectiveJavaOptions.supported, JavaGuardSc, true).catch(() => null)
            if(delSistema != null){
                loggerLanding.warn(`Descarga de Java fallida: se usa el del sistema ${delSistema.path}`)
                ConfigManager.setJavaExecutable(ConfigManager.getSelectedServer(), javaExecFromRoot(delSistema.path))
                ConfigManager.save()
                if(launchAfter){
                    await dlAsync()
                }
                return
            }
            toggleLaunchArea(false)
            scFalloArranque(SC_ERR.JAVA, Lang.queryJS('landing.launch.errJava'), err)
        }
    } else {
        // Java installation found, use this to launch the game.
        const javaExec = javaExecFromRoot(jvmDetails.path)
        ConfigManager.setJavaExecutable(ConfigManager.getSelectedServer(), javaExec)
        ConfigManager.save()

        // We need to make sure that the updated value is on the settings UI.
        // Just incase the settings UI is already open.
        settingsJavaExecVal.value = javaExec
        await populateJavaExecDetails(settingsJavaExecVal.value)

        // TODO Callback hell, refactor
        // TODO Move this out, separate concerns.
        if(launchAfter){
            await dlAsync()
        }
    }

}

/**
 * Java from our CDN (1.13.0): the same Temurin build Adoptium would give,
 * mirrored on descargas.servidorcobblemon.es/java by servidor/sc-java-cdn.py.
 * Some players' networks block Adoptium or GitHub (where Adoptium's files live);
 * this is tried first and Adoptium stays as fallback.
 *
 * Since 1.18.0 the name and SHA-256 come from our signed list (sclista.js), not from a
 * manifest on the same server that serves the file: whoever could change one could change both.
 *
 * @returns {Promise<Object|null>} Asset in helios-core's shape, or null.
 */
async function scJavaDesdeCdn(major, dataDir){
    if(process.platform !== 'win32' || process.arch !== 'x64'){
        return null
    }
    // JUGAR pide Java antes de refrescar la lista: con el launcher abierto desde antes de un
    // bloqueo, se insistía por la ruta caída. Pedir la lista elige la ruta que responde.
    await Promise.race([
        DistroAPI.pullRemote().catch(() => null),
        new Promise(resolve => setTimeout(resolve, SC_DISTRO_REFRESCO_MS))
    ])
    const info = await DistroAPI.scJava(major)
    if(info == null){
        loggerLanding.warn('La lista firmada no trae Java para esta versión: se usará Adoptium.')
        return null
    }
    return {
        // Por la ruta que esté funcionando: con Cloudflare bloqueado, la directa.
        url: `https://${new URL(DistroAPI.remoteUrl).host}/java/${info.name}`,
        size: info.size,
        id: info.name,
        hash: info.sha256,
        algo: 'sha256',
        path: require('path').join(dataDir, 'runtime', process.arch, info.name)
    }
}
async function downloadJava(effectiveJavaOptions, launchAfter = true) {

    const dataDir = ConfigManager.getDataDirectory()
    // macOS 10.15: el Java más nuevo pide macOS 11; siempre el Temurin 21.0.9 (scjava.js).
    const adoptium = () => ScJava.MAC_VIEJO
        ? ScJava.javaMacViejo(dataDir)
        : latestOpenJDK(effectiveJavaOptions.suggestedMajor, dataDir, effectiveJavaOptions.distribution)
    let asset = await scJavaDesdeCdn(effectiveJavaOptions.suggestedMajor, dataDir)
    let desdeCdn = asset != null
    if(asset == null){
        asset = await adoptium()
    }

    if(asset == null) {
        throw new Error(Lang.queryJS('landing.downloadJava.findJdkFailure'))
    }

    // El .zip y lo que ocupa extraído (unas 2,5 veces) conviven hasta terminar.
    if(!scHayEspacioPara(asset.size * 3)){
        return
    }

    let received = 0
    const bajar = async a => {
        received = 0
        scDlInicio(a.size)
        try {
            await downloadFile(a.url, a.path, ({ transferred }) => {
                received = transferred
                setDownloadPercentage(Math.trunc((transferred/a.size)*100))
            })
        } finally {
            scDlFin()
        }
    }
    try {
        await bajar(asset)
        // A truncated or corrupted copy from our mirror: Adoptium gets one chance.
        if(desdeCdn && !await validateLocalFile(asset.path, asset.algo, asset.hash)){
            throw new Error('El Java de nuestro servidor no pasó la comprobación SHA-256')
        }
    } catch(err){
        if(!desdeCdn){
            throw err
        }
        loggerLanding.warn('Falló el Java de nuestro servidor; se prueba con Adoptium.', err)
        try { require('fs').rmSync(asset.path, { force: true }) } catch(_e){ /* se sobrescribe */ }
        desdeCdn = false
        asset = await adoptium()
        if(asset == null){
            throw err
        }
        await bajar(asset)
    }
    loggerLanding.info(`Java descargado desde ${desdeCdn ? 'nuestro servidor' : 'Adoptium'}: ${asset.id}`)
    setDownloadPercentage(100)

    if(received != asset.size) {
        loggerLanding.warn(`Java Download: Expected ${asset.size} bytes but received ${received}`)
    }
    // El hash se comprueba SIEMPRE, no solo cuando no cuadra el tamaño: un JDK con el
    // tamaño correcto pero dañado (disco, antivirus, proxy) se extraía igual.
    if(!await validateLocalFile(asset.path, asset.algo, asset.hash)) {
        loggerLanding.error(`Hashes do not match, ${asset.id} may be corrupted.`)
        throw new Error(Lang.queryJS('landing.downloadJava.javaDownloadCorruptedError'))
    }

    // Extract
    // Show installing progress bar.
    remote.getCurrentWindow().setProgressBar(2)

    // Wait for extration to complete.
    const eLStr = Lang.queryJS('landing.downloadJava.extractingJava')
    let dotStr = ''
    setLaunchDetails(eLStr)
    const extractListener = setInterval(() => {
        if(dotStr.length >= 3){
            dotStr = ''
        } else {
            dotStr += '.'
        }
        setLaunchDetails(eLStr + dotStr)
    }, 750)

    let newJavaExec
    let topeExtraer
    try {
        // Con tope: un antivirus que retiene un fichero a medio extraer lo dejaba aquí sin fin.
        newJavaExec = await Promise.race([
            extractJdk(asset.path),
            new Promise((_resolve, reject) => {
                topeExtraer = setTimeout(() => reject(new Error('Java no terminó de extraerse a tiempo')), SC_EXTRAER_JAVA_MS)
            })
        ])
    } finally {
        // También si falla: el intervalo seguía escribiendo «Extrayendo Java» encima del
        // siguiente intento.
        clearTimeout(topeExtraer)
        clearInterval(extractListener)
        remote.getCurrentWindow().setProgressBar(-1)
    }

    // ⚠ Comprobar que el Java recién instalado ARRANCA de verdad, antes de volver
    // a escanear. discoverBestJvmInstallation no mira los ficheros: EJECUTA cada
    // candidato y descarta en silencio el que no responde, devolviendo null igual
    // que si no hubiera Java. Resultado: se ofrecía otra vez "Instalar Java", el
    // jugador aceptaba, se instalaba bien, y vuelta a empezar — un bucle sin
    // ningún mensaje ni código de error. Pasa cuando el antivirus pone en
    // cuarentena el java.exe recién extraído, que es lo habitual.
    const validado = await validateSelectedJvm(ensureJavaDirIsRoot(newJavaExec), effectiveJavaOptions.supported)
    // java -version arranca aunque falte tzdb.dat: sin mirar los ficheros, un Java recién
    // mordido por el antivirus pasaba y el juego moría luego con SC-10 (1.17.11).
    const faltanTrasExtraer = ScJava.faltanEsenciales(newJavaExec)
    if(validado == null || faltanTrasExtraer.length > 0){
        // Por qué no arranca, para el aviso (1.17.9): el SC-14 llegaba sin nada y no se
        // sabía si era el antivirus, Windows o el procesador.
        // En paralelo con la detección del antivirus, que el diálogo de abajo usa igual
        // (queda en scAvCache): así el aviso dice también qué antivirus había.
        let [sonda] = await Promise.all([scSondaJava(newJavaExec), scDetectarAntivirus().catch(() => null)])
        if(validado != null){
            sonda = 'faltan-' + require('path').basename(faltanTrasExtraer[0])
        }
        // Desde ahora y durante un día vale un Java del sistema: así el .msi de Adoptium que
        // se le sugiere funciona en el siguiente JUGAR en vez de volver a bajar el nuestro.
        ScJava.marcarPropioBloqueado(ConfigManager.getLauncherDirectory())
        loggerLanding.error(`Java instalado en ${newJavaExec} pero no se puede ejecutar (${sonda}).`)
        toggleLaunchArea(false)
        // Primero el diálogo básico, que además guarda el informe de soporte...
        scFalloArranque(
            SC_ERR.JAVA_BLOQUEADO,
            Lang.queryJS('landing.launch.errJavaBloqueado').replace('{ruta}', sc$escapeHtml(newJavaExec)),
            new Error(`JVM extraído pero no validable: ${newJavaExec} (${sonda})`),
            false,
            { pista: { x: sonda, q: scAntivirusId(scAvCache) } }
        )
        // ...y encima, cuando termine de mirar qué antivirus hay, se sustituye
        // por uno que ofrece hacerlo por él. Sin await: si la detección tarda,
        // el jugador ya tiene delante el aviso útil.
        scOfrecerArreglarAntivirus({
            // Se excluye la carpeta 'runtime' entera, no el .exe: al reinstalar
            // Java se borra y se recrea, y una exclusión sobre un fichero que ya
            // no existe no sirve de nada.
            carpeta: require('path').join(ConfigManager.getDataDirectory(), 'runtime'),
            intro: Lang.queryJS('landing.launch.avIntro'),
            codigo: SC_ERR.JAVA_BLOQUEADO,
            reparar: scRepararJava
        })
        return
    }

    // Extraction completed successfully.
    ConfigManager.setJavaExecutable(ConfigManager.getSelectedServer(), newJavaExec)
    ConfigManager.save()

    setLaunchDetails(Lang.queryJS('landing.downloadJava.javaInstalled'))

    // TODO Callback hell
    // Refactor the launch functions
    // Con await: sin él, un fallo del escaneo era un rechazo que nadie recogía y la
    // barra de progreso se quedaba puesta. Así lo recoge el catch de quien llamó.
    await asyncSystemScan(effectiveJavaOptions, launchAfter)

}
