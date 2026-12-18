/**
 * Rutas de descarga: la normal (Cloudflare), la directa y el diagnóstico de certificados cuando algo las bloquea.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
// ---------------------------------------------------------------------------
// Ruta directa · escape al bloqueo de Cloudflare en España
// ---------------------------------------------------------------------------

// ¿Vamos ahora por la ruta directa? Mientras funcione se mantiene: dlAsync la
// vuelve a aplicar después de cada refresco de la distribución. Si es ella la
// que falla y la normal ya responde, scDesactivarRutaDirecta lo devuelve todo.
let scRutaDirectaActiva = false
// Por qué ruta fue el último intento de descarga, para el informe: cuando se
// escribe, la ruta puede haber cambiado ya por culpa de ese mismo fallo.
let scRutaUltimoIntento = 'normal'
// Plazo de cada comprobación de red del escape (sonda y lectura de certificado).
// Corto a propósito: el jugador ya viene de un fallo y está esperando.
const SC_PLAZO_SONDA = 8000

/**
 * Prueba la ruta directa CON validación completa de TLS y dice por qué falla.
 *
 * Es la única comprobación que decide si se cambia de ruta, y por eso no se
 * relaja nunca: si alguien intercepta también este host, la validación falla y
 * no se toca nada. El plazo es corto a propósito: si el jugador ya viene de un
 * fallo de red, no vamos a tenerlo otro minuto esperando.
 *
 * Sirve para los dos hosts: por defecto la directa, y la normal para confirmar
 * que ha vuelto antes de soltar la directa.
 *
 * @param {string} host
 * @returns {Promise<{ok: boolean, error: string|null}>}
 */
function scSondearRutaDirecta(host = distroManager.SC_HOST_DIRECTO){
    return new Promise(resolve => {
        let hecho = false
        let guarda = null
        const fin = (ok, error = null) => {
            if(!hecho){ hecho = true; clearTimeout(guarda); resolve({ ok, error }) }
        }
        try {
            const req = require('https').request({
                method: 'HEAD',
                hostname: host,
                path: '/launcher/distribution.json',
                timeout: SC_PLAZO_SONDA
            }, res => {
                fin(res.statusCode === 200, res.statusCode === 200 ? null : 'HTTP_' + res.statusCode)
                res.resume()
            })
            req.on('timeout', () => { req.destroy(); fin(false, 'ETIMEDOUT') })
            req.on('error', e => fin(false, (e && (e.code || e.message)) || 'ERROR'))
            // El timeout del socket es de inactividad: si el apretón TLS se queda
            // colgado, el aviso de la petición llega tras DOS plazos y el jugador
            // pasaba 16 s mirando "Buscando otra ruta". Este corte es el plazo real.
            guarda = setTimeout(() => { req.destroy(); fin(false, 'ETIMEDOUT') }, SC_PLAZO_SONDA)
            req.end()
        } catch(e){
            fin(false, (e && e.message) || 'ERROR')
        }
    })
}

/**
 * ¿Responde el host directo? Sí o no, sobre scSondearRutaDirecta().
 *
 * @returns {Promise<boolean>}
 */
function scProbarRutaDirecta(){
    return scSondearRutaDirecta().then(r => r.ok)
}

/**
 * ¿Responde ya la ruta normal (Cloudflare), con TLS validado?
 *
 * @returns {Promise<boolean>}
 */
function scProbarRutaNormal(){
    return scSondearRutaDirecta(distroManager.SC_HOST_PRINCIPAL).then(r => r.ok)
}

