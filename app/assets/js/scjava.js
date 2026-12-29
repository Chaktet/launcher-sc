/**
 * Java del juego: qué instalación usar, cómo saber si está entera y cómo repararla (1.17.11).
 *
 * Por qué existe (informe de un jugador del 28-10): SC-10 «Java incompleto», pulsaba
 * «Reparar Java» y volvía a salir lo mismo aunque tenía el antivirus quitado. La reparación
 * solo borraba NUESTRO runtime y dejaba el Java sin configurar; el siguiente JUGAR escaneaba
 * el sistema (JAVA_HOME, Archivos de programa, registro) y cogía cualquier Java 21 que
 * hubiera, roto incluido, sin volver a bajar el nuestro. Además, con el nuestro presente,
 * Helios prefiere a igual versión una ruta sin «jdk» y la nuestra es «jdk-21…»: un Java del
 * sistema ganaba siempre. Y el detector de SC-10 confundía con «Java roto» un fallo de
 * memoria al arrancar («Could not reserve enough space…») y cualquier mod que fallase con
 * RuntimeException (la /i hacía que «runtime» casara con «RuntimeException»).
 *
 * Reglas:
 *  - Nuestro runtime va primero siempre; un Java del sistema solo si el nuestro no sirve.
 *  - Un Java del sistema que ya dio SC-10 queda vetado: no se vuelve a elegir. Nunca se
 *    borra nada fuera de <datos>/runtime (no es nuestro).
 *  - Antes de lanzar se mira que estén los ficheros sin los que Java no arranca: si falta
 *    alguno se repara solo, sin esperar al SC-10.
 */
const fs = require('fs')
const path = require('path')

const { LoggerUtil } = require('helios-core')

const logger = LoggerUtil.getLogger('ScJava')

// macOS 10.15 o anterior (Darwin < 20). Desde la 21.0.10 los Java 21 (Corretto y Temurin) se
// compilan para macOS 11 y su libawt pide /System/Library/Frameworks/JavaRuntimeSupport, que
// Catalina no tiene: FancyMenu carga AWT y el juego muere antes de abrir la ventana (iMac 2013,
// 03-11). Temurin 21.0.9 es el último hecho para 10.12 (medido en libawt.dylib: minos y rutas).
const MAC_VIEJO = process.platform === 'darwin' && parseInt(require('os').release(), 10) < 20
const JAVA_MAC_VIEJO = 'jdk-21.0.9+10'

/** ¿Esta versión de Java ({major, minor, patch}) arranca en este Mac? Fuera de macOS viejo, siempre. */
function sirveEnEsteMac(v){
    if(!MAC_VIEJO || v == null){
        return true
    }
    return v.major < 21 || (v.major === 21 && v.minor === 0 && v.patch <= 9)
}

/** Lo mismo leyendo el fichero `release` del Java de `exe` (…/Contents/Home/bin/java). */
function javaSirveEnEsteMac(exe){
    if(!MAC_VIEJO){
        return true
    }
    try {
        const txt = fs.readFileSync(path.join(path.dirname(exe), '..', 'release'), 'utf8')
        const m = /JAVA_VERSION="(\d+)\.(\d+)\.(\d+)/.exec(txt)
        return m == null || sirveEnEsteMac({ major: +m[1], minor: +m[2], patch: +m[3] })
    } catch(_e){
        return true
    }
}

/** Java para macOS viejo: el JRE Temurin 21.0.9 de Adoptium, en la forma de helios-core. */
async function javaMacViejo(dataDir){
    try {
        return await javaMacViejoDeAdoptium(dataDir)
    } catch(err){
        logger.error(`No se pudo obtener ${JAVA_MAC_VIEJO} de Adoptium.`, err)
        return null
    }
}

