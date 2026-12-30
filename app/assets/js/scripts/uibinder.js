/**
 * Initialize UI functions which depend on internal modules.
 * Loaded after core UI functions are initialized in uicore.js.
 */
// Requirements
const path          = require('path')
const { Type }      = require('helios-distribution-types')

const AuthManager   = require('./assets/js/authmanager')
const ConfigManager = require('./assets/js/configmanager')
const { DistroAPI } = require('./assets/js/distromanager')

// Mapping of each view to their container IDs.
const VIEWS = {
    landing: '#landingContainer',
    loginOptions: '#loginOptionsContainer',
    login: '#loginContainer',
    settings: '#settingsContainer',
    welcome: '#welcomeContainer',
    waiting: '#waitingContainer'
}

// The currently shown view container.
let currentView

/**
 * Switch launcher views.
 * 
 * @param {string} current The ID of the current view container. 
 * @param {*} next The ID of the next view container.
 * @param {*} currentFadeTime Optional. The fade out time for the current view.
 * @param {*} nextFadeTime Optional. The fade in time for the next view.
 * @param {*} onCurrentFade Optional. Callback function to execute when the current
 * view fades out.
 * @param {*} onNextFade Optional. Callback function to execute when the next view
 * fades in.
 */
function switchView(current, next, currentFadeTime = 500, nextFadeTime = 500, onCurrentFade = () => {}, onNextFade = () => {}){
    currentView = next

    // Los seis contenedores son hermanos en flujo normal con height:100%, así que
    // si dos quedan visibles a la vez se APILAN: el primero del DOM ocupa toda la
    // ventana y el otro cae un viewport por debajo, fuera de la vista. Pasaba al
    // pulsar dos botones seguidos (el de salida sigue siendo clicable mientras se
    // desvanece), y el jugador se quedaba mirando una pantalla sin un solo botón.
    // Por eso no nos fiamos de que 'current' sea lo que de verdad se ve: se cortan
    // todos los fundidos a medias y se ocultan todos los contenedores menos el
    // destino. Así la transición es idempotente y no depende del orden de llegada.
    const cerrar = () => {
        for(const v of Object.values(VIEWS)){
            if(v !== next){
                $(v).stop(true, false).hide()
            }
        }
    }

    $(`${current}`).stop(true, false).fadeOut(currentFadeTime, async () => {
        // Un fallo en el callback no puede impedir que aparezca la pantalla
        // siguiente: el contenedor de salida ya está oculto, así que sin este
        // try/catch el launcher se quedaba con TODO oculto y sin salida.
        try {
            await onCurrentFade()
        } catch(err) {
            console.error('[switchView] falló onCurrentFade', err)
        }
        cerrar()
        $(`${next}`).stop(true, false).fadeIn(nextFadeTime, async () => {
            try {
                await onNextFade()
            } catch(err) {
                console.error('[switchView] falló onNextFade', err)
            }
        })
    })
}

/**
 * Get the currently shown view container.
 * 
 * @returns {string} The currently shown view container.
 */
function getCurrentView(){
    return currentView
}

function useBundledLandscape(){
    const src = 'assets/images/puerto/puerto.webp'
    try {
        const catalog = require('./assets/js/scfondos')
        catalog.ponerEnVentana(src, catalog.INCLUIDO)
    } catch {
        const url = `url("${new URL(src, document.baseURI).href}")`
        document.documentElement.style.setProperty('--sc-fondo', url)
        document.body.style.backgroundImage = url
    }
    document.body.dataset.scFondo = 'puerto-2026-12'
    return src
}

async function prepareStartupLandscape(){
    // Both catalog.imagen() and the emergency fallback resolve to local files.
    // Decode the player's actual choice alongside settings, reusing the CSS URL.
    let catalog, src
    try {
        catalog = require('./assets/js/scfondos')
        const choice = catalog.efectivo()
        src = catalog.imagen(choice)
        if(!src) throw new Error('Missing local landscape')
        catalog.ponerEnVentana(src, choice)
        document.body.dataset.scFondo = choice.id
    } catch(err) {
        loggerUICore.warn('Loading the bundled landscape', err)
        src = useBundledLandscape()
    }

    const selected = document.body.dataset.scFondo
    const image = new Image()
    image.src = src
    const decoded = image.decode().catch(async () => {
        // A corrupt cached picture must not overwrite a newer choice.
        if(document.body.dataset.scFondo !== selected || selected === 'puerto-2026-12') return
        image.src = useBundledLandscape()
        await image.decode().catch(() => {})
    })

    // Do not strand the launcher on a stalled disk or decoder.
    let deadline
    try {
        await Promise.race([decoded, new Promise(resolve => { deadline = setTimeout(resolve, 250) })])
    } finally {
        clearTimeout(deadline)
    }
    if(catalog) catalog.refrescar().catch(() => {})
}