// Errores de certificado de Node. CERT_NOT_YET_VALID y UNABLE_TO_GET_ISSUER_CERT
// no estaban en la lista original y caían al mensaje genérico.
const SC_RE_TLS = /SELF_SIGNED_CERT|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER_CERT|CERT_HAS_EXPIRED|CERT_NOT_YET_VALID|ERR_TLS|CERT_UNTRUSTED|CERT_SIGNATURE_FAILURE/i
const SC_RE_TLS_FECHA = /CERT_HAS_EXPIRED|CERT_NOT_YET_VALID/i
// Errores de CADENA: firma una autoridad que Node no conoce, que es lo que deja un
// antivirus o un proxy al re-firmar. Un nombre que no coincide (ALTNAME) con una
// autoridad pública es otra cosa: un portal cautivo o una página de bloqueo con
// certificado real.
const SC_RE_TLS_CADENA = /SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_UNTRUSTED|CERT_SIGNATURE_FAILURE/i
// ERR_SSL_WRONG_VERSION_NUMBER, ERR_SSL_PACKET_LENGTH_TOO_LONG y EPROTO son un HTTP
// normal contestando en el puerto 443: un portal cautivo (wifi de hotel o de tren
// antes de identificarse) o una página de bloqueo sin TLS. No es un certificado:
// es que no llegamos, y caía al mensaje de "comprueba el disco".
// "timed out": helios-core convierte el TimeoutError de got en "Request timed out
// (5006ms)." SIN el código ETIMEDOUT. Es justo lo que deja Movistar al tirar los
// paquetes en un partido, y sin esto la ruta directa no se probaba nunca (18/10/2026,
// "cambios automaticos 0/2" en el informe de soporte).
// "HTTP Response 520-524": Cloudflare no pudo hablar con el origen (caído, lleno o
// lento). helios-core lo deja así en `displayable`. La ruta directa no pasa por
// Cloudflare, así que vale la pena probarla. Visto el 17/12/2026 a las 23:01 RD,
// con 769 jugadores arrancando a la vez y "cambios automaticos 0/2".
const SC_RE_RED = /ETIMEDOUT|ENOTFOUND|ECONNREFUSED|ECONNRESET|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_SSL_WRONG_VERSION_NUMBER|ERR_SSL_PACKET_LENGTH_TOO_LONG|EPROTO|timed out|HTTP Response 52[0-4]\b/i

// Programas que abren el HTTPS del equipo firmándolo con su propia autoridad. Se
// reconocen por una palabra del nombre del emisor y no por el nombre exacto,
// porque el nombre cambia entre versiones del producto.
const SC_INTERCEPTORES = [
    { re: /avast/i,               nombre: 'Avast' },
    { re: /\bavg\b/i,             nombre: 'AVG' },
    { re: /kaspersky/i,           nombre: 'Kaspersky' },
    { re: /\beset\b/i,            nombre: 'ESET' },
    { re: /bitdefender/i,         nombre: 'Bitdefender' },
    { re: /norton|symantec/i,     nombre: 'Norton' },
    { re: /mcafee/i,              nombre: 'McAfee' },
    { re: /sophos/i,              nombre: 'Sophos' },
    { re: /adguard/i,             nombre: 'AdGuard' },
    { re: /fortinet|fortigate/i,  nombre: 'Fortinet' },
    { re: /zscaler/i,             nombre: 'Zscaler' },
    { re: /netfilter/i,           nombre: 'NetFilter' }
]

// Último diagnóstico de TLS, para el informe de soporte (que es síncrono).
let scTlsCache = null
// Cambios automáticos a la ruta directa en esta sesión. Con tope, para que un
// fallo que no se arregla cambiando de ruta no se convierta en un bucle de
// reintentos.
let scCambiosRutaDirecta = 0
const SC_MAX_CAMBIOS_RUTA = 2

/**
 * Lee el certificado que presenta un host SIN fiarse de él.
 *
 * ⚠ Solo sirve para DIAGNOSTICAR. Se hace el apretón de manos TLS, se leen el
 * emisor y el código de error, y se cierra. No se envía ninguna petición ni se
 * usa ni un byte de esa conexión para descargar nada: todo lo que se descarga va
 * por conexiones con validación normal.
 *
 * Probado contra badssl.com: devuelve DEPTH_ZERO_SELF_SIGNED_CERT,
 * SELF_SIGNED_CERT_IN_CHAIN, ERR_TLS_CERT_ALTNAME_INVALID y CERT_HAS_EXPIRED en
 * sus cuatro casos, con el emisor de cada uno.
 *
 * @param {string} host
 * @returns {Promise<{error: string|null, emisor: string|null, autofirmado: boolean, fallo: string|null}>}
 */
