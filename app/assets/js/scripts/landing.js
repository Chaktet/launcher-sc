/**
 * Script for landing.ejs
 */
// Requirements
const { URL }                 = require('url')
const {
    MojangRestAPI,
    getServerStatus
}                             = require('helios-core/mojang')
const {
    RestResponseStatus,
    isDisplayableError,
    validateLocalFile
}                             = require('helios-core/common')
const {
    FullRepair,
    DistributionIndexProcessor,
    MojangIndexProcessor,
    downloadFile
}                             = require('helios-core/dl')
const {
    validateSelectedJvm,
    ensureJavaDirIsRoot,
    javaExecFromRoot,
    latestOpenJDK,
    extractJdk
}                             = require('helios-core/java')
// Las piezas sueltas del buscador de Java, para que scjava.js ponga el nuestro primero.
const JavaGuardSc             = require('helios-core/java')

// Internal Requirements
const DiscordWrapper          = require('./assets/js/discordwrapper')
const ProcessBuilder          = require('./assets/js/processbuilder')
const distroManager           = require('./assets/js/distromanager')
const ScJuegoAbierto          = require('./assets/js/scjuegoabierto')
const ScVigilante             = require('./assets/js/scvigilante')
const ScRendimiento           = require('./assets/js/screndimiento')
const ScBorrados              = require('./assets/js/scborrados')
const ScJava                  = require('./assets/js/scjava')

// Launch Elements
const launch_content          = document.getElementById('launch_content')
const launch_details          = document.getElementById('launch_details')
const launch_progress         = document.getElementById('launch_progress')
const launch_progress_label   = document.getElementById('launch_progress_label')
const launch_details_text     = document.getElementById('launch_details_text')
const server_selection_button = document.getElementById('server_selection_button')
const user_text               = document.getElementById('user_text')

const loggerLanding = LoggerUtil.getLogger('Landing')

/* Launch Progress Wrapper Functions */

/**
 * Show/hide the loading area.
 * 
 * @param {boolean} loading True if the loading area should be shown, otherwise false.
 */
function toggleLaunchArea(loading){
    if(loading){
        launch_details.style.display = 'flex'
        launch_content.style.display = 'none'
    } else {
        launch_details.style.display = 'none'
        launch_content.style.display = 'inline-flex'
    }
}

/**
 * Set the details text of the loading area.
 * 
 * @param {string} details The new text for the loading details.
 */
function setLaunchDetails(details){
    launch_details_text.innerHTML = details
}

/**
 * Set the value of the loading progress bar and display that value.
 *
 * @param {number} percent Percentage (0-100)
 */
function setLaunchPercentage(percent){
    launch_progress.setAttribute('max', 100)
    launch_progress.setAttribute('value', percent)
    launch_progress_label.innerHTML = percent + '%'
    document.getElementById('sc2ProgressFill').style.width = Math.max(0, Math.min(100, percent)) + '%'
}

/* Download speed and time left, from real bytes.
 *
 * The download modules only report a percentage, so the total size of the
 * pending files (scBytesPendientes, or the Java asset size) is passed to
 * scDlInicio and the bytes done are derived from the percentage. Speed is an
 * exponential moving average over samples at least 1 s apart, so the number
 * does not jump with every chunk. Without a known total it says "Calculando…".
 */
const scDl = { total: null, t0: 0, ultT: 0, ultBytes: 0, vel: null }

function scFormatoBytes(b){
    if(b >= 1073741824){
        return (b / 1073741824).toFixed(2).replace('.', ',') + ' GB'
    }
    return Math.round(b / 1048576) + ' MB'
}

function scFormatoTiempo(s){
    if(s < 60){
        return Math.max(1, Math.round(s)) + ' s'
    }
    const min = Math.floor(s / 60)
    if(min < 60){
        return min + ' min ' + String(Math.round(s % 60)).padStart(2, '0') + ' s'
    }
    return Math.floor(min / 60) + ' h ' + (min % 60) + ' min'
}

function scDlInicio(totalBytes){
    scDl.total = totalBytes > 0 ? totalBytes : null
    scDl.t0 = scDl.ultT = Date.now()
    scDl.ultBytes = 0
    scDl.vel = null
    document.getElementById('sc2DlBytes').textContent = scDl.total != null ? '0 MB / ' + scFormatoBytes(scDl.total) : ''
    document.getElementById('sc2DlSpeed').textContent = Lang.queryJS('landing.sc2.calculating')
}

function scDlFin(){
    scDl.total = null
    document.getElementById('sc2DlBytes').textContent = ''
    document.getElementById('sc2DlSpeed').textContent = ''
}

function scDlProgreso(percent){
    if(scDl.total == null){
        return
    }
    const ahora = Date.now()
    const hechos = scDl.total * Math.max(0, Math.min(100, percent)) / 100
    document.getElementById('sc2DlBytes').textContent = scFormatoBytes(hechos) + ' / ' + scFormatoBytes(scDl.total)
    const dt = (ahora - scDl.ultT) / 1000
    if(dt < 1){
        return
    }
    const muestra = Math.max(0, hechos - scDl.ultBytes) / dt
    scDl.vel = scDl.vel == null ? muestra : scDl.vel * 0.7 + muestra * 0.3
    scDl.ultT = ahora
    scDl.ultBytes = hechos
    // The first seconds are mostly connection setup: wait for a stable figure.
    if(ahora - scDl.t0 < 3000 || !(scDl.vel > 0)){
        return
    }
    const restante = (scDl.total - hechos) / scDl.vel
    document.getElementById('sc2DlSpeed').textContent = (scDl.vel / 1048576).toFixed(1).replace('.', ',') + ' MB/s · ' +
        Lang.queryJS('landing.sc2.remaining', { t: scFormatoTiempo(restante) })
}

/**
 * Set the value of the OS progress bar and display that on the UI.
 *
 * @param {number} percent Percentage (0-100)
 */
function setDownloadPercentage(percent){
    remote.getCurrentWindow().setProgressBar(percent/100)
    setLaunchPercentage(percent)
    scDlProgreso(percent)
}

/**
 * Enable or disable the launch button.
 * 
 * @param {boolean} val True to enable, false to disable.
 */
function setLaunchEnabled(val){
    document.getElementById('launch_button').disabled = !val
}

let scComprobandoJugar = false
// Pending "hide to tray" after the game loads (cancelled if it closes first).
let scTimerOcultar = null
// True while "Reparar archivos" runs: its retries must not launch the game.
let scModoReparacion = false
// A UI reload while hidden for the game would never get the game's "close":
// the main process only acts if it hid the window itself.
ipcRenderer.send('sc-ventana-juego', 'restaurar')
// Primera comprobación en segundo plano, para que los avisos pasivos (Ajustes, ping)
// sepan cuanto antes si sigue abierto un juego de otra sesión.
ScJuegoAbierto.juegoPrevioAbiertoAsync().catch(() => {})

// Bind launch button
document.getElementById('launch_button').addEventListener('click', async e => {
    if(proc != null){
        loggerLanding.info('El juego ya está en marcha — ignorando clic en JUGAR.')
        return
    }
    // La comprobación del juego abierto es asíncrona (consulta a Windows en segundo
    // plano): sin esta guarda, un doble clic en ese rato lanzaba dos arranques.
    if(scComprobandoJugar){
        return
    }
    // 1.16.0: con una actualización del launcher pendiente no se juega (scpuerta.js).
    if(typeof scPuertaBloquea === 'function' && scPuertaBloquea()){
        loggerLanding.info('Actualización del launcher pendiente — ignorando clic en JUGAR.')
        return
    }
    loggerLanding.info('Launching game..')
    scModoReparacion = false
    scComprobandoJugar = true
    let seguir
    try {
        // Lo último: ¿se llevó algo el antivirus desde la última partida? Se le explica
        // antes de que la descarga lo reponga en silencio (SC-19). Dentro de la guarda:
        // espera a la detección del antivirus y un doble clic lanzaría el juego debajo.
        seguir = !(await scAvisarJuegoPrevioAbierto()) && scComprobacionesPrevias()
            && !(await scAvisarArchivosBorrados())
    } finally {
        scComprobandoJugar = false
    }
    if(!seguir){
        return
    }
    try {
        const server = (await DistroAPI.getDistribution()).getServerById(ConfigManager.getSelectedServer())
        // Restos de una reparación que no se dejaron borrar entonces (runtime-roto-*).
        ScJava.limpiarApartados(ConfigManager.getDataDirectory())
        let jExe = ConfigManager.getJavaExecutable(ConfigManager.getSelectedServer())
        // Antes de lanzar: si a Java le falta un fichero esencial (tzdb.dat, jvm.dll…) o es
        // uno del sistema que ya dio SC-10, se repara aquí, sin esperar a que el juego
        // muera con un SC-10 (1.17.11). Nunca se borra un Java que no es nuestro.
        if(jExe != null){
            const faltan = ScJava.faltanEsenciales(jExe)
            const vetado = ScJava.estaVetado(ConfigManager.getLauncherDirectory(), jExe)
            // macOS 10.15: un Java 21.0.10+ arranca pero el juego muere al cargar AWT. Se deja
            // de usar (sin borrarlo) y se baja el 21.0.9 (ver scjava.js, MAC_VIEJO).
            if(!ScJava.javaSirveEnEsteMac(jExe)){
                loggerLanding.warn(`Java que pide macOS 11, no se usa en este Mac: ${jExe}`)
                ConfigManager.setJavaExecutable(ConfigManager.getSelectedServer(), null)
                ConfigManager.save()
                jExe = null
            } else if(faltan.length > 0 || vetado){
                loggerLanding.warn(`Java no utilizable antes de lanzar (${vetado ? 'vetado' : 'faltan ' + faltan.join(', ')}): ${jExe}`)
                if(ScJava.esPropio(jExe, ConfigManager.getDataDirectory())){
                    // Solo para contar cuántos lo necesitan; al jugador no le sale error.
                    scEnviarAvisoError(SC_ERR.JAVA_ROTO, null, { x: 'previo', f: 'propio' })
                    await scRepararJava()
                } else {
                    ConfigManager.setJavaExecutable(ConfigManager.getSelectedServer(), null)
                    ConfigManager.save()
                }
                jExe = null
            }
        }
        if(jExe == null){
            await asyncSystemScan(server.effectiveJavaOptions)
        } else {

            setLaunchDetails(Lang.queryJS('landing.launch.pleaseWait'))
            toggleLaunchArea(true)
            setLaunchPercentage(0, 100)

            const details = await validateSelectedJvm(ensureJavaDirIsRoot(jExe), server.effectiveJavaOptions.supported)
            if(details != null){
                loggerLanding.info('Jvm Details', details)
                await dlAsync()

            } else {
                await asyncSystemScan(server.effectiveJavaOptions)
            }
        }
    } catch(err) {
        scFalloArranque(SC_ERR.JVM, Lang.queryJS('landing.launch.errGenerico'), err)
    }
})

// Bind settings button
document.getElementById('settingsMediaButton').onclick = async e => {
    await prepareSettings()
    switchView(getCurrentView(), VIEWS.settings)
}

// Bind avatar overlay button.
document.getElementById('avatarOverlay').onclick = async e => {
    await prepareSettings()
    switchView(getCurrentView(), VIEWS.settings, 500, 500, () => {
        settingsNavItemListener(document.getElementById('settingsNavAccount'), false)
    })
}

/**
 * Skin de una cuenta premium, leída de Mojang (1.16.12). mc-heads.net devolvía a
 * Steve para cuentas premium con skin propia (la de Felix, 18-10), así que la cara
 * se pinta aquí con la textura original. Se pide con https de Node, no con fetch:
 * sessionserver no manda cabeceras CORS. Caché de 6 horas por cuenta.
 *
 * @returns {Promise<string|null>} URL https de textures.minecraft.net, o null.
 */
const SC_SKIN_CADUCA = 6 * 3600 * 1000
function scSkinPremium(uuid){
    const id = String(uuid || '').replace(/-/g, '')
    if(!/^[0-9a-f]{32}$/i.test(id)){
        return Promise.resolve(null)
    }
    try {
        const c = JSON.parse(localStorage.getItem('scSkin:' + id) || 'null')
        if(c != null && Date.now() - c.ts < SC_SKIN_CADUCA){
            return Promise.resolve(c.url)
        }
    } catch(e){ /* sin caché */ }
    return new Promise(resolve => {
        const req = require('https').get({ host: 'sessionserver.mojang.com', path: '/session/minecraft/profile/' + id, timeout: 8000 }, res => {
            let cuerpo = ''
            res.setEncoding('utf8')
            res.on('data', d => { cuerpo += d.length < 65536 ? d : '' })
            res.on('end', () => {
                try {
                    const prop = JSON.parse(cuerpo).properties.find(p => p.name === 'textures')
                    const raw = JSON.parse(Buffer.from(prop.value, 'base64').toString('utf8')).textures.SKIN.url
                    // Solo texturas de Mojang, y siempre por https.
                    const u = new URL(raw)
                    if(u.hostname !== 'textures.minecraft.net'){
                        throw new Error('host ' + u.hostname)
                    }
                    u.protocol = 'https:'
                    const url = u.toString()
                    try { localStorage.setItem('scSkin:' + id, JSON.stringify({ url, ts: Date.now() })) } catch(e){ /* nada */ }
                    resolve(url)
                } catch(e){
                    resolve(null)
                }
            })
        })
        req.on('timeout', () => req.destroy())
        req.on('error', () => resolve(null))
    })
}

/**
 * Pinta la cara (8,8) y el casco (40,8) de una skin de 64x64 con dos capas de fondo:
 * a tamaño 800 % cada píxel de la skin ocupa 1/8 del elemento. Sin skin (no premium,
 * Mojang caído) queda la cabeza de minotar por UUID.
 */
function scPintarCabeza(el, uuid, skinUrl, vigente = () => true){
    if(el == null){
        return
    }
    if(skinUrl){
        // Hace falta el alto real: las skins antiguas miden 64x32 (la de Felix) y las
        // nuevas 64x64. En porcentaje, la posición va sobre (elemento - imagen): en X
        // la imagen mide 8 elementos (x = 40 px → 5/7, x = 8 px → 1/7); en Y mide
        // 8·alto/64 elementos, así que y = 8 px es 1/(8·alto/64 - 1).
        const img = new Image()
        // La textura llega tarde: si entretanto se cambió de cuenta, no se pinta encima
        // de la nueva (revisión de Codex).
        img.onload = () => {
            if(!vigente()){
                return
            }
            const alto = img.naturalHeight >= 64 ? 64 : 32
            const y = (100 / (8 * alto / 64 - 1)).toFixed(4) + '%'
            const u = `url("${skinUrl}")`
            el.style.backgroundImage = `${u}, ${u}`
            el.style.backgroundSize = '800% auto, 800% auto'
            el.style.backgroundPosition = `71.4286% ${y}, 14.2857% ${y}`
        }
        img.onerror = () => {
            if(vigente()){
                scPintarCabeza(el, uuid, null)
            }
        }
        img.src = skinUrl
    } else {
        el.style.backgroundImage = `url("https://minotar.net/helm/${encodeURIComponent(String(uuid).replace(/-/g, ''))}/64.png")`
        el.style.backgroundSize = '100% 100%'
        el.style.backgroundPosition = 'center'
    }
}

// Bind selected account
let scCabezaPedida = 0
function updateSelectedAccount(authUser){
    let username = Lang.queryJS('landing.selectedAccount.noAccountSelected')
    const cabeza = document.getElementById('avatarCabeza')
    if(cabeza != null){
        cabeza.hidden = true
    }
    if(authUser != null){
        if(authUser.displayName != null){
            username = authUser.displayName
        }
        if(authUser.uuid != null && cabeza != null){
            const pedida = ++scCabezaPedida
            const premium = authUser.type === 'microsoft'
            // No premium (1.17): la skin que lleva en el servidor, de SCSkinLauncher (scskin.js). Ese fichero
            // se carga después de este; al cargar vuelve a llamar aquí, así que la primera vez sale minotar.
            const pedirSkin = premium ? scSkinPremium(authUser.uuid)
                : typeof scSkinServidor === 'function' ? scSkinServidor(authUser.displayName) : null
            Promise.resolve(pedirSkin).then(url => {
                // Si entretanto se cambió de cuenta, esta respuesta ya no vale.
                if(pedida !== scCabezaPedida){
                    return
                }
                scPintarCabeza(cabeza, authUser.uuid, url, () => pedida === scCabezaPedida)
                cabeza.hidden = false
            })
        }
    }
    user_text.innerHTML = username
    scMarcarCambiarSkin(authUser)
}

/**
 * La píldora de cuenta abre «Cambiar skin» (1.17, diseño v7): para no premium pone ese texto y un lápiz
 * sobre la cara; para premium, «Ver skin», sin lápiz (su skin se cambia en minecraft.net).
 */
function scMarcarCambiarSkin(authUser){
    const rol = document.getElementById('user_role')
    const caja = document.getElementById('avatarContainer')
    const boton = document.getElementById('avatarOverlay')
    if(rol == null || caja == null){
        return
    }
    let lapiz = document.getElementById('scSkinLapiz')
    const premium = authUser != null && authUser.type === 'microsoft'
    if(authUser == null){
        rol.textContent = Lang.queryJS('scSkin.account.manage')
    } else {
        rol.textContent = Lang.queryJS(premium ? 'scSkin.account.premiumAction' : 'scSkin.title')
        if(boton != null){
            boton.setAttribute('aria-label', Lang.queryJS(premium ? 'scSkin.account.avatarPremium' : 'scSkin.account.avatarLabel', { name: authUser.displayName }))
        }
    }
    if(authUser != null && !premium){
        if(lapiz == null){
            lapiz = document.createElement('span')
            lapiz.id = 'scSkinLapiz'
            lapiz.setAttribute('aria-hidden', 'true')
            lapiz.textContent = '✎'
            caja.appendChild(lapiz)
        }
    } else if(lapiz != null){
        lapiz.remove()
    }
}
updateSelectedAccount(ConfigManager.getSelectedAccount())

// Bind selected server
function updateSelectedServer(serv){
    if(getCurrentView() === VIEWS.settings){
        fullSettingsSave()
    }
    ConfigManager.setSelectedServer(serv != null ? serv.rawServer.id : null)
    ConfigManager.save()
    server_selection_button.textContent = serv != null ? serv.rawServer.name : Lang.queryJS('landing.selectedServer.noSelection')
    if(getCurrentView() === VIEWS.settings){
        animateSettingsTabRefresh()
    }
    setLaunchEnabled(serv != null)
}
// Real text is set in uibinder.js on distributionIndexDone.
server_selection_button.textContent = Lang.queryJS('landing.selectedServer.loading')
server_selection_button.onclick = async e => {
    e.currentTarget.blur()
    await toggleServerSelection(true)
}
document.getElementById('sc2ProfileChange').onclick = e => {
    e.currentTarget.blur()
    server_selection_button.click()
}

// true mientras el ping al servidor siga fallando (para avisar una sola vez).
let scPingFallando = false

const refreshServerStatus = async (fade = false) => {
    // debug y no info: se repite cada 30 s y llenaba launcher.log (5.500 de 5.800 líneas),
    // haciendo rotar el fichero y enterrando lo que sí sirve para un ticket (1.6.4).
    loggerLanding.debug('Refreshing Server Status')
    const serv = (await DistroAPI.getDistribution()).getServerById(ConfigManager.getSelectedServer())

    let pLabel = Lang.queryJS('landing.serverStatus.server')
    let pVal = Lang.queryJS('landing.serverStatus.offline')

    try {

        const servStat = await getServerStatus(47, serv.hostname, serv.port)
        pLabel = Lang.queryJS('landing.serverStatus.players')
        // Solo los conectados: el maximo (5000) no aporta nada al jugador.
        pVal = Lang.queryJS('landing.serverStatus.playersValue', { n: Number(servStat.players.online).toLocaleString('es-ES') })
        if(scPingFallando){
            scPingFallando = false
            loggerLanding.info('El servidor vuelve a responder al ping.')
        }

    } catch (err) {
        // Un aviso al empezar a fallar, no uno por minuto: con el servidor caído o la
        // red cortada el registro se llenaba de la misma línea.
        if(!scPingFallando){
            scPingFallando = true
            loggerLanding.warn('Unable to refresh server status, assuming offline.')
        }
        loggerLanding.debug(err)
    }
    // With live per-region numbers (eventos.js) the single total is not shown.
    if(typeof scRegionesEnVivo === 'function' && scRegionesEnVivo()){
        document.getElementById('player_count').innerHTML = pVal
        return
    }
    if(fade){
        $('#server_status_wrapper').fadeOut(250, () => {
            document.getElementById('landingPlayerLabel').innerHTML = pLabel
            document.getElementById('player_count').innerHTML = pVal
            $('#server_status_wrapper').fadeIn(500)
        })
    } else {
        document.getElementById('landingPlayerLabel').innerHTML = pLabel
        document.getElementById('player_count').innerHTML = pVal
    }
    
}

// Server Status is refreshed in uibinder.js on distributionIndexDone.

// Cada minuto, y no con el juego abierto: nadie mira el contador mientras juega y
// el ping compite con el juego por la red.
let serverStatusListener = setInterval(() => {
    if((typeof proc !== 'undefined' && proc != null) || ScJuegoAbierto.juegoPrevioAbierto() != null){
        return
    }
    refreshServerStatus(false).catch(err => loggerLanding.debug('Ping del servidor', err))
}, 60000)

/**
 * Shows an error overlay, toggles off the launch area.
 * 
 * @param {string} title The overlay title.
 * @param {string} desc The overlay description.
 */
function showLaunchFailure(title, desc){
    setOverlayContent(
        title,
        desc,
        Lang.queryJS('landing.launch.okay')
    )
    scTipoAviso('error')
    setOverlayHandler(null)
    toggleOverlay(true)
    toggleLaunchArea(false)
}

/* ---------------------------------------------------------------------------
 * Diagnóstico de errores de arranque
 *
 * Cada punto donde el arranque puede fallar tiene un código propio. El jugador
 * ve el código y una explicación en cristiano, y con un botón se copia un
 * informe completo (sistema, RAM, Java, error real) para pegarlo en un ticket.
 * El informe se guarda además en un archivo, junto a los registros.
 * ------------------------------------------------------------------------- */
const SC_ERR = {
    DISTRO:         'SC-01', // no se pudo leer la lista de archivos del servidor
    JAVA:           'SC-02', // fallo al descargar o instalar Java
    VERIFICACION:   'SC-03', // fallo verificando los archivos ya descargados
    DESCARGA:       'SC-04', // fallo descargando mods / recursos
    REPARACION:     'SC-05', // el proceso de reparación murió
    JVM:            'SC-06', // el juego no llegó a arrancar
    LAUNCHWRAPPER:  'SC-07', // faltan librerías de arranque
    RAM:            'SC-08', // memoria asignada imposible para este equipo
    CUENTA:         'SC-09', // problema con la cuenta seleccionada
    JAVA_ROTO:      'SC-10', // la instalación de Java está incompleta o dañada
    MEMORIA:        'SC-11', // el juego se quedó sin memoria
    GRAFICOS:       'SC-12', // tarjeta gráfica o drivers: no se pudo crear la ventana
    DRIVER_SODIUM:  'SC-13', // Sodium rechaza el driver: hay UNA versión concreta que instalar
    JAVA_BLOQUEADO: 'SC-14', // Java se instaló pero el sistema no le deja ejecutarse
    MOD_ILEGIBLE:   'SC-15', // el juego no ha podido abrir un archivo del pack
    DISCO:          'SC-16', // no queda espacio libre suficiente en el disco de datos
    NATIVAS:        'SC-17', // falta lwjgl.dll (u otra nativa) al arrancar: antivirus o carpeta temporal
    MODS_PROPIOS:   'SC-18', // el juego falla por código que no casa y el jugador tiene mods añadidos por su cuenta
    BORRADOS:       'SC-19'  // desde la última partida desaparecieron mods o Java: el antivirus (scborrados.js)
}

// Cuántas veces se ha intentado ya arreglar cada fichero en ESTA sesión.
// Sin este contador la escalera de acciones es un bucle: borrar → redescargar →
// el antivirus vuelve a escanear el fichero recién escrito → mismo fallo.
const scIntentosPorFichero = new Map()

/**
 * Lee el último informe de fallo que escribe Minecraft. Muchos cierres (sobre
 * todo los de gráficos) van ahí y no a la salida de error del proceso.
 *
 * @returns {string} Texto del informe, o cadena vacía.
 */
function scUltimoCrashReport(){
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '', 'crash-reports')
        if(!nodeFs.existsSync(dir)){
            return ''
        }
        const archivos = nodeFs.readdirSync(dir)
            .filter(f => f.endsWith('.txt'))
            .map(f => ({ f, t: nodeFs.statSync(nodePath.join(dir, f)).mtimeMs }))
            .sort((a, b) => b.t - a.t)
        if(archivos.length === 0){
            return ''
        }
        // Solo si es reciente (5 min): si no, es de otra partida.
        if(Date.now() - archivos[0].t > 300000){
            return ''
        }
        return nodeFs.readFileSync(nodePath.join(dir, archivos[0].f), 'utf8')
    } catch(e){
        return ''
    }
}

/**
 * Por qué un Java recién instalado no arranca, como identificador fijo para el aviso
 * anónimo (SC-14): `borrado` (el antivirus se lo llevó nada más extraerlo), `vacio`,
 * el código del sistema al lanzarlo (EPERM, EACCES, UNKNOWN… = algo lo bloquea),
 * `colgado` (no respondió en 15 s), `salida<N>` (arrancó y salió con error) u `ok`.
 * Ejecuta `java -version`, nada más.
 *
 * @returns {Promise<string>}
 */
function scSondaJava(exe){
    return new Promise(resolve => {
        try {
            const nodeFs = require('fs')
            if(!nodeFs.existsSync(exe)){
                return resolve('borrado')
            }
            if(nodeFs.statSync(exe).size === 0){
                return resolve('vacio')
            }
            require('child_process').execFile(exe, ['-version'], { timeout: 15000, windowsHide: true }, err => {
                if(err == null){
                    return resolve('ok')
                }
                if(err.killed){
                    return resolve('colgado')
                }
                if(typeof err.code === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(err.code)){
                    return resolve(err.code)
                }
                resolve('salida' + String(err.code).replace(/[^0-9-]/g, '').slice(0, 11))
            })
        } catch(e){
            resolve(typeof (e && e.code) === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(e.code) ? e.code : 'error')
        }
    })
}

/**
 * Deja Java listo para bajarse de cero en el siguiente intento.
 *
 * Si el Java roto es uno del sistema (JAVA_HOME, Archivos de programa) no se toca: se veta
 * para que no se vuelva a elegir. Antes solo se borraba el nuestro y el siguiente JUGAR
 * cogía otra vez el del sistema roto: «Reparar Java» no hacía nada (informe del 28-10).
 */
async function scRepararJava(){
    // Con un juego abierto el runtime está en uso: el borrado quedaría a medias.
    if(await ScJuegoAbierto.juegoPrevioAbiertoAsync() != null){
        loggerLanding.warn('No se repara Java: hay un juego abierto de una sesión anterior.')
        return false
    }
    scInvalidarCacheValidacion('reparar Java')
    try {
        const nodePath = require('path')
        const dataDir = ConfigManager.getDataDirectory()
        const serv = ConfigManager.getSelectedServer()
        const exe = ConfigManager.getJavaExecutable(serv)
        if(exe != null && !ScJava.esPropio(exe, dataDir)){
            ScJava.vetar(ConfigManager.getLauncherDirectory(), exe)
        }
        const runtime = nodePath.join(dataDir, 'runtime')
        // El runtime es de todos los perfiles: ninguno debe dar luego un SC-19 por este borrado.
        ScBorrados.olvidarBajo(runtime)
        const quitado = ScJava.quitarRuntime(dataDir)
        ConfigManager.setJavaExecutable(serv, null)
        ConfigManager.save()
        return quitado
    } catch(e){
        loggerLanding.error('No se pudo reparar la instalación de Java', e)
        return false
    }
}

/**
 * SC-10, Java roto (1.17.11). La primera vez se repara solo y se vuelve a lanzar, sin
 * preguntar: el jugador no tiene nada que decidir. Si vuelve a romperse en menos de 2 h
 * ya no es una descarga a medias, es algo que lo rompe cada vez: se le explica y se le
 * ofrece excluir la carpeta del antivirus (y que la repare después).
 *
 * @param {string} motivo pista `x`: qué patrón lo delató (ScJava.motivoJavaRoto) o 'proceso'.
 */
