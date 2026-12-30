const assert = require('assert/strict')
const fs = require('fs-extra')
const crypto = require('crypto')
const path = require('path')
const vm = require('vm')
const ui = require('../app/assets/js/sclive')
const pack = require('../app/assets/js/scpackcheck')
const packet = require('../servidor/ui/current.json')
const data = ui.verify(packet)
assert.throws(() => ui.verify({ ...packet, data: { ...data, revision: 10 + data.revision } }))
for(const styles of [{ play: { color: 'url(x)' } }, { login: {} }, { tabs: { gap: 99 } }, { skin: { image: '../x' } }]){
    assert.throws(() => ui.validate({ ...data, styles }))
}
const temp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sc-ui-'))
function testIdleRelease(){
    const scripts = path.join(__dirname, '../app/assets/js/scripts')
    const core = fs.readFileSync(path.join(scripts, 'uicore.js'), 'utf8')
    const code = core.match(/let scLimpiezaPendiente = false[\s\S]*?\n\}/)[0]
    const pending = []
    let released = 0
    let warnings = 0
    const window = {}
    const webFrame = { clearCache(){ released++ } }
    const release = vm.runInNewContext(code + '\nscSoltarMemoriaTemporal', {
        window, webFrame, loggerUICore: { warn(){ warnings++ } }
    })
    release() // No idle callback support.
    window.requestIdleCallback = () => { throw new Error('cannot schedule') }
    release()
    window.requestIdleCallback = fn => pending.push(fn)
    release()
    release()
    assert.equal(pending.length, 1)
    assert.equal(released, 0)
    pending.shift()()
    assert.equal(released, 1)
    const clear = webFrame.clearCache
    webFrame.clearCache = () => { throw new Error('unavailable') }
    release()
    pending.shift()()
    assert.equal(warnings, 2)
    webFrame.clearCache = clear
    release()
    pending.shift()()
    assert.equal(released, 2)
}

async function test(){
    testIdleRelease()
    const file = path.join(temp, 'SC-Pack.zip')
    const options = path.join(temp, 'options.txt')
    const artifact = { size: 4, MD5: crypto.createHash('md5').update('good').digest('hex') }
    const server = { modules: [{ getPath: () => file, rawModule: { artifact } }] }
    fs.writeFileSync(file, 'evil')
    await assert.rejects(pack.verify(server, temp))
    fs.writeFileSync(file, 'good')
    await pack.verify(server, temp)
    fs.writeFileSync(options, 'resourcePacks:["file/SC-Pack.zip","file/custom.zip"]')
    assert.throws(() => pack.active(options))
    fs.writeFileSync(options, 'resourcePacks:["file/custom.zip","file/SC-Pack.zip"]')
    pack.active(options)
    fs.writeFileSync(options, 'sound:1\r\nresourcePacks:[]\r\nresourcePacks:["file/custom.zip","file/SC-Pack.zip"]\r\n')
    pack.normalize(options)
    pack.active(options)
    assert.equal(fs.readFileSync(options, 'utf8'), 'sound:1\r\nresourcePacks:["file/custom.zip","file/SC-Pack.zip"]\r\n')
    assert.throws(() => pack.normalize(options + '.missing'))
    assert.equal(fs.existsSync(options + '.missing'), false)
    const source = fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts/scarranque.js'), 'utf8')
    const DistroAPI = { isDevMode: () => false, pullRemote: async () => ({ data: null }), pullLocal: async () => null, distribution: server }
    const refresh = vm.runInNewContext('(' + source.match(/async function scRefrescarDistribucion[\s\S]+?\n\}/)[0] + ')', {
        DistroAPI, scAlinearCarpetasDistro(){}, SC_DISTRO_REFRESCO_MS: 1, setTimeout, clearTimeout
    })
    await assert.rejects(refresh(console, true), /fresh signed/)
    assert.equal(await refresh(console, false), server)
    let applied = 0
    const el = { clientWidth: 20, scrollWidth: 20, clientHeight: 20, scrollHeight: 20, textContent: 'old' }
    global.document = {
        head: { append(){ applied++ } }, createElement: () => ({ remove(){ applied-- } }),
        querySelector: () => el, querySelectorAll: () => [el], addEventListener(){}
    }
    const flags = new Set()
    global.document.documentElement = {
        hasAttribute: key => flags.has(key),
        toggleAttribute(key, flag){ if(flag){ flags.add(key) } else { flags.delete(key) } },
        setAttribute(key){ flags.add(key) }, removeAttribute(key){ flags.delete(key) }
    }
    global.document.dispatchEvent = () => {}
    const undo = ui.apply({ ...data, labels: {}, off: ['motion','reminders'], hints: { 'SC-03': 'test' } }, new Map())
    assert.equal(flags.size, 2)
    assert.equal(ui.hint('SC-03'), 'test')
    undo()
    assert.equal(flags.size, 0)
    assert.equal(ui.hint('SC-03'), '')
    el.scrollWidth = 80
    assert.throws(() => ui.apply({ ...data, labels: { kicker: 'bad' } }, new Map()))
    assert.equal(el.textContent, 'old')
    assert.equal(applied, 0)
    el.scrollWidth = 20
    let poll
    global.setInterval = fn => { poll = fn }
    let requests = 0
    global.fetch = async () => {
        requests++
        return new Response(JSON.stringify(packet))
    }
    await ui.start(temp)
    assert.equal(applied, 1)
    flags.add('data-sc-game-hidden')
    await poll()
    assert.equal(requests, 1)
    flags.delete('data-sc-game-hidden')
    await poll()
    assert.equal(requests, 2)
    global.fetch = async () => { throw new Error('offline') }
    await ui.start(temp)
    assert.equal(applied, 2)
    let resolve
    global.fetch = () => new Promise(done => { resolve = done })
    const pending = poll()
    el.scrollWidth = 80
    resolve(new Response(JSON.stringify(packet)))
    await pending
    assert.equal(applied, 1)
}
test().finally(() => fs.removeSync(temp))