async function javaMacViejoDeAdoptium(dataDir){
    const res = await fetch('https://api.adoptium.net/v3/assets/release_name/eclipse/' + encodeURIComponent(JAVA_MAC_VIEJO)
        + '?architecture=x64&image_type=jre&os=mac', { cache: 'no-store' })
    if(!res.ok){
        throw new Error('Adoptium HTTP ' + res.status)
    }
    const b = ((await res.json()).binaries || []).find(x => x.os === 'mac' && x.architecture === 'x64' && x.image_type === 'jre')
    if(b == null){
        return null
    }
    return {
        url: b.package.link,
        size: b.package.size,
        id: b.package.name,
        hash: b.package.checksum,
        algo: 'sha256',
        path: path.join(dataDir, 'runtime', process.arch, b.package.name)
    }
}

const FICHERO = 'sc-java.json'
// Reparaciones automáticas recientes: si vuelve a romperse dentro de esta ventana, ya no es
// una descarga a medias sino algo que lo rompe cada vez (antivirus): se escala al aviso.
const VENTANA_REPETIDO = 2 * 60 * 60 * 1000
// Tras un SC-14 (nuestro Java descargado no se deja ejecutar) se acepta un Java del sistema
// durante un día: es la salida que se le da al jugador (instalar el .msi de Adoptium).
const VENTANA_BLOQUEADO = 24 * 60 * 60 * 1000

function rutaEstado(dirLauncher){
    return path.join(dirLauncher, FICHERO)
}

function leerEstado(dirLauncher){
    try {
        const d = JSON.parse(fs.readFileSync(rutaEstado(dirLauncher), 'utf8'))
        return {
            vetados: Array.isArray(d.vetados) ? d.vetados.filter(v => typeof v === 'string') : [],
            reparaciones: Array.isArray(d.reparaciones) ? d.reparaciones.filter(n => Number.isFinite(n)) : [],
            propioBloqueado: Number.isFinite(d.propioBloqueado) ? d.propioBloqueado : 0
        }
    } catch(_e){
        return { vetados: [], reparaciones: [], propioBloqueado: 0 }
    }
}

function guardarEstado(dirLauncher, estado){
    try {
        fs.writeFileSync(rutaEstado(dirLauncher), JSON.stringify(estado, null, 2))
    } catch(e){
        logger.warn('No se pudo guardar sc-java.json', e)
    }
}

function normalizar(p){
    const r = path.resolve(String(p))
    return process.platform === 'win32' ? r.toLowerCase() : r
}

/** Carpeta raíz de la instalación (la que contiene bin/ y lib/) a partir del ejecutable. */
function homeDe(exe){
    return path.dirname(path.dirname(exe))
}

/** ¿El ejecutable está dentro de <datos>/runtime? */
function esPropio(exe, dataDir){
    if(exe == null || dataDir == null){
        return false
    }
    const base = normalizar(path.join(dataDir, 'runtime')) + path.sep
    return normalizar(exe).startsWith(base)
}

/**
 * Ficheros sin los que la JVM no arranca o muere al empezar (tzdb.dat es el SC-10 de
 * siempre). Devuelve los que faltan o pesan 0, como rutas relativas. Lista vacía = entera.
 */
function faltanEsenciales(exe, plataforma = process.platform){
    if(exe == null){
        return ['(sin ejecutable)']
    }
    const home = homeDe(exe)
    const lista = plataforma === 'win32'
        ? ['bin/java.exe', 'bin/javaw.exe', 'bin/java.dll', 'bin/server/jvm.dll', 'lib/modules', 'lib/tzdb.dat', 'lib/jvm.cfg']
        : ['bin/java', plataforma === 'darwin' ? 'lib/server/libjvm.dylib' : 'lib/server/libjvm.so',
            'lib/modules', 'lib/tzdb.dat', 'lib/jvm.cfg']
    return lista.filter(rel => {
        try {
            const file = path.join(home, ...rel.split('/'))
            const stat = fs.statSync(file)
            if(!stat.isFile() || !stat.size){
                return true
            }
            // En Windows un fichero bloqueado puede tener tamaño, pero javaw no puede leerlo.
            if(rel === 'lib/jvm.cfg'){
                const fd = fs.openSync(file, 'r')
                try {
                    return fs.readSync(fd, Buffer.alloc(1), 0, 1, 0) !== 1
                } finally {
                    fs.closeSync(fd)
                }
            }
            return false
        } catch(_e){
            return true
        }
    })
}