async function scJavaRoto(motivo, err){
    const dataDir = ConfigManager.getDataDirectory()
    const dirLauncher = ConfigManager.getLauncherDirectory()
    const exe = ConfigManager.getJavaExecutable(ConfigManager.getSelectedServer())
    const repetido = ScJava.reparacionReciente(dirLauncher)
    const pista = {
        x: motivo,
        f: exe == null ? 'ninguno' : (ScJava.esPropio(exe, dataDir) ? 'propio' : 'sistema'),
        u: repetido ? 'repetido' : 'primero'
    }

    if(!repetido){
        // Informe y aviso anónimo como siempre, pero sin diálogo: se arregla solo.
        scFalloArranque(SC_ERR.JAVA_ROTO, Lang.queryJS('landing.launch.errJavaRoto'), err, false, { pista })
        toggleOverlay(false)
        ScJava.anotarReparacion(dirLauncher)
        if(await scRepararJava()){
            loggerLanding.warn(`[SC-10] Java roto (${motivo}, ${pista.f}): reparado solo, se relanza.`)
            if(typeof scMostrarAviso === 'function'){
                scMostrarAviso({
                    clave: 'java-reparado',
                    kicker: Lang.queryJS('landing.launch.javaAutoKicker'),
                    titulo: Lang.queryJS('landing.launch.javaAutoTitulo'),
                    texto: Lang.queryJS('landing.launch.javaAutoTexto')
                })
            }
            document.getElementById('launch_button').click()
            return
        }
        // No se dejó quitar ni apartar: se cae al aviso con el antivirus de abajo.
    } else {
        scFalloArranque(SC_ERR.JAVA_ROTO, Lang.queryJS('landing.launch.errJavaRotoRepetido'), err, false, { pista })
        // El aviso le sugiere el .msi de Adoptium: durante un día vale un Java del sistema,
        // o el siguiente JUGAR volvería a bajar el nuestro en vez de usar el que instaló.
        ScJava.marcarPropioBloqueado(dirLauncher)
    }

    scOfrecerArreglarAntivirus({
        // La carpeta runtime entera: al reinstalar Java se borra y se recrea.
        carpeta: require('path').join(dataDir, 'runtime'),
        intro: Lang.queryJS('landing.launch.errJavaRotoRepetido') + '<br><br>' + Lang.queryJS('landing.launch.errJavaRotoManual'),
        codigo: SC_ERR.JAVA_ROTO,
        reparar: scRepararJava
    })
}

// Antivirus con pasos conocidos. La clave apunta a una cadena de idioma con la
// ruta de clics exacta de ese producto; sin esto el jugador recibe "añádelo a
// las excepciones" y no sabe por dónde empezar. `carpeta` es el nombre de su
// carpeta en Archivos de programa (ver scDetectarAntivirus).
const SC_ANTIVIRUS_CONOCIDOS = [
    { re: /avast/i,                 carpeta: /^avast software$/i,   nombre: 'Avast',        clave: 'avAvast' },
    { re: /\bavg\b/i,               carpeta: /^avg$/i,              nombre: 'AVG',          clave: 'avAvg' },
    { re: /kaspersky/i,             carpeta: /^kaspersky lab$/i,    nombre: 'Kaspersky',    clave: 'avKaspersky' },
    { re: /bitdefender/i,           carpeta: /^bitdefender$/i,      nombre: 'Bitdefender',  clave: 'avBitdefender' },
    { re: /norton/i,                carpeta: /^norton/i,            nombre: 'Norton',       clave: 'avNorton' },
    { re: /mcafee/i,                carpeta: /^mcafee$/i,           nombre: 'McAfee',       clave: 'avMcafee' },
    { re: /eset|nod32/i,            carpeta: /^eset$/i,             nombre: 'ESET',         clave: 'avEset' },
    { re: /malwarebytes/i,          carpeta: /^malwarebytes$/i,     nombre: 'Malwarebytes', clave: 'avMalwarebytes' },
    { re: /panda/i,                 carpeta: /^panda security$/i,   nombre: 'Panda',        clave: 'avPanda' }
]

// Último antivirus detectado. scInformeDiagnostico() es síncrona y la detección
// no, así que se cachea aquí para poder incluirlo en el informe de soporte.
let scAvCache = null

/**
 * Qué antivirus parece tener el equipo, mirando solo las carpetas de Archivos de programa.
 *
 * Hasta la 1.17.13 se preguntaba a Windows por PowerShell (el registro de antivirus de WMI): listar los
 * antivirus desde PowerShell es justo lo que hace un virus antes de atacar, y McAfee y otros
 * marcaban el instalador (Felix, 02-11). Leer dos carpetas no lanza ningún proceso.
 *
 * Es una pista, no una certeza: una carpeta puede quedar tras desinstalar (McAfee WebAdvisor
 * deja `McAfee` sin antivirus). Por eso el aviso dice «si usas X» y enseña los pasos de todos
 * los que encuentre. Sin ninguno de terceros, el que protege es Windows Defender.
 *
 * @returns {Promise<{nombre: string, claves: string[], esDefender: boolean}|null>}
 */
async function scDetectarAntivirus(){
    if(process.platform !== 'win32'){
        return null
    }
    const nodeFs = require('fs')
    const carpetas = []
    for(const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)']]){
        if(!base){
            continue
        }
        try {
            carpetas.push(...nodeFs.readdirSync(base))
        } catch(_e){
            // Sin permiso de lectura: se sigue con la otra.
        }
    }
    const encontrados = SC_ANTIVIRUS_CONOCIDOS.filter(a => carpetas.some(c => a.carpeta.test(c)))
    scAvCache = encontrados.length === 0
        ? { nombre: '', claves: [], esDefender: true }
        : { nombre: encontrados.map(a => a.nombre).join(', '), claves: encontrados.map(a => a.clave), esDefender: false }
    return scAvCache
}

/**
 * Abre la página de Seguridad de Windows donde están las exclusiones.
 *
 * Hasta la 1.17.13 el launcher añadía la exclusión él mismo (PowerShell elevado, oculto y con
 * el comando codificado). Funcionaba, pero es la firma clásica de un virus que se esconde de
 * Defender y los antivirus marcaban el instalador por eso (Felix, 02-11). Ahora la pone el
 * jugador: le abrimos la página y la ruta ya está en el portapapeles.
 */
async function scAbrirSeguridadWindows(){
    try {
        await shell.openExternal('windowsdefender://threatsettings')
    } catch(e){
        try {
            await shell.openExternal('windowsdefender://')
        } catch(e2){
            loggerLanding.warn('No se pudo abrir Seguridad de Windows', e2)
        }
    }
}

/**
 * Borra un módulo del almacén común para que el launcher lo vuelva a descargar.
 *
 * Se borra la carpeta de la VERSIÓN entera, no solo el fichero: helios-core
 * deriva la ruta del id maven y volverá a escribir ahí dentro.
 *
 * @param {string} rutaFichero Ruta del .jar que no se puede leer.
 * @returns {{ok: boolean, denegado: boolean}}
 */
async function scRepararModulo(rutaFichero){
    const nodeFs = require('fs')
    const nodePath = require('path')
    // Con un juego abierto el .jar está en uso: el borrado quedaría a medias.
    if(await ScJuegoAbierto.juegoPrevioAbiertoAsync() != null){
        loggerLanding.warn('No se repara el módulo: hay un juego abierto de una sesión anterior.')
        return { ok: false, denegado: false }
    }
    scInvalidarCacheValidacion('reparar módulo')
    try {
        // Lo borra el launcher: que el próximo JUGAR no lo cuente como antivirus. Antes del
        // borrado, para que uno a medias (el .jar sí, la carpeta no) tampoco cuente.
        ScBorrados.olvidarBajo(nodePath.dirname(rutaFichero))
        nodeFs.rmSync(nodePath.dirname(rutaFichero), { recursive: true, force: true })
        return { ok: true, denegado: false }
    } catch(e){
        loggerLanding.error('No se pudo reparar el módulo', e)
        // Si el antivirus está negando TODO acceso, el borrado también falla.
        // Merece un mensaje propio: "no se pudo reparar" a secas deja al
        // jugador sin saber que el problema es de permisos.
        const denegado = e && (e.code === 'EACCES' || e.code === 'EPERM' || e.code === 'EBUSY')
        return { ok: false, denegado: !!denegado }
    }
}

/**
 * Mejora un diálogo de fallo con lo que se pueda averiguar del antivirus.
 *
 * Se llama DESPUÉS de haber mostrado ya el diálogo básico, y lo reemplaza
 * cuando la detección termina. Así, si la consulta tarda o falla, el jugador ya
 * tiene delante un aviso útil en vez de una pantalla en blanco.
 *
 * @param {Object} opts
 * @param {string} opts.carpeta Carpeta a excluir y a enseñar.
 * @param {string} opts.intro Texto de cabecera (clave ya resuelta).
 * @param {string} opts.codigo Código SC que se muestra.
 * @param {function(): Promise<boolean>} opts.reparar Qué reparar cuando el jugador ya ha puesto la excepción.
 */
async function scOfrecerArreglarAntivirus(opts){
    const carpeta = opts.carpeta

    let av = null
    try {
        av = await scDetectarAntivirus()
    } catch(e){
        loggerLanding.warn('No se pudo detectar el antivirus', e)
    }

    const rutaSegura = sc$escapeHtml(carpeta)
    let cuerpo = opts.intro

    // Pasos de cada antivirus cuya carpeta se encontró y, SIEMPRE, los de Defender: la carpeta
    // puede ser de uno ya desinstalado (el PC de Felix tenía la de Bitdefender con solo Defender
    // activo) y los instalados desde la Microsoft Store no dejan carpeta.
    if(av != null && !av.esDefender){
        cuerpo += '<br><br>' + Lang.queryJS('landing.launch.avDetectado')
            .replace('{nombre}', `<b>${sc$escapeHtml(av.nombre)}</b>`)
        for(const clave of av.claves){
            cuerpo += '<br><br>' + Lang.queryJS('landing.launch.' + clave)
        }
    }
    if(process.platform === 'win32'){
        cuerpo += '<br><br>' + Lang.queryJS('landing.launch.avDefender')
    }

    cuerpo += `<br><br>${Lang.queryJS('landing.launch.avCarpeta')}<span class="sc-ruta">${rutaSegura}</span>`
    cuerpo += `<br><br><span class="sc-cod-error">${opts.codigo}</span>`
        + `<span class="sc-cod-ayuda">${Lang.queryJS('landing.launch.codigoAyuda')}</span>`

    const conDefender = process.platform === 'win32'
    setOverlayContent(
        Lang.queryJS('landing.launch.failureTitle'),
        cuerpo,
        Lang.queryJS(conDefender ? 'landing.launch.avAbrirDefender' : 'landing.launch.avCopiarRuta'),
        Lang.queryJS('landing.launch.okay')
    )

    setOverlayHandler(async () => {
        try {
            require('electron').clipboard.writeText(carpeta)
        } catch(e){
            loggerLanding.warn('No se pudo copiar la ruta', e)
        }
        // Sin esperar: la apertura no toca el aviso y un segundo clic no debe adelantarse al paso dos.
        if(conDefender){
            scAbrirSeguridadWindows()
        }

        // Segundo paso: la excepción no devuelve lo que ya esté en cuarentena, así que al
        // volver hay que reparar. Sin esto el jugador pone la excepción y sigue sin poder jugar.
        setOverlayContent(
            Lang.queryJS('landing.launch.failureTitle'),
            Lang.queryJS('landing.launch.avCuandoEste') + `<span class="sc-ruta">${rutaSegura}</span>`,
            Lang.queryJS('landing.launch.avYaPuesta'),
            Lang.queryJS('landing.launch.okay')
        )
        setOverlayHandler(async () => {
            setOverlayContent(
                Lang.queryJS('landing.launch.failureTitle'),
                Lang.queryJS('landing.launch.avReparando'),
                Lang.queryJS('landing.launch.okay')
            )
            // Mientras repara, ni otro clic lanza una segunda reparación ni se cierra el aviso: al
            // terminar pintaría su resultado encima de otro aviso abierto entretanto.
            setOverlayHandler(() => {})
            setDismissHandler(() => {})
            let reparado = false
            try {
                reparado = await opts.reparar()
            } catch(e){
                loggerLanding.warn('La reparación tras la excepción falló', e)
            }
            setOverlayContent(
                Lang.queryJS('landing.launch.failureTitle'),
                Lang.queryJS(reparado ? (opts.claveHecho || 'landing.launch.avHecho') : 'landing.launch.avNoHecho'),
                Lang.queryJS('landing.launch.okay')
            )
            setOverlayHandler(() => toggleOverlay(false))
            setDismissHandler(null)
        })
        setDismissHandler(() => toggleOverlay(false))
    })
    setDismissHandler(() => toggleOverlay(false))
    // Hay quien llama con el aviso ya cerrado (SC-15 «Revisar el antivirus», SC-19): sin
    // esto el diálogo se rellenaba detrás de la pantalla y el botón no hacía nada visible.
    toggleOverlay(true, true)
}

/**
 * Al pulsar JUGAR: ¿se ha llevado algo el antivirus desde la última partida? (SC-19, 1.17.9)
 *
 * Felix (27-10): a mucha gente el antivirus le borra archivos del juego. El launcher ya
 * los vuelve a bajar solo, pero el jugador no sabía por qué ni cómo evitar que se repita,
 * y nosotros no lo veíamos. Ahora se le dice qué ha pasado y se le ofrece la excepción
 * (con Defender, hecha por él), y cuenta en los avisos anónimos: cuántos archivos (`n`),
 * si fue Java, mods o ambos (`t`) y qué antivirus (`q`, clase fija).
 *
 * No bloquea: «Jugar ya» sigue con el arranque y la descarga normal lo repone todo.
 *
 * @returns {Promise<boolean>} true si se ha enseñado el aviso (el arranque espera al jugador).
 */
async function scAvisarArchivosBorrados(){
    let serv
    try {
        serv = (await DistroAPI.getDistribution()).getServerById(ConfigManager.getSelectedServer())
    } catch(e){
        return false
    }
    if(serv == null){
        return false
    }
    const faltan = ScBorrados.comprobar(serv, ConfigManager.getJavaExecutable(serv.rawServer.id))
    const total = faltan.mods.length + (faltan.java ? 1 : 0)
    if(total === 0){
        return false
    }
    // Se avisa una vez por borrado: la próxima partida buena renueva la huella.
    ScBorrados.olvidar(serv, faltan)
    loggerLanding.warn(`Desde la última partida han desaparecido ${faltan.mods.length} mods`
        + (faltan.java ? ' y Java' : '') + ': ' + faltan.mods.slice(0, 5).map(r => require('path').basename(r)).join(', '))

    let av = null
    try {
        av = await scDetectarAntivirus()
    } catch(e){
        // Sin antivirus detectado el aviso sigue valiendo.
    }
    const tipo = faltan.java && faltan.mods.length > 0 ? 'ambos' : (faltan.java ? 'java' : 'mods')
    scEnviarAvisoError(SC_ERR.BORRADOS, null, { n: String(Math.min(total, 99)), t: tipo, q: scAntivirusId(av) })

    // La exclusión más estrecha que cubre lo borrado.
    const carpeta = tipo === 'java'
        ? require('path').join(ConfigManager.getDataDirectory(), 'runtime')
        : (tipo === 'mods' ? ConfigManager.getCommonDirectory() : ConfigManager.getDataDirectory())
    // Sin nombre: la detección por carpetas es solo una pista (puede ser un antivirus ya
    // desinstalado) y culpar al que no es despista más que ayuda.
    const nombreAv = Lang.queryJS('landing.launch.borradosTuAntivirus')
    const uno = faltan.mods.length === 1
    const que = Lang.queryJS(tipo === 'java' ? 'landing.launch.borradosJava'
        : (tipo === 'mods' ? 'landing.launch.borradosMods' : 'landing.launch.borradosAmbos'))
        .replace('{verbo}', Lang.queryJS(uno ? 'landing.launch.borradosVerboUno' : 'landing.launch.borradosVerboVarios'))
        .replace('{archivos}', Lang.queryJS(uno ? 'landing.launch.borradosUno' : 'landing.launch.borradosVarios').replace('{n}', String(faltan.mods.length)))
    const cuerpo = Lang.queryJS('landing.launch.errBorrados').replace('{antivirus}', nombreAv).replace('{que}', que)
        + `<br><br><span class="sc-cod-error">${SC_ERR.BORRADOS}</span>`
        + `<span class="sc-cod-ayuda">${Lang.queryJS('landing.launch.codigoAyuda')}</span>`

    setOverlayContent(
        Lang.queryJS('landing.launch.borradosTitulo'),
        cuerpo,
        Lang.queryJS('landing.launch.borradosEvitar'),
        Lang.queryJS('landing.launch.borradosJugar')
    )
    setOverlayHandler(() => {
        scOfrecerArreglarAntivirus({
            carpeta,
            intro: Lang.queryJS('landing.launch.avIntroBorrados'),
            codigo: SC_ERR.BORRADOS,
            claveHecho: 'landing.launch.avHechoBorrados',
            // Lo que falte lo vuelve a bajar el propio JUGAR: no hay nada más que reparar.
            reparar: async () => true
        })
    })
    setDismissHandler(() => {
        toggleOverlay(false)
        // Jugar ya: mismo botón JUGAR; la huella ya no tiene lo borrado, así que no vuelve a parar.
        document.getElementById('launch_button').click()
    })
    toggleOverlay(true, true)
    return true
}

/**
 * El juego no ha podido abrir un archivo del pack (SC-15).
 *
 * ESCALERA DE ACCIONES, y el orden importa mucho:
 *
 *   1º Reintentar          — sin permisos, sin UAC, sin tocar el antivirus.
 *   2º Reparar y reintentar — borra el archivo y lo vuelve a descargar.
 *   3º Antivirus            — solo aquí, y solo si lo anterior no bastó.
 *
 * El motivo de no empezar por el antivirus: la causa más probable es que el
 * antivirus estuviera ESCANEANDO el archivo justo cuando el juego intentó
 * abrirlo (bloqueo momentáneo, típico del primer arranque tras instalar). Eso
 * se arregla reintentando, y pedirle permisos de administrador a alguien cuyo
 * problema se resolvía solo es el peor error posible aquí: le enseñas a bajar
 * defensas para nada.
 *
 * El mensaje es FACTUAL, no causal: el mismo error de Windows lo produce el
 * antivirus, un borrado a medias o unos permisos rotos. Solo se nombra al
 * antivirus cuando de verdad se ha detectado uno Y ya han fallado los pasos
 * anteriores.
 *
 * @param {string|null} rutaMod Ruta del archivo que no se pudo abrir.
 * @param {string} txt Salida completa, para el informe.
 */
function scDialogoModIlegible(rutaMod, txt){
    const nodeFs = require('fs')
    const nodePath = require('path')

    const intentos = rutaMod != null ? (scIntentosPorFichero.get(rutaMod) || 0) : 0

    // Sondas: SOLO sirven para descartar, nunca para confirmar. Bajo la
    // hipótesis principal, Electron abre el archivo sin problema mientras
    // javaw.exe no puede — así que un "todo correcto" aquí no significa nada y
    // no debe condicionar el diálogo.
    let detalle = ''
    let arreglable = false
    if(rutaMod != null){
        try {
            const st = nodeFs.lstatSync(rutaMod)
            if(st.isDirectory()){
                // Es una carpeta donde debería haber un .jar: el launcher lo
                // arregla solo, sin permisos de nada.
                detalle = Lang.queryJS('landing.launch.modEsCarpeta')
                arreglable = true
            } else if(st.size === 0){
                detalle = Lang.queryJS('landing.launch.modVacio')
                arreglable = true
            }
        } catch(e){
            if(e && e.code === 'ENOENT'){
                detalle = Lang.queryJS('landing.launch.modNoEsta')
                arreglable = true
            }
        }
    }

    const nombre = rutaMod != null ? nodePath.basename(rutaMod) : '?'
    let cuerpo = Lang.queryJS('landing.launch.errModIlegible')
        .replace('{archivo}', `<b>${sc$escapeHtml(nombre)}</b>`)
    if(detalle){
        cuerpo += '<br><br>' + detalle
    }
    if(rutaMod != null){
        cuerpo += `<span class="sc-ruta">${sc$escapeHtml(rutaMod)}</span>`
    }

    // Qué se ofrece depende de en qué escalón estemos.
    let clave, accion
    if(arreglable || intentos >= 1){
        clave = 'modRepararReintentar'
        accion = 'reparar'
    } else {
        clave = 'modReintentar'
        accion = 'reintentar'
    }
    if(intentos >= 2){
        clave = 'modAntivirus'
        accion = 'antivirus'
    }

    cuerpo += `<br><br><span class="sc-cod-error">${SC_ERR.MOD_ILEGIBLE}</span>`
        + `<span class="sc-cod-ayuda">${Lang.queryJS('landing.launch.codigoAyuda')}</span>`

    const informe = scInformeDiagnostico(SC_ERR.MOD_ILEGIBLE, new Error(`${rutaMod || 'ruta desconocida'}\n\n${txt.slice(-3000)}`))
    scGuardarInforme(SC_ERR.MOD_ILEGIBLE, informe)
    loggerLanding.error(`[${SC_ERR.MOD_ILEGIBLE}] no se puede abrir ${rutaMod}`)

    setOverlayContent(
        Lang.queryJS('landing.launch.failureTitle'),
        cuerpo,
        Lang.queryJS('landing.launch.' + clave),
        Lang.queryJS('landing.launch.okay')
    )
    setOverlayHandler(async () => {
        if(rutaMod != null){
            scIntentosPorFichero.set(rutaMod, intentos + 1)
        }

        if(accion === 'antivirus'){
            toggleOverlay(false)
            // Se excluye la carpeta de mods, NO el directorio de datos entero:
            // cuanto más estrecha sea la exclusión, menos superficie se abre.
            scOfrecerArreglarAntivirus({
                carpeta: nodePath.join(ConfigManager.getCommonDirectory(), 'mods'),
                intro: Lang.queryJS('landing.launch.avIntroMod'),
                codigo: SC_ERR.MOD_ILEGIBLE,
                reparar: async () => rutaMod != null ? (await scRepararModulo(rutaMod)).ok : false
            })
            return
        }

        if(accion === 'reparar' && rutaMod != null){
            const r = await scRepararModulo(rutaMod)
            if(!r.ok){
                setOverlayContent(
                    Lang.queryJS('landing.launch.failureTitle'),
                    Lang.queryJS(r.denegado ? 'landing.launch.modNoBorrable' : 'landing.launch.modNoReparado'),
                    Lang.queryJS('landing.launch.okay')
                )
                setOverlayHandler(() => toggleOverlay(false))
                setDismissHandler(null)
                return
            }
        }

        toggleOverlay(false)
        dlAsync()
    })
    setDismissHandler(() => toggleOverlay(false))
    toggleOverlay(true, true)
    toggleLaunchArea(false)
}

/**
 * El juego se cerró con error antes de llegar a conectar. Traduce la salida a
 * una causa concreta en vez de dejar al jugador sin información.
 *
 * @param {number} code Código de salida del proceso.
 * @param {string} salida Salida de error acumulada del juego.
 */
/**
 * Ofrece pasar al perfil más ligero (PRO → LITE → SUPER LITE) cuando el juego se quedó sin memoria.
 * Sin `seguro`, primero mira el latest.log de la instancia: así se detecta también el cierre a mitad
 * de partida y el caso en que Minecraft quita el pack porque no le cabe (sigue sin pack y Cobblemon
 * se cae al ver el primer Pokémon, 16-10), que no llegan como error de arranque.
 *
 * @param {boolean} seguro true si ya se sabe que fue por memoria (salida del proceso).
 * @param {string} [jugado] Perfil con el que se lanzó (el seleccionado puede haber cambiado durante la partida).
 * @param {number} [desde] Inicio de esa partida: un latest.log anterior no cuenta.
 * @returns {boolean} true si se ha mostrado (o se mostrará) la oferta.
 */
function scOfrecerPerfilMasLigero(seguro = false, jugado = null, desde = 0){
    const sel = jugado || ConfigManager.getSelectedServer()
    const distro = DistroAPI.distribution
    if(!sel || distro == null){
        return false
    }
    if(!seguro && !ScRendimiento.cierrePorMemoria(require('path').join(ConfigManager.getInstanceDirectory(), sel), desde)){
        return false
    }
    const sig = ScRendimiento.perfilMasLigero(sel, distro.servers)
    const servSig = sig != null ? distro.getServerById(sig) : null
    if(servSig == null){
        return false
    }
    // No pisar otro diálogo (selector de perfil, cuentas...): se ofrece cuando se cierre.
    const mostrar = (intentos = 0) => {
        if(isOverlayVisible()){
            if(intentos < 90){
                setTimeout(() => mostrar(intentos + 1), 2000)
            }
            return
        }
        scMostrarOfertaPerfil(servSig)
    }
    mostrar()
    return true
}

/**
 * Pregunta única «¿Abrimos SC Launcher al encender el PC?» (1.17.4). Nunca se activa sin un
 * «sí» del jugador: a los que ya tenían el launcher no se les cambia nada al actualizar.
 * Espera a que no haya otro diálogo abierto (selector de perfil, actualización, cuentas...).
 */
function scPreguntarAbrirConWindows(intentos = 0){
    if(process.platform !== 'win32' || ConfigManager.getAbrirConWindowsPreguntado()){
        return
    }
    if(isOverlayVisible() || getCurrentView() !== VIEWS.landing){
        if(intentos < 90){
            setTimeout(() => scPreguntarAbrirConWindows(intentos + 1), 2000)
        }
        return
    }
    const responder = (si) => {
        ConfigManager.setAbrirConWindows(si)
        ConfigManager.setAbrirConWindowsPreguntado(true)
        ConfigManager.save()
        ipcRenderer.invoke('sc-abrir-con-windows', si).catch(() => {})
        toggleOverlay(false)
    }
    setOverlayContent(
        Lang.queryJS('landing.sc2.abrirWindowsTitulo'),
        Lang.queryJS('landing.sc2.abrirWindowsTexto'),
        Lang.queryJS('landing.sc2.abrirWindowsSi'),
        Lang.queryJS('landing.sc2.abrirWindowsNo')
    )
    scTipoAviso('info')
    setOverlayHandler(() => responder(true))
    setDismissHandler(() => responder(false))
    toggleOverlay(true, true)
}

function scMostrarOfertaPerfil(servSig){
    // Rediseño v5: el perfil propuesto va en su propia tarjeta entre la explicación y la pregunta.
    const tarjeta = `<span class="scAvisoPerfil">
        <img src="${sc$escapeHtml(servSig.rawServer.icon || './assets/images/SealCircle.png')}" alt="">
        <span><small>${Lang.queryJS('landing.sc2.memRecomendado')}</small>
        <b>${sc$escapeHtml(servSig.rawServer.name)}</b>
        <em>${sc$escapeHtml(servSig.rawServer.description || '')}</em></span></span>`
    setOverlayContent(
        Lang.queryJS('landing.sc2.memTitulo'),
        Lang.queryJS('landing.sc2.memTexto') + tarjeta + Lang.queryJS('landing.sc2.memPregunta'),
        Lang.queryJS('landing.sc2.memCambiar'),
        Lang.queryJS('landing.sc2.memNo')
    )
    scTipoAviso('atencion')
    setOverlayHandler(() => {
        updateSelectedServer(servSig)
        toggleOverlay(false)
    })
    setDismissHandler(() => toggleOverlay(false))
    toggleOverlay(true, true)
    return true
}

/**
 * Texto del error para el informe: el principio del crash report de Minecraft (Description y
 * la excepción, que es lo que dice qué falló) más el final de todo. Con solo el final se perdía
 * justo la causa: un SC-12 de Mac (03-11) llegó con la lista de mods y sin la excepción.
 */
function scRecorteInforme(txt){
    const marca = '--- INFORME DE FALLO DE MINECRAFT ---'
    const i = txt.indexOf(marca)
    if(i < 0){
        return txt.slice(-4000)
    }
    const cabeza = txt.slice(i, i + 3000)
    const resto = txt.slice(i + 3000)
    return resto.length === 0 ? txt.slice(Math.max(0, i - 1000)) : cabeza + '\n[…]\n' + txt.slice(-1500)
}

