/**
 * Modpack changes and screenshot gallery (1.12.0).
 *
 * Modpack changes need nobody to write a changelog: the launcher keeps a
 * snapshot of the selected profile's modules (mods with their version, the
 * resource pack, emotes, configs) and, when the distribution changes,
 * records what was added, updated or removed. The landing card points at it
 * for 14 days and the news view has a "Cambios del modpack" tab.
 *
 * The gallery lists the profile's screenshots (instances/<perfil>/screenshots),
 * newest first, with thumbnails made by Windows (nativeImage thumbnails, so
 * no full-size image is decoded for the grid).
 */
const SC_MODPACK_RECIENTE = 14 * 86400000
const SC_GALERIA_MAX = 60

/* ---- Modpack snapshot and diff --------------------------------------------- */

/** "group:artifact:version@ext" -> {clave: "group:artifact", version}. */
function scPartirId(id){
    const sinExt = String(id).split('@')[0]
    const partes = sinExt.split(':')
    if(partes.length >= 3){
        return { clave: partes.slice(0, 2).join(':'), version: partes.slice(2).join(':') }
    }
    return { clave: sinExt, version: '' }
}

/** Flat snapshot: mods by key with version, files by path with MD5. */
function scFoto(serv){
    const mods = {}
    const ficheros = {}
    const recorrer = lista => {
        for(const m of lista || []){
            const raw = m.rawModule || m
            if(raw.type === 'File'){
                const ruta = raw.artifact?.path || raw.id
                ficheros[ruta] = { md5: raw.artifact?.MD5 || '', nombre: raw.name || ruta }
            } else if(raw.type === 'FabricMod' || raw.type === 'ForgeMod' || raw.type === 'LiteMod' || raw.type === 'Library'){
                const { clave, version } = scPartirId(raw.id)
                mods[clave] = { version, nombre: raw.name || clave }
            }
            recorrer(m.subModules || raw.subModules)
        }
    }
    recorrer(serv.rawServer.modules)
    return { version: serv.rawServer.version, mods, ficheros }
}

/** Human list of changes between two snapshots. */
function scDiferencias(antes, ahora){
    const cambios = []
    const nombres = []
    for(const [k, m] of Object.entries(ahora.mods)){
        const v = antes.mods[k]
        if(v == null){
            cambios.push({ tipo: 'nuevo', texto: Lang.queryJS('landing.sc2.modpackAdded', { nombre: m.nombre }) })
            nombres.push(m.nombre)
        } else if(v.version !== m.version){
            cambios.push({ tipo: 'actualizado', texto: Lang.queryJS('landing.sc2.modpackUpdated', { nombre: m.nombre, de: v.version, a: m.version }) })
            nombres.push(m.nombre)
        }
    }
    for(const [k, m] of Object.entries(antes.mods)){
        if(ahora.mods[k] == null){
            cambios.push({ tipo: 'quitado', texto: Lang.queryJS('landing.sc2.modpackRemoved', { nombre: m.nombre }) })
        }
    }
    const nModsActualizados = cambios.filter(c => c.tipo === 'actualizado').length
    let pack = false
    let shaders = false
    let emotesNuevos = 0
    let emotesCambiados = 0
    let config = 0
    let otros = 0
    for(const [ruta, f] of Object.entries(ahora.ficheros)){
        const v = antes.ficheros[ruta]
        if(v != null && v.md5 === f.md5){
            continue
        }
        if(ruta.startsWith('resourcepacks/')){
            pack = true
        } else if(ruta.startsWith('shaderpacks/')){
            shaders = true
        } else if(ruta.startsWith('emotes/')){
            if(ruta.endsWith('.emotecraft')){
                if(v == null){
                    emotesNuevos++
                } else {
                    emotesCambiados++
                }
            }
        } else if(ruta.startsWith('config/') || ruta === 'options.txt' || ruta === 'servers.dat'){
            config++
        } else {
            otros++
        }
    }
    let quitados = 0
    for(const ruta of Object.keys(antes.ficheros)){
        if(ahora.ficheros[ruta] == null){
            if(ruta.startsWith('resourcepacks/')){
                pack = true
            } else if(ruta.startsWith('emotes/') && ruta.endsWith('.emotecraft')){
                emotesCambiados++
            } else if(!ruta.startsWith('emotes/')){
                quitados++
            }
        }
    }
    if(quitados > 0){
        otros += quitados
    }
    if(pack){
        cambios.unshift({ tipo: 'pack', texto: Lang.queryJS('landing.sc2.modpackPack') })
    }
    if(shaders){
        cambios.push({ tipo: 'otro', texto: Lang.queryJS('landing.sc2.modpackShaders') })
    }
    if(emotesNuevos > 0){
        cambios.push({ tipo: 'nuevo', texto: emotesNuevos === 1 ? Lang.queryJS('landing.sc2.modpackEmotesOne') : Lang.queryJS('landing.sc2.modpackEmotesNew', { n: emotesNuevos }) })
    }
    if(emotesCambiados > 0){
        cambios.push({ tipo: 'otro', texto: Lang.queryJS('landing.sc2.modpackEmotesChanged', { n: emotesCambiados }) })
    }
    if(config > 0){
        cambios.push({ tipo: 'otro', texto: Lang.queryJS('landing.sc2.modpackConfig', { n: config }) })
    }
    if(otros > 0){
        cambios.push({ tipo: 'otro', texto: Lang.queryJS('landing.sc2.modpackOther', { n: otros }) })
    }
    // One line for the landing card.
    let resumen = null
    if(nModsActualizados > 1){
        resumen = Lang.queryJS('landing.sc2.modpackSummaryMods', { n: nModsActualizados })
    } else if(pack){
        resumen = Lang.queryJS('landing.sc2.modpackPack')
    } else if(cambios.length > 0){
        resumen = nModsActualizados === 1 ? Lang.queryJS('landing.sc2.modpackSummaryOne') : cambios[0].texto
    }
    return { cambios, resumen }
}

