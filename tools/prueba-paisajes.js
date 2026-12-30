// Run the actual catalog and downloader against an in-memory player directory.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const src = path.resolve(__dirname, '../app/assets/js/scfondos.js')
const data = new Map()
const requests = []
const root = path.resolve(__dirname, 'example')
const local = file => path.join(root, 'fondos', file)
const retired = 'mercado-2026-12'
const create = (id, fecha) => ({
    id, fecha, nombre: id, archivos: {1280: id + '-s.webp', 1920: id + '-l.webp'}
})
const old = create('sendero', '2026-09-03')
const future = create('farolle', '2032-02-02')
const stale = create(retired, '2026-12-11')
const remote = create('navidad-2026-12', '2026-11-27')
const index = (...fondos) => data.set(local('fondos.json'), JSON.stringify({fondos}))
const image = Buffer.from('RIFF0000WEBP0000')
let seen = retired, selected = old.id, saves = 0, fail = ''
const config = {
    getLauncherDirectory: () => root, getFondoNuevoVisto: () => seen, getFondoElegido: () => selected,
    setFondoNuevoVisto: id => { seen = id }, setFondoElegido: id => { selected = id }, save: () => { saves++ }
}
const sandbox = {
    module: {}, Buffer, process: {pid:10}, window:{innerWidth:1024, devicePixelRatio:1},
    require(name){
        if(name === './configmanager') return config
        if(name === './distromanager') return {}
        if(name === 'https') return Object.freeze({})
        if(name === 'fs') return {
            existsSync: key => data.has(key), mkdirSync(){}, readFileSync: key => data.get(key),
            writeFileSync: (key, value) => data.set(key, value),
            renameSync(tmp, key){ data.set(key, data.get(tmp)); data.delete(tmp) }
        }
        return require(name)
    },
    async fetchImage(route){
        const name = route.split('/').pop()
        requests.push(name)
        if(name === fail || fail === '*') throw Error('offline')
        return image
    }
}
const source = fs.readFileSync(src, 'utf8')
vm.runInNewContext(source + '\npedirConRespaldo = fetchImage', sandbox)
const api = sandbox.module.exports

// Chromium may still claim focus while the native window is in the tray.
function testWindowVisibility(){
    const events = {}
    let mode, ambient
    const element = {
        addEventListener(){}, querySelector: () => element, hasAttribute: attr => attr === 'aria-current',
        toggleAttribute(attr, value){ if(attr === 'data-ambient') ambient = value },
        matches: () => false, style: { display: 'none' }, hidden: true
    }
    const document = {
        documentElement: element, body: { dataset: { scFondo: 'puerto-2026-12' } },
        getElementById: () => element, querySelector: () => null, hasFocus: () => true,
        addEventListener(key, fn){ events[key] = fn }
    }
    const ctx = {
        document, localStorage: { getItem: () => null }, proc: null, require: () => api,
        window: {
            addEventListener(){}, matchMedia: () => element,
            scHarborMotion: () => (run, light) => { mode = !run ? 'off' : light ? 'light' : 'full' }
        },
        ipcRenderer: { on(key, fn){ events[key] = fn } },
        IntersectionObserver: class {
            constructor(fn){ this.observe = () => fn([{ isIntersecting: true }]) }
        },
        MutationObserver: class { observe(){} },
        navigator: { hardwareConcurrency: 8, deviceMemory: 8 },
        getComputedStyle: () => ({backgroundImage:'url("/puerto/puerto.webp")'}),
        getCurrentView: () => 'start', VIEWS: { landing: 'start' },
        ConfigManager: { getBatterySaver: () => false, getSelectedServer: () => 'default' }
    }
    vm.runInNewContext(fs.readFileSync(path.join(path.dirname(src), 'scripts/scpaisajes.js'), 'utf8'), ctx)
    events.DOMContentLoaded()
    assert.equal(mode, 'full')
    for(const [focused, visible, expected] of [[false,true,'light'], [false,false,'off'], [false,true,'light'], [true,true,'full']]){
        events['sc-window-active'](null, focused, visible)
        assert.equal(mode, expected)
        assert.equal(ambient, visible && !focused)
    }
}

async function test(){
    testWindowVisibility()
    index(old, stale, remote)
    data.set(local(old.archivos[1280]), image)
    assert(!api.catalogo().some(x => x.id === retired || x.id === remote.id))
    assert.equal(api.efectivo().id, old.id)
    assert.equal(selected, old.id)
    assert.equal(saves, 1)
    api.efectivo()
    assert.equal(saves, 1)
    const latest = api.masNuevo(api.catalogo())
    assert.equal(latest.id, 'puerto-2026-12')
    assert.equal(api.imagen(latest), 'assets/images/puerto/puerto.webp')
    const valley = 'valle-2026-10'
    assert.equal(api.catalogo().filter(f => f.id === valley && f.incluido).length, 1)
    seen = remote.id
    selected = valley
    assert.equal(api.efectivo().id, valley)
    assert.equal(selected, valley)
    seen = selected = retired
    assert.equal(api.efectivo().id, latest.id)
    assert.equal(selected, null)
    seen = remote.id
    selected = old.id
    index(stale, remote)
    assert.equal(api.efectivo().id, latest.id)
    assert.equal(selected, old.id)
    index(old, stale, future)
    assert.equal(api.efectivo().id, old.id)
    await api.descargar(latest)
    assert.deepEqual(requests, [])
    await api.descargar(future)
    await api.descargar(future)
    assert.deepEqual(requests, ['farolle-s.webp'])
    assert.equal(api.efectivo().id, future.id)
    assert.equal(selected, null)
    sandbox.window.devicePixelRatio = 2
    await api.descargar(future)
    assert.deepEqual(requests.splice(0), ['farolle-s.webp','farolle-l.webp'])
    fail = 'muelle-l.webp'
    await api.descargar(create('muelle', '2026-01-04'))
    assert.deepEqual(requests.splice(0), ['muelle-l.webp','muelle-s.webp'])
    fail = '*'
    await assert.rejects(api.descargar(create('lago', '2026-01-03')), /offline/)
    assert.deepEqual(requests.splice(0), ['lago-l.webp','lago-s.webp'])
    fail = ''
    const broken = create('cima', '2026-01-05')
    broken.sha256 = {1920: '0'.repeat(64)}
    await api.descargar(broken)
    assert.deepEqual(requests.splice(0), ['cima-l.webp','cima-s.webp'])
    assert(!data.has(local('cima-l.webp')))
    assert(data.has(local('cima-s.webp')))
    index({ ...old, archivos: { 1280:'../traversal.png' } })
    assert(!api.catalogo().some(x => x.id === old.id))
    for(const f of api.catalogo().filter(f => f.incluido)){
        for(const asset of Object.values(f.archivos)){
            assert(fs.statSync(path.resolve(__dirname, '../app',asset)).size > 0)
        }
    }
    console.log('Landscape selection, cached migration, resolution, fallback and bundled assets OK')
}
test().catch(error => { console.error(error); process.exitCode = 1 })