/**
 * Lee la salida del juego y dice si es Java roto, y por qué (pista `x`). Los fallos de
 * memoria al arrancar NO son Java roto: tienen su propia función, que va antes.
 *
 * Los nombres de clase se buscan con mayúsculas exactas y las rutas con sus barras: con la
 * /i de antes «runtime» casaba con java.lang.RuntimeException y un mod roto salía como SC-10.
 *
 * @returns {string|null} motivo, o null si no es Java roto.
 */
function motivoJavaRoto(txt){
    const t = String(txt || '')
    const enRuntime = '([\\\\/]runtime[\\\\/]|[\\\\/]jdk-\\d)'
    if(/tzdb\.dat|Unable to load TZDB time-zone rules/.test(t)){
        return 'tzdb'
    }
    if(/\bcould not open[ \t]+(?:[^\r\n]*[\\/|]|[`'"]?)jvm\.cfg(?=[`'"\s]|$)/i.test(t)){
        return 'jvmcfg'
    }
    // Solo los mensajes del lanzador de Java al no encontrar la JVM: «jvm.dll» a secas sale
    // también en el «Problematic frame» de cualquier cierre de la JVM, que no es Java roto.
    if(/missing [`'"]server[`'"] JVM|Error: could not find (java\.dll|jvm\.dll|libjvm)|Error loading: [^\n]*(jvm\.dll|libjvm)/.test(t)){
        return 'jvm'
    }
    if(/java\.lang\.NoClassDefFoundError: java\/|NoClassDefFoundError: java\/lang\//.test(t)){
        return 'clasebase'
    }
    if(new RegExp('ExceptionInInitializerError[\\s\\S]{0,200}' + enRuntime, 'i').test(t)){
        return 'inicializador'
    }
    if(new RegExp('FileNotFoundException:[^\\n]*' + enRuntime, 'i').test(t)){
        return 'fichero'
    }
    if(/Error occurred during initialization of VM/.test(t) && !esFalloDeMemoriaAlArrancar(t)){
        return 'iniciovm'
    }
    return null
}

/**
 * La JVM no pudo reservar la memoria pedida (o el -Xmx no es válido). Sale con la misma
 * línea «Error occurred during initialization of VM» que un Java roto, pero reinstalar Java
 * no lo arregla nunca: es la RAM asignada o el archivo de paginación de Windows.
 */
function esFalloDeMemoriaAlArrancar(txt){
    return /Could not reserve enough space|Too small (initial|maximum) heap|Invalid (initial|maximum) heap size|Initial heap size set to a larger value than the maximum heap size|Unable to allocate [0-9]+KB bitmaps|OutOfMemoryError/i
        .test(String(txt || ''))
}

/** Veta un Java del sistema que dio SC-10: no se vuelve a elegir. Nunca se borra. */
function vetar(dirLauncher, exe){
    if(exe == null){
        return
    }
    const estado = leerEstado(dirLauncher)
    const n = normalizar(exe)
    if(!estado.vetados.includes(n)){
        estado.vetados.push(n)
        guardarEstado(dirLauncher, estado)
        logger.warn(`Java del sistema vetado por estar roto: ${exe}`)
    }
}

function estaVetado(dirLauncher, exe){
    return exe != null && leerEstado(dirLauncher).vetados.includes(normalizar(exe))
}

/** Anota una reparación y dice si es repetida (otra en las últimas 2 h). */
function anotarReparacion(dirLauncher, ahora = Date.now()){
    const estado = leerEstado(dirLauncher)
    const recientes = estado.reparaciones.filter(t => ahora - t < VENTANA_REPETIDO)
    const repetida = recientes.length > 0
    estado.reparaciones = [...recientes, ahora].slice(-10)
    guardarEstado(dirLauncher, estado)
    return repetida
}

/** Nuestro Java no se deja ejecutar en este equipo (SC-14): un día se aceptan los del sistema. */
function marcarPropioBloqueado(dirLauncher, ahora = Date.now()){
    const estado = leerEstado(dirLauncher)
    estado.propioBloqueado = ahora
    guardarEstado(dirLauncher, estado)
}

function propioBloqueadoReciente(dirLauncher, ahora = Date.now()){
    return ahora - leerEstado(dirLauncher).propioBloqueado < VENTANA_BLOQUEADO
}

function reparacionReciente(dirLauncher, ahora = Date.now()){
    return leerEstado(dirLauncher).reparaciones.some(t => ahora - t < VENTANA_REPETIDO)
}

/** Borra las carpetas runtime-roto-* que quedaron de una reparación anterior. */
function limpiarApartados(dataDir){
    try {
        for(const n of fs.readdirSync(dataDir)){
            if(/^runtime-roto-\d+$/.test(n)){
                try {
                    fs.rmSync(path.join(dataDir, n), { recursive: true, force: true })
                } catch(_e){ /* sigue bloqueada: otro día */ }
            }
        }
    } catch(_e){ /* sin carpeta de datos todavía */ }
}

// LWJGL natives are selected by the launcher process, even under Rosetta.
// Helios only checks CPU compatibility in the ARM -> Intel direction.
function compatibleSettings(settings, platform = process.platform, arch = process.arch){
    if(!['darwin', 'linux'].includes(platform) || !['x64', 'arm64'].includes(arch)){
        return settings
    }
    const aliases = arch === 'x64' ? ['x86_64', 'amd64', 'x64'] : ['aarch64', 'arm64']
    return Object.fromEntries(Object.entries(settings)
        .filter(([, jvm]) => aliases.includes(String(jvm['os.arch']).toLowerCase()))
        .map(([root, jvm]) => [root, { ...jvm, 'os.arch': aliases[0] }]))
}

// La copia que funciona se conserva hasta validar la descarga nueva. Solo sustituimos
// la carpeta de esa versión en runtime, nunca el Java del sistema ni otros perfiles.
async function installRuntime(dataDir, guard, prepare){
    const data = path.resolve(dataDir)
    const runtime = path.join(data, 'runtime')
    await fs.promises.mkdir(runtime, { recursive: true })
    if(fs.lstatSync(runtime).isSymbolicLink()){
        throw new Error('Invalid Java runtime directory')
    }
    const work = await fs.promises.mkdtemp(path.join(runtime, '.sc-java-'))
    let preserve = false
    try {
        const exe = await prepare(work)
        if(!exe){
            return null
        }
        const source = path.join(work, 'runtime', process.arch)
        const name = path.relative(source, exe).split(path.sep)[0]
        if(!/^[a-z0-9][a-z0-9._+-]*$/i.test(name)){
            throw new Error('Invalid Java archive root')
        }
        const extracted = path.join(source, name)
        const managed = path.join(runtime, process.arch)
        const dest = path.join(managed, name)
        if(normalizar(guard.javaExecFromRoot(extracted)) !== normalizar(exe) || faltanEsenciales(exe).length){
            throw new Error('Incomplete Java installation')
        }
        for(const folder of [runtime, managed, extracted, dest]){
            if(!fs.existsSync(folder)){
                continue
            }
            const entry = fs.lstatSync(folder)
            if(!entry.isDirectory() || entry.isSymbolicLink()){
                throw new Error('Invalid Java installation directory')
            }
        }
        await fs.promises.mkdir(managed, { recursive: true })
        const backup = path.join(work, 'previous')
        const replace = fs.existsSync(dest)
        if(replace){
            fs.renameSync(dest, backup)
            preserve = true
        }
        try {
            fs.renameSync(extracted, dest)
        } catch(err){
            if(replace){
                fs.renameSync(backup, dest)
                preserve = false
            }
            throw err
        }
        preserve = false
        return guard.javaExecFromRoot(dest)
    } finally {
        if(!preserve){
            await fs.promises.rm(work, { recursive: true, force: true }).catch(e => logger.warn('Java staging cleanup', e))
        }
    }
}

function needsRepair(exe, dataDir, guard){
    if(exe){
        return faltanEsenciales(exe).length > 0
    }
    // En otro perfil puede faltar la ruta guardada y también javaw.exe. Se inventarían
    // las carpetas instaladas, no solo los ejecutables que JavaGuard podría lanzar.
    const dir = path.join(dataDir, 'runtime', process.arch)
    if(!fs.existsSync(dir)){
        return false
    }
    const local = fs.readdirSync(dir, { withFileTypes: true })
        .filter(entry => entry.isDirectory())
        .map(entry => path.join(dir, entry.name))
        .filter(root => /^(jdk|jre)[-\d]/i.test(path.basename(root)) || fs.existsSync(path.join(root, 'release'))
            || fs.existsSync(guard.javaExecFromRoot(root)))
    return local.length > 0 && local.every(root => faltanEsenciales(guard.javaExecFromRoot(root)).length > 0)
}

async function validateSelectedJvm(root, range, guard = require('helios-core/java')){
    if(!root || faltanEsenciales(guard.javaExecFromRoot(root)).length){
        return null
    }
    if(process.platform === 'win32'){
        return guard.validateSelectedJvm(root, range)
    }
    if(!fs.existsSync(root)){
        return null
    }
    const settings = compatibleSettings(await guard.resolveJvmSettings([root]))
    const [jvm] = guard.filterApplicableJavaPaths(settings, range)
    return jvm && sirveEnEsteMac(jvm.semver) ? jvm : null
}

/**
 * Elige la instalación de Java: la nuestra si está y funciona. Si no, null (= descargar la
 * nuestra), salvo que se permita el sistema: tras un SC-14 reciente o si la descarga falló.
 * Del sistema, nunca una vetada ni una a la que le falten ficheros.
 *
 * Por qué no el del sistema sin más: es lo que hacía Helios, y un Java 21 del sistema roto o
 * recortado (los que traen otros programas) ganaba siempre y no se podía reparar.
 *
 * @param {object} javaGuard funciones de helios-core/java (inyectadas para poder probarlo).
 * @param {boolean} permitirSistema forzar que valga uno del sistema (la descarga falló).
 */
async function elegir(dataDir, dirLauncher, rango, javaGuard, permitirSistema = false, topeMs = TOPE_BUSQUEDA){
    // El nuestro se mira directamente en su carpeta: buscar los del sistema puede no terminar
    // nunca y solo sirve de reserva (ticket #0415: JUGAR se quedaba en «Comprobando el sistema»).
    const [propio] = await aptosDe(rutasPropias(dataDir, javaGuard), dirLauncher, rango, javaGuard)
    if(propio != null){
        return propio
    }
    if(!permitirSistema && !propioBloqueadoReciente(dirLauncher)){
        return null
    }
    const rutas = await conTope(javaGuard.getValidatableJavaPaths(dataDir), topeMs)
    if(rutas == null){
        logger.warn(`Buscar Java en el sistema no terminó en ${topeMs / 1000} s: se sigue sin él.`)
        return null
    }
    const [delSistema] = await aptosDe([...new Set(rutas)], dirLauncher, rango, javaGuard)
    return delSistema || null
}

// De sobra para un disco lento; solo se llega aquí cuando nuestro Java no sirve.
const TOPE_BUSQUEDA = 20 * 1000

/** Resultado de la promesa, o null si no termina a tiempo. */
function conTope(promesa, ms){
    let reloj
    return Promise.race([
        promesa,
        new Promise(resolve => { reloj = setTimeout(() => resolve(null), ms) })
    ]).finally(() => clearTimeout(reloj))
}

/** Instalaciones de Java dentro de <datos>/runtime/<arquitectura>. */
function rutasPropias(dataDir, javaGuard){
    const dir = path.join(dataDir, 'runtime', process.arch)
    try {
        return fs.readdirSync(dir).map(n => path.join(dir, n))
            .filter(raiz => fs.existsSync(javaGuard.javaExecFromRoot(raiz)))
    } catch(_e){
        return [] // todavía no se ha bajado
    }
}

/** Las que arrancan, están enteras y no están vetadas; la mejor primero. */
async function aptosDe(rutas, dirLauncher, rango, javaGuard){
    // JavaGuard ejecuta cada candidato. Descartamos el Java roto antes de la sonda.
    const complete = rutas.filter(root => {
        const exe = javaGuard.javaExecFromRoot(root)
        return !estaVetado(dirLauncher, exe) && faltanEsenciales(exe).length === 0
    })
    if(!complete.length){
        return []
    }
    const ajustes = await javaGuard.resolveJvmSettings(complete)
    const aptos = javaGuard.filterApplicableJavaPaths(compatibleSettings(ajustes), rango)
        .filter(d => {
            const exe = javaGuard.javaExecFromRoot(d.path)
            if(estaVetado(dirLauncher, exe)){
                logger.info(`Se salta un Java vetado: ${d.path}`)
                return false
            }
            const faltan = faltanEsenciales(exe)
            if(faltan.length > 0){
                logger.warn(`Se salta un Java incompleto (${faltan.join(', ')}): ${d.path}`)
                return false
            }
            if(!sirveEnEsteMac(d.semver)){
                logger.warn(`Se salta un Java ${d.semverStr} que pide macOS 11: ${d.path}`)
                return false
            }
            return true
        })
    javaGuard.rankApplicableJvms(aptos)
    return aptos
}

// Variables de entorno que Java lee SOLA y que ganan a nuestros argumentos.
const VARIABLES_JAVA = ['_JAVA_OPTIONS', 'JAVA_TOOL_OPTIONS', 'JDK_JAVA_OPTIONS']

/**
 * Copia del entorno sin las variables con las que Java recibe opciones de fuera.
 *
 * Por qué (ZIP de soporte del 28-10, el SC-10 que «Reparar Java» no arreglaba): el jugador tenía
 * en Windows `_JAVA_OPTIONS=-Xmx512M` (lo dejan otros programas o tutoriales). Java la aplica a
 * todo lo que arranca y gana a nuestro -Xmx: con -Xms8G y un máximo de 512 MB la JVM ni nace
 * («Initial heap size set to a larger value than the maximum heap size»). El juego no necesita
 * ninguna de las tres: su memoria y opciones las pone el launcher.
 *
 * @returns {{ env: object, quitadas: string[] }} quitadas: «NOMBRE=valor» de las que había.
 */
function entornoSinOpcionesJava(entorno = process.env){
    const env = {}
    const quitadas = []
    for(const [k, v] of Object.entries(entorno)){
        // En Windows los nombres no distinguen mayúsculas: se compara en mayúsculas.
        if(VARIABLES_JAVA.includes(k.toUpperCase())){
            quitadas.push(`${k}=${String(v).slice(0, 200)}`)
        } else {
            env[k] = v
        }
    }
    return { env, quitadas }
}

// macOS may find a different FreeType without the BDF functions required by LWJGL.
// Classpath construction has already extracted the matching native for this launch.
function pinMacFreeType(args, nativeDir, platform = process.platform){
    if(platform !== 'darwin') return
    const option = '-Dorg.lwjgl.freetype.libname='
    const lib = path.resolve(nativeDir, 'libfreetype.dylib')
    if(fs.existsSync(lib) && !args.some(arg => typeof arg === 'string' && arg.startsWith(option))){
        args.unshift(option + lib)
    }
}

// Architecture of a Mojang "natives-<os>[-<suffix>]" library. No suffix means x64. Mojang ships the Intel macOS
// FreeType as "natives-macos-patch" (the arm64 one is "natives-macos-arm64"): read as an unknown architecture it
// was never extracted on Intel Macs, so LWJGL fell back to another FreeType without FT_Get_BDF_Charset_ID and the
// resource reload failed (ticket 0290, macOS 12 Intel).
function nativeArch(suffix){
    return suffix == null || suffix === 'patch' ? 'x64' : suffix
}

module.exports = {
    nativeArch,
    pinMacFreeType,
    compatibleSettings,
    validateSelectedJvm,
    installRuntime,
    needsRepair,
    entornoSinOpcionesJava,
    esPropio,
    faltanEsenciales,
    motivoJavaRoto,
    esFalloDeMemoriaAlArrancar,
    vetar,
    estaVetado,
    anotarReparacion,
    reparacionReciente,
    marcarPropioBloqueado,
    propioBloqueadoReciente,
    limpiarApartados,
    elegir,
    MAC_VIEJO,
    javaSirveEnEsteMac,
    javaMacViejo
}
