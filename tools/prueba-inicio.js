const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const { validar } = require('./helios/ScCacheValidacion')

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-launch-'))
const script = file => fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts', file + '.js'), 'utf8')

function checkLinks(){
    const launch = script('scarranque')
    const download = launch.indexOf('fullRepairModule.download(')
    assert(download >= 0 && launch.indexOf('scQuitarAvisoEnlacesUnaVez()') > download)
    const source = script('scprevias').match(/function scQuitarAvisoEnlacesUnaVez\(\)\{[\s\S]*?\n\}/)[0]
    let playing = false
    const apply = vm.runInNewContext(source + '\nscQuitarAvisoEnlacesUnaVez', {
        require,
        ConfigManager: { getInstanceDirectory: () => root, getSelectedServer: () => '' },
        sc$juegoAbierto: () => playing,
        loggerLanding: { info(){}, warn(message, error){ throw error } }
    })
    const file = path.join(root, 'options.txt')
    const marker = path.join(root, '.sc-enlaces-auto')
    apply()
    assert(!fs.existsSync(marker))
    for(const line of ['', 'chatLinksPrompt:true\r\n']){
        const before = 'other:true\r\n' + line
        fs.writeFileSync(file, before)
        playing = true
        apply()
        assert.equal(fs.readFileSync(file, 'utf8'), before)
        assert(!fs.existsSync(marker))
        playing = false
        apply()
        assert.equal(fs.readFileSync(file, 'utf8'), 'other:true\r\nchatLinksPrompt:false\r\n')
        fs.writeFileSync(file, 'chatLinksPrompt:true\n')
        apply()
        assert.equal(fs.readFileSync(file, 'utf8'), 'chatLinksPrompt:true\n')
        fs.unlinkSync(marker)
    }
}

async function checkFiles(){
    process.env.SC_CACHE_VALIDACION = path.join(root, 'cache.json')
    process.env.SC_VALIDACION_COMPLETA = '1'
    const file = path.join(root, 'payload')
    for(const size of [1048575, 1048576, 1048577]){
        const data = Buffer.alloc(size, 1)
        fs.writeFileSync(file, data)
        const expected = crypto.createHash('sha1').update(data).digest('hex')
        assert(await validar(file, 'sha1', expected))
        data[size - 1] = 2
        fs.writeFileSync(file, data)
        assert(!await validar(file, 'sha1', expected))
        fs.unlinkSync(file)
        assert(!await validar(file, 'sha1', expected))
    }
}