function scLeerJson(clave){
    try {
        return JSON.parse(localStorage.getItem(clave) || 'null')
    } catch(_e){
        return null
    }
}

function scGuardarJson(clave, valor){
    try {
        localStorage.setItem(clave, JSON.stringify(valor))
    } catch(e){
        loggerLanding.warn('No se pudo guardar la foto del modpack', e)
    }
}

/**
 * Compares the selected profile with its last snapshot and records the
 * changes. The first time there is nothing to compare: it only takes the photo.
 */
async function scRevisarModpack(){
    try {
        const sel = ConfigManager.getSelectedServer()
        const serv = (await DistroAPI.getDistribution()).getServerById(sel)
        if(serv == null){
            return
        }
        const ahora = scFoto(serv)
        const antes = scLeerJson('scModpackFoto:' + sel)
        if(antes != null && antes.mods != null){
            const { cambios, resumen } = scDiferencias(antes, ahora)
            if(cambios.length > 0){
                scGuardarJson('scModpackCambios:' + sel, { fecha: Date.now(), version: ahora.version, cambios, resumen, perfil: serv.rawServer.name })
                loggerLanding.info(`Modpack ${sel}: ${cambios.length} cambios registrados.`)
            }
        }
        scGuardarJson('scModpackFoto:' + sel, ahora)
        scPintarTarjetaNovedades()
        scPintarModpack()
    } catch(e){
        loggerLanding.warn('No se pudieron revisar los cambios del modpack', e)
    }
}

function scCambiosRecientes(){
    const reg = scLeerJson('scModpackCambios:' + ConfigManager.getSelectedServer())
    return reg != null && Date.now() - reg.fecha < SC_MODPACK_RECIENTE ? reg : null
}

/** 1.16.1 · featured RSS article (<category>destacada</category>, up to 30 days old): the big news of the server. */
const SC_DESTACADA_MS = 30 * 24 * 3600 * 1000
let scDestacada = null
function scPonerDestacada(arts){
    const i = (arts || []).findIndex(a => a.destacada && Date.now() - new Date(a.pubDate).getTime() < SC_DESTACADA_MS)
    scDestacada = i >= 0 ? { titulo: arts[i].title, indice: i, guid: arts[i].guid || arts[i].title } : null
    scPintarTarjetaNovedades()
}

/** Landing card: the featured news first, then new server notes, then modpack changes for 14 days. */
function scPintarTarjetaNovedades(){
    const card = document.getElementById('sc2NewsCard')
    const nueva = scDestacada ? null : scNovServNuevas()[0]
    const reg = (nueva || scDestacada) ? null : scCambiosRecientes()
    let kicker = Lang.queryEJS('landing.sc2.newsKicker')
    let titulo = Lang.queryEJS('landing.sc2.newsTitle')
    let sub = Lang.queryEJS('landing.sc2.newsSub')
    let abre = 'servidor'
    if(scDestacada){
        kicker = Lang.queryJS('landing.sc2.destacadaKicker')
        titulo = scDestacada.titulo
        sub = Lang.queryJS('landing.sc2.destacadaSee')
        abre = 'noticias'
    } else if(nueva){
        const delLauncher = SC_NOVSERV_DEL_LAUNCHER.has(nueva.tipo)
        kicker = Lang.queryJS(delLauncher ? 'landing.sc2.launcherKicker' : 'landing.sc2.novServKicker')
        titulo = nueva.titulo
        sub = Lang.queryJS('landing.sc2.novServSee')
        abre = delLauncher ? 'modpack' : 'servidor'
    } else if(reg){
        kicker = Lang.queryJS('landing.sc2.modpackKicker')
        titulo = reg.resumen
        sub = Lang.queryJS('landing.sc2.modpackSee')
        abre = 'modpack'
    }
    card.querySelector('.sc2CardKicker').textContent = kicker
    card.querySelector('.sc2CardTitle').textContent = titulo
    card.querySelector('.sc2CardSub').textContent = sub
    card.dataset.abre = abre
    card.dataset.articulo = scDestacada ? String(scDestacada.indice) : ''
    card.toggleAttribute('data-destacada', scDestacada != null)
    card.toggleAttribute('data-modpack', abre === 'modpack')
    card.toggleAttribute('data-servidor', nueva != null)
}

