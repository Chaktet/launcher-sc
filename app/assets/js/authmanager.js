/**
 * AuthManager
 * 
 * This module aims to abstract login procedures. Results from Mojang's REST api
 * are retrieved through our Mojang module. These results are processed and stored,
 * if applicable, in the config using the ConfigManager. All login procedures should
 * be made through this module.
 * 
 * @module authmanager
 */
// Requirements
const ConfigManager          = require('./configmanager')
const { LoggerUtil }         = require('helios-core')
const { RestResponseStatus } = require('helios-core/common')
const { MojangRestAPI, MojangErrorCode } = require('helios-core/mojang')
const { MicrosoftAuth, MicrosoftErrorCode } = require('helios-core/microsoft')
const { AZURE_CLIENT_ID }    = require('./ipcconstants')
const Lang = require('./langloader')

const log = LoggerUtil.getLogger('AuthManager')

// Error messages

function microsoftErrorDisplayable(errorCode) {
    switch (errorCode) {
        case MicrosoftErrorCode.NO_PROFILE:
            return {
                title: Lang.queryJS('auth.microsoft.error.noProfileTitle'),
                desc: Lang.queryJS('auth.microsoft.error.noProfileDesc')
            }
        case MicrosoftErrorCode.NO_XBOX_ACCOUNT:
            return {
                title: Lang.queryJS('auth.microsoft.error.noXboxAccountTitle'),
                desc: Lang.queryJS('auth.microsoft.error.noXboxAccountDesc')
            }
        case MicrosoftErrorCode.XBL_BANNED:
            return {
                title: Lang.queryJS('auth.microsoft.error.xblBannedTitle'),
                desc: Lang.queryJS('auth.microsoft.error.xblBannedDesc')
            }
        case MicrosoftErrorCode.UNDER_18:
            return {
                title: Lang.queryJS('auth.microsoft.error.under18Title'),
                desc: Lang.queryJS('auth.microsoft.error.under18Desc')
            }
        case MicrosoftErrorCode.UNKNOWN:
            return {
                title: Lang.queryJS('auth.microsoft.error.unknownTitle'),
                desc: Lang.queryJS('auth.microsoft.error.unknownDesc')
            }
    }
}

/**
 * Rechazo de un paso del login de Microsoft, marcando si es un error de sesión de
 * verdad (Microsoft dice que el token no vale: HTTP 400/401, invalid_grant) o solo
 * que no se pudo hablar con Microsoft (sin red, timeout, 5xx). Antes los dos
 * acababan en UNKNOWN y al abrir el launcher sin conexión se BORRABA la cuenta
 * premium del jugador.
 */
// paso: qué petición de la cadena falló (Microsoft, Xbox, XSTS, Minecraft, Perfil). Va en
// scDetalle con el código HTTP o de red, para que el aviso y el registro digan QUÉ falló
// (06-11: un jugador con el aviso «No se ha podido renovar» y ninguna pista de por qué).
function scRechazoMicrosoft(response, paso){
    const d = microsoftErrorDisplayable(response.microsoftErrorCode)
        || microsoftErrorDisplayable(MicrosoftErrorCode.UNKNOWN)
    const error = response.error
    const status = error != null && error.response != null ? error.response.statusCode : null
    const body = error != null && error.response != null ? error.response.body : null
    const cuerpo = typeof body === 'string' ? body : JSON.stringify(body || '')
    const motivo = status != null ? 'HTTP ' + status
        : (error != null && (error.code || error.name)) || 'sin datos'
    return {
        ...d,
        scErrorDeSesion: status === 400 || status === 401 || /invalid_grant/i.test(cuerpo),
        scDetalle: `${paso} · ${motivo}`
    }
}