function scLeerCertificado(host){
    return new Promise(resolve => {
        let hecho = false
        let guarda = null
        const fin = r => { if(!hecho){ hecho = true; clearTimeout(guarda); resolve(r) } }
        const sinCert = fallo => ({ error: null, emisor: null, autofirmado: false, fallo })
        try {
            const s = require('tls').connect({
                host, port: 443, servername: host, rejectUnauthorized: false, timeout: SC_PLAZO_SONDA
            }, () => {
                const c = s.getPeerCertificate() || {}
                const emisor = (c.issuer && (c.issuer.CN || c.issuer.O)) || null
                const autofirmado = !!(c.issuer && c.subject
                    && JSON.stringify(c.issuer) === JSON.stringify(c.subject))
                fin({
                    error: s.authorized ? null : String(s.authorizationError || 'NO_AUTORIZADO'),
                    emisor, autofirmado, fallo: null
                })
                s.end()
            })
            s.on('timeout', () => { s.destroy(); fin(sinCert('ETIMEDOUT')) })
            s.on('error', e => fin(sinCert((e && (e.code || e.message)) || 'ERROR')))
            // Mismo corte duro que en scSondearRutaDirecta.
            guarda = setTimeout(() => { s.destroy(); fin(sinCert('ETIMEDOUT')) }, SC_PLAZO_SONDA)
        } catch(e){
            fin(sinCert((e && e.message) || 'ERROR'))
        }
    })
}

/**
 * ¿Qué programa conocido firma alguno de estos certificados? Solo se le deben
 * pasar emisores de certificados que NO validan: el de uno bueno es una
 * autoridad pública y no dice nada de quién intercepta.
 *
 * @param {...string} emisores
 * @returns {string|null} Nombre del programa, o null.
 */
function scInterceptorDe(...emisores){
    const texto = emisores.filter(Boolean).join(' ')
    const i = SC_INTERCEPTORES.find(x => x.re.test(texto))
    return i ? i.nombre : null
}

/**
 * Clasifica un fallo de certificado comparando los DOS caminos. Función pura.
 *
 * La clave es que nuestros dos hosts viven en proveedores distintos, con
 * certificados de autoridades distintas (Google Trust Services en Cloudflare,
 * Let's Encrypt en la ruta directa):
 *
 *  - 'bloqueo': la directa valida y la normal no, con un certificado ajeno o sin
 *    llegar a conectar. Depende de la IP de destino, así que es del operador. Es
 *    lo que hace Digi durante los partidos: responde por la IP bloqueada con SU
 *    certificado para enseñar una página de aviso, o corta. Se arregla cambiando
 *    de ruta, sin que el jugador haga nada.
 *  - 'reloj': los dos fallan por fecha, con emisores distintos. Dos certificados
 *    reales de dos autoridades no caducan a la vez: lo que está mal es la hora
 *    del equipo.
 *  - 'local': un programa abre el HTTPS del equipo o de su red. Solo con pruebas
 *    de ese programa: su nombre en el emisor de un certificado que no valida
 *    (Avast, Kaspersky...), o las dos rutas re-firmadas (error de cadena) por el
 *    MISMO emisor. Un fallo solo en la directa no basta: puede ser nuestro
 *    certificado (una renovación fallida, un vhost mal puesto) y mandaría a un
 *    cliente de Digi a tocar el antivirus, que es justo el error de la 1.6.0.
 *  - 'intermitente': ahora los dos funcionan. Los bloqueos van y vienen.
 *  - 'desconocido': cualquier otra combinación. Incluye a Digi interceptando
 *    también la ruta directa: las dos llegan con el mismo certificado
 *    AUTOFIRMADO, que es una página de aviso; un antivirus firma con una
 *    autoridad propia, no con un autofirmado. Y un portal cautivo que da en las
 *    dos un certificado real, pero de otro nombre.
 *
 * @param {{error, emisor, autofirmado, fallo}} normal  Certificado leído del host normal.
 * @param {{error, emisor, autofirmado, fallo}} directo Certificado leído del host directo.
 * @param {boolean} directaValida Si la ruta directa pasó la validación completa.
 * @returns {string}
 */