function finishOpening(immediate = false){
    if(window.scOpening){
        window.scOpening.finish(immediate)
    } else {
        document.getElementById('loadingContainer').hidden = true
    }
}

async function showMainUI(data){
    window.scOpening?.preparing()

    if(!isDev){
        loggerAutoUpdater.info('Initializing..')
        ipcRenderer.send('autoUpdateAction', 'initAutoUpdater', ConfigManager.getAllowPrerelease())
    }

    await Promise.all([prepareStartupLandscape(), prepareSettings(true)])
    updateSelectedServer(data.getServerById(ConfigManager.getSelectedServer()))
    refreshServerStatus()
    $('#main').show()

    const isLoggedIn = Object.keys(ConfigManager.getAuthAccounts()).length > 0

    // If this is enabled in a development environment we'll get ratelimited.
    // The relaunch frequency is usually far too high.
    if(!isDev && isLoggedIn){
        validateSelectedAccount()
    }

    if(ConfigManager.isFirstLaunch()){
        currentView = VIEWS.welcome
    } else if(isLoggedIn){
        currentView = VIEWS.landing
    } else {
        loginOptionsCancelEnabled(false)
        loginOptionsViewOnLoginSuccess = VIEWS.landing
        loginOptionsViewOnLoginCancel = VIEWS.loginOptions
        currentView = VIEWS.loginOptions
    }
    const vistaInicial = document.querySelector(currentView)
    vistaInicial.style.display = 'block'
    finishOpening()

    // Hardware detection runs before the landing page. No profile prompt on first play.
    if(typeof scPreguntarAbrirConWindows === 'function'){
        setTimeout(() => scPreguntarAbrirConWindows(), 8000)
    }
    // Partidas que terminaron con el launcher cerrado (vigilante): su aviso de cierre.
    if(typeof scRevisarPartidasCerradas === 'function'){
        setTimeout(() => scRevisarPartidasCerradas(), 1500)
    }

    // Disable tabbing to the news container.
    initNews().then(() => {
        $('#newsContainer *').attr('tabindex', '-1')
    })
}

function showFatalStartupError(){
    finishOpening(true)
    document.getElementById('overlayContainer').style.background = 'none'
    setOverlayContent(
        Lang.queryJS('uibinder.startup.fatalErrorTitle'),
        Lang.queryJS('uibinder.startup.fatalErrorMessage'),
        // Reintentar es lo primero que hay que ofrecer: la causa mas
        // habitual es un corte pasajero de conexion, y antes la unica
        // salida era cerrar el launcher y volver a abrirlo a mano.
        Lang.queryJS('uibinder.startup.retryButton'),
        Lang.queryJS('uibinder.startup.closeButton')
    )
    setOverlayHandler(() => {
        remote.getCurrentWindow().reload()
    })
    setDismissHandler(() => {
        remote.getCurrentWindow().close()
    })
    toggleOverlay(true, true)
}

/**
 * Common functions to perform after refreshing the distro index.
 * 
 * @param {Object} data The distro index object.
 */
function onDistroRefresh(data){
    updateSelectedServer(data.getServerById(ConfigManager.getSelectedServer()))
    refreshServerStatus()
    initNews()
    syncModConfigurations(data)
    ensureJavaSettings(data)
    // La lista nueva ya sustituyó a la anterior. El siguiente paso puede
    // solapar el verificador de archivos y el launcher en un equipo justo.
    scSoltarMemoriaTemporal()
    // Si el juego vació la lista de paquetes porque uno le dio un error, se
    // repone aquí: al abrir el launcher y antes de cada partida, que es cuando
    // options.txt está quieto. Ver sc$repararPacksBorradosPorElJuego.
    sc$repararPacksBorradosPorElJuego().catch(e => console.warn('No se pudieron reponer los paquetes', e))
}

/**
 * Sync the mod configurations with the distro index.
 * 
 * @param {Object} data The distro index object.
 */
