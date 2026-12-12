const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const src = fs.readFileSync(path.join(__dirname, '../app/assets/js/scripts/avisos.js'), 'utf8')
const ticks = [], focus = [], calls = [0, 0]
let playing = true, attended = false
vm.runInNewContext(src.slice(src.indexOf('function scProgramarConsulta'), src.indexOf('// Another profile:')), {
    scJugandoAhora: () => playing,
    scVentanaAtendida: () => attended,
    setInterval: fn => ticks.push(fn),
    window: { addEventListener: (event, fn) => { assert.equal(event, 'focus'); focus.push(fn) } },
    scRevisarModpackRemoto: () => calls[0]++,
    scNovServPedir: () => calls[1]++,
    SC_AVISO_MODPACK_CADA: 600000, SC_NOVSERV_CADA: 600000
})
const run = list => list.forEach(fn => fn())
for(let i = 0; i < 6; i++){ run(ticks) }
run(focus)
assert.deepEqual(calls, [0, 0])
attended = true
run(focus)
run(focus)
assert.deepEqual(calls, [1, 1])
run(ticks)
assert.deepEqual(calls, [2, 2])
attended = false
playing = false
run(ticks)
assert.deepEqual(calls, [3, 3])

// Low graphics only applies when the player explicitly selects the preset.
const perf = require('../app/assets/js/screndimiento')
const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'sc-low-'))
const options = path.join(dir, 'options.txt')
try {
    assert.equal(perf.aplicarCalidad(dir, 'bajo'), false)
    fs.writeFileSync(options, 'renderDistance:9\r\nmaxFps:90\r\nkey_key.jump:key.keyboard.space\r\n')
    for(const [level, distance] of [['medio', 10], ['alto', 14], ['bajo', 5], ['bajo', 5]]){
        assert.equal(perf.aplicarCalidad(dir, level), true)
        const lines = fs.readFileSync(options, 'utf8').split('\r\n')
        assert.deepEqual(lines.filter(l => l.startsWith('renderDistance:')), ['renderDistance:' + distance])
        assert(lines.includes('maxFps:90') && lines.includes('key_key.jump:key.keyboard.space'))
    }
} finally {
    fs.rmSync(dir, { recursive: true, force: true })
}
