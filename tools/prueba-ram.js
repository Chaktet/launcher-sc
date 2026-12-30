const assert = require('assert/strict')
const fs = require('fs')
const vm = require('vm')
const path = require('path')
const perf = require('../app/assets/js/screndimiento')
const GB = 2 ** 30
const dedicated = { renderer: 'NVIDIA', integrada: false }
const shared = { renderer: 'Intel Iris', integrada: true }
const profiles = [[2, 3], [3, 4], [4, 6]].map(([min, rec]) => ({ minimum: min * 1024, recommended: rec * 1024 }))
const plan = (free, cores = 8, gpu = dedicated) => perf.planRam(profiles[2], 16 * GB, free * GB, cores, gpu)
assert.equal(plan(12).max, 7)
assert.equal(plan(12, 2).max, 4)
assert.equal(plan(8, 8, shared).max, 5.5)
assert.equal(plan(8, 8, { renderer: 'Apple M2' }).max, 5.5)
assert.deepEqual(plan(2), { min: 1, max: 4, pressure: true })
assert.equal(perf.memoriaDisponible('linux', GB, null, () => ({ available: 4194304 })), 4 * GB)
assert.equal(perf.memoriaDisponible('darwin', GB, null, () => ({ free: 512 })), GB)
assert.equal(perf.memoriaDisponible('win32', GB), GB)
assert.equal(perf.memoriaDisponible('linux', GB, () => 'MemAvailable: 3145728 kB'), 3 * GB)
assert.equal(perf.memoriaDisponible('linux', GB, () => { throw Error() }), GB)
assert.equal(perf.memoriaDisponible('darwin', GB, null, () => ({ free: 1048576, purgeable: 1048576, fileBacked: 99999999 })), 2 * GB)
assert.equal(perf.perfilRecomendado(16 * GB, 2, dedicated).nivel, 'superlite')
assert.equal(perf.perfilRecomendado(16 * GB, 4, dedicated).nivel, 'lite')
assert.equal(perf.perfilRecomendado(16 * GB, 8, dedicated).nivel, 'pro')
for(const ram of profiles){
    for(const total of [4, 6, 8, 12, 16, 32, 64]){
        for(const cores of [2, 4, 8, 16]){
            for(const gpu of [dedicated, shared, {}]){
                let last = 0
                for(let free = 0; free <= total; free += 0.5){
                    const p = perf.planRam(ram, total * GB, free * GB, cores, gpu)
                    assert(p.min <= p.max && p.max >= last && p.max >= ram.minimum / 1024)
                    assert(p.max <= ram.recommended / 1024 + 1 && Number.isInteger(p.max * 2))
                    if(!p.pressure) assert(p.max <= free - 1.5 && p.max <= total - 2.5)
                    last = p.max
                }
            }
        }
    }
}
// Exercise the renderer's actual pre-launch config writes, including switching to manual.
const src = fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts/scprevias.js'), 'utf8')
const start = src.indexOf('function scAplicarRamAutomatica(')
const fn = src.slice(start, src.indexOf('\n}', start) + 2)
let auto = true, current = plan(12), max, min, saves = 0
const api = {
    getRamAuto: () => auto, getMaxRAM: () => max, getMinRAM: () => min,
    setMaxRAM: (_, v) => { max = v }, setMinRAM: (_, v) => { min = v }, save: () => { saves++ }
}
const apply = vm.runInNewContext('(' + fn + ')', {
    ConfigManager: api, ScRendimiento: { ...perf, planRam: () => current }, loggerLanding: { info(){} }
})
const server = { rawServer: { id: 'pro' } }
apply(server)
apply(server)
assert.deepEqual([min, max, saves], ['1G', '7G', 1])
current = plan(8, 8, shared)
apply(server)
assert.deepEqual([min, max, saves], ['1G', '5632M', 2])
auto = false
current = plan(3)
apply(server)
assert.equal(saves, 2)
// The two manual sliders have different lower bounds. Moving the maximum
// below the starting heap must keep the value and thumb position together.
const ui = fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts/settings.js'), 'utf8').replace(/\r/g, '')
const change = ui.slice(ui.indexOf('settingsMaxRAMRange.onchange ='), ui.indexOf('function calculateRangeSliderMeta')).split('/**')[0]
const slider = (min, value) => ({ getAttribute: key => ({ min, value, max: 16, step: 0.5 })[key] })
const startSlider = slider(1, 6)
const controls = {
    settingsMinRAMRange: startSlider, settingsMaxRAMRange: slider(4, 4),
    settingsMinRAMLabel: {}, settingsMaxRAMLabel: {}, os: require('os'),
    updateRangedSlider: (s, value, position) => {
        assert.equal(s, startSlider)
        assert.equal(value, 4)
        assert.equal(position, 20)
    }
}
const meta = ui.indexOf('function calculateRangeSliderMeta')
vm.runInNewContext(ui.slice(meta, ui.indexOf('\n}', meta) + 2) + '\n' + change, controls)
controls.settingsMaxRAMRange.onchange({ target: { getElementsByClassName: () => [{ style: {} }] } })
assert.equal(controls.settingsMinRAMLabel.innerHTML, '4.0G')

