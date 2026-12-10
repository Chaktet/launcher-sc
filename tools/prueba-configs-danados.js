/**
 * Pruebas de scconfigsdanados.js (ticket #0252): se borran solo los configs que son todo ceros.
 *
 *   node tools/prueba-configs-danados.js [carpeta-temporal]
 *
 * La carpeta temporal es SC_PRUEBA_TMP o la del sistema (en el PC de Felix, E:/tmp: nunca en C:).
 */
const fs = require('fs')
const path = require('path')
const { limpiarConfigsDanados } = require('../app/assets/js/scconfigsdanados')

const base = process.argv[2] || path.join(process.env.SC_PRUEBA_TMP || require('os').tmpdir(), 'prueba-configs-danados')
let fallos = 0
const ok = (cond, nombre) => {
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${nombre}`)
    if(!cond) fallos++
}

fs.rmSync(base, { recursive: true, force: true })
const cfg = path.join(base, 'config')
fs.mkdirSync(path.join(cfg, 'NoChatReports'), { recursive: true })
fs.mkdirSync(path.join(cfg, 'sound_physics_remastered'), { recursive: true })
const escribe = (rel, datos) => fs.writeFileSync(path.join(cfg, rel), datos)
escribe('NoChatReports/NCR-Common.json', Buffer.alloc(812))                 // dañado: todo ceros
escribe('sound_physics_remastered/soundphysics.properties', Buffer.alloc(70000)) // dañado, más grande que un bloque
escribe('itemzoomer.json', '{"zoom":2}')                                     // bueno
escribe('vacio.json', '')                                                    // vacío: se deja
const casi = Buffer.alloc(500); casi[499] = 0x7d
escribe('casi.json', casi)                                                   // un byte distinto: se deja
fs.writeFileSync(path.join(base, 'options.txt'), Buffer.alloc(100))          // fuera de config/: no se toca

const r = limpiarConfigsDanados(base)
ok(!r.error, 'sin error')
ok(r.borrados.length === 2, `borra 2 (${r.borrados.join(', ')})`)
ok(!fs.existsSync(path.join(cfg, 'NoChatReports/NCR-Common.json')), 'NCR-Common.json borrado')
ok(!fs.existsSync(path.join(cfg, 'sound_physics_remastered/soundphysics.properties')), 'soundphysics.properties borrado')
ok(fs.existsSync(path.join(cfg, 'itemzoomer.json')), 'config bueno intacto')
ok(fs.existsSync(path.join(cfg, 'vacio.json')), 'config vacío intacto')
ok(fs.existsSync(path.join(cfg, 'casi.json')), 'config con un byte distinto intacto')
ok(fs.existsSync(path.join(base, 'options.txt')), 'fuera de config/ intacto')
ok(r.borrados.every(p => p.startsWith('config/')), 'rutas relativas a la instancia')

const sin = limpiarConfigsDanados(path.join(base, 'no-existe'))
ok(!sin.error && sin.borrados.length === 0, 'instancia sin config/: no hace nada')

fs.rmSync(base, { recursive: true, force: true })
console.log(fallos === 0 ? 'CONFIGS DAÑADOS OK' : `${fallos} FALLAN`)
process.exit(fallos === 0 ? 0 : 1)
