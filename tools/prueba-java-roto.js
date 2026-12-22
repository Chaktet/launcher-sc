/**
 * Pruebas de scjava.js (SC-10, 1.17.11): clasificador de la salida del juego, ficheros
 * esenciales de Java, vetos y elección (el nuestro primero). Sin Electron ni red.
 *
 *   node tools/prueba-java-roto.js [carpeta-temporal]
 *
 * La carpeta temporal es SC_PRUEBA_TMP o la del sistema (en el PC de Felix, E:/tmp: nunca en C:).
 */
const fs = require('fs')
const path = require('path')
const ScJava = require('../app/assets/js/scjava')

const base = process.argv[2] || path.join(process.env.SC_PRUEBA_TMP || require('os').tmpdir(), 'prueba-java-roto')
let fallos = 0
const ok = (cond, nombre) => {
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${nombre}`)
    if(!cond) fallos++
}

// macOS can resolve another FreeType without FT_Get_BDF_Charset_ID.
const nativeDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'Mac natives '))
const fontLib = path.join(nativeDir, 'libfreetype.dylib')
try {
    const args = ['-Xmx2G', 'Main']
    ScJava.pinMacFreeType(args, nativeDir, 'darwin')
    ok(args.length === 2, 'Missing FreeType keeps default lookup')
    fs.writeFileSync(fontLib, 'fixture')
    for(const platform of ['win32', 'linux']){
        ScJava.pinMacFreeType(args, nativeDir, platform)
        ok(args.length === 2, platform + ' keeps default lookup')
    }
    ScJava.pinMacFreeType(args, nativeDir, 'darwin')
    ok(args.length === 3 && args[0] === '-Dorg.lwjgl.freetype.libname=' + fontLib, 'Mac uses one absolute JVM argument before Main')
    ScJava.pinMacFreeType(args, nativeDir, 'darwin')
    ok(args.length === 3, 'Preserve explicit FreeType override')
} finally {
    fs.rmSync(nativeDir, { recursive: true })
}

// Mojang names the Intel macOS FreeType "natives-macos-patch": it must be extracted on x64, never on arm64.
{
    const nativesRegex = /.+:natives-([^-]+)(?:-(.+))?/
    const arch = name => ScJava.nativeArch(nativesRegex.exec(name)[2])
    ok(arch('org.lwjgl:lwjgl-freetype:3.3.3:natives-macos-patch') === 'x64', 'Intel Mac extracts the patched FreeType')
    ok(arch('org.lwjgl:lwjgl-freetype:3.3.3:natives-macos-arm64') === 'arm64', 'arm64 FreeType stays arm64')
    ok(arch('org.lwjgl:lwjgl-glfw:3.3.3:natives-macos') === 'x64', 'No suffix stays x64')
    ok(arch('org.lwjgl:lwjgl:3.3.3:natives-windows-x86') === 'x86', 'Windows x86 stays x86')
}

// --- Clasificador -------------------------------------------------------------------
const casos = [
    ['Exception in thread "main" java.lang.InternalError: java.io.FileNotFoundException: C:\\Users\\x\\AppData\\Roaming\\.sclauncher\\runtime\\x64\\jdk-21.0.5+11-jre\\lib\\tzdb.dat (El sistema no puede encontrar el archivo especificado)', 'tzdb'],
    ['Error occurred during initialization of VM\njava/lang/NoClassDefFoundError: java/lang/Object', 'clasebase'],
    ['Error: could not open `C:\\x\\runtime\\x64\\jdk-21\\lib\\jvm.cfg\'', 'jvmcfg'],
    ['Error: missing `server\' JVM at `C:\\x\\bin\\server\\jvm.dll\'.', 'jvm'],
    ['java.io.FileNotFoundException: C:\\data\\runtime\\x64\\jdk-21\\lib\\security\\cacerts', 'fichero'],
    ['Error occurred during initialization of VM\nUnable to load native library', 'iniciovm'],
    // Falsos positivos de antes (deben dar null):
    ['Error occurred during initialization of VM\nCould not reserve enough space for 8388608KB object heap', null],
    ['Error occurred during initialization of VM\nToo small maximum heap', null],
    ['java.lang.ExceptionInInitializerError\n\tat com.mod.Foo.<clinit>\nCaused by: java.lang.RuntimeException: bad config', null],
    ['java.io.FileNotFoundException: config/somemod-runtime.json (No such file)', null],
    ['#  Problematic frame:\n# V  [jvm.dll+0x3e1c2a]\n# An error report file with more information is saved', null]
]
for(const [txt, esperado] of casos){
    ok(ScJava.motivoJavaRoto(txt) === esperado, `motivoJavaRoto → ${esperado} : ${txt.split('\n')[0].slice(0, 70)}`)
}
ok(ScJava.esFalloDeMemoriaAlArrancar('Error occurred during initialization of VM\nCould not reserve enough space for 4194304KB object heap'), 'reserva de heap = memoria')
ok(!ScJava.esFalloDeMemoriaAlArrancar('tzdb.dat'), 'tzdb no es memoria')

