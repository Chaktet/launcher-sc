// Descarga de los ficheros que faltan, para helios-core (SC Launcher 1.18.0).
//
// Sustituye a DownloadEngine.downloadQueue en FullRepairReceiver. Tres motivos, medidos el
// 07-12-2026 con el motor real:
//   - downloadQueue preparaba la cola copiando el objeto entero por cada fichero: 27 s con
//     9.608 ficheros y 45 s con 13.500 ANTES de la primera petición, con la barra parada.
//   - Cambiar de PRO a LITE volvía a bajar ficheros idénticos que ya estaban en el otro
//     perfil. Ahora se copian del disco (mismo MD5) y se comprueban.
//   - Un fichero que llegaba dañado solo se apuntaba en el log y el juego se lanzaba igual.
//     Ahora se comprueba cada uno, se repite hasta 3 veces y, si sigue mal, es un error.
//
// Lo copia tools/parche-helios.js a node_modules/helios-core/dist/dl. La fuente es esta.
'use strict'
const fs = require('fs')
const pathMod = require('path')

const INTENTOS = 3

function clave(ruta){
    const abs = pathMod.resolve(ruta)
    return process.platform === 'win32' ? abs.toLowerCase() : abs
}

/**
 * Una entrada por fichero de destino. El índice de Mojang repite objetos (dos sonidos con
 * el mismo contenido son el mismo fichero) y bajarlos a la vez sería escribir dos veces
 * sobre la misma ruta.
 */
function sinRepetir(assets){
    const vistos = new Map()
    for(const a of assets){
        const k = clave(a.path)
        if(!vistos.has(k)){
            vistos.set(k, a)
        }
    }
    return [...vistos.values()]
}

/** MD5 -> rutas donde la distribución coloca ese mismo fichero, en cualquier perfil. */
function indicePorMd5(distribution){
    const indice = new Map()
    const recorrer = modulos => {
        for(const m of modulos){
            const md5 = m.rawModule?.artifact?.MD5
            if(md5){
                if(!indice.has(md5)){
                    indice.set(md5, new Set())
                }
                indice.get(md5).add(m.getPath())
            }
            if(m.hasSubModules()){
                recorrer(m.subModules)
            }
        }
    }
    for(const s of distribution?.servers || []){
        recorrer(s.modules)
    }
    return indice
}

/** Copia el fichero desde otro perfil ya instalado. false = hay que descargarlo. */
async function reutilizar(asset, indice, validar){
    if(asset.algo !== 'md5' || !asset.hash){
        return false
    }
    for(const origen of indice.get(asset.hash) || []){
        if(clave(origen) === clave(asset.path)){
            continue
        }
        try {
            const st = await fs.promises.stat(origen)
            if(!st.isFile() || st.size !== asset.size){
                continue
            }
            await fs.promises.mkdir(pathMod.dirname(asset.path), { recursive: true })
            await fs.promises.copyFile(origen, asset.path, fs.constants.COPYFILE_FICLONE)
            // Se comprueba la COPIA: el origen pudo tocarlo el jugador.
            if(await validar(asset.path, asset.algo, asset.hash)){
                return true
            }
        } catch(_e){
            // No está, no se deja leer o no cabe: se descarga, que es lo de siempre.
        }
    }
    return false
}

/** En el reintento se pide con otra dirección: la copia dañada puede ser la de una caché. */
function urlIntento(url, intento){
    if(intento === 1 || !/^https:\/\/[^/]*\.servidorcobblemon\.es\//.test(url)){
        return url
    }
    return url + (url.includes('?') ? '&' : '?') + 'sc_r=' + Date.now() + intento
}

/**
 * @param {object[]} assets Salida de sinRepetir().
 * @param {object} o { distribution, bajar(url, ruta, progreso), validar(ruta, algo, hash), alRecibir(bytes), log }
 * @returns {Promise<{copiados: number, bajados: number, repetidos: number}>}
 */
async function descargarTodo(assets, { distribution, bajar, validar, alRecibir, log }){
    const indice = indicePorMd5(distribution)
    const res = { copiados: 0, bajados: 0, repetidos: 0 }
    let recibido = 0
    let siguiente = 0
    let fallo = false

    const uno = async asset => {
        let mio = 0
        const anotar = n => {
            recibido += n - mio
            mio = n
            alRecibir(recibido)
        }
        if(await reutilizar(asset, indice, validar)){
            res.copiados++
            anotar(asset.size)
            return
        }
        for(let intento = 1; intento <= INTENTOS; intento++){
            await bajar(urlIntento(asset.url, intento), asset.path, ({ transferred }) => anotar(transferred))
            if(await validar(asset.path, asset.algo, asset.hash)){
                res.bajados++
                return
            }
            log.warn(`${asset.id}: descargado pero no coincide con el hash esperado (intento ${intento} de ${INTENTOS}).`)
            if(intento < INTENTOS){
                res.repetidos++
                anotar(0)
            }
        }
        const e = new Error(`hash mismatch after ${INTENTOS} downloads: ${asset.id}`)
        e.code = 'SC_HASH'
        throw e
    }

    const trabajador = async () => {
        while(!fallo && siguiente < assets.length){
            try {
                await uno(assets[siguiente++])
            } catch(e){
                // Los demás no empiezan otro. Las que están a medias mueren con el proceso:
                // el receptor avisa del error y sale.
                fallo = true
                throw e
            }
        }
    }
    const n = Math.max(1, parseInt(process.env.SC_DESCARGAS_PARALELAS, 10) || 15)
    await Promise.all(Array.from({ length: Math.min(n, assets.length) }, trabajador))
    return res
}

module.exports = { sinRepetir, indicePorMd5, descargarTodo }