function scPintarModpack(){
    const sel = ConfigManager.getSelectedServer()
    const reg = scLeerJson('scModpackCambios:' + sel)
    const lista = document.getElementById('sc2ModpackLista')
    lista.replaceChildren()
    const perfil = reg?.perfil || DistroAPI.distribution?.getServerById(sel)?.rawServer?.name || ''
    document.getElementById('sc2ModpackTitulo').textContent = Lang.queryJS('landing.sc2.modpackTitle', { perfil })
    if(reg == null){
        document.getElementById('sc2ModpackFecha').textContent = ''
        const p = document.createElement('p')
        p.className = 'sc2CalMsg'
        p.textContent = Lang.queryJS('landing.sc2.modpackNone')
        lista.append(p)
        return
    }
    document.getElementById('sc2ModpackFecha').textContent = Lang.queryJS('landing.sc2.modpackDate', {
        fecha: new Date(reg.fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) })
    for(const c of reg.cambios){
        const fila = document.createElement('div')
        fila.className = 'sc2ModpackItem sc2Mp-' + c.tipo
        fila.textContent = c.texto
        lista.append(fila)
    }
}

/* ---- Tabs of the news view ------------------------------------------------- */

const SC_PESTANAS_NOVEDADES = [
    ['servidor', 'sc2NewsTabServidor'],
    ['noticias', 'sc2NewsTabNoticias'],
    ['modpack', 'sc2NewsTabModpack']
]
let scPestanaNovedades = 'servidor'
let scPestanaPedida = null   // tab asked for by the landing card, used by the next newsButton click

/** Shows one tab of the news view: 'servidor', 'noticias' or 'modpack'. */
function scVerPestanaNovedades(cual){
    scPestanaNovedades = cual
    const frame = document.getElementById('sc2NewsFrame')
    frame.classList.toggle('sc2VerModpack', cual === 'modpack')
    frame.classList.toggle('sc2VerServidor', cual === 'servidor')
    document.getElementById('sc2ModpackPanel').hidden = cual !== 'modpack'
    document.getElementById('sc2NovServPanel').hidden = cual !== 'servidor'
    for(const [c, id] of SC_PESTANAS_NOVEDADES){
        document.getElementById(id).setAttribute('aria-selected', c === cual ? 'true' : 'false')
    }
    if(cual === 'modpack'){
        scPintarModpack()
    }
    scNovServRefrescarVista()
}

for(const [c, id] of SC_PESTANAS_NOVEDADES){
    document.getElementById(id).addEventListener('click', () => scVerPestanaNovedades(c))
}
// The landing card opens the tab it talks about; the Novedades tab opens the server notes.
document.getElementById('sc2NewsCard').addEventListener('click', () => {
    scPestanaPedida = document.getElementById('sc2NewsCard').dataset.abre || 'servidor'
}, true)
document.getElementById('newsButton').addEventListener('click', () => {
    const pedida = scPestanaPedida
    scPestanaPedida = null
    if(typeof newsActive !== 'undefined' && !newsActive){
        // Pending RSS news and nothing new from the server: open the RSS tab.
        const rss = typeof newsAlertShown !== 'undefined' && newsAlertShown && scNovServNuevas().length === 0
        // 1.16.1 · the featured news opens first until the player has seen it once
        const destacadaPendiente = scDestacada != null && localStorage.getItem('scDestacadaVista') !== scDestacada.guid
        // 1.16.13 · only launcher news pending: open the tab where they are now
        const soloLauncher = scNovServNuevas('servidor').length === 0 && scNovServNuevas('launcher').length > 0
        const tab = pedida || (destacadaPendiente || rss ? 'noticias' : (soloLauncher ? 'modpack' : 'servidor'))
        scVerPestanaNovedades(tab)
        if(tab === 'noticias' && scDestacada != null){
            localStorage.setItem('scDestacadaVista', scDestacada.guid)
            const i = scDestacada.indice
            // landing.js shows article 1 when the view opens: switch to the featured one right after
            setTimeout(() => { if(newsArr != null && newsArr[i] != null) displayArticle(newsArr[i], i + 1) }, 0)
        }
        // landing.js opens the view after this listener: mark as seen once it is open.
        setTimeout(scNovServRefrescarVista, 0)
    }
}, true)

/* ---- Server release notes (1.14.0) -----------------------------------------
 *
 * launcher/novedades-jugadores.json lists what each update brought, written for players
 * (master copy: servidor/novedades.json in this repo, published with
 * E:/RESOURCE-MC/herramientas/anade_novedad.js). The last good copy is kept in
 * localStorage so the section still shows something offline. Entries the player
 * has not opened yet get a "Nuevo" mark, a dot on the tabs and the landing card.
 */
