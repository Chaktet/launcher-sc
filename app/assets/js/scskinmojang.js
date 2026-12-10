/**
 * Cambiar la skin de una cuenta Microsoft (premium) desde el launcher, como hace la app de Modrinth.
 *
 * Habla directo con la API de Mojang (api.minecraftservices.com) con el token de Minecraft de la propia
 * cuenta. Reglas:
 * - el token solo sale hacia api.minecraftservices.com (o hacia 127.0.0.1 en las pruebas, con un token falso);
 * - la PNG a copiar solo se baja de textures.minecraft.net;
 * - nunca rechaza: devuelve siempre {status, data, espera}; status 0 = sin conexión.
 */
const https = require('https')
const http = require('http')
const crypto = require('crypto')

const HOST_MOJANG = 'api.minecraftservices.com'
const RUTA_SKINS = '/minecraft/profile/skins'
const MAX_PNG = 24 * 1024

/** Cuerpo multipart con los dos campos que pide Mojang: variant (classic|slim) y file (la PNG). */
function multipart(variante, png){
    const b = '----scskin' + crypto.randomBytes(12).toString('hex')
    const cab = Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="variant"\r\n\r\n${variante}\r\n--${b}\r\nContent-Disposition: form-data; name="file"; filename="skin.png"\r\nContent-Type: image/png\r\n\r\n`, 'utf8')
    const pie = Buffer.from(`\r\n--${b}--\r\n`, 'utf8')
    return { tipo: 'multipart/form-data; boundary=' + b, cuerpo: Buffer.concat([cab, png, pie]) }
}

function peticion({ metodo, ruta, token, cuerpo, tipo, local, plazo }){
    return new Promise(resolve => {
        let hecho = false
        const fin = r => { if(!hecho){ hecho = true; resolve(r) } }
        const sinRed = () => fin({ status: 0, data: {}, espera: 0 })
        try {
            const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' }
            if(cuerpo){ headers['Content-Type'] = tipo; headers['Content-Length'] = cuerpo.length }
            const destino = local ? { host: '127.0.0.1', port: local } : { host: HOST_MOJANG }
            const req = (local ? http : https).request({ ...destino, path: ruta, method: metodo, headers, timeout: plazo || 20000 }, res => {
                let txt = ''
                res.setEncoding('utf8')
                res.on('data', d => { if(txt.length < 65536){ txt += d } })
                res.on('error', sinRed)
                res.on('aborted', sinRed)
                res.on('end', () => {
                    let data = {}
                    try { data = txt ? JSON.parse(txt) : {} } catch(_e){ /* respuesta que no es JSON */ }
                    fin({ status: res.statusCode, data, espera: parseInt(res.headers['retry-after'], 10) || 0 })
                })
            })
            req.on('timeout', () => req.destroy(new Error('plazo')))
            req.on('error', sinRed)
            if(cuerpo){ req.write(cuerpo) }
            req.end()
        } catch(_e){
            sinRed()
        }
    })
}

/** La textura activa que Mojang devuelve en el perfil, solo si es de textures.minecraft.net. */
function urlActiva(data){
    try {
        const s = (data.skins || []).find(x => x.state === 'ACTIVE')
        if(!s || typeof s.url !== 'string'){ return null }
        const u = new URL(s.url)
        if(u.hostname !== 'textures.minecraft.net'){ return null }
        u.protocol = 'https:'
        return u.toString()
    } catch(_e){
        return null
    }
}

/**
 * Traduce lo que contesta Mojang al formato del panel de skins.
 * error: ms_sesion (el token no vale), espera_minuto (límite de peticiones), png_medida (skin rechazada), servidor.
 */
function traducir(r){
    if(r.status === 200 || r.status === 204){ return { status: 200, data: { ok: true, url: urlActiva(r.data) }, espera: 0 } }
    if(r.status === 401 || r.status === 403){ return { status: 403, data: { error: 'ms_sesion' }, espera: 0 } }
    if(r.status === 429){ return { status: 429, data: { error: 'espera_minuto' }, espera: r.espera || 60 } }
    if(r.status === 400){ return { status: 400, data: { error: 'png_medida' }, espera: 0 } }
    return { status: r.status === 0 ? 0 : 500, data: { error: 'servidor' }, espera: 0 }
}

/** Sube una PNG de 64×64 o 64×32 como skin de la cuenta. variante: 'classic' | 'slim'. */
async function subirSkin({ token, png, fino, local }){
    if(!token || !Buffer.isBuffer(png) || png.length === 0 || png.length > MAX_PNG){
        return { status: 400, data: { error: 'png_medida' }, espera: 0 }
    }
    const m = multipart(fino ? 'slim' : 'classic', png)
    return traducir(await peticion({ metodo: 'POST', ruta: RUTA_SKINS, token, cuerpo: m.cuerpo, tipo: m.tipo, local, plazo: 30000 }))
}

/** Quita la skin activa: la cuenta vuelve a la que le toque por defecto. */
async function quitarSkin({ token, local }){
    if(!token){ return { status: 403, data: { error: 'ms_sesion' }, espera: 0 } }
    return traducir(await peticion({ metodo: 'DELETE', ruta: RUTA_SKINS + '/active', token, local }))
}

/** Baja la PNG de una textura de Mojang (para copiar la skin de otro premium). Devuelve Buffer o null. */
function bajarPng(url, { local } = {}){
    return new Promise(resolve => {
        try {
            const u = new URL(url)
            if(!local && u.hostname !== 'textures.minecraft.net'){ return resolve(null) }
            const destino = local ? { host: '127.0.0.1', port: local } : { host: u.hostname }
            const req = (local ? http : https).get({ ...destino, path: u.pathname, timeout: 10000 }, res => {
                const trozos = []
                let total = 0
                res.on('data', d => { total += d.length; if(total <= MAX_PNG){ trozos.push(d) } })
                res.on('error', () => resolve(null))
                res.on('end', () => resolve(res.statusCode === 200 && total > 0 && total <= MAX_PNG ? Buffer.concat(trozos) : null))
            })
            req.on('timeout', () => req.destroy(new Error('plazo')))
            req.on('error', () => resolve(null))
        } catch(_e){
            resolve(null)
        }
    })
}

module.exports = { subirSkin, quitarSkin, bajarPng, multipart, urlActiva, MAX_PNG }
