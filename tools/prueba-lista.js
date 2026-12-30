/**
 * Lista firmada, sesiones cifradas y descarga de ficheros (1.18.0), contra un servidor local.
 *
 *   node tools/prueba-lista.js
 *
 * No toca la red ni la instalación del PC. Sale con 1 si algo falla.
 */
const assert = require('assert')
const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')
const zlib = require('zlib')

const ScLista = require('../app/assets/js/sclista')
const ScSesion = require('../app/assets/js/scsesion')
const ScDescarga = require('./helios/ScDescarga')

const DIR = fs.mkdtempSync(path.join(process.env.SC_PRUEBA_TMP || os.tmpdir(), 'sc-lista-'))
const log = { warn(){}, error(){}, info(){} }
const md5 = b => crypto.createHash('md5').update(b).digest('hex')
const pruebas = []
const prueba = (nombre, fn) => pruebas.push([nombre, fn])

const par = crypto.generateKeyPairSync('ed25519')
const ajeno = crypto.generateKeyPairSync('ed25519')
const CLAVE = par.publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

function publicar(obj, fecha, clave = par.privateKey){
    const datos = Buffer.from(JSON.stringify(obj))
    const p = { v: 1, sha256: crypto.createHash('sha256').update(datos).digest('hex'), bytes: datos.length, fecha,
        java: JSON.stringify({ 21: { name: 'jre.zip', size: 9, sha256: 'a'.repeat(64) } }) }
    p.firma = crypto.sign(null, ScLista.textoFirmado(p), clave).toString('base64')
    return { p, bin: zlib.gzipSync(datos) }
}

/** Servidor con rutas cambiables; apunta lo que se le pide. */
async function servidor(){
    const s = { rutas: {}, pedidas: [] }
    s.http = http.createServer((req, res) => {
        const ruta = req.url.split('?')[0]
        s.pedidas.push(req.url)
        let r = s.rutas[ruta]
        if(typeof r === 'function'){ r = r(req) }
        res.statusCode = r == null ? 404 : 200
        res.end(r == null ? '' : r)
    })
    await new Promise(ok => s.http.listen(0, '127.0.0.1', ok))
    s.base = `http://127.0.0.1:${s.http.address().port}`
    s.poner = ({ p, bin }) => {
        s.rutas['/launcher/lista.json'] = JSON.stringify(p)
        s.rutas[`/launcher/listas/${p.sha256}.bin`] = bin
    }
    return s
}

function nuevaApi(s, nombre, rutas, relevo){
    const carpeta = path.join(DIR, nombre)
    fs.mkdirSync(carpeta, { recursive: true })
    const api = { remoteUrl: s.base + '/launcher/distribution.json', distroPath: path.join(carpeta, 'distribution.json') }
    ScLista.instalar(api, { carpeta, log, clave: CLAVE, rutas, relevo })
    return { api, carpeta }
}

prueba('lista: se acepta la firmada y no se vuelve a bajar si no cambia', async s => {
    s.poner(publicar({ servers: [1] }, 1000))
    const { api } = nuevaApi(s, 'a')
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: [1] })
    assert.strictEqual((await api.scJava(21)).name, 'jre.zip')
    assert.strictEqual(await api.scJava(8), null)
    s.pedidas.length = 0
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: [1] })
    assert.strictEqual(s.pedidas.length, 1)
    assert.match(s.pedidas[0], /lista\.json\?revision=/)
})
prueba('avisos: solo se reutiliza la lista cargada con los dos punteros válidos e idénticos', async s => {
    const { api, carpeta } = nuevaApi(s, 'avisos')
    const first = publicar({ servers: [{ id: 'one' }] }, 1000)
    s.poner(first)
    const loaded = (await api.pullRemote()).data
    api.distribution = { rawDistribution: loaded }
    s.pedidas.length = 0
    assert.strictEqual((await api.scListaParaAvisos()).data, loaded)
    assert.strictEqual(s.pedidas.length, 1)
    assert.match(s.pedidas[0], /lista\.json\?revision=/)

    api.distribution.rawDistribution = JSON.parse(JSON.stringify(loaded))
    assert.notStrictEqual((await api.scListaParaAvisos()).data, api.distribution.rawDistribution)
    api.distribution.rawDistribution = loaded
    s.poner({ p: { ...first.p, fecha: 2000 }, bin: first.bin })
    assert.strictEqual((await api.scListaParaAvisos()).data, null)
    s.poner(first)
    fs.writeFileSync(path.join(carpeta, 'lista-firmada.json'), '{}')
    assert.notStrictEqual((await api.scListaParaAvisos()).data, loaded)

    // A real launch must still re-read and repair a damaged local list.
    fs.writeFileSync(path.join(carpeta, 'lista-firmada.bin'), 'bad data')
    loaded.servers[0].id = 'temporary UI edit'
    s.pedidas.length = 0
    const fresh = (await api.pullRemote(loaded)).data
    assert.deepStrictEqual(fresh, { servers: [{ id: 'one' }] })
    assert(s.pedidas.some(url => url.endsWith('.bin')))
    assert.deepStrictEqual(fs.readFileSync(path.join(carpeta, 'lista-firmada.bin')), first.bin)
    api.distribution.rawDistribution = await api.pullLocal()
    assert.strictEqual((await api.scListaParaAvisos()).data, api.distribution.rawDistribution)
    s.poner(publicar({ servers: [{ id: 'two' }] }, 2000))
    assert.deepStrictEqual((await api.scListaParaAvisos()).data, { servers: [{ id: 'two' }] })
    assert.deepStrictEqual(api.distribution.rawDistribution, fresh)
    s.poner(first)
    assert.deepStrictEqual((await api.scListaParaAvisos()).data, { servers: [{ id: 'two' }] })
})

