// Which download failures make the launcher try the direct route (SC_RE_RED in scrutas.js).
const assert = require('assert')
const fs = require('fs')
const path = require('path')

const fuente = fs.readFileSync(path.join(__dirname, '..', 'app', 'assets', 'js', 'scripts', 'scrutas.js'), 'utf8')
const m = fuente.match(/^const SC_RE_RED = \/(.+)\/([a-z]*)$/m)
assert.ok(m, 'SC_RE_RED not found in scrutas.js')
const SC_RE_RED = new RegExp(m[1], m[2])

const cambia = [
    'Error during request (HTTP Response 520)',
    'Error during request (HTTP Response 521)',
    'Error during request (HTTP Response 522)',
    'Error during request (HTTP Response 523)',
    'Error during request (HTTP Response 524)',
    'Request timed out (5006ms).',
    'connect ETIMEDOUT 1.2.3.4:443'
]
const noCambia = [
    'Error during request (HTTP Response 404)',
    'Error during request (HTTP Response 500)',
    'Error during request (HTTP Response 525)',
    'Error during request (HTTP Response 5220)',
    'ENOSPC: no space left on device'
]
for(const t of cambia) assert.ok(SC_RE_RED.test(t), `must switch route: ${t}`)
for(const t of noCambia) assert.ok(!SC_RE_RED.test(t), `must not switch route: ${t}`)
console.log(`prueba-rutas OK (${cambia.length + noCambia.length} casos)`)
