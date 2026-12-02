'use strict'
/**
 * Ajuste de Distant Horizons para instalaciones PRO que ya existen (Felix 01-12).
 *
 * El config/DistantHorizons.toml de la distribución va sin hash: solo llega a
 * instalaciones nuevas o a quien no tenga el fichero, porque DH escribe el suyo
 * completo la primera vez que arranca. Los jugadores que entraron con DH 3.3.3
 * antes de este ajuste se quedaron con los valores de DH (hilos al 100 %,
 * calidad BLOCK, radio 256, DOUBLE_PASS, overdraw 0.4 nuestro): PC muy cargado
 * al cargar el mundo y huecos cerca del jugador que «marean».
 *
 * Se aplica una sola vez por instalación (marcador .sc-dh-ajuste-1) para que,
 * si el jugador cambia algo después en el menú de DH, se le respete.
 */
const fs = require('fs')
const path = require('path')

// -2 (01-12, 1.17.28): el spawn de Kanto está en y=-50 bajo techo. Con el cave
// culling de DH (quita lo que no ve el cielo por debajo de y=60) y la calidad
// vertical MEDIUM se pintaba como paredes y columnas hasta que llegaban los
// chunks normales. Marcador nuevo para que lo reciban también quienes ya
// tenían el -1.
const MARCADOR = '.sc-dh-ajuste-2'

// Mismos valores que files/config/DistantHorizons.toml de la distribución.
const AJUSTES = {
    'common.multiThreading': { threadRunTimeRatio: '"0.5"' },
    'client.advanced.graphics.culling': {
        overdrawPrevention: '"0.2"',
        enableCaveCulling: 'false'
    },
    'client.advanced.graphics.quality': {
        maxHorizontalResolution: '"TWO_BLOCKS"',
        lodChunkRenderDistanceRadius: '128',
        vanillaFadeMode: '"SINGLE_PASS"',
        verticalQuality: '"HIGH"'
    }
}

/**
 * Cambia las claves de AJUSTES dentro de su sección, conservando sangría,
 * comentarios y saltos de línea. Una clave que falte se añade justo debajo de
 * la cabecera de su sección; una sección que falte se añade al final.
 *
 * @param {string} texto Contenido del TOML.
 * @returns {string} El TOML ajustado.
 */
function ajustarToml(texto){
    const eol = texto.includes('\r\n') ? '\r\n' : '\n'
    const lineas = texto.split(/\r?\n/)
    const pendientes = {}
    for(const [sec, claves] of Object.entries(AJUSTES)){
        pendientes[sec] = new Set(Object.keys(claves))
    }
    const cabeceras = {}
    let seccion = ''
    for(let i = 0; i < lineas.length; i++){
        const cab = /^\s*\[([^\]]+)\]\s*$/.exec(lineas[i])
        if(cab){
            seccion = cab[1].trim()
            cabeceras[seccion] = i
            continue
        }
        const claves = AJUSTES[seccion]
        if(claves == null){
            continue
        }
        const m = /^(\s*)([A-Za-z0-9_]+)(\s*=\s*)(.*)$/.exec(lineas[i])
        if(m && Object.prototype.hasOwnProperty.call(claves, m[2])){
            lineas[i] = m[1] + m[2] + m[3] + claves[m[2]]
            pendientes[seccion].delete(m[2])
        }
    }
    // Claves que faltan en una sección que sí existe: de abajo arriba para no
    // mover las posiciones de las cabeceras que quedan por tratar.
    const conCabecera = Object.keys(pendientes)
        .filter(sec => cabeceras[sec] != null && pendientes[sec].size > 0)
        .sort((a, b) => cabeceras[b] - cabeceras[a])
    for(const sec of conCabecera){
        const sangria = (/^(\s*)/.exec(lineas[cabeceras[sec]])[1]) + '\t'
        const nuevas = [...pendientes[sec]].map(k => sangria + k + ' = ' + AJUSTES[sec][k])
        lineas.splice(cabeceras[sec] + 1, 0, ...nuevas)
        pendientes[sec].clear()
    }
    for(const sec of Object.keys(pendientes)){
        if(pendientes[sec].size === 0){
            continue
        }
        if(lineas.length > 0 && lineas[lineas.length - 1] !== ''){
            lineas.push('')
        }
        lineas.push('[' + sec + ']')
        for(const k of pendientes[sec]){
            lineas.push('\t' + k + ' = ' + AJUSTES[sec][k])
        }
        lineas.push('')
    }
    return lineas.join(eol)
}

/**
 * Aplica el ajuste una vez en la carpeta de la instancia. Quien no tenga el
 * fichero (LITE, o PRO recién instalado que aún no abrió el juego) no necesita
 * nada: la distribución ya le trae los valores buenos.
 *
 * @param {string} dirInstancia Carpeta de la instancia del servidor elegido.
 * @returns {boolean} true si se cambió el fichero.
 */
function aplicarUnaVez(dirInstancia){
    const ruta = path.join(dirInstancia, 'config', 'DistantHorizons.toml')
    const marcador = path.join(dirInstancia, MARCADOR)
    if(fs.existsSync(marcador) || !fs.existsSync(ruta)){
        return false
    }
    const antes = fs.readFileSync(ruta, 'utf8')
    const despues = ajustarToml(antes)
    if(despues !== antes){
        fs.writeFileSync(ruta, despues)
    }
    fs.writeFileSync(marcador, '1')
    return despues !== antes
}

module.exports = { ajustarToml, aplicarUnaVez, AJUSTES, MARCADOR }