const SC_NOVSERV_URL = `https://${require('./assets/js/distromanager').SC_HOST_PRINCIPAL}/launcher/novedades-jugadores.json`
const SC_NOVSERV_CADA = 10 * 60 * 1000
// 1.17.30 (Felix 03-12): 40 entries were less than two days of history (136 notes in 14 days) and a file over
// 512 KB was refused as a whole (it was 308 KB and grows ~10 KB a day): keep many more, shown as a compact list.
const SC_NOVSERV_MAX = 600
const SC_NOVSERV_MAX_BYTES = 4 * 1024 * 1024
const SC_NOVSERV_NUEVO_DIAS = 60      // older entries are never marked as new
const SC_NOVSERV_PRIMERA_DIAS = 7     // first run: only the last week counts as new
const SC_NOVSERV_DIAS_VISTA = 21      // days listed at first; «Ver más» adds the same again
const SC_LAUNCHER_MAX = 60            // entries of the "Launcher y modpack" tab
// 1.17.30 (Felix 03-12): what comes with an update of the launcher (launcher, mods, resource pack, mobile pack) lives
// in "Launcher y modpack"; "Novedades del servidor" only shows what changes on the server by itself.
const SC_NOVSERV_DEL_LAUNCHER = new Set(['launcher', 'modpack', 'pack', 'movil'])
const SC_NOVSERV_CLASES = { nuevo: 'nuevo', cambio: 'cambio', arreglo: 'arreglo', retoque: 'retoque' }
// Filters of the server tab: retoques (small touches) go with the fixes
const SC_NOVSERV_FILTROS = [
    ['todo', 'novFiltroTodo', null],
    ['nuevo', 'novFiltroNuevo', ['nuevo']],
    ['cambio', 'novFiltroCambio', ['cambio']],
    ['arreglo', 'novFiltroArreglo', ['arreglo', 'retoque']]
]
let scNovServFiltro = 'todo'
let scNovServDias = SC_NOVSERV_DIAS_VISTA
const scNovServAbiertas = new Set()   // ids unfolded by the player (kept across repaints of this session)
const SC_NOVSERV_TIPOS = {
    pack: 'novServTipoPack',
    launcher: 'novServTipoLauncher',
    servidor: 'novServTipoServidor',
    movil: 'novServTipoMovil',
    modpack: 'novServTipoModpack'
}

let scNovServ = null              // { entradas, guardadas } (guardadas = copy from a previous run)
let scNovServError = false
let scNovServPidiendo = false
let scNovServConocidas = null     // ids of the first successful download of this session
const scNovServResaltadas = new Set() // shown as "Nuevo" until the launcher closes

/** "2026-10-14" -> local midnight in ms, or NaN. */
function scNovServDia(fecha){
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha)
    if(m == null){
        return NaN
    }
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    return d.getMonth() === Number(m[2]) - 1 && d.getDate() === Number(m[3]) ? d.getTime() : NaN
}

/** Keeps only well-formed entries, newest first. Null if the file is not ours. */
function scNovServLimpiar(datos){
    if(datos == null || datos.version !== 1 || !Array.isArray(datos.entradas)){
        return null
    }
    const ids = new Set()
    const out = []
    for(const e of datos.entradas){
        if(e == null || typeof e !== 'object'){
            continue
        }
        const id = typeof e.id === 'string' ? e.id.trim() : ''
        const titulo = typeof e.titulo === 'string' ? e.titulo.trim().slice(0, 120) : ''
        if(id === '' || id.length > 100 || ids.has(id) || titulo === '' || typeof e.fecha !== 'string' || Number.isNaN(scNovServDia(e.fecha))){
            continue
        }
        const puntos = (Array.isArray(e.puntos) ? e.puntos : [])
            .filter(p => typeof p === 'string' && p.trim() !== '')
            .map(p => p.trim().slice(0, 300))
            .slice(0, 8)
        ids.add(id)
        out.push({
            id,
            fecha: e.fecha,
            tipo: Object.hasOwn(SC_NOVSERV_TIPOS, e.tipo) ? e.tipo : 'servidor',
            version: typeof e.version === 'string' ? e.version.trim().slice(0, 40) : '',
            clase: Object.hasOwn(SC_NOVSERV_CLASES, e.clase) ? e.clase : 'cambio',
            titulo,
            puntos
        })
    }
    // Same day keeps the order of the file (the sort is stable).
    out.sort((a, b) => b.fecha.localeCompare(a.fecha))
    return out.slice(0, SC_NOVSERV_MAX)
}

function scNovServVistas(){
    const v = scLeerJson('scNovServVistas')
    return v != null && Array.isArray(v.ids) ? v : null
}

/**
 * Entries the player has not opened yet (empty until the list is known). 1.16.13: launcher
 * entries live in the "Launcher y modpack" tab, so each tab asks for its own category:
 * 'servidor' = everything but launcher, 'launcher' = only launcher, nothing = both.
 */