function scAnalizarCierreDelJuego(code, salida, desde = Date.now() - 300000){
    // El informe de fallo de Minecraft suele contener la causa real cuando el
    // problema es de gráficos, porque ahí no llega nada por la salida de error.
    // Solo un informe escrito en ESTE intento (segunda ronda de Codex: uno anterior de NVIDIA
    // convertía un OutOfMemoryError de ahora en SC-12).
    const crash = scCrashReportDe(ConfigManager.getSelectedServer(), desde)
    // Un cierre nativo no deja crash report, pero la JVM sí escribe el marco donde murió:
    // con él los patrones de gráficos de abajo reconocen nvoglv64.dll, atio6axx.dll...
    const hsErr = scHsErrDe(ConfigManager.getSelectedServer(), desde)
    const txt = (salida || '') + (crash ? '\n\n--- INFORME DE FALLO DE MINECRAFT ---\n' + crash : '')
        + (hsErr.linea ? '\n\n--- FALLO FATAL DE JAVA ---\nProblematic frame: ' + hsErr.linea : '')

    // Sodium comprueba el driver ANTES de arrancar y se niega a seguir con los
    // que sabe que cuelgan o corrompen el juego. Va antes que el bloque genérico
    // de gráficos a propósito: aquí la solución no es "actualiza los drivers",
    // sino UNA versión concreta que además Windows Update no entrega — hay que
    // bajarla a mano del fabricante. Decirle a este jugador que actualice por
    // Windows Update es mandarlo a un callejón sin salida.
    const driverSodium = /The game failed to start because the currently installed (Intel|NVIDIA) Graphics Driver is not compatible/i.exec(txt)
    if(driverSodium != null){
        const esIntel = driverSodium[1].toUpperCase() === 'INTEL'
        const instalada = (/Installed version:\s*([0-9][0-9.]*)/i.exec(txt) || [])[1] || '?'
        const requerida = (/Required version:\s*([0-9][0-9.]*)/i.exec(txt) || [])[1] || '?'
        const mensaje = Lang.queryJS(esIntel ? 'landing.launch.errDriverIntel' : 'landing.launch.errDriverNvidia')
            .replace('{instalada}', instalada)
            .replace('{requerida}', requerida)
        scFalloArranque(SC_ERR.DRIVER_SODIUM, mensaje, new Error(scRecorteInforme(txt)))
        return
    }

    // Falta una librería nativa (casi siempre lwjgl.dll) al arrancar. Desde la 1.16.13
    // el launcher las escribe antes de abrir Java, así que lo que queda es que el
    // antivirus o un limpiador la borre o la bloquee en la carpeta temporal. Va antes
    // que gráficos: la traza pasa por clases de Sodium y no es un problema del driver.
    if(/UnsatisfiedLinkError/.test(txt) && /Failed to locate library: (lwjgl|glfw|jemalloc|openal)[^\s]*\.dll|no lwjgl in java\.library\.path/i.test(txt)){
        scFalloArranque(SC_ERR.NATIVAS, Lang.queryJS('landing.launch.errNativas'), new Error(scRecorteInforme(txt)), true)
        return
    }

    // Fabric no ha podido ABRIR un archivo del pack. Nada que ver con la RAM ni
    // con la JVM: el juego arrancó, es un .jar concreto el que no se deja leer.
    //
    // ⚠ Se ancla en las cadenas de FABRIC, nunca en "Access is denied": ese texto
    // lo escribe Windows en el IDIOMA DEL SISTEMA (en español, "Acceso
    // denegado"), así que un patrón sobre él fallaría en silencio para la mayor
    // parte de nuestros jugadores. Las clases de excepción de Java sí son
    // invariantes.
    //
    // Va ANTES del bloque de gráficos porque scUltimoCrashReport() concatena
    // cualquier informe de los últimos 5 minutos: si el jugador venía de un
    // cierre gráfico, esto saldría como SC-12 siendo otra cosa.
    const modIlegible = /ModResolutionException|Mod discovery failed/i.test(txt)
        && /FileNotFoundException|AccessDeniedException|NoSuchFileException|ZipException|ZipError/i.test(txt)
    // Si el fichero ilegible cae dentro de la instalación de Java, el remedio es
    // el de SC-10 (reinstalarla), no el de aquí. Se marca explícitamente en vez
    // de dejar que caiga al bloque de abajo: el patrón de SC-10 mira la línea
    // del FileNotFoundException, y si Fabric no repitiera ahí la ruta el caso se
    // perdería hasta el SC-06 genérico.
    let forzarJavaRoto = false
    if(modIlegible){
        const rutaMod = (/Error analyzing \[([^\]]+)\]/.exec(txt) || [])[1] || null
        if(rutaMod != null && /[\\/]runtime[\\/]|jdk-/i.test(rutaMod)){
            forzarJavaRoto = true
        } else {
            scDialogoModIlegible(rutaMod, txt)
            return
        }
    }

    // Tarjeta gráfica o drivers. Minecraft 1.21 necesita OpenGL 3.2 y Sodium 4.3;
    // con drivers viejos, ausentes o los genéricos de Windows, el juego ni
    // siquiera llega a crear la ventana.
    const PATRONES_GRAFICOS = [
        // Fallos al crear la ventana o el contexto (cualquier fabricante)
        /GLFW error|GLFWErrorCallback|glfwInit|Failed to (create|initialize) (the )?(window|GLFW|OpenGL)/i,
        /Pixel format not accelerated|Couldn't set pixel format|No OpenGL context|OpenGL context could not be created/i,
        /WGL: Driver does not support|GLX[^\n]{0,40}(not|failed)|does not support OpenGL/i,
        /OpenGL[^\n]{0,60}(is required|not supported|too old)|Requires OpenGL|OpenGL 3\.2|OpenGL 4\.3/i,
        // Sin driver real: Windows cae al renderizador genérico por software
        /GDI Generic|Microsoft Basic Display|llvmpipe|swiftshader|software renderer/i,
        // NVIDIA: OpenGL, Direct3D, CUDA y capa de compatibilidad
        /nvoglv(32|64)|nvoglshim|nvd3dum|nvwgf2um|nvapi(64)?|nvcuda|NVIDIA[^\n]{0,60}(crash|error|fail)/i,
        // AMD / ATI: OpenGL, Vulkan y capas Direct3D de todas las generaciones
        /atio(gl|6a)[0-9a-z]*\.dll|aticfx[0-9]*|atiumd[0-9a-z]*|amdvlk(64)?|amdocl[0-9a-z]*|amdxc[0-9]*|Radeon[^\n]{0,60}(crash|error|fail)/i,
        // Intel: ICD de OpenGL por generación (ig4/ig7/ig9/ig11/igxelp...) y Arc/Xe
        /ig[0-9]{1,2}icd(32|64)?|igxelpicd|igdumd[0-9a-z]*|igd10iumd[0-9a-z]*|igdrcl[0-9a-z]*|igvk(64)?|Intel[^\n]{0,60}(HD|UHD|Iris|Arc)[^\n]{0,60}(crash|error|fail)/i,
        // Caída del proceso dentro de una biblioteca gráfica
        /EXCEPTION_ACCESS_VIOLATION[\s\S]{0,600}(opengl32|vulkan-1|d3d(9|11|12)|dxgi|nvogl|atio|ig[0-9]{1,2}icd|amdvlk)/i,
        // El propio Sodium/Iris avisando de hardware o driver insuficiente
        /(sodium|iris)[^\n]{0,140}(OpenGL|driver|unsupported|no compatible|not supported|incompatible)/i
    ]
    const graficos = PATRONES_GRAFICOS.some(p => p.test(txt))

    if(graficos){
        // Mac: los drivers vienen con macOS y las webs de NVIDIA/AMD/Intel solo dan los de
        // Windows (un iMac 2013 con GTX 775M recibió el botón de NVIDIA, 03-11).
        if(process.platform === 'darwin'){
            scFalloArranque(SC_ERR.GRAFICOS, Lang.queryJS('landing.launch.errGraficosMac'), new Error(scRecorteInforme(txt)))
            return
        }
        // Si se puede identificar el fabricante, se le da su enlace concreto
        // en vez de la lista de los tres.
        let marca = ''
        if(/nvidia|geforce|nvogl|nvd3d|nvwgf|nvapi|quadro/i.test(txt)){
            marca = Lang.queryJS('landing.launch.errGraficosNvidia')
        } else if(/\bamd\b|radeon|\bati\b|atio|amdvlk|aticfx|amdocl/i.test(txt)){
            marca = Lang.queryJS('landing.launch.errGraficosAmd')
        } else if(/intel|ig[0-9]{1,2}icd|igdumd|igdrcl|igxelp|iris xe|\barc\b/i.test(txt)){
            marca = Lang.queryJS('landing.launch.errGraficosIntel')
        }
        // Con la marca reconocida solo va SU botón: la lista de las tres webs liaba a
        // los jugadores pequeños, que no sabían cuál era la suya ni copiar la dirección.
        const mensaje = marca
            ? Lang.queryJS('landing.launch.errGraficosCorto') + '<br><br>' + marca
            : Lang.queryJS('landing.launch.errGraficos')
        scFalloArranque(SC_ERR.GRAFICOS, mensaje, new Error(scRecorteInforme(txt)))
        return
    }

    // Memoria ANTES que Java roto (1.17.11): «Could not reserve enough space» sale
    // debajo de la misma línea «Error occurred during initialization of VM» que un
    // Java roto, y se clasificaba como SC-10. Reinstalar Java no lo arregla nunca.
    if(/OutOfMemoryError|Could not reserve enough space|Failed to allocate/i.test(txt) || ScJava.esFalloDeMemoriaAlArrancar(txt)){
        // Con un perfil más ligero disponible, la solución es cambiar de perfil, no tocar la RAM a mano.
        if(scOfrecerPerfilMasLigero(true)){
            return
        }
        // Si Java no pudo ni reservar la memoria pedida, subirla es justo lo contrario de lo que hace falta.
        const reserva = ScJava.esFalloDeMemoriaAlArrancar(txt) && !/OutOfMemoryError/.test(txt)
        scFalloArranque(SC_ERR.MEMORIA, Lang.queryJS(reserva ? 'landing.launch.errMemoriaReserva' : 'landing.launch.errMemoria'),
            new Error(scRecorteInforme(txt)), false, { pista: { x: reserva ? 'reserva' : 'agotada' } })
        return
    }

    // Java incompleto: falta algún archivo del propio JDK (tzdb.dat y compañía).
    // Suele ser el antivirus poniendo ficheros en cuarentena o una extracción
    // interrumpida. Los patrones viven en scjava.js, con pruebas.
    const motivoJava = forzarJavaRoto ? 'modruntime' : ScJava.motivoJavaRoto(txt)
    if(motivoJava != null){
        scJavaRoto(motivoJava, new Error(scRecorteInforme(txt))).catch(e => {
            loggerLanding.error('Fallo al reparar Java', e)
            scFalloArranque(SC_ERR.JAVA_ROTO, Lang.queryJS('landing.launch.errJavaRoto'), e)
        })
        return
    }

    // Algo no casa (método, clase o mixin) y el jugador tiene mods propios: lo más probable es uno de ellos.
    const propios = scModsPropios(ConfigManager.getSelectedServer())
    if(propios.length > 0 && SC_RE_NO_CASA.test(txt)){
        scDialogoModsPropios(propios, new Error(`Código de salida ${code}\n\n${scRecorteInforme(txt)}`))
        return
    }

    // Murió de golpe sin dejar nada que reconocer: casi siempre driver o superposición.
    if(SC_CODIGOS_NATIVOS.has(code)){
        const marca = scMarcaGraficos(hsErr.dll || '')
        scFalloArranque(SC_ERR.GRAFICOS, Lang.queryJS('landing.launch.errCierreNativo') + (marca ? '<br><br>' + marca : ''),
            new Error(`Código de salida ${code}\n\n${scRecorteInforme(txt)}`))
        return
    }

    scFalloArranque(SC_ERR.JVM, Lang.queryJS('landing.launch.errJvm'), new Error(`Código de salida ${code}\n\n${scRecorteInforme(txt)}`))
}

/**
 * Convierte a texto CUALQUIER cosa que llegue como error.
 *
 * ⚠ No todo lo que rechaza es un Error. FullRepair corre en un proceso hijo y su
 * transmisor hace `reject(message)` con el mensaje IPC crudo
 * (AssetGaurdTransmitter.js), que es un objeto plano sin `stack` ni `message`:
 * el informe salía con "[object Object]" y perdíamos EXACTAMENTE el dato que
 * hacía falta — la URL que falló y su código HTTP. Eso dejó ciego el
 * diagnóstico de una tanda de SC-04.
 *
 * @param {*} err
 * @returns {string}
 */
function scErrorLegible(err){
    if(err == null){
        return '(sin detalle)'
    }
    if(err.stack){
        return err.stack
    }
    if(err instanceof Error && err.message){
        return err.message
    }
    if(typeof err === 'object'){
        try {
            // Los Error anidados tampoco sobreviven a JSON.stringify por sí
            // solos: hay que sacarles las propiedades a mano.
            return JSON.stringify(err, (_k, v) => {
                if(v instanceof Error){
                    return { name: v.name, message: v.message, code: v.code, stack: v.stack }
                }
                return v
            }, 2)
        } catch(_e){
            return Object.prototype.toString.call(err)
        }
    }
    return String(err)
}

// ---------------------------------------------------------------------------
// Ruta directa · escape al bloqueo de Cloudflare en España
// ---------------------------------------------------------------------------

// ¿Vamos ahora por la ruta directa? Mientras funcione se mantiene: dlAsync la
// vuelve a aplicar después de cada refresco de la distribución. Si es ella la
// que falla y la normal ya responde, scDesactivarRutaDirecta lo devuelve todo.
let scRutaDirectaActiva = false
// Por qué ruta fue el último intento de descarga, para el informe: cuando se
// escribe, la ruta puede haber cambiado ya por culpa de ese mismo fallo.
let scRutaUltimoIntento = 'normal'
// Plazo de cada comprobación de red del escape (sonda y lectura de certificado).
// Corto a propósito: el jugador ya viene de un fallo y está esperando.
const SC_PLAZO_SONDA = 8000

/**
 * Prueba la ruta directa CON validación completa de TLS y dice por qué falla.
 *
 * Es la única comprobación que decide si se cambia de ruta, y por eso no se
 * relaja nunca: si alguien intercepta también este host, la validación falla y
 * no se toca nada. El plazo es corto a propósito: si el jugador ya viene de un
 * fallo de red, no vamos a tenerlo otro minuto esperando.
 *
 * Sirve para los dos hosts: por defecto la directa, y la normal para confirmar
 * que ha vuelto antes de soltar la directa.
 *
 * @param {string} host
 * @returns {Promise<{ok: boolean, error: string|null}>}
 */
function scSondearRutaDirecta(host = distroManager.SC_HOST_DIRECTO){
    return new Promise(resolve => {
        let hecho = false
        let guarda = null
        const fin = (ok, error = null) => {
            if(!hecho){ hecho = true; clearTimeout(guarda); resolve({ ok, error }) }
        }
        try {
            const req = require('https').request({
                method: 'HEAD',
                hostname: host,
                path: '/launcher/distribution.json',
                timeout: SC_PLAZO_SONDA
            }, res => {
                fin(res.statusCode === 200, res.statusCode === 200 ? null : 'HTTP_' + res.statusCode)
                res.resume()
            })
            req.on('timeout', () => { req.destroy(); fin(false, 'ETIMEDOUT') })
            req.on('error', e => fin(false, (e && (e.code || e.message)) || 'ERROR'))
            // El timeout del socket es de inactividad: si el apretón TLS se queda
            // colgado, el aviso de la petición llega tras DOS plazos y el jugador
            // pasaba 16 s mirando "Buscando otra ruta". Este corte es el plazo real.
            guarda = setTimeout(() => { req.destroy(); fin(false, 'ETIMEDOUT') }, SC_PLAZO_SONDA)
            req.end()
        } catch(e){
            fin(false, (e && e.message) || 'ERROR')
        }
    })
}

/**
 * ¿Responde el host directo? Sí o no, sobre scSondearRutaDirecta().
 *
 * @returns {Promise<boolean>}
 */
function scProbarRutaDirecta(){
    return scSondearRutaDirecta().then(r => r.ok)
}

/**
 * ¿Responde ya la ruta normal (Cloudflare), con TLS validado?
 *
 * @returns {Promise<boolean>}
 */
function scProbarRutaNormal(){
    return scSondearRutaDirecta(distroManager.SC_HOST_PRINCIPAL).then(r => r.ok)
}

// Errores de certificado de Node. CERT_NOT_YET_VALID y UNABLE_TO_GET_ISSUER_CERT
// no estaban en la lista original y caían al mensaje genérico.
const SC_RE_TLS = /SELF_SIGNED_CERT|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER_CERT|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|ERR_TLS|CERT_UNTRUSTED|CERT_SIGNATURE_FAILURE/i
const SC_RE_TLS_FECHA = /CERT_HAS_EXPIRED|CERT_NOT_YET_VALID/i
// Errores de CADENA: firma una autoridad que Node no conoce, que es lo que deja un
// antivirus o un proxy al re-firmar. Un nombre que no coincide (ALTNAME) con una
// autoridad pública es otra cosa: un portal cautivo o una página de bloqueo con
// certificado real.
const SC_RE_TLS_CADENA = /SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_UNTRUSTED|CERT_SIGNATURE_FAILURE/i
// ERR_SSL_WRONG_VERSION_NUMBER, ERR_SSL_PACKET_LENGTH_TOO_LONG y EPROTO son un HTTP
// normal contestando en el puerto 443: un portal cautivo (wifi de hotel o de tren
// antes de identificarse) o una página de bloqueo sin TLS. No es un certificado:
// es que no llegamos, y caía al mensaje de "comprueba el disco".
// "timed out": helios-core convierte el TimeoutError de got en "Request timed out
// (5006ms)." SIN el código ETIMEDOUT. Es justo lo que deja Movistar al tirar los
// paquetes en un partido, y sin esto la ruta directa no se probaba nunca (18/10/2026,
// "cambios automaticos 0/2" en el informe de soporte).
const SC_RE_RED = /ETIMEDOUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_SSL_WRONG_VERSION_NUMBER|ERR_SSL_PACKET_LENGTH_TOO_LONG|EPROTO|timed out/i

// Programas que abren el HTTPS del equipo firmándolo con su propia autoridad. Se
// reconocen por una palabra del nombre del emisor y no por el nombre exacto,
// porque el nombre cambia entre versiones del producto.
const SC_INTERCEPTORES = [
    { re: /avast/i,               nombre: 'Avast' },
    { re: /\bavg\b/i,             nombre: 'AVG' },
    { re: /kaspersky/i,           nombre: 'Kaspersky' },
    { re: /\beset\b/i,            nombre: 'ESET' },
    { re: /bitdefender/i,         nombre: 'Bitdefender' },
    { re: /norton|symantec/i,     nombre: 'Norton' },
    { re: /mcafee/i,              nombre: 'McAfee' },
    { re: /sophos/i,              nombre: 'Sophos' },
    { re: /adguard/i,             nombre: 'AdGuard' },
    { re: /fortinet|fortigate/i,  nombre: 'Fortinet' },
    { re: /zscaler/i,             nombre: 'Zscaler' },
    { re: /netfilter/i,           nombre: 'NetFilter' }
]

// Último diagnóstico de TLS, para el informe de soporte (que es síncrono).
let scTlsCache = null
// Cambios automáticos a la ruta directa en esta sesión. Con tope, para que un
// fallo que no se arregla cambiando de ruta no se convierta en un bucle de
// reintentos.
let scCambiosRutaDirecta = 0
const SC_MAX_CAMBIOS_RUTA = 2

/**
 * Lee el certificado que presenta un host SIN fiarse de él.
 *
 * ⚠ Solo sirve para DIAGNOSTICAR. Se hace el apretón de manos TLS, se leen el
 * emisor y el código de error, y se cierra. No se envía ninguna petición ni se
 * usa ni un byte de esa conexión para descargar nada: todo lo que se descarga va
 * por conexiones con validación normal.
 *
 * Probado contra badssl.com: devuelve DEPTH_ZERO_SELF_SIGNED_CERT,
 * SELF_SIGNED_CERT_IN_CHAIN, ERR_TLS_CERT_ALTNAME_INVALID y CERT_HAS_EXPIRED en
 * sus cuatro casos, con el emisor de cada uno.
 *
 * @param {string} host
 * @returns {Promise<{error: string|null, emisor: string|null, autofirmado: boolean, fallo: string|null}>}
 */
function scLeerCertificado(host){
    return new Promise(resolve => {
        let hecho = false
        let guarda = null
        const fin = r => { if(!hecho){ hecho = true; clearTimeout(guarda); resolve(r) } }
        const sinCert = fallo => ({ error: null, emisor: null, autofirmado: false, fallo })
        try {
            const s = require('tls').connect({
                host, port: 443, servername: host, rejectUnauthorized: false, timeout: SC_PLAZO_SONDA
            }, () => {
                const c = s.getPeerCertificate() || {}
                const emisor = (c.issuer && (c.issuer.CN || c.issuer.O)) || null
                const autofirmado = !!(c.issuer && c.subject
                    && JSON.stringify(c.issuer) === JSON.stringify(c.subject))
                fin({
                    error: s.authorized ? null : String(s.authorizationError || 'NO_AUTORIZADO'),
                    emisor, autofirmado, fallo: null
                })
                s.end()
            })
            s.on('timeout', () => { s.destroy(); fin(sinCert('ETIMEDOUT')) })
            s.on('error', e => fin(sinCert((e && (e.code || e.message)) || 'ERROR')))
            // Mismo corte duro que en scSondearRutaDirecta.
            guarda = setTimeout(() => { s.destroy(); fin(sinCert('ETIMEDOUT')) }, SC_PLAZO_SONDA)
        } catch(e){
            fin(sinCert((e && e.message) || 'ERROR'))
        }
    })
}

/**
 * ¿Qué programa conocido firma alguno de estos certificados? Solo se le deben
 * pasar emisores de certificados que NO validan: el de uno bueno es una
 * autoridad pública y no dice nada de quién intercepta.
 *
 * @param {...string} emisores
 * @returns {string|null} Nombre del programa, o null.
 */
function scInterceptorDe(...emisores){
    const texto = emisores.filter(Boolean).join(' ')
    const i = SC_INTERCEPTORES.find(x => x.re.test(texto))
    return i ? i.nombre : null
}

/**
 * Clasifica un fallo de certificado comparando los DOS caminos. Función pura.
 *
 * La clave es que nuestros dos hosts viven en proveedores distintos, con
 * certificados de autoridades distintas (Google Trust Services en Cloudflare,
 * Let's Encrypt en la ruta directa):
 *
 *  - 'bloqueo': la directa valida y la normal no, con un certificado ajeno o sin
 *    llegar a conectar. Depende de la IP de destino, así que es del operador. Es
 *    lo que hace Digi durante los partidos: responde por la IP bloqueada con SU
 *    certificado para enseñar una página de aviso, o corta. Se arregla cambiando
 *    de ruta, sin que el jugador haga nada.
 *  - 'reloj': los dos fallan por fecha, con emisores distintos. Dos certificados
 *    reales de dos autoridades no caducan a la vez: lo que está mal es la hora
 *    del equipo.
 *  - 'local': un programa abre el HTTPS del equipo o de su red. Solo con pruebas
 *    de ese programa: su nombre en el emisor de un certificado que no valida
 *    (Avast, Kaspersky...), o las dos rutas re-firmadas (error de cadena) por el
 *    MISMO emisor. Un fallo solo en la directa no basta: puede ser nuestro
 *    certificado (una renovación fallida, un vhost mal puesto) y mandaría a un
 *    cliente de Digi a tocar el antivirus, que es justo el error de la 1.6.0.
 *  - 'intermitente': ahora los dos funcionan. Los bloqueos van y vienen.
 *  - 'desconocido': cualquier otra combinación. Incluye a Digi interceptando
 *    también la ruta directa: las dos llegan con el mismo certificado
 *    AUTOFIRMADO, que es una página de aviso; un antivirus firma con una
 *    autoridad propia, no con un autofirmado. Y un portal cautivo que da en las
 *    dos un certificado real, pero de otro nombre.
 *
 * @param {{error, emisor, autofirmado, fallo}} normal  Certificado leído del host normal.
 * @param {{error, emisor, autofirmado, fallo}} directo Certificado leído del host directo.
 * @param {boolean} directaValida Si la ruta directa pasó la validación completa.
 * @returns {string}
 */
function scClasificarTls(normal, directo, directaValida){
    const nErr = normal && normal.error
    const dErr = directo && directo.error
    if(directaValida && (nErr || (normal && normal.fallo))){
        return 'bloqueo'
    }
    if(nErr && dErr && SC_RE_TLS_FECHA.test(nErr) && SC_RE_TLS_FECHA.test(dErr)
        && normal.emisor !== directo.emisor){
        return 'reloj'
    }
    if(scInterceptorDe(nErr ? normal.emisor : null, dErr ? directo.emisor : null)){
        return 'local'
    }
    if(nErr && dErr && SC_RE_TLS_CADENA.test(nErr) && SC_RE_TLS_CADENA.test(dErr)
        && normal.emisor && normal.emisor === directo.emisor
        && !(normal.autofirmado && directo.autofirmado)){
        return 'local'
    }
    if(directaValida && !nErr && !(normal && normal.fallo)){
        return 'intermitente'
    }
    return 'desconocido'
}

/**
 * Diagnostica el TLS de los dos caminos y lo deja para el informe de soporte.
 *
 * @returns {Promise<Object>}
 */
async function scDiagnosticarTls(){
    const [normal, directo, sonda] = await Promise.all([
        scLeerCertificado(distroManager.SC_HOST_PRINCIPAL),
        scLeerCertificado(distroManager.SC_HOST_DIRECTO),
        scSondearRutaDirecta()
    ])
    const tipo = scClasificarTls(normal, directo, sonda.ok)
    scTlsCache = {
        tipo, normal, directo, directaValida: sonda.ok,
        interceptor: scInterceptorDe(
            normal.error ? normal.emisor : null, directo.error ? directo.emisor : null)
    }
    loggerLanding.info(`Diagnóstico TLS: ${tipo}`
        + ` · normal=${normal.error || normal.fallo || 'ok'} (${normal.emisor})`
        + ` · directo=${directo.error || directo.fallo || 'ok'} (${directo.emisor})`
        + ` · sonda=${sonda.ok ? 'ok' : sonda.error}`)
    return scTlsCache
}

/**
 * Intenta salir SOLA de un fallo de descarga cambiando a la ruta directa.
 *
 * Cubre los dos tipos de bloqueo de los operadores españoles:
 *  - Movistar y O2 tiran los paquetes: ETIMEDOUT.
 *  - Digi intercepta y responde con su certificado: error de certificado.
 * Hasta la 1.6.0 solo se probaba con el primero, así que a los clientes de Digi
 * el escape no les saltaba nunca y el mensaje los mandaba a tocar el antivirus.
 *
 * Solo cambia si la ruta directa pasa la validación completa. Tope de
 * SC_MAX_CAMBIOS_RUTA por sesión.
 *
 * @param {*} err
 * @returns {Promise<boolean>} true si ha cambiado de ruta y merece reintentar.
 */
async function scIntentarRutaDirecta(err){
    const t = err == null ? '' : String(err.displayable || err.message || scErrorLegible(err))
    const esDeCertificado = SC_RE_TLS.test(t)
    if(!esDeCertificado){
        // El diagnóstico guardado sería de un fallo anterior: no debe colarse ni
        // en el mensaje ni en la línea TLS del informe de este.
        scTlsCache = null
    }
    if(!esDeCertificado && !SC_RE_RED.test(t)){
        return false
    }
    // Con certificado se diagnostica SIEMPRE, también con el tope agotado: el
    // mensaje que va a ver el jugador sale de este diagnóstico.
    const diagnostico = esDeCertificado ? await scDiagnosticarTls() : null
    if(scRutaDirectaActiva){
        // Ya íbamos por la directa. Si es ELLA la que ahora no valida (su IP
        // también bloqueada, su certificado, el origen caído) Y la normal ya
        // responde, se vuelve a la normal para que Reintentar no choque contra lo
        // mismo hasta cerrar el launcher. La normal se mira en el mismo momento:
        // si el que se ha quedado sin conexión es el jugador fallan las dos, y
        // soltar la directa lo devolvería a la IP bloqueada y le gastaría un
        // cambio al volver. Volver no cuenta como cambio.
        const [directaViva, normalViva] = esDeCertificado
            ? [diagnostico.directaValida, !diagnostico.normal.error && !diagnostico.normal.fallo]
            : await Promise.all([scProbarRutaDirecta(), scProbarRutaNormal()])
        if(!directaViva && normalViva){
            scDesactivarRutaDirecta()
        }
        return false
    }
    if(scCambiosRutaDirecta >= SC_MAX_CAMBIOS_RUTA){
        return false
    }
    const valida = esDeCertificado ? diagnostico.tipo === 'bloqueo' : await scProbarRutaDirecta()
    // scActivarRutaDirecta devuelve false si la copia ya apuntaba a la directa:
    // en ese caso la descarga ya fue por ahí y falló, y reintentar no ayuda.
    if(!valida || !scActivarRutaDirecta()){
        return false
    }
    scCambiosRutaDirecta++
    return true
}

