'use strict'
// Offline regression tests use the same helpers copied into Helios by postinstall.
const assert = require('assert/strict')
const crypto = require('crypto')
const fs = require('fs')
const os = require('os')
const path = require('path')
const vm = require('vm')
const AdmZip = require('adm-zip')
const perf = require('../app/assets/js/screndimiento')
const Zip = require('../node_modules/helios-core/dist/dl/ScZip')
const queue = require('../node_modules/helios-core/dist/dl/ScDescarga')

const MB = 1024 * 1024
const md5 = data => crypto.createHash('md5').update(data).digest('hex')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-adaptive-'))
const location = 'https://descargas.servidorcobblemon.es/launcher/servers/pack'
function asset(name, data){
    return { path: path.join(tmp, name), id: name, url: location, algo: 'md5', hash: md5(data), size: data.length }
}
function range(source, calls){
    return async (_, from, length) => {
        const offset = from === 'suffix' ? source.length - length : from
        calls.push([offset, length])
        return { bytes: source.subarray(offset,offset + length), size: source.length }
    }
}

function profiles(){
    const servers = ['SC', 'SCLite', 'SCSuperLite'].map(id => ({ rawServer: { id } }))
    const ids = servers.map(s => s.rawServer.id)
    for(const [i,tier] of perf.NIVELES.entries()){
        assert.equal(perf.initialProfile(servers, null, tier), ids[i])
        for(const previous of ids){
            assert.equal(perf.initialProfile(servers, previous, tier), previous)
        }
    }
    assert.equal(perf.initialProfile([servers[2], servers[0]], 'gone', 'lite'), ids[2])
    assert.equal(perf.initialProfile(servers.slice(1), null, 'pro'), ids[1])
    assert.equal(perf.initialProfile([], null, 'lite'), null)
    for(const tier of perf.NIVELES){
        for(let mask = 0; mask < 8; mask++){
            const list = servers.filter((_s, i) => mask & (1 << i))
            assert.equal(perf.perfilDisponible(list, tier), perf.initialProfile(list, null, tier))
        }
    }
    for(const from of ids){
        for(const id of ids.filter(x => x !== from)){
            const defaults = { voice: true, minimap: true, world: true, optional: false }
            const config = () => ({ id, mods: { ...defaults } })
            const modules = Object.entries(defaults).map(([key, def]) => ({
                getRequired: () => ({ value: false, def }), getVersionlessMavenIdentifier: () => key
            }))
            const server = { rawServer: { id }, modules }
            const source = { id: from, mods: { voice: false, minimap: false, world: false, optional: true } }
            const target = config()
            perf.inheritDisabled(source, target, server, tmp)
            assert.deepEqual(target.mods, { voice: false, minimap: false, world: false, optional: false })
            target.mods.voice = true
            perf.inheritDisabled(source, target, server, tmp)
            assert.equal(target.mods.voice, true)
            const custom = config()
            custom.mods.optional = true
            perf.inheritDisabled(source, custom, server, tmp)
            assert.equal(custom.mods.world, true)
            const prior = config()
            const previousRoot = path.join(tmp, 'prior-' + from)
            fs.mkdirSync(path.join(previousRoot, id, 'logs'), { recursive: true })
            perf.inheritDisabled(source, prior, server, previousRoot)
            assert.deepEqual(prior.mods, defaults)
            assert.equal(source.mods.optional, true)
        }
    }
    const gb = MB * 1024
    for(const [renderer, expected] of [['', 'lite'], ['SwiftShader', 'superlite'], ['Radeon 780M', 'lite'], ['NVIDIA', 'pro']]){
        assert.equal(perf.perfilRecomendado(16 * gb, 8, { renderer }).nivel, expected)
    }
    const dimensions = ['--width', 1280, '--height', 720]
    for(const [cores, free] of [[2, 8], [4, 6], [12, 2]]){
        const windowed = ['-Xmx4G', ...dimensions]
        for(let attempt = 0; attempt < 2; attempt++){
            perf.adaptiveJvm(windowed, 16 * gb, free * gb, cores, { renderer: 'NVIDIA' })
            perf.enableJvmFlag(windowed, '-Dsc.memoria.battery')
        }
        assert.deepEqual(windowed, ['-Dsc.memoria.battery=true', '-Dsc.memoria.shared=true', '-Xmx4G', ...dimensions])
    }
    const explicit = [...dimensions, '-Dsc.memoria.shared=false', '-Dsc.memoria.battery=false']
    const copy = [...explicit]
    perf.adaptiveJvm(explicit, 6 * gb, 2 * gb, 2, {})
    perf.enableJvmFlag(explicit, '-Dsc.memoria.battery')
    assert.deepEqual(explicit, copy)
    const flags = ['-Xmx4G']
    perf.adaptiveJvm(flags, 16 * gb, 2 * gb, 8, { renderer: 'NVIDIA' })
    assert.deepEqual(flags, ['-Dsc.memoria.shared=true', '-Xmx4G'])
    const manual = ['-Dsc.memoria.shared=false']
    perf.adaptiveJvm(manual, 6 * gb, 2 * gb, 2, {})
    assert.deepEqual(manual, ['-Dsc.memoria.shared=false'])
    const source = fs.readFileSync(path.resolve(__dirname, '../app/assets/js/configmanager.js'), 'utf8')
    const merge = vm.runInNewContext('(' + source.match(/function validateKeySet\([\s\S]*?\n\}/)[0] + ')')
    const existing = { selectedServer: ids[1], perfilElegido: true, modConfigurations: [{ mods: { 'a:b': false } }] }
    assert.deepEqual(merge({ adaptive: true }, structuredClone(existing)), { ...existing, adaptive: true })
    assert.equal(merge({ adaptive: true }, { adaptive: false }).adaptive, false)
}