function syncModConfigurations(data){

    const syncedCfgs = []

    for(let serv of data.servers){

        const id = serv.rawServer.id
        const mdls = serv.modules
        const cfg = ConfigManager.getModConfiguration(id)
        const visited = cfg?.visited === true || ConfigManager.getSelectedServer() === id

        if(cfg != null){

            const modsOld = cfg.mods
            const mods = {}

            for(let mdl of mdls){
                const type = mdl.rawModule.type

                if(type === Type.ForgeMod || type === Type.LiteMod || type === Type.LiteLoader || type === Type.FabricMod){
                    if(!mdl.getRequired().value){
                        const mdlID = mdl.getVersionlessMavenIdentifier()
                        if(modsOld[mdlID] == null){
                            mods[mdlID] = scanOptionalSubModules(mdl.subModules, mdl)
                        } else {
                            mods[mdlID] = mergeModConfiguration(modsOld[mdlID], scanOptionalSubModules(mdl.subModules, mdl), false)
                        }
                    } else {
                        if(mdl.subModules.length > 0){
                            const mdlID = mdl.getVersionlessMavenIdentifier()
                            const v = scanOptionalSubModules(mdl.subModules, mdl)
                            if(typeof v === 'object'){
                                if(modsOld[mdlID] == null){
                                    mods[mdlID] = v
                                } else {
                                    mods[mdlID] = mergeModConfiguration(modsOld[mdlID], v, true)
                                }
                            }
                        }
                    }
                }
            }

            syncedCfgs.push({ id, mods, visited })

        } else {

            const mods = {}

            for(let mdl of mdls){
                const type = mdl.rawModule.type
                if(type === Type.ForgeMod || type === Type.LiteMod || type === Type.LiteLoader || type === Type.FabricMod){
                    if(!mdl.getRequired().value){
                        mods[mdl.getVersionlessMavenIdentifier()] = scanOptionalSubModules(mdl.subModules, mdl)
                    } else {
                        if(mdl.subModules.length > 0){
                            const v = scanOptionalSubModules(mdl.subModules, mdl)
                            if(typeof v === 'object'){
                                mods[mdl.getVersionlessMavenIdentifier()] = v
                            }
                        }
                    }
                }
            }

            syncedCfgs.push({ id, mods, visited })

        }
    }

    ConfigManager.setModConfigurations(syncedCfgs)
    ConfigManager.save()
}

/**
 * Ensure java configurations are present for the available servers.
 * 
 * @param {Object} data The distro index object.
 */
function ensureJavaSettings(data) {

    // Nothing too fancy for now.
    for(const serv of data.servers){
        ConfigManager.ensureJavaConfig(serv.rawServer.id, serv.effectiveJavaOptions, serv.rawServer.javaOptions?.ram)
    }

    ConfigManager.save()
}

/**
 * Recursively scan for optional sub modules. If none are found,
 * this function returns a boolean. If optional sub modules do exist,
 * a recursive configuration object is returned.
 * 
 * @returns {boolean | Object} The resolved mod configuration.
 */
function scanOptionalSubModules(mdls, origin){
    if(mdls != null){
        const mods = {}

        for(let mdl of mdls){
            const type = mdl.rawModule.type
            // Optional types.
            if(type === Type.ForgeMod || type === Type.LiteMod || type === Type.LiteLoader || type === Type.FabricMod){
                // It is optional.
                if(!mdl.getRequired().value){
                    mods[mdl.getVersionlessMavenIdentifier()] = scanOptionalSubModules(mdl.subModules, mdl)
                } else {
                    if(mdl.hasSubModules()){
                        const v = scanOptionalSubModules(mdl.subModules, mdl)
                        if(typeof v === 'object'){
                            mods[mdl.getVersionlessMavenIdentifier()] = v
                        }
                    }
                }
            }
        }

        if(Object.keys(mods).length > 0){
            const ret = {
                mods
            }
            if(!origin.getRequired().value){
                ret.value = origin.getRequired().def
            }
            return ret
        }
    }
    return origin.getRequired().def
}

/**
 * Recursively merge an old configuration into a new configuration.
 * 
 * @param {boolean | Object} o The old configuration value.
 * @param {boolean | Object} n The new configuration value.
 * @param {boolean} nReq If the new value is a required mod.
 * 
 * @returns {boolean | Object} The merged configuration.
 */
function mergeModConfiguration(o, n, nReq = false){
    if(typeof o === 'boolean'){
        if(typeof n === 'boolean') return o
        else if(typeof n === 'object'){
            if(!nReq){
                n.value = o
            }
            return n
        }
    } else if(typeof o === 'object'){
        if(typeof n === 'boolean') return typeof o.value !== 'undefined' ? o.value : true
        else if(typeof n === 'object'){
            if(!nReq){
                n.value = typeof o.value !== 'undefined' ? o.value : true
            }

            const newMods = Object.keys(n.mods)
            for(let i=0; i<newMods.length; i++){

                const mod = newMods[i]
                if(o.mods[mod] != null){
                    n.mods[mod] = mergeModConfiguration(o.mods[mod], n.mods[mod])
                }
            }

            return n
        }
    }
    // If for some reason we haven't been able to merge,
    // wipe the old value and use the new one. Just to be safe
    return n
}