/**
 * Texto concreto para un fallo de descarga, afinado con el diagnóstico de TLS.
 *
 * ⚠ El nombre del emisor sale de un certificado que controla quien intercepta:
 * se escapa y se recorta, y se sustituye con función para que un "$&" dentro
 * del nombre no active los patrones especiales de String.replace.
 *
 * @param {*} err
 * @returns {string} HTML listo para el diálogo.
 */
function scExplicacionDescarga(err){
    const clave = scMensajeDescarga(err)
    const d = scTlsCache
    if(clave !== 'landing.launch.errDescargaCertificado' || d == null){
        return Lang.queryJS(clave)
    }
    if(d.tipo === 'reloj'){
        const hora = sc$escapeHtml(new Date().toLocaleString('es-ES'))
        return Lang.queryJS('landing.launch.errDescargaReloj').replace('{hora}', () => hora)
    }
    if(d.tipo === 'local'){
        // Se enseña el emisor de un certificado que falla, y antes que ninguno el
        // que delata al programa. El de uno que valida es nuestra autoridad y el
        // jugador lo tomaría por el culpable.
        const emisores = [d.normal, d.directo]
            .filter(c => c && c.error && c.emisor).map(c => c.emisor)
        const delator = emisores.find(e => scInterceptorDe(e))
        const emisor = sc$escapeHtml(String(delator || emisores[0] || '?').slice(0, 80))
        const quien = d.interceptor
            ? Lang.queryJS('landing.launch.errDescargaInterceptorConocido')
                .replace('{nombre}', () => sc$escapeHtml(d.interceptor))
            : Lang.queryJS('landing.launch.errDescargaInterceptorDesconocido')
        return Lang.queryJS('landing.launch.errDescargaLocal')
            .replace('{quien}', () => quien)
            .replace('{emisor}', () => emisor)
    }
    return Lang.queryJS(clave)
}

/**
 * Reescribe la copia local de la distribución para que todo se descargue por el
 * host directo en vez de por Cloudflare.
 *
 * Funciona porque helios-core cachea el distribution.json en el directorio del
 * launcher y de AHÍ lo lee el proceso hijo que descarga: cambiando el host en
 * esa copia se redirigen las 180 descargas de golpe, sin tocar helios-core.
 *
 * Se mantiene mientras funcione. Hasta la 1.6.0 se dejaba que el siguiente
 * refresco por Cloudflare sobrescribiera la copia con las URLs normales, pero con
 * un bloqueo por IP que va y viene ese refresco colaba justo antes de reintentar,
 * las descargas volvían a la IP bloqueada y se gastaban los cambios de ruta sin
 * efecto. Ahora el refresco también va por la directa (remoteUrl) y dlAsync
 * vuelve a aplicar la reescritura después de cada uno. Si después falla la
 * directa, scDesactivarRutaDirecta lo devuelve todo a la normal; y al abrir el
 * launcher de nuevo todo vuelve a Cloudflare igualmente.
 *
 * @returns {boolean} true si se reescribió algo.
 */
function scActivarRutaDirecta(){
    const tocadas = scCambiarHostDistribucion(distroManager.SC_HOST_PRINCIPAL, distroManager.SC_HOST_DIRECTO)
    if(tocadas === 0){
        return false
    }
    loggerLanding.info(`Ruta directa activada: ${tocadas} descargas redirigidas a ${distroManager.SC_HOST_DIRECTO}`)
    scRutaDirectaActiva = true
    DistroAPI.remoteUrl = distroManager.SC_DISTRO_URL_DIRECTA
    return true
}

/**
 * Deshace scActivarRutaDirecta: la copia, el refresco y la marca vuelven a la
 * ruta normal. Para cuando es la directa la que falla, y no dejar al jugador
 * atado a ella hasta que cierre el launcher.
 */
function scDesactivarRutaDirecta(){
    scRutaDirectaActiva = false
    DistroAPI.remoteUrl = distroManager.REMOTE_DISTRO_URL
    const tocadas = scCambiarHostDistribucion(distroManager.SC_HOST_DIRECTO, distroManager.SC_HOST_PRINCIPAL)
    loggerLanding.info(`La ruta directa falla: se vuelve a la normal (${tocadas} descargas).`)
}

/**
 * Cambia el host de todas las artifact.url de la copia local de la distribución.
 * Solo la url: el path no se toca nunca (ver DISTRIBUCION.md).
 *
 * @param {string} desde
 * @param {string} hacia
 * @returns {number} URLs cambiadas; 0 si no hay copia, no hay nada que cambiar o
 * no se pudo escribir.
 */
function scCambiarHostDistribucion(desde, hacia){
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const ruta = nodePath.join(ConfigManager.getLauncherDirectory(), 'distribution.json')
        if(!nodeFs.existsSync(ruta)){
            return 0
        }
        const d = JSON.parse(nodeFs.readFileSync(ruta, 'utf8'))
        let tocadas = 0
        const recorrer = m => {
            if(m.artifact && typeof m.artifact.url === 'string' && m.artifact.url.includes(desde)){
                m.artifact.url = m.artifact.url.replace(desde, hacia)
                tocadas++
            }
            ;(m.subModules || []).forEach(recorrer)
        }
        for(const s of (d.servers || [])){
            (s.modules || []).forEach(recorrer)
        }
        if(tocadas > 0){
            nodeFs.writeFileSync(ruta, JSON.stringify(d))
        }
        return tocadas
    } catch(e){
        loggerLanding.error(`No se pudo cambiar la distribución de ${desde} a ${hacia}`, e)
        return 0
    }
}

/**
 * Traduce un fallo de descarga al problema REAL del jugador.
 *
 * helios-core resume la causa en `displayable`, y ahí está la diferencia entre
 * problemas que no tienen nada que ver. Visto en logs reales de dos jugadores
 * el 2026-08-16, con el mismo SC-04 y causas distintas:
 *   - ETIMEDOUT                  -> los paquetes no llegan (ISP, DNS, corte)
 *   - DEPTH_ZERO_SELF_SIGNED_CERT-> alguien le está interceptando el HTTPS
 * Darles a los dos el mismo "revisa tu conexión y el disco" no ayuda a ninguno.
 *
 * @param {*} err
 * @returns {string} Clave de idioma con el mensaje concreto.
 */
function scMensajeDescarga(err){
    const t = err == null ? '' : String(err.displayable || err.message || scErrorLegible(err))

    // Certificado que no valida: no es la conexión, es que algo en medio está
    // abriendo el HTTPS. Antivirus con "análisis de HTTPS/SSL", un proxy de
    // colegio o trabajo, o el wifi de un sitio público.
    if(SC_RE_TLS.test(t)){
        return 'landing.launch.errDescargaCertificado'
    }
    // No hay respuesta: los paquetes no llegan al servidor.
    if(SC_RE_RED.test(t)){
        return 'landing.launch.errDescargaSinRespuesta'
    }
    if(/ENOSPC|no space left/i.test(t)){
        return 'landing.launch.errDescargaDisco'
    }
    return 'landing.launch.errDescarga'
}

/**
 * Qué clase de fallo de descarga es, en una palabra fija para el aviso anónimo.
 * Del 19 al 23/10 casi todos los SC-04 llegaban como `t=otro`, sin código del
 * sistema ni estado HTTP, y no había nada que arreglar. Solo sale una de estas
 * palabras, nunca el texto del error (lleva rutas y el usuario de Windows).
 *
 * @returns {string}
 */
function scTipoFalloDescarga(err){
    // El mensaje y el código, no la pila: los nombres de función de la pila
    // (validateFiles…) darían todos el mismo tipo.
    let t = err == null ? '' : [err.displayable, err.message, err.code, err.name].filter(v => typeof v === 'string').join('\n')
    if(t === '' && err != null){
        t = scErrorLegible(err)
    }
    if(SC_RE_TLS.test(t)) return 'cert'
    if(SC_RE_RED.test(t)) return 'red'
    if(/ENOSPC|no space left/i.test(t)) return 'disco'
    if(/EPERM|EACCES|EBUSY|operation not permitted|access is denied|resource busy|being used by another process/i.test(t)) return 'bloqueado'
    if(/ENOENT|no such file/i.test(t)) return 'nofichero'
    if(/hash|md5|sha-?1|checksum|integrity|validat/i.test(t)) return 'hash'
    if(/premature close|ERR_STREAM_PREMATURE_CLOSE|socket hang up|aborted|ECONNABORTED/i.test(t)) return 'cortada'
    if(/HTTPError|Response code [1-5]\d\d|status(?:Code)?\D{0,4}[1-5]\d\d/i.test(t)) return 'http'
    if(/content-length|size mismatch|tama[nñ]o/i.test(t)) return 'tamano'
    // Un JSON local a medias (version.json, índice de assets, la distribución en disco):
    // apagón o antivirus a mitad de escritura. Los SC-03 «otro» de 24-26/10 podían ser esto.
    if(/SyntaxError|JSON|Unexpected (?:token|end)/i.test(t)) return 'json'
    if(/receiver|child process|fork|exited with code|IPC/i.test(t)) return 'proceso'
    if(/ERR_INVALID|TypeError|Cannot read propert|is not a function|undefined/i.test(t)) return 'codigo'
    return 'otro'
}

/**
 * Linea TLS del informe: que certificado llego por cada ruta y como se
 * clasifico. Es lo que separa un bloqueo del operador de un antivirus o de un
 * reloj mal puesto, y hasta ahora habia que adivinarlo.
 *
 * @returns {string}
 */
function scLineaTls(){
    const d = scTlsCache
    if(d == null){
        return '(sin comprobar)'
    }
    const lado = (nombre, c) => nombre + ' ' + (c.error || c.fallo || 'ok') + ' / ' + (c.emisor || '?')
    return [
        d.tipo,
        lado('normal', d.normal),
        lado('directo', d.directo),
        'ruta directa ' + (d.directaValida ? 'valida' : 'no valida'),
        d.interceptor ? 'interceptor ' + d.interceptor : null
    ].filter(Boolean).join(' · ')
}

function scInformeDiagnostico(codigo, err){
    const os = require('os')
    const gb = b => (b / 1073741824).toFixed(1) + ' GB'
    const serv = ConfigManager.getSelectedServer()
    let javaExe = 'desconocido'
    let ramMin = '?'
    let ramMax = '?'
    try {
        javaExe = ConfigManager.getJavaExecutable(serv) || 'no configurado'
        ramMin = ConfigManager.getMinRAM(serv)
        ramMax = ConfigManager.getMaxRAM(serv)
    } catch(e){ /* configuración incompleta: se refleja como desconocido */ }

    const lineas = [
        '=== INFORME SC LAUNCHER ===',
        `Codigo:    ${codigo}`,
        `Fecha:     ${new Date().toISOString()}`,
        `Launcher:  ${remote.app.getVersion()}`,
        `Version:   ${serv}`,
        `SO:        ${os.platform()} ${os.release()} (${os.arch()})`,
        `CPU:       ${(os.cpus()[0] || {}).model || '?'} x${os.cpus().length}`,
        `RAM total: ${gb(os.totalmem())} (libre ${gb(os.freemem())})`,
        `RAM juego: min ${ramMin} / max ${ramMax}`,
        `Java:      ${javaExe}`,
        `Datos:     ${ConfigManager.getDataDirectory()}`,
        // El antivirus es la primera sospecha en SC-10, SC-14 y SC-15, y hasta
        // ahora el informe no lo decía: soporte tenía que preguntarlo siempre.
        // Se pinta de una caché porque scDetectarAntivirus() es asíncrona y esto
        // no; si aún no ha resuelto, sale "sin comprobar" en vez de mentir.
        `Antivirus: ${scAvCache == null ? '(sin comprobar)' : (scAvCache.nombre ? `carpeta de ${scAvCache.nombre}` : '(ninguna carpeta de terceros: Defender o de la Microsoft Store)')}`,
        `TLS:       ${scLineaTls()}`,
        `Ruta:      ${scRutaUltimoIntento} en el ultimo intento · ahora ${scRutaDirectaActiva ? 'directa' : 'normal'} · cambios automaticos ${scCambiosRutaDirecta}/${SC_MAX_CAMBIOS_RUTA}`,
        '',
        '--- ERROR ---',
        scErrorLegible(err)
    ]
    return lineas.join('\n')
}

function scGuardarInforme(codigo, texto){
    try {
        const nodeFs = require('fs')
        const nodePath = require('path')
        const dir = nodePath.join(ConfigManager.getDataDirectory(), 'informes')
        nodeFs.mkdirSync(dir, { recursive: true })
        const ruta = nodePath.join(dir, `${codigo}-${Date.now()}.txt`)
        nodeFs.writeFileSync(ruta, texto)
        return ruta
    } catch(e){
        loggerLanding.warn('No se pudo guardar el informe de diagnóstico', e)
        return null
    }
}

// Último aviso anónimo enviado por código: los reintentos seguidos de un mismo fallo
// cuentan una vez por minuto, no una por clic.
const scAvisoErrorEnviado = {}

// Código interno (no se enseña al jugador) para un cierre con error a media partida.
const SC_CRASH_PARTIDA = 'SC-90'

// Paquetes que salen en casi todas las trazas y no dicen de quién es el fallo.
const SC_PAQUETES_COMUNES = /^(java|javax|jdk|sun|com\.sun|kotlin|kotlinx|scala|net\.minecraft|com\.mojang|net\.fabricmc|org\.spongepowered|org\.lwjgl|io\.netty|com\.google|org\.apache|it\.unimi|cpw|knot|sodium\.common\.util)\b/

/**
 * ¿Es un nombre binario de Java (com/cobblemon/X$Y.metodo) y nada más? Un ClassNotFoundException
 * puede traer una ruta (//192.168.1.25/Users/Alice/x.jar, revisión de Codex del 20-10): con
 * solo sustituir / por . se habría mandado la IP y el usuario de Windows. Cada trozo tiene que
 * ser un identificador Java (no empieza por número), el primero en minúsculas (un paquete),
 * y fuera nombres de carpetas personales y extensiones de fichero.
 */
