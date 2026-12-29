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

    setLaunchDetails(Lang.queryJS('landing.systemScan.checking'), 'Java', false)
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
            scFalloArranque(SC_ERR.JAVA, Lang.queryJS('landing.launch.errJava'), err, false, { repararJava: true })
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
// Los fallos de javaw pueden salir en una ventana nativa que no deja texto en el
// registro. El mismo botón está siempre disponible en Ajustes > Java.
function scConfirmarDescargaJava(){
    setOverlayContent(
        Lang.queryJS('landing.launch.repararJava'),
        Lang.queryJS('landing.launch.javaReplaceInfo'),
        Lang.queryJS('landing.launch.javaDownload'),
        Lang.queryJS('landing.sc2.reinstallNo')
    )
    setOverlayHandler(() => scRecuperarJava(false))
    setDismissHandler(() => toggleOverlay(false))
    toggleOverlay(true, true)
}

async function scRecuperarJava(relaunch){
    if(scComprobandoReparar || scComprobandoJugar || scInstalandoJava){
        return
    }
    if(scOcupado()){
        scAvisoReinstalar(Lang.queryJS('landing.sc2.busy'))
        return
    }
    scComprobandoReparar = true
    const action = document.getElementById('overlayAcknowledge')
    try {
        setOverlayHandler(() => {})
        setDismissHandler(() => {})
        action.disabled = true
        action.setAttribute('aria-busy', 'true')
        if(await scAvisarJuegoPrevioAbierto()){
            return
        }
        const title = Lang.queryJS('landing.launch.repararJava')
        setOverlayContent(title, Lang.queryJS(relaunch ? 'landing.launch.javaAutoTexto' : 'landing.launch.javaReplacing'), '0 %')
        action.style.setProperty('--sc-java-pct', '0%')
        toggleOverlay(true)
        toggleLaunchArea(true)
        setLaunchPercentage(0)
        const server = (await DistroAPI.getDistribution()).getServerById(ConfigManager.getSelectedServer())
        const ok = await downloadJava(server.effectiveJavaOptions, false, percent => {
            action.style.setProperty('--sc-java-pct', percent + '%')
            action.textContent = percent < 100 ? percent + ' %' : Lang.queryJS('landing.launch.javaChecking')
        })
        if(ok && relaunch){
            toggleOverlay(false)
            return true
        }
        if(ok){
            setOverlayContent(title, Lang.queryJS('landing.launch.javaReady'), Lang.queryJS('landing.launch.okay'))
            setOverlayHandler(() => toggleOverlay(false))
            setDismissHandler(null)
            toggleOverlay(true)
        }
    } catch(err){
        scFalloArranque(SC_ERR.JAVA, Lang.queryJS('landing.launch.errJava'), err, false, { repararJava: true })
    } finally {
        action.style.removeProperty('--sc-java-pct')
        action.removeAttribute('aria-busy')
        action.disabled = false
        remote.getCurrentWindow().setProgressBar(-1)
        toggleLaunchArea(false)
        scComprobandoReparar = false
    }
}

let scInstalandoJava = false

async function downloadJava(effectiveJavaOptions, launchAfter = true, progress = null){
    if(scInstalandoJava){
        return false
    }
    scInstalandoJava = true
    const dataDir = ConfigManager.getDataDirectory()
    const server = ConfigManager.getSelectedServer()
    try {
        let verified
        const exe = await ScJava.installRuntime(dataDir, JavaGuardSc, async work => {
            verified = await scExtraerJava(effectiveJavaOptions, work, progress)
            if(!verified || await scAvisarJuegoPrevioAbierto()){
                return null
            }
            if(server !== ConfigManager.getSelectedServer() || dataDir !== ConfigManager.getDataDirectory() || proc != null){
                throw new Error('The active installation changed during Java repair')
            }
            return verified.exe
        })
        if(!exe){
            return false
        }
        ConfigManager.setJavaExecutable(server, exe)
        ConfigManager.save()
        settingsJavaExecVal.value = exe
        scMostrarJavaElegido(verified.details)
        setLaunchDetails(Lang.queryJS('landing.downloadJava.javaInstalled'))
    } finally {
        scInstalandoJava = false
    }
    // El ejecutable ya está verificado. Un segundo escaneo podía elegir otro Java
    // y una desaparición entre comprobaciones iniciaba descargas sin límite.
    if(launchAfter){
        await dlAsync()
    }
    return true
}

async function scExtraerJava(effectiveJavaOptions, dataDir, progress){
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
        setLaunchDetails(Lang.queryJS('landing.sc2.getJava'), 'Java')
        setLaunchPercentage(0)
        scDlInicio(a.size)
        try {
            await downloadFile(a.url, a.path, ({ transferred }) => {
                received = transferred
                const percent = Math.min(100, Math.trunc((transferred/a.size)*100))
                setDownloadPercentage(percent)
                if(progress){
                    progress(percent)
                }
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
    if(progress){
        progress(100)
    }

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

    // javaw puede abrir su propio error antes de que el launcher pueda ayudar.
    const missing = ScJava.faltanEsenciales(newJavaExec)
    if(missing.includes('lib/jvm.cfg')){
        scFalloArranque(SC_ERR.JAVA_BLOQUEADO, Lang.queryJS('landing.launch.javaCfgMissing'),
            new Error('Missing lib/jvm.cfg after extraction'), false, { repararJava: true, pista: { x: 'faltan-jvm.cfg' } })
        return null
    }
    const validado = missing.length ? null
        : await validateSelectedJvm(ensureJavaDirIsRoot(newJavaExec), effectiveJavaOptions.supported)
    if(validado == null){
        const sonda = missing.length ? 'faltan-' + require('path').basename(missing[0]) : await scSondaJava(newJavaExec)
        const runtime = require('path').join(ConfigManager.getDataDirectory(), 'runtime')
        // Desde ahora y durante un día vale un Java del sistema: así el .msi de Adoptium que
        // se le sugiere funciona en el siguiente JUGAR en vez de volver a bajar el nuestro.
        ScJava.marcarPropioBloqueado(ConfigManager.getLauncherDirectory())
        loggerLanding.error(`Java descargado para ${runtime} pero no se puede ejecutar (${sonda}).`)
        toggleLaunchArea(false)
        // Primero el diálogo básico, que además guarda el informe de soporte...
        scFalloArranque(
            SC_ERR.JAVA_BLOQUEADO,
            Lang.queryJS('landing.launch.errJavaBloqueado').replace('{ruta}', sc$escapeHtml(runtime)),
            new Error(`JVM extraído pero no validable: ${runtime} (${sonda})`),
            false,
            { pista: { x: sonda, q: scAntivirusId(scAvCache) } }
        )
        // ...y encima, cuando termine de mirar qué antivirus hay, se sustituye
        // por uno que ofrece hacerlo por él. Sin await: si la detección tarda,
        // el jugador ya tiene delante el aviso útil.
        scOfrecerArreglarAntivirus({
            carpeta: runtime,
            intro: Lang.queryJS('landing.launch.avIntro'),
            codigo: SC_ERR.JAVA_BLOQUEADO,
            repararJava: true
        })
        return
    }

    return { exe: newJavaExec, details: validado }
}
