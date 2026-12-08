/**
 * Sesiones de Microsoft cifradas en config.json (1.18.0).
 *
 * Por qué: access_token y refresh_token se guardaban en claro. Cualquier programa que leyera
 * el fichero (o alguien a quien el jugador se lo pasara «para mirar un fallo») podía entrar
 * en su cuenta. En Windows se cifran con safeStorage, atado al usuario de Windows: el
 * config.json copiado a otro PC no sirve.
 *
 * Solo en Windows. En Mac, con firma ad hoc, el llavero pediría la contraseña del equipo
 * en cada actualización; en Linux depende de que haya un llavero abierto. Ahí config.json se
 * queda con permisos solo para su dueño.
 *
 * En memoria siempre van en claro: esto solo toca lo que se escribe y lo que se lee.
 */
const PREFIJO = 'sc1:'

/** Aplica fn a cada token de cada cuenta de Microsoft y devuelve una copia; no toca la original. */
function conTokens(config, fn){
    const bd = config.authenticationDatabase
    if(bd == null || typeof bd !== 'object'){
        return config
    }
    const nueva = {}
    for(const [uuid, acc] of Object.entries(bd)){
        if(acc == null || acc.type !== 'microsoft'){
            nueva[uuid] = acc
            continue
        }
        nueva[uuid] = { ...acc, accessToken: fn(acc.accessToken, uuid + '/mc') }
        if(acc.microsoft != null){
            nueva[uuid].microsoft = {
                ...acc.microsoft,
                access_token: fn(acc.microsoft.access_token, uuid + '/ms'),
                refresh_token: fn(acc.microsoft.refresh_token, uuid + '/rt')
            }
        }
    }
    return { ...config, authenticationDatabase: nueva }
}

/**
 * @param {object} safeStorage El de Electron.
 * @param {string} plataforma process.platform
 * @param {object} log
 */
exports.crear = function(safeStorage, plataforma, log){
    // token en claro -> cifrado. save() se llama a menudo y cada cifrado es una llamada al
    // proceso principal.
    const hechos = new Map()
    // Lo que no se pudo descifrar. Se vuelve a escribir tal cual mientras el jugador no entre
    // de nuevo, por si el fallo de Windows era pasajero.
    const ilegibles = new Map()

    const disponible = () => {
        try {
            return plataforma === 'win32' && safeStorage.isEncryptionAvailable()
        } catch(_e){
            return false
        }
    }

    return {
        /** ¿Hay algún token sin cifrar que se pueda cifrar? */
        pendiente(config){
            let hay = false
            conTokens(config, t => {
                hay = hay || (typeof t === 'string' && t !== '' && !t.startsWith(PREFIJO))
                return t
            })
            return hay && disponible()
        },
        cifrar(config){
            const puede = disponible()
            const usados = new Set()
            const res = conTokens(config, (t, donde) => {
                if(t === '' && ilegibles.has(donde)){
                    return ilegibles.get(donde)
                }
                if(!puede || typeof t !== 'string' || t === ''){
                    return t
                }
                usados.add(t)
                if(!hechos.has(t)){
                    try {
                        hechos.set(t, PREFIJO + Buffer.from(safeStorage.encryptString(t)).toString('base64'))
                    } catch(err){
                        // Perder la sesión sería peor que guardarla como hasta ahora.
                        log.warn('No se pudo cifrar una sesión; se guarda sin cifrar.', err.message)
                        return t
                    }
                }
                return hechos.get(t)
            })
            for(const t of hechos.keys()){
                if(!usados.has(t)){
                    hechos.delete(t)
                }
            }
            return res
        },
        descifrar(config){
            return conTokens(config, (t, donde) => {
                if(typeof t !== 'string' || !t.startsWith(PREFIJO)){
                    return t
                }
                try {
                    const claro = safeStorage.decryptString(Buffer.from(t.slice(PREFIJO.length), 'base64'))
                    hechos.set(claro, t)
                    return claro
                } catch(err){
                    // Otro usuario de Windows, otro PC o perfil reinstalado. Con el token vacío,
                    // authmanager.js mantiene la cuenta y al pulsar JUGAR se ofrece volver a entrar.
                    log.warn('No se pudo descifrar una sesión guardada: habrá que volver a entrar.', err.message)
                    ilegibles.set(donde, t)
                    return ''
                }
            })
        }
    }
}