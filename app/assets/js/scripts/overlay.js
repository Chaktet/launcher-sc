/**
 * Script for overlay.ejs
 */

/* Overlay Wrapper Functions */

/**
 * Check to see if the overlay is visible.
 * 
 * @returns {boolean} Whether or not the overlay is visible.
 */
function isOverlayVisible(){
    return document.getElementById('main').hasAttribute('overlay')
}

let overlayHandlerContent
let overlayDismissable
let overlayTrigger
let overlayHeldKey

// An asynchronous alert can interrupt either editor. Derive input ownership
// from the panels that are still open; closing order must not matter.
function scSyncDialogLayers(){
    const main = document.getElementById('main')
    const skin = document.getElementById('scSkin')
    const viewer = document.getElementById('scNoticiaVisor')
    const alertOpen = isOverlayVisible()
    const skinOpen = !!skin && !document.getElementById('scSkinPanel').hidden
    const viewerOpen = !!viewer && !viewer.hidden
    const blocked = alertOpen || skinOpen || viewerOpen
    main.inert = blocked
    const notice = document.getElementById('scAvisoUpd')
    if(notice) notice.inert = blocked
    if(skin) skin.inert = alertOpen
    if(viewer) viewer.inert = alertOpen || skinOpen
    document.getElementById('overlayContainer').inert = !alertOpen
}

function scRestoreDialogFocus(trigger){
    scSyncDialogLayers()
    if(trigger?.isConnected && !trigger.closest('[inert], [hidden]') && trigger.getClientRects().length){
        trigger.focus({ preventScroll: true })
    }
    const active = document.activeElement
    if(active && active !== document.body && !active.closest('[inert], [hidden]')) return
    const fallback = (overlayHandlerContent && document.getElementById(overlayHandlerContent)) || document.querySelector(
        '#scSkin:not([inert]) #scSkinPanel:not([hidden]) button:enabled, ' +
        '#scNoticiaVisor:not([inert], [hidden]) #scNoticiaCerrar')
    const action = getCurrentView() === VIEWS.settings ? 'settingsNavDone' : 'launch_button'
    ;(fallback || document.getElementById(action))?.focus({ preventScroll: true })
}

// A held key must not activate the next dialog or the restored trigger.
document.addEventListener('keyup', e => {
    if(e.key === overlayHeldKey) overlayHeldKey = null
}, true)
document.addEventListener('keydown', e => {
    if(!overlayHandlerContent && !overlayHeldKey) return
    if(e.isComposing || e.defaultPrevented || document.querySelector('dialog:modal')) return
    if(e.repeat && e.key === overlayHeldKey){
        e.preventDefault()
        e.stopImmediatePropagation()
        return
    }
    if(!overlayHandlerContent || !['Tab', 'Escape', 'Enter', ' '].includes(e.key)) return
    const panel = document.getElementById(overlayHandlerContent)
    const target = e.target
    e.stopImmediatePropagation()
    if(e.key === 'Tab'){
        const controls = Array.from(panel.querySelectorAll('button:enabled, a[href], [tabindex="0"]'))
            .filter(node => node.tabIndex >= 0 && node.getClientRects().length)
        const first = controls[0]
        const last = controls[controls.length - 1]
        if(!controls.includes(target) || target === (e.shiftKey ? first : last)){
            e.preventDefault()
            const next = e.shiftKey ? last : first
            if(next) next.focus()
        }
        return
    }

    overlayHeldKey = e.key
    // A premium-name warning deliberately reserves its secondary option for a mouse click.
    if(e.repeat || !panel.getClientRects().length || $(panel).is(':animated') ||
        (e.key !== 'Escape' && !overlayDismissable && target.closest?.('.overlayKeybindEsc'))){
        e.preventDefault()
        return
    }
    // Leave buttons, links and the scrollable description to their native keyboard handling.
    if(e.key !== 'Escape' && target !== panel){
        if(!panel.contains(target)) e.preventDefault()
        return
    }
    e.preventDefault()
    if(e.key === ' ') return
    const selector = e.key === 'Escape' && overlayDismissable ? '.overlayKeybindEsc' : '.overlayKeybindEnter'
    panel.querySelector(selector)?.click()
}, true)

