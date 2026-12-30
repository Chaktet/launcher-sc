/**
 * Todas las pruebas que no necesitan abrir el launcher: npm test
 *
 * Se pasan solas antes de compilar el instalador firmado (predist:win:firmado) y en GitHub Actions.
 * prueba-actualiza-mac.js va aparte: necesita un Mac y el .app ya compilado.
 */
const { spawnSync } = require('child_process')
const path = require('path')

const PRUEBAS = ['prueba-ram.js', 'prueba-adaptativo.js', 'prueba-indice-mojang.js', 'prueba-consultas.js', 'prueba-lista.js', 'prueba-reintentos.js', 'prueba-rutas.js','prueba-candados.js', 'prueba-java-roto.js', 'prueba-cuelgues.js', 'prueba-carpeta-datos.js', 'prueba-configs-danados.js', 'prueba-reinstalar.js', 'prueba-skin-premium.js', 'prueba-inicio.js', 'prueba-ui.js', 'prueba-paisajes.js', 'prueba-actualizacion.js']
let mal = 0
for(const p of PRUEBAS){
    const r = spawnSync(process.execPath, [path.join(__dirname, p)], { encoding: 'utf8', timeout: 240000 })
    const ok = r.status === 0
    console.log(`${ok ? 'OK  ' : 'MAL '} ${p}`)
    if(!ok){
        mal++
        console.log((r.stdout + r.stderr).trim().split('\n').slice(-40).join('\n'))
    }
}
const candidate = '1.22.2'
const env = process.env
if(!mal && process.platform === 'win32' && env.GITHUB_ACTIONS === 'true' &&
    env.RUNNER_ENVIRONMENT === 'github-hosted' && env.GITHUB_REPOSITORY === 'Chaktet/launcher-sc' &&
    env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_REF === 'refs/heads/test/win-' + candidate.replaceAll('.', '') + '-install'){
    const result = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-File',
        path.join(__dirname, 'win-install.ps1'), '-RunInstallerTest', '-Candidate', candidate],
    {stdio: 'inherit', timeout: 900000})
    if(result.status !== 0) mal++
}
console.log(mal === 0 ? 'PRUEBAS OK' : `${mal} FICHEROS DE PRUEBA FALLAN`)
process.exit(mal === 0 ? 0 : 1)
