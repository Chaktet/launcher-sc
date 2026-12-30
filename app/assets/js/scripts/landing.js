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
const ScVigila                = require('./assets/js/scvigila')
const { validateSelectedJvm } = ScJava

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
        ScProgreso.close()
        launch_details.style.display = 'none'
        launch_content.style.display = 'inline-flex'
    }
    // The game close handler clears proc immediately after restoring this area.
    queueMicrotask(() => document.dispatchEvent(new Event('sc-launch-area')))
}

/**
 * Set the details text of the loading area.
 * 
 * @param {string} details The new text for the loading details.
 */
function setLaunchDetails(details, stage, repairOnly){
    launch_details_text.innerHTML = details
    ScProgreso.stage(stage, repairOnly)
}

/**
 * Set the value of the loading progress bar and display that value.
 *
 * @param {number} percent Percentage (0-100)
 */
function setLaunchPercentage(percent){
    const value = Number.isFinite(percent) ? Math.max(0, Math.min(100, percent)) : 0
    launch_progress.value = value
    const label = Math.trunc(value) + '%'
    if(launch_progress_label.textContent !== label) launch_progress_label.textContent = label
    document.getElementById('sc2ProgressFill').style.setProperty('--fraction', value / 100)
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
    if(b > 0 && b < 1048576) return Math.max(1, Math.round(b / 1024)) + ' KB'
    if(b > 0 && b < 10485760) return (b / 1048576).toFixed(1).replace(/\.0$/, '').replace('.', ',') + ' MB'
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

function scDlProgreso(percent, transfer){
    if(scDl.total == null){
        return
    }
    const ahora = Date.now()
    const hechos = scDl.total * Math.max(0, Math.min(100, percent)) / 100
    document.getElementById('sc2DlBytes').textContent = scFormatoBytes(hechos) + ' / ' + scFormatoBytes(scDl.total)
    // Preparing bytes can include disk copies, cached prefixes or decompressed
    // entries. Only wire bytes contribute to the transfer rate.
    const wire = Number.isSafeInteger(transfer?.network) ? transfer.network : hechos
    const mixed = transfer?.mixed === true
    const speed = document.getElementById('sc2DlSpeed')
    if(mixed){
        speed.textContent = wire >= 524288 ? Lang.queryJS('landing.sc2.downloaded', { size: scFormatoBytes(wire) })
            : Lang.queryJS('landing.sc2.reusing')
    }
    const dt = (ahora - scDl.ultT) / 1000
    if(dt < 1){
        return
    }
    const muestra = Math.max(0, wire - scDl.ultBytes) / dt
    scDl.vel = scDl.vel == null ? muestra : scDl.vel * 0.7 + muestra * 0.3
    scDl.ultT = ahora
    scDl.ultBytes = wire
    // The first seconds are mostly connection setup: wait for a stable figure.
    if(mixed || ahora - scDl.t0 < 3000 || !(scDl.vel > 0)){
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
function setDownloadPercentage(percent, transfer){
    remote.getCurrentWindow().setProgressBar(percent/100)
    setLaunchPercentage(percent)
    scDlProgreso(percent, transfer)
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
    if(scComprobandoJugar || (typeof scComprobandoReparar !== 'undefined' && scComprobandoReparar)
        || (typeof scInstalandoJava !== 'undefined' && scInstalandoJava)){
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
    } catch(err) {
        // Son comprobaciones de ayuda: si una falla, se juega igual. Sin este catch el clic en
        // JUGAR no hacía nada y no se decía nada (ticket #0415). El juego ya abierto lo vuelve a
        // mirar dlAsync antes de lanzar.
        loggerLanding.error('Fallo en las comprobaciones previas; se sigue con el arranque.', err)
        seguir = true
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
                    // El escaneo omite el Java incompleto. Se conserva hasta que haya una copia válida.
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

            setLaunchDetails(Lang.queryJS('landing.launch.pleaseWait'), 'Java', false)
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
    user_text.textContent = username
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

// The manifest's versioned IDs stay stable on disk. Only the goal is shown to players.
function scPriority(serv, detail = false){
    const id = serv?.rawServer?.id
    if(!/^ServidorCobblemon(?:SuperLite|Lite)?-\d+(?:\.\d+)+$/i.test(id || '')){
        return ''
    }
    const key = { superlite: 'saveMemory', lite: 'balance', pro: 'graphics' }[ScRendimiento.nivelDePerfil(id)]
    return Lang.queryJS('settings.sc2.' + key + (detail ? 'Detail' : ''))
}

// Bind selected server
function updateSelectedServer(serv, manual = false){
    if(getCurrentView() === VIEWS.settings){
        fullSettingsSave()
    }
    if(manual){
        if(serv){
            const from = ConfigManager.getModConfiguration(ConfigManager.getSelectedServer())
            const target = ConfigManager.getModConfiguration(serv.rawServer.id)
            ScRendimiento.inheritDisabled(from, target, serv, ConfigManager.getInstanceDirectory())
        }
        ConfigManager.setAdaptive(false)
        ConfigManager.setPerfilElegido(true)
        document.getElementById('settingsAdaptive').checked = false
    }
    ConfigManager.setSelectedServer(serv != null ? serv.rawServer.id : null)
    ConfigManager.save()
    server_selection_button.dataset.manual = Lang.queryJS(serv ? 'landing.selectedServer.manual' : 'landing.selectedServer.noSelection')
    server_selection_button.textContent = ConfigManager.getAdaptive() && serv
        ? Lang.queryJS('landing.selectedServer.automatic') : server_selection_button.dataset.manual
    server_selection_button.title = serv && !ConfigManager.getAdaptive() ? scPriority(serv) : server_selection_button.textContent
    if(getCurrentView() === VIEWS.settings){
        animateSettingsTabRefresh()
    }
    setLaunchEnabled(serv != null)
}
// Real text is set in uibinder.js on distributionIndexDone.
server_selection_button.textContent = Lang.queryJS('landing.selectedServer.loading')
document.getElementById('sc2ProfileChange').onclick = async e => {
    e.currentTarget.blur()
    await scAbrirAjustesMods()
}

async function scAbrirAjustesMods(){
    const view = getCurrentView()
    const activate = () => settingsNavItemListener(document.querySelector('[rSc="settingsTabMods"]'), false)
    const focus = () => {
        const adaptive = document.getElementById('settingsAdaptive')
        adaptive.closest('.settingsFieldContainer').scrollIntoView({ block: 'nearest' })
        adaptive.focus({ preventScroll: true })
    }
    if(view === VIEWS.settings){
        if(refreshingSettings) return
        activate()
        requestAnimationFrame(focus)
    } else if(view === VIEWS.landing){
        await prepareSettings()
        if(view === getCurrentView() && !document.getElementById('main').inert){
            switchView(view, VIEWS.settings, 500, 500, activate, focus)
        }
    }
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