// Fallos en los que la petición NO llegó a salir (sin DNS, sin ruta, conexión rechazada).
const SC_RED_SIN_ENVIAR = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN'])
// Cortes a mitad: la petición pudo llegar, aunque no tengamos la respuesta.
const SC_RED_A_MEDIAS = new Set(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNABORTED'])
const SC_HTTP_PASAJERO = new Set([500, 502, 503, 504])
const SC_ESPERAS_REINTENTO = [1000, 2500]

/**
 * Repite un paso del login de Microsoft si el fallo es pasajero. got no reintenta los
 * POST, y cuatro de los cinco pasos lo son: un corte de un segundo acababa en «Error
 * desconocido al entrar» (ticket 0211, 07-12). El perfil es un GET y ya lo reintenta got.
 *
 * soloSinEnviar: para el canje del código o del refresh_token. El código es de un solo
 * uso: si Microsoft lo recibió y se cortó la respuesta, repetirlo da invalid_grant, que
 * taparía el motivo real y, al renovar, haría que se quitase la cuenta del jugador.
 * El 429 no se repite: insistir alarga el bloqueo.
 * intento: el del login interactivo; anulado (cancelado o fuera de plazo) ya no se repite.
 */
async function scConReintento(paso, peticion, intento, soloSinEnviar = false){
    for(let i = 0; ; i++){
        const response = await peticion()
        if(response.responseStatus !== RestResponseStatus.ERROR || i >= SC_ESPERAS_REINTENTO.length){
            return response
        }
        const error = response.error
        const status = error != null && error.response != null ? error.response.statusCode : null
        const codigo = error != null ? error.code : null
        const pasajero = SC_RED_SIN_ENVIAR.has(codigo)
            || (!soloSinEnviar && (SC_HTTP_PASAJERO.has(status) || SC_RED_A_MEDIAS.has(codigo)))
        if(!pasajero || (intento != null && intento.anulado)){
            return response
        }
        log.warn(`Login de Microsoft: fallo pasajero en ${paso} (${status != null ? 'HTTP ' + status : codigo}); reintento ${i + 1} de ${SC_ESPERAS_REINTENTO.length}.`)
        await new Promise(resolve => setTimeout(resolve, SC_ESPERAS_REINTENTO[i]))
        if(intento != null && intento.anulado){
            return response
        }
    }
}

// De Helios y sin uso (no hay login de Mojang); se queda para no chocar al traer cambios de allí.
// eslint-disable-next-line no-unused-vars
function mojangErrorDisplayable(errorCode) {
    switch(errorCode) {
        case MojangErrorCode.ERROR_METHOD_NOT_ALLOWED:
            return {
                title: Lang.queryJS('auth.mojang.error.methodNotAllowedTitle'),
                desc: Lang.queryJS('auth.mojang.error.methodNotAllowedDesc')
            }
        case MojangErrorCode.ERROR_NOT_FOUND:
            return {
                title: Lang.queryJS('auth.mojang.error.notFoundTitle'),
                desc: Lang.queryJS('auth.mojang.error.notFoundDesc')
            }
        case MojangErrorCode.ERROR_USER_MIGRATED:
            return {
                title: Lang.queryJS('auth.mojang.error.accountMigratedTitle'),
                desc: Lang.queryJS('auth.mojang.error.accountMigratedDesc')
            }
        case MojangErrorCode.ERROR_INVALID_CREDENTIALS:
            return {
                title: Lang.queryJS('auth.mojang.error.invalidCredentialsTitle'),
                desc: Lang.queryJS('auth.mojang.error.invalidCredentialsDesc')
            }
        case MojangErrorCode.ERROR_RATELIMIT:
            return {
                title: Lang.queryJS('auth.mojang.error.tooManyAttemptsTitle'),
                desc: Lang.queryJS('auth.mojang.error.tooManyAttemptsDesc')
            }
        case MojangErrorCode.ERROR_INVALID_TOKEN:
            return {
                title: Lang.queryJS('auth.mojang.error.invalidTokenTitle'),
                desc: Lang.queryJS('auth.mojang.error.invalidTokenDesc')
            }
        case MojangErrorCode.ERROR_ACCESS_TOKEN_HAS_PROFILE:
            return {
                title: Lang.queryJS('auth.mojang.error.tokenHasProfileTitle'),
                desc: Lang.queryJS('auth.mojang.error.tokenHasProfileDesc')
            }
        case MojangErrorCode.ERROR_CREDENTIALS_MISSING:
            return {
                title: Lang.queryJS('auth.mojang.error.credentialsMissingTitle'),
                desc: Lang.queryJS('auth.mojang.error.credentialsMissingDesc')
            }
        case MojangErrorCode.ERROR_INVALID_SALT_VERSION:
            return {
                title: Lang.queryJS('auth.mojang.error.invalidSaltVersionTitle'),
                desc: Lang.queryJS('auth.mojang.error.invalidSaltVersionDesc')
            }
        case MojangErrorCode.ERROR_UNSUPPORTED_MEDIA_TYPE:
            return {
                title: Lang.queryJS('auth.mojang.error.unsupportedMediaTypeTitle'),
                desc: Lang.queryJS('auth.mojang.error.unsupportedMediaTypeDesc')
            }
        case MojangErrorCode.ERROR_GONE:
            return {
                title: Lang.queryJS('auth.mojang.error.accountGoneTitle'),
                desc: Lang.queryJS('auth.mojang.error.accountGoneDesc')
            }
        case MojangErrorCode.ERROR_UNREACHABLE:
            return {
                title: Lang.queryJS('auth.mojang.error.unreachableTitle'),
                desc: Lang.queryJS('auth.mojang.error.unreachableDesc')
            }
        case MojangErrorCode.ERROR_NOT_PAID:
            return {
                title: Lang.queryJS('auth.mojang.error.gameNotPurchasedTitle'),
                desc: Lang.queryJS('auth.mojang.error.gameNotPurchasedDesc')
            }
        case MojangErrorCode.UNKNOWN:
            return {
                title: Lang.queryJS('auth.mojang.error.unknownErrorTitle'),
                desc: Lang.queryJS('auth.mojang.error.unknownErrorDesc')
            }
        default:
            throw new Error(`Unknown error code: ${errorCode}`)
    }
}

// Functions

/**
 * Add a Mojang account. This will authenticate the given credentials with Mojang's
 * authserver. The resultant data will be stored as an auth account in the
 * configuration database.
 * 
 * @param {string} username The account username (email if migrated).
 * @param {string} password The account password.
 * @returns {Promise.<Object>} Promise which resolves the resolved authenticated account object.
 */
// Login NO-PREMIUM (offline): no se contacta con la API de Mojang.
// El UUID debe coincidir con el que genera el servidor en online-mode=false:
// UUID v3 = md5("OfflinePlayer:" + nombre), con nibbles de version/variante como
// Java UUID.nameUUIDFromBytes.
function getOfflineUUID(username) {
    const crypto = require('crypto')
    const hash = crypto.createHash('md5').update('OfflinePlayer:' + username, 'utf8').digest()
    hash[6] = (hash[6] & 0x0f) | 0x30
    hash[8] = (hash[8] & 0x3f) | 0x80
    return hash.toString('hex')
}

// ¿Es este nombre de una cuenta premium de Minecraft? true / false, o null si Mojang
// no contesta (sin red, límite de peticiones...): entonces no se bloquea a nadie.
async function scNombreEsPremium(nombre) {
    try {
        const res = await fetch('https://api.mojang.com/users/profiles/minecraft/' + encodeURIComponent(nombre),
            { signal: AbortSignal.timeout(4000) })
        if(res.status === 200) return true
        if(res.status === 204 || res.status === 404) return false
        return null
    } catch(_err) {
        return null
    }
}

// Hasta 3 nombres parecidos que Mojang confirma que NO son premium. El servidor puede
// tenerlos ya como cuenta No Premium de otro: entonces SCLogin le pide la contraseña y le
// ofrece otros (0.6.1), pero el caso normal es que estén libres.
async function scNombresLibres(nombre) {
    const base = nombre.slice(0, 12)
    const candidatos = new Set()
    while(candidatos.size < 6) {
        candidatos.add(base + '_' + (100 + Math.floor(Math.random() * 900)))
    }
    const lista = Array.from(candidatos)
    const premium = await Promise.all(lista.map(scNombreEsPremium))
    return lista.filter((n, i) => premium[i] === false).slice(0, 3)
}

// aceptarPremium: el jugador ya ha visto el aviso y dice que ese nombre es el suyo de
// siempre en el servidor (cuenta No Premium antigua): se le deja seguir.
exports.addMojangAccount = async function(username, password, aceptarPremium = false) {
    if(!/^[a-zA-Z0-9_]{3,16}$/.test(username)) {
        return Promise.reject({
            title: 'Nombre no válido',
            desc: 'El nombre debe tener 3-16 caracteres: letras, números y _ (sin espacios).'
        })
    }
    // SC-PREMIUM (Felix 25-10): con un nombre que es de una cuenta premium el servidor pide
    // la verificación de Mojang, que una cuenta No Premium nunca pasa. Se avisa al crearla,
    // en vez de dejar que el jugador se estrelle con el error al entrar.
    if(!aceptarPremium && await scNombreEsPremium(username) === true) {
        return Promise.reject({
            scNombrePremium: true,
            nombre: username,
            sugerencias: await scNombresLibres(username)
        })
    }
    const uuid = getOfflineUUID(username)
    const ret = ConfigManager.addMojangAuthAccount(uuid, uuid, username, username)
    ConfigManager.save()
    return ret
}

const AUTH_MODE = { FULL: 0, MS_REFRESH: 1, MC_REFRESH: 2 }

/**
 * Perform the full MS Auth flow in a given mode.
 * 
 * AUTH_MODE.FULL = Full authorization for a new account.
 * AUTH_MODE.MS_REFRESH = Full refresh authorization.
 * AUTH_MODE.MC_REFRESH = Refresh of the MC token, reusing the MS token.
 * 
 * @param {string} entryCode FULL-AuthCode. MS_REFRESH=refreshToken, MC_REFRESH=accessToken
 * @param {*} authMode The auth mode.
 * @returns An object with all auth data. AccessToken object will be null when mode is MC_REFRESH.
 */
async function fullMicrosoftAuthFlow(entryCode, authMode, intento = null) {
    try {

        let accessTokenRaw
        let accessToken
        if(authMode !== AUTH_MODE.MC_REFRESH) {
            const accessTokenResponse = await scConReintento('Microsoft',
                () => MicrosoftAuth.getAccessToken(entryCode, authMode === AUTH_MODE.MS_REFRESH, AZURE_CLIENT_ID), intento, true)
            if(accessTokenResponse.responseStatus === RestResponseStatus.ERROR) {
                return Promise.reject(scRechazoMicrosoft(accessTokenResponse, 'Microsoft'))
            }
            accessToken = accessTokenResponse.data
            accessTokenRaw = accessToken.access_token
        } else {
            accessTokenRaw = entryCode
        }
        
        const xblResponse = await scConReintento('Xbox', () => MicrosoftAuth.getXBLToken(accessTokenRaw), intento)
        if(xblResponse.responseStatus === RestResponseStatus.ERROR) {
            return Promise.reject(scRechazoMicrosoft(xblResponse, 'Xbox'))
        }
        const xstsResonse = await scConReintento('XSTS', () => MicrosoftAuth.getXSTSToken(xblResponse.data), intento)
        if(xstsResonse.responseStatus === RestResponseStatus.ERROR) {
            return Promise.reject(scRechazoMicrosoft(xstsResonse, 'XSTS'))
        }
        const mcTokenResponse = await scConReintento('Minecraft', () => MicrosoftAuth.getMCAccessToken(xstsResonse.data), intento)
        if(mcTokenResponse.responseStatus === RestResponseStatus.ERROR) {
            return Promise.reject(scRechazoMicrosoft(mcTokenResponse, 'Minecraft'))
        }
        const mcProfileResponse = await MicrosoftAuth.getMCProfile(mcTokenResponse.data.access_token)
        if(mcProfileResponse.responseStatus === RestResponseStatus.ERROR) {
            return Promise.reject(scRechazoMicrosoft(mcProfileResponse, 'Perfil'))
        }
        return {
            accessToken,
            accessTokenRaw,
            xbl: xblResponse.data,
            xsts: xstsResonse.data,
            mcToken: mcTokenResponse.data,
            mcProfile: mcProfileResponse.data
        }
    } catch(err) {
        log.error(err)
        // Fallo inesperado del propio código, no una respuesta de Microsoft: no es
        // motivo para borrar la cuenta.
        return Promise.reject({ ...microsoftErrorDisplayable(MicrosoftErrorCode.UNKNOWN), scErrorDeSesion: false,
            scDetalle: 'interno · ' + ((err != null && (err.code || err.name)) || 'sin datos') })
    }
}

/**
 * Calculate the expiry date. Advance the expiry time by 10 seconds
 * to reduce the liklihood of working with an expired token.
 * 
 * @param {number} nowMs Current time milliseconds.
 * @param {number} epiresInS Expires in (seconds)
 * @returns 
 */
function calculateExpiryDate(nowMs, epiresInS) {
    return nowMs + ((epiresInS-10)*1000)
}

/**
 * Add a Microsoft account. This will pass the provided auth code to Mojang's OAuth2.0 flow.
 * The resultant data will be stored as an auth account in the configuration database.
 * 
 * @param {string} authCode The authCode obtained from microsoft.
 * @param {{anulado: boolean}} intento Optional. Si se marca anulado, no se guarda la cuenta.
 * @returns {Promise.<Object>} Promise which resolves the resolved authenticated account object.
 */
exports.addMicrosoftAccount = async function(authCode, intento = null) {

    const fullAuth = await fullMicrosoftAuthFlow(authCode, AUTH_MODE.FULL, intento)

    // El jugador canceló o ya vio «Microsoft no responde»: no se le añade la cuenta después.
    if(intento != null && intento.anulado) {
        throw new Error('Login de Microsoft anulado antes de terminar.')
    }

    // Advance expiry by 10 seconds to avoid close calls.
    const now = new Date().getTime()

    const ret = ConfigManager.addMicrosoftAuthAccount(
        fullAuth.mcProfile.id,
        fullAuth.mcToken.access_token,
        fullAuth.mcProfile.name,
        calculateExpiryDate(now, fullAuth.mcToken.expires_in),
        fullAuth.accessToken.access_token,
        fullAuth.accessToken.refresh_token,
        calculateExpiryDate(now, fullAuth.accessToken.expires_in)
    )
    ConfigManager.save()

    return ret
}

/**
 * Remove a Mojang account. This will invalidate the access token associated
 * with the account and then remove it from the database.
 * 
 * @param {string} uuid The UUID of the account to be removed.
 * @returns {Promise.<void>} Promise which resolves to void when the action is complete.
 */
exports.removeMojangAccount = async function(uuid){
    try {
        const authAcc = ConfigManager.getAuthAccount(uuid)
        const response = await MojangRestAPI.invalidate(authAcc.accessToken, ConfigManager.getClientToken())
        if(response.responseStatus === RestResponseStatus.SUCCESS) {
            ConfigManager.removeAuthAccount(uuid)
            ConfigManager.save()
            return Promise.resolve()
        } else {
            log.error('Error while removing account', response.error)
            return Promise.reject(response.error)
        }
    } catch (err){
        log.error('Error while removing account', err)
        return Promise.reject(err)
    }
}

/**
 * Remove a Microsoft account. It is expected that the caller will invoke the OAuth logout
 * through the ipc renderer.
 * 
 * @param {string} uuid The UUID of the account to be removed.
 * @returns {Promise.<void>} Promise which resolves to void when the action is complete.
 */
exports.removeMicrosoftAccount = async function(uuid){
    try {
        ConfigManager.removeAuthAccount(uuid)
        ConfigManager.save()
        return Promise.resolve()
    } catch (err){
        log.error('Error while removing account', err)
        return Promise.reject(err)
    }
}

/**
 * Validate the selected account with Mojang's authserver. If the account is not valid,
 * we will attempt to refresh the access token and update that value. If that fails, a
 * new login will be required.
 * 
 * @returns {Promise.<boolean>} Promise which resolves to true if the access token is valid,
 * otherwise false.
 */
async function validateSelectedMojangAccount(){
    // Cuentas no-premium (offline): siempre válidas, no hay token que refrescar.
    return true
}

/**
 * Validate the selected account with Microsoft's authserver. If the account is not valid,
 * we will attempt to refresh the access token and update that value. If that fails, a
 * new login will be required.
 * 
 * @returns {Promise.<boolean>} Promise which resolves to true if the access token is valid,
 * otherwise false.
 */
/**
 * Tras un fallo renovando la sesión: false (hay que volver a entrar, uibinder quita la
 * cuenta) SOLO si Microsoft ha dicho que la sesión ya no vale. Sin conexión, con
 * Microsoft caído o con un timeout se mantiene la cuenta y se sigue (a la próxima con
 * red se renueva sola). Ojo: desde SCLogin (23-10) una cuenta premium SÍ necesita la
 * sesión viva para entrar; con una caducada el juego da el aviso SC-PREMIUM.
 */
// intento: el de validateSelected; guarda en intento.fallo por qué no se pudo renovar, para
// que el aviso de landing.js enseñe el motivo de SU intento y no el de otro (Codex, 06-11).
function scMantenerCuentaTrasFallo(err, intento){
    const detalle = (err != null && err.scDetalle) || 'sin datos'
    if(intento != null && intento.vencido){
        log.warn(`Llegó tarde el fallo de una renovación ya dada por perdida (${detalle}); se ignora.`)
        return true
    }
    if(err != null && err.scErrorDeSesion === true){
        log.warn(`Microsoft rechaza la sesión guardada (${detalle}): hay que volver a iniciar sesión.`)
        return false
    }
    if(intento != null){
        intento.fallo = detalle
    }
    log.warn(`No se pudo renovar la sesión de Microsoft (${detalle}); se mantiene la cuenta.`)
    return true
}

// Solo se guarda una renovación si la cuenta sigue con los tokens con los que empezó: una
// renovación colgada que responde pasado el límite de 20 s pisaba el login nuevo que el
// jugador acababa de hacer con el mismo uuid (Codex, 06-11). Si nadie la tocó, sí se guarda
// aunque llegue tarde: Microsoft rota el refresh_token y tirar el nuevo dejaría la cuenta
// con uno ya gastado.
// antes es una COPIA de los tokens al empezar: getSelectedAccount devuelve el objeto vivo de
// la config, que updateMicrosoftAuthAccount cambia en el sitio, y compararlo consigo mismo
// daría siempre «sin cambios».
function scFotoTokens(cuenta){
    return {
        uuid: cuenta.uuid,
        accessToken: cuenta.accessToken,
        msAccess: cuenta.microsoft.access_token,
        msRefresh: cuenta.microsoft.refresh_token
    }
}

function scCuentaSinCambios(antes){
    const ahora = ConfigManager.getAuthAccount(antes.uuid)
    return ahora != null && ahora.type === 'microsoft' && ahora.microsoft != null
        && ahora.accessToken === antes.accessToken
        && ahora.microsoft.access_token === antes.msAccess
        && ahora.microsoft.refresh_token === antes.msRefresh
}

function scGuardarRenovacion(antes, intento, ...datos){
    if(!scCuentaSinCambios(antes)){
        log.warn('La cuenta cambió mientras se renovaba la sesión (nuevo login): se descarta la renovación vieja.')
        return true
    }
    ConfigManager.updateMicrosoftAuthAccount(antes.uuid, ...datos)
    ConfigManager.save()
    if(intento != null && intento.vencido){
        log.info('La renovación que había pasado del límite de 20 s terminó bien y se ha guardado.')
    }
    return true
}

// margenMs: renueva también si la sesión caduca dentro de ese margen. Al pulsar JUGAR se
// pide 1 h: la sesión de Minecraft dura 24 h y antes solo se renovaba al abrir el
// launcher, así que quien lo dejaba abierto un día entraba con ella muerta (SC-PREMIUM).
async function validateSelectedMicrosoftAccount(margenMs = 0, intento = null){
    const current = ConfigManager.getSelectedAccount()
    // Sesión guardada que Windows no deja descifrar (scsesion.js). Ni vale ni se le puede preguntar
    // a Microsoft por ella: se mantiene la cuenta y JUGAR ofrece volver a entrar (scSesionLista).
    if(!current.accessToken || !current.microsoft.refresh_token){
        if(intento != null){
            intento.fallo = 'sesión guardada ilegible'
        }
        return true
    }
    const now = new Date().getTime()
    const mcExpiresAt = current.expiresAt
    const mcExpired = now + margenMs >= mcExpiresAt

    if(!mcExpired) {
        return true
    }

    // MC token expired. Check MS token.

    const msExpiresAt = current.microsoft.expires_at
    const msExpired = now + margenMs >= msExpiresAt
    const antes = scFotoTokens(current)

    if(msExpired) {
        // MS expired, do full refresh.
        try {
            const res = await fullMicrosoftAuthFlow(antes.msRefresh, AUTH_MODE.MS_REFRESH)

            return scGuardarRenovacion(antes, intento,
                res.mcToken.access_token,
                res.accessToken.access_token,
                res.accessToken.refresh_token,
                calculateExpiryDate(now, res.accessToken.expires_in),
                calculateExpiryDate(now, res.mcToken.expires_in)
            )
        } catch(err) {
            return scMantenerCuentaTrasFallo(err, intento)
        }
    } else {
        // Only MC expired, use existing MS token.
        try {
            const res = await fullMicrosoftAuthFlow(antes.msAccess, AUTH_MODE.MC_REFRESH)

            return scGuardarRenovacion(antes, intento,
                res.mcToken.access_token,
                antes.msAccess,
                antes.msRefresh,
                msExpiresAt,
                calculateExpiryDate(now, res.mcToken.expires_in)
            )
        }
        catch(err) {
            return scMantenerCuentaTrasFallo(err, intento)
        }
    }
}

/**
 * Validate the selected auth account.
 * 
 * @returns {Promise.<boolean>} Promise which resolves to true if the access token is valid,
 * otherwise false.
 */
// Una sola renovación a la vez: pulsar JUGAR nada más abrir el launcher lanzaba la del
// arranque y la de JUGAR a la vez con el mismo refresh_token (Codex, 25-10).
let scValidacionEnCurso = null
// salida (opcional): objeto en el que se deja salida.fallo = por qué no se pudo renovar
// (paso · código, o «sin respuesta en 20 s»); landing.js lo enseña en el aviso.
exports.validateSelected = async function(margenMs = 0, salida = null){
    while(scValidacionEnCurso != null) {
        try {
            await scValidacionEnCurso
        } catch(_err) {
            // La otra llamada ya gestiona su error; aquí solo se espera a que acabe.
        }
    }
    // 20 s como mucho: las peticiones de helios no tienen tiempo límite y una colgada
    // dejaría esperando para siempre a todas las siguientes. Pasado ese tiempo se trata como
    // «sin conexión» (se mantiene la cuenta; landing.js no lanza si ya está caducada).
    // El intento vencido ya no cambia el motivo (scMantenerCuentaTrasFallo) y solo guarda
    // si nadie tocó la cuenta mientras tanto (scGuardarRenovacion).
    const intento = salida != null ? salida : {}
    intento.fallo = null
    intento.vencido = false
    let reloj = null
    scValidacionEnCurso = Promise.race([
        scValidarSeleccionada(margenMs, intento),
        new Promise(resolve => {
            reloj = setTimeout(() => {
                intento.vencido = true
                intento.fallo = 'sin respuesta en 20 s'
                log.warn('La renovación de la sesión de Microsoft no respondió en 20 s; se trata como sin conexión.')
                resolve(true)
            }, 20000)
        })
    ])
    try {
        return await scValidacionEnCurso
    } finally {
        clearTimeout(reloj)
        scValidacionEnCurso = null
    }
}

async function scValidarSeleccionada(margenMs, intento){
    const current = ConfigManager.getSelectedAccount()

    if(current.type === 'microsoft') {
        return await validateSelectedMicrosoftAccount(margenMs, intento)
    } else {
        return await validateSelectedMojangAccount()
    }
    
}