function scNovServNuevas(categoria){
    const v = scNovServVistas()
    if(scNovServ == null || v == null){
        return []
    }
    const vistas = new Set(v.ids)
    const limite = Date.now() - SC_NOVSERV_NUEVO_DIAS * 86400000
    return scNovServ.entradas.filter(e => scNovServDeCategoria(e, categoria)
        && !vistas.has(e.id) && scNovServDia(e.fecha) >= limite)
}

function scNovServDeCategoria(e, categoria){
    return categoria == null || (categoria === 'launcher') === SC_NOVSERV_DEL_LAUNCHER.has(e.tipo)
}

/** First run: what is older than a week counts as already seen. */
function scNovServPrimeraVez(){
    if(scNovServ == null || scNovServVistas() != null){
        return
    }
    const limite = Date.now() - SC_NOVSERV_PRIMERA_DIAS * 86400000
    scGuardarJson('scNovServVistas', { ids: scNovServ.entradas.filter(e => scNovServDia(e.fecha) < limite).map(e => e.id) })
}

/** The news view is on screen (it stays "active" behind Ajustes) showing the given tab. */
function scPestanaVisible(cual){
    const enLanding = typeof getCurrentView !== 'function' || typeof VIEWS === 'undefined' || getCurrentView() === VIEWS.landing
    return enLanding && typeof newsActive !== 'undefined' && newsActive && scPestanaNovedades === cual
}

function scNovServVisible(){
    return scPestanaVisible('servidor')
}

/** The RSS news count as seen when their tab is on screen (landing.js no longer does it on open). */
function scNoticiasVistas(){
    if(scPestanaVisible('noticias') && typeof newsAlertShown !== 'undefined' && newsAlertShown){
        newsAlertShown = false
        ConfigManager.setNewsCacheDismissed(true)
        ConfigManager.save()
    }
}

/** While the section is on screen, its new entries become seen (they keep the mark this session). */
function scNovServMarcarVistas(){
    // Server notes are seen in their tab; launcher notes in "Launcher y modpack" (1.16.13).
    const categoria = scNovServVisible() ? 'servidor' : (scPestanaVisible('modpack') ? 'launcher' : null)
    if(scNovServ == null || categoria == null){
        return
    }
    const nuevas = scNovServNuevas(categoria)
    if(nuevas.length === 0){
        return
    }
    for(const e of nuevas){
        scNovServResaltadas.add(e.id)
    }
    const v = scNovServVistas() || { ids: [] }
    const actuales = new Set(scNovServ.entradas.map(e => e.id))
    // Ids no longer in the file are dropped so the list does not grow forever.
    const ids = new Set(v.ids.filter(id => actuales.has(id)))
    for(const e of scNovServ.entradas){
        if(scNovServDeCategoria(e, categoria)){
            ids.add(e.id)
        }
    }
    scGuardarJson('scNovServVistas', { ids: [...ids] })
}

function scNovServAvisos(){
    const hay = scNovServNuevas().length > 0
    document.getElementById('sc2NovServPunto').hidden = scNovServNuevas('servidor').length === 0
    document.getElementById('sc2LauncherPunto').hidden = scNovServNuevas('launcher').length === 0
    // Stop any RSS fade first, or it would hide the dot again when it ends.
    const alerta = $('#newsButtonAlert').stop(true).css('opacity', '')
    if(hay || (typeof newsAlertShown !== 'undefined' && newsAlertShown)){
        alerta.show()
    } else {
        alerta.hide()
    }
}

function scPintarNovServ(){
    const lista = document.getElementById('sc2NovServLista')
    const estado = document.getElementById('sc2NovServEstado')
    lista.replaceChildren()
    const msg = texto => {
        const p = document.createElement('p')
        p.className = 'sc2CalMsg'
        p.textContent = texto
        lista.append(p)
    }
    if(scNovServ == null){
        estado.textContent = ''
        msg(Lang.queryJS(scNovServError ? 'landing.sc2.novServError' : 'landing.sc2.novServLoading'))
        return
    }
    // The last refresh failed: whatever is shown is the last copy we had.
    estado.textContent = scNovServError ? Lang.queryJS('landing.sc2.novServOffline') : ''
    const delServidor = scNovServ.entradas.filter(e => scNovServDeCategoria(e, 'servidor'))
    if(delServidor.length === 0){
        msg(Lang.queryJS('landing.sc2.novServNone'))
        return
    }
    lista.append(scNovServFiltros(delServidor))
    const filtro = SC_NOVSERV_FILTROS.find(f => f[0] === scNovServFiltro)[2]
    const filtradas = filtro == null ? delServidor : delServidor.filter(e => filtro.includes(e.clase))
    if(filtradas.length === 0){
        msg(Lang.queryJS('landing.sc2.novFiltroVacio'))
        return
    }
    // The newest entry's day is the reference, so an old cached copy still shows something.
    const limite = scNovServDia(filtradas[0].fecha) - (scNovServDias - 1) * 86400000
    const visibles = filtradas.filter(e => scNovServDia(e.fecha) >= limite)
    scNovServPorDias(lista, visibles, false)
    if(visibles.length < filtradas.length){
        const mas = document.createElement('button')
        mas.type = 'button'
        mas.className = 'sc2NovVerMas'
        mas.textContent = Lang.queryJS('landing.sc2.novVerMas', { n: filtradas.length - visibles.length })
        mas.addEventListener('click', () => {
            scNovServDias += SC_NOVSERV_DIAS_VISTA
            scPintarNovServ()
        })
        lista.append(mas)
    }
}

/** Filter buttons of the server tab (Todo · Lo nuevo · Cambios · Arreglos), each with its count. */
function scNovServFiltros(entradas){
    const barra = document.createElement('div')
    barra.className = 'sc2NovFiltros'
    barra.setAttribute('role', 'tablist')
    for(const [id, clave, clases] of SC_NOVSERV_FILTROS){
        const n = clases == null ? entradas.length : entradas.filter(e => clases.includes(e.clase)).length
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'sc2NovFiltro'
        b.setAttribute('role', 'tab')
        b.setAttribute('aria-selected', id === scNovServFiltro ? 'true' : 'false')
        const nombre = document.createElement('span')
        nombre.textContent = Lang.queryJS('landing.sc2.' + clave)
        const cuenta = document.createElement('span')
        cuenta.className = 'sc2NovFiltroN'
        cuenta.textContent = String(n)
        b.append(nombre, cuenta)
        b.addEventListener('click', () => {
            scNovServFiltro = id
            scNovServDias = SC_NOVSERV_DIAS_VISTA
            scPintarNovServ()
        })
        barra.append(b)
    }
    return barra
}

/** «Hoy · 3 de diciembre», «Ayer · 2 de diciembre», «lunes, 1 de diciembre». */
function scNovServNombreDia(fecha){
    const dia = scNovServDia(fecha)
    const hoy = new Date()
    const hoyMs = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()).getTime()
    const corto = new Date(dia).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })
    if(dia === hoyMs){
        return Lang.queryJS('landing.sc2.novHoy', { fecha: corto })
    }
    if(dia === hoyMs - 86400000){
        return Lang.queryJS('landing.sc2.novAyer', { fecha: corto })
    }
    const largo = new Date(dia).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
    return largo.charAt(0).toUpperCase() + largo.slice(1)
}

/** Appends the entries grouped by day: a day heading with its count, then one row per entry. */
function scNovServPorDias(lista, entradas, conTipo){
    let dia = null
    let grupo = null
    let cuenta = null
    for(const e of entradas){
        if(e.fecha !== dia){
            dia = e.fecha
            const cab = document.createElement('h4')
            cab.className = 'sc2NovDia'
            const nombre = document.createElement('span')
            nombre.textContent = scNovServNombreDia(e.fecha)
            cuenta = document.createElement('span')
            cuenta.className = 'sc2NovDiaN'
            cuenta.textContent = '0'
            cab.append(nombre, cuenta)
            grupo = document.createElement('div')
            grupo.className = 'sc2NovGrupo'
            lista.append(cab, grupo)
        }
        cuenta.textContent = String(Number(cuenta.textContent) + 1)
        grupo.append(scNovServArticulo(e, conTipo))
    }
}

/**
 * One release note as a compact row: label, title and a dot while it is new; a click unfolds its points.
 * conTipo: the "Launcher y modpack" tab labels the row by what it updates (Launcher 1.17.30, Modpack…), the server
 * tab by its class (Nuevo, Cambio, Arreglo, Retoque).
 */
function scNovServArticulo(e, conTipo){
    const item = document.createElement('article')
    item.className = 'sc2NovFila sc2NovServ-' + e.tipo + ' sc2NovClase-' + e.clase
    const cab = document.createElement('button')
    cab.type = 'button'
    cab.className = 'sc2NovFilaCab'
    const abierta = scNovServAbiertas.has(e.id)
    cab.setAttribute('aria-expanded', abierta ? 'true' : 'false')
    const etiqueta = document.createElement('span')
    etiqueta.className = 'sc2NovEtiqueta'
    etiqueta.textContent = conTipo
        ? Lang.queryJS('landing.sc2.' + SC_NOVSERV_TIPOS[e.tipo]) + (e.version ? ' ' + e.version : '')
        : Lang.queryJS('landing.sc2.novClase' + e.clase.charAt(0).toUpperCase() + e.clase.slice(1))
    const titulo = document.createElement('span')
    titulo.className = 'sc2NovFilaTitulo'
    titulo.textContent = e.titulo
    cab.append(etiqueta, titulo)
    if(scNovServResaltadas.has(e.id)){
        item.classList.add('sc2NovServNueva')
        const nuevo = document.createElement('span')
        nuevo.className = 'sc2NovSinVer'
        nuevo.title = Lang.queryJS('landing.sc2.novSinVer')
        cab.append(nuevo)
    }
    item.append(cab)
    if(e.puntos.length > 0){
        const flecha = document.createElement('span')
        flecha.className = 'sc2NovFlecha'
        flecha.setAttribute('aria-hidden', 'true')
        cab.append(flecha)
        const ul = document.createElement('ul')
        ul.className = 'sc2NovServPuntos'
        ul.hidden = !abierta
        for(const p of e.puntos){
            const li = document.createElement('li')
            li.textContent = p
            ul.append(li)
        }
        item.append(ul)
        cab.addEventListener('click', () => {
            const abrir = ul.hidden
            ul.hidden = !abrir
            cab.setAttribute('aria-expanded', abrir ? 'true' : 'false')
            if(abrir){
                scNovServAbiertas.add(e.id)
            } else {
                scNovServAbiertas.delete(e.id)
            }
        })
    } else {
        cab.disabled = true
    }
    return item
}

/** "Launcher y modpack": launcher, modpack, resource pack and mobile notes, grouped by day (1.17.30). */
function scPintarLauncher(){
    const lista = document.getElementById('sc2LauncherLista')
    if(lista == null){
        return
    }
    lista.replaceChildren()
    const entradas = scNovServ == null ? null : scNovServ.entradas.filter(e => scNovServDeCategoria(e, 'launcher')).slice(0, SC_LAUNCHER_MAX)
    if(entradas == null || entradas.length === 0){
        const p = document.createElement('p')
        p.className = 'sc2CalMsg'
        p.textContent = Lang.queryJS(entradas == null
            ? (scNovServError ? 'landing.sc2.novServError' : 'landing.sc2.novServLoading')
            : 'landing.sc2.launcherNone')
        lista.append(p)
        return
    }
    scNovServPorDias(lista, entradas, true)
}

/** Repaints the section, the dots and the landing card after any change. */
function scNovServRefrescarVista(){
    try {
        scNoticiasVistas()
        scNovServMarcarVistas()
        scPintarNovServ()
        scPintarLauncher()
        scNovServAvisos()
        scPintarTarjetaNovedades()
    } catch(err){
        loggerLanding.warn('No se pudieron pintar las novedades del servidor', err)
    }
}

async function scNovServPedir(){
    if(scNovServPidiendo){
        return
    }
    scNovServPidiendo = true
    try {
        const ctrl = new AbortController()
        const t = setTimeout(() => ctrl.abort(), 8000)
        let texto
        try {
            const res = await fetch(SC_NOVSERV_URL + '?t=' + Date.now(), { signal: ctrl.signal, cache: 'no-store' })
            if(!res.ok){
                throw new Error('HTTP ' + res.status)
            }
            texto = await res.text()
        } finally {
            clearTimeout(t)
        }
        if(texto.length > SC_NOVSERV_MAX_BYTES){
            throw new Error('fichero demasiado grande')
        }
        const entradas = scNovServLimpiar(JSON.parse(texto))
        if(entradas == null){
            throw new Error('formato desconocido')
        }
        // Entries that appeared while the launcher was open get a notice (avisos.js).
        const llegadas = scNovServConocidas == null ? [] : entradas.filter(e => !scNovServConocidas.has(e.id))
        scNovServConocidas = new Set(entradas.map(e => e.id))
        scNovServ = { entradas, guardadas: false }
        scNovServError = false
        // Not when the player is already looking at this section.
        const mirando = scNovServVisible() && typeof scVentanaAtendida === 'function' && scVentanaAtendida()
        if(llegadas.length > 0 && !mirando && typeof scAvisoNovedad === 'function'){
            scNovServPrimeraVez()
            const nuevas = new Set(scNovServNuevas().map(e => e.id))
            scAvisoNovedad(llegadas.filter(e => nuevas.has(e.id)))
        }
        scGuardarJson('scNovServCopiaEdiciones', { version: 1, entradas })
    } catch(err){
        loggerLanding.debug('Novedades del servidor no disponibles', err)
        scNovServError = true
    } finally {
        scNovServPidiendo = false
    }
    scNovServPrimeraVez()
    scNovServRefrescarVista()
}

// The last copy shows at once (and offline); the server one replaces it when it arrives.
{
    const copia = scLeerJson('scNovServCopiaEdiciones')
    const entradas = copia != null ? scNovServLimpiar(copia) : null
    if(entradas != null){
        scNovServ = { entradas, guardadas: true }
    }
}
scVerPestanaNovedades('servidor')
scNovServPedir()
// Periodic refresh is scheduled by avisos.js alongside the modpack check.

/* ---- Gallery ------------------------------------------------------------------ */

let scGaleriaAbierta = false
let scGaleriaTurno = 0

function scCarpetaCapturas(){
    return require('path').join(ConfigManager.getInstanceDirectory(), ConfigManager.getSelectedServer() || '', 'screenshots')
}