function scClasificarTls(normal, directo, directaValida){
    const nErr = normal && normal.error
    const dErr = directo && directo.error
    if(directaValida && (nErr || (normal && normal.fallo))){
        return 'bloqueo'
    }
    if(nErr && dErr && SC_RE_TLS_FECHA.test(nErr) && SC_RE_TLS_FECHA.test(dErr)
        && normal.emisor !== directo.emisor){
        return 'reloj'
    }
    if(scInterceptorDe(nErr ? normal.emisor : null, dErr ? directo.emisor : null)){
        return 'local'
    }
    if(nErr && dErr && SC_RE_TLS_CADENA.test(nErr) && SC_RE_TLS_CADENA.test(dErr)
        && normal.emisor && normal.emisor === directo.emisor
        && !(normal.autofirmado && directo.autofirmado)){
        return 'local'
    }
    if(directaValida && !nErr && !(normal && normal.fallo)){
        return 'intermitente'
    }
    return 'desconocido'
}

/**
 * Diagnostica el TLS de los dos caminos y lo deja para el informe de soporte.
 *
 * @returns {Promise<Object>}
 */
async function scDiagnosticarTls(){
    const [normal, directo, sonda] = await Promise.all([
        scLeerCertificado(distroManager.SC_HOST_PRINCIPAL),
        scLeerCertificado(distroManager.SC_HOST_DIRECTO),
        scSondearRutaDirecta()
    ])
    const tipo = scClasificarTls(normal, directo, sonda.ok)
    scTlsCache = {
        tipo, normal, directo, directaValida: sonda.ok,
        interceptor: scInterceptorDe(
            normal.error ? normal.emisor : null, directo.error ? directo.emisor : null)
    }
    loggerLanding.info(`Diagnóstico TLS: ${tipo}`
        + ` · normal=${normal.error || normal.fallo || 'ok'} (${normal.emisor})`
        + ` · directo=${directo.error || directo.fallo || 'ok'} (${directo.emisor})`
        + ` · sonda=${sonda.ok ? 'ok' : sonda.error}`)
    return scTlsCache
}

/**
 * Intenta salir SOLA de un fallo de descarga cambiando a la ruta directa.
 *
 * Cubre los dos tipos de bloqueo de los operadores españoles:
 *  - Movistar y O2 tiran los paquetes: ETIMEDOUT.
 *  - Digi intercepta y responde con su certificado: error de certificado.
 * Hasta la 1.6.0 solo se probaba con el primero, así que a los clientes de Digi
 * el escape no les saltaba nunca y el mensaje los mandaba a tocar el antivirus.
 *
 * Solo cambia si la ruta directa pasa la validación completa. Tope de
 * SC_MAX_CAMBIOS_RUTA por sesión.
 *
 * @param {*} err
 * @returns {Promise<boolean>} true si ha cambiado de ruta y merece reintentar.
 */