prueba('lista: firma de otra clave, puntero manipulado o contenido cambiado = rechazada', async s => {
    const { api } = nuevaApi(s, 'b')
    s.poner(publicar({ servers: ['malo'] }, 2000, ajeno.privateKey))
    assert.strictEqual((await api.pullRemote()).data, null)
    const bueno = publicar({ servers: [1] }, 2000)
    s.poner({ p: { ...bueno.p, fecha: 9999 }, bin: bueno.bin })
    assert.strictEqual((await api.pullRemote()).data, null)
    s.poner({ p: { ...bueno.p, java: '{}' }, bin: bueno.bin })
    assert.strictEqual((await api.pullRemote()).data, null)
    s.poner({ p: bueno.p, bin: zlib.gzipSync(Buffer.from('{"servers":[2]}')) })
    assert.strictEqual((await api.pullRemote()).data, null)
    for(const raro of ['null', '[]', '{"sha256":"../x"}', 'no es json']){
        s.rutas['/launcher/lista.json'] = raro
        assert.strictEqual((await api.pullRemote()).data, null)
    }
})
prueba('lista: una más antigua bien firmada no hace retroceder; refirmada sí', async s => {
    const { api } = nuevaApi(s, 'c')
    const vieja = { servers: ['vieja'] }
    s.poner(publicar({ servers: ['nueva'] }, 5000))
    await api.pullRemote()
    s.poner(publicar(vieja, 4000))
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: ['nueva'] })
    s.poner(publicar(vieja, 6000))
    assert.deepStrictEqual((await api.pullRemote()).data, vieja)
})
prueba('lista: copia guardada dañada = se vuelve a bajar; sin servidor = null', async s => {
    const { api, carpeta } = nuevaApi(s, 'd')
    s.poner(publicar({ servers: [7] }, 7000))
    await api.pullRemote()
    fs.writeFileSync(path.join(carpeta, 'lista-firmada.bin'), 'roto')
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: [7] })
    s.rutas = {}
    assert.strictEqual((await api.pullRemote()).data, null)
    await api.writeDistributionToDisk({ servers: [7] })
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(api.distroPath)), { servers: [7] })
    assert.deepStrictEqual(fs.readdirSync(carpeta).filter(f => f.endsWith('.tmp')), [])
})

