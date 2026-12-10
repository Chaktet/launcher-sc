/**
 * Pruebas de screinstalar.js («Reinstalar desde cero»): se vacía la instancia, se guardan
 * los datos del jugador y, si algo falla, la carpeta queda como estaba.
 *
 *   node tools/prueba-reinstalar.js [carpeta-temporal]
 *
 * La carpeta temporal es SC_PRUEBA_TMP o la del sistema (en el PC de Felix, E:/tmp: nunca en C:).
 */
const fs = require('fs')
const path = require('path')
const { vaciarInstancia, borrarRestos, idValido } = require('../app/assets/js/screinstalar')

const base = process.argv[2] || path.join(process.env.SC_PRUEBA_TMP || require('os').tmpdir(), 'prueba-reinstalar')
let fallos = 0
const ok = (cond, nombre) => {
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${nombre}`)
    if(!cond) fallos++
}
const escribe = (rel, datos = 'x') => {
    const f = path.join(base, rel)
    fs.mkdirSync(path.dirname(f), { recursive: true })
    fs.writeFileSync(f, datos)
}
const existe = rel => fs.existsSync(path.join(base, rel))

async function main(){
    fs.rmSync(base, { recursive: true, force: true })
    const ID = 'ServidorCobblemon-1.21.1'
    // Lo que se borra
    escribe(`${ID}/mods/cobblemon.jar`)
    escribe(`${ID}/mods/mod-de-terceros.jar`)
    escribe(`${ID}/config/NoChatReports/NCR-Common.json`, Buffer.alloc(50))
    escribe(`${ID}/options.txt`)
    escribe(`${ID}/.sc-teclas-auto.json`)
    escribe(`${ID}/resourcepacks/pack.zip`)
    // Lo que se guarda
    escribe(`${ID}/saves/Mundo/level.dat`, 'mundo')
    escribe(`${ID}/screenshots/2026-12-10.png`, 'foto')
    escribe(`${ID}/xaero/minimap/Multiplayer_servidor/puntos.txt`, 'puntos')
    escribe(`${ID}/XaeroWaypoints_BACKUP240807/viejo.txt`, 'viejo')
    // Otro perfil y la carpeta común de instancias: no se tocan
    escribe('ServidorCobblemonLite-1.21.1/mods/lite.jar')
    escribe('ServidorCobblemonLite-1.21.1/saves/Otro/level.dat')
    escribe('sc-juego.pid', '123')

    const r = vaciarInstancia(base, ID, Date.UTC(2026, 11, 10, 12, 0, 0))
    ok(r.ok, `vacía la instancia (${r.error || 'sin error'})`)
    ok(!existe(`${ID}/mods`), 'mods (también los de terceros) fuera')
    ok(!existe(`${ID}/config`), 'config fuera')
    ok(!existe(`${ID}/options.txt`) && !existe(`${ID}/.sc-teclas-auto.json`), 'options.txt y marcas de parches fuera')
    ok(!existe(`${ID}/resourcepacks`), 'resourcepacks fuera')
    ok(fs.readFileSync(path.join(base, ID, 'saves/Mundo/level.dat'), 'utf8') === 'mundo', 'mundo guardado intacto')
    ok(existe(`${ID}/screenshots/2026-12-10.png`), 'capturas guardadas')
    ok(existe(`${ID}/xaero/minimap/Multiplayer_servidor/puntos.txt`), 'minimapa guardado')
    ok(existe(`${ID}/XaeroWaypoints_BACKUP240807/viejo.txt`), 'puntos viejos del minimapa guardados')
    ok(r.conservados.sort().join(',') === 'XaeroWaypoints_BACKUP240807,saves,screenshots,xaero', `conservados: ${r.conservados.join(',')}`)
    ok(r.vieja != null && path.basename(r.vieja) === `${ID}.borrar-20261210T120000`, 'carpeta vieja con marca')
    ok(existe('ServidorCobblemonLite-1.21.1/mods/lite.jar') && existe('ServidorCobblemonLite-1.21.1/saves/Otro/level.dat'), 'el otro perfil no se toca')
    ok(existe('sc-juego.pid'), 'ficheros comunes de instancias no se tocan')

    // Restos: se borra la vieja de ESTE perfil, nunca otra carpeta que empiece igual
    escribe('ServidorCobblemonLite-1.21.1.borrar-20260101T000000/x.txt')
    const n = await borrarRestos(base, ID)
    ok(n === 1 && r.vieja != null && !fs.existsSync(r.vieja), 'borrarRestos quita la carpeta vieja')
    ok(existe('ServidorCobblemonLite-1.21.1.borrar-20260101T000000/x.txt'), 'borrarRestos no toca restos de otro perfil')
    ok(existe('ServidorCobblemonLite-1.21.1/mods/lite.jar'), 'borrarRestos no toca otro perfil')

    // Instancia que no existe: nada que hacer
    const sin = vaciarInstancia(base, 'NoExiste-1.0')
    ok(sin.ok && sin.vieja == null, 'sin carpeta: ok sin tocar nada')

    // Ids raros: no se toca nada
    ok(!idValido('..') && !idValido('a/b') && !idValido('a\\b') && !idValido('') && !idValido(null), 'ids raros rechazados')
    const raro = vaciarInstancia(base, '..')
    ok(!raro.ok && raro.codigo === 'id' && existe('sc-juego.pid'), 'id «..» no vacía la carpeta de instancias')

    // Fallo al devolver un dato del jugador (en Windows, p. ej. el antivirus con un mundo
    // abierto): se deshace todo. Se simula sustituyendo renameSync.
    escribe(`${ID}/mods/vuelve.jar`, 'mod')
    const renameReal = fs.renameSync
    let llamadas = 0
    fs.renameSync = (a, b) => {
        llamadas++
        // 1.ª: renombrar la carpeta entera; 2.ª: primer dato del jugador → falla
        if(llamadas === 2) { const e = new Error('ocupado'); e.code = 'EBUSY'; throw e }
        return renameReal(a, b)
    }
    let des
    try { des = vaciarInstancia(base, ID, Date.UTC(2026, 11, 10, 13, 0, 0)) } finally { fs.renameSync = renameReal }
    ok(!des.ok && des.codigo === 'conservar' && des.vieja == null, `fallo al guardar: deshecho (${des.error})`)
    ok(existe(`${ID}/mods/vuelve.jar`) && existe(`${ID}/saves/Mundo/level.dat`), 'tras deshacer, la instancia sigue como estaba')
    ok(!fs.readdirSync(base).some(n => n.startsWith(`${ID}.borrar-`)), 'tras deshacer no queda carpeta .borrar')

    fs.rmSync(base, { recursive: true, force: true })
    console.log(fallos === 0 ? 'REINSTALAR OK' : `${fallos} FALLAN`)
    process.exit(fallos === 0 ? 0 : 1)
}

main().catch(e => { console.error(e); process.exit(1) })