function scEsNombreJava(s, siguiente, esMetodo){
    // Segunda ronda de Codex: "backups/Alice-private/x.jar" daba "backups.Alice" y
    // "profiles/Alice/settings.json" pasaba entero. Ahora tiene que ser el token COMPLETO
    // (nada pegado detrás salvo fin, comilla, espacio o el paréntesis de los argumentos),
    // con un paquete Java de verdad (raíz de dominio o de mod conocida y al menos tres
    // trozos) y la clase empezando por mayúscula. Lo que no cumple no se manda: d es una
    // ayuda, no hace falta en todos los casos.
    const trozos = String(s).split(/[/.]/)
    const clase = esMetodo ? trozos[trozos.length - 2] : trozos[trozos.length - 1]
    return s.length <= 300 && trozos.length >= 3
        && (siguiente == null || /^[\s'"(:;,]?$/.test(siguiente))
        && SC_RAICES_JAVA.test(trozos[0])
        && trozos.every(t => /^[A-Za-z_][A-Za-z0-9_$]*$/.test(t))
        && /^[A-Z]/.test(clase || '')
        && !trozos.some(t => /^(users|home|documents|documentos|desktop|escritorio|appdata|onedrive|jar|zip|class|exe|dll|json|txt|log)$/i.test(t))
}

// Raíces de paquete Java: dominios invertidos y las de mods sin dominio que hay en el modpack.
const SC_RAICES_JAVA = /^(com|net|org|io|dev|me|de|es|fr|it|eu|uk|ca|us|xyz|gg|tech|team|fi|nl|pl|ru|br|cn|jp|kr|au|info|co|app|cc|top|moe|one|pro|kotlin|kotlinx|java|javax|jdk|sun|mezz|snownee|xaero|fuzs|ladysnake|vazkii|journeymap|tschipp|tfar|shadows|squeek)$/

/**
 * Pista anónima de un crash report de Minecraft (1.16.12, Felix 18-10): el tipo de
 * excepción y el paquete del primer marco de la traza que no es de Java, Minecraft o
 * Fabric (normalmente, el mod culpable: com.cobblemon en el crash de Wartortle del
 * 15-09). NUNCA el mensaje ni el resto del informe: llevan rutas y el usuario de Windows.
 *
 * @returns {{x?: string, m?: string}} Campos ya saneados para scEnviarAvisoError.
 */
function scPistaCrash(texto){
    const pista = {}
    if(!texto){
        return pista
    }
    const lineas = String(texto).split('\n').slice(0, 200)
    // La excepción es la primera línea "paquete.Clase: mensaje" o "paquete.Clase" tras la descripción.
    for(const l of lineas){
        const m = /^\s*(?:Caused by: )?([a-z][\w$]*(?:\.[\w$]+)+(?:Exception|Error|Throwable))\b/.exec(l)
        if(m){
            pista.x = m[1].split('.').pop().slice(0, 60)
            break
        }
    }
    for(const l of lineas){
        const m = /^\s*at (?:[\w-]+\/\/)?([a-z][\w]*(?:\.[\w]+)+)\.[\w$<>]+\(/.exec(l)
        if(!m){
            continue
        }
        const paquete = m[1].split('.').filter(p => !/^[A-Z$]/.test(p))
        const nombre = paquete.slice(0, 3).join('.')
        if(nombre && !SC_PAQUETES_COMUNES.test(nombre)){
            pista.m = nombre.slice(0, 60)
            break
        }
    }
    // Qué falta, en los errores de "esto no existe" (1.16.18). Con solo el tipo, un
    // NoSuchMethodError en com.cobblemon (2 jugadores LITE, 19-20/10) no se podía
    // arreglar: hacía falta saber QUÉ método. Su mensaje es un nombre de clase o de
    // método, nunca una ruta; aun así solo pasa si es un identificador limpio.
    // "Could not initialize class X" (la clase falló en su static) también: sin eso, los
    // NoClassDefFoundError de Voice Chat de 21-23/10 llegaban sin decir qué clase.
    const falta = /(?:NoSuchMethodError|NoSuchFieldError|AbstractMethodError|NoClassDefFoundError|ClassNotFoundException|IncompatibleClassChangeError):\s*'?(?:Could not initialize class )?(?:[\w$.[\]<>]+ )?([\w$/.]+)/.exec(lineas.join('\n'))
    const todoTexto = lineas.join('\n')
    const esMetodo = falta != null && /NoSuchMethodError|NoSuchFieldError|AbstractMethodError/.test(falta[0])
    if(falta && scEsNombreJava(falta[1], todoTexto.charAt(falta.index + falta[0].length) || null, esMetodo)){
        let id = falta[1].replace(/[/$]/g, '.').replace(/\.+/g, '.').replace(/^\.|\.$/g, '')
        // Por el final, que es donde está la clase y el método; sin dejar un nombre partido.
        if(id.length > 60){
            id = id.slice(-60).replace(/^[^.]*\./, '')
        }
        if(/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)+$/.test(id)){
            pista.d = id
        }
    }
    // Un mixin mete código de OTRO mod dentro de las clases de Cobblemon: el marco
    // dice com.cobblemon pero el culpable es el mod del mixin. Minecraft lo lista en
    // "Mixins in Stacktrace", y el nombre del método inyectado lleva el id del mod
    // (handler$zxx000$modid$metodo).
    const todo = String(texto)
    const seccion = /Mixins in Stacktrace:([\s\S]{0,3000})/.exec(todo)
    const mixin = (seccion && /([A-Za-z0-9_-]+)(?:\.[A-Za-z0-9_-]+)*\.mixins?\.json/i.exec(seccion[1]))
        || /\$z[a-z]{2}\d{3}\$([a-z0-9_]{2,40})\$/.exec(todo)
    if(mixin){
        pista.y = mixin[1].slice(0, 60)
    }
    return pista
}

// Mensajes de Cobblemon 1.8.3 cuando le falta algo del resource pack (sacados de sus clases:
// BedrockAnimationRepository, VaryingRenderableResolver, JsonPose). Solo cuentan como LÍNEA
// ENTERA de una IllegalArgumentException/IllegalStateException (la cabecera de la excepción o
// su «Caused by:»), nunca como texto suelto en otra parte del informe, y además la traza que
// sigue tiene que pasar por com.cobblemon (revisión de Codex 17-11: buscado en texto libre,
// cualquier otra línea con esas palabras podía colar un nombre de jugador o un trozo de ruta).
// Cada nombre: identificador sin "/" ni "\" ni espacios y hasta el final de la línea, así
// que una ruta del disco (C:\Users\Alice\…, /home/alice/…) no casa nunca.
// Hasta 200 caracteres para reconocer el mensaje aunque el nombre sea largo: el tope de 60
// se aplica al montar b, y así w llega igual (revisión de Codex r3).
const SC_NOMBRE_PACK = '((?:[a-z0-9_.-]{1,40}:)?[A-Za-z0-9_.-]{1,200})'
const SC_FALTA_COBBLEMON = [
    ['Unknown animation group: ' + SC_NOMBRE_PACK, 'grupo'],
    ['Animation ([A-Za-z0-9_.-]{1,200}) not found in animation group ' + SC_NOMBRE_PACK, 'animacion'],
    ['Unable to find a poser for ' + SC_NOMBRE_PACK + ' with aspects .*', 'poser'],
    ['No poser found for name: ' + SC_NOMBRE_PACK, 'poser'],
    ['Unable to find a model for ' + SC_NOMBRE_PACK + '(?: .*)?', 'modelo'],
    ['Unable to find a texture for ' + SC_NOMBRE_PACK + '(?: .*)?', 'textura'],
    ['Unknown pose type ' + SC_NOMBRE_PACK, 'pose']
].map(([msg, w]) => [new RegExp('^\\s*(?:Caused by: )?java\\.lang\\.Illegal(?:Argument|State)Exception: ' + msg + '\\s*$'), w])

/** Una parte del nombre ya limpia (namespace:id → namespace.id), o null si no es un identificador. */
function scParteNombrePack(s){
    const limpio = String(s || '').replace(/:/g, '.').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '')
    // Fuera lo que parece una IP o un número suelto: un grupo del pack siempre lleva letras.
    if(!/^[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*$/.test(limpio) || !/[A-Za-z]/.test(limpio)
        || /^\d{1,3}(\.\d{1,3}){3}$/.test(limpio)){
        return null
    }
    return limpio
}

/**
 * Qué recurso del pack no encontró Cobblemon (1.17.23, Felix 17-11). Los SC-90 con
 * IllegalArgumentException en com.cobblemon subieron a 6 en un día y no se sabía cuál era:
 * los dos casos aclarados (Armarouge 04-11, Zeraora 16-11) eran un grupo de animación que
 * faltaba. El nombre es el que Cobblemon buscó en el pack (grupo, poser o especie), no algo
 * que escriba el jugador. Se manda como «tipo.nombre» en b (grupo.zeraora,
 * animacion.medicham.ground_idle) para que el tipo y el nombre lleguen juntos; si no cabe
 * entero en 60 caracteres no se recorta: va solo el grupo o nada (w llega igual).
 *
 * @returns {{w: string, b: string|null}|null} Tipo fijo (w) y «tipo.nombre» (b), o null.
 */
function scRecursoCobblemonQueFalta(texto){
    const lineas = String(texto || '').split('\n').slice(0, 200)
    for(let i = 0; i < lineas.length; i++){
        for(const [re, w] of SC_FALTA_COBBLEMON){
            const m = re.exec(lineas[i].replace(/\r$/, ''))
            if(!m){
                continue
            }
            // El PRIMER marco de esta excepción, justo en la línea siguiente, tiene que ser el código
            // de render de Cobblemon que lanza esos mensajes (BedrockAnimationRepository,
            // VaryingRenderableResolver, JsonPose…). Mirar más abajo dejaba pasar un mensaje de otro
            // mod si el «Caused by:» siguiente tenía un marco de Cobblemon (revisión de Codex r2).
            if(!/^\s*at (?:[\w-]+\/\/)?com\.cobblemon\.mod\.common\.client\.render\.[\w.$]+\.[\w$<>]+\(/.test(lineas[i + 1] || '')){
                continue
            }
            const grupo = scParteNombrePack(w === 'animacion' ? m[2] : m[1])
            const anim = w === 'animacion' ? scParteNombrePack(m[1]) : null
            if(!grupo){
                return { w, b: null }
            }
            const completo = [w, grupo, anim].filter(Boolean).join('.')
            const soloGrupo = w + '.' + grupo
            return { w, b: completo.length <= 60 ? completo : (soloGrupo.length <= 60 ? soloGrupo : null) }
        }
    }
    return null
}

/**
 * Pista anónima de un fallo de arranque (1.16.18). Hasta ahora SC-04 "otro", SC-05 y
 * SC-06 llegaban sin nada más que el código y no había forma de saber qué arreglar.
 * Solo identificadores: el código de error del sistema (ENOENT, EPERM, ECONNRESET...),
 * el estado HTTP, el código de salida y la pista Java de scPistaCrash. Ni mensajes ni
 * rutas: el texto se usa aquí y no sale.
 *
 * @returns {Object<string, string>} Campos ya saneados para scEnviarAvisoError.
 */
function scPistaError(err){
    try {
        const texto = scErrorLegible(err)
        const pista = scPistaCrash(texto)
        const codigoSistema = err && (err.code || (err.error && err.error.code))
        if(typeof codigoSistema === 'string' && /^[A-Z][A-Z0-9_]{1,30}$/.test(codigoSistema)){
            pista.x = codigoSistema
        }
        const salida = /(?:exited with code|Código de salida)\s+(-?\d{1,11})/i.exec(texto)
        if(salida){
            pista.e = salida[1]
        }
        const http = /\b(?:status(?:Code)?|HTTP)\D{0,4}([1-5]\d\d)\b/i.exec(texto)
        if(http){
            pista.h = http[1]
        }
        const dll = /Problematic frame: .*?\[([A-Za-z0-9_.-]+\.dll)\+/i.exec(texto)
        if(dll){
            pista.l = dll[1].slice(0, 60)
        }
        return pista
    } catch(e){
        return {}
    }
}

/** El crash report más reciente de un perfil escrito desde `desde` (ms), o ''. */
function scCrashReportDe(perfil, desde){
    try {
        const nodeFs = require('fs')
        const nodePath = require('path')
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), String(perfil || ''), 'crash-reports')
        if(!perfil || !nodeFs.existsSync(dir)){
            return ''
        }
        const ultimo = nodeFs.readdirSync(dir)
            .filter(f => f.endsWith('.txt'))
            .map(f => ({ f, t: nodeFs.statSync(nodePath.join(dir, f)).mtimeMs }))
            .filter(x => x.t >= desde)
            .sort((a, b) => b.t - a.t)[0]
        return ultimo ? nodeFs.readFileSync(nodePath.join(dir, ultimo.f), 'utf8') : ''
    } catch(e){
        return ''
    }
}

/**
 * Códigos de salida de Windows que no son de Java ni de Minecraft: el proceso murió
 * de golpe, sin crash report (1.16.18). 0xC0000409 (fail-fast) fue el 25 % de los
 * cierres a media partida del 18-20/10, todos en LITE, y el jugador no veía nada. En
 * Minecraft casi siempre es el driver gráfico o un programa que se mete en la ventana
 * del juego (superposiciones). Node los da sin signo; se aceptan las dos formas.
 */
// Cierres que no son un fallo del juego: Windows lo terminó (apagado, cerrar sesión,
// «Finalizar tarea» con el juego respondiendo). Llegaban como SC-90 (e=1073807364, 3
// avisos en 21-25/10) y no hay nada que arreglar ni que explicarle al jugador.
const SC_CODIGOS_CERRADO_FUERA = new Set([
    1073807364, // 0x40010004 DBG_TERMINATE_PROCESS
    3221225786, -1073741510 // 0xC000013A STATUS_CONTROL_C_EXIT (sesión de Windows cerrándose)
])

const SC_CODIGOS_NATIVOS = new Set([
    3221226505, -1073740791, // 0xC0000409 fail-fast / desbordamiento de pila
    3221225477, -1073741819, // 0xC0000005 violación de acceso
    3221225725, -1073741571  // 0xC00000FD pila agotada
])

/**
 * Del registro de fallo fatal de la JVM (hs_err_pid*.log, en la carpeta del perfil),
 * escrito desde `desde`: solo el nombre de la biblioteca donde murió ("Problematic
 * frame"). El resto del fichero lleva rutas y variables de entorno: no sale de aquí.
 *
 * @returns {{dll: string|null, linea: string}} linea = el marco, para el análisis local.
 */
function scHsErrDe(perfil, desde){
    const vacio = { dll: null, linea: '' }
    try {
        const nodeFs = require('fs')
        const nodePath = require('path')
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), String(perfil || ''))
        if(!perfil || !nodeFs.existsSync(dir)){
            return vacio
        }
        const ultimo = nodeFs.readdirSync(dir)
            .filter(f => /^hs_err_pid\d+\.log$/.test(f))
            .map(f => ({ f, t: nodeFs.statSync(nodePath.join(dir, f)).mtimeMs }))
            .filter(x => x.t >= desde)
            .sort((a, b) => b.t - a.t)[0]
        if(!ultimo){
            return vacio
        }
        const txt = nodeFs.readFileSync(nodePath.join(dir, ultimo.f), 'utf8').slice(0, 20000)
        const marco = /Problematic frame:\s*\n#\s*(.+)/.exec(txt)
        const linea = marco ? marco[1].trim().slice(0, 200) : ''
        const dll = (/\[([A-Za-z0-9_.-]+\.(?:dll|so))\+/i.exec(linea) || [])[1] || null
        return { dll, linea }
    } catch(e){
        return vacio
    }
}

/**
 * Mods que el jugador ha añadido por su cuenta a la carpeta mods/ del perfil (Ajustes → Mods)
 * y siguen activos. Fabric los carga además de los del modpack.
 *
 * Por qué (1.16.18): los NoSuchMethodError «dentro de Cobblemon» de LITE (19-20/10) no salían
 * de ningún mod del modpack (comprobado método a método contra Cobblemon 1.8.2 y Kotlin), y la
 * propia instancia de pruebas tenía un Extended Battle UI duplicado y un Flashback en mods/.
 * Un mod añadido de otra versión es la causa típica.
 *
 * @returns {string[]} Nombres de fichero; vacío si no hay o no se pueden leer.
 */
function scModsPropios(perfil){
    try {
        const dir = require('path').join(ConfigManager.getInstanceDirectory(), String(perfil || ''), 'mods')
        if(!perfil || !require('fs').existsSync(dir)){
            return []
        }
        return DropinModUtil.scanForDropinMods(dir, '1.21.1').filter(m => !m.disabled).map(m => m.fullName)
    } catch(e){
        return []
    }
}

/** Errores de "esto no existe / no casa": los que provoca un mod de otra versión. */
const SC_RE_NO_CASA = /NoSuchMethodError|NoSuchFieldError|AbstractMethodError|NoClassDefFoundError|ClassNotFoundException|IncompatibleClassChangeError|InvalidInjectionException|MixinApplyError|MixinTransformerError|Mod resolution failed|Incompatible mods? (set|found)|[Dd]uplicate mods?/

/**
 * El juego ha fallado por algo que no casa y hay mods propios: se le dicen cuáles (solo en su
 * pantalla; al aviso anónimo va únicamente cuántos) y dónde quitarlos.
 */
function scDialogoModsPropios(mods, err, opciones = {}){
    const lista = mods.slice(0, 8).map(m => '• ' + sc$escapeHtml(m)).join('<br>') + (mods.length > 8 ? '<br>…' : '')
    scFalloArranque(SC_ERR.MODS_PROPIOS, Lang.queryJS('landing.launch.errModsPropios').replace('{lista}', lista), err, false, opciones)
}

/** Marca del driver a partir del nombre de la DLL o del texto, para el enlace concreto. */
function scMarcaGraficos(txt){
    // En Mac no hay driver que descargar: sin enlace (los de las marcas son de Windows).
    if(process.platform === 'darwin'){
        return ''
    }
    if(/nvidia|geforce|nvogl|nvd3d|nvwgf|nvapi|quadro/i.test(txt)){
        return Lang.queryJS('landing.launch.errGraficosNvidia')
    }
    if(/\bamd\b|radeon|\bati\b|atio|amdvlk|aticfx|amdocl|amdxc/i.test(txt)){
        return Lang.queryJS('landing.launch.errGraficosAmd')
    }
    if(/intel|ig[0-9]{1,2}icd|igdumd|igdrcl|igxelp|iris xe|\barc\b|igvk/i.test(txt)){
        return Lang.queryJS('landing.launch.errGraficosIntel')
    }
    return ''
}

/**
 * Cierre de golpe a media partida (código nativo, ver SC_CODIGOS_NATIVOS): antes el
 * juego desaparecía y volvía el botón JUGAR sin una palabra. Se explica con el código
 * de gráficos (SC-12) para que soporte lo reconozca, pero sin mandar un segundo aviso:
 * ya cuenta como SC-90.
 */
function scDialogoCierreNativo(code, dll){
    const marca = scMarcaGraficos(dll || '')
    const mensaje = Lang.queryJS('landing.launch.errCierreNativo') + (marca ? '<br><br>' + marca : '')
    scFalloArranque(SC_ERR.GRAFICOS, mensaje,
        new Error(`El juego se cerró de golpe con el código ${code}` + (dll ? ` en ${dll}` : '')), false, { sinAviso: true })
}

/** Cierre con error después de haber entrado al juego: aviso anónimo con la pista del crash report. */
function scAvisoCrashPartida(code, perfilJugado, inicio){
    try {
        // Del perfil que se jugó (el jugador puede haber cambiado el seleccionado con
        // el juego abierto) y solo un informe escrito durante ESTA partida, no uno de
        // una anterior (revisión de Codex).
        const crash = scCrashReportDe(perfilJugado, inicio)
        const pista = scPistaCrash(crash)
        // Qué recurso del pack no encontró Cobblemon (1.17.23): solo en SC-90, en campos propios
        // (w tipo, b tipo.nombre) para no mezclarlo con la pista Java de d.
        const recurso = scRecursoCobblemonQueFalta(crash)
        if(recurso){
            pista.w = recurso.w
            if(recurso.b){
                pista.b = recurso.b
            }
        }
        pista.e = String(code).replace(/[^0-9-]/g, '').slice(0, 11) || 'x'
        pista.p = /superlite/i.test(perfilJugado) ? 'superlite' : (/lite/i.test(perfilJugado) ? 'lite' : 'pro')
        // Cierre nativo: la biblioteca donde murió es la pista (nvoglv64.dll = driver NVIDIA).
        const hsErr = scHsErrDe(perfilJugado, inicio)
        if(hsErr.dll){
            pista.l = hsErr.dll.slice(0, 60)
        }
        // Qué dejó el juego al morir y cuánto duró la partida (1.17.9). La mitad de los
        // SC-90 llegaban solo con el código de salida: sin saber si hubo informe ni si
        // moría al entrar o tras horas (memoria que se llena, un cuelgue que el jugador
        // cierra a la fuerza: el 0xCFFFFFFF de 26-27/10).
        pista.f = crash ? 'crash' : (hsErr.linea ? 'hserr' : 'nada')
        const minutos = (Date.now() - inicio) / 60000
        pista.u = String([0, 2, 5, 15, 30, 60, 120, 240].filter(m => minutos >= m).pop()) + 'm'
        // Cuántos mods propios activos (solo el número): separa nuestros fallos de los suyos.
        const propios = scModsPropios(perfilJugado)
        pista.z = String(Math.min(propios.length, 99))
        scEnviarAvisoError(SC_CRASH_PARTIDA, null, pista)
        return { hsErr, crash, propios }
    } catch(e){
        loggerLanding.debug('Aviso de crash no enviado', e)
        return { hsErr: { dll: null, linea: '' }, crash: '', propios: [] }
    }
}

/**
 * Código de Node (EPERM, ENOENT…) de un fallo de verificación. Si viene del proceso de
 * verificación, el error ya no es un Error sino el texto que manda el receptor
 * («Local error (EPERM): …», parche 8 de tools/parche-helios.js).
 *
 * @returns {string|null}
 */
function scCodigoErrorNode(err){
    if(err == null){
        return null
    }
    if(typeof err.code === 'string' && /^E[A-Z0-9_]{2,24}$/.test(err.code)){
        return err.code
    }
    const m = /\((E[A-Z0-9_]{2,24})\)/.exec(typeof err.displayable === 'string' ? err.displayable : '')
    return m ? m[1] : null
}

/**
 * Aviso anónimo de un fallo de arranque (1.16.12). Hasta ahora solo sabíamos de un
 * fallo si el jugador mandaba el ZIP de soporte; un sábado de partido podían fallar
 * decenas sin que nadie dijera nada.
 *
 * Solo viaja: el código SC, la versión del launcher, el perfil, la ruta (normal o
 * directa) y, en un fallo de descarga o de verificación, de qué tipo. Nada del informe, ni nombre, ni
 * cuenta, ni rutas del disco. Es una petición GET a un fichero vacío: el servidor la
 * cuenta en su registro (tools/sc-stats.py) y la IP no se guarda en ningún recuento.
 * Va primero por la ruta directa, que es la que funciona cuando Cloudflare está
 * bloqueado. Se apaga en Ajustes → Launcher.
 */
// Fallos donde la tarjeta gráfica puede ser la causa: el aviso lleva su marca.
const SC_CODIGOS_CON_GPU = new Set(['SC-06', 'SC-12', 'SC-13', SC_CRASH_PARTIDA])

/**
 * Procesador real. Un Windows ARM (portátiles Snapdragon) ejecuta el launcher x64
 * emulado y os.arch() dice 'x64'; Java x64 emulado es justo lo que puede no arrancar.
 */
function scArquitecturaReal(){
    const e = process.env
    if(/^ARM/i.test(String(e.PROCESSOR_IDENTIFIER || '')) || e.PROCESSOR_ARCHITECTURE === 'ARM64' || e.PROCESSOR_ARCHITEW6432 === 'ARM64'){
        return 'arm64'
    }
    return String(require('os').arch()).replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || 'x'
}

/** Compilación del sistema: 19045 = Windows 10 22H2, 22631 = Windows 11 23H2… */
function scBuildSistema(){
    try {
        const trozos = String(require('os').release()).split('.')
        const b = process.platform === 'win32' ? (trozos[2] || trozos[0]) : trozos[0]
        return String(b).replace(/[^A-Za-z0-9]/g, '').slice(0, 12)
    } catch(e){
        return ''
    }
}

/** Marca de la tarjeta gráfica (nvidia, amd, intel, otra), nunca el modelo. */
function scMarcaGpuId(){
    try {
        const r = ScRendimiento.infoGpu().renderer || ''
        if(/nvidia|geforce|quadro/i.test(r)) return 'nvidia'
        if(/\bamd\b|radeon|\bati\b/i.test(r)) return 'amd'
        if(/intel/i.test(r)) return 'intel'
        return r ? 'otra' : 'desconocida'
    } catch(e){
        return 'desconocida'
    }
}

/** Antivirus como clase fija (defender, avast, kaspersky…, otro, ninguno), nunca el nombre. */
function scAntivirusId(av){
    if(av == null){
        return 'ninguno'
    }
    // Desde la 1.17.14 sale de las carpetas de Archivos de programa: sin ninguna no se sabe si es
    // Defender o uno de la Microsoft Store, y con varias no se sabe cuál está activo.
    if(av.esDefender){
        return 'sincarpeta'
    }
    if(av.claves != null && av.claves.length > 1){
        return 'varios'
    }
    const conocido = SC_ANTIVIRUS_CONOCIDOS.find(a => a.re.test(av.nombre))
    return conocido ? conocido.clave.slice(2).toLowerCase() : 'otro'
}

function scEnviarAvisoError(codigo, err, extra = null){
    try {
        if(!ConfigManager.getEnviarErrores() || !/^SC-\d{2}$/.test(String(codigo))){
            return
        }
        const ahora = Date.now()
        if(ahora - (scAvisoErrorEnviado[codigo] || 0) < 60000){
            return
        }
        scAvisoErrorEnviado[codigo] = ahora
        const serv = String(ConfigManager.getSelectedServer() || '')
        const perfil = /superlite/i.test(serv) ? 'superlite' : (/lite/i.test(serv) ? 'lite' : 'pro')
        const q = new URLSearchParams({ c: codigo, v: remote.app.getVersion(), p: perfil, r: scRutaUltimoIntento === 'directa' ? 'directa' : 'normal' })
        // Equipo (1.17.9): el SC-14 se concentraba en SUPER LITE (PCs flojos) sin saber
        // si era el procesador, la versión de Windows o el antivirus. Datos genéricos,
        // iguales en millones de equipos: no identifican a nadie.
        q.set('a', scArquitecturaReal())
        const build = scBuildSistema()
        if(build){
            q.set('s', build)
        }
        if(SC_CODIGOS_CON_GPU.has(codigo)){
            q.set('g', scMarcaGpuId())
        }
        if(codigo === SC_ERR.DESCARGA){
            const clave = scMensajeDescarga(err)
            q.set('t', clave.endsWith('SinRespuesta') ? 'red' : clave.endsWith('Certificado') ? 'cert' : clave.endsWith('Disco') ? 'disco' : 'otro')
            q.set('k', scTipoFalloDescarga(err))
            const nombre = err && err.name
            if(typeof nombre === 'string' && /^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(nombre)){
                q.set('n', nombre)
            }
        } else if(codigo === SC_ERR.VERIFICACION){
            // Los SC-03 llegaban sin nada: no se sabía si era el antivirus (EPERM/EBUSY),
            // el disco (ENOSPC) o un fichero que falta (ENOENT). Solo la clase fija y el
            // código de Node; el mensaje lleva rutas del disco y no viaja.
            q.set('k', scTipoFalloDescarga(err))
            // Sin código de Node, el nombre del error («Local error (TypeError): …» o
            // err.name); y si el receptor no supo describirlo, que se sepa: los SC-03 de
            // 24-26/10 llegaban con k=otro y nada más.
            const cod = scCodigoErrorNode(err)
                || (/^Local error \(([A-Za-z][A-Za-z0-9_]{1,40})\)/.exec(typeof (err && err.displayable) === 'string' ? err.displayable : '') || [])[1]
                || (err instanceof Error && /^[A-Za-z][A-Za-z0-9_]{1,40}$/.test(err.name) ? err.name : null)
                || (err != null && err.response === 'error' && err.displayable == null ? 'sindetalle' : null)
            if(cod){
                q.set('n', cod)
            }
        }
        // Solo pares ya saneados por quien llama (scPistaCrash): letras, números, punto y guion.
        for(const [k, val] of Object.entries(extra || {})){
            if(/^[a-z]$/.test(k) && /^[A-Za-z0-9._-]{1,60}$/.test(String(val))){
                q.set(k, String(val))
            }
        }
        const https = require('https')
        const pedir = (host, siguiente) => {
            const req = https.get({ host, path: '/launcher/informe.txt?' + q.toString(), timeout: 5000,
                headers: { 'User-Agent': 'SC-Launcher/' + remote.app.getVersion() } }, res => {
                res.resume()
                if(res.statusCode !== 200 && siguiente){
                    siguiente()
                }
            })
            req.on('timeout', () => req.destroy(new Error('timeout')))
            req.on('error', () => { if(siguiente){ siguiente() } })
        }
        pedir(distroManager.SC_HOST_DIRECTO, () => pedir(distroManager.SC_HOST_PRINCIPAL, null))
    } catch(e){
        // Un aviso que no sale nunca puede estorbar al jugador.
        loggerLanding.debug('Aviso de error no enviado', e)
    }
}

/**
 * Muestra un fallo de arranque con código, explicación y botón para copiar el
 * informe completo.
 *
 * @param {string} codigo Uno de SC_ERR.
 * @param {string} explicacion Qué le pasa y qué puede intentar, en cristiano.
 * @param {Error|string} err Error real, para el informe.
 */
function scFalloArranque(codigo, explicacion, err, reintentable = false, opciones = {}){
    // Tras cualquier fallo, el siguiente intento vuelve a comprobar TODOS los ficheros
    // de verdad (sin fiarse de la caché de validación). Ver scInvalidarCacheValidacion.
    scInvalidarCacheValidacion(codigo)
    const informe = scInformeDiagnostico(codigo, err)
    const ruta = scGuardarInforme(codigo, informe)
    if(!opciones.sinAviso){
        const pista = scPistaError(err)
        // Solo el número de mods propios activos, nunca sus nombres.
        pista.z = String(Math.min(scModsPropios(ConfigManager.getSelectedServer()).length, 99))
        // Pistas que solo sabe quien llama (la sonda de Java del SC-14, por ejemplo).
        Object.assign(pista, opciones.pista || {})
        scEnviarAvisoError(codigo, err, pista)
    }
    // En launcher.log solo el resumen y dónde está el informe. Antes se escribía el
    // error entero, y en los fallos del juego ese error lleva dentro 3.000-4.000
    // caracteres de la salida de Minecraft: el "registro del launcher" acababa
    // siendo el crash del juego (reporte del 24-09-2026). El informe completo sigue
    // en informes/, que es lo que abre "Copiar informe".
    const resumen = scErrorLegible(err).split('\n').find(l => l.trim()) || '(sin detalle)'
    loggerLanding.error(`[${codigo}] ${resumen.trim().slice(0, 300)}`
        + (ruta != null ? ` · informe completo: ${ruta}` : ''))

    const desc = `${explicacion}<br><br>
        <span class="sc-cod-error">${codigo}</span>
        <span class="sc-cod-ayuda">${Lang.queryJS('landing.launch.codigoAyuda')}</span>`

    const copiar = () => {
        try {
            require('electron').clipboard.writeText(informe)
        } catch(e){
            loggerLanding.warn('No se pudo copiar el informe', e)
        }
        if(ruta != null){
            shell.showItemInFolder(ruta)
        }
        toggleOverlay(false)
    }

    // Los fallos de red y de descarga son casi siempre pasajeros, y hasta ahora
    // dejaban al jugador en un callejón sin salida: helios-core NO reintenta los
    // errores de estado HTTP (solo los de "el servidor no responde"), así que un
    // 503 de un segundo bastaba para tumbar el arranque sin salida posible.
    if(reintentable){
        setOverlayContent(
            Lang.queryJS('landing.launch.failureTitle'),
            desc,
            Lang.queryJS('landing.launch.reintentar'),
            Lang.queryJS('landing.launch.copiarInforme')
        )
        setOverlayHandler(async () => {
            // La espera va en la barra de progreso y no en un diálogo: el diálogo
            // se podía cerrar, dejaba JUGAR a la vista y un clic arrancaba una
            // segunda descarga encima de la primera.
            toggleOverlay(false)
            toggleLaunchArea(true)
            // Antes de reintentar por el mismo camino se prueba la ruta directa,
            // tanto si el fallo fue de red como de certificado: reintentar por
            // donde ya ha fallado no arregla un bloqueo del operador.
            const clave = scMensajeDescarga(err)
            const candidato = clave === 'landing.launch.errDescargaSinRespuesta'
                || clave === 'landing.launch.errDescargaCertificado'
            if(candidato && scCambiosRutaDirecta < SC_MAX_CAMBIOS_RUTA){
                setLaunchDetails(Lang.queryJS('landing.dlAsync.rutaAlternativa'))
                await scIntentarRutaDirecta(err)
            }
            dlAsync(!scModoReparacion)
        })
        setDismissHandler(copiar)
    } else {
        setOverlayContent(
            Lang.queryJS('landing.launch.failureTitle'),
            desc,
            Lang.queryJS('landing.launch.copiarInforme'),
            Lang.queryJS('landing.launch.okay')
        )
        setOverlayHandler(copiar)
        setDismissHandler(() => toggleOverlay(false))
    }

    scTipoAviso('error')
    toggleOverlay(true, true)
    toggleLaunchArea(false)
}

/**
 * Hace que la opción de pantalla completa del launcher mande de verdad.
 *
 * El launcher solo pasaba "--fullscreen" cuando estaba ACTIVADA; al desactivarla
 * no forzaba nada, así que si el jugador había pulsado F11 alguna vez, Minecraft
 * guardaba fullscreen:true en su configuración y seguía abriendo a pantalla
 * completa ignorando el ajuste. Aquí se escribe el valor correcto antes de
 * lanzar (el juego está cerrado, así que es el momento seguro).
 */
function scAplicarPantallaCompleta(){
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const ruta = nodePath.join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '', 'options.txt')
        if(!nodeFs.existsSync(ruta)){
            return // primera partida: lo creará el juego con los argumentos de lanzamiento
        }
        const deseado = 'fullscreen:' + (ConfigManager.getFullscreen() ? 'true' : 'false')
        const raw = nodeFs.readFileSync(ruta, 'utf8')
        const eol = raw.includes('\r\n') ? '\r\n' : '\n'
        const lineas = raw.split(/\r?\n/)
        // Fuera los saltos finales antes de tocar nada: si no, cada cambio
        // dejaría una línea en blanco más en el archivo.
        while(lineas.length > 0 && lineas[lineas.length - 1].trim() === ''){
            lineas.pop()
        }
        const i = lineas.findIndex(l => l.startsWith('fullscreen:'))
        if(i >= 0){
            if(lineas[i].trim() === deseado){
                return // ya coincide, no tocamos el archivo
            }
            lineas[i] = deseado
        } else {
            lineas.push(deseado)
        }
        nodeFs.writeFileSync(ruta, lineas.join(eol) + eol)
        loggerLanding.info('Pantalla completa ajustada a', deseado)
    } catch(e){
        loggerLanding.warn('No se pudo ajustar la pantalla completa', e)
    }
}

/**
 * Writes the automatic memory into the config when the toggle is on. Runs
 * before the pre-launch checks (they validate maxRAM against the PC) and again
 * just before building the process.
 *
 * @param {Object} serv Servidor (perfil) que se va a lanzar.
 */
function scAplicarRamAutomatica(serv){
    const id = serv?.rawServer?.id
    try {
        if(id != null && ConfigManager.getRamAuto(id)){
            const jvm = ScRendimiento.formatoJvm(ScRendimiento.ramAutomatica(serv.rawServer.javaOptions?.ram))
            if(ConfigManager.getMaxRAM(id) !== jvm || ConfigManager.getMinRAM(id) !== jvm){
                ConfigManager.setMaxRAM(id, jvm)
                ConfigManager.setMinRAM(id, jvm)
                ConfigManager.save()
                loggerLanding.info('RAM automática:', jvm)
            }
        }
    } catch(e){
        loggerLanding.warn('No se pudo calcular la RAM automática', e)
    }
}

/**
 * Justo antes de lanzar (juego cerrado): RAM automática y calidad pendiente.
 *
 * Con "RAM automática" la memoria se recalcula en cada arranque, así que se
 * adapta si el jugador amplía la RAM del PC o cambia de perfil. La calidad
 * elegida en Ajustes se queda pendiente si no se pudo escribir entonces
 * (juego abierto o primera partida sin options.txt) y se aplica aquí.
 *
 * @param {Object} serv Servidor (perfil) que se va a lanzar.
 */
function scAplicarRendimiento(serv){
    const id = serv.rawServer.id
    scAplicarRamAutomatica(serv)
    try {
        const nivel = ConfigManager.getCalidadPendiente(id)
        if(nivel != null){
            const inst = require('path').join(ConfigManager.getInstanceDirectory(), id)
            if(ScRendimiento.aplicarCalidad(inst, nivel)){
                ConfigManager.setCalidadPendiente(id, null)
                ConfigManager.save()
                loggerLanding.info('Calidad aplicada al arrancar:', nivel)
            }
        }
    } catch(e){
        loggerLanding.warn('No se pudo aplicar la calidad gráfica', e)
    }
    try {
        const pack = ScRendimiento.shaderPorDefecto(require('path').join(ConfigManager.getInstanceDirectory(), id))
        if(pack != null){
            loggerLanding.info('Shader por defecto para la tecla K (apagado):', pack)
        }
    } catch(e){
        loggerLanding.warn('No se pudo poner el shader por defecto', e)
    }
}

/**
 * Teclas de Cobblemon Extended Battle UI que vienen pisadas de fábrica.
 *
 * El mod registra V, ] y [ sin comprobar si están libres, y en nuestro pack:
 *   - V  la usa Simple Voice Chat (hablar), así que abrir el panel cortaba la voz
 *   - ]  la usan los ajustes de Xaero (en teclado español se ve como "+")
 *   - [  no choca, pero se mueve junto a la otra para que la pareja de tamaño
 *        de fuente quede en dos teclas contiguas y con el mismo sentido (< >)
 *
 * Las nuevas están libres en PRO y en LITE: se comprobaron contra los 145
 * keybinds que Minecraft escribe en options.txt con todos los mods cargados.
 * En teclado español ";" es la Ñ.
 */
const SC_TECLAS_EN_CONFLICTO = [
    { opcion: 'key_key.cobblemonextendedbattleui.toggle_panel',  porDefecto: 'key.keyboard.v',             nueva: 'key.keyboard.semicolon' },
    { opcion: 'key_key.cobblemonextendedbattleui.increase_font', porDefecto: 'key.keyboard.right.bracket', nueva: 'key.keyboard.period' },
    { opcion: 'key_key.cobblemonextendedbattleui.decrease_font', porDefecto: 'key.keyboard.left.bracket',  nueva: 'key.keyboard.comma' },
    // Crafting Tweaks: la K la usa Iris para encender los shaders y el TAB es la
    // lista de jugadores de vanilla. Sus otras 13 teclas vienen sin asignar y no
    // molestan a nadie.
    { opcion: 'key_key.craftingtweaks.compress_stack',           porDefecto: 'key.keyboard.k',             nueva: 'key.keyboard.grave.accent' },
    { opcion: 'key_key.craftingtweaks.refill_last_stack',        porDefecto: 'key.keyboard.tab',           nueva: 'key.keyboard.insert' },
    // Simple Voice Chat: el mute venía en la M, encima del resumen de Pokémon de
    // Cobblemon y del mapa de Xaero; y el desconectar en la N, donde la distribución
    // pone el mapa. Las dos se usan en mundo, así que chocaban de verdad.
    { opcion: 'key_key.mute_microphone',                    porDefecto: 'key.keyboard.m',             nueva: 'key.keyboard.f6' },
    { opcion: 'key_key.disable_voice_chat',                 porDefecto: 'key.keyboard.n',             nueva: 'key.keyboard.f7' },
    // La O la compartían cuatro: ocultar party de Cobblemon se queda, el resto se van.
    { opcion: 'key_key.jei.toggleOverlay',                  porDefecto: 'key.keyboard.o',             nueva: 'key.keyboard.f9' },
    { opcion: 'key_key.too_many_entities.toggle_mod',       porDefecto: 'key.keyboard.o',             nueva: 'key.keyboard.f12' },
    // Emotecraft abre la rueda de emotes con la B, que Xaero usaba para crear un
    // punto de ruta. La B se queda para los emotes; el punto de ruta va a Inicio,
    // que no usa ningún mod del pack (ni como tecla ni leyendo el teclado).
    { opcion: 'key_gui.xaero_new_waypoint',                 porDefecto: 'key.keyboard.b',             nueva: 'key.keyboard.home' },
    // Simple Voice Chat 2.6.17 registers push-to-talk WITHOUT a key (InputConstants.UNKNOWN) and starts in
    // push-to-talk mode, so nobody could talk. Bloq Mayús is free in PRO and LITE (no keybind, no mod reads it).
    { opcion: 'key_key.push_to_talk',                       porDefecto: 'key.keyboard.unknown',       nueva: 'key.keyboard.caps.lock' },
    // Shulker Preview (PRO) also takes the V, the key of Simple Voice Chat's menu: Minecraft gives a key to only one
    // action, so V did nothing for voice chat. The preview moves to F4 (free; no mod reads it).
    { opcion: 'key_open_shulker',                           porDefecto: 'key.keyboard.v',             nueva: 'key.keyboard.f4' },
    // Revisión de teclas del 02-11 (docs/TECLAS-MODS.md): CinematicZoom (PRO) usa la C, la misma que «guardar
    // barra» de vanilla, y se queda la tecla; guardar barra (solo creativo) pasa al 0, libre en todos los perfiles.
    { opcion: 'key_key.saveToolbarActivator',               porDefecto: 'key.keyboard.c',             nueva: 'key.keyboard.0' },
    // Item Zoomer (PRO) venía en la Z, que es ampliar el minimapa de Xaero (el mapa manda). Pasa a la Ç
    // (backslash en GLFW), que no usa ningún mod.
    { opcion: 'key_key.itemzoomer.toggle_zoom',             porDefecto: 'key.keyboard.z',             nueva: 'key.keyboard.backslash' }
]

/**
 * Reasigna esas teclas en instalaciones que ya existen.
 *
 * options.txt se descarga de la distribución SIN hash, o sea que solo se
 * instala la primera vez y nunca se sobrescribe. Cambiar el valor que enviamos
 * arregla a los jugadores nuevos, pero quien ya haya arrancado el juego tiene
 * la V guardada para siempre. Esto lo corrige una única vez, y solo si la
 * tecla sigue siendo la de fábrica: si el jugador la había cambiado él, no se
 * le toca. El marcador evita volver a corregir a quien decida ponerla de vuelta.
 */