prueba('lista: si una ruta no responde o sirve algo sin firmar se sigue por la otra, y se vuelve', async s => {
    const otra = await servidor()
    const a = s.base + '/launcher/distribution.json', b = otra.base + '/launcher/distribution.json'
    const { api } = nuevaApi(s, 'rutas', [a, b])
    otra.poner(publicar({ servers: ['ok'] }, 100))
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: ['ok'] })
    assert.strictEqual(api.remoteUrl, b)
    s.poner(publicar({ servers: ['ok2'] }, 200))
    otra.poner(publicar({ servers: ['malo'] }, 300, ajeno.privateKey))
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: ['ok2'] })
    assert.strictEqual(api.remoteUrl, a)
    s.rutas = {}
    assert.strictEqual((await api.pullRemote()).data, null)
    assert.strictEqual(api.remoteUrl, a)
    otra.http.close()
})
prueba('lista: una ruta colgada no gasta el plazo de la otra; si el puntero llega y la lista no, se sigue por la otra', async s => {
    const otra = await servidor()
    const muda = http.createServer(() => {}).listen(0, '127.0.0.1')
    await new Promise(ok => muda.once('listening', ok))
    const a = `http://127.0.0.1:${muda.address().port}/launcher/distribution.json`, b = otra.base + '/launcher/distribution.json'
    const { api } = nuevaApi(s, 'muda', [a, b], 200)
    api.remoteUrl = a
    otra.poner(publicar({ servers: ['ok'] }, 100))
    const t0 = Date.now()
    assert.deepStrictEqual((await api.pullRemote()).data, { servers: ['ok'] })
    assert.ok(Date.now() - t0 < 1500, `tardó ${Date.now() - t0} ms`)
    assert.strictEqual(api.remoteUrl, b)
    muda.closeAllConnections()
    muda.close()
    const nueva = publicar({ servers: ['ok3'] }, 300)
    s.poner(nueva)
    otra.poner(nueva)
    delete otra.rutas[`/launcher/listas/${nueva.p.sha256}.bin`]
    const c = nuevaApi(s, 'sinbin', [b, s.base + '/launcher/distribution.json'], 200)
    c.api.remoteUrl = b
    assert.deepStrictEqual((await c.api.pullRemote()).data, { servers: ['ok3'] })
    assert.strictEqual(c.api.remoteUrl, s.base + '/launcher/distribution.json')
    otra.http.close()
})
prueba('lista: sin red solo vale la copia firmada, nunca el distribution.json suelto', async s => {
    const { api } = nuevaApi(s, 'local')
    fs.writeFileSync(api.distroPath, '{"servers":["de un launcher viejo"]}')
    assert.strictEqual(await api.pullLocal(), null)
    s.poner(publicar({ servers: ['firmada'] }, 100))
    await api.pullRemote()
    assert.deepStrictEqual(await api.pullLocal(), { servers: ['firmada'] })
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(api.distroPath)), { servers: ['firmada'] })
})
prueba('descarga: si el proceso hijo falla, el aviso llega y el hijo termina', async () => {
    const { fork } = require('child_process')
    const hijo = fork(path.join(__dirname, '../node_modules/helios-core/dist/dl/receivers/ReceiverExecutor.js'), ['FullRepairReceiver'], { stdio: 'pipe' })
    const aviso = new Promise(ok => hijo.on('message', ok)), fin = new Promise(ok => hijo.on('close', ok))
    hijo.send({ action: 'validate', commonDirectory: DIR, instanceDirectory: DIR, launcherDirectory: path.join(DIR, 'no-existe'), serverId: 'x', devMode: false })
    const limite = new Promise((_ok, mal) => setTimeout(() => mal(new Error('sin respuesta en 10 s')), 10000).unref())
    assert.strictEqual((await Promise.race([aviso, limite])).response, 'error')
    assert.strictEqual(await Promise.race([fin, limite]), 1)
})

const cuentaMs = () => ({ authenticationDatabase: {
    u1: { type: 'microsoft', accessToken: 'mc', microsoft: { access_token: 'ms', refresh_token: 'rt', expires_at: 5 } },
    u2: { type: 'mojang', accessToken: 'offline' }
} })
const cofre = { isEncryptionAvailable: () => true,
    encryptString: t => Buffer.from('X' + t).reverse(),
    decryptString: b => {
        const t = Buffer.from(b).reverse().toString()
        if(t[0] !== 'X'){ throw new Error('otra clave') }
        return t.slice(1)
    } }

prueba('sesiones: en disco cifradas, en memoria en claro, y vuelta completa', async () => {
    const ses = ScSesion.crear(cofre, 'win32', log)
    const c = cuentaMs()
    assert.strictEqual(ses.pendiente(c), true)
    const disco = ses.cifrar(c)
    assert.deepStrictEqual(c, cuentaMs())
    const acc = disco.authenticationDatabase.u1
    for(const t of [acc.accessToken, acc.microsoft.access_token, acc.microsoft.refresh_token]){
        assert.match(t, /^sc1:/)
    }
    assert.strictEqual(disco.authenticationDatabase.u2.accessToken, 'offline')
    assert.strictEqual(ses.pendiente(disco), false)
    assert.deepStrictEqual(ScSesion.crear(cofre, 'win32', log).descifrar(disco), cuentaMs())
})
prueba('sesiones: ilegibles se conservan en disco hasta volver a entrar; fuera de Windows no se tocan', async () => {
    const disco = ScSesion.crear(cofre, 'win32', log).cifrar(cuentaMs())
    const ses = ScSesion.crear({ ...cofre, decryptString(){ throw new Error('no') } }, 'win32', log)
    const mem = ses.descifrar(disco)
    assert.strictEqual(mem.authenticationDatabase.u1.microsoft.refresh_token, '')
    assert.deepStrictEqual(ses.cifrar(mem), disco)
    mem.authenticationDatabase.u1.microsoft.refresh_token = 'nuevo'
    assert.notStrictEqual(ses.cifrar(mem).authenticationDatabase.u1.microsoft.refresh_token,
        disco.authenticationDatabase.u1.microsoft.refresh_token)
    assert.deepStrictEqual(ScSesion.crear(cofre, 'darwin', log).cifrar(cuentaMs()), cuentaMs())
    const roto = { ...cofre, encryptString(){ throw new Error('no') } }
    assert.deepStrictEqual(ScSesion.crear(roto, 'win32', log).cifrar(cuentaMs()), cuentaMs())
})

