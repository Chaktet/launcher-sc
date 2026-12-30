const assert = require('node:assert/strict')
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
console.log('Update marker and restart checks passed')