// Exercise the production config module without reading or writing a real profile.
const configSource = fs.readFileSync(path.join(__dirname, '../app/assets/js/configmanager.js'), 'utf8')
for(const platform of ['win32', 'darwin', 'linux']){
    const manager = {}
    vm.runInNewContext(configSource + '\nconfig = DEFAULT_CONFIG', {
        exports: manager, process: { platform, env: process.env },
        require(id){
            const mocks = {
                'fs-extra': { existsSync: () => false },
                'helios-core': { LoggerUtil: { getLogger: () => ({}) } },
                '@electron/remote': { app: { getPath: () => __dirname } },
                './scsesion': { crear: () => ({}) }, './screndimiento': perf
            }
            return mocks[id] || require(id)
        }
    })
    for(const [suffix, profile] of [['SuperLite', 0], ['Lite', 1], ['', 2]]){
        const id = 'ServidorCobblemon' + suffix + '-1.21.1'
        const run = (major = 21) => manager.getLaunchJVMOptions(id, major)
        manager.ensureJavaConfig(id, { suggestedMajor: 21 }, profiles[profile])
        const stock = manager.getJVMOptions(id)
        const expected = [...stock]
        assert(stock.includes('-XX:G1HeapRegionSize=32M'))
        assert.equal(run(), stock)
        manager.setMinRAM(id, '1G')
        for(const maximum of ['2G', '2560M', '3G', '3584M', '4G', '4608M', '6G']){
            manager.setMaxRAM(id, maximum)
            const options = run()
            if(!suffix || maximum === '4608M' || maximum === '6G'){
                assert.equal(options, stock)
                continue
            }
            assert.deepEqual([...options], [
                '-XX:+UnlockExperimentalVMOptions', '-XX:+UseG1GC', '-XX:G1NewSizePercent=10',
                '-XX:G1ReservePercent=10', '-XX:MaxGCPauseMillis=50', '-XX:G1HeapRegionSize=2M',
                maximum === '2G' ? '-XX:MinHeapFreeRatio=40' : '-XX:MinHeapFreeRatio=20',
                maximum === '2G' ? '-XX:MaxHeapFreeRatio=50' : '-XX:MaxHeapFreeRatio=35',
                '-XX:+UseStringDeduplication',
                ...(platform === 'win32' ? ['-Dorg.lwjgl.system.allocator=system'] : []),
                stock.at(-1)
            ])
            assert(stock.at(-1).startsWith('-Dorg.lwjgl.system.SharedLibraryExtractPath='))
            assert.equal(manager.getMaxRAM(id), maximum)
            assert.equal(manager.getMinRAM(id), '1G')
            assert.equal(run(17), stock)
            const allocator = '-Dorg.lwjgl.system.allocator=jemalloc'
            for(const arg of [allocator, { value: allocator }, { value: ['-Dfoo', allocator] }]){
                assert.equal(manager.getLaunchJVMOptions(id, 21, [arg]), stock)
            }
            manager.setAdaptive(false)
            assert.equal(run(), stock)
            manager.setAdaptive(true)
            manager.setRamAuto(id, false)
            assert.equal(run(), stock)
            manager.setRamAuto(id, true)
            for(const custom of [[], ['-XX:+UseZGC'], [...stock, allocator], [...stock, '-Dsc.memoria.shared=false'],
                [...stock.slice(0, -1), '-Dorg.lwjgl.system.SharedLibraryExtractPath=custom']]){
                manager.setJVMOptions(id, custom)
                assert.equal(run(), custom)
            }
            manager.setJVMOptions(id, stock)
            assert.deepEqual([...manager.getJVMOptions(id)], expected)
        }
    }
}
