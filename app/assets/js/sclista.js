/**
 * Lista de ficheros firmada (1.18.0).
 *
 * Por qué: distribution.json dice qué mods se instalan y de dónde. Quien pudiera escribir en
 * el servidor de descargas podía meter cualquier .jar en el PC de todos los jugadores. Ahora
 * la lista va firmada con una clave que solo está en el PC desde el que se publica, y el
 * launcher no acepta otra. Los MD5 de la lista cubren después cada fichero.
 *
 * De paso deja de bajarse entera (15 MB) cada 10 minutos. Se publican dos cosas:
 *   /launcher/lista.json          300 bytes: huella, tamaño, fecha y firma de la lista en vigor
 *   /launcher/listas/<sha256>.bin la lista comprimida (1,4 MB), con un nombre que no se repite
 * Si la huella es la que ya tenemos, no se baja nada más. Va comprimida por las dos rutas, sin
 * depender de Cloudflare, y no hay momento en que firma y lista puedan no casar.
 *
 * El puntero lleva también el Java que se instala en Windows (nombre, tamaño y SHA-256): se
 * baja del mismo servidor y es un ejecutable, así que sin firmarlo el hueco seguiría abierto.
 *
 * distribution.json se sigue publicando para los launchers anteriores y las descargas sin
 * launcher. Firma y publica: E:/RESOURCE-MC/herramientas/firma-lista.js (docs/DISTRIBUCION.md).
 */
const crypto = require('crypto')
const fs     = require('fs-extra')
const path   = require('path')
const zlib   = require('zlib')
const { RestResponseStatus } = require('helios-core/common')

const CLAVE_PUBLICA = 'MCowBQYDK2VwAyEARArEUECZ9xvzwOv5NDVnVD5/vCrtP0EHNs+HM+/Z29g='
exports.publicKey = CLAVE_PUBLICA
const CONTEXTO = 'sc-launcher-lista-v1'
// Muy por encima de los 15 MB de hoy; corta un .bin que se infle sin fin.
const TOPE_BYTES = 128 * 1024 * 1024
// Lo que se espera a una ruta antes de preguntar también a la otra.
const RELEVO_MS = 4000

/** Lo que se firma, en un texto fijo: así no depende de cómo se escriba el JSON. */
exports.textoFirmado = function(p){
    return Buffer.from(`${CONTEXTO}\n${p.sha256}\n${p.bytes}\n${p.fecha}\n${p.java}\n`, 'utf8')
}

/** true solo si el puntero tiene la forma esperada y lo firmó nuestra clave. */
exports.punteroValido = function(p, clave = CLAVE_PUBLICA){
    if(p == null || typeof p !== 'object'
        || !/^[0-9a-f]{64}$/.test(p.sha256)
        || !Number.isSafeInteger(p.bytes) || p.bytes <= 0 || p.bytes > TOPE_BYTES
        || !Number.isSafeInteger(p.fecha) || p.fecha <= 0
        || typeof p.java !== 'string' || typeof p.firma !== 'string'){
        return false
    }
    try {
        const publica = crypto.createPublicKey({ key: Buffer.from(clave, 'base64'), format: 'der', type: 'spki' })
        return crypto.verify(null, exports.textoFirmado(p), publica, Buffer.from(p.firma, 'base64'))
    } catch(_e){
        return false
    }
}

/** Descomprime y comprueba contra el puntero. Lanza si no es exactamente la lista firmada. */
exports.abrirLista = function(comprimida, p){
    const datos = zlib.gunzipSync(comprimida, { maxOutputLength: TOPE_BYTES })
    const sha = crypto.createHash('sha256').update(datos).digest('hex')
    if(datos.length !== p.bytes || sha !== p.sha256){
        throw new Error('La lista descargada no es la que dice la firma')
    }
    return JSON.parse(datos.toString('utf8'))
}

async function escribirAtomico(ruta, datos){
    const tmp = `${ruta}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`
    try {
        await fs.writeFile(tmp, datos)
        await fs.rename(tmp, ruta)
    } catch(_err){
        await fs.remove(tmp).catch(() => {})
        // En Windows un antivirus puede tener el fichero abierto y el rename falla: se escribe encima.
        await fs.writeFile(ruta, datos)
    }
}

