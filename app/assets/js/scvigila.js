/**
 * Esperas con límite para lo que hace un proceso hijo (ticket #0415).
 *
 * helios-core espera la respuesta del proceso que verifica y descarga sin tiempo máximo. Si algo
 * de fuera lo deja congelado (un antivirus que retiene un fichero, un disco que no contesta) o
 * termina sin avisar, la barra se quedaba puesta para siempre, sin error ni botón de JUGAR, y a
 * nosotros no nos llegaba ningún aviso.
 *
 * Cuenta el silencio, no la duración: mientras lleguen mensajes de progreso, un PC o una conexión
 * lentos pueden tardar lo que necesiten.
 */

/**
 * @param {Promise} promesa Lo que se espera del hijo.
 * @param {ChildProcess} hijo
 * @param {number} silencioMs Tiempo máximo sin un solo mensaje.
 * @returns {Promise} La misma respuesta, o un error con código SC_SILENCIO / SC_SIN_RESPUESTA.
 */
exports.conVigilancia = function(promesa, hijo, silencioMs){
    let reloj = null
    let alMensaje, alCierre
    const limite = new Promise((_resolve, reject) => {
        const fallar = (codigo, texto) => {
            const e = new Error(texto)
            e.code = codigo
            reject(e)
        }
        alMensaje = () => {
            clearTimeout(reloj)
            reloj = setTimeout(() => {
                fallar('SC_SILENCIO', `El proceso de archivos lleva ${Math.round(silencioMs / 1000)} s sin responder`)
                // Que no siga escribiendo por detrás cuando el jugador vuelva a pulsar JUGAR.
                try { hijo.kill() } catch(_e){ /* ya había terminado */ }
            }, silencioMs)
        }
        // Un cierre con otro código ya lo cuenta quien lanzó el proceso (SC-05).
        alCierre = code => {
            if(code === 0){
                fallar('SC_SIN_RESPUESTA', 'El proceso de archivos terminó sin responder')
            }
        }
    })
    hijo.on('message', alMensaje)
    hijo.on('close', alCierre)
    alMensaje()
    return Promise.race([promesa, limite]).finally(() => {
        clearTimeout(reloj)
        hijo.removeListener('message', alMensaje)
        hijo.removeListener('close', alCierre)
    })
}
