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
const Zip = require('./ScZip')
const Work = require('./ScWork')
// Sources are siblings in tools; the installed cache lives next to FileUtils.
const Cache = fs.existsSync(pathMod.join(__dirname, 'ScCacheValidacion.js'))
    ? require('./ScCacheValidacion') : require('../common/util/ScCacheValidacion')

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
function sinRepetir(assets, server, config = process.env.SC_OPTIONAL_OFF){
    const vistos = new Map()
    for(const a of assets){
        const k = clave(a.path)
        if(!vistos.has(k)){
            vistos.set(k, a)
        }
    }
    if(server && config){
        // A missing or stale choice must fall back to checking every file.
        let prefs
        try {
            prefs = JSON.parse(config)
        } catch(_e){
            return [...vistos.values()]
        }
        if(prefs?.id === server.rawServer.id && Array.isArray(prefs.off) && prefs.off.length){
            const disabled = new Set(prefs.off)
            const skip = new Set()
            const required = new Set()
            const visit = (modules, top) => {
                for(const m of modules){
                    const raw = m.rawModule
                    const k = clave(m.getPath())
                    const asset = vistos.get(k)
                    if(top && raw.type === 'FabricMod' && raw.required?.value === false
                        && !m.hasSubModules() && disabled.has(raw.id) && asset?.algo === 'md5'
                        && asset.hash === raw.artifact.MD5 && asset.size === raw.artifact.size){
                        skip.add(k)
                    } else {
                        required.add(k)
                    }
                    if(m.hasSubModules()){
                        visit(m.subModules, false)
                    }
                }
            }
            visit(server.modules, true)
            for(const k of skip){
                // Repair still checks damaged installed files, including disabled mods.
                if(!required.has(k) && !fs.lstatSync(vistos.get(k).path, { throwIfNoEntry: false })){
                    vistos.delete(k)
                }
            }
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
            const tmp = Work.temporary(asset)
            await fs.promises.copyFile(origen, tmp, fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL)
            try {
                if(await validar(tmp, asset.algo, asset.hash)){
                    await fs.promises.rename(tmp, asset.path)
                    await Cache.moved?.(tmp, asset.path)
                    if(Zip.resumable(asset)){
                        await Zip.clearPartial(asset)
                    }
                    return true
                }
            } finally {
                await Cache.moved?.(tmp)
                await fs.promises.unlink(tmp).catch(() => {})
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
 * @param {object} o { distribution, bajar(url, ruta, progreso), validar(ruta, algo, hash), alRecibir(bytes, transfer), log }
 * @returns {Promise<{copiados: number, bajados: number, repetidos: number}>}
 */
async function descargarTodo(assets, options){
    // Only the receiver serving a normal launch opts in. It can stop while all writes
    // are staged, never during validation, cache persistence or post-download processing.
    if(process.env.SC_CANCEL_PACK !== '1' || !process.send || !assets.every(asset => Work.managed?.(asset))){
        return transfer(assets, options)
    }
    const stop = message => {
        if(message?.action === 'scCancelPack') process.exit(0)
    }
    process.on('message', stop)
    try {
        process.send({ response: 'scPackReady' })
        return await transfer(assets, options)
    } finally {
        process.removeListener('message', stop)
        if(process.connected) process.send({ response: 'scPackFinished' })
    }
}

async function transfer(assets, { distribution, server, bajar, validar, alRecibir, log, fetch }){
    const indice = indicePorMd5(distribution)
    const res = { copiados: 0, bajados: 0, repetidos: 0 }
    let recibido = 0
    let network = 0
    let mixed = false
    const report = () => alRecibir(recibido, { network, mixed })
    const read = async (...args) => {
        const response = await (fetch || Zip.read)(...args)
        network += response.bytes.length
        return response
    }
    let siguiente = 0
    let fallo = false

    const prepared = new Set()
    const menus = assets.length >= 96 && server ? Zip.menus(server) : null
    if(menus && menus.size){
        const pending = assets.filter(a => menus.has(pathMod.resolve(a.path)))
        const done = asset => {
            prepared.add(asset)
            recibido += asset.size
            mixed = true
            report()
        }
        // Exhaust cross-profile copies before issuing any grouped request.
        let cursor = 0
        const copy = async () => {
            while(cursor < pending.length){
                const asset = pending[cursor++]
                if(await reutilizar(asset, indice, validar)){
                    res.copiados++
                    done(asset)
                }
            }
        }
        await Promise.all(Array.from({ length: Math.min(pending.length, 6) }, copy))
        try {
            await Zip.bootstrap(server, pending.filter(a => !prepared.has(a)), asset => {
                res.bajados++
                done(asset)
            }, read)
        } catch(_e){
            log.warn('SC: continuing with individual downloads for the remaining menu files.')
        }
        assets = assets.filter(a => !prepared.has(a))
    }
    const uno = async asset => {
        let mio = 0
        const anotar = (n, reused = false) => {
            recibido += n - mio
            mio = n
            if(reused) mixed = true
            report()
        }
        if(!menus?.has(pathMod.resolve(asset.path)) && await reutilizar(asset, indice, validar)){
            res.copiados++
            anotar(asset.size, true)
            return
        }
        if(await Zip.update(asset, anotar, read, distribution)){
            res.bajados++
            return
        }
        for(let intento = 1; intento <= INTENTOS; intento++){
            // Preserve any installed archive and resumable prefix if a full fallback fails.
            const resumable = Zip.resumable(asset)
            const stage = resumable || Work.managed?.(asset)
            let installed = false
            const file = stage ? Work.temporary(asset) : asset.path
            try {
                let previous = 0
                await bajar(urlIntento(asset.url, intento), file, ({ transferred }) => {
                    network += transferred < previous ? transferred : transferred - previous
                    previous = transferred
                    anotar(transferred)
                })
                if(await validar(file, asset.algo, asset.hash)){
                    if(stage){
                        await fs.promises.mkdir(pathMod.dirname(asset.path), { recursive: true })
                        await fs.promises.rename(file, asset.path)
                        installed = true
                        await Cache.moved?.(file, asset.path)
                        if(resumable) await Zip.clearPartial(asset)
                    }
                    res.bajados++
                    return
                }
            } finally {
                if(stage && !installed){
                    await Cache.moved?.(file)
                    await fs.promises.unlink(file).catch(() => {})
                }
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