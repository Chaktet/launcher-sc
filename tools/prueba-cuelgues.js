/**
 * Nada tras pulsar JUGAR puede esperar sin fin (ticket #0415). Sin Electron ni red.
 *
 *   node tools/prueba-cuelgues.js
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')
const { EventEmitter } = require('events')
const { fork } = require('child_process')
const ScVigila = require('../app/assets/js/scvigila')

let fallos = 0
const ok = (cond, nombre) => {
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${nombre}`)
    if(!cond) fallos++
}
const espera = ms => new Promise(r => setTimeout(r, ms))
const resultado = p => p.then(v => 'bien:' + v, e => e.code || e.message)
const scripts = path.join(__dirname, '..', 'app', 'assets', 'js', 'scripts')
const tmp = fs.mkdtempSync(path.join(process.env.SC_PRUEBA_TMP || os.tmpdir(), 'prueba-cuelgues-'))

/** Un hijo de verdad que hace lo que diga `codigo`. */
function hijo(codigo){
    const f = path.join(tmp, `h${Math.random().toString(16).slice(2)}.js`)
    fs.writeFileSync(f, codigo)
    return fork(f, [], { stdio: 'ignore' })
}
const respuesta = h => new Promise(r => h.on('message', m => { if(m.fin) r('fin') }))

async function vigilancia(){
    let h = hijo('setInterval(() => {}, 1000)')
    const cerrado = new Promise(r => h.on('close', () => r(true)))
    ok(await resultado(ScVigila.conVigilancia(respuesta(h), h, 700)) === 'SC_SILENCIO', 'hijo congelado: error al llegar al límite')
    ok(await Promise.race([cerrado, espera(5000)]) === true, 'hijo congelado: se cierra, no sigue por detrás')

    h = hijo('process.on("message", () => {}); let n = 0; setInterval(() => process.send(++n < 9 ? { n } : { fin: true }), 300)')
    ok(await resultado(ScVigila.conVigilancia(respuesta(h), h, 2000)) === 'bien:fin', 'hijo lento que va avisando: se le espera más que el límite')
    ok(h.listenerCount('close') === 0 && h.listenerCount('message') === 1, 'al terminar no deja escuchas puestas')
    h.kill()

    h = hijo('process.exit(0)')
    ok(await resultado(ScVigila.conVigilancia(respuesta(h), h, 20000)) === 'SC_SIN_RESPUESTA', 'hijo que sale sin responder: error al momento')

    const falso = new EventEmitter()
    falso.kill = () => {}
    ok(await resultado(ScVigila.conVigilancia(Promise.reject(new Error('EPERM')), falso, 1000)) === 'EPERM', 'el error del hijo llega tal cual')
}

/** Java de mentira: un ejecutable que apunta con qué entorno lo llaman. */
async function java(){
    const guard = require('helios-core/java')
    const { execFileSync } = require('child_process')
    let real = null
    for(const c of [process.env.JAVA_HOME, process.env.SC_PRUEBA_JAVA]){
        if(c && fs.existsSync(guard.javaExecFromRoot(c))) real = c
    }
    if(real == null && process.platform === 'win32'){
        for(const base of ['C:/Program Files/Java', 'C:/Program Files/Eclipse Adoptium']){
            for(const n of fs.existsSync(base) ? fs.readdirSync(base) : []){
                if(fs.existsSync(guard.javaExecFromRoot(path.join(base, n)))) real = path.join(base, n)
            }
        }
    }
    if(real == null){
        console.log('--    sin Java en este equipo: no se prueba _JAVA_OPTIONS')
        return
    }
    process.env._JAVA_OPTIONS = '-XX:OpcionQueNoExiste'
    try {
        let roto = false
        try {
            execFileSync(guard.javaExecFromRoot(real).replace('javaw.exe', 'java.exe'), ['-version'], { stdio: 'ignore' })
        } catch(_e){
            roto = true
        }
        ok(roto, '_JAVA_OPTIONS con una opción mala impide arrancar Java (la prueba sirve)')
        const d = await guard.getHotSpotSettings(guard.javaExecFromRoot(real))
        ok(d != null && d['java.version'] != null, 'aun así el launcher da ese Java por bueno: lo lanza sin ella')
    } finally {
        delete process.env._JAVA_OPTIONS
    }
}

