/**
 * Live server state (1.11.0): players per region, next event card, notices,
 * the events calendar and desktop reminders.
 *
 * Source: launcher/estado.json, written every minute on OVH-A by
 * servidor/sc-launcher-estado.py (status ping of each region + SCEventos'
 * table + /etc/sc-launcher/aviso.json), and launcher/historial.json (finished
 * events, 1.17.29). Unknown is never shown as zero: a region that does not
 * answer says "Sin conexión", and if estado.json cannot be read (or is older
 * than 5 minutes) the landing falls back to the single total ping. The events
 * list is different: the last one read is kept for a day.
 *
 * Horas: el fichero trae ms epoch. Al jugador NUNCA se le enseña una hora fija ni «hora de España» (Felix 22-10:
 * juegan desde muchos países): solo cuánto falta («Empieza en 2 h 10 min», «termina en 35 min») y, para agrupar el
 * calendario, el día en la zona horaria del propio jugador (sin hora).
 */
const SC_ESTADO_URL = `https://${require('./assets/js/distromanager').SC_HOST_PRINCIPAL}/launcher/estado.json`
const SC_HISTORIAL_URL = SC_ESTADO_URL.replace(/estado\.json$/, 'historial.json')
const SC_ZONA = undefined   // zona del PC del jugador: los días del calendario son los suyos
const SC_ESTADO_CADUCA = 5 * 60 * 1000
const SC_AGENDA_CADUCA = 24 * 60 * 60 * 1000
const SC_AVISO_ANTES = 15 * 60 * 1000

let scEstado = null          // last valid estado.json
let scEstadoError = false    // last fetch failed
let scEventosError = false   // the file arrived but the server could not read the events
let scPidiendo = false       // a fetch is in flight
let scEventosAbierto = false
let scCalMes = null          // {y, m} shown in the calendar
let scCalDia = null          // 'YYYY-MM-DD' selected
let scCalElegido = false     // the player picked a day or month since opening the view
let scCalVista = 'mes'       // 'mes' | 'anteriores'
let scAgenda = scLeer('scAgendaEventos')   // last events read: {actualizado, eventos, staffEn, fijos}
let scHistorial = null       // finished events
let scHistorialVersion = 0
let scHistorialError = false
let scPidiendoHistorial = false
let scUltimoHistorial = -Infinity   // performance.now(): correcting the PC clock must not freeze the retries
let scDesfase = 0            // server clock minus PC clock, when the PC's is wrong
{
    const g = scLeer('scHistorialEventos')
    if(g && Array.isArray(g.eventos)){
        scHistorial = g.eventos
        scHistorialVersion = Number(g.version) || 0
    }
}

/** Now, by the server's clock: with a PC clock a few minutes off, estado.json looked expired and nothing showed. */
function scAhora(){
    return Date.now() + scDesfase
}

const scElem = id => document.getElementById(id)

/** The game is open, from this session or from a previous one. */
function scJugando(){
    return (typeof proc !== 'undefined' && proc != null) || ScJuegoAbierto.juegoPrevioAbierto() != null
}

/** Valid and not stale. */
function scEstadoVigente(){
    return scEstado != null && scAhora() - scEstado.actualizado <= SC_ESTADO_CADUCA
}

/** Live per-region numbers available (landing.js stops writing the single total). */
function scRegionesEnVivo(){
    return scEstadoVigente() && Array.isArray(scEstado.regiones) && scEstado.regiones.length > 0
}