function memorySettings(){
    const src = fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts/settings.js'), 'utf8')
    const saved = { MinRAM: '2G', MaxRAM: '4608M' }
    const toggle = { checked: true }
    const sliders = Object.entries({ MinRAM: '1', MaxRAM: '3.5' }).map(([name, value]) => ({
        tagName: 'DIV', classList: { contains: key => key === 'rangeSlider' },
        hasAttribute: a => a === 'serverDependent',
        getAttribute: a => a === 'cValue' ? name : value
    }))
    const save = vm.runInNewContext('(' + src.match(/function saveSettingsValues\(\)[\s\S]*?\n\}/)[0] + ')', {
        document: { getElementById: id => id === 'settingsRamAuto' ? toggle : { querySelectorAll: () => sliders } },
        ConfigManager: { getSelectedServer: () => 'current',
            setMinRAM: (id, v) => { assert.equal(id, 'current'); saved.MinRAM = v },
            setMaxRAM: (id, v) => { assert.equal(id, 'current'); saved.MaxRAM = v } }
    })
    save()
    assert.deepEqual(saved, { MinRAM: '2G', MaxRAM: '4608M' })
    toggle.checked = false
    save()
    assert.deepEqual(saved, { MinRAM: '1G', MaxRAM: '3584M' })
}

function optional(){
    const jar = asset('off.jar', Buffer.from('optional'))
    const mod = { getPath: () => jar.path, hasSubModules: () => false, rawModule: { id: 'sc:off:1', type: 'FabricMod',
        required: { value: false }, artifact: { size: jar.size, MD5: jar.hash } } }
    const server = { rawServer: { id: 'SC' }, modules: [mod] }
    const cfg = JSON.stringify({ id: 'SC', off: [mod.rawModule.id] })
    const size = (config = cfg) => queue.sinRepetir([jar], server, config).length
    assert.equal(size(), 0)
    assert.equal(size('broken'), 1)
    assert.equal(size(cfg.replace('SC', 'other')), 1)
    assert.equal(size(cfg.replace('off:1', 'off:2')), 1)
    server.modules.push({ ...mod, rawModule: { ...mod.rawModule, required: { value: true } } })
    assert.equal(size(), 1)
    server.modules.pop()
    fs.writeFileSync(jar.path, 'damaged')
    assert.equal(size(), 1)
}