/**
 * Cambia en la DistributionAPI de helios la descarga de la lista y su escritura en disco.
 *
 * @param {DistributionAPI} api
 * @param {object} o { carpeta, log, rutas, got, clave }. rutas: las direcciones de la lista por las
 * dos rutas (Cloudflare y directa). got, clave y relevo solo los cambian las pruebas.
 */
exports.instalar = function(api, { carpeta, log, rutas = [], got = require('got'), clave = CLAVE_PUBLICA, relevo = RELEVO_MS }){
    const rutaPuntero = path.join(carpeta, 'lista-firmada.json')
    const rutaLista = path.join(carpeta, 'lista-firmada.bin')
    let primera = true
    // El aviso de cada diez minutos solo necesita saber si algo cambió. Se asocia
    // la firma a la lista recién comprobada sin retener las listas anteriores.
    const accepted = new WeakMap()
    function readVerified(bytes, pointer){
        const data = exports.abrirLista(bytes, pointer)
        if(data && typeof data === 'object') accepted.set(data, pointer.firma)
        return data
    }

    /** La última lista buena, o null si no hay o alguien la ha tocado. */
    async function guardada(){
        try {
            const p = await fs.readJson(rutaPuntero)
            return exports.punteroValido(p, clave) ? p : null
        } catch(_e){
            return null
        }
    }
    async function abrirGuardada(p){
        try {
            return readVerified(await fs.readFile(rutaLista), p)
        } catch(_e){
            return null
        }
    }

    // Se pregunta a la ruta en uso y, si falla o tarda más de `relevo`, también a la otra. La que
    // responde queda en remoteUrl y de ahí la toman las descargas y Java. Antes la directa solo se
    // buscaba al fallar una descarga: con Cloudflare bloqueado, una instalación nueva no pasaba de
    // la pantalla de carga. Y sin el relevo, los reintentos de la bloqueada gastaban el plazo de
    // quien llama (30 s al abrir, 15 s en JUGAR) antes de que la buena pudiera contestar.
    // Jugar, reparar y descargar Java siempre vuelven a comprobar el archivo.
    api.pullRemote = () => requestList()
    api.scListaParaAvisos = () => requestList(api.distribution?.rawDistribution)
    async function requestList(loaded){
        // «inicio» separa las aperturas del launcher de las revisiones de cada 10 min en
        // las estadísticas (tools/sc-stats.py), que antes las sumaban todas.
        const motivo = primera ? 'inicio' : 'revision'
        primera = false
        const enUso = api.remoteUrl
        const punteros = pedirPunteros([enUso, ...rutas.filter(r => r !== enUso)], motivo)
        let res = { data: null, responseStatus: RestResponseStatus.ERROR, error: new Error('Ninguna ruta da la lista firmada') }
        // Por orden de respuesta. La segunda solo se usa si con la primera no se llega a la lista.
        for await (const { url, puntero } of punteros){
            res = await traer(url, puntero, loaded)
            if(res.data != null){
                // Si mientras tanto la cambió otro (scrutas.js), manda lo suyo.
                if(url !== enUso && api.remoteUrl === enUso){
                    log.warn(`La lista no llega por ${new URL(enUso).host}: se sigue por ${new URL(url).host}.`)
                    api.remoteUrl = url
                }
                break
            }
        }
        return res
    }

    const TIEMPOS = { lookup: 5000, connect: 5000, secureConnect: 5000, socket: 8000 }

    /** Da los punteros válidos según van llegando; cada ruta sale al fallar la anterior o a los `relevo` ms. */
    async function* pedirPunteros(urls, motivo){
        const pendientes = new Map()
        const cola = [...urls]
        while(cola.length > 0 || pendientes.size > 0){
            if(cola.length > 0){
                const url = cola.shift()
                pendientes.set(url, pedirPuntero(url, motivo).then(puntero => ({ url, puntero })))
            }
            let reloj
            const espera = cola.length > 0 ? [new Promise(r => { reloj = setTimeout(r, relevo, null) })] : []
            const primero = await Promise.race([...pendientes.values(), ...espera])
            clearTimeout(reloj)
            if(primero != null){
                pendientes.delete(primero.url)
                if(primero.puntero != null){
                    yield primero
                }
            }
        }
    }

    /** El puntero de esa ruta, o null si no llega o no lo firmamos nosotros. */
    async function pedirPuntero(url, motivo){
        try {
            const puntero = await got.get(new URL(`lista.json?${motivo}=${Date.now()}`, url).href,
                { responseType: 'json', timeout: TIEMPOS, retry: 1 }).then(r => r.body)
            if(!exports.punteroValido(puntero, clave)){
                throw new Error('La firma de la lista no es válida: no se usa')
            }
            return puntero
        } catch(err){
            log.error(`No se pudo obtener la lista firmada por ${new URL(url).host}: ${err.message}`)
            return null
        }
    }

    /** La lista de ese puntero: la guardada si es la misma, o bajada de esa ruta. */
    async function traer(url, puntero, loaded){
        try {
            const previa = await guardada()
            // Solo lectura para avisos. Los dos punteros se han verificado y
            // corresponden a la lista que ya aparece en pantalla.
            if(loaded && previa?.firma === puntero.firma && accepted.get(loaded) === puntero.firma){
                return { data: loaded, responseStatus: RestResponseStatus.SUCCESS }
            }
            if(previa != null && (previa.sha256 === puntero.sha256 || puntero.fecha < previa.fecha)){
                // Una lista antigua bien firmada tampoco vale: devolvería a todos a versiones
                // viejas. Volver atrás a propósito es firmar de nuevo, con fecha nueva.
                if(previa.sha256 !== puntero.sha256){
                    log.warn('El servidor ofrece una lista más antigua que la última aceptada: se ignora.')
                }
                const data = await abrirGuardada(previa)
                if(data != null){
                    if(puntero.fecha > previa.fecha){
                        await escribirAtomico(rutaPuntero, JSON.stringify(puntero)).catch(() => {})
                    }
                    return { data, responseStatus: RestResponseStatus.SUCCESS }
                }
                if(previa.sha256 !== puntero.sha256){
                    throw new Error('Lista más antigua que la última aceptada')
                }
            }
            const comprimida = await got.get(new URL(`listas/${puntero.sha256}.bin`, url).href,
                { responseType: 'buffer', timeout: { ...TIEMPOS, socket: 20000 }, retry: 1 }).then(r => r.body)
            const data = readVerified(comprimida, puntero)
            try {
                // Primero la lista: si se corta aquí, el puntero viejo no casa y se vuelve a bajar.
                await escribirAtomico(rutaLista, comprimida)
                await escribirAtomico(rutaPuntero, JSON.stringify(puntero))
            } catch(err){
                log.warn(`No se pudo guardar la lista firmada; se volverá a bajar la próxima vez: ${err.message}`)
            }
            return { data, responseStatus: RestResponseStatus.SUCCESS }
        } catch(err){
            log.error(`No se pudo obtener la lista firmada por ${new URL(url).host}: ${err.message}`)
            return { data: null, responseStatus: RestResponseStatus.ERROR, error: err }
        }
    }

    /**
     * El Java firmado para esa versión, o null (entonces se usa Adoptium).
     * @returns {Promise<{name: string, size: number, sha256: string}|null>}
     */
    api.scJava = async function(major){
        const p = await guardada()
        try {
            const info = JSON.parse(p.java)[String(major)]
            return /^[\w.+-]+\.zip$/.test(info.name) && /^[0-9a-f]{64}$/.test(info.sha256) && info.size > 0 ? info : null
        } catch(_e){
            return null
        }
    }

    // Sin red, la última lista FIRMADA, nunca el distribution.json suelto: el que dejó un launcher
    // anterior no lo firmó nadie. Se vuelve a escribir porque el proceso que descarga lee ese fichero.
    const pullLocalHelios = api.pullLocal
    api.pullLocal = async function(){
        if(this.devMode){
            return pullLocalHelios.call(this)
        }
        const p = await guardada()
        const data = p == null ? null : await abrirGuardada(p)
        if(data == null){
            log.error('No hay ninguna lista firmada guardada en este equipo.')
            return null
        }
        await this.writeDistributionToDisk(data)
        return data
    }

    // helios escribía encima: un cierre a mitad dejaba la copia local cortada.
    api.writeDistributionToDisk = async function(distribution){
        await escribirAtomico(this.distroPath, JSON.stringify(distribution))
    }
}