async function scIntentarRutaDirecta(err){
    const t = err == null ? '' : String(err.displayable || err.message || scErrorLegible(err))
    const esDeCertificado = SC_RE_TLS.test(t)
    if(!esDeCertificado){
        // El diagnóstico guardado sería de un fallo anterior: no debe colarse ni
        // en el mensaje ni en la línea TLS del informe de este.
        scTlsCache = null
    }
    if(!esDeCertificado && !SC_RE_RED.test(t)){
        return false
    }
    // Con certificado se diagnostica SIEMPRE, también con el tope agotado: el
    // mensaje que va a ver el jugador sale de este diagnóstico.
    const diagnostico = esDeCertificado ? await scDiagnosticarTls() : null
    if(scRutaDirectaActiva){
        // Ya íbamos por la directa. Si es ELLA la que ahora no valida (su IP
        // también bloqueada, su certificado, el origen caído) Y la normal ya
        // responde, se vuelve a la normal para que Reintentar no choque contra lo
        // mismo hasta cerrar el launcher. La normal se mira en el mismo momento:
        // si el que se ha quedado sin conexión es el jugador fallan las dos, y
        // soltar la directa lo devolvería a la IP bloqueada y le gastaría un
        // cambio al volver. Volver no cuenta como cambio.
        const [directaViva, normalViva] = esDeCertificado
            ? [diagnostico.directaValida, !diagnostico.normal.error && !diagnostico.normal.fallo]
            : await Promise.all([scProbarRutaDirecta(), scProbarRutaNormal()])
        if(!directaViva && normalViva){
            scDesactivarRutaDirecta()
        }
        return false
    }
    if(scCambiosRutaDirecta >= SC_MAX_CAMBIOS_RUTA){
        return false
    }
    const valida = esDeCertificado ? diagnostico.tipo === 'bloqueo' : await scProbarRutaDirecta()
    // scActivarRutaDirecta devuelve false si la copia ya apuntaba a la directa:
    // en ese caso la descarga ya fue por ahí y falló, y reintentar no ayuda.
    if(!valida || !scActivarRutaDirecta()){
        return false
    }
    scCambiosRutaDirecta++
    return true
}

/**
 * Texto concreto para un fallo de descarga, afinado con el diagnóstico de TLS.
 *
 * ⚠ El nombre del emisor sale de un certificado que controla quien intercepta:
 * se escapa y se recorta, y se sustituye con función para que un "$&" dentro
 * del nombre no active los patrones especiales de String.replace.
 *
 * @param {*} err
 * @returns {string} HTML listo para el diálogo.
 */
function scExplicacionDescarga(err){
    const clave = scMensajeDescarga(err)
    const d = scTlsCache
    if(clave !== 'landing.launch.errDescargaCertificado' || d == null){
        return Lang.queryJS(clave)
    }
    if(d.tipo === 'reloj'){
        const hora = sc$escapeHtml(new Date().toLocaleString('es-ES'))
        return Lang.queryJS('landing.launch.errDescargaReloj').replace('{hora}', () => hora)
    }
    if(d.tipo === 'local'){
        // Se enseña el emisor de un certificado que falla, y antes que ninguno el
        // que delata al programa. El de uno que valida es nuestra autoridad y el
        // jugador lo tomaría por el culpable.
        const emisores = [d.normal, d.directo]
            .filter(c => c && c.error && c.emisor).map(c => c.emisor)
        const delator = emisores.find(e => scInterceptorDe(e))
        const emisor = sc$escapeHtml(String(delator || emisores[0] || '?').slice(0, 80))
        const quien = d.interceptor
            ? Lang.queryJS('landing.launch.errDescargaInterceptorConocido')
                .replace('{nombre}', () => sc$escapeHtml(d.interceptor))
            : Lang.queryJS('landing.launch.errDescargaInterceptorDesconocido')
        return Lang.queryJS('landing.launch.errDescargaLocal')
            .replace('{quien}', () => quien)
            .replace('{emisor}', () => emisor)
    }
    return Lang.queryJS(clave)
}

/**
 * Reescribe la copia local de la distribución para que todo se descargue por el
 * host directo en vez de por Cloudflare.
 *
 * Funciona porque helios-core cachea el distribution.json en el directorio del
 * launcher y de AHÍ lo lee el proceso hijo que descarga: cambiando el host en
 * esa copia se redirigen las 180 descargas de golpe, sin tocar helios-core.
 *
 * Se mantiene mientras funcione. Hasta la 1.6.0 se dejaba que el siguiente
 * refresco por Cloudflare sobrescribiera la copia con las URLs normales, pero con
 * un bloqueo por IP que va y viene ese refresco colaba justo antes de reintentar,
 * las descargas volvían a la IP bloqueada y se gastaban los cambios de ruta sin
 * efecto. Ahora el refresco también va por la directa (remoteUrl) y dlAsync
 * vuelve a aplicar la reescritura después de cada uno. Si después falla la
 * directa, scDesactivarRutaDirecta lo devuelve todo a la normal; y al abrir el
 * launcher de nuevo todo vuelve a Cloudflare igualmente.
 *
 * @returns {boolean} true si se reescribió algo.
 */