function scCorregirTeclasEnConflicto(){
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '')
        const ruta = nodePath.join(dir, 'options.txt')
        if(!nodeFs.existsSync(ruta)){
            return // instalación nueva: ya le llegan bien desde la distribución
        }

        const marcador = nodePath.join(dir, '.sc-teclas-auto.json')
        let yaHechas = []
        if(nodeFs.existsSync(marcador)){
            yaHechas = JSON.parse(nodeFs.readFileSync(marcador, 'utf8'))
        }
        const pendientes = SC_TECLAS_EN_CONFLICTO.filter(t => !yaHechas.includes(t.opcion))
        if(pendientes.length === 0){
            return
        }

        const raw = nodeFs.readFileSync(ruta, 'utf8')
        const eol = raw.includes('\r\n') ? '\r\n' : '\n'
        const lineas = raw.split(/\r?\n/)
        while(lineas.length > 0 && lineas[lineas.length - 1].trim() === ''){
            lineas.pop()
        }

        let cambios = false
        for(const t of pendientes){
            const i = lineas.findIndex(l => l.startsWith(t.opcion + ':'))
            // The player already put the new key on another action: leave both alone (no new clash).
            if(lineas.some(l => l.startsWith('key_') && !l.startsWith(t.opcion + ':') && l.slice(l.indexOf(':') + 1).trim() === t.nueva)){
                yaHechas.push(t.opcion)
                cambios = true
                continue
            }
            if(i < 0){
                // Aún no ha arrancado con el mod: se deja puesta ya la buena.
                lineas.push(t.opcion + ':' + t.nueva)
            } else if(lineas[i].slice(t.opcion.length + 1).trim() === t.porDefecto){
                lineas[i] = t.opcion + ':' + t.nueva
            } else {
                yaHechas.push(t.opcion) // la eligió el jugador, se respeta
                cambios = true
                continue
            }
            yaHechas.push(t.opcion)
            cambios = true
            loggerLanding.info('Tecla reasignada:', t.opcion, '->', t.nueva)
        }

        if(cambios){
            nodeFs.writeFileSync(ruta, lineas.join(eol) + eol)
            nodeFs.writeFileSync(marcador, JSON.stringify(yaHechas))
        }
    } catch(e){
        loggerLanding.warn('No se pudieron corregir las teclas en conflicto', e)
    }
}

/**
 * Apaga el narrador una única vez en instalaciones que ya existen (Felix 27-11).
 *
 * Hasta el 27-11 el options.txt de la distribución no llevaba narrator:0 ni
 * onboardAccessibility:false: la primera partida abría la pantalla de
 * accesibilidad de Minecraft, que enciende el narrador, y nuestros menús de
 * FancyMenu no tienen su botón, así que muchos se quedaron con él para siempre.
 * Las instalaciones nuevas ya vienen bien de la distribución. El marcador hace
 * que, si el jugador lo vuelve a encender él (Ctrl+B), se le respete.
 */
function scApagarNarradorUnaVez(){
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '')
        const ruta = nodePath.join(dir, 'options.txt')
        const marcador = nodePath.join(dir, '.sc-narrador-auto')
        if(!nodeFs.existsSync(ruta) || nodeFs.existsSync(marcador)){
            return
        }
        const raw = nodeFs.readFileSync(ruta, 'utf8')
        const eol = raw.includes('\r\n') ? '\r\n' : '\n'
        const lineas = raw.split(/\r?\n/)
        const i = lineas.findIndex(l => l.startsWith('narrator:'))
        if(i >= 0 && lineas[i].slice('narrator:'.length).trim() !== '0'){
            lineas[i] = 'narrator:0'
            nodeFs.writeFileSync(ruta, lineas.join(eol))
            loggerLanding.info('Narrador apagado (una sola vez)')
        }
        nodeFs.writeFileSync(marcador, '1')
    } catch(e){
        loggerLanding.warn('No se pudo apagar el narrador', e)
    }
}

/**
 * Ajuste único de Distant Horizons en PRO (ver scdhajuste.js). Con el juego
 * abierto no se toca: DH reescribe su fichero al cerrarse.
 */
function scAjustarDistantHorizonsUnaVez(){
    if(sc$juegoAbierto()){
        return
    }
    try {
        const nodePath = require('path')
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '')
        if(require('./assets/js/scdhajuste').aplicarUnaVez(dir)){
            loggerLanding.info('Distant Horizons ajustado (una sola vez)')
        }
    } catch(e){
        loggerLanding.warn('No se pudo ajustar Distant Horizons', e)
    }
}

/**
 * Comprobaciones previas al arranque. Detectan las causas más habituales antes
 * de que el juego falle con un error incomprensible.
 *
 * @returns {boolean} true si se puede continuar.
 */
function scComprobacionesPrevias(){
    const os = require('os')
    const serv = ConfigManager.getSelectedServer()
    // Validate the memory that will really be used.
    scAplicarRamAutomatica(DistroAPI.distribution?.getServerById(serv))
    try {
        const bytesDe = ram => {
            const m = /^(\d+(?:\.\d+)?)([MG])$/i.exec(String(ram).trim())
            return m == null ? null : parseFloat(m[1]) * (m[2].toUpperCase() === 'G' ? 1073741824 : 1048576)
        }
        // RAM puesta a mano por encima de lo que tiene el equipo (6 SC-08 en 23-26/10,
        // normalmente un ajuste traído de otro PC o un perfil copiado): en vez de parar,
        // se pasa a RAM automática, que siempre deja margen a Windows, y se le dice.
        // Solo si la automática sí cabe; si ni la mínima cabe, sigue el error de siempre.
        const servObj = DistroAPI.distribution?.getServerById(serv)
        const pedida = bytesDe(ConfigManager.getMaxRAM(serv))
        if(pedida != null && pedida > os.totalmem() * 0.92 && servObj != null && !ConfigManager.getRamAuto(serv)){
            const auto = ScRendimiento.ramAutomatica(servObj.rawServer.javaOptions?.ram)
            if(auto * 1073741824 <= os.totalmem() * 0.92){
                ConfigManager.setRamAuto(serv, true)
                ConfigManager.save()
                scAplicarRamAutomatica(servObj)
                loggerLanding.warn(`RAM asignada (${(pedida / 1073741824).toFixed(1)} GB) mayor que la del equipo: paso a RAM automática.`)
                // Solo para contar cuántos lo necesitan; al jugador no le sale error.
                scEnviarAvisoError(SC_ERR.RAM, null, { x: 'autoajustada' })
                if(typeof scMostrarAviso === 'function'){
                    scMostrarAviso({
                        clave: 'ram-ajustada',
                        kicker: Lang.queryJS('landing.launch.ramAjustadaKicker'),
                        titulo: Lang.queryJS('landing.launch.ramAjustadaTitulo'),
                        texto: Lang.queryJS('landing.launch.ramAjustadaTexto')
                            .replace('{antes}', (pedida / 1073741824).toFixed(1))
                            .replace('{ahora}', ScRendimiento.formatoGb(auto))
                    })
                }
            }
        }
        const maxRAM = ConfigManager.getMaxRAM(serv)
        const bytes = bytesDe(maxRAM)
        if(bytes != null){
            // La JVM no arranca si pide más memoria de la que hay físicamente.
            if(bytes > os.totalmem() * 0.92){
                const gb = b => (b / 1073741824).toFixed(1)
                scFalloArranque(
                    SC_ERR.RAM,
                    Lang.queryJS('landing.launch.errRam')
                        .replace('{asignada}', gb(bytes))
                        .replace('{total}', gb(os.totalmem())),
                    new Error(`maxRAM=${maxRAM} totalmem=${os.totalmem()}`)
                )
                return false
            }
        }
    } catch(e){
        loggerLanding.warn('No se pudieron hacer las comprobaciones previas', e)
    }
    return true
}

// Margen que se pide además de lo que hay que descargar: logs, cachés del juego,
// mundos de un jugador y lo que Windows necesita para no ir ahogado.
const SC_DISCO_MARGEN = 512 * 1048576

/**
 * Comprueba que caben `bytesPendientes` (más SC_DISCO_MARGEN) en el disco de datos.
 * Con el disco lleno la descarga moría a medias con un ENOSPC, o con un fichero
 * truncado que luego no pasaba el hash, y el jugador no sabía por qué. Solo se pide
 * lo que de verdad falta por bajar: con todo descargado no se bloquea a nadie por
 * tener el disco justo.
 *
 * @param {number} bytesPendientes Lo que se va a escribir.
 * @returns {boolean} true si cabe (o si no se pudo medir).
 */
function scHayEspacioPara(bytesPendientes){
    if(!(bytesPendientes > 0)){
        return true
    }
    try {
        const nodeFs = require('fs')
        const nodePath = require('path')
        // En una instalación nueva la carpeta de datos aún no existe: se mide la
        // primera carpeta existente hacia arriba, que está en el mismo disco.
        let dir = ConfigManager.getDataDirectory()
        while(!nodeFs.existsSync(dir) && nodePath.dirname(dir) !== dir){
            dir = nodePath.dirname(dir)
        }
        const st = nodeFs.statfsSync(dir)
        const libre = st.bavail * st.bsize
        const necesario = bytesPendientes + SC_DISCO_MARGEN
        if(libre < necesario){
            const gb = b => (b / 1073741824).toFixed(2)
            scFalloArranque(
                SC_ERR.DISCO,
                Lang.queryJS('landing.launch.errDisco', {
                    libre: gb(libre),
                    necesario: gb(necesario),
                    ruta: sc$escapeHtml(dir)
                }),
                new Error(`libre=${libre} necesario=${necesario} pendiente=${bytesPendientes} dir=${dir}`)
            )
            return false
        }
    } catch(e){
        loggerLanding.warn('No se pudo comprobar el espacio libre en disco', e)
    }
    return true
}

/**
 * Si sigue abierto un Minecraft lanzado en una sesión anterior del launcher, lo
 * dice y devuelve true, en vez de lanzar un segundo juego. Ver scjuegoabierto.js.
 */
async function scAvisarJuegoPrevioAbierto(){
    const pid = await ScJuegoAbierto.juegoPrevioAbiertoAsync()
    if(pid == null){
        return false
    }
    loggerLanding.info(`Hay un juego abierto de una sesión anterior (PID ${pid}): no se lanza otro.`)
    setOverlayContent(
        Lang.queryJS('landing.launch.juegoAbiertoTitulo'),
        Lang.queryJS('landing.launch.juegoAbiertoTexto'),
        Lang.queryJS('landing.launch.okay')
    )
    setOverlayHandler(() => toggleOverlay(false))
    setDismissHandler(null)
    toggleOverlay(true)
    toggleLaunchArea(false)
    return true
}

/* System (Java) Scan */

/**
 * Asynchronously scan the system for valid Java installations.
 * 
 * @param {boolean} launchAfter Whether we should begin to launch after scanning. 
 */
