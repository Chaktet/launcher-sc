// The artwork is optional. Its observer must never delay startup or poll the game.
document.addEventListener('DOMContentLoaded', () => {
    if(typeof window.scHarborMotion !== 'function') return
    const byId = id => document.getElementById(id)
    const scene = byId('scScenery')
    let setRunning
    try {
        setRunning = window.scHarborMotion(scene)
    } catch {
        return
    }
    let visible = false
    const nativeFocus = typeof ipcRenderer !== 'undefined'
    let foreground = document.hasFocus()
    let windowVisible = !document.hidden
    if(nativeFocus){
        ipcRenderer.on('sc-window-active', (_event, active, shown) => {
            foreground = active === true
            windowVisible = shown === true || foreground
            update()
        })
    }
    function update(){
        if(!setRunning) return
        try {
            const focused = nativeFocus ? foreground : document.hasFocus()
            const active = visible && (!nativeFocus || windowVisible) && !document.hidden &&
                document.body.dataset.scFondo === 'puerto-2026-12' &&
                !document.documentElement.matches('[data-sc-still],[data-sc-game-hidden],[data-pause-scene]') &&
                byId('loadingContainer').hidden && getCurrentView() === VIEWS.landing &&
                byId('sc2TabJugar').hasAttribute('aria-current') &&
                byId('launch_details').style.display === 'none' && proc == null &&
                !document.querySelector('#main[overlay],dialog[open],#scSkinPanel:not([hidden]),#scPuerta[visible]') &&
                !ConfigManager.getBatterySaver() &&
                // Live styles can replace the picture without changing the player's selection.
                getComputedStyle(scene).backgroundImage.includes('/puerto/puerto.webp')
            // Use the already selected pack and browser hints, never probe WebGL or read files.
            const server = active && ConfigManager.getSelectedServer()
            const full = focused && server && !/lite/i.test(server) && navigator.hardwareConcurrency >= 6 && navigator.deviceMemory >= 8
            scene.toggleAttribute('data-ambient', active && !focused)
            setRunning(active, !full)
        } catch {
            // A broken decoration must not affect launching, updates or account views.
            setRunning = null
            scene.querySelector('.scBreeze')?.remove()
        }
    }
    new IntersectionObserver(entries => {
        visible = entries[entries.length - 1].isIntersecting
        update()
    }).observe(scene)
    const changes = new MutationObserver(records => {
        if(records.some(({ target }) => target.matches(
            'html,body,head,#main,#loadingContainer,#sc2TabJugar,#scSkinPanel,#scPuerta,#server_selection_button,dialog'
        ))) update()
    })
    changes.observe(document.documentElement, {
        subtree: true, attributes: true,
        attributeFilter: ['data-sc-still', 'data-sc-game-hidden', 'data-pause-scene', 'data-sc-fondo', 'overlay', 'hidden', 'open', 'visible', 'aria-current']
    })
    changes.observe(document.head, { childList: true })
    changes.observe(byId('server_selection_button'), { attributes: true, attributeFilter: ['title'] })
    for(const event of ['focus', 'blur', 'sc-fondo-cambiado']) window.addEventListener(event, update)
    document.addEventListener('visibilitychange', update)
    document.addEventListener('sc-launch-area', update)
    byId('settingsBattery').addEventListener('change', update)
}, { once: true })

// Respect the old opt-out, the OS preference and the live pause.
;(() => {
    const root = document.documentElement
    const setting = document.getElementById('scMotionSetting')
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    function sync(){
        const paused = root.hasAttribute('data-pause-scene') || motion.matches
        const enabled = (localStorage.getItem('scMotion') ?? localStorage.getItem('winterMotion')) !== 'off'
        setting.disabled = paused
        setting.checked = enabled && !paused
        root.toggleAttribute('data-sc-still', !setting.checked || document.hidden || root.hasAttribute('data-sc-game-hidden'))
    }
    setting.addEventListener('change', () => {
        localStorage.setItem('scMotion', setting.checked ? 'on' : 'off')
        sync()
    })
    motion.addEventListener('change', sync)
    document.addEventListener('visibilitychange', sync)
    document.addEventListener('sc-game-visibility', sync)
    document.addEventListener('sc-layout', sync)
    sync()

    document.getElementById('scTools').addEventListener('click', () => {
        if(getCurrentView() !== VIEWS.settings || document.getElementById('settingsNavDone').disabled) return
        document.querySelector('#scAjustesNav [data-sc-ir="sc2TabJugar"]').click()
        const help = document.getElementById('scHelp')
        const observer = new IntersectionObserver(([entry]) => {
            if(entry.isIntersecting){
                observer.disconnect()
                clearTimeout(expiry)
                if(getCurrentView() === VIEWS.landing && !isOverlayVisible()){
                    help.focus()
                    help.click()
                }
            }
        })
        const expiry = setTimeout(() => observer.disconnect(), 5000)
        observer.observe(help)
    })

    // Reuse the verified landscape catalog. Screenshots stay on the player's PC.
    const album = document.getElementById('scAlbum')
    const apply = document.getElementById('scApply')
    const preview = album.querySelector('img')
    const status = album.querySelector('[role=status]')
    const choices = document.getElementById('scChoices')
    const backgrounds = require('./assets/js/scfondos')
    let request = 0
    let selection
    function choose(item){
        request++
        apply.disabled = false
        selection = item
        status.textContent = ''
        preview.alt = item.nombre
        preview.parentElement.classList.toggle('scPortPreview', item.id === backgrounds.INCLUIDO.id)
        preview.src = backgrounds.miniatura(item)
        for(const button of choices.children){
            button.setAttribute('aria-pressed', String(button.dataset.id === item.id))
        }
    }
    document.getElementById('scLandscapes').addEventListener('click', () => {
        const catalog = backgrounds.catalogo().reverse()
        choices.replaceChildren()
        for(const item of catalog){
            const button = document.createElement('button')
            button.type = 'button'
            button.textContent = item.nombre
            button.dataset.id = item.id
            button.addEventListener('click', () => choose(item))
            choices.append(button)
        }
        choose(catalog.find(item => item.id === document.body.dataset.scFondo) || catalog[0])
        album.dispatchEvent(new Event('sc-open'))
    })
    document.getElementById('scClose').addEventListener('click', () => album.close())
    album.addEventListener('close', () => { request++ })
    apply.addEventListener('click', async () => {
        const current = ++request
        const item = selection
        apply.disabled = true
        try {
            await backgrounds.descargar(item)
            if(current !== request || !album.open) return
            const loaded = await backgrounds.elegir(item.id)
            if(current !== request || !album.open) return
            if(loaded){
                album.close()
                document.getElementById('sc2TabJugar').click()
            } else {
                status.textContent = Lang.queryJS('landing.sc2.landscapeFailed')
            }
        } catch {
            if(current !== request || !album.open) return
            status.textContent = Lang.queryJS('landing.sc2.landscapeFailed')
        } finally {
            if(current === request) apply.disabled = false
        }
    })
})()
