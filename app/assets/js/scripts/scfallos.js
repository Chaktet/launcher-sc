/**
 * Diálogos y arreglos cuando el juego no arranca o se cierra: Java roto, antivirus, mods ilegibles, perfil más ligero.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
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
            require('child_process').execFile(exe, ['-version'], { timeout: 15000, windowsHide: true, env: ScJava.entornoSinOpcionesJava().env }, err => {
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
        updateSelectedServer(servSig, true)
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