function scActivarRutaDirecta(){
    const tocadas = scCambiarHostDistribucion(distroManager.SC_HOST_PRINCIPAL, distroManager.SC_HOST_DIRECTO)
    if(tocadas === 0){
        return false
    }
    loggerLanding.info(`Ruta directa activada: ${tocadas} descargas redirigidas a ${distroManager.SC_HOST_DIRECTO}`)
    scRutaDirectaActiva = true
    DistroAPI.remoteUrl = distroManager.SC_DISTRO_URL_DIRECTA
    return true
}

/**
 * Deshace scActivarRutaDirecta: la copia, el refresco y la marca vuelven a la
 * ruta normal. Para cuando es la directa la que falla, y no dejar al jugador
 * atado a ella hasta que cierre el launcher.
 */
function scDesactivarRutaDirecta(){
    scRutaDirectaActiva = false
    DistroAPI.remoteUrl = distroManager.REMOTE_DISTRO_URL
    const tocadas = scCambiarHostDistribucion(distroManager.SC_HOST_DIRECTO, distroManager.SC_HOST_PRINCIPAL)
    loggerLanding.info(`La ruta directa falla: se vuelve a la normal (${tocadas} descargas).`)
}

/**
 * Cambia el host de todas las artifact.url de la copia local de la distribución.
 * Solo la url: el path no se toca nunca (ver DISTRIBUCION.md).
 *
 * @param {string} desde
 * @param {string} hacia
 * @returns {number} URLs cambiadas; 0 si no hay copia, no hay nada que cambiar o
 * no se pudo escribir.
 */
function scCambiarHostDistribucion(desde, hacia){
    const nodeFs = require('fs')
    const nodePath = require('path')
    try {
        const ruta = nodePath.join(ConfigManager.getLauncherDirectory(), 'distribution.json')
        if(!nodeFs.existsSync(ruta)){
            return 0
        }
        const d = JSON.parse(nodeFs.readFileSync(ruta, 'utf8'))
        let tocadas = 0
        const recorrer = m => {
            if(m.artifact && typeof m.artifact.url === 'string' && m.artifact.url.includes(desde)){
                m.artifact.url = m.artifact.url.replace(desde, hacia)
                tocadas++
            }
            ;(m.subModules || []).forEach(recorrer)
        }
        for(const s of (d.servers || [])){
            (s.modules || []).forEach(recorrer)
        }
        if(tocadas > 0){
            nodeFs.writeFileSync(ruta, JSON.stringify(d))
        }
        return tocadas
    } catch(e){
        loggerLanding.error(`No se pudo cambiar la distribución de ${desde} a ${hacia}`, e)
        return 0
    }
}

/**
 * Traduce un fallo de descarga al problema REAL del jugador.
 *
 * helios-core resume la causa en `displayable`, y ahí está la diferencia entre
 * problemas que no tienen nada que ver. Visto en logs reales de dos jugadores
 * el 2026-08-16, con el mismo SC-04 y causas distintas:
 *   - ETIMEDOUT                  -> los paquetes no llegan (ISP, DNS, corte)
 *   - DEPTH_ZERO_SELF_SIGNED_CERT-> alguien le está interceptando el HTTPS
 * Darles a los dos el mismo "revisa tu conexión y el disco" no ayuda a ninguno.
 *
 * @param {*} err
 * @returns {string} Clave de idioma con el mensaje concreto.
 */
