/**
 * «Reinstalar desde cero» (sugerencia del staff, 10-12-2026).
 *
 * Reparar archivos solo compara los ficheros de la lista con su huella: no quita los mods
 * que el jugador añadió por su cuenta ni rehace los configs que van sin MD5 o que crea el
 * propio mod, y reinstalar el launcher no toca la carpeta de la instancia (ticket #0252).
 * Cuando algo de eso impide arrancar, la salida era borrar la carpeta a mano.
 *
 * Esto vacía la instancia del perfil y deja que la comprobación normal la baje entera.
 * Se guardan solo los datos del jugador que no vuelven a bajar: mundos, capturas, esquemas
 * y los puntos y mapas del minimapa. Todo lo demás (mods propios, configs, options.txt,
 * teclas) vuelve a como viene en la distribución.
 *
 * Cómo, para no dejar nunca la instancia a medias:
 *  1. Se RENOMBRA la carpeta entera a «<id>.borrar-<marca>». En Windows falla si algo la
 *     tiene abierta (un juego que no vimos, el antivirus): entonces no se ha tocado nada.
 *  2. Se crea la carpeta vacía y se devuelven a ella los datos del jugador (renombrar
 *     dentro del mismo disco, instantáneo aunque los mundos pesen GB).
 *  3. Si algo de lo que hay que guardar no se puede devolver, se deshace todo y la
 *     carpeta queda como estaba.
 *  4. La carpeta vieja se borra después, sin prisa: si se corta (PC apagado), la próxima
 *     vez se termina con borrarRestos().
 */
const fs = require('fs')
const path = require('path')

// Datos del jugador que se guardan. Nombres exactos de primer nivel de la instancia.
const CONSERVAR = ['saves', 'screenshots', 'schematics', 'xaero']
// Las copias de puntos del minimapa antiguo (XaeroWaypoints, XaeroWaypoints_BACKUP240807...).
const CONSERVAR_PREFIJO = ['XaeroWaypoints']

const SUFIJO_BORRAR = '.borrar-'

function seConserva(nombre){
    return CONSERVAR.includes(nombre) || CONSERVAR_PREFIJO.some(p => nombre.startsWith(p))
}

/** El id viene de la distribución: nunca debe poder salir de la carpeta de instancias. */
function idValido(id){
    return typeof id === 'string' && id.length > 0 && id !== '.' && id !== '..'
        && !/[\\/:*?"<>|]/.test(id) && !id.includes(SUFIJO_BORRAR)
}

function marca(ahora){
    return new Date(ahora).toISOString().replace(/[-:]/g, '').replace(/\..*$/, '')
}

/**
 * Vacía `<dirInstancias>/<id>` guardando los datos del jugador.
 * Devuelve { ok, conservados: [nombres], vieja: ruta|null, codigo?, error? }. Nunca lanza.
 *  codigo 'id'        id raro: no se toca nada.
 *  codigo 'bloqueado' la carpeta está en uso: no se toca nada.
 *  codigo 'conservar' no se pudo devolver un dato del jugador: se deshizo todo.
 */
function vaciarInstancia(dirInstancias, id, ahora = Date.now()){
    if(!idValido(id)){
        return { ok: false, codigo: 'id', conservados: [], vieja: null, error: `id no válido: ${id}` }
    }
    const dir = path.join(dirInstancias, id)
    if(!fs.existsSync(dir)){
        return { ok: true, conservados: [], vieja: null }
    }
    const vieja = path.join(dirInstancias, id + SUFIJO_BORRAR + marca(ahora))
    try {
        fs.renameSync(dir, vieja)
    } catch(e){
        return { ok: false, codigo: 'bloqueado', conservados: [], vieja: null, error: String(e && e.code || e) }
    }

    const movidos = []
    try {
        fs.mkdirSync(dir, { recursive: true })
        for(const nombre of fs.readdirSync(vieja)){
            if(!seConserva(nombre)) continue
            fs.renameSync(path.join(vieja, nombre), path.join(dir, nombre))
            movidos.push(nombre)
        }
        return { ok: true, conservados: movidos, vieja }
    } catch(e){
        // Deshacer: todo vuelve a la carpeta vieja y esta recupera su nombre.
        let deshecho = true
        try {
            for(const nombre of movidos){
                fs.renameSync(path.join(dir, nombre), path.join(vieja, nombre))
            }
            fs.rmSync(dir, { recursive: true, force: true })
            fs.renameSync(vieja, dir)
        } catch(_e){
            deshecho = false
        }
        return {
            ok: false, codigo: 'conservar', conservados: [], vieja: deshecho ? null : vieja,
            error: String(e && e.code || e) + (deshecho ? '' : ' (sin deshacer: los datos siguen en ' + vieja + ')')
        }
    }
}

/**
 * Borra las carpetas «<id>.borrar-*» que hayan quedado. Solo las de ese id y solo
 * carpetas reales (no enlaces). Devuelve el número de carpetas borradas. Nunca lanza.
 */
async function borrarRestos(dirInstancias, id){
    if(!idValido(id)) return 0
    let n = 0
    let entradas
    try { entradas = await fs.promises.readdir(dirInstancias, { withFileTypes: true }) } catch(_e){ return 0 }
    for(const e of entradas){
        if(!e.isDirectory() || !e.name.startsWith(id + SUFIJO_BORRAR)) continue
        try {
            await fs.promises.rm(path.join(dirInstancias, e.name), { recursive: true, force: true, maxRetries: 3 })
            n++
        } catch(_e){ /* bloqueado: se intenta la próxima vez */ }
    }
    return n
}

module.exports = { vaciarInstancia, borrarRestos, seConserva, idValido, CONSERVAR, CONSERVAR_PREFIJO }