async function scPintarGaleria(){
    const fs = require('fs')
    const path = require('path')
    const turno = ++scGaleriaTurno
    const grid = document.getElementById('sc2GaleriaGrid')
    const cuenta = document.getElementById('sc2GaleriaCuenta')
    grid.replaceChildren()
    cuenta.textContent = ''
    const msg = texto => {
        const p = document.createElement('p')
        p.className = 'sc2CalMsg sc2GaleriaMsg'
        p.textContent = texto
        grid.append(p)
    }
    const vigente = () => turno === scGaleriaTurno && scGaleriaAbierta
    let fotos
    try {
        const dir = scCarpetaCapturas()
        if(!fs.existsSync(dir)){
            msg(Lang.queryJS('landing.sc2.galleryEmpty'))
            return
        }
        const entradas = (await fs.promises.readdir(dir, { withFileTypes: true }))
            .filter(e => e.isFile() && /\.(png|jpe?g)$/i.test(e.name))
        if(!vigente()){
            return
        }
        // Dates with at most 16 stat calls at a time; files deleted meanwhile drop out.
        fotos = []
        for(let i = 0; i < entradas.length; i += 16){
            const lote = await Promise.all(entradas.slice(i, i + 16).map(async e => {
                const ruta = path.join(dir, e.name)
                try {
                    const st = await fs.promises.stat(ruta)
                    return st.isFile() ? { f: e.name, ruta, t: st.mtimeMs } : null
                } catch(_e){
                    return null
                }
            }))
            if(!vigente()){
                return
            }
            fotos.push(...lote.filter(Boolean))
        }
        fotos.sort((a, b) => b.t - a.t)
    } catch(e){
        if(!vigente()){
            return
        }
        loggerLanding.warn('No se pudo leer la carpeta de capturas', e)
        msg(Lang.queryJS('landing.sc2.galleryError'))
        return
    }
    if(!vigente()){
        return
    }
    if(fotos.length === 0){
        msg(Lang.queryJS('landing.sc2.galleryEmpty'))
        return
    }
    cuenta.textContent = fotos.length === 1 ? Lang.queryJS('landing.sc2.galleryOne') : Lang.queryJS('landing.sc2.galleryCount', { n: fotos.length })
    const visibles = fotos.slice(0, SC_GALERIA_MAX)
    const tarjetas = visibles.map(x => {
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'sc2Foto'
        b.title = x.f
        const img = document.createElement('img')
        img.alt = ''
        img.draggable = false
        const pie = document.createElement('span')
        pie.className = 'sc2FotoPie'
        pie.textContent = new Date(x.t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
        b.append(img, pie)
        b.addEventListener('click', async () => {
            const error = await shell.openPath(x.ruta)
            if(error){
                loggerLanding.warn('No se pudo abrir la captura', x.ruta, error)
                scPintarGaleria()
            }
        })
        grid.append(b)
        return { img, ruta: x.ruta }
    })
    if(fotos.length > SC_GALERIA_MAX){
        msg(Lang.queryJS('landing.sc2.galleryMore', { n: SC_GALERIA_MAX }))
    }
    // Thumbnails one by one: Windows makes them from its own cache.
    const { nativeImage } = require('@electron/remote')
    for(const t of tarjetas){
        if(!vigente()){
            return
        }
        try {
            const mini = await nativeImage.createThumbnailFromPath(t.ruta, { width: 480, height: 270 })
            t.img.src = mini.toDataURL()
        } catch(_e){
            t.img.closest('.sc2Foto').classList.add('sc2FotoSinMini')
        }
    }
}

function scAbrirGaleria(){
    if(typeof newsActive !== 'undefined' && newsActive){
        document.getElementById('newsButton').click()
    }
    scCerrarEventos()
    scGaleriaAbierta = true
    document.getElementById('landingContainer').classList.add('sc2GaleriaOpen')
    document.getElementById('sc2GaleriaView').setAttribute('aria-hidden', 'false')
    scMarcarPestana('sc2TabGaleria')
    scPintarGaleria()
}

function scCerrarGaleria(){
    if(!scGaleriaAbierta){
        return
    }
    scGaleriaAbierta = false
    scGaleriaTurno++
    document.getElementById('landingContainer').classList.remove('sc2GaleriaOpen')
    document.getElementById('sc2GaleriaView').setAttribute('aria-hidden', 'true')
    scMarcarPestana('sc2TabJugar')
}

/** Closes the extra views (events, gallery); used by the other tabs. */
function scCerrarVistasExtra(){
    scCerrarEventos()
    scCerrarGaleria()
}

document.getElementById('sc2TabGaleria').addEventListener('click', () => scAbrirGaleria())
document.getElementById('sc2GaleriaCarpeta').addEventListener('click', async () => {
    const dir = scCarpetaCapturas()
    try {
        await require('fs').promises.mkdir(dir, { recursive: true })
    } catch(_e){ /* openPath reports it */ }
    shell.openPath(dir)
})

/* ---- Start ------------------------------------------------------------------- */

// The distribution is loaded by the time the profile button gets its name.
new MutationObserver(() => {
    scRevisarModpack()
    if(scGaleriaAbierta){
        scPintarGaleria()
    }
}).observe(document.getElementById('server_selection_button'), { childList: true, characterData: true, subtree: true })
scPintarTarjetaNovedades()