// --- Descarga, con el downloadFile y el validador reales de helios-core (parcheado) ---
const { downloadFile } = require('../node_modules/helios-core/dist/dl/DownloadEngine')
const { validateLocalFile } = require('../node_modules/helios-core/dist/common/util/FileUtils')
const modulo = (ruta, datos) => ({ rawModule: { artifact: { MD5: md5(datos) } }, getPath: () => ruta, hasSubModules: () => false })
const opciones = extra => ({ distribution: { servers: [] }, bajar: downloadFile, validar: validateLocalFile, alRecibir(){}, log, ...extra })
const pieza = (s, id, datos, destino) => ({ id, hash: md5(datos), algo: 'md5', size: datos.length, url: s.base + '/' + id, path: destino })

prueba('descarga: copia del otro perfil sin red, y baja si la copia del otro está tocada', async s => {
    const datos = Buffer.from('mod identico')
    const pro = path.join(DIR, 'pro', 'm.jar'), lite = path.join(DIR, 'lite', 'm.jar')
    fs.mkdirSync(path.dirname(pro), { recursive: true })
    fs.writeFileSync(pro, datos)
    const distribution = { servers: [{ modules: [modulo(pro, datos)] }, { modules: [modulo(lite, datos)] }] }
    s.pedidas.length = 0
    let r = await ScDescarga.descargarTodo([pieza(s, 'm', datos, lite)], opciones({ distribution }))
    assert.deepStrictEqual([r.copiados, r.bajados, s.pedidas.length], [1, 0, 0])
    assert.deepStrictEqual(fs.readFileSync(lite), datos)
    fs.writeFileSync(pro, 'mod Identico')
    s.rutas['/m'] = datos
    r = await ScDescarga.descargarTodo([pieza(s, 'm', datos, lite)], opciones({ distribution }))
    assert.deepStrictEqual([r.copiados, r.bajados], [0, 1])
    assert.deepStrictEqual(fs.readFileSync(lite), datos)
})
prueba('descarga: un fichero dañado se repite; si sigue mal, error y no se da por bueno', async s => {
    const datos = Buffer.from('correcto')
    let n = 0
    s.rutas['/d'] = () => ++n < 3 ? Buffer.from('corrupto') : datos
    const destino = path.join(DIR, 'd', 'd.jar')
    const r = await ScDescarga.descargarTodo([pieza(s, 'd', datos, destino)], opciones())
    assert.deepStrictEqual([n, r.repetidos], [3, 2])
    assert.deepStrictEqual(fs.readFileSync(destino), datos)
    s.rutas['/d'] = Buffer.from('corrupto')
    await assert.rejects(ScDescarga.descargarTodo([pieza(s, 'd', datos, destino)], opciones()), { code: 'SC_HASH' })
})
prueba('descarga: 13.500 ficheros sin espera inicial ni destinos repetidos', async () => {
    const assets = Array.from({ length: 13500 }, (_x, i) => ({ id: 'a' + i, hash: 'h', algo: 'sha1', size: 1, url: 'x', path: path.join(DIR, 'n', String(i)) }))
    assert.strictEqual(ScDescarga.sinRepetir([...assets, assets[0], assets[5]]).length, 13500)
    const t0 = Date.now()
    let primera = null, total = 0
    await ScDescarga.descargarTodo(assets, opciones({
        bajar: async (_u, _r, prog) => { primera = primera ?? Date.now() - t0; prog({ transferred: 1 }) },
        validar: async () => true, alRecibir: b => { total = b } }))
    assert.strictEqual(total, 13500)
    assert.ok(primera < 1000, `primera petición a los ${primera} ms`)
})

;(async () => {
    const s = await servidor()
    let mal = 0
    for(const [nombre, fn] of pruebas){
        s.rutas = {}
        try {
            await fn(s)
            console.log('OK   ' + nombre)
        } catch(e){
            mal++
            console.log('MAL  ' + nombre + '\n' + e.stack)
        }
    }
    s.http.close()
    fs.rmSync(DIR, { recursive: true, force: true })
    console.log(mal === 0 ? `TODO OK (${pruebas.length})` : `${mal} FALLOS`)
    process.exit(mal === 0 ? 0 : 1)
})()