function progressDisplay(){
    const src = fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts/landing.js'), 'utf8')
    const labels = { sc2DlSpeed: {}, sc2DlBytes: {} }
    let now = 1
    const display = vm.runInNewContext(src.slice(src.indexOf('const scDl ='), src.indexOf('function setDownloadPercentage'))
        + ';({ start: scDlInicio, progress: scDlProgreso })', {
        Date: { now: () => now }, document: { getElementById: id => labels[id] },
        Lang: { queryJS: (key, vars) => key + (vars?.size || '') }
    })
    display.start(100 * MB)
    now += 4000
    display.progress(40, { network: 4 * MB, mixed: false })
    assert.match(labels.sc2DlSpeed.textContent, /^1,0 MB\/s/)
    display.progress(80, { network: 4 * MB, mixed: true })
    assert.equal(labels.sc2DlSpeed.textContent, 'landing.sc2.downloaded4 MB')
    display.start(100 * MB)
    display.progress(95, { network: 0, mixed: true })
    assert.equal(labels.sc2DlSpeed.textContent, 'landing.sc2.reusing')
    assert.equal(labels.sc2DlBytes.textContent, '95 MB / 100 MB')
    display.start(47 * MB)
    display.progress(2)
    assert.equal(labels.sc2DlBytes.textContent, '963 KB / 47 MB')
    display.progress(5)
    assert.equal(labels.sc2DlBytes.textContent, '2,4 MB / 47 MB')
}

async function recovery(){
    const instances = path.join(tmp, 'instances')
    const common = path.join(tmp, 'common')
    const content = Buffer.alloc(5 * MB, 19)
    const target = asset('instances/SC/resourcepacks/recovery.zip', content)
    const Work = require('../node_modules/helios-core/dist/dl/ScWork')
    const killed = () => {
        // Exit inside the next network request, before any finally blocks can run.
        const child = require('child_process').spawnSync(process.execPath, ['-e', `
const fs = require('fs')
const work = require(${JSON.stringify(require.resolve('../node_modules/helios-core/dist/dl/ScWork'))})
const zip = require(${JSON.stringify(require.resolve('../node_modules/helios-core/dist/dl/ScZip'))})
const [asset, common, instances] = JSON.parse(process.argv[1])
async function main(){
    await work.prepare([asset], common, instances, 'SC')
    fs.writeFileSync(work.temporary(asset), 'incomplete')
    await zip.resume(asset, () => {}, async (_url, offset, length) => {
        if(offset) process.exit(42)
        return { bytes: Buffer.alloc(length, 19) }
    })
}
main().catch(err => { console.error(err); process.exitCode = 1 })
`, JSON.stringify([target, common, instances])], { windowsHide: true, timeout: 15000 })
        assert.equal(child.status, 42, child.stderr?.toString())
    }
    killed()
    await Work.prepare([target], common, instances, 'SC')
    const dir = path.dirname(Work.partial(target))
    const foreign = path.join(dir, 'personal.part')
    fs.writeFileSync(foreign, 'keep')
    assert.equal(fs.statSync(Work.partial(target)).size, 4 * MB)
    assert(!fs.readdirSync(dir).some(x => x.startsWith('tmp-')))
    let result
    const calls = []
    await queue.descargarTodo([target], {
        distribution: { servers: [] }, fetch: range(content, calls), alRecibir: (done, transfer) => { result = {done, transfer} }
    })
    assert.deepEqual(calls, [[4 * MB, MB]])
    assert.deepEqual(result, { done: 5 * MB, transfer: { network: MB, mixed: true } })
    assert.equal(md5(fs.readFileSync(target.path)), target.hash)
    killed()
    const changed = { ...target, hash: '3'.repeat(32) }
    await Work.prepare([changed], common, instances, 'SC')
    assert.deepEqual(fs.readdirSync(dir).sort(), ['owner', 'personal.part'])
    killed()
    await Work.prepare([], common, instances, 'SC')
    assert.deepEqual(fs.readdirSync(dir).sort(), ['owner', 'personal.part'])
    assert.equal(fs.readFileSync(foreign, 'utf8'), 'keep')
}

async function partial(){
    const content = crypto.randomBytes(5 * MB)
    const target = asset('large.jar', content)
    const requests = []
    const fetch = range(content, requests)
    fs.writeFileSync(target.path, 'keep')
    await assert.rejects(Zip.resume(target, () => {}, async (...args) => {
        if(args[1] > 0){
            throw new Error('connection reset')
        }
        return fetch(...args)
    }))
    assert.equal(fs.readFileSync(target.path, 'utf8'), 'keep')
    assert(await Zip.update(target, () => {}, fetch))
    assert.deepEqual(requests.map(x => x[0]), [0, 4 * MB])
    assert.equal(md5(fs.readFileSync(target.path)), target.hash)
    const broken = { ...target, hash: '0'.repeat(32) }
    assert(!await Zip.update(broken, () => {}, fetch))
    const fallback = { distribution: { servers: [] }, fetch: async () => { throw new Error('no range') },
        validar: async (file, algo, hash) => md5(fs.readFileSync(file)) === hash, log: { warn(){} },
        alRecibir(){}, bajar: async (_, file) => fs.writeFileSync(file, 'wrong') }
    await assert.rejects(queue.descargarTodo([broken], fallback), { code: 'SC_HASH' })
    assert.equal(md5(fs.readFileSync(target.path)), target.hash)
    assert(!fs.readdirSync(tmp).some(f => f.includes('.sc-full-') || f.endsWith('.part')))
    assert(!Zip.resumable({ ...target, url: 'https://other.test/download' }))
}

async function packs(){
    const large = crypto.randomBytes(9 * MB)
    const make = marker => {
        const pack = new AdmZip()
        pack.addFile('big.bin', large)
        pack.addFile('marker.txt', Buffer.from(marker))
        for(const e of pack.getEntries()){
            e.header.time = new Date(2026, 0, 1)
        }
        return pack.toBuffer()
    }
    const old = make('prior'), next = make('updated')
    const file = asset('SC-Pack.zip', next)
    fs.writeFileSync(file.path, old)
    const calls = []
    const fetch = range(next, calls)
    await assert.rejects(Zip.delta({ ...file, hash: 'f'.repeat(32) }, () => {}, fetch))
    assert.equal(md5(fs.readFileSync(file.path)), md5(old))
    assert(await Zip.delta(file, () => {}, fetch))
    assert(calls.reduce((n,a) => n + a[1], 0) < MB)
    assert.equal(md5(fs.readFileSync(file.path)), file.hash)
    // Signed mod versions use different sibling folders. Verify the output
    // digest, preserve old versions, and ignore lookalikes and unrelated ZIPs.
    const root = path.join('fabricmod', 'sc_menus_cliente')
    const jar = asset(path.join(root, '2.35.0', 'sc_menus_cliente-2.35.0.jar'), next)
    jar.url = location + '/fabricmods/required/sc-menus-cliente-2.35.0.jar?v=123'
    assert.equal(await Zip.delta(jar, () => {}, fetch), false)
    const prior = path.join(tmp, root, '2.34.0', 'sc_menus_cliente-2.34.0.jar')
    fs.mkdirSync(path.dirname(prior), { recursive: true })
    fs.writeFileSync(prior, old)
    const before = md5(old)
    const skip = { ...jar, url: jar.url.replace('required', 'other') }
    assert.equal(await Zip.delta(skip, () => {}, fetch), false)
    await assert.rejects(Zip.delta({ ...jar, hash: 'f'.repeat(32) }, () => {}, fetch))
    assert(!fs.existsSync(jar.path))
    const chunks = []
    assert(await Zip.update(jar, () => {}, range(next, chunks)))
    assert(chunks.reduce((n,c) => n + c[1], 0) < MB)
    assert.equal(md5(fs.readFileSync(prior)), before)
    assert.equal(md5(fs.readFileSync(jar.path)), jar.hash)
    const ui = asset(path.join('instance', 'resourcepacks', 'Cobblemon Interface.zip'), next)
    assert.equal(await Zip.delta(ui, () => {}, fetch), false)
    fs.mkdirSync(path.dirname(ui.path), { recursive: true })
    fs.writeFileSync(ui.path, old)
    assert(await Zip.delta(ui, () => {}, fetch))
    assert.equal(md5(fs.readFileSync(ui.path)), ui.hash)
    const corrupt = Buffer.from(next)
    corrupt.writeUInt32LE(0, next.length - 22)
    await assert.rejects(Zip.delta(file, () => {}, range(corrupt, [])))
    assert.equal(md5(fs.readFileSync(file.path)), file.hash)
}

