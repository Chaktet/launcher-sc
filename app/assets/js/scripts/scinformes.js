/**
 * Informe de soporte, aviso anónimo de fallos y lectura de los crash reports. Los códigos SC-XX: docs/ERRORES.md.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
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

    const hint = require('./assets/js/sclive').hint(codigo)
    const desc = `${explicacion}${hint ? '<br>' + hint : ''}<br><br>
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
    if(opciones.repararJava){
        setOverlayContent(Lang.queryJS('landing.launch.repararJava'), desc,
            Lang.queryJS('landing.launch.javaDownload'), Lang.queryJS('landing.launch.okay'))
        const copy = document.createElement('button')
        copy.id = 'scJavaCopy'
        copy.type = 'button'
        copy.textContent = Lang.queryJS('landing.launch.copiarInforme')
        copy.onclick = copiar
        document.getElementById('overlayDesc').appendChild(copy)
        setOverlayHandler(() => scRecuperarJava(false))
        setDismissHandler(() => toggleOverlay(false))
    } else if(reintentable){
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