function bindOverlayKeys(state, content, dismissable){
    overlayHandlerContent = state ? content : null
    overlayDismissable = dismissable
    if(!state) return
    requestAnimationFrame(() => {
        if(overlayHandlerContent !== content) return
        const panel = document.getElementById(content)
        if(content === 'overlayContent'){
            const desc = document.getElementById('overlayDesc')
            desc.scrollTop = 0
            desc.tabIndex = desc.scrollHeight > desc.clientHeight ? 0 : -1
        }
        const selected = panel.querySelector('button[selected]')
        if(selected) selected.focus()
        else panel.focus({ preventScroll: true })
    })
}

/**
 * Toggle the visibility of the overlay.
 * 
 * @param {boolean} toggleState True to display, false to hide.
 * @param {boolean} dismissable Optional. True to show the dismiss option, otherwise false.
 * @param {string} content Optional. The content div to be shown.
 */
// El fundido de jQuery repintaba toda la ventana en cada tick (lag al abrir el
// selector); ahora la visibilidad se anima con una transición CSS compuesta en GPU.
let overlayHideTimeout = null

function toggleOverlay(toggleState, dismissable = false, content = 'overlayContent'){
    if(toggleState == null){
        toggleState = !document.getElementById('main').hasAttribute('overlay')
    }
    if(typeof dismissable === 'string'){
        content = dismissable
        dismissable = false
    }
    const main = document.getElementById('main')
    bindOverlayKeys(toggleState, content, dismissable)
    const overlayContainer = document.getElementById('overlayContainer')
    if(toggleState){
        if(overlayHideTimeout != null){
            clearTimeout(overlayHideTimeout)
            overlayHideTimeout = null
        }
        if(!isOverlayVisible()){
            overlayTrigger = document.activeElement
        }
        main.setAttribute('overlay', true)
        scSyncDialogLayers()
        $('#' + content).parent().children().hide()
        $('#' + content).show()
        if(dismissable){
            $('#overlayDismiss').show()
        } else {
            $('#overlayDismiss').hide()
        }
        if(getCurrentView() === VIEWS.settings){
            document.getElementById('settingsContainer').style.backgroundColor = 'transparent'
        }
        overlayContainer.style.display = 'flex'
        // Doble rAF: garantiza que el display ya está aplicado antes de iniciar la transición.
        requestAnimationFrame(() => requestAnimationFrame(() => {
            if(isOverlayVisible()) overlayContainer.setAttribute('visible', '')
        }))
    } else {
        if(isOverlayVisible()){
            main.removeAttribute('overlay')
            scRestoreDialogFocus(overlayTrigger)
            overlayTrigger = null
        }
        if(getCurrentView() === VIEWS.settings){
            document.getElementById('settingsContainer').style.backgroundColor = 'rgba(0, 0, 0, 0.50)'
        }
        overlayContainer.removeAttribute('visible')
        overlayHideTimeout = setTimeout(() => {
            overlayHideTimeout = null
            overlayContainer.style.display = 'none'
            $('#' + content).parent().children().hide()
            $('#' + content).show()
            if(dismissable){
                $('#overlayDismiss').show()
            } else {
                $('#overlayDismiss').hide()
            }
        }, 200)
    }
}

/**
 * Set the content of the overlay.
 * 
 * @param {string} title Overlay title text.
 * @param {string} description Overlay description text.
 * @param {string} acknowledge Acknowledge button text.
 * @param {string} dismiss Dismiss button text.
 */
function setOverlayContent(title, description, acknowledge, dismiss = Lang.queryJS('overlay.dismiss')){
    document.getElementById('overlayTitle').innerHTML = title
    document.getElementById('overlayDesc').innerHTML = description
    document.getElementById('overlayAcknowledge').innerHTML = acknowledge
    document.getElementById('overlayDismiss').innerHTML = dismiss
    // Cada aviso nuevo empieza como informativo: si no, heredaría el rojo del error anterior.
    scTipoAviso('info')
}

/**
 * Tipo visual del aviso genérico (rediseño v5): icono y color de la cabecera.
 * Se llama después de setOverlayContent(); el tipo nunca se deduce del texto traducido.
 *
 * @param {'info'|'atencion'|'error'} tipo
 */