// --- Variables de Java del sistema (ZIP de soporte del 28-10: _JAVA_OPTIONS=-Xmx512M) ---
const ent = ScJava.entornoSinOpcionesJava({ Path: 'p', _JAVA_OPTIONS: '-Xmx512M', java_tool_options: 'a', JDK_JAVA_OPTIONS: 'b', OTRA: 'c' })
ok(ent.quitadas.length === 3 && ent.env.Path === 'p' && ent.env.OTRA === 'c' && !('_JAVA_OPTIONS' in ent.env),
    'entornoSinOpcionesJava quita las tres (sin mirar mayúsculas) y deja el resto')

// --- Ficheros esenciales, vetos y elección -------------------------------------------
fs.rmSync(base, { recursive: true, force: true })
const dataDir = path.join(base, 'datos')
const dirLauncher = path.join(base, 'launcher')
fs.mkdirSync(dirLauncher, { recursive: true })

const esenciales = ['bin/java.exe', 'bin/javaw.exe', 'bin/java.dll', 'bin/server/jvm.dll', 'lib/modules', 'lib/tzdb.dat', 'lib/jvm.cfg',
    'bin/java', 'lib/server/libjvm.so', 'lib/server/libjvm.dylib']
const crearJava = (home, sin = []) => {
    for(const rel of esenciales){
        if(sin.includes(rel)) continue
        const p = path.join(home, ...rel.split('/'))
        fs.mkdirSync(path.dirname(p), { recursive: true })
        fs.writeFileSync(p, 'x')
    }
    return home
}
const exeDe = home => path.join(home, 'bin', process.platform === 'win32' ? 'javaw.exe' : 'java')

const propio = crearJava(path.join(dataDir, 'runtime', process.arch, 'jdk-21.0.5+11-jre'))
const sistemaRoto = crearJava(path.join(base, 'ProgramFiles', 'Java', 'jre-21.0.8'), ['lib/tzdb.dat'])
const sistemaBueno = crearJava(path.join(base, 'ProgramFiles', 'Java', 'jre-21.0.9'))

ok(ScJava.faltanEsenciales(exeDe(propio)).length === 0, 'Java completo: no falta nada')
ok(ScJava.faltanEsenciales(exeDe(sistemaRoto)).includes('lib/tzdb.dat'), 'Java sin tzdb.dat: lo detecta')
ok(ScJava.esPropio(exeDe(propio), dataDir) && !ScJava.esPropio(exeDe(sistemaBueno), dataDir), 'esPropio distingue el nuestro')

// Falso JavaGuard: mismo orden y ranking que Helios (versión más alta y JRE primero).
const version = home => parseInt(/21\.0\.(\d+)/.exec(home)[1])
const guard = rutas => ({
    getValidatableJavaPaths: async () => rutas(),
    resolveJvmSettings: async ps => Object.fromEntries(ps.map(p => [p, { 'os.arch': process.arch }])),
    filterApplicableJavaPaths: aj => Object.keys(aj).map(p => ({ path: p, semver: { major: 21, minor: 0, patch: version(p) } })),
    rankApplicableJvms: d => d.sort((a, b) => b.semver.patch - a.semver.patch),
    javaExecFromRoot: exeDe
})