/** La puerta de actualización con la descarga parada. */
function puerta(){
    const relojes = new Map()
    let id = 0
    const nodos = new Map()
    const nodo = () => ({ style: {}, attrs: {}, textContent: '', innerHTML: '', setAttribute(k, v){ this.attrs[k] = v },
        removeAttribute(k){ delete this.attrs[k] }, hasAttribute(k){ return k in this.attrs }, getAttribute(k){ return this.attrs[k] },
        addEventListener(){}, querySelector(s){ return de(s) }, appendChild(){} })
    const de = s => { if(!nodos.has(s)) nodos.set(s, nodo()); return nodos.get(s) }
    const ctx = vm.createContext({
        console: { warn(){}, error: console.error }, process, Number, String, Math, Date, Promise,
        require: m => m === 'os' ? os : {}, localStorage: { getItem: () => null, setItem(){} }, ipcRenderer: { send(){} }, shell: {},
        Lang: { queryJS: () => '' }, setInterval: () => 0, clearInterval(){},
        setTimeout: (f, ms) => { relojes.set(++id, { f, ms }); return id }, clearTimeout: n => relojes.delete(n),
        document: { getElementById: s => de('#' + s), body: {}, addEventListener(){} }
    })
    vm.runInContext(fs.readFileSync(path.join(scripts, 'scpuerta.js'), 'utf8'), ctx)
    const estado = () => de('#scPuerta').attrs.estado
    const vence = () => { for(const [k, r] of [...relojes]){ relojes.delete(k); r.f() } }

    ctx.scPuerta('update-available', { version: '9.9.9' })
    ok(estado() === 'disponible' && relojes.size === 1, 'actualización: con la descarga en marcha hay un reloj')
    ctx.scPuerta('download-progress', { percent: 5 })
    ok(estado() === 'descargando' && relojes.size === 1, 'cada avance reinicia el reloj, no suma otro')
    vence()
    ok(estado() === 'error' && de('#scPuertaSaltar').textContent !== '', 'descarga parada: sale «Jugar sin actualizar»')
    ctx.scPuerta('download-progress', { percent: 6 })
    ok(estado() === 'descargando', 'si vuelve a moverse, sigue')
    ctx.scPuerta('update-downloaded', { version: '9.9.9' })
    ok(estado() === 'lista' && relojes.size === 0, 'descargada: sin reloj')

    vm.runInContext('scPuertaPinta("disponible")', ctx)
    ctx.scPuerta('realerror', { message: 'Command failed: Get-AuthenticodeSignature : no pudo cargarse' })
    ok(estado() === 'error' && /firma|comprobar/i.test(de('#scPuertaTitulo').textContent), 'PowerShell estropeado: se le manda a instalar a mano')
    vm.runInContext('scPuertaPinta("disponible")', ctx)
    ctx.scPuerta('realerror', { message: 'net::ERR_CONNECTION_RESET' })
    ok(/descargar/i.test(de('#scPuertaTitulo').textContent), 'un corte de red mantiene su mensaje')
}

/** El clic de JUGAR sigue aunque reviente una comprobación previa. */
async function jugar(){
    const src = fs.readFileSync(path.join(scripts, 'landing.js'), 'utf8').replace(/\r\n/g, '\n')
    const ini = src.indexOf('document.getElementById(\'launch_button\').addEventListener(\'click\'')
    const cuerpo = src.slice(ini, src.indexOf('\n})\n', ini) + 4)
    let clic, buscado = 0
    const errores = []
    vm.runInNewContext('let scComprobandoJugar = false, scModoReparacion = false, proc = null;' + cuerpo, {
        document: { getElementById: () => ({ addEventListener: (_e, f) => { clic = f } }) },
        loggerLanding: { info(){}, warn(){}, error: m => errores.push(m) }, scPuertaBloquea: () => false,
        scAvisarJuegoPrevioAbierto: async () => { throw new Error('EPERM') }, scComprobacionesPrevias: () => true, scAvisarArchivosBorrados: async () => false,
        DistroAPI: { getDistribution: async () => ({ getServerById: () => ({ effectiveJavaOptions: {} }) }) },
        ConfigManager: { getSelectedServer: () => 'x', getDataDirectory: () => 'x', getJavaExecutable: () => null },
        ScJava: { limpiarApartados(){} }, asyncSystemScan: async () => { buscado++ }, scFalloArranque(){}, SC_ERR: {}, Lang: { queryJS: () => '' }
    })
    await clic()
    ok(buscado === 1 && errores.length === 1, 'JUGAR sigue y lo apunta aunque falle una comprobación previa')
    await clic()
    ok(buscado === 2, 'y el siguiente clic también funciona')
}

(async () => {
    try {
        await Promise.all([vigilancia(), java()])
        puerta()
        await jugar()
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
    console.log(fallos === 0 ? '\nTODO OK' : `\n${fallos} FALLOS`)
    process.exit(fallos === 0 ? 0 : 1)
})().catch(e => { console.error(e); process.exit(1) })