/** Partes de la fecha en la zona del jugador (la hora solo sirve para cálculos: nunca se enseña). */
// Calendar rows share the local time formatter. Reset it when the player returns
// in case the operating system picked up a different time zone.
let scLocalClock
let scShortMonth
function scPartes(ms){
    const p = {}
    scLocalClock ??= new Intl.DateTimeFormat('es-ES', { timeZone: SC_ZONA, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' })
    for(const x of scLocalClock.formatToParts(new Date(ms))){
        p[x.type] = x.value
    }
    return { y: Number(p.year), m: Number(p.month), d: Number(p.day), hora: `${p.hour}:${p.minute}`, diaSemana: p.weekday,
        clave: `${p.year}-${p.month}-${p.day}` }
}

function scMayus(s){
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : s
}

/** "Hoy", "Mañana" or "Sábado 17 oct". */
function scNombreDia(ms){
    const h = scPartes(scAhora())
    const hoy = h.clave
    const vecino = n => {
        const d = new Date(Date.UTC(h.y, h.m - 1, h.d + n))
        return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    }
    const p = scPartes(ms)
    if(p.clave === hoy){
        return Lang.queryJS('landing.sc2.today')
    }
    if(p.clave === vecino(1)){
        return Lang.queryJS('landing.sc2.tomorrow')
    }
    if(p.clave === vecino(-1)){
        return Lang.queryJS('landing.sc2.yesterday')
    }
    scShortMonth ??= new Intl.DateTimeFormat('es-ES', { timeZone: SC_ZONA, month: 'short' })
    const mes = scShortMonth.format(new Date(ms)).replace('.', '')
    return `${scMayus(p.diaSemana)} ${p.d} ${mes}${p.y !== h.y ? ' ' + p.y : ''}`
}

/** "2 h" / "45 min" / "3 d" / "1 d 6 h": cuánto dura un evento (sin hora fija). */
function scDuracion(ms){
    const min = Math.max(1, Math.round(ms / 60000))
    const d = Math.floor(min / 1440)
    const h = Math.floor((min % 1440) / 60)
    const m = min % 60
    if(d > 0){
        return h > 0 ? `${d} d ${h} h` : `${d} d`
    }
    if(h > 0){
        return m > 0 ? `${h} h ${m} min` : `${h} h`
    }
    return `${m} min`
}

/** "02 d 04 h 18 min" / "04 h 18 min" / "18 min". */
function scCuentaAtras(ms){
    const min = Math.max(0, Math.ceil(ms / 60000))
    const d = Math.floor(min / 1440)
    const h = Math.floor((min % 1440) / 60)
    const m = min % 60
    const dos = n => String(n).padStart(2, '0')
    if(d > 0){
        return `${dos(d)} d ${dos(h)} h ${dos(m)} min`
    }
    if(h > 0){
        return `${dos(h)} h ${dos(m)} min`
    }
    return `${m} min`
}

/**
 * The staff events were read within the last day. They age from their own read (`staffEn`): replies that arrive with a
 * failed query must not keep a cancelled or moved event alive.
 */
function scStaffLeido(){
    return scAgenda != null && Array.isArray(scAgenda.eventos) && scAhora() - scAgenda.staffEn <= SC_AGENDA_CADUCA
}

/**
 * Events to show: the staff ones (/eventos) plus, since 1.16.12, the fixed ones (`fijos`: legendary raids and
 * Community Days, read by the server from the plugin configs). The calendar was empty most weeks while Discord
 * listed ten events. `soloStaff` is for the Windows notices: the fixed raids are almost daily (01:00 in Spain on
 * weekdays) and would notify every night; Discord's «Interesado» covers whoever wants them.
 * null = the staff events could not be read and there are no fixed ones either.
 */
function scEventosValidos(soloStaff = false){
    // Windows notices need a fresh read (a cancelled event must not notify); the lists live a day.
    const fuente = soloStaff ? (scEstadoVigente() ? scEstado : null)
        : scAgenda && scAhora() - scAgenda.actualizado <= SC_AGENDA_CADUCA ? scAgenda : null
    if(fuente == null){
        return null
    }
    const staff = Array.isArray(fuente.eventos) && (soloStaff || scStaffLeido()) ? fuente.eventos : null
    const fijos = !soloStaff && Array.isArray(fuente.fijos) ? fuente.fijos.map(e => ({ ...e, fijo: true })) : []
    if(staff == null && fijos.length === 0){
        return null
    }
    return (staff || []).filter(e => e && !e.fijo).concat(fijos)
        .filter(e => e && typeof e.nombre === 'string' && Number.isFinite(e.inicio) && Number.isFinite(e.fin) && e.fin > scAhora())
        .sort((a, b) => a.inicio - b.inicio)
}

/* ---- Regions panel ------------------------------------------------------- */

function scPintarRegiones(){
    const caja = scElem('sc2Regiones')
    if(!scRegionesEnVivo()){
        if(!caja.hidden){
            caja.hidden = true
            scElem('landingPlayerLabel').textContent = Lang.queryJS('landing.serverStatus.players')
            scElem('player_count').textContent = '—'
            scElem('player_count').hidden = false
            refreshServerStatus(false).catch(() => {})
        }
        return
    }
    caja.replaceChildren()
    for(const r of scEstado.regiones){
        const fila = document.createElement('div')
        fila.className = 'sc2Region' + (r.online ? '' : ' sc2RegionOff')
        const nombre = document.createElement('span')
        nombre.className = 'sc2RegionNombre'
        nombre.textContent = String(r.nombre || r.id || '')
        const valor = document.createElement('span')
        valor.className = 'sc2RegionValor'
        if(!r.online || !Number.isFinite(r.jugadores)){
            valor.textContent = Lang.queryJS('landing.sc2.regionOffline')
        } else if(r.jugadores === 1){
            valor.textContent = Lang.queryJS('landing.sc2.regionOne')
        } else {
            valor.textContent = Lang.queryJS('landing.sc2.regionPlayers', { n: Number(r.jugadores).toLocaleString('es-ES') })
        }
        fila.title = nombre.textContent + ' · ' + valor.textContent
        if(r.online && Number.isFinite(r.jugadores)){
            valor.setAttribute('aria-label', valor.textContent)
            valor.textContent = Number(r.jugadores).toLocaleString('es-ES')
        }
        fila.append(nombre, valor)
        caja.append(fila)
    }
    scElem('landingPlayerLabel').textContent = Lang.queryJS('landing.sc2.regionsLabel')
    scElem('player_count').hidden = true
    caja.hidden = false
}

/* ---- Event / notice card ------------------------------------------------- */

function scPintarTarjeta(){
    const card = scElem('sc2EventCard')
    const aviso = scEstadoVigente() ? scEstado.aviso : null
    card.classList.remove('sc2EventLive', 'sc2EventAviso')
    if(aviso && typeof aviso.texto === 'string'){
        card.classList.add('sc2EventAviso')
        scElem('sc2EventKicker').textContent = Lang.queryJS(aviso.tipo === 'mantenimiento' ? 'landing.sc2.maintenance' : 'landing.sc2.notice')
        scElem('sc2EventTitle').textContent = String(aviso.titulo || '')
        card.title = aviso.texto
        scElem('sc2EventWhen').textContent = aviso.texto
        scElem('sc2EventCount').textContent = ''
        scElem('sc2EventCalendar').hidden = true
        card.hidden = false
        return
    }
    const lista = scEventosValidos()
    const ev = lista && lista[0]
    if(ev == null){
        card.hidden = true
        return
    }
    const ahora = scAhora()
    const enCurso = ev.inicio <= ahora
    card.classList.toggle('sc2EventLive', enCurso)
    scElem('sc2EventKicker').textContent = Lang.queryJS(enCurso ? 'landing.sc2.liveEvent' : 'landing.sc2.nextEvent')
    scElem('sc2EventTitle').textContent = ev.nombre
    const where = String(ev.region || '')
    const when = Lang.queryJS(enCurso ? 'landing.sc2.eventLeft' : 'landing.sc2.eventIn',
        { t: scCuentaAtras((enCurso ? ev.fin : ev.inicio) - ahora) })
    scElem('sc2EventWhen').textContent = [where, when].filter(Boolean).join(' · ')
    scElem('sc2EventCount').textContent = scNombreDia(ev.inicio)
    card.title = [ev.nombre, scNombreDia(ev.inicio), where, when].filter(Boolean).join(' · ')
    scElem('sc2EventCalendar').setAttribute('aria-description', card.title)
    scElem('sc2EventCalendar').hidden = false
    card.hidden = false
}

/* ---- Calendar view ------------------------------------------------------- */

function scClave(y, m, d){
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

function scPorDia(lista){
    const mapa = new Map()
    for(const e of lista || []){
        // Every day (player's zone) the event touches: an event over midnight shows on both.
        const ultimo = scPartes(Math.max(e.inicio, e.fin - 1)).clave
        let p = scPartes(e.inicio)
        for(let i = 0; i < 31; i++){
            if(!mapa.has(p.clave)){
                mapa.set(p.clave, [])
            }
            mapa.get(p.clave).push(e)
            if(p.clave === ultimo){
                break
            }
            const sig = new Date(Date.UTC(p.y, p.m - 1, p.d + 1))
            p = { y: sig.getUTCFullYear(), m: sig.getUTCMonth() + 1, d: sig.getUTCDate(),
                clave: scClave(sig.getUTCFullYear(), sig.getUTCMonth() + 1, sig.getUTCDate()) }
        }
    }
    return mapa
}

/** Finished events from historial.json, newest first. null = never read. */
function scEventosPasados(){
    if(scHistorial == null){
        return null
    }
    const ahora = scAhora()
    return scHistorial.filter(e => e && typeof e.nombre === 'string' && Number.isFinite(e.inicio) && Number.isFinite(e.fin) && e.fin <= ahora)
        .sort((a, b) => b.fin - a.fin)
        .map(e => ({ ...e, pasado: true }))
}

/** Past and upcoming together, for the month grid. */
function scEventosCalendario(proximos = scEventosValidos(), pasados = scEventosPasados()){
    const ids = new Set((proximos || []).map(e => String(e.id)))
    return (pasados || []).filter(e => !ids.has(String(e.id))).reverse().concat(proximos || [])
}

/** Texts written by staff can carry Minecraft colour codes. */
function scSinColores(s){
    return String(s || '').replace(/[&§][0-9a-fk-or]/gi, '').trim()
}

function scTarjetaEvento(e, conFecha){
    const ahora = scAhora()
    const art = document.createElement('div')
    art.className = 'sc2CalEvento' + (e.pasado ? ' sc2CalEventoPasado' : e.inicio <= ahora ? ' sc2EventLive' : '')
    const linea = (clase, texto) => {
        const s = document.createElement('span')
        s.className = clase
        s.textContent = texto
        art.append(s)
    }
    linea('sc2CalEventoNombre', scSinColores(e.nombre))
    // cuánto falta y cuánto dura, nunca la hora (los jugadores están en muchas zonas horarias)
    if(e.pasado){
        const partes = [Lang.queryJS('landing.sc2.calTerminado')]
        if(conFecha){
            partes.push(scNombreDia(e.inicio))
        }
        if(e.region){
            partes.push(String(e.region))
        }
        if(e.torneo){
            partes.push(Lang.queryJS('landing.sc2.calTorneo'))
        }
        if(e.participantes === 1){
            partes.push(Lang.queryJS('landing.sc2.calParticipanteUno'))
        } else if(e.participantes > 1){
            partes.push(Lang.queryJS('landing.sc2.calParticipantes', { n: Number(e.participantes) }))
        }
        linea('sc2CalEventoHora', partes.join(' · '))
        const podio = (Array.isArray(e.podio) ? e.podio : []).filter(p => p && typeof p.nombre === 'string')
        if(podio.length === 1 && podio[0].puesto === 1){
            linea('sc2CalEventoPodio', Lang.queryJS('landing.sc2.calGanador', { n: podio[0].nombre }))
        } else if(podio.length > 0){
            linea('sc2CalEventoPodio', podio.map(p => Lang.queryJS('landing.sc2.calPuesto', { p: Number(p.puesto), n: p.nombre })).join('  ·  '))
        }
    } else {
        linea('sc2CalEventoHora', e.inicio <= ahora
            ? Lang.queryJS('landing.sc2.calEnCurso', { t: scCuentaAtras(e.fin - ahora), region: String(e.region || '') })
            : Lang.queryJS('landing.sc2.calEmpieza', { t: scCuentaAtras(e.inicio - ahora), d: scDuracion(e.fin - e.inicio),
                region: String(e.region || '') }))
    }
    let desc = typeof e.descripcion === 'string' ? scSinColores(e.descripcion) : ''
    // SCTorneos' fixed text invites to sign up: pointless once it is over.
    if(e.pasado && desc.startsWith('Torneo: apúntate')){
        desc = ''
    }
    if(desc){
        linea('sc2CalEventoDesc', desc)
    }
    if(!e.pasado){
        const favorite = document.createElement('button')
        favorite.type = 'button'
        favorite.className = 'scFavorite'
        const key = JSON.stringify([e.id ?? e.nombre, e.inicio, e.region])
        favorite.dataset.eventKey = key
        const read = () => {
            try {
                const saved = JSON.parse(localStorage.getItem('scEventStars') || '[]')
                return Array.isArray(saved) ? saved.filter(row => row && row.end > scAhora()) : []
            } catch {
                return []
            }
        }
        const update = active => {
            favorite.setAttribute('aria-pressed', String(active))
            favorite.textContent = active ? '★ ' + Lang.queryJS('landing.sc2.isFavorite') : '☆ ' + Lang.queryJS('landing.sc2.addFavorite')
        }
        update(read().some(row => row.key === key))
        favorite.addEventListener('click', () => {
            const saved = read().filter(row => row.key !== key)
            const active = favorite.getAttribute('aria-pressed') !== 'true'
            if(active) saved.push({ key, end: e.fin })
            localStorage.setItem('scEventStars', JSON.stringify(saved.slice(-200)))
            update(active)
        })
        art.append(favorite)
    }
    return art
}

function scPintarCalendario(){
    if(!scEventosAbierto){
        return
    }
    const anteriores = scCalVista === 'anteriores'
    scElem('sc2EventosFrame').classList.toggle('sc2VerAnteriores', anteriores)
    scElem('sc2CalTabMes').setAttribute('aria-selected', String(!anteriores))
    scElem('sc2CalTabAnteriores').setAttribute('aria-selected', String(anteriores))

    const proximos = scEventosValidos()
    const pasados = scEventosPasados()
    const porDia = scPorDia(scEventosCalendario(proximos, pasados))
    const hoy = scPartes(scAhora())
    // Until the player picks a day or a month, follow the data: today if it has something, else the next event.
    if(!scCalElegido || scCalMes == null){
        const siguiente = porDia.has(hoy.clave) || !proximos || !proximos[0] ? hoy : scPartes(proximos[0].inicio)
        scCalMes = { y: siguiente.y, m: siguiente.m }
        scCalDia = siguiente.clave
    }
    const { y, m } = scCalMes
    scElem('sc2CalMes').textContent = anteriores ? Lang.queryJS('landing.sc2.calAnterioresTitulo')
        : scMayus(new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' })
            .format(new Date(Date.UTC(y, m - 1, 15))))

    const caja = scElem('sc2CalLista')
    const msg = clave => {
        const p = document.createElement('p')
        p.className = 'sc2CalMsg'
        p.textContent = Lang.queryJS(clave)
        caja.append(p)
    }

    if(anteriores){
        scElem('sc2CalDiaTitulo').textContent = ''
        // Repainted every few seconds: only rebuild when the list changes, so the scroll stays where the player left it.
        const firma = pasados == null ? `?${scHistorialError}` : `${pasados.length}:${scHistorialVersion}:${hoy.clave}`
        if(caja.dataset.firma === firma){
            return
        }
        caja.replaceChildren()
        caja.dataset.firma = firma
        if(pasados == null){
            msg(scHistorialError ? 'landing.sc2.calHistError' : 'landing.sc2.calLoading')
        } else if(pasados.length === 0){
            msg('landing.sc2.calSinHistorial')
        } else {
            caja.append(...pasados.map(e => scTarjetaEvento(e, true)))
        }
        return
    }

    scRenderMonth(y, m, hoy.clave, porDia)

    // Selected day's list (or the general state).
    const scroll = scElem('sc2CalDia').scrollTop
    const restore = caja.contains(document.activeElement) ? document.activeElement.dataset.eventKey : null
    caja.replaceChildren()
    delete caja.dataset.firma
    const delDia = porDia.get(scCalDia) || []
    const [cy, cm, cd] = (scCalDia || hoy.clave).split('-').map(Number)
    scElem('sc2CalDiaTitulo').textContent = scMayus(new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
        .format(new Date(Date.UTC(cy, cm - 1, cd, 12))))
    if(delDia.length > 0){
        caja.append(...delDia.map(e => scTarjetaEvento(e, false)))
    }
    // An unread list is never shown as an empty one.
    if((proximos == null || !scStaffLeido()) && scCalDia >= hoy.clave){
        msg(scEstadoError || scEventosError ? 'landing.sc2.calError' : 'landing.sc2.calLoading')
    } else if(delDia.length === 0 && pasados == null && scCalDia < hoy.clave){
        msg(scHistorialError ? 'landing.sc2.calHistError' : 'landing.sc2.calLoading')
    } else if(delDia.length === 0){
        msg(scCalDia >= hoy.clave && proximos.length === 0 ? 'landing.sc2.calNone' : 'landing.sc2.calEmptyDay')
    }
    if(restore){
        const target = Array.from(caja.querySelectorAll('.scFavorite')).find(button => button.dataset.eventKey === restore)
        target?.focus({ preventScroll: true })
    }
    scElem('sc2CalDia').scrollTop = scroll
}

// Keep the 28–31 date controls mounted while countdowns or the chosen day change.
// This avoids dropping keyboard focus on every refresh.
function scRenderMonth(y, m, today, byDay){
    const grid = scElem('sc2CalGrid')
    const month = y + '-' + m
    if(grid.dataset.month !== month){
        const nodes = []
        for(const name of ['L', 'M', 'X', 'J', 'V', 'S', 'D']){
            const day = document.createElement('span')
            day.className = 'sc2CalSemana'
            day.textContent = name
            nodes.push(day)
        }
        const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7
        const days = new Date(Date.UTC(y, m, 0)).getUTCDate()
        grid.style.setProperty('--weeks', Math.ceil((offset + days) / 7))
        for(let i = 0; i < offset; i++) nodes.push(document.createElement('span'))
        for(let d = 1; d <= days; d++){
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'sc2CalDiaBtn'
            button.dataset.date = scClave(y, m, d)
            button.textContent = String(d)
            nodes.push(button)
        }
        grid.replaceChildren(...nodes)
        grid.dataset.month = month
    }
    for(const button of grid.querySelectorAll('button')){
        const key = button.dataset.date
        const events = byDay.get(key)
        const selected = key === scCalDia
        button.classList.toggle('sc2CalConEvento', !!events)
        button.classList.toggle('sc2CalSoloPasados', !!events && events.every(e => e.pasado))
        button.classList.toggle('sc2CalHoy', key === today)
        if(events) button.setAttribute('aria-label', button.textContent + ' · ' + Lang.queryJS('landing.sc2.calendarCount', { n: events.length }))
        else button.removeAttribute('aria-label')
        if(key === today) button.setAttribute('aria-current', 'date')
        else button.removeAttribute('aria-current')
        if(selected) button.setAttribute('aria-selected', 'true')
        else button.removeAttribute('aria-selected')
        button.tabIndex = selected ? 0 : -1
    }
}

scElem('sc2CalGrid').addEventListener('click', event => {
    const key = event.target.dataset.date
    if(!key) return
    scCalDia = key
    scCalElegido = true
    scPintarCalendario()
    scElem('sc2CalDia').scrollTop = 0
})
scElem('sc2CalGrid').addEventListener('keydown', event => {
    const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key]
    if(!offset || !event.target.dataset.date || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    const [year, month, day] = event.target.dataset.date.split('-').map(Number)
    const next = new Date(Date.UTC(year, month - 1, day + offset))
    scCalMes = { y: next.getUTCFullYear(), m: next.getUTCMonth() + 1 }
    scCalDia = scClave(scCalMes.y, scCalMes.m, next.getUTCDate())
    scCalElegido = true
    scPintarCalendario()
    scElem('sc2CalDia').scrollTop = 0
    event.currentTarget.querySelector('button[aria-selected="true"]')?.focus()
})

function scAbrirEventos(){
    if(typeof newsActive !== 'undefined' && newsActive){
        document.getElementById('newsButton').click()
    }
    if(typeof scCerrarGaleria === 'function'){
        scCerrarGaleria()
    }
    scEventosAbierto = true
    scCalElegido = false
    scCalVista = 'mes'
    scElem('landingContainer').classList.add('sc2EventosOpen')
    scElem('sc2EventosView').setAttribute('aria-hidden', 'false')
    scMarcarPestana('sc2TabEventos')
    scPintarCalendario()
    // Ask again on opening: what was read a minute ago may already be old.
    scPedirHistorial()
    if(performance.now() - scUltimaPeticion > 10000){
        scPedirEstado()
    }
}

function scCerrarEventos(){
    if(!scEventosAbierto){
        return
    }
    scEventosAbierto = false
    scElem('landingContainer').classList.remove('sc2EventosOpen')
    scElem('sc2EventosView').setAttribute('aria-hidden', 'true')
    scMarcarPestana('sc2TabJugar')
}

function scCambiarVista(vista){
    scCalVista = vista
    delete scElem('sc2CalLista').dataset.firma
    scPintarCalendario()
    scElem('sc2CalDia').scrollTop = 0
}

scElem('sc2TabEventos').addEventListener('click', () => scAbrirEventos())
scElem('sc2EventCalendar').addEventListener('click', () => scAbrirEventos())
scElem('sc2CalTabMes').addEventListener('click', () => scCambiarVista('mes'))
scElem('sc2CalTabAnteriores').addEventListener('click', () => scCambiarVista('anteriores'))
function scCambiarMes(delta){
    if(scCalMes == null){
        return
    }
    const d = new Date(Date.UTC(scCalMes.y, scCalMes.m - 1 + delta, 1))
    scCalMes = { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 }
    scCalElegido = true
    const prefijo = `${scCalMes.y}-${String(scCalMes.m).padStart(2, '0')}-`
    const conEvento = [...scPorDia(scEventosCalendario()).keys()].filter(k => k.startsWith(prefijo)).sort()
    const hoy = scPartes(scAhora()).clave
    // Going back, the latest day with something; going forward, the first.
    scCalDia = (hoy.startsWith(prefijo) && conEvento.includes(hoy) ? hoy
        : prefijo < hoy.slice(0, 8) ? conEvento[conEvento.length - 1] : conEvento[0]) || prefijo + '01'
    scPintarCalendario()
}
scElem('scToday').addEventListener('click', () => {
    const today = scPartes(scAhora())
    scCalMes = { y: today.y, m: today.m }
    scCalDia = today.clave
    scCalElegido = true
    scPintarCalendario()
})
scElem('sc2CalPrev').addEventListener('click', () => scCambiarMes(-1))
scElem('sc2CalNext').addEventListener('click', () => scCambiarMes(1))

/* ---- Desktop reminders ----------------------------------------------------- */

function scYaAvisado(clave){
    try {
        const v = JSON.parse(localStorage.getItem('scAvisosEventos') || '{}')
        return v[clave] === true
    } catch(_e){
        return false
    }
}

function scMarcarAvisado(clave, si = true){
    try {
        const v = JSON.parse(localStorage.getItem('scAvisosEventos') || '{}')
        if(si){
            v[clave] = true
        } else {
            delete v[clave]
        }
        // Keep the store small: only the last 100 keys.
        const claves = Object.keys(v)
        for(const k of claves.slice(0, Math.max(0, claves.length - 100))){
            delete v[k]
        }
        localStorage.setItem('scAvisosEventos', JSON.stringify(v))
    } catch(_e){ /* no storage: at worst a reminder repeats */ }
}

function scAvisosEscritorio(){
    if(document.documentElement.hasAttribute('data-pause-reminders')){ return }
    const lista = scEventosValidos(true)
    // Playing: the server already announces it in the chat.
    if(lista == null || scJugando()){
        return
    }
    const ahora = scAhora()
    for(const e of lista){
        const falta = e.inicio - ahora
        let tipo = null
        if(falta <= SC_AVISO_ANTES && falta > 60000){
            tipo = 'antes'
        } else if(falta <= 60000 && falta > -5 * 60000){
            tipo = 'ya'
        }
        if(tipo == null){
            continue
        }
        // Keyed by start time too: a rescheduled event reminds again.
        const clave = `${e.id}:${e.inicio}:${tipo}`
        if(scYaAvisado(clave)){
            continue
        }
        const datos = { nombre: e.nombre, region: String(e.region || '') }
        try {
            const n = new Notification(
                Lang.queryJS(tipo === 'antes' ? 'landing.sc2.notifTitle' : 'landing.sc2.notifNowTitle', datos),
                { body: Lang.queryJS(tipo === 'antes' ? 'landing.sc2.notifBody' : 'landing.sc2.notifNowBody', datos), silent: false })
            n.onclick = () => ipcRenderer.send('sc-ventana-juego', 'mostrar')
            // Marked once created; an error from Windows unmarks it so it is retried.
            scMarcarAvisado(clave)
            n.onerror = () => {
                scMarcarAvisado(clave, false)
                loggerLanding.warn('Windows no mostró el aviso del evento')
            }
        } catch(err){
            loggerLanding.warn('No se pudo mostrar el aviso del evento', err)
        }
    }
}

/* ---- Fetch loop ------------------------------------------------------------ */

/** JSON from the downloads host, with an 8 s limit. Also measures the PC clock against the server's. */
async function scBajarJson(url){
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 8000)
    try {
        const res = await fetch(url + '?t=' + Date.now(), { signal: ctrl.signal, cache: 'no-store' })
        if(!res.ok){
            throw new Error('HTTP ' + res.status)
        }
        const hora = Date.parse(res.headers.get('date') || '')
        if(Number.isFinite(hora)){
            // The header has no milliseconds: under a minute of difference is noise, not a wrong clock.
            const desfase = hora - Date.now()
            scDesfase = Math.abs(desfase) > 60000 ? desfase : 0
        }
        return await res.json()
    } finally {
        clearTimeout(t)
    }
}

function scGuardar(clave, valor){
    try {
        localStorage.setItem(clave, JSON.stringify(valor))
    } catch(_e){ /* no storage: it is read again next time */ }
}

function scLeer(clave){
    try {
        return JSON.parse(localStorage.getItem(clave) || 'null')
    } catch(_e){
        return null
    }
}

async function scRefrescarEstado(){
    if(scPidiendo){
        return
    }
    scPidiendo = true
    try {
        const datos = await scBajarJson(SC_ESTADO_URL)
        if(datos == null || datos.version !== 1 || !Number.isFinite(datos.actualizado)){
            throw new Error('formato desconocido')
        }
        // A stopped cron would leave old numbers: treat as unknown.
        if(scAhora() - datos.actualizado > SC_ESTADO_CADUCA){
            throw new Error('estado caducado')
        }
        scEstado = datos
        scEstadoError = false
        scEventosError = !Array.isArray(datos.eventos)
        // The last events read stay: one failed request or query must not empty the calendar.
        scAgenda = { actualizado: datos.actualizado,
            eventos: Array.isArray(datos.eventos) ? datos.eventos : scAgenda && scAgenda.eventos,
            staffEn: Array.isArray(datos.eventos) ? datos.actualizado : scAgenda && scAgenda.staffEn,
            fijos: Array.isArray(datos.fijos) ? datos.fijos : [] }
        scGuardar('scAgendaEventos', scAgenda)
    } catch(err){
        loggerLanding.debug('Estado del servidor no disponible', err)
        // scEstado is kept: regions and notice expire by themselves after 5 minutes.
        scEstadoError = true
    } finally {
        scPidiendo = false
    }
    scPintarTodo()
    scAvisosEscritorio()
    if(scEventosAbierto){
        scPedirHistorial()
    }
}

/** historial.json is only read while the Events tab is open, at most every two minutes (retry after 10 s). */
async function scPedirHistorial(){
    if(scPidiendoHistorial || performance.now() - scUltimoHistorial < (scHistorialError ? 10000 : 120000)){
        return
    }
    scPidiendoHistorial = true
    scUltimoHistorial = performance.now()
    try {
        const datos = await scBajarJson(SC_HISTORIAL_URL)
        if(datos == null || datos.version !== 1 || !Array.isArray(datos.eventos)){
            throw new Error('formato desconocido')
        }
        scHistorial = datos.eventos
        scHistorialVersion = Number(datos.actualizado) || 0
        scHistorialError = false
        scGuardar('scHistorialEventos', { version: scHistorialVersion, eventos: scHistorial })
    } catch(err){
        loggerLanding.debug('Historial de eventos no disponible', err)
        scHistorialError = true
    } finally {
        scPidiendoHistorial = false
    }
    scPintarCalendario()
}

function scPintarTodo(){
    try {
        scPintarRegiones()
        scPintarTarjeta()
        scPintarCalendario()
    } catch(err){
        loggerLanding.warn('No se pudo pintar el estado del servidor', err)
    }
}

/*
 * Cuándo se pide estado.json (Felix 27-11: «los jugadores online no se actualizan»).
 * - El servidor lo reescribe en el segundo :01 de cada minuto. Pedirlo cada 60 s desde que se abrió el launcher
 *   dejaba los números hasta 2 min por detrás; ahora se pide unos segundos después de cada escritura.
 * - Con el juego abierto no se pedía nunca, y es justo cuando el jugador abre el launcher para mirar quién hay.
 *   Ahora se pide si la ventana tiene el foco (son ~2 KB: no compite con el juego), y al volver a ella.
 */
const SC_ESTADO_TRAS_ESCRITURA = 6000
let scUltimaPeticion = -Infinity

function scPedirEstado(){
    scUltimaPeticion = performance.now()
    return scRefrescarEstado()
}

/** Ms hasta unos segundos después de la próxima escritura del servidor (entre 10 y 60 s, por si el reloj del PC va mal). */
function scEsperaHastaEstado(){
    // After a failure, try again soon instead of waiting a whole minute.
    if(scEstadoError){
        return 15000
    }
    const base = scEstado != null && Number.isFinite(scEstado.actualizado) ? scEstado.actualizado : null
    if(base == null){
        return 60000
    }
    const falta = (60000 - ((scAhora() - base - SC_ESTADO_TRAS_ESCRITURA) % 60000 + 60000) % 60000)
    return Math.min(60000, Math.max(10000, falta))
}

function scProgramarEstado(){
    setTimeout(async () => {
        try {
            if(!scJugando() || document.hasFocus()){
                await scPedirEstado()
            }
        } finally {
            scProgramarEstado()
        }
    }, scEsperaHastaEstado())
}

window.addEventListener('focus', () => {
    scLocalClock = null
    scShortMonth = null
    if(performance.now() - scUltimaPeticion > 15000){
        scPedirEstado()
    }
})

scPedirEstado().finally(scProgramarEstado)
// The countdown moves between fetches (and a stale state hides itself).
setInterval(() => {
    if(scJugando()){
        return
    }
    scPintarTodo()
    scAvisosEscritorio()
}, 30000)