;(async () => {
    const settings = Object.fromEntries(['amd64', 'x86_64', 'x64', 'arm64', 'aarch64', 'x86', 'unknown']
        .map(cpu => [cpu, { 'os.arch': cpu }]))
    for(const os of ['darwin', 'linux']){
        const intel = ScJava.compatibleSettings(settings, os, 'x64')
        const arm = ScJava.compatibleSettings(settings, os, 'arm64')
        ok(Object.keys(intel).join() === 'amd64,x86_64,x64', os + ' Intel rejects ARM and 32-bit Java')
        ok(Object.keys(arm).join() === 'arm64,aarch64' && arm.arm64['os.arch'] === 'aarch64', os + ' ARM rejects Intel Java')
    }
    ok(ScJava.compatibleSettings(settings, 'win32', 'x64') === settings, 'Windows keeps its Java policy')
    let e = await ScJava.elegir(dataDir, dirLauncher, '>=21 <22', guard(() => [sistemaRoto, sistemaBueno, propio]))
    ok(e && e.path === propio, 'con el nuestro presente se elige el nuestro aunque el del sistema sea más nuevo')

    fs.rmSync(path.join(dataDir, 'runtime'), { recursive: true, force: true })
    e = await ScJava.elegir(dataDir, dirLauncher, '>=21 <22', guard(() => [sistemaRoto, sistemaBueno]))
    ok(e === null, 'sin el nuestro: null (= descargar el nuestro), aunque haya uno del sistema')

    e = await ScJava.elegir(dataDir, dirLauncher, '>=21 <22', guard(() => [sistemaRoto, sistemaBueno]), true)
    ok(e && e.path === sistemaBueno, 'descarga fallida: el del sistema completo, nunca el que no tiene tzdb.dat')

    ScJava.marcarPropioBloqueado(dirLauncher)
    e = await ScJava.elegir(dataDir, dirLauncher, '>=21 <22', guard(() => [sistemaRoto, sistemaBueno]))
    ok(e && e.path === sistemaBueno, 'tras un SC-14 (nuestro bloqueado): vale el del sistema (el .msi)')
    ok(!ScJava.propioBloqueadoReciente(dirLauncher, Date.now() + 25 * 3600 * 1000), 'el bloqueo caduca al día')

    ScJava.vetar(dirLauncher, exeDe(sistemaBueno))
    e = await ScJava.elegir(dataDir, dirLauncher, '>=21 <22', guard(() => [sistemaRoto, sistemaBueno]), true)
    ok(e === null, 'vetado el bueno y roto el otro: null (= descargar el nuestro)')
    ok(fs.existsSync(sistemaBueno), 'vetar no borra el Java del sistema')

    // Ticket #0415: la búsqueda del sistema no termina nunca.
    const libre = path.join(base, 'launcher-0415')
    fs.mkdirSync(libre, { recursive: true })
    const colgado = { ...guard(() => []), getValidatableJavaPaths: () => new Promise(() => {}) }
    const guardia = p => Promise.race([p, new Promise(r => setTimeout(() => r('COLGADO'), 3000))])
    ok(await guardia(ScJava.elegir(dataDir, libre, '>=21 <22', colgado)) === null, 'búsqueda colgada y sin el nuestro: null sin esperar (= descargar)')
    ok(await guardia(ScJava.elegir(dataDir, libre, '>=21 <22', colgado, true, 200)) === null, 'búsqueda colgada como reserva: corta al llegar al tope')
    // En Mac helios busca en Contents/Home: aquí exeDe va directo a bin, igual que el falso guard.
    crearJava(propio)
    e = await guardia(ScJava.elegir(dataDir, libre, '>=21 <22', colgado))
    ok(e && e.path === propio, 'búsqueda colgada con el nuestro ya bajado: se usa el nuestro')

    // Lo mismo en helios (parche 13): sin PowerShell y con una versión sin JavaHome en el registro.
    if(process.platform === 'win32'){
        const cp = require('child_process')
        const execReal = cp.exec
        let conPowershell = false
        cp.exec = (...a) => { conPowershell = true; return execReal(...a) }
        const { win32DriveMounts, Win32RegistryJavaDiscoverer } = require('helios-core/java')
        ok((await win32DriveMounts()).length === 1 && !conPowershell, 'las unidades se miran sin abrir PowerShell')
        cp.exec = execReal
        const winreg = require('winreg')
        const { keyExists, keys } = winreg.prototype
        winreg.prototype.keyExists = function(cb){ setImmediate(() => cb(null, this.key.endsWith('JDK'))) }
        winreg.prototype.keys = function(cb){
            setImmediate(() => cb(null, [{ key: this.key + '\\21', get: (_n, c) => c(new Error('sin JavaHome'), null) }]))
        }
        const r = await guardia(new Win32RegistryJavaDiscoverer().discover())
        ok(Array.isArray(r) && r.length === 0, 'versión de Java sin JavaHome en el registro: la búsqueda termina')
        Object.assign(winreg.prototype, { keyExists, keys })
    }

    // Reparación: anotar y repetida
    ok(ScJava.reparacionReciente(dirLauncher) === false, 'sin reparaciones: no es repetida')
    ok(ScJava.anotarReparacion(dirLauncher) === false, 'primera reparación: no repetida')
    ok(ScJava.reparacionReciente(dirLauncher) === true, 'tras reparar: la siguiente es repetida')
    ok(ScJava.reparacionReciente(dirLauncher, Date.now() + 3 * 3600 * 1000) === false, 'pasadas 3 h ya no cuenta como repetida')

    // quitarRuntime
    crearJava(path.join(dataDir, 'runtime', process.arch, 'jdk-21'))
    ok(ScJava.quitarRuntime(dataDir) === true && !fs.existsSync(path.join(dataDir, 'runtime')), 'quitarRuntime borra runtime')
    fs.mkdirSync(path.join(dataDir, 'runtime-roto-123'), { recursive: true })
    ScJava.limpiarApartados(dataDir)
    ok(!fs.existsSync(path.join(dataDir, 'runtime-roto-123')), 'limpiarApartados borra runtime-roto-*')

    console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLOS`)
    process.exit(fallos === 0 ? 0 : 1)
})()