function scTipoAviso(tipo){
    document.getElementById('overlayContent').setAttribute('tipo', tipo)
}

/**
 * Set the onclick handler of the overlay acknowledge button.
 * If the handler is null, a default handler will be added.
 * 
 * @param {function} handler 
 */
function setOverlayHandler(handler){
    if(handler == null){
        document.getElementById('overlayAcknowledge').onclick = () => {
            toggleOverlay(false)
        }
    } else {
        document.getElementById('overlayAcknowledge').onclick = handler
    }
}

/**
 * Set the onclick handler of the overlay dismiss button.
 * If the handler is null, a default handler will be added.
 * 
 * @param {function} handler 
 */
function setDismissHandler(handler){
    if(handler == null){
        document.getElementById('overlayDismiss').onclick = () => {
            toggleOverlay(false)
        }
    } else {
        document.getElementById('overlayDismiss').onclick = handler
    }
}

/* Account Select View */

document.getElementById('accountSelectConfirm').addEventListener('click', async () => {
    const listings = document.getElementsByClassName('accountListing')
    for(let i=0; i<listings.length; i++){
        if(listings[i].hasAttribute('selected')){
            const authAcc = ConfigManager.setSelectedAccount(listings[i].getAttribute('uuid'))
            ConfigManager.save()
            updateSelectedAccount(authAcc)
            if(getCurrentView() === VIEWS.settings) {
                await prepareSettings()
            }
            toggleOverlay(false)
            validateSelectedAccount()
            return
        }
    }
    // None are selected? Not possible right? Meh, handle it.
    if(listings.length > 0){
        const authAcc = ConfigManager.setSelectedAccount(listings[0].getAttribute('uuid'))
        ConfigManager.save()
        updateSelectedAccount(authAcc)
        if(getCurrentView() === VIEWS.settings) {
            await prepareSettings()
        }
        toggleOverlay(false)
        validateSelectedAccount()
    }
})

document.getElementById('accountSelectCancel').addEventListener('click', () => {
    $('#accountSelectContent').fadeOut(250, () => {
        if(overlayHandlerContent !== 'accountSelectContent') return
        bindOverlayKeys(true, 'overlayContent', true)
        $('#overlayContent').fadeIn(250)
    })
})

function setAccountListingHandlers(){
    const listings = Array.from(document.getElementsByClassName('accountListing'))
    listings.map((val) => {
        val.setAttribute('aria-pressed', String(val.hasAttribute('selected')))
        val.onclick = () => {
            if(val.hasAttribute('selected')){
                return
            }
            const cListings = document.getElementsByClassName('accountListing')
            for(let i=0; i<cListings.length; i++){
                if(cListings[i].hasAttribute('selected')){
                    cListings[i].removeAttribute('selected')
                    cListings[i].setAttribute('aria-pressed', 'false')
                }
            }
            val.setAttribute('selected', '')
            val.setAttribute('aria-pressed', 'true')
        }
    })
}

function populateAccountListings(){
    const accountsObj = ConfigManager.getAuthAccounts()
    const accounts = Array.from(Object.keys(accountsObj), v=>accountsObj[v])
    let htmlString = ''
    for(let i=0; i<accounts.length; i++){
        htmlString += `<button class="accountListing" uuid="${sc$escapeHtml(String(accounts[i].uuid))}" ${i===0 ? 'selected' : ''}>
            <span class="accountAvatar"><img hidden src="https://minotar.net/helm/${encodeURIComponent(String(accounts[i].uuid).replace(/-/g, ''))}/40.png" alt=""></span>
            <div class="accountListingName">${sc$escapeHtml(String(accounts[i].displayName))}</div>
        </button>`
    }
    const list = document.getElementById('accountSelectListScrollable')
    list.innerHTML = htmlString
    for(const avatar of list.querySelectorAll('img')){
        avatar.onload = () => { avatar.hidden = false }
        if(avatar.complete && avatar.naturalWidth) avatar.hidden = false
    }

}

function prepareAccountSelectionList(){
    populateAccountListings()
    setAccountListingHandlers()
}