async function asyncSystemScan(effectiveJavaOptions, launchAfter = true){

    setLaunchDetails(Lang.queryJS('landing.systemScan.checking'))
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
 * mirrored on descargas.servidorcobblemon.es/java by servidor/sc-java-cdn.py
 * with its SHA-256. Some players' networks block Adoptium or GitHub (where
 * Adoptium's files live); this is tried first and Adoptium stays as fallback.
 *
 * @returns {Promise<Object|null>} Asset in helios-core's shape, or null.
 */
async function scJavaDesdeCdn(major, dataDir){
    if(process.platform !== 'win32' || process.arch !== 'x64'){
        return null
    }
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 8000)
    try {
        const res = await fetch(`https://${distroManager.SC_HOST_PRINCIPAL}/java/manifest.json?t=${Date.now()}`, { signal: ctrl.signal, cache: 'no-store' })
        if(!res.ok){
            throw new Error('HTTP ' + res.status)
        }
        // El JRE (49 MB, 146 MB instalado) antes que el JDK (205 MB, 329 MB): el juego
        // no usa nada que solo traiga el JDK (22-10-2026). `windows-x64` sigue siendo el
        // JDK para los launchers anteriores, y sirve de reserva si el JRE no está publicado.
        const porMajor = (await res.json())?.[String(major)]
        const info = porMajor?.['windows-x64-jre'] ?? porMajor?.['windows-x64']
        if(info == null || !/^[\w.+-]+\.zip$/.test(info.name) || !/^[0-9a-f]{64}$/.test(info.sha256) || !(info.size > 0)){
            return null
        }
        return {
            url: `https://${distroManager.SC_HOST_PRINCIPAL}/java/${info.name}`,
            size: info.size,
            id: info.name,
            hash: info.sha256,
            algo: 'sha256',
            path: require('path').join(dataDir, 'runtime', process.arch, info.name)
        }
    } catch(err){
        loggerLanding.warn('Java desde nuestro servidor no disponible, se usará Adoptium.', err)
        return null
    } finally {
        clearTimeout(t)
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

    const newJavaExec = await extractJdk(asset.path)

    // Extraction complete, remove the loading from the OS progress bar.
    remote.getCurrentWindow().setProgressBar(-1)
    clearInterval(extractListener)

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

// Keep reference to Minecraft Process
let proc
// Is DiscordRPC enabled
let hasRPC = false
// Joined server regex
// Change this if your server uses something different.
const GAME_JOINED_REGEX = /\[.+\]: Sound engine started/
const GAME_LAUNCH_REGEX = /^\[.+\]: (?:MinecraftForge .+ Initialized|ModLauncher .+ starting: .+|Loading Minecraft .+ with Fabric Loader .+)$/
const MIN_LINGER = 5000

// ---------------------------------------------------------------------------
// Modo conexión lenta · para redes que se caen al descargar
// ---------------------------------------------------------------------------

// Descargas a la vez. helios-core usa 15, y en routers de operadora flojos, PLC o
// repetidores eso satura la red hasta tumbarla: a un jugador se le caían el cable Y
// el wifi cada vez que el launcher descargaba (24-09-2026). Bajarlo a todos haría
// lenta la descarga de quien no tiene el problema, así que el modo lento se activa
// SOLO en el PC donde se detecta un corte, y se recuerda allí.
// El número lo lee el parche de tools/parche-helios.js (postinstall).
const SC_PARALELAS_NORMAL = 15
const SC_PARALELAS_LENTO = 3
// Pasado este tiempo sin cortes se vuelve a probar a toda velocidad: la red del
// jugador puede haber cambiado (otro router, otra casa).
const SC_MODO_LENTO_CADUCA_MS = 30 * 24 * 3600 * 1000

function scRutaModoLento(){
    return require('path').join(ConfigManager.getLauncherDirectory(), 'sc-conexion.json')
}

/** ¿Este PC descarga en modo lento? */
function scModoLento(){
    try {
        const d = JSON.parse(require('fs').readFileSync(scRutaModoLento(), 'utf8'))
        return d.lento === true && (Date.now() - (d.desde || 0)) < SC_MODO_LENTO_CADUCA_MS
    } catch(_e){
        return false
    }
}

function scActivarModoLento(motivo){
    try {
        require('fs').writeFileSync(scRutaModoLento(),
            JSON.stringify({ lento: true, desde: Date.now(), motivo: String(motivo).slice(0, 300) }))
    } catch(e){
        loggerLanding.warn('No se pudo guardar el modo conexión lenta', e)
    }
}

/**
 * ¿El fallo de descarga es un corte de la red del jugador (y no un 404, un disco
 * lleno o un antivirus)? El rechazo de FullRepair es un objeto plano del proceso
 * hijo, así que se mira el texto completo con scErrorLegible.
 */
function scEsCorteDeRed(err){
    return /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|EHOSTUNREACH|ECONNABORTED|EPIPE|socket hang up|RequestError|ReadError|TimeoutError|timed out/i
        .test(scErrorLegible(err))
}

// ---------------------------------------------------------------------------
// Arranque rápido · caché de validación (1.7.0)
// ---------------------------------------------------------------------------

// Cada arranque recalculaba el MD5/SHA1 de ~1,43 GB uno a uno: 20 s en frío en un
// i9 y 29-72 s en los PC de los jugadores (medido el 24-09-2026), aunque no hubiera
// cambiado nada. El parche de helios-core (tools/parche-helios.js) guarda, tras un
// hash correcto, tamaño + fecha + hash esperado de cada fichero en este JSON, y en
// el siguiente arranque da por bueno lo que no se ha tocado sin volver a leerlo.
// Si la distribución cambia el hash esperado de un fichero, se vuelve a comprobar.
const SC_HASH_PARALELOS = 6

function scRutaCacheValidacion(){
    return require('path').join(ConfigManager.getLauncherDirectory(), 'sc-cache-validacion.json')
}

/**
 * Tira la caché para que el siguiente arranque compruebe todos los ficheros de
 * verdad. Se llama tras cualquier fallo (del arranque o del juego) y al reparar:
 * un fichero dañado sin cambiar de tamaño ni de fecha (disco, antivirus) solo lo
 * caza un hash completo.
 */
function scInvalidarCacheValidacion(motivo){
    try {
        require('fs').rmSync(scRutaCacheValidacion(), { force: true })
        loggerLanding.info(`Caché de validación descartada (${motivo}): el próximo arranque lo comprueba todo.`)
    } catch(e){
        loggerLanding.warn('No se pudo borrar la caché de validación', e)
    }
}

// Hasta julio de 2026 se pre-sembraba en downloads/ una copia del pack que enviaba
// el servidor (132,6 MB) para no descargarla al entrar. Ya no sirve: el servidor
// no manda pack y sc-lockserver lo rechaza. La distribución ha dejado de incluirla;
// aquí se borra la copia que quedó en las instalaciones existentes.
const SC_PACK_PRESEMBRADO_VIEJO = 'downloads/ce0f53b6-1e61-3bde-976e-6a11df44e5f5'

function scBorrarPackPresembradoViejo(serv){
    try {
        // Si la distribución publicada aún lo lista, NO se borra: se volvería a
        // descargar en cada arranque (132 MB) hasta que se publique la nueva.
        const listado = (function buscar(mods){
            return mods.some(m => (m.rawModule.artifact.path || '').replace(/\\/g, '/').startsWith(SC_PACK_PRESEMBRADO_VIEJO)
                || (m.hasSubModules() && buscar(m.subModules)))
        })(serv.modules)
        if(listado){
            return
        }
        const dir = require('path').join(ConfigManager.getInstanceDirectory(), serv.rawServer.id, SC_PACK_PRESEMBRADO_VIEJO)
        if(require('fs').existsSync(dir)){
            require('fs').rmSync(dir, { recursive: true, force: true })
            loggerLanding.info('Borrada la copia vieja pre-sembrada del pack del servidor: ' + dir)
        }
    } catch(e){
        loggerLanding.warn('No se pudo borrar el pack pre-sembrado viejo', e)
    }
}

// ---------------------------------------------------------------------------
// Progreso real mientras carga el juego (1.7.0)
// ---------------------------------------------------------------------------

// Entre pulsar JUGAR y entrar pasan 60-120 s y la ventana del juego está en negro
// casi todo el rato (la pantalla de carga de Mojang, oscurecida). Estos hitos salen
// del registro del juego y se pintan en la barra del launcher para que se vea que
// avanza. Van en orden y solo se avanza: una línea que coincide con un hito ya
// pasado (p. ej. "Loaded 72 berry models" después de los modelos) no hace retroceder.
const SC_HITOS_CARGA = [
    { re: /Loading Minecraft .+ with Fabric Loader/, clave: 'hitoMods', pct: 10 },
    { re: /Reloading ResourceManager/, clave: 'hitoRecursos', pct: 35 },
    { re: /Sound engine started/, clave: 'hitoTexturas', pct: 55 },
    { re: /Loading animations/, clave: 'hitoAnimaciones', pct: 65 },
    { re: /Loaded \d+ animations/, clave: 'hitoModelos', pct: 80 },
    { re: /Loaded \d+ models/, clave: 'hitoPokemon', pct: 90 }
]
// "Connecting to <host>, <puerto>" es el final: el juego ya está en el menú y entra.
// Se excluye el "Connecting to voice chat server" del chat de voz.
const SC_HITO_CONECTANDO = /Connecting to (?!voice chat)\S+, ?\d+/
// Si el juego llega a cargar recursos pero nunca se conecta (autoconnect apagado,
// servidor caído), no se deja la barra puesta para siempre.
const SC_HITO_MARGEN_MS = 180 * 1000

// Barra progresiva entre hitos (1.7.1). Fase 0 = de abrir el juego al primer hito; la
// fase k+1 empieza en el hito k. Cada fase va de SC_FASES_PCT[k] a SC_FASES_PCT[k+1].
const SC_FASES_PCT = [0, 10, 35, 55, 65, 80, 90, 100]
// Duración esperada de cada fase la primera vez (ms). Medida en PCs de jugadores
// (i3-10105F, i3-4150) y en el i9 del owner: un punto intermedio realista.
const SC_FASES_MS_DEFECTO = [8000, 25000, 30000, 12000, 18000, 6000, 8000]
const SC_FASES_CLAVE = 'scDuracionesCarga'

/** Duraciones aprendidas de las cargas anteriores de ESTE PC (o las de por defecto). */
function scDuracionesFases(){
    try {
        const g = JSON.parse(localStorage.getItem(SC_FASES_CLAVE) || 'null')
        if(Array.isArray(g) && g.length === SC_FASES_MS_DEFECTO.length && g.every(n => typeof n === 'number' && n > 0)){
            return g
        }
    } catch(e) { /* sin almacenamiento: por defecto */ }
    return SC_FASES_MS_DEFECTO.slice()
}

/** Media móvil con lo medido en esta carga (solo las fases que se midieron enteras). */
function scGuardarDuracionesFases(medidas){
    try {
        const d = scDuracionesFases()
        for(let k = 0; k < d.length; k++){
            const m = medidas[k]
            if(typeof m === 'number' && m > 500 && m < 10 * 60 * 1000){
                d[k] = Math.round(d[k] * 0.4 + m * 0.6)
            }
        }
        localStorage.setItem(SC_FASES_CLAVE, JSON.stringify(d))
    } catch(e) { /* no es crítico */ }
}

/**
 * Porcentaje dentro de la fase según el tiempo que lleva: avanza a ritmo constante
 * hasta el 90 % del tramo en el tiempo esperado y después frena poco a poco sin llegar
 * nunca al siguiente hito (ese solo lo marca el juego). Así no se para ni se adelanta.
 */
function scPctEnFase(fase, transcurridoMs, esperadoMs){
    const desde = SC_FASES_PCT[fase], hasta = SC_FASES_PCT[fase + 1]
    const e = Math.max(1000, esperadoMs)
    let f
    if(transcurridoMs <= e){
        f = 0.9 * transcurridoMs / e
    } else {
        f = 0.9 + 0.09 * (1 - Math.exp(-(transcurridoMs - e) / e))
    }
    return desde + (hasta - desde) * f
}

// Sin respuesta del servidor de descargas en este tiempo se arranca con la
// distribución que ya hay en memoria (la que cargó el preloader).
const SC_DISTRO_REFRESCO_MS = 15000

/**
 * El preloader fija las carpetas de DistroAPI una sola vez, al abrir el launcher. Si
 * el jugador cambia la carpeta de datos en Ajustes y pulsa JUGAR sin reiniciar, la
 * reparación descargaba en la carpeta nueva y luego se leía el JSON de Fabric de la
 * vieja: SC-03 con ENOENT en .helioslauncher\common\versions (informe de 16-10).
 * Se alinean con la configuración y se rehacen las rutas de la distribución cargada.
 */
function scAlinearCarpetasDistro(logger){
    const common = ConfigManager.getCommonDirectory()
    const instancias = ConfigManager.getInstanceDirectory()
    if(DistroAPI.commonDir === common && DistroAPI.instanceDir === instancias){
        return
    }
    logger.info(`Carpeta de datos cambiada: ${DistroAPI.commonDir} -> ${common}`)
    DistroAPI.commonDir = common
    DistroAPI.instanceDir = instancias
    if(DistroAPI.distribution != null){
        const { HeliosDistribution } = require('helios-core/common')
        DistroAPI.distribution = new HeliosDistribution(DistroAPI.distribution.rawDistribution, common, instancias)
    }
}

/**
 * Equivale a DistroAPI.refreshDistributionOrFallback(), pero con tiempo máximo y
 * sin efectos tardíos. Con un Promise.race sobre el refresco de helios, la respuesta
 * que llegaba DESPUÉS del límite seguía escribiendo distribution.json y la copia en
 * memoria mientras el arranque seguía con la anterior: el proceso de reparación (que
 * lee el disco) podía validar otra versión de la que se iba a lanzar. Aquí solo se
 * descarga en la carrera; escribir en disco y en memoria se hace únicamente si la
 * respuesta llega a tiempo. Una respuesta tardía se descarta.
 *
 * @returns {Promise<HeliosDistribution|null>}
 */
async function scRefrescarDistribucion(logger){
    scAlinearCarpetasDistro(logger)
    if(DistroAPI.isDevMode()){
        // En desarrollo helios solo lee la copia local: no hay red que esperar.
        return DistroAPI.refreshDistributionOrFallback()
    }
    const AGOTADO = Symbol('agotado')
    let temporizador
    const agotado = new Promise(resolve => {
        temporizador = setTimeout(() => resolve(AGOTADO), SC_DISTRO_REFRESCO_MS)
    })
    const remota = await Promise.race([
        DistroAPI.pullRemote().then(r => r.data).catch(() => null),
        agotado
    ])
    clearTimeout(temporizador)

    if(remota === AGOTADO){
        logger.warn(`La distribución no responde en ${SC_DISTRO_REFRESCO_MS / 1000} s: se usa la que ya estaba cargada.`)
        if(DistroAPI.distribution != null){
            return DistroAPI.distribution
        }
        try {
            return await DistroAPI.getDistributionLocalLoadOnly()
        } catch(_e){
            return null
        }
    }

    // Lo mismo que hace helios: con respuesta se guarda en disco; sin ella, la copia local.
    let raw = remota
    if(raw != null){
        await DistroAPI.writeDistributionToDisk(raw)
    } else {
        raw = await DistroAPI.pullLocal()
        if(raw == null){
            logger.warn('Failed to refresh distribution, falling back to current load (if exists).')
            return DistroAPI.distribution
        }
    }
    const { HeliosDistribution } = require('helios-core/common')
    DistroAPI.rawDistribution = raw
    DistroAPI.distribution = new HeliosDistribution(raw, DistroAPI.commonDir, DistroAPI.instanceDir)
    return DistroAPI.distribution
}

/**
 * Prepara y lanza el juego. Es un envoltorio de scDlAsyncInterno: varios sitios
 * la llaman sin await (Reintentar, reparar un módulo, el reintento en modo lento o
 * por la ruta directa), y un rechazo ahí era un unhandledrejection con la barra de
 * progreso puesta para siempre y sin botón de JUGAR.
 */
// Renueva la sesión premium antes de lanzar (ver la llamada en dlAsync). false = no se
// lanza: o Microsoft la rechazó (validateSelectedAccount ya pide volver a entrar) o no se
// pudo renovar y ya está caducada, y entrar así solo daría el aviso SC-PREMIUM. La espera
// máxima (20 s) la pone AuthManager.validateSelected (Codex, 25-10).
async function scSesionLista() {
    const salida = {}
    const val = await validateSelectedAccount(60 * 60 * 1000, salida)
    if(val === false || val === undefined) {
        loggerLanding.warn('La sesión de Microsoft ya no vale: se pide volver a iniciar sesión.')
        return false
    }
    const acc = ConfigManager.getSelectedAccount()
    if(acc != null && acc.type === 'microsoft' && Date.now() >= acc.expiresAt) {
        const detalle = salida.fallo || 'sin datos'
        loggerLanding.warn(`No se pudo renovar la sesión de Microsoft (${detalle}) y ya está caducada: no se lanza.`)
        // Botón para entrar de nuevo con Microsoft sin pasar por Ajustes → Cuenta (06-11: el
        // jugador solo tenía «Cerrar» y no sabía qué hacer). La cuenta NO se quita antes: el
        // login nuevo la sobrescribe (mismo uuid) y si lo cancela sigue como estaba. El detalle
        // (paso · código) sale en el aviso para que una captura de soporte ya diga qué falló.
        setOverlayContent(Lang.queryJS('landing.sesion.title'),
            Lang.queryJS('landing.sesion.desc', { detalle: sc$escapeHtml(detalle) }),
            Lang.queryJS('landing.sesion.reentrar'), Lang.queryJS('landing.sesion.cerrar'))
        setOverlayHandler(() => {
            toggleOverlay(false)
            loginOptionsViewOnLoginSuccess = VIEWS.landing
            loginOptionsViewOnLoginCancel = VIEWS.landing
            loginOptionsViewOnCancel = VIEWS.landing
            loginOptionsViewCancelHandler = null
            loginOptionsCancelEnabled(true)
            loginOptionMicrosoft.click()
        })
        setDismissHandler(null)
        toggleOverlay(true, true)
        return false
    }
    return true
}

/**
 * Lo que hace el launcher cuando se cierra el juego, en vivo o al reabrirse tras una partida que
 * terminó con él cerrado (resultado del vigilante, scRevisarPartidasCerradas).
 */
function scTrasCerrarJuego({ code, juegoArranco, salida, perfil, inicioPartida }){
    // Juego cerrado con error (en el arranque o a media partida): el
    // siguiente arranque hashea todo, por si el fallo es un fichero dañado
    // que la caché de validación daría por bueno.
    if(code !== 0){
        scInvalidarCacheValidacion('el juego se cerró con código ' + code)
    }
    // Si el juego murió ANTES de llegar a conectar y con error,
    // hay que explicarlo: antes simplemente volvía el botón JUGAR
    // y el jugador se quedaba sin saber qué había pasado.
    if(code !== 0 && !juegoArranco){
        // Solo ficheros de fallo de ESTE intento (revisión de Codex: un hs_err de hace
        // 4 minutos convertía un OutOfMemoryError de ahora en SC-12).
        scAnalizarCierreDelJuego(code, salida, inicioPartida)
        return
    }
    // Se cerró con error a media partida: aviso anónimo (SC-90) con la pista del crash report.
    const cerradoFuera = SC_CODIGOS_CERRADO_FUERA.has(code)
    if(cerradoFuera){
        loggerLanding.info(`Juego terminado por Windows (código ${code}): no es un fallo.`)
    }
    const cierre = code !== 0 && !cerradoFuera ? scAvisoCrashPartida(code, perfil, inicioPartida) : null
    // Partida jugada: si acabó sin memoria (o sin pack por falta de memoria), ofrecer un perfil más ligero.
    const ofrecido = scOfrecerPerfilMasLigero(false, perfil, inicioPartida)
    if(!ofrecido && cierre != null){
        if(SC_CODIGOS_NATIVOS.has(code)){
            // Cierre de golpe (driver o superposición): explicarlo en vez de callar.
            scDialogoCierreNativo(code, cierre.hsErr.dll)
        } else if(cierre.propios.length > 0 && SC_RE_NO_CASA.test(cierre.crash)){
            // Algo no casa y tiene mods propios: decirle cuáles. Ya contó como SC-90.
            scDialogoModsPropios(cierre.propios, new Error(cierre.crash.slice(0, 3000)), { sinAviso: true })
        }
    }
}

/** Actividad de Discord ya traducida, para el vigilante (no tiene Lang). */
function scDatosDiscord(gen, serv){
    return {
        clientId: gen.clientId,
        actividad: {
            details: Lang.queryJS('discord.waiting'),
            state: Lang.queryJS('discord.state', { shortId: serv.shortId }),
            largeImageKey: serv.largeImageKey,
            largeImageText: serv.largeImageText,
            smallImageKey: gen.smallImageKey,
            smallImageText: gen.smallImageText
        },
        textos: {
            cargando: Lang.queryJS('landing.discord.loading'),
            unido: Lang.queryJS('landing.discord.joined'),
            uniendose: Lang.queryJS('landing.discord.joining')
        }
    }
}

/**
 * Lanza el juego con el vigilante si se puede.
 * @returns {Promise<{juego: ?Object, errorJava: ?Error}>} juego null = lanzar directo (seguro: el
 * vigilante no dejó ningún Java vivo); errorJava = Java no arrancó, como el 'error' de spawn.
 */
async function scLanzarConVigilante(pb, serv, discord, extra){
    if(process.platform !== 'win32' || !ConfigManager.getVigilante()){
        return { juego: null, errorJava: null }
    }
    let prep
    try {
        // Antes de que nazca: index.js mira ahí si hay un vigilante vivo antes de instalar una
        // actualización (la carpeta de datos se puede cambiar en Ajustes).
        ipcRenderer.send('sc-vigilante-carpeta', ConfigManager.getInstanceDirectory())
        prep = pb.preparar()
        const juego = await ScVigilante.lanzar(Object.assign({}, prep, extra, {
            instancias: ConfigManager.getInstanceDirectory(),
            servidorId: serv.rawServer.id,
            discord
        }))
        loggerLanding.info('Juego lanzado por el vigilante (pid ' + juego.pid + ').')
        return { juego, errorJava: null }
    } catch(err){
        if(err.errorJava === true){
            return { juego: null, errorJava: err }
        }
        // Sin constancia de que no quedó ningún Java de este intento, lanzar directo podría abrir
        // dos Minecraft: mejor un fallo de arranque (lo recoge el catch de dlAsync).
        if(err.sinVigilante !== true){
            throw err
        }
        loggerLanding.warn('Vigilante no disponible: el juego se lanza directo.', err)

        // pb.build() extrae otra vez las nativas en una carpeta nueva.
        if(prep != null && prep.tempNativePath){
            require('fs').rm(prep.tempNativePath, { recursive: true, force: true }, () => {})
        }
        return { juego: null, errorJava: null }
    }
}

/**
 * Con el juego cargado: con vigilante, el launcher se cierra entero (~25 MB en vez de ~520 MB);
 * sin él, a la bandeja como antes. Si el vigilante no confirma, también a la bandeja.
 */
async function scApartarPorJuego(juego){
    if(juego.vigilante === true){
        try {
            await juego.cargadoConfirmado
            // Antes de pedirlo: si el juego se cierra mientras tanto, ese cierre ya no es de esta
            // instancia (el vigilante lo guarda y reabre el launcher).
            juego.saliendo = true
            await juego.saliendoPorJuego()
            if(proc === juego){
                loggerLanding.info('Partida cargada: el launcher se cierra; el vigilante lo reabrirá al terminar.')
                ipcRenderer.send('sc-ventana-juego', 'cerrar-por-juego')
                return
            }
        } catch(e){
            juego.saliendo = false
            loggerLanding.warn('El vigilante no confirmó: el launcher se queda en la bandeja.', e)
        }
    }
    if(proc === juego){
        ipcRenderer.send('sc-ventana-juego', 'ocultar')
    }
}

/**
 * Partidas que terminaron con el launcher cerrado (vigilante). La caché se invalida en el acto;
 * el aviso, solo el de la última y cuando la pantalla esté libre (como scPreguntarAbrirConWindows).
 */
let scPartidasPendientes = []
function scRevisarPartidasCerradas(intentos = 0){
    if(intentos === 0){
        let nuevas = []
        try {
            nuevas = ScVigilante.reclamarResultados(ConfigManager.getInstanceDirectory())
        } catch(e){
            loggerLanding.warn('No se pudieron leer las partidas cerradas del vigilante.', e)
        }
        for(const r of nuevas){
            loggerLanding.info(`Partida terminada con el launcher cerrado: código ${r.code}, cargó=${r.juegoArranco}.`)
            if(r.code !== 0){
                scInvalidarCacheValidacion('el juego se cerró con código ' + r.code + ' (launcher cerrado)')
            }
        }
        if(nuevas.length === 0){
            return
        }
        // Solo se explica la última; las anteriores quedan cerradas ya (su caché, invalidada).
        for(const r of nuevas.slice(0, -1)){
            ScVigilante.terminarResultado(ConfigManager.getInstanceDirectory(), r.runId)
        }
        scPartidasPendientes = [nuevas[nuevas.length - 1]]
    }
    if(scPartidasPendientes.length === 0){
        return
    }
    if(isOverlayVisible() || getCurrentView() !== VIEWS.landing || proc != null){
        // Sin aviso todavía: la reclamación se queda y, si el launcher se cierra antes, el
        // siguiente arranque la recupera (su pid ya no vive).
        if(intentos < 90){
            setTimeout(() => scRevisarPartidasCerradas(intentos + 1), 2000)
        }
        return
    }
    const r = scPartidasPendientes.pop()
    try {
        const arranco = r.juegoArranco === true
        // El análisis de un fallo de arranque lee informes y Java del perfil SELECCIONADO: si el
        // jugador cambió de perfil, leería los de otro. Entonces solo queda en el log.
        if(!arranco && r.code !== 0 && r.perfil !== ConfigManager.getSelectedServer()){
            loggerLanding.info(`Fallo de arranque de ${r.perfil} sin explicar: el perfil seleccionado ya es otro.`)
        } else {
            // La invalidación de la caché ya se hizo arriba; repetirla no cuesta nada.
            scTrasCerrarJuego({ code: r.code, juegoArranco: arranco, salida: String(r.salida || ''), perfil: r.perfil, inicioPartida: r.inicioPartida })
        }
    } catch(e){
        loggerLanding.error('Fallo al explicar una partida cerrada.', e)
    }
    ScVigilante.terminarResultado(ConfigManager.getInstanceDirectory(), r.runId)
}
// El vigilante reabrió el launcher que ya estaba abierto (reabierto a mano durante la partida).
ipcRenderer.on('sc-tras-juego', () => scRevisarPartidasCerradas())
// index.js necesita saber dónde mira el vigilante para no instalar actualizaciones con él vivo.
ipcRenderer.send('sc-vigilante-carpeta', ConfigManager.getInstanceDirectory())

async function dlAsync(login = true) {

    try {
        // Los reintentos automáticos también pasan por aquí: si mientras tanto se ha
        // descubierto un juego abierto de otra sesión, no se lanza un segundo.
        if(login && await scAvisarJuegoPrevioAbierto()){
            return
        }
        await scDlAsyncInterno(login)
    } catch(err) {
        LoggerUtil.getLogger('LaunchSuite').error('Fallo no controlado preparando el arranque', err)
        remote.getCurrentWindow().setProgressBar(-1)
        scFalloArranque(SC_ERR.JVM, Lang.queryJS('landing.launch.errGenerico'), err, true)
    }
}

async function scDlAsyncInterno(login = true) {

    // Login parameter is temporary for debug purposes. Allows testing the validation/downloads without
    // launching the game.

    const loggerLaunchSuite = LoggerUtil.getLogger('LaunchSuite')

    // Intento nuevo: la línea TLS del informe solo debe hablar de este.
    scTlsCache = null

    setLaunchDetails(Lang.queryJS('landing.dlAsync.loadingServerInfo'))

    let distro

    try {
        // Una conexión colgada (no cortada) no devuelve nunca: sin límite el botón se
        // quedaba en "Cargando información del servidor" para siempre.
        distro = await scRefrescarDistribucion(loggerLaunchSuite)
        if(distro == null){
            throw new Error('No distribution loaded')
        }
        // Si en esta sesión ya se cambió a la ruta directa, se mantiene: el
        // refresco acaba de escribir la copia con las URLs normales, y el proceso
        // que descarga la lee de disco. Ver scActivarRutaDirecta.
        if(scRutaDirectaActiva){
            scActivarRutaDirecta()
        }
        scRutaUltimoIntento = scRutaDirectaActiva ? 'directa' : 'normal'
        onDistroRefresh(distro)
        // New distribution: record what changed in the modpack (novedades.js).
        if(typeof scRevisarModpack === 'function'){
            scRevisarModpack()
        }
        // The pending "modpack update" notice is now downloading (avisos.js).
        if(typeof scModpackAlDia === 'function'){
            scModpackAlDia()
        }
    } catch(err) {
        loggerLaunchSuite.error('Unable to refresh distribution index.', err)
        scFalloArranque(SC_ERR.DISTRO, Lang.queryJS('landing.launch.errDistro'), new Error('No distribution index'))
        return
    }

    const serv = distro.getServerById(ConfigManager.getSelectedServer())
    if(serv == null){
        // El servidor elegido ya no está en la distribución (id renombrado o lista
        // vacía): sin esto reventaba más abajo con un TypeError sin explicación.
        scFalloArranque(SC_ERR.DISTRO, Lang.queryJS('landing.launch.errDistro'),
            new Error(`Server ${ConfigManager.getSelectedServer()} not in distribution`))
        return
    }

    if(login) {
        if(ConfigManager.getSelectedAccount() == null){
            loggerLanding.error('You must be logged into an account.')
            // Sin esto el jugador volvía a la pantalla principal SIN botón de
            // JUGAR: la barra de progreso ya estaba puesta y nadie la quitaba.
            // Desde la 1.16.18 no se le manda a buscar Ajustes → Cuenta (2 jugadores
            // en un día se quedaron en este error): se le lleva directo a iniciar
            // sesión y, al terminar, vuelve aquí para pulsar JUGAR. El aviso
            // anónimo se sigue contando para ver si baja.
            scEnviarAvisoError(SC_ERR.CUENTA, null, { x: 'sincuenta' })
            toggleLaunchArea(false)
            loginOptionsCancelEnabled(true)
            loginOptionsViewOnLoginSuccess = VIEWS.landing
            loginOptionsViewOnLoginCancel = VIEWS.landing
            loginOptionsViewOnCancel = VIEWS.landing
            switchView(getCurrentView(), VIEWS.loginOptions)
            return
        }
    }

    setLaunchDetails(Lang.queryJS('landing.dlAsync.pleaseWait'))
    toggleLaunchArea(true)
    setLaunchPercentage(0, 100)

    const fullRepairModule = new FullRepair(
        ConfigManager.getCommonDirectory(),
        ConfigManager.getInstanceDirectory(),
        ConfigManager.getLauncherDirectory(),
        ConfigManager.getSelectedServer(),
        DistroAPI.isDevMode()
    )

    // El proceso hijo hereda estas variables: el parche de helios-core decide con
    // ellas cuántas descargas abre a la vez y cuánto insiste tras un corte.
    const scLento = scModoLento()
    if(scLento){
        loggerLaunchSuite.info(`Modo conexión lenta: ${SC_PARALELAS_LENTO} descargas a la vez.`)
    }
    fullRepairModule.spawnReceiver({
        SC_DESCARGAS_PARALELAS: String(scLento ? SC_PARALELAS_LENTO : SC_PARALELAS_NORMAL),
        SC_MODO_LENTO: scLento ? '1' : '0',
        // Caché de validación y hash en paralelo (tools/parche-helios.js).
        SC_CACHE_VALIDACION: scRutaCacheValidacion(),
        SC_HASH_PARALELOS: String(SC_HASH_PARALELOS)
    })

    // Cuando falla la verificación o la descarga, helios-core avisa por IPC y el
    // proceso hijo sale con código 1 justo después. Ese fallo ya lo gestiona su
    // catch, que además puede estar buscando otra ruta: pintar aquí SC-05 tapaba
    // el reintento con un falso "antivirus o disco lleno" y dejaba JUGAR a la
    // vista mientras la descarga seguía por detrás. El orden está garantizado: el
    // aviso y el cierre son eventos distintos, y el catch pone la marca en la
    // microtarea del rechazo, antes de que llegue el cierre.
    let scFalloGestionado = false

    fullRepairModule.childProcess.on('error', (err) => {
        // Falso SC-05 (24-25/10, 11 avisos con ERR_IPC_DISCONNECTED, siempre detrás de un
        // SC-03): el receptor manda su error y sale con process.exit(1) en el acto, y
        // helios-core llama a disconnect() al recibirlo; si el canal ya se había cerrado,
        // Node lo avisa con este 'error'. El fallo real ya lo enseña el catch (SC-03/SC-04)
        // y una muerte de verdad la cuenta el 'close' de abajo: pintar aquí SC-05 tapaba
        // el diálogo útil con «antivirus o disco lleno».
        if(err && (err.code === 'ERR_IPC_DISCONNECTED' || err.code === 'ERR_IPC_CHANNEL_CLOSED')){
            loggerLaunchSuite.warn('Canal con el proceso de reparación ya cerrado: ' + err.code)
            return
        }
        loggerLaunchSuite.error('Error during launch', err)
        scFalloArranque(SC_ERR.REPARACION, Lang.queryJS('landing.launch.errReparacion'), err)
    })
    fullRepairModule.childProcess.on('close', (code, _signal) => {
        if(code !== 0 && !scFalloGestionado){
            loggerLaunchSuite.error(`Full Repair Module exited with code ${code}, assuming error.`)
            scFalloArranque(SC_ERR.REPARACION, Lang.queryJS('landing.launch.errReparacion'), new Error(`Full Repair Module exited with code ${code}`))
        }
    })

    // Bytes que faltan por bajar: los manda el receptor parcheado (parche-helios.js, 5)
    // en el mismo mensaje que el número de ficheros. Este listener va antes que el de
    // verifyFiles, así que el valor ya está puesto cuando este resuelve.
    let scBytesPendientes = null
    fullRepairModule.childProcess.on('message', (m) => {
        if(m != null && m.response === 'validateComplete' && typeof m.scBytesPendientes === 'number'){
            scBytesPendientes = m.scBytesPendientes
        }
    })

    loggerLaunchSuite.info('Validating files.')
    setLaunchDetails(Lang.queryJS('landing.dlAsync.validatingFileIntegrity'))
    let invalidFileCount = 0
    try {
        invalidFileCount = await fullRepairModule.verifyFiles(percent => {
            setLaunchPercentage(percent)
        })
        setLaunchPercentage(100)
    } catch (err) {
        scFalloGestionado = true
        loggerLaunchSuite.error('Error during file validation.')
        scFalloArranque(SC_ERR.VERIFICACION, Lang.queryJS('landing.launch.errVerificacion'), err, true)
        return
    }
    

    if(invalidFileCount > 0 && !scHayEspacioPara(scBytesPendientes)) {
        scFalloGestionado = true
        try { fullRepairModule.destroyReceiver() } catch(_e){ /* ya había salido */ }
        return
    }

    if(invalidFileCount > 0) {
        loggerLaunchSuite.info('Downloading files.')
        setLaunchDetails(Lang.queryJS('landing.dlAsync.downloadingFiles'))
        setLaunchPercentage(0)
        scDlInicio(scBytesPendientes)
        try {
            await fullRepairModule.download(percent => {
                setDownloadPercentage(percent)
            })
            setDownloadPercentage(100)
            scDlFin()
        } catch(err) {
            scDlFin()
            scFalloGestionado = true
            loggerLaunchSuite.error('Error during file download.')
            // Corte de la red del jugador en modo normal: se pasa a modo lento y se
            // reintenta solo. Va ANTES que la ruta directa porque es lo más común
            // (router saturado) y no requiere cambiar de host. Si en modo lento
            // vuelve a fallar, sigue el camino de siempre.
            if(!scModoLento() && scEsCorteDeRed(err)){
                loggerLaunchSuite.warn('Corte de red durante la descarga: activo el modo conexión lenta y reintento.')
                scActivarModoLento(scErrorLegible(err))
                try { fullRepairModule.destroyReceiver() } catch(_e){ /* ya había salido */ }
                setLaunchDetails(Lang.queryJS('landing.dlAsync.modoLento'))
                // Unos segundos para que el router se recupere antes de volver a pedir.
                await new Promise(r => setTimeout(r, 5000))
                dlAsync(login)
                return
            }
            // Antes de ensenar nada se intenta salir sola por la ruta directa: si
            // es un bloqueo del operador (paquetes tirados o certificado
            // suplantado) el jugador ni se entera. Es el mismo camino que el
            // boton Reintentar: una descarga nueva desde cero.
            setLaunchDetails(Lang.queryJS('landing.dlAsync.rutaAlternativa'))
            if(await scIntentarRutaDirecta(err)){
                loggerLaunchSuite.info('Reintentando la descarga por la ruta directa.')
                dlAsync(login)
                return
            }
            scFalloArranque(SC_ERR.DESCARGA, scExplicacionDescarga(err), err, true)
            return
        }
    } else {
        loggerLaunchSuite.info('No invalid files, skipping download.')
    }

    // Remove download bar.
    remote.getCurrentWindow().setProgressBar(-1)

    fullRepairModule.destroyReceiver()

    setLaunchDetails(Lang.queryJS('landing.dlAsync.preparingToLaunch'))

    const mojangIndexProcessor = new MojangIndexProcessor(
        ConfigManager.getCommonDirectory(),
        serv.rawServer.minecraftVersion)
    const distributionIndexProcessor = new DistributionIndexProcessor(
        ConfigManager.getCommonDirectory(),
        distro,
        serv.rawServer.id
    )

    // Leer los JSON de versión ya descargados. Fuera de try/catch, un fichero que
    // falta o está dañado dejaba la barra puesta sin diálogo ni código.
    let modLoaderData
    let versionData
    try {
        modLoaderData = await distributionIndexProcessor.loadModLoaderVersionJson(serv)
        // El proceso de verificación acaba de descargar el manifiesto de versiones de
        // Mojang y de dejar el version.json comprobado en disco. getVersionJson() lo
        // volvía a pedir a Mojang (segunda petición por arranque, sin tiempo máximo):
        // se lee la copia local y solo si falta se hace lo de siempre.
        try {
            versionData = await mojangIndexProcessor.loadVersionJson(serv.rawServer.minecraftVersion, null)
        } catch(e){
            loggerLaunchSuite.warn('Sin version.json local; se pide a Mojang.', e)
            versionData = await mojangIndexProcessor.getVersionJson()
        }
    } catch(err) {
        loggerLaunchSuite.error('No se pudieron leer los datos de versión.', err)
        scFalloArranque(SC_ERR.VERIFICACION, Lang.queryJS('landing.launch.errVerificacion'), err, true)
        return
    }

    scBorrarPackPresembradoViejo(serv)

    if(login) {
        // SC-PREMIUM (Felix 25-10): la sesión premium solo se renovaba al abrir el launcher.
        // Con el launcher abierto más de 24 h el juego salía con ella caducada y el servidor
        // rechazaba la entrada. Se renueva aquí, justo antes de lanzar (tras las descargas, que
        // pueden tardar). Si Microsoft la rechaza, validateSelectedAccount pide volver a entrar.
        if(!(await scSesionLista())) {
            toggleLaunchArea(false)
            return
        }
        // sc$asegurarPackOficial (síncrona, justo antes de pb.build) necesita la lista
        // de oficiales al día para reponer lo que vació el juego.
        await sc$officialPackNames()
        const authUser = ConfigManager.getSelectedAccount()
        loggerLaunchSuite.info(`Sending selected account (${authUser.displayName}) to ProcessBuilder.`)
        let pb = new ProcessBuilder(serv, versionData, modLoaderData, authUser, remote.app.getVersion())
        setLaunchDetails(Lang.queryJS('landing.dlAsync.launchingGame'))

        // const SERVER_JOINED_REGEX = /\[.+\]: \[CHAT\] [a-zA-Z0-9_]{1,16} joined the game/
        const SERVER_JOINED_REGEX = new RegExp(`\\[.+\\]: \\[CHAT\\] ${authUser.displayName} joined the game`)

        // Se guarda la salida del juego para poder explicar por qué se cerró: sin
        // esto, un fallo temprano solo devolvía al botón JUGAR sin decir nada.
        //
        // ⚠ Se recoge de stdout Y de stderr. Minecraft manda su registro (log4j)
        // por STDOUT, así que escuchando solo stderr esto llegaba casi siempre
        // vacío y todo acababa en el SC-06 genérico aunque el mod hubiera dicho
        // el motivo con todas las letras. Sodium es el caso claro: avisa de que
        // el driver es incompatible, lo registra, y se cierra limpiamente sin
        // generar informe de fallo — esa línea del registro era la única pista y
        // la estábamos tirando.
        let scSalidaError = []
        let scJuegoArranco = false
        // Perfil y hora de esta partida, para revisar al cerrar SU latest.log (no el de otro perfil ni uno viejo).
        const scPerfilJugado = serv.rawServer.id
        const scInicioPartida = Date.now()

        const scAnotarSalida = function(data){
            scSalidaError.push(data)
            // stdout es mucho más hablador que stderr, así que se guarda más
            // margen; lo que importa siempre está al final.
            if(scSalidaError.length > 200){
                scSalidaError = scSalidaError.slice(-200)
            }
        }

        // La barra de estado se mantiene visible durante TODO el arranque del
        // juego (antes volvía al botón JUGAR a los pocos segundos y parecía
        // que no pasaba nada → la gente pulsaba JUGAR varias veces).
        let scHito = -1
        let scMargenHitos = null
        // Barra progresiva: fase actual, cuándo empezó, lo medido y el último % pintado.
        const scEsperado = scDuracionesFases()
        const scMedido = []
        let scFase = 0
        let scInicioFase = Date.now()
        let scPctPintado = 0
        let scAnimacion = null
        const scPinta = (pct) => {
            const p = Math.floor(pct)
            if(p > scPctPintado){
                scPctPintado = p
                setLaunchPercentage(p)
            }
        }
        const scPasaAFase = (fase) => {
            const ahora = Date.now()
            // Solo se aprende de una fase que termina en la siguiente (sin saltarse hitos).
            if(fase === scFase + 1){
                scMedido[scFase] = ahora - scInicioFase
            }
            scFase = fase
            scInicioFase = ahora
            scPinta(SC_FASES_PCT[fase])
        }
        const scParaAnimacion = () => {
            clearInterval(scAnimacion)
            scAnimacion = null
        }
        const onLoadComplete = () => {
            if(scJuegoArranco){
                return
            }
            scJuegoArranco = true
            // Con vigilante la decisión de carga es esta, la del renderer: se le pasa antes de
            // que el launcher se cierre, para que el diagnóstico al cerrar sea el mismo.
            if(proc != null && proc.vigilante === true){
                proc.cargadoConfirmado = proc.marcarCargado()
                proc.cargadoConfirmado.catch(e => loggerLaunchSuite.warn('El vigilante no confirmó la carga.', e))
            }
            // La partida cargó: lo que hay en disco funciona. Huella para detectar en el
            // próximo JUGAR lo que el antivirus se lleve entre medias (scborrados.js).
            ScBorrados.guardar(serv, ConfigManager.getJavaExecutable(serv.rawServer.id))
            clearTimeout(scMargenHitos)
            scParaAnimacion()
            if(scFase === SC_FASES_PCT.length - 2){
                scMedido[scFase] = Date.now() - scInicioFase
            }
            scGuardarDuracionesFases(scMedido)
            setLaunchPercentage(100)
            setLaunchDetails(Lang.queryJS('landing.dlAsync.doneEnjoyServer'))
            setTimeout(() => toggleLaunchArea(false), 3000)
            // The game window is up: out of the way until Minecraft closes.
            if(ConfigManager.getMinimizarAlJugar()){
                clearTimeout(scTimerOcultar)
                const procCargado = proc
                scTimerOcultar = setTimeout(() => {
                    if(proc != null && proc === procCargado){
                        scApartarPorJuego(procCargado)
                    }
                }, 1500)
            }
            if(hasRPC){
                DiscordWrapper.updateDetails(Lang.queryJS('landing.discord.loading'))
                proc.stdout.on('data', gameStateChange)
            }
            proc.stdout.removeListener('data', tempListener)
            proc.stderr.removeListener('data', gameErrorListener)
        }

        // Hitos reales del arranque leídos del log del juego (SC_HITOS_CARGA). El
        // final es "Connecting to": antes se daba por cargado en "Sound engine
        // started", que sale a mitad de la recarga de recursos, y el launcher decía
        // "¡Listo!" con 15-30 s de pantalla negra todavía por delante.
        const tempListener = function(data){
            data = data.trim()
            scAnotarSalida(data)
            if(SC_HITO_CONECTANDO.test(data)){
                setLaunchDetails(Lang.queryJS('landing.dlAsync.hitoConectando'))
                onLoadComplete()
                return
            }
            let nuevo = scHito
            for(let i = scHito + 1; i < SC_HITOS_CARGA.length; i++){
                if(SC_HITOS_CARGA[i].re.test(data)){
                    nuevo = i
                }
            }
            if(nuevo > scHito){
                scHito = nuevo
                scPasaAFase(nuevo + 1)
                setLaunchDetails(Lang.queryJS('landing.dlAsync.' + SC_HITOS_CARGA[nuevo].clave))
                // Red de seguridad: si tras el último hito no llega la conexión,
                // se cierra la barra como hacía antes.
                clearTimeout(scMargenHitos)
                scMargenHitos = setTimeout(onLoadComplete, SC_HITO_MARGEN_MS)
            }
        }

        // Listener for Discord RPC.
        const gameStateChange = function(data){
            data = data.trim()
            if(SERVER_JOINED_REGEX.test(data)){
                DiscordWrapper.updateDetails(Lang.queryJS('landing.discord.joined'))
            } else if(GAME_JOINED_REGEX.test(data)){
                DiscordWrapper.updateDetails(Lang.queryJS('landing.discord.joining'))
            }
        }

        const gameErrorListener = function(data){
            data = data.trim()
            scAnotarSalida(data)
            if(data.indexOf('Could not find or load main class net.minecraft.launchwrapper.Launch') > -1){
                loggerLaunchSuite.error('Game launch failed, LaunchWrapper was not downloaded properly.')
                scFalloArranque(SC_ERR.LAUNCHWRAPPER, Lang.queryJS('landing.launch.errLibrerias'), new Error('LaunchWrapper missing'))
            }
        }

        try {
            scAplicarRendimiento(serv)
            // La opción del launcher manda sobre lo que el juego tenga guardado.
            scAplicarPantallaCompleta()
            scCorregirTeclasEnConflicto()
            scApagarNarradorUnaVez()
            scAjustarDistantHorizonsUnaVez()
            scActivarPacksInternosDeMods()
            sc$quitarPacksScViejos()
            sc$asegurarPackOficial()

            // Build Minecraft process. En Windows el padre del juego es el vigilante, para que el
            // launcher pueda cerrarse entero durante la partida (docs/PLAN-VIGILANTE.md).
            const scDiscord = distro.rawDistribution.discord != null && serv.rawServer.discord != null
            const scLanzado = await scLanzarConVigilante(pb, serv, scDiscord ? scDatosDiscord(distro.rawDistribution.discord, serv.rawServer.discord) : null,
                { reConectando: SC_HITO_CONECTANDO, reServidorUnido: SERVER_JOINED_REGEX, reJuegoUnido: GAME_JOINED_REGEX, perfil: scPerfilJugado, inicioPartida: scInicioPartida })
            if(scLanzado.errorJava != null){
                scAlFallarProceso(scLanzado.errorJava)
                return
            }
            proc = scLanzado.juego != null ? scLanzado.juego : pb.build()
            const scJuegoActual = proc
            // El juego sobrevive al launcher (launchDetached): se anota en disco para
            // reconocerlo si el launcher se reabre con él aún abierto.
            const scPid = proc.pid
            ScJuegoAbierto.anotar(scPid, serv.rawServer.id, proc.candado)
            proc.on('exit', () => ScJuegoAbierto.borrar(scPid))

            // Bind listeners to stdout.
            proc.stdout.on('data', tempListener)
            proc.stderr.on('data', gameErrorListener)

            setLaunchPercentage(0)
            setLaunchDetails(Lang.queryJS('landing.dlAsync.hitoAbriendo'))
            // Entre hitos la barra avanza sola según lo que suele tardar cada fase en este PC.
            scInicioFase = Date.now()
            scAnimacion = setInterval(() => {
                try {
                    if(scJuegoArranco || scFase >= SC_FASES_PCT.length - 1){
                        scParaAnimacion()
                        return
                    }
                    scPinta(scPctEnFase(scFase, Date.now() - scInicioFase, scEsperado[scFase]))
                } catch(e) {
                    scParaAnimacion()
                }
            }, 250)

            // Si el proceso ni siquiera llega a nacer (ejecutable de Java
            // borrado por el antivirus, permisos, ruta rota), Node avisa por
            // 'error' y NUNCA emite 'close'. Sin este listener el botón de
            // JUGAR no volvía nunca y la guarda anti doble clic bloqueaba
            // todos los intentos siguientes: el launcher quedaba inservible.
            proc.on('error', scAlFallarProceso)
            function scAlFallarProceso(err){
                loggerLaunchSuite.error('El proceso del juego no pudo arrancar.', err)
                scParaAnimacion()
                toggleLaunchArea(false)
                proc = null
                scJavaRoto('proceso', err).catch(e => {
                    loggerLanding.error('Fallo al reparar Java', e)
                    scFalloArranque(SC_ERR.JAVA_ROTO, Lang.queryJS('landing.launch.errJavaRoto'), e)
                })
            }

            // El vigilante murió con la partida quizá abierta: nadie avisará del cierre. JUGAR
            // sigue protegido por la marca de ScJuegoAbierto si el juego vive.
            proc.on('perdido', () => {
                loggerLaunchSuite.warn('Se perdió el vigilante del juego.')
                clearTimeout(scMargenHitos)
                scParaAnimacion()
                toggleLaunchArea(false)
                if(proc === scJuegoActual){
                    proc = null
                }
                clearTimeout(scTimerOcultar)
                ipcRenderer.send('sc-ventana-juego', 'restaurar')
            })

            // Si el juego muere o se cierra, restaurar el botón JUGAR.
            proc.on('close', (code, _signal, resultado) => {
                clearTimeout(scMargenHitos)
                scParaAnimacion()
                toggleLaunchArea(false)
                proc = null
                // Back from the tray if it was hidden for the game.
                clearTimeout(scTimerOcultar)
                ipcRenderer.send('sc-ventana-juego', 'restaurar')
                if(scJuegoActual.vigilante === true){
                    // Este launcher ya se está cerrando por el juego: el resultado lo explica el
                    // que reabra el vigilante.
                    if(scJuegoActual.saliendo === true){
                        return
                    }
                    // Un launcher reabierto a mano pudo reclamarlo antes: entonces lo explica él.
                    if(!ScVigilante.reclamarUno(ConfigManager.getInstanceDirectory(), scJuegoActual.runId)){
                        scJuegoActual.consumido()
                        return
                    }
                }
                // Con vigilante vale su salida: la del renderer pudo perder trozos en la cola del IPC.
                try {
                    scTrasCerrarJuego({
                        code,
                        juegoArranco: scJuegoArranco,
                        salida: resultado != null && typeof resultado.salida === 'string' ? resultado.salida : scSalidaError.join('\n'),
                        perfil: scPerfilJugado,
                        inicioPartida: scInicioPartida
                    })
                } finally {
                    if(scJuegoActual.vigilante === true){
                        ScVigilante.terminarResultado(ConfigManager.getInstanceDirectory(), scJuegoActual.runId)
                        scJuegoActual.consumido()
                    }
                }
            })


            // Init Discord Hook (con vigilante lo lleva él: sigue con el launcher cerrado).
            if(scDiscord && scJuegoActual.vigilante !== true){
                DiscordWrapper.initRPC(distro.rawDistribution.discord, serv.rawServer.discord)
                hasRPC = true
                proc.on('close', (code, signal) => {
                    loggerLaunchSuite.info('Shutting down Discord Rich Presence..')
                    DiscordWrapper.shutdownRPC()
                    hasRPC = false
                    proc = null
                })
            }

        } catch(err) {

            loggerLaunchSuite.error('Error during launch', err)
            scFalloArranque(SC_ERR.JVM, Lang.queryJS('landing.launch.errJvm'), err)

        }
    } else {
        // "Reparar archivos": every file was hashed and the bad ones downloaded again.
        loggerLaunchSuite.info('Reparación terminada.')
        scModoReparacion = false
        remote.getCurrentWindow().setProgressBar(-1)
        setLaunchPercentage(100)
        setLaunchDetails(Lang.queryJS('landing.sc2.repairDone'))
        setTimeout(() => toggleLaunchArea(false), 2500)
    }

}

/**
 * News Loading Functions
 */

// DOM Cache
const newsContent                   = document.getElementById('newsContent')
const newsArticleTitle              = document.getElementById('newsArticleTitle')
const newsArticleDate               = document.getElementById('newsArticleDate')
const newsArticleAuthor             = document.getElementById('newsArticleAuthor')
const newsArticleComments           = document.getElementById('newsArticleComments')
const newsNavigationStatus          = document.getElementById('newsNavigationStatus')
const newsArticleContentScrollable  = document.getElementById('newsArticleContentScrollable')
const nELoadSpan                    = document.getElementById('nELoadSpan')

// News slide caches.
let newsActive = false

/**
 * Show the news UI via a slide animation.
 * 
 * @param {boolean} up True to slide up, otherwise false. 
 */
function slide_(up){
    // The news view opens over the body while the header and footer stay, so the
    // section tabs keep working; CSS does the fade (see rediseno.css).
    const landingContainer = document.getElementById('landingContainer')
    const newsContainer = document.getElementById('newsContainer')
    landingContainer.classList.toggle('sc2NewsOpen', up)
    newsContainer.setAttribute('aria-hidden', up ? 'false' : 'true')
    // Opening the news closes the events and gallery views (eventos.js, novedades.js).
    if(up && typeof scCerrarVistasExtra === 'function'){
        scCerrarVistasExtra()
    }
    scMarcarPestana(up ? 'newsButton' : 'sc2TabJugar')
}

/** Marks the section tab that is showing (header of the landing). */
function scMarcarPestana(id){
    for(const t of document.querySelectorAll('#sc2Nav .sc2Tab')){
        if(t.id === id){
            t.setAttribute('aria-current', 'page')
        } else {
            t.removeAttribute('aria-current')
        }
    }
}

// Bind news button.
document.getElementById('newsButton').onclick = () => {
    // Only the visible part of the landing is reachable with Tab.
    if(newsActive){
        $('#lower *').removeAttr('tabindex')
        $('#newsContainer *').attr('tabindex', '-1')
    } else {
        $('#lower *').attr('tabindex', '-1')
        $('#newsContainer, #newsContainer *').removeAttr('tabindex')
        // The RSS news count as seen only when their tab opens (novedades.js decides the tab first).
        if(newsAlertShown && (typeof scPestanaNovedades === 'undefined' || scPestanaNovedades === 'noticias')){
            $('#newsButtonAlert').fadeOut(2000)
            newsAlertShown = false
            ConfigManager.setNewsCacheDismissed(true)
            ConfigManager.save()
        }
    }
    slide_(!newsActive)
    newsActive = !newsActive
}

// Array to store article meta.
let newsArr = null

// News load animation listener.
let newsLoadingListener = null

/**
 * Set the news loading animation.
 * 
 * @param {boolean} val True to set loading animation, otherwise false.
 */
function setNewsLoading(val){
    if(val){
        const nLStr = Lang.queryJS('landing.news.checking')
        let dotStr = '..'
        nELoadSpan.innerHTML = nLStr + dotStr
        newsLoadingListener = setInterval(() => {
            if(dotStr.length >= 3){
                dotStr = ''
            } else {
                dotStr += '.'
            }
            nELoadSpan.innerHTML = nLStr + dotStr
        }, 750)
    } else {
        if(newsLoadingListener != null){
            clearInterval(newsLoadingListener)
            newsLoadingListener = null
        }
    }
}

// Bind retry button.
newsErrorRetry.onclick = () => {
    $('#newsErrorFailed').fadeOut(250, () => {
        initNews()
        $('#newsErrorLoading').fadeIn(250)
    })
}

newsArticleContentScrollable.onscroll = (e) => {
    if(e.target.scrollTop > Number.parseFloat($('.newsArticleSpacerTop').css('height'))){
        newsContent.setAttribute('scrolled', '')
    } else {
        newsContent.removeAttribute('scrolled')
    }
}

/**
 * Reload the news without restarting.
 * 
 * @returns {Promise.<void>} A promise which resolves when the news
 * content has finished loading and transitioning.
 */
function reloadNews(){
    return new Promise((resolve, reject) => {
        $('#newsContent').fadeOut(250, () => {
            $('#newsErrorLoading').fadeIn(250)
            initNews().then(() => {
                resolve()
            })
        })
    })
}

let newsAlertShown = false

/**
 * Show the news alert indicating there is new news.
 */
function showNewsAlert(){
    newsAlertShown = true
    $(newsButtonAlert).fadeIn(250)
}

async function digestMessage(str) {
    const msgUint8 = new TextEncoder().encode(str)
    const hashBuffer = await crypto.subtle.digest('SHA-1', msgUint8)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    const hashHex = hashArray
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    return hashHex
}

/**
 * Initialize News UI. This will load the news and prepare
 * the UI accordingly.
 * 
 * @returns {Promise.<void>} A promise which resolves when the news
 * content has finished loading and transitioning.
 */
async function initNews(){

    setNewsLoading(true)

    const news = await loadNews()

    newsArr = news?.articles || null
    if(typeof scPonerDestacada === 'function'){
        scPonerDestacada(newsArr)
    }

    if(newsArr == null){
        // News Loading Failed
        setNewsLoading(false)

        await $('#newsErrorLoading').fadeOut(250).promise()
        await $('#newsErrorFailed').fadeIn(250).promise()

    } else if(newsArr.length === 0) {
        // No News Articles
        setNewsLoading(false)

        ConfigManager.setNewsCache({
            date: null,
            content: null,
            dismissed: false
        })
        ConfigManager.save()

        await $('#newsErrorLoading').fadeOut(250).promise()
        await $('#newsErrorNone').fadeIn(250).promise()
    } else {
        // Success
        setNewsLoading(false)

        const lN = newsArr[0]
        const cached = ConfigManager.getNewsCache()
        let newHash = await digestMessage(lN.content)
        let newDate = new Date(lN.pubDate)
        let isNew = false

        if(cached.date != null && cached.content != null){

            if(new Date(cached.date) >= newDate){

                // Compare Content
                if(cached.content !== newHash){
                    isNew = true
                    showNewsAlert()
                } else {
                    if(!cached.dismissed){
                        isNew = true
                        showNewsAlert()
                    }
                }

            } else {
                isNew = true
                showNewsAlert()
            }

        } else {
            isNew = true
            showNewsAlert()
        }

        if(isNew){
            ConfigManager.setNewsCache({
                date: newDate.getTime(),
                content: newHash,
                dismissed: false
            })
            ConfigManager.save()
        }

        const switchHandler = (forward) => {
            let cArt = parseInt(newsContent.getAttribute('article'))
            let nxtArt = forward ? (cArt >= newsArr.length-1 ? 0 : cArt + 1) : (cArt <= 0 ? newsArr.length-1 : cArt - 1)
    
            displayArticle(newsArr[nxtArt], nxtArt+1)
        }

        document.getElementById('newsNavigateRight').onclick = () => { switchHandler(true) }
        document.getElementById('newsNavigateLeft').onclick = () => { switchHandler(false) }
        await $('#newsErrorContainer').fadeOut(250).promise()
        displayArticle(newsArr[0], 1)
        await $('#newsContent').fadeIn(250).promise()
    }


}

/**
 * Add keyboard controls to the news UI. Left and right arrows toggle
 * between articles. If you are on the landing page, the up arrow will
 * open the news UI.
 */
document.addEventListener('keydown', (e) => {
    if(newsActive){
        if(e.key === 'ArrowRight' || e.key === 'ArrowLeft'){
            document.getElementById(e.key === 'ArrowRight' ? 'newsNavigateRight' : 'newsNavigateLeft').click()
        }
        // Interferes with scrolling an article using the down arrow.
        // Not sure of a straight forward solution at this point.
        // if(e.key === 'ArrowDown'){
        //     document.getElementById('newsButton').click()
        // }
    } else {
        if(getCurrentView() === VIEWS.landing){
            if(e.key === 'ArrowUp'){
                document.getElementById('newsButton').click()
            }
        }
    }
})

// ---------------------------------------------------------------------------
// Limpieza del HTML de las noticias
// ---------------------------------------------------------------------------

// El contenido de news.xml iba tal cual a innerHTML, y este renderer tiene Node
// (nodeIntegration): un <img onerror> o un <script> colado en el feed (web
// comprometida, error al publicar) ejecutaba código en el PC de cada jugador.
// Lista blanca sin dependencias: lo que no está aquí se quita.
const SC_NOTICIA_ETIQUETAS = new Set(['A', 'B', 'I', 'EM', 'STRONG', 'P', 'BR', 'UL', 'OL', 'LI',
    'H1', 'H2', 'H3', 'H4', 'IMG', 'SPAN', 'DIV'])
// Estas se quitan CON su contenido; el resto de etiquetas desconocidas se
// desenvuelven (se queda su texto).
const SC_NOTICIA_FUERA = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED',
    'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'META', 'BASE', 'LINK', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT'])
