/**
 * Lo que se comprueba y ajusta antes de lanzar: pantalla, RAM, teclas, espacio en disco, juego ya abierto.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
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
            const plan = ScRendimiento.planRam(serv.rawServer.javaOptions?.ram)
            const jvm = ScRendimiento.formatoJvm(plan.max)
            const initial = ScRendimiento.formatoJvm(plan.min)
            if(ConfigManager.getMaxRAM(id) !== jvm || ConfigManager.getMinRAM(id) !== initial){
                ConfigManager.setMaxRAM(id, jvm)
                ConfigManager.setMinRAM(id, initial)
                ConfigManager.save()
                loggerLanding.info('RAM automática:', initial, jvm)
            }
            return plan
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
    const plan = scAplicarRamAutomatica(serv)
    if(plan?.pressure && typeof scMostrarAviso === 'function'){
        scMostrarAviso({
            clave: 'ram-margen',
            kicker: Lang.queryJS('landing.launch.ramAjustadaKicker'),
            titulo: Lang.queryJS('landing.launch.ramMargenTitulo'),
            texto: Lang.queryJS('landing.launch.ramMargenTexto')
        })
    }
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
 * Quita una única vez el aviso "¿Seguro que quieres ir a la siguiente web?" al hacer clic en un
 * enlace del chat (Felix 10-12). Es la opción vanilla chatLinksPrompt (Opciones > Chat >
 * "Pedir confirmación de enlaces"). El marcador hace que, si el jugador la vuelve a activar,
 * se le respete.
 * Called after downloading options.txt, including on the first launch.
 */
function scQuitarAvisoEnlacesUnaVez(){
    if(sc$juegoAbierto()){
        return
    }
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const dir = nodePath.join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '')
        const ruta = nodePath.join(dir, 'options.txt')
        const marcador = nodePath.join(dir, '.sc-enlaces-auto')
        if(!nodeFs.existsSync(ruta) || nodeFs.existsSync(marcador)){
            return
        }
        const raw = nodeFs.readFileSync(ruta, 'utf8')
        const eol = raw.includes('\r\n') ? '\r\n' : '\n'
        const lineas = raw.split(/\r?\n/)
        while(lineas.length > 0 && lineas[lineas.length - 1].trim() === ''){
            lineas.pop()
        }
        const i = lineas.findIndex(l => l.startsWith('chatLinksPrompt:'))
        if(i >= 0){
            lineas[i] = 'chatLinksPrompt:false'
        } else {
            lineas.push('chatLinksPrompt:false')
        }
        nodeFs.writeFileSync(ruta, lineas.join(eol) + eol)
        nodeFs.writeFileSync(marcador, '1')
        loggerLanding.info('Aviso de enlaces del chat quitado (una sola vez)')
    } catch(e){
        loggerLanding.warn('No se pudo quitar el aviso de enlaces', e)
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
