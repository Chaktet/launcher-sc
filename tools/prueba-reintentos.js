// got reintenta cuando no se llega a conectar, y no deja errores sueltos (parche 11 de parche-helios.js).
const assert = require('assert')
const http = require('http')
const net = require('net')
const { pipeline } = require('stream/promises')
const { Writable } = require('stream')
const got = require('got')

const sueltos = []
process.on('uncaughtException', e => sueltos.push(e))
process.on('unhandledRejection', e => sueltos.push(e))

const espera = ms => new Promise(r => setTimeout(r, ms))
const puertoLibre = () => new Promise(r => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
        const { port } = s.address()
        s.close(() => r(port))
    })
})

;(async () => {
    for(const protocolo of ['http', 'https']){
        const url = `${protocolo}://127.0.0.1:${await puertoLibre()}/x`
        let reintentos = 0
        const hooks = { beforeRetry: [() => { reintentos++ }] }
        await assert.rejects(got.get(url, { retry: 1, hooks }), e => e.name === 'RequestError' && e.code === 'ECONNREFUSED')
        assert.strictEqual(reintentos, 1, `${protocolo}: tiene que reintentar una vez`)
        // Las descargas de helios van por stream y solo se repiten si el error es un RequestError.
        await assert.rejects(pipeline(got.stream(url, { retry: 0 }), new Writable({ write(_c, _e, cb){ cb() } })),
            e => e.name === 'RequestError' && e.code === 'ECONNREFUSED')
    }

    // El servidor vuelve antes del segundo intento: la petición sale bien.
    const puerto = await puertoLibre()
    const servidor = http.createServer((_q, r) => r.end('hola'))
    const peticion = got.get(`http://127.0.0.1:${puerto}/`, { retry: 1 })
    peticion.catch(() => {})
    await espera(300)
    await new Promise(r => servidor.listen(puerto, '127.0.0.1', r))
    assert.strictEqual((await peticion).body, 'hola')
    servidor.closeAllConnections()
    servidor.close()

    await espera(1500)
    assert.deepStrictEqual(sueltos.map(String), [], 'no puede quedar ningún error sin capturar')
    console.log('REINTENTOS OK')
    process.exit(0)
})().catch(e => {
    console.error(e)
    process.exit(1)
})
