const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8')
const ui = read('app/assets/js/scripts/uicore.js')
const start = ui.indexOf('function scComprobarActualizacionEnCurso()')
const end = ui.indexOf('\n}', start)
assert.ok(start > 0 && end > start)
const check = new vm.Script(ui.slice(start, end + 2) + '\nscComprobarActualizacionEnCurso()')

function simulate(version, age = 3000){
    const events = []
    const io = {
        readFileSync: () => JSON.stringify({ version, ts: Date.now() - age }),
        unlinkSync: () => events.push('clear')
    }
    check.runInNewContext({
        remote: { app: { getVersion: () => '1.22.1' } },
        require: name => name === 'fs' ? io : require(name),
        scRutaMarcaActualizando: () => 'update',
        scPuertaGuardaDuracion: () => events.push('duration'),
        scPuertaPinta: state => events.push(state),
        setTimeout: () => events.push('timeout')
    })
    return events
}

assert.deepEqual(simulate('1.22.1'), ['duration', 'clear'])
for(const version of ['1.21.6', '1.22.0', '1.22.1-beta.1', null, {}, 'broken']){
    assert.deepEqual(simulate(version), ['clear'])
}
assert.deepEqual(simulate('1.22.10'), ['terminando', 'timeout'])
assert.deepEqual(simulate('1.22.10', 181000), ['clear'])
assert.deepEqual(simulate('1.22.10', -3600000), ['clear'])

// electron-builder uses this hook after choosing its default launch link.
const installer = read('build/installer.nsh')
const install = installer.match(/!macro customInstall\s+([\s\S]*?)!macroend/)[1]
assert.ok(install.startsWith('StrCpy $launchLink "$appExe"'))
assert.equal(install.match(/\$launchLink/g).length, 1)
for(const link of ['$newStartMenuLink', '$newDesktopLink']){
    assert.ok(install.includes('!insertmacro scRefreshLink "' + link + '"'))
}
assert.ok(installer.includes('${FileExists} "${link}"'))

// A signature verifies who built a file. The fixed Windows download must also
// keep the exact original bytes across updater releases.
const frozen = {
    bytes: 93732760,
    sha256: 'fcf96ab1b4fd9f2b587238410a1d994b6006dc2c94f8b5d898348761afba05b6'
}
const aliases = ['SC-Launcher-setup.exe', 'SC-Launcher-setup-1.0.0.exe']

async function verifyResponse(response, expected){
    assert.equal(response.status, 200, 'expected the complete installer')
    assert.equal(response.headers.get('content-length'), String(expected.bytes), 'unexpected installer length')
    const hash = createHash('sha256')
    let bytes = 0
    for await(const chunk of response.body){
        bytes += chunk.byteLength
        assert.ok(bytes <= expected.bytes, 'oversized response')
        hash.update(chunk)
    }
    assert.equal(bytes, expected.bytes, 'truncated response')
    assert.equal(hash.digest('hex'), expected.sha256, 'unexpected installer hash')
}

async function verifyFrozenDownloads(){
    const fixture = { bytes: 3, sha256: createHash('sha256').update('abc').digest('hex') }
    const reply = (value, status = 200, size = '3') => ({
        status, headers: new Map([['content-length', size]]),
        body: [Buffer.from(value.slice(0, 1)), Buffer.from(value.slice(1))]
    })
    await verifyResponse(reply('abc'), fixture)
    await assert.rejects(verifyResponse(reply('abd'), fixture), /unexpected installer hash/)
    await assert.rejects(verifyResponse(reply('ab'), fixture), /truncated response/)
    await assert.rejects(verifyResponse(reply('abcd'), fixture), /oversized response/)
    for(const status of [206, 302, 404]){
        await assert.rejects(verifyResponse(reply('abc', status), fixture), /complete installer/)
    }
    await assert.rejects(verifyResponse(reply('', 200, '109846360'), frozen), /installer length/)
    if(!process.argv.includes('--public')) return
    for(const name of aliases){
        const response = await fetch('https://descargas.servidorcobblemon.es/' + name, {
            redirect: 'error',
            headers: { 'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache' },
            signal: AbortSignal.timeout(180000)
        })
        await verifyResponse(response, frozen)
        console.log(name, 'matches signed 1.17.24', frozen.bytes, frozen.sha256)
    }
}

verifyFrozenDownloads().then(() => {
    console.log('Update marker, restart and frozen installer checks passed')
}).catch(error => {
    console.error(error)
    process.exitCode = 1
})
