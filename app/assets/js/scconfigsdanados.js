/**
 * Ajustes de mods dañados por un apagado brusco (ticket #0252, 09-12-2026).
 *
 * Si el PC se apaga de golpe con el juego abierto, Windows puede dejar ficheros que se
 * estaban escribiendo con su tamaño pero llenos de ceros. Un mod que lee su config así
 * falla («Expected BEGIN_OBJECT but was STRING at line 1 column 1») y a veces tumba el
 * juego al arrancar, con un informe de crash que ni siquiera llega a escribirse. Reparar
 * no lo arreglaba: los configs que crea el propio mod no están en la distribución, y los
 * que van sin MD5 (soundphysics.properties) nunca se comparan. Reinstalar tampoco: la
 * carpeta de la instancia se queda.
 *
 * Antes de comprobar ficheros, se borran los de config/ que son todo ceros: el mod los
 * vuelve a crear con sus valores por defecto y la comprobación baja de nuevo los que
 * están en la distribución. Solo se borra lo que es TODO ceros: un fichero con un solo
 * byte distinto puede ser un ajuste raro pero válido del jugador.
 */
const fs = require('fs')
const path = require('path')

// Límites para que un config/ enorme no retrase el arranque: el de PRO tiene ~9.600
// ficheros y casi todos pesan pocos KB.
const MAX_FICHEROS = 40000
const MAX_TAMANO = 4 * 1024 * 1024
const MAX_PROFUNDIDAD = 12

/** ¿Todo el contenido es 0x00? (un fichero vacío NO cuenta: muchos mods lo dejan así a propósito) */
function todoCeros(fichero, tam){
    if(tam <= 0 || tam > MAX_TAMANO) return false
    const fd = fs.openSync(fichero, 'r')
    try {
        const buf = Buffer.alloc(Math.min(tam, 65536))
        let pos = 0
        while(pos < tam){
            const n = fs.readSync(fd, buf, 0, Math.min(buf.length, tam - pos), pos)
            if(n <= 0) return false
            for(let i = 0; i < n; i++) if(buf[i] !== 0) return false
            pos += n
        }
        return true
    } finally {
        fs.closeSync(fd)
    }
}

/**
 * Borra los ficheros de `<instancia>/config` que son todo ceros.
 * Devuelve { borrados: [rutas relativas], revisados, error? }. Nunca lanza.
 */
function limpiarConfigsDanados(dirInstancia){
    const raiz = path.join(dirInstancia, 'config')
    const res = { borrados: [], revisados: 0 }
    try {
        if(!fs.existsSync(raiz)) return res
        const pila = [[raiz, 0]]
        while(pila.length && res.revisados < MAX_FICHEROS){
            const [dir, prof] = pila.pop()
            let entradas
            try { entradas = fs.readdirSync(dir, { withFileTypes: true }) } catch(_e){ continue }
            for(const e of entradas){
                const ruta = path.join(dir, e.name)
                // los enlaces no se siguen: podrían salir de la instancia
                if(e.isDirectory()){
                    if(prof < MAX_PROFUNDIDAD) pila.push([ruta, prof + 1])
                    continue
                }
                if(!e.isFile()) continue
                if(++res.revisados > MAX_FICHEROS) break
                try {
                    const st = fs.statSync(ruta)
                    if(todoCeros(ruta, st.size)){
                        fs.rmSync(ruta, { force: true })
                        res.borrados.push(path.relative(dirInstancia, ruta).replace(/\\/g, '/'))
                    }
                } catch(_e){ /* bloqueado o borrado a la vez: se sigue con el resto */ }
            }
        }
    } catch(e){
        res.error = String(e && e.message || e)
    }
    return res
}

module.exports = { limpiarConfigsDanados, todoCeros }
