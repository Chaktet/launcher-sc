/**
 * Arranque del juego: refrescar la lista, verificar, descargar, lanzar y lo que pasa al cerrarse.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
// Keep reference to Minecraft Process
let proc
// Is DiscordRPC enabled
let hasRPC = false
// Joined server regex
// Change this if your server uses something different.
const GAME_JOINED_REGEX = /\[.+\]: Sound engine started/
const GAME_LAUNCH_REGEX = /^\[.+\]: (?:MinecraftForge .+ Initialized|ModLauncher .+ starting: .+|Loading Minecraft .+ with Fabric Loader .+)$/
const MIN_LINGER = 5000
// Tiempo máximo sin noticias del proceso que verifica y descarga (scvigila.js). Al verificar solo
// avisa al acabar cada bloque, y al descargar, cada 1 %: por eso son tan largos.
const SC_SILENCIO_VERIFICAR_MS = 6 * 60 * 1000
const SC_SILENCIO_DESCARGAR_MS = 15 * 60 * 1000
// Minecraft escribe su primera línea en 5-20 s; en un PC muy lento, menos de un minuto.
const SC_SIN_SENAL_MS = 150 * 1000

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
async function scRefrescarDistribucion(logger, repair = false){
    scAlinearCarpetasDistro(logger)
    if(DistroAPI.isDevMode()){
        // En desarrollo helios solo lee la copia local: no hay red que esperar.
        return DistroAPI.refreshDistributionOrFallback()
    }
    const AGOTADO = Symbol('agotado')
    let temporizador
    const agotado = new Promise(resolve => {
        temporizador = setTimeout(() => resolve(AGOTADO), repair ? 90000 : SC_DISTRO_REFRESCO_MS)
    })
    const remota = await Promise.race([
        DistroAPI.pullRemote().then(r => r.data).catch(() => null),
        agotado
    ])
    clearTimeout(temporizador)

    if(repair && (remota === AGOTADO || remota == null)){
        throw new Error('Repair needs a fresh signed distribution')
    }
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
    if(acc != null && acc.type === 'microsoft' && (Date.now() >= acc.expiresAt || !acc.accessToken)) {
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

// Match ProcessBuilder's actual optional-mod decision for the same signed profile.
function scDisabledMods(serv){
    const id = serv.rawServer.id
    const settings = ConfigManager.getModConfiguration(id)?.mods || {}
    const off = serv.modules.filter(m => m.rawModule.type === 'FabricMod' && !m.getRequired().value &&
        !ProcessBuilder.isModEnabled(settings[m.getVersionlessMavenIdentifier()], m.getRequired()))
        .map(m => m.rawModule.id)
    return JSON.stringify({ id, off })
}

async function scDlAsyncInterno(login = true) {

    // Login parameter is temporary for debug purposes. Allows testing the validation/downloads without
    // launching the game.

    const loggerLaunchSuite = LoggerUtil.getLogger('LaunchSuite')

    // Intento nuevo: la línea TLS del informe solo debe hablar de este.
    scTlsCache = null

    setLaunchDetails(Lang.queryJS('landing.dlAsync.loadingServerInfo'), 'Check', !login)

    let distro

    try {
        // Una conexión colgada (no cortada) no devuelve nunca: sin límite el botón se
        // quedaba en "Cargando información del servidor" para siempre.
        distro = await scRefrescarDistribucion(loggerLaunchSuite, !login)
        if(distro == null){
            throw new Error('No distribution loaded')
        }
        // Si en esta sesión ya se cambió a la ruta directa, se mantiene: el
        // refresco acaba de escribir la copia con las URLs normales, y el proceso
        // que descarga la lee de disco. Ver scActivarRutaDirecta.
        // La ruta la puede haber cambiado también el propio refresco (sclista.js).
        if(DistroAPI.remoteUrl === distroManager.SC_DISTRO_URL_DIRECTA){
            scActivarRutaDirecta()
        } else if(scRutaDirectaActiva){
            scDesactivarRutaDirecta()
        }
        scRutaUltimoIntento = scRutaDirectaActiva ? 'directa' : 'normal'
        onDistroRefresh(distro)
        // New distribution: record what changed in the modpack (novedades.js).
        if(typeof scRevisarModpack === 'function'){
            scRevisarModpack()
        }

    } catch(err) {
        loggerLaunchSuite.error('Unable to refresh distribution index.', err)
        scFalloArranque(SC_ERR.DISTRO, Lang.queryJS('landing.launch.errDistro'), err, !login)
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

    // Configs llenos de ceros tras un apagado brusco (ticket #0252): se borran ANTES de
    // comprobar, para que la comprobación baje los de la distribución y el mod rehaga los
    // suyos. dlAsync ya ha descartado que haya un juego abierto que los esté usando.
    {
        const r = require('./assets/js/scconfigsdanados').limpiarConfigsDanados(
            require('path').join(ConfigManager.getInstanceDirectory(), serv.rawServer.id))
        if(r.borrados.length > 0){
            loggerLaunchSuite.warn(`Configs dañados (todo ceros) borrados: ${r.borrados.length} · ${r.borrados.slice(0, 20).join(', ')}`)
        }
        if(r.error){
            loggerLaunchSuite.warn('No se pudieron revisar los configs: ' + r.error)
        }
    }

    const packTransfer = require('./assets/js/sccancelpack')
    if(packTransfer.busy()) return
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
    const disabledMods = scDisabledMods(serv)
    fullRepairModule.spawnReceiver({
        SC_OPTIONAL_OFF: disabledMods,
        SC_CANCEL_PACK: login ? '1' : '0',
        SC_DESCARGAS_PARALELAS: String(scLento ? SC_PARALELAS_LENTO : SC_PARALELAS_NORMAL),
        SC_MODO_LENTO: scLento ? '1' : '0',
        // Caché de validación y hash en paralelo (tools/parche-helios.js).
        SC_CACHE_VALIDACION: login ? scRutaCacheValidacion() : '',
        SC_HASH_PARALELOS: String(SC_HASH_PARALELOS)
    })

    // Cuando falla la verificación o la descarga, helios-core avisa por IPC y el
    // proceso hijo sale con código 1 justo después. Ese fallo ya lo gestiona su
    // catch, que además puede estar buscando otra ruta: pintar aquí SC-05 tapaba
    // el reintento con un falso "antivirus o disco lleno" y dejaba JUGAR a la
    // vista mientras la descarga seguía por detrás. El orden está garantizado: el
    // aviso y el cierre son eventos distintos, y el catch pone la marca en la
    // microtarea del rechazo, antes de que llegue el cierre.
    packTransfer.track(fullRepairModule.childProcess)
    let scFalloGestionado = false
    let stoppingPack = false

    fullRepairModule.childProcess.on('error', (err) => {
        if(stoppingPack) return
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
    setLaunchDetails(Lang.queryJS('landing.dlAsync.validatingFileIntegrity'), 'Check')
    let invalidFileCount = 0
    try {
        invalidFileCount = await ScVigila.conVigilancia(fullRepairModule.verifyFiles(percent => {
            setLaunchPercentage(percent)
        }), fullRepairModule.childProcess, SC_SILENCIO_VERIFICAR_MS)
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
        setLaunchDetails(Lang.queryJS('landing.dlAsync.downloadingFiles'), 'Download')
        setLaunchPercentage(0)
        scDlInicio(scBytesPendientes)
        try {
            const completed = await packTransfer.run(
                fullRepairModule.childProcess, login ? document.getElementById('scCancelPack') : null,
                () => fullRepairModule.download((percent, transfer) => {
                    if(!stoppingPack) setDownloadPercentage(percent, transfer)
                }),
                () => {
                    stoppingPack = true
                    scFalloGestionado = true
                    setLaunchDetails(Lang.queryJS('landing.sc2.cancelling'))
                }, SC_SILENCIO_DESCARGAR_MS)
            if(!completed){
                scDlFin()
                remote.getCurrentWindow().setProgressBar(-1)
                setLaunchDetails(Lang.queryJS('landing.sc2.cancelled'))
                await new Promise(resolve => setTimeout(resolve, 1500))
                toggleLaunchArea(false)
                document.getElementById('launch_button').focus()
                return
            }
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

    setLaunchDetails(Lang.queryJS(login ? 'landing.dlAsync.preparingToLaunch' : 'landing.sc2.applying'), 'Start', !login)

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

    if(!login){
        try {
            const check = require('./assets/js/scpackcheck')
            const dirs = sc$rpDirs()
            await check.verify(serv, dirs.packs)
            const names = await sc$officialPackNames()
            if(!names.has(SC_PACK_OFICIAL) || await sc$juegoAbiertoConfirmado()
                || ConfigManager.getSelectedServer() !== serv.rawServer.id || sc$rpDirs().packs !== dirs.packs){
                throw new Error('Profile changed or game is running')
            }
            check.normalize(dirs.options)
            sc$asegurarPackOficial()
            const { base, enabled } = sc$readOptionsPacks()
            if(enabled.includes(SC_PACK_OFICIAL)){
                const ordered = [...enabled.filter(p => p !== SC_PACK_OFICIAL), SC_PACK_OFICIAL]
                check.ensureOrder(dirs.options, () => sc$writeOptionsPacks(base, ordered))
            }
            check.active(dirs.options)
        } catch(err){
            scFalloArranque(SC_ERR.VERIFICACION, Lang.queryJS('landing.launch.errVerificacion'), err, true)
            return
        }
    }
    if(typeof scModpackAlDia === 'function'){
        scModpackAlDia()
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
        if(ConfigManager.getSelectedServer() !== serv.rawServer.id || disabledMods !== scDisabledMods(serv)){
            scFalloArranque(SC_ERR.VERIFICACION, Lang.queryJS('landing.sc2.changedMods'), new Error('Selection changed'))
            return
        }
        const authUser = ConfigManager.getSelectedAccount()
        loggerLaunchSuite.info(`Sending selected account (${authUser.displayName}) to ProcessBuilder.`)
        let pb = new ProcessBuilder(serv, versionData, modLoaderData, authUser, remote.app.getVersion())
        setLaunchDetails(Lang.queryJS('landing.dlAsync.launchingGame'), 'Start')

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
            scParaSinSenal()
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
        // El juego nació pero no escribe nada: algo lo retiene (casi siempre el antivirus
        // analizándolo) y la barra se quedaba en «Abriendo Minecraft» sin explicación.
        let scSinSenal = null
        const scParaSinSenal = () => {
            if(scSinSenal == null){
                return
            }
            clearTimeout(scSinSenal)
            scSinSenal = null
            if(typeof scCerrarAviso === 'function'){
                scCerrarAviso('juego-sin-senal')
            }
        }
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
            setLaunchDetails(Lang.queryJS('landing.dlAsync.doneEnjoyServer'), 'Done')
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
            scQuitarAvisoEnlacesUnaVez()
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
            scSinSenal = setTimeout(() => {
                loggerLaunchSuite.warn(`Minecraft lleva ${SC_SIN_SENAL_MS / 1000} s abierto sin escribir nada.`)
                if(typeof scMostrarAviso === 'function'){
                    scMostrarAviso({
                        clave: 'juego-sin-senal',
                        kicker: Lang.queryJS('landing.launch.sinSenalKicker'),
                        titulo: Lang.queryJS('landing.launch.sinSenalTitulo'),
                        texto: Lang.queryJS('landing.launch.sinSenalTexto')
                    })
                }
            }, SC_SIN_SENAL_MS)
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
                scParaSinSenal()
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
                scParaSinSenal()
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
                scParaSinSenal()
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
        setLaunchDetails(Lang.queryJS(scReinstalando ? 'landing.sc2.reinstallDone' : 'landing.sc2.repairDone'), 'Done', true)
        scReinstalando = false
        setTimeout(() => toggleLaunchArea(false), 2500)
    }

}