const SC_NOTICIA_ATRIBUTOS = new Set(['href', 'src', 'alt', 'title', 'class', 'style', 'width', 'height'])

/**
 * Devuelve la URL si es http(s) (o data:image si `imagen`), y '#' si no.
 * Bloquea javascript:, file:, data: de otro tipo y similares.
 */
function scUrlSegura(url, imagen){
    const u = String(url == null ? '' : url).trim()
    if(/^https?:\/\//i.test(u)){
        return u
    }
    if(imagen && /^data:image\/(png|jpe?g|gif|webp);/i.test(u)){
        return u
    }
    return '#'
}

function scLimpiarHtmlNoticia(html){
    // <template>: el contenido se parsea inerte, sin cargar imágenes ni ejecutar nada.
    const t = document.createElement('template')
    t.innerHTML = String(html == null ? '' : html)
    const limpiar = (padre) => {
        for(const nodo of Array.from(padre.childNodes)){
            if(nodo.nodeType === Node.COMMENT_NODE){
                nodo.remove()
                continue
            }
            if(nodo.nodeType !== Node.ELEMENT_NODE){
                continue
            }
            const tag = nodo.tagName.toUpperCase()
            if(SC_NOTICIA_FUERA.has(tag)){
                nodo.remove()
                continue
            }
            limpiar(nodo)
            if(!SC_NOTICIA_ETIQUETAS.has(tag)){
                nodo.replaceWith(...Array.from(nodo.childNodes))
                continue
            }
            for(const at of Array.from(nodo.attributes)){
                const nombre = at.name.toLowerCase()
                if(!SC_NOTICIA_ATRIBUTOS.has(nombre)){
                    nodo.removeAttribute(at.name)
                } else if(nombre === 'href' || nombre === 'src'){
                    nodo.setAttribute(at.name, scUrlSegura(at.value, nombre === 'src' && tag === 'IMG'))
                } else if(nombre === 'style' && /url\s*\(|expression|@import|behavior/i.test(at.value)){
                    nodo.removeAttribute(at.name)
                }
            }
        }
    }
    limpiar(t.content)
    const caja = document.createElement('div')
    caja.appendChild(t.content)
    return caja.innerHTML
}

/**
 * Display a news article on the UI.
 * 
 * @param {Object} articleObject The article meta object.
 * @param {number} index The article index.
 */
function displayArticle(articleObject, index){
    newsArticleTitle.innerHTML = sc$escapeHtml(articleObject.title)
    newsArticleTitle.href = scUrlSegura(articleObject.link, false)
    newsArticleAuthor.textContent = articleObject.author ? articleObject.author : ''
    newsArticleDate.textContent = articleObject.date
    newsArticleComments.innerHTML = sc$escapeHtml(articleObject.comments)
    newsArticleComments.href = scUrlSegura(articleObject.commentsLink, false)
    newsArticleContentScrollable.innerHTML = '<div id="newsArticleContentWrapper"><div class="newsArticleSpacerTop"></div>' + scLimpiarHtmlNoticia(articleObject.content) + '<div class="newsArticleSpacerBot"></div></div>'
    Array.from(newsArticleContentScrollable.getElementsByClassName('bbCodeSpoilerButton')).forEach(v => {
        v.onclick = () => {
            const text = v.parentElement.getElementsByClassName('bbCodeSpoilerText')[0]
            text.style.display = text.style.display === 'block' ? 'none' : 'block'
        }
    })
    // Imágenes con tope de alto, junto a su texto y ampliables (scnoticias.js, 1.16.12).
    if(typeof scPrepararNoticia === 'function'){
        scPrepararNoticia(newsArticleContentScrollable)
    }
    newsNavigationStatus.innerHTML = Lang.query('ejs.landing.newsNavigationStatus', {currentPage: index, totalPages: newsArr.length})
    newsContent.setAttribute('article', index-1)
}

/**
 * Load news information from the RSS feed specified in the
 * distribution index.
 */
async function loadNews(){

    const distroData = await DistroAPI.getDistribution()
    if(!distroData.rawDistribution.rss) {
        loggerLanding.debug('No RSS feed provided.')
        return null
    }

    const promise = new Promise((resolve, reject) => {
        
        const newsFeed = distroData.rawDistribution.rss
        const newsHost = new URL(newsFeed).origin + '/'
        $.ajax({
            url: newsFeed,
            success: (data) => {
                const items = $(data).find('item')
                const articles = []

                for(let i=0; i<items.length; i++){
                // JQuery Element
                    const el = $(items[i])

                    // Resolve date. Our feed publishes the day at 00:00 UTC, so no time.
                    const date = new Date(el.find('pubDate').text()).toLocaleDateString('es-ES', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'})

                    // Our feed has no comments; show the count only if a feed sends one.
                    const nComments = el.find('slash\\:comments').text()
                    const comments = nComments ? nComments + (nComments === '1' ? ' comentario' : ' comentarios') : ''

                    // Fix relative links in content. Our feed (news.xml) only has a plain
                    // <description>; without this fallback every article showed empty.
                    let content = el.find('content\\:encoded').text()
                    if(!content.trim()){
                        content = el.find('description').text().split(/\n\s*\n/)
                            .map(p => '<p>' + sc$escapeHtml(p.trim()) + '</p>').join('')
                    }
                    let regex = /src="(?!http:\/\/|https:\/\/)(.+?)"/g
                    let matches
                    while((matches = regex.exec(content))){
                        content = content.replace(`"${matches[1]}"`, `"${newsHost + matches[1]}"`)
                    }

                    let link   = el.find('link').text()
                    let title  = el.find('title').text()
                    let author = el.find('dc\\:creator').text()

                    // Generate article.
                    articles.push(
                        {
                            link,
                            title,
                            date,
                            // Raw RFC date: initNews compares it with the cache (the Spanish one does not parse).
                            pubDate: el.find('pubDate').text(),
                            // 1.16.1 · <category>destacada</category>: the landing card shows it before the server notes
                            guid: el.find('guid').text().trim(),
                            destacada: el.find('category').toArray().some(c => $(c).text().trim().toLowerCase() === 'destacada'),
                            author,
                            content,
                            comments,
                            commentsLink: link + '#comments'
                        }
                    )
                }
                resolve({
                    articles
                })
            },
            timeout: 2500
        }).catch(err => {
            resolve({
                articles: null
            })
        })
    })

    return await promise
}

// Pista de perfiles PRO/LITE: abre el mismo selector de servidor.
const profileHint = document.getElementById('profile_hint')
if(profileHint != null){
    // Memoria que usará el juego y, si el PC pide el otro perfil, la recomendación.
    const refreshProfileHint = () => {
        const sel = ConfigManager.getSelectedServer() || ''
        const nivel = ScRendimiento.nivelDePerfil(sel)
        let texto = Lang.queryJS({ pro: 'landing.sc2.profilePro', lite: 'landing.sc2.profileLite', superlite: 'landing.sc2.profileSuperLite' }[nivel])
        try {
            // Already loaded by the time the profile is shown (DistroAPI caches it).
            const serv = DistroAPI.distribution?.getServerById(sel)
            const ram = serv?.rawServer?.javaOptions?.ram
            if(ConfigManager.getRamAuto(sel)){
                texto = Lang.queryJS('landing.sc2.ramAuto', { gb: ScRendimiento.formatoGb(ScRendimiento.ramAutomatica(ram)) })
            } else {
                const max = String(ConfigManager.getMaxRAM(sel) || '')
                const gb = max.endsWith('M') ? Number(max.slice(0, -1)) / 1024 : Number.parseFloat(max)
                if(gb > 0){
                    texto = Lang.queryJS('landing.sc2.ramManual', { gb: ScRendimiento.formatoGb(gb) })
                }
            }
            // Only suggest a profile that exists in the distribution.
            const recId = ScRendimiento.perfilDisponible(DistroAPI.distribution?.servers || [])
            const rec = ScRendimiento.nivelDePerfil(recId)
            if(recId != null && rec !== nivel){
                texto += ' · ' + Lang.queryJS({ pro: 'landing.sc2.suggestPro', lite: 'landing.sc2.suggestLite', superlite: 'landing.sc2.suggestSuperLite' }[rec])
            }
        } catch(e){
            // Sin configuración de Java aún (primer arranque): se queda el texto del perfil.
        }
        profileHint.textContent = texto
    }
    window.scRefrescarPistaPerfil = refreshProfileHint
    refreshProfileHint()
    // Reengancha cuando cambie la seleccion (el texto del boton selector cambia al elegir).
    const selObserver = new MutationObserver(refreshProfileHint)
    selObserver.observe(document.getElementById('server_selection_button'), { childList: true, subtree: true })
}

// Toda la pildora de cuenta abre la gestion de cuentas.
const userContentChip = document.getElementById('user_content')
if(userContentChip != null){
    userContentChip.style.cursor = 'pointer'
    userContentChip.addEventListener('click', async e => {
        if(e.target && e.target.id === 'avatarOverlay'){ return }
        await prepareSettings()
        switchView(getCurrentView(), VIEWS.settings, 500, 500, () => {
            settingsNavItemListener(document.getElementById('settingsNavAccount'), false)
        })
    })
    userContentChip.addEventListener('keydown', e => {
        if(e.key === 'Enter' || e.key === ' '){
            e.preventDefault()
            userContentChip.click()
        }
    })
}

// "Jugar" closes the news view; the news card opens it.
document.getElementById('sc2TabJugar').addEventListener('click', () => {
    if(newsActive){
        document.getElementById('newsButton').click()
    }
    if(typeof scCerrarVistasExtra === 'function'){
        scCerrarVistasExtra()
    }
    scMarcarPestana('sc2TabJugar')
})
document.getElementById('sc2NewsCard').addEventListener('click', () => {
    if(!newsActive){
        document.getElementById('newsButton').click()
    }
    // 1.16.1 · a featured news item on the card opens on that very article
    const card = document.getElementById('sc2NewsCard')
    const i = Number(card.dataset.articulo)
    if(card.dataset.abre === 'noticias' && card.dataset.articulo !== '' && newsArr != null && newsArr[i] != null){
        displayArticle(newsArr[i], i + 1)
    }
})

/* ---- Reparar archivos y ZIP de soporte (1.10.0) ---------------------------- */

const ScSoporte = require('./assets/js/scsoporte')

let scComprobandoReparar = false
document.getElementById('sc2Repair').addEventListener('click', async e => {
    e.currentTarget.blur()
    if(scComprobandoReparar || scComprobandoJugar){
        return
    }
    if(scOcupado()){
        setOverlayContent(Lang.queryJS('landing.sc2.repair'), Lang.queryJS('landing.sc2.busy'), Lang.queryJS('landing.sc2.zipClose'))
        setOverlayHandler(() => toggleOverlay(false))
        toggleOverlay(true)
        return
    }
    // A game from another launcher session would keep files locked and rewrite them.
    scComprobandoReparar = true
    try {
        if(await scAvisarJuegoPrevioAbierto()){
            return
        }
    } finally {
        scComprobandoReparar = false
    }
    loggerLanding.info('Reparar archivos: comprobación completa pedida por el jugador.')
    scModoReparacion = true
    scInvalidarCacheValidacion('reparar archivos')
    setLaunchDetails(Lang.queryJS('landing.sc2.repairChecking'))
    toggleLaunchArea(true)
    setLaunchPercentage(0)
    dlAsync(false)
})

document.getElementById('sc2Zip').addEventListener('click', async e => {
    const boton = e.currentTarget
    boton.blur()
    boton.disabled = true
    try {
        const nodePath = require('path')
        const sel = ConfigManager.getSelectedServer() || ''
        let extra = []
        try {
            extra = [
                `RAM auto:  ${ConfigManager.getRamAuto(sel) ? 'si' : 'no'}`,
                `Calidad:   ${ConfigManager.getCalidad(sel) || '(sin elegir)'}${ConfigManager.getCalidadPendiente(sel) ? ' (pendiente: ' + ConfigManager.getCalidadPendiente(sel) + ')' : ''}`,
                `Ocultar al jugar: ${ConfigManager.getMinimizarAlJugar() ? 'si' : 'no'}`,
                `Pantalla completa: ${ConfigManager.getFullscreen() ? 'si' : 'no'}`
            ]
        } catch(_e){ /* configuración incompleta */ }
        const resumen = scInformeDiagnostico('SOPORTE', 'ZIP de soporte generado por el jugador (no es un error).')
            .replace('--- ERROR ---', extra.join('\n') + '\n\n--- NOTA ---')
        const { ruta, ficheros } = ScSoporte.crearZipSoporte({
            instancia: nodePath.join(ConfigManager.getInstanceDirectory(), sel),
            carpetaLogs: require('./assets/js/registro').rutaCarpeta,
            carpetaInformes: nodePath.join(ConfigManager.getDataDirectory(), 'informes'),
            resumen,
            destino: remote.app.getPath('downloads')
        })
        loggerLanding.info(`ZIP de soporte: ${ruta} (${ficheros.length} ficheros)`)
        setOverlayContent(
            Lang.queryJS('landing.sc2.zipTitle'),
            Lang.queryJS('landing.sc2.zipDesc', { nombre: sc$escapeHtml(nodePath.basename(ruta)) }),
            Lang.queryJS('landing.sc2.zipOpen'),
            Lang.queryJS('landing.sc2.zipClose')
        )
        setOverlayHandler(() => {
            shell.showItemInFolder(ruta)
            toggleOverlay(false)
        })
        setDismissHandler(() => toggleOverlay(false))
        toggleOverlay(true, true)
    } catch(err) {
        loggerLanding.error('No se pudo crear el ZIP de soporte', err)
        setOverlayContent(Lang.queryJS('landing.sc2.zip'), Lang.queryJS('landing.sc2.zipError'), Lang.queryJS('landing.sc2.zipClose'))
        setOverlayHandler(() => toggleOverlay(false))
        toggleOverlay(true)
    } finally {
        boton.disabled = false
    }
})