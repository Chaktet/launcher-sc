/**
 * Enganches finales de la portada: pista del perfil, pestañas, reparar y ZIP de soporte. Va la última.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
// Pista de perfiles PRO/LITE: abre el mismo selector de servidor.
const profileHint = document.getElementById('profile_hint')
if(profileHint != null){
    // Memoria que usará el juego y, si el PC pide el otro perfil, la recomendación.
    const refreshProfileHint = () => {
        const sel = ConfigManager.getSelectedServer() || ''
        const nivel = ScRendimiento.nivelDePerfil(sel)
        let texto = Lang.queryJS({ pro: 'landing.sc2.profilePro', lite: 'landing.sc2.profileLite', superlite: 'landing.sc2.profileSuperLite' }[nivel])
        try {
            // Already loaded by the time the profile is shown (DistroAPI caches it).
            const serv = DistroAPI.distribution?.getServerById(sel)
            const ram = serv?.rawServer?.javaOptions?.ram
            if(ConfigManager.getRamAuto(sel)){
                texto = Lang.queryJS('landing.sc2.ramAuto', { gb: ScRendimiento.formatoGb(ScRendimiento.ramAutomatica(ram)) })
            } else {
                const max = String(ConfigManager.getMaxRAM(sel) || '')
                const gb = max.endsWith('M') ? Number(max.slice(0, -1)) / 1024 : Number.parseFloat(max)
                if(gb > 0){
                    texto = Lang.queryJS('landing.sc2.ramManual', { gb: ScRendimiento.formatoGb(gb) })
                }
            }
            // Only suggest a profile that exists in the distribution.
            const recId = ScRendimiento.perfilDisponible(DistroAPI.distribution?.servers || [])
            const rec = ScRendimiento.nivelDePerfil(recId)
            if(recId != null && rec !== nivel){
                texto += ' · ' + Lang.queryJS({ pro: 'landing.sc2.suggestPro', lite: 'landing.sc2.suggestLite', superlite: 'landing.sc2.suggestSuperLite' }[rec])
            }
        } catch(e){
            // Sin configuración de Java aún (primer arranque): se queda el texto del perfil.
        }
        profileHint.textContent = texto
    }
    window.scRefrescarPistaPerfil = refreshProfileHint
    refreshProfileHint()
    // Reengancha cuando cambie la seleccion (el texto del boton selector cambia al elegir).
    const selObserver = new MutationObserver(refreshProfileHint)
    selObserver.observe(document.getElementById('server_selection_button'), { childList: true, subtree: true })
}

// Toda la pildora de cuenta abre la gestion de cuentas.
const userContentChip = document.getElementById('user_content')
if(userContentChip != null){
    userContentChip.style.cursor = 'pointer'
    userContentChip.addEventListener('click', async e => {
        if(e.target && e.target.id === 'avatarOverlay'){ return }
        await prepareSettings()
        switchView(getCurrentView(), VIEWS.settings, 500, 500, () => {
            settingsNavItemListener(document.getElementById('settingsNavAccount'), false)
        })
    })
    userContentChip.addEventListener('keydown', e => {
        if(e.key === 'Enter' || e.key === ' '){
            e.preventDefault()
            userContentChip.click()
        }
    })
}

// "Jugar" closes the news view; the news card opens it.
document.getElementById('sc2TabJugar').addEventListener('click', () => {
    if(newsActive){
        document.getElementById('newsButton').click()
    }
    if(typeof scCerrarVistasExtra === 'function'){
        scCerrarVistasExtra()
    }
    scMarcarPestana('sc2TabJugar')
})
document.getElementById('sc2NewsCard').addEventListener('click', () => {
    if(!newsActive){
        document.getElementById('newsButton').click()
    }
    // 1.16.1 · a featured news item on the card opens on that very article
    const card = document.getElementById('sc2NewsCard')
    const i = Number(card.dataset.articulo)
    if(card.dataset.abre === 'noticias' && card.dataset.articulo !== '' && newsArr != null && newsArr[i] != null){
        displayArticle(newsArr[i], i + 1)
    }
})

/* ---- Reparar archivos y ZIP de soporte (1.10.0) ---------------------------- */

const ScSoporte = require('./assets/js/scsoporte')

let scComprobandoReparar = false
document.getElementById('sc2Repair').addEventListener('click', async e => {
    e.currentTarget.blur()
    if(scComprobandoReparar || scComprobandoJugar){
        return
    }
    if(scOcupado()){
        setOverlayContent(Lang.queryJS('landing.sc2.repair'), Lang.queryJS('landing.sc2.busy'), Lang.queryJS('landing.sc2.zipClose'))
        setOverlayHandler(() => toggleOverlay(false))
        toggleOverlay(true)
        return
    }
    // A game from another launcher session would keep files locked and rewrite them.
    scComprobandoReparar = true
    try {
        if(await scAvisarJuegoPrevioAbierto()){
            return
        }
    } finally {
        scComprobandoReparar = false
    }
    loggerLanding.info('Reparar archivos: comprobación completa pedida por el jugador.')
    scModoReparacion = true
    scInvalidarCacheValidacion('reparar archivos')
    setLaunchDetails(Lang.queryJS('landing.sc2.repairChecking'))
    toggleLaunchArea(true)
    setLaunchPercentage(0)
    dlAsync(false)
})

document.getElementById('sc2Zip').addEventListener('click', async e => {
    const boton = e.currentTarget
    boton.blur()
    boton.disabled = true
    try {
        const nodePath = require('path')
        const sel = ConfigManager.getSelectedServer() || ''
        let extra = []
        try {
            extra = [
                `RAM auto:  ${ConfigManager.getRamAuto(sel) ? 'si' : 'no'}`,
                `Calidad:   ${ConfigManager.getCalidad(sel) || '(sin elegir)'}${ConfigManager.getCalidadPendiente(sel) ? ' (pendiente: ' + ConfigManager.getCalidadPendiente(sel) + ')' : ''}`,
                `Ocultar al jugar: ${ConfigManager.getMinimizarAlJugar() ? 'si' : 'no'}`,
                `Pantalla completa: ${ConfigManager.getFullscreen() ? 'si' : 'no'}`
            ]
        } catch(_e){ /* configuración incompleta */ }
        const resumen = scInformeDiagnostico('SOPORTE', 'ZIP de soporte generado por el jugador (no es un error).')
            .replace('--- ERROR ---', extra.join('\n') + '\n\n--- NOTA ---')
        const { ruta, ficheros } = ScSoporte.crearZipSoporte({
            instancia: nodePath.join(ConfigManager.getInstanceDirectory(), sel),
            carpetaLogs: require('./assets/js/registro').rutaCarpeta,
            carpetaInformes: nodePath.join(ConfigManager.getDataDirectory(), 'informes'),
            resumen,
            destino: remote.app.getPath('downloads')
        })
        loggerLanding.info(`ZIP de soporte: ${ruta} (${ficheros.length} ficheros)`)
        setOverlayContent(
            Lang.queryJS('landing.sc2.zipTitle'),
            Lang.queryJS('landing.sc2.zipDesc', { nombre: sc$escapeHtml(nodePath.basename(ruta)) }),
            Lang.queryJS('landing.sc2.zipOpen'),
            Lang.queryJS('landing.sc2.zipClose')
        )
        setOverlayHandler(() => {
            shell.showItemInFolder(ruta)
            toggleOverlay(false)
        })
        setDismissHandler(() => toggleOverlay(false))
        toggleOverlay(true, true)
    } catch(err) {
        loggerLanding.error('No se pudo crear el ZIP de soporte', err)
        setOverlayContent(Lang.queryJS('landing.sc2.zip'), Lang.queryJS('landing.sc2.zipError'), Lang.queryJS('landing.sc2.zipClose'))
        setOverlayHandler(() => toggleOverlay(false))
        toggleOverlay(true)
    } finally {
        boton.disabled = false
    }
})