function scMensajeDescarga(err){
    const t = err == null ? '' : String(err.displayable || err.message || scErrorLegible(err))

    // Certificado que no valida: no es la conexión, es que algo en medio está
    // abriendo el HTTPS. Antivirus con "análisis de HTTPS/SSL", un proxy de
    // colegio o trabajo, o el wifi de un sitio público.
    if(SC_RE_TLS.test(t)){
        return 'landing.launch.errDescargaCertificado'
    }
    // No hay respuesta: los paquetes no llegan al servidor.
    if(SC_RE_RED.test(t)){
        return 'landing.launch.errDescargaSinRespuesta'
    }
    if(/ENOSPC|no space left/i.test(t)){
        return 'landing.launch.errDescargaDisco'
    }
    // Tres descargas seguidas que no coinciden con la lista (tools/helios/ScDescarga.js).
    if(/SC_HASH/.test(t)){
        return 'landing.launch.errDescargaDanada'
    }
    return 'landing.launch.errDescarga'
}

/**
 * Qué clase de fallo de descarga es, en una palabra fija para el aviso anónimo.
 * Del 19 al 23/10 casi todos los SC-04 llegaban como `t=otro`, sin código del
 * sistema ni estado HTTP, y no había nada que arreglar. Solo sale una de estas
 * palabras, nunca el texto del error (lleva rutas y el usuario de Windows).
 *
 * @returns {string}
 */
function scTipoFalloDescarga(err){
    // El mensaje y el código, no la pila: los nombres de función de la pila
    // (validateFiles…) darían todos el mismo tipo.
    let t = err == null ? '' : [err.displayable, err.message, err.code, err.name].filter(v => typeof v === 'string').join('\n')
    if(t === '' && err != null){
        t = scErrorLegible(err)
    }
    if(SC_RE_TLS.test(t)) return 'cert'
    if(SC_RE_RED.test(t)) return 'red'
    if(/ENOSPC|no space left/i.test(t)) return 'disco'
    if(/EPERM|EACCES|EBUSY|operation not permitted|access is denied|resource busy|being used by another process/i.test(t)) return 'bloqueado'
    if(/ENOENT|no such file/i.test(t)) return 'nofichero'
    if(/hash|md5|sha-?1|checksum|integrity|validat/i.test(t)) return 'hash'
    if(/premature close|ERR_STREAM_PREMATURE_CLOSE|socket hang up|aborted|ECONNABORTED/i.test(t)) return 'cortada'
    if(/HTTPError|Response code [1-5]\d\d|status(?:Code)?\D{0,4}[1-5]\d\d/i.test(t)) return 'http'
    if(/content-length|size mismatch|tama[nñ]o/i.test(t)) return 'tamano'
    // Un JSON local a medias (version.json, índice de assets, la distribución en disco):
    // apagón o antivirus a mitad de escritura. Los SC-03 «otro» de 24-26/10 podían ser esto.
    if(/SyntaxError|JSON|Unexpected (?:token|end)/i.test(t)) return 'json'
    if(/receiver|child process|fork|exited with code|IPC/i.test(t)) return 'proceso'
    if(/ERR_INVALID|TypeError|Cannot read propert|is not a function|undefined/i.test(t)) return 'codigo'
    return 'otro'
}

/**
 * Linea TLS del informe: que certificado llego por cada ruta y como se
 * clasifico. Es lo que separa un bloqueo del operador de un antivirus o de un
 * reloj mal puesto, y hasta ahora habia que adivinarlo.
 *
 * @returns {string}
 */
function scLineaTls(){
    const d = scTlsCache
    if(d == null){
        return '(sin comprobar)'
    }
    const lado = (nombre, c) => nombre + ' ' + (c.error || c.fallo || 'ok') + ' / ' + (c.emisor || '?')
    return [
        d.tipo,
        lado('normal', d.normal),
        lado('directo', d.directo),
        'ruta directa ' + (d.directaValida ? 'valida' : 'no valida'),
        d.interceptor ? 'interceptor ' + d.interceptor : null
    ].filter(Boolean).join(' · ')
}
