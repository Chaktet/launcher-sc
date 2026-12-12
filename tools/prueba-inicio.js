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
    const download = launch.indexOf('await fullRepairModule.download')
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

async function run(){
    try {
        checkLinks()
        await checkFiles()
    } finally {
        fs.rmSync(root, { recursive: true, force: true })
    }
}
run().catch(error => {
    console.error(error)
    process.exitCode = 1
})