// Devuelve true si la cuenta sigue valiendo; si no, la quita y abre el aviso para volver
// a entrar. margenMs: ver validateSelectedMicrosoftAccount (landing.js lo usa al JUGAR).
// salida: ver AuthManager.validateSelected (deja salida.fallo con el motivo).
async function validateSelectedAccount(margenMs = 0, salida = null){
    const selectedAcc = ConfigManager.getSelectedAccount()
    if(selectedAcc != null){
        const val = await AuthManager.validateSelected(margenMs, salida)
        if(!val){
            ConfigManager.removeAuthAccount(selectedAcc.uuid)
            ConfigManager.save()
            const accLen = Object.keys(ConfigManager.getAuthAccounts()).length
            setOverlayContent(
                Lang.queryJS('uibinder.validateAccount.failedMessageTitle'),
                accLen > 0
                    ? Lang.queryJS('uibinder.validateAccount.failedMessage', { 'account': selectedAcc.displayName })
                    : Lang.queryJS('uibinder.validateAccount.failedMessageSelectAnotherAccount', { 'account': selectedAcc.displayName }),
                Lang.queryJS('uibinder.validateAccount.loginButton'),
                Lang.queryJS('uibinder.validateAccount.selectAnotherAccountButton')
            )
            setOverlayHandler(() => {

                const isMicrosoft = selectedAcc.type === 'microsoft'

                if(isMicrosoft) {
                    // Empty for now
                } else {
                    // Mojang
                    // For convenience, pre-populate the username of the account.
                    document.getElementById('loginUsername').value = selectedAcc.username
                    validateEmail(selectedAcc.username)
                }
                
                loginOptionsViewOnLoginSuccess = getCurrentView()
                loginOptionsViewOnLoginCancel = VIEWS.loginOptions

                if(accLen > 0) {
                    loginOptionsViewOnCancel = getCurrentView()
                    loginOptionsViewCancelHandler = () => {
                        if(isMicrosoft) {
                            ConfigManager.addMicrosoftAuthAccount(
                                selectedAcc.uuid,
                                selectedAcc.accessToken,
                                selectedAcc.username,
                                selectedAcc.expiresAt,
                                selectedAcc.microsoft.access_token,
                                selectedAcc.microsoft.refresh_token,
                                selectedAcc.microsoft.expires_at
                            )
                        } else {
                            ConfigManager.addMojangAuthAccount(selectedAcc.uuid, selectedAcc.accessToken, selectedAcc.username, selectedAcc.displayName)
                        }
                        ConfigManager.save()
                        validateSelectedAccount()
                    }
                    loginOptionsCancelEnabled(true)
                } else {
                    loginOptionsCancelEnabled(false)
                }
                toggleOverlay(false)
                switchView(getCurrentView(), VIEWS.loginOptions)
            })
            setDismissHandler(() => {
                if(accLen > 1){
                    prepareAccountSelectionList()
                    $('#overlayContent').fadeOut(250, () => {
                        bindOverlayKeys(true, 'accountSelectContent', true)
                        $('#accountSelectContent').fadeIn(250)
                    })
                } else {
                    const accountsObj = ConfigManager.getAuthAccounts()
                    const accounts = Array.from(Object.keys(accountsObj), v => accountsObj[v])
                    // This function validates the account switch.
                    setSelectedAccount(accounts[0].uuid)
                    toggleOverlay(false)
                }
            })
            toggleOverlay(true, accLen > 0)
        } else {
            return true
        }
    } else {
        return true
    }
}

/**
 * Temporary function to update the selected account along
 * with the relevent UI elements.
 * 
 * @param {string} uuid The UUID of the account.
 */
function setSelectedAccount(uuid){
    const authAcc = ConfigManager.setSelectedAccount(uuid)
    ConfigManager.save()
    updateSelectedAccount(authAcc)
    validateSelectedAccount()
}

// The preload script owns distribution requests, offline fallback and timeouts.
// A cached result can arrive before this listener exists. Consume it exactly once.
async function startLauncher(){
    const available = typeof window.scDistributionReady === 'boolean'
        ? window.scDistributionReady
        : await new Promise(resolve => ipcRenderer.once('distributionIndexDone', (_, ok) => resolve(ok)))

    if(document.readyState === 'loading'){
        await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }))
    }
    if(available){
        try {
            const data = await DistroAPI.getDistribution()
            if(data != null){
                syncModConfigurations(data)
                ensureJavaSettings(data)
                await showMainUI(data)
                return
            }
        } catch(err) {
            loggerUICore.warn('Failed to initialize the launcher', err)
        }
    }
    showFatalStartupError()
}

startLauncher()

// Util for development
async function devModeToggle() {
    DistroAPI.toggleDevMode(true)
    const data = await DistroAPI.refreshDistributionOrFallback()
    ensureJavaSettings(data)
    updateSelectedServer(data.servers[0])
    syncModConfigurations(data)
}