async function switches(){
    const blocks = Array.from({ length: 40 }, () => crypto.randomBytes(256 * 1024))
    const make = marker => {
        const pack = new AdmZip()
        for(const [index, bytes] of blocks.entries()){
            const key = String(index).padStart(2, '0')
            pack.addFile(key + '-a.txt', Buffer.from(marker + key))
            pack.addFile(key + '-b.bin', bytes)
        }
        for(const e of pack.getEntries()){
            e.header.time = new Date(2026, 0, 1)
        }
        return pack.toBuffer()
    }
    const first = make('first'), second = make('next')
    const original = path.join(tmp, 'lite', 'SC-Pack.zip')
    fs.mkdirSync(path.dirname(original))
    fs.writeFileSync(original, first)
    const sibling = { rawModule: { type: 'File', artifact: { path: 'resourcepacks/SC-Pack.zip' } }, getPath: () => original }
    const profile = { servers: [{ modules: [sibling] }] }
    const file = asset('super/resourcepacks/SC-Pack.zip', second)
    const calls = []
    assert(await Zip.delta(file, () => {}, range(second, calls), profile))
    assert(calls.length <= 26 && calls.reduce((n,a) => n + a[1], 0) < file.size / 2)
    assert.equal(md5(fs.readFileSync(file.path)), file.hash)
    assert.equal(md5(fs.readFileSync(original)), md5(first))
    fs.unlinkSync(file.path)
    const fetch = range(second, [])
    let changed = false
    await assert.rejects(Zip.delta(file, () => {}, async (...args) => {
        if(!changed){
            fs.writeFileSync(file.path, 'added while downloading')
            changed = true
        }
        return fetch(...args)
    }, profile))
    assert.equal(fs.readFileSync(file.path, 'utf8'), 'added while downloading')
    assert.equal(md5(fs.readFileSync(original)), md5(first))
}

async function menus(){
    const pack = new AdmZip()
    const modules = [], assets = []
    for(let i = 0; i < 120; i++){
        const name = 'config/fancymenu/frame-' + i + '.txt'
        const bytes = Buffer.from('SC frame ' + i)
        const f = asset(name, bytes)
        modules.push({ rawModule: { type: 'File', artifact: { path: name, MD5: f.hash, size: f.size } },
            getPath: () => f.path, hasSubModules: () => false })
        assets.push(f)
        pack.addFile('overrides/' + name, i === 17 ? Buffer.alloc(f.size) : bytes)
    }
    pack.addFile('overrides/mods/unknown.jar', Buffer.from('skip'))
    const bytes = pack.toBuffer()
    const calls = [], fallback = []
    const fetch = async (url, ...args) => url.endsWith('descargas.json')
        ? { bytes: Buffer.from('{"mrpack":"1.2.3"}') } : range(bytes, calls)(url, ...args)
    const server = { modules }
    const result = await queue.descargarTodo(assets, { server, distribution: { servers: [server] }, fetch,
        validar: async (p, a, h) => md5(fs.readFileSync(p)) === h, alRecibir(){}, log: { warn(){} },
        bajar: async (_, file) => { fallback.push(file); fs.writeFileSync(file, 'SC frame 17') } })
    assert.equal(result.bajados, 120)
    assert.deepEqual(fallback, [assets[17].path])
    assert.equal(calls.length, 3)
    assert(!fs.existsSync(path.join(tmp, 'mods')))
    for(const f of assets){
        assert.equal(md5(fs.readFileSync(f.path)), f.hash)
    }
}

async function test(){
    try {
        profiles()
        memorySettings()
        progressDisplay()
        optional()
        await recovery()
        await partial()
        await packs()
        await switches()
        await menus()
        console.log('OK adaptive profiles, optional files, recovery, archives and signed menus')
    } finally {
        if(path.dirname(path.resolve(tmp)) === path.resolve(os.tmpdir()) && path.basename(tmp).startsWith('sc-adaptive-')){
            fs.rmSync(tmp, { recursive: true, force: true })
        }
    }
}
test().catch(err => {
    console.error(err)
    process.exitCode = 1
})