async function checkStaging(){
    const cache = require('./helios/ScCacheValidacion')
    const work = require('./helios/ScWork')
    const queue = require('./helios/ScDescarga')
    process.env.SC_CACHE_VALIDACION = path.join(root, 'cache.json')
    process.env.SC_VALIDACION_COMPLETA = '0'
    const file = path.join(root, 'pack', 'options.txt')
    const hash = crypto.createHash('sha1').update('good').digest('hex')
    const asset = { id: 'options', path: file, url: 'local', size: 4, algo: 'sha1', hash }
    await work.prepare([asset], root, path.join(root, 'instances'), 'test')
    assert(work.managed(asset))
    fs.mkdirSync(path.dirname(file))
    fs.writeFileSync(file, 'old')
    const download = callback => queue.descargarTodo([asset], {
        bajar: async (_url, destination) => {
            assert.notEqual(destination, file)
            assert.equal(fs.readFileSync(file, 'utf8'), 'old')
            callback(destination)
        },
        validar, alRecibir(){}, log: { warn(){} }
    })
    await assert.rejects(download(destination => {
        fs.writeFileSync(destination, 'go')
        throw new Error('offline')
    }), /offline/)
    await assert.rejects(download(destination => fs.writeFileSync(destination, 'bad!')), { code: 'SC_HASH' })
    let count = 0
    const result = await download(destination => fs.writeFileSync(destination, ++count === 2 ? 'good' : 'bad!'))
    assert.equal(result.repetidos, 1)
    assert.equal(fs.readFileSync(file, 'utf8'), 'good')
    assert.deepEqual(fs.readdirSync(path.dirname(work.temporary(asset))), ['owner'])
    await cache.guardar()
    const saved = JSON.parse(fs.readFileSync(process.env.SC_CACHE_VALIDACION))
    assert.equal(saved.v, 1)
    const entries = saved.f
    assert.equal(Object.keys(entries).length, 1)
    const [entry] = Object.values(entries)
    assert.deepEqual(Object.keys(entry).sort(), ['a', 'h', 'm', 's', 't'])
    assert.equal(entry.m, fs.statSync(file).mtimeMs)
    assert.equal(entry.s, 4)
    assert(!Object.keys(entries)[0].includes('.sc-transfer-'))
    const reads = cache._stats.hasheados
    assert(await validar(file, 'sha1', hash))
    assert.equal(cache._stats.hasheados, reads)

    // A different file with the same size and timestamp must never inherit the temporary's hash.
    const source = work.temporary(asset)
    fs.writeFileSync(source, 'good')
    fs.writeFileSync(file, 'bad!')
    for(const f of [source, file]) fs.utimesSync(f, 1000000000, 1000000000)
    const before = fs.lstatSync(source, { bigint: true })
    const other = fs.lstatSync(file, { bigint: true })
    assert.equal(before.size, other.size)
    assert.equal(before.mtimeNs, other.mtimeNs)
    assert.notEqual(before.ino, other.ino)
    assert(await validar(source, 'sha1', hash))
    await cache.moved(source, file)
    assert(!await validar(file, 'sha1', hash))

    // Deterministically reproduce large NTFS IDs even on filesystems with small IDs.
    // The last two IDs alias as Numbers. A 1 ns change can also round to the same ms.
    const id = 2n ** 54n
    assert.equal(Number(id), Number(id + 1n))
    const lstat = fs.promises.lstat
    let identity = id
    let delta = 0n
    fs.promises.lstat = async (name, options) => {
        const st = await lstat(name, options)
        if(name === source || name === file){
            st.ino = name === source ? id : identity
            if(name === file) st.mtimeNs += delta
        }
        return st
    }
    try {
        fs.writeFileSync(file, 'good')
        fs.utimesSync(file, 1000000000, 1000000000)
        for(const [ino, ns, hit] of [[id, 0n, true], [id + 1n, 0n, false], [id, 1n, false]]){
            identity = ino
            delta = ns
            assert(await validar(source, 'sha1', hash))
            await cache.moved(source, file)
            const previous = cache._stats.hasheados
            assert(await validar(file, 'sha1', hash))
            assert.equal(cache._stats.hasheados - previous, hit ? 0 : 1)
        }
    } finally {
        fs.promises.lstat = lstat
    }
}

async function checkCancellation(){
    const { EventEmitter } = require('node:events')
    const transfer = require('../app/assets/js/sccancelpack')
    for(const outcome of ['normal', 'repair', 'old', 'error', 'cancel', 'cancelExit', 'cancelLate', 'cancelError']){
        const child = Object.assign(new EventEmitter(), { connected: true })
        const button = Object.assign(new EventTarget(), { hidden: true })
        let requests = 0
        child.send = message => {
            assert.equal(message.action, 'scCancelPack')
            requests++
        }
        child.disconnect = () => {
            child.connected = false
            child.emit('close', 0)
        }
        let finish, fail
        const work = new Promise((resolve, reject) => { finish = resolve; fail = reject })
        transfer.track(child)
        const run = transfer.run(child, outcome === 'repair' ? null : button, () => work, () => {}, 1000)
        assert(button.hidden)
        if(outcome !== 'old') child.emit('message', { response: 'scPackReady' })
        assert.equal(button.hidden, outcome === 'old' || outcome === 'repair')
        if(outcome.startsWith('cancel')){
            button.dispatchEvent(new Event('click'))
            button.dispatchEvent(new Event('click'))
            assert(button.disabled && transfer.busy())
            assert.equal(requests, 1)
            if(outcome === 'cancel') child.disconnect()
            else if(outcome === 'cancelExit'){
                child.connected = false
                child.emit('exit', 0)
            } else if(outcome === 'cancelError') fail(new Error('offline'))
            else finish()
            assert.equal(await run, false)
            assert.equal(child.connected, false)
        } else if(outcome === 'error'){
            fail(new Error('offline'))
            await assert.rejects(run, /offline/)
        } else {
            child.emit('message', { response: 'scPackFinished' })
            assert(button.hidden)
            finish()
            assert.equal(await run, true)
        }
        if(child.connected) child.disconnect()
        assert(button.hidden && !transfer.busy())
        assert.equal(child.listenerCount('message') + child.listenerCount('close') + child.listenerCount('exit'), 0)
    }
}

async function run(){
    try {
        checkLinks()
        await checkCancellation()
        await checkStaging()
        await checkFiles()
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
}
run().catch(error => {
    console.error(error)
    process.exitCode = 1
})
