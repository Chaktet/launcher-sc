// Keep the original repair, report and reinstall handlers, including all confirmations.
;(() => {
    const byId = id => document.getElementById(id)
    const text = key => Lang.queryJS('scHelp.' + key)
    const label = key => Lang.queryEJS('settings.' + key)
    const help = byId('scHelpDialog')
    const album = byId('scAlbum')
    const tools = byId('sc2Tools')
    const helpBody = byId('scHelpBody')
    const search = document.createElement('dialog')
    search.id = 'scSearchDialog'
    document.body.append(search)

    function element(tag, content){
        const node = document.createElement(tag)
        if(content) node.textContent = content
        if(tag === 'button') node.type = 'button'
        return node
    }

    function blocked(){
        return isOverlayVisible() || document.querySelector('#scPuerta[visible], #scSkinPanel:not([hidden]), #scNoticiaVisor:not([hidden])') ||
            byId('loadingContainer')?.getClientRects().length
    }

    function setup(dialog, title, id){
        const head = element('header')
        const heading = element('h2', title)
        heading.id = id
        const close = element('button', '×')
        close.setAttribute('aria-label', Lang.queryJS('landing.sc2.zipClose'))
        close.onclick = () => dialog.close()
        head.append(heading, close)
        dialog.prepend(head)
        dialog.setAttribute('aria-labelledby', id)
        dialog.addEventListener('click', event => {
            if(event.target !== dialog) return
            const rect = dialog.getBoundingClientRect()
            if(event.clientX < rect.left || event.clientX > rect.right ||
                event.clientY < rect.top || event.clientY > rect.bottom) dialog.close()
        })
        isolateKeys(dialog)
    }

    function isolateKeys(dialog){
        // Do not dispatch launcher's news shortcuts or confirmation keys through a modal.
        dialog.addEventListener('keydown', event => {
            event.stopPropagation()
            if(event.key === 'Escape' && !event.isComposing){
                event.preventDefault()
                dialog.close()
            }
        })
    }

    // An asynchronous launcher alert or required update takes precedence over all three dialogs.
    const alerts = new MutationObserver(() => {
        if(blocked()){
            help.close()
            search.close()
            album.close()
        }
    })
    function open(dialog, target){
        if(blocked() || document.querySelector('dialog[open]')) return
        alerts.observe(byId('main'), { attributes: true, attributeFilter: ['overlay'] })
        alerts.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['visible'] })
        dialog.addEventListener('close', () => {
            if(!help.open && !search.open && !album.open) alerts.disconnect()
        }, { once: true })
        dialog.showModal()
        target.focus()
    }

    isolateKeys(album)
    album.addEventListener('sc-open', () => open(album, album.querySelector('[aria-pressed="true"]') || byId('scClose')))
    setup(help, text('title'), 'scHelpTitle')
    helpBody.append(element('p', text('intro')))
    const java = element('button', text('java'))
    java.id = 'scHelpJava'
    tools.prepend(java)
    byId('sc2Repair').textContent = text('repair')
    byId('sc2Zip').textContent = text('report')
    const advanced = element('details')
    advanced.append(element('summary', text('more')), byId('sc2Reinstall'))
    tools.append(advanced)
    byId('scHelp').addEventListener('click', () => {
        advanced.open = false
        open(help, java)
    })
    tools.addEventListener('click', event => {
        if(!event.target.closest('button')) return
        help.close()
        if(!byId('sc2TabJugar').hasAttribute('aria-current')) byId('sc2TabJugar').click()
    }, true)
    java.onclick = () => scConfirmarDescargaJava()

    setup(search, label('navHeaderText'), 'scSearchTitle')
    const input = element('input')
    input.type = 'search'
    input.placeholder = text('hint')
    input.setAttribute('aria-label', text('search'))
    const results = element('div')
    results.id = 'scSearchResults'
    const notice = element('p')
    notice.setAttribute('role', 'status')
    search.append(input, results, notice)

    function normalize(value){
        return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
            .replace(/[^a-z0-9]+/g, ' ').trim()
    }

    // Resolve dynamic content after prepareSettings, never rebuilding a tab being edited.
    function focusSetting(tab, selector, terms){
        if(getCurrentView() !== VIEWS.settings || blocked() || !tab.getClientRects().length || search.open) return
        let control = tab.querySelector(selector)
        if(selector === '#settingsOptModsContainer'){
            const aliases = text('extraNames').find(names => terms.some(word => names.includes(word)))
            for(const mod of tab.querySelectorAll('#settingsOptModsContent .settingsModContent')){
                const name = normalize(mod.querySelector('.settingsModName').textContent)
                if(!aliases || aliases.some(word => name.includes(word))){
                    control = mod.querySelector('input')
                    break
                }
            }
        }
        if(!control || (!control.closest('.toggleSwitch') && !control.getClientRects().length)) control = tab
        if(control.disabled) control = control.parentElement
        const temporaryFocus = control.tabIndex < 0 && !control.hasAttribute('tabindex')
        if(temporaryFocus) control.tabIndex = -1
        control.setAttribute('data-sc-target', '')
        control.addEventListener('blur', () => {
            control.removeAttribute('data-sc-target')
            if(temporaryFocus) control.removeAttribute('tabindex')
        }, { once: true })
        control.focus({ preventScroll: true })
        control.scrollIntoView({ block: 'center', behavior: 'instant' })
    }

    async function choose(tabId, selector, terms){
        const view = getCurrentView()
        if(view === VIEWS.settings && !tabId && byId('settingsNavDone').disabled){
            notice.textContent = text('invalid')
            return
        }
        if(view === VIEWS.landing && tabId && tabId !== 'java'){
            search.setAttribute('aria-busy', 'true')
            try {
                await prepareSettings()
            } catch(error){
                console.error('[scHelp]', error)
                notice.textContent = text('failed')
                return
            } finally {
                search.removeAttribute('aria-busy')
            }
        }
        if(!search.open || blocked() || view !== getCurrentView()) return
        search.close()
        if(!tabId){
            byId(view === VIEWS.settings ? 'scTools' : 'scHelp').click()
            return
        }
        if(tabId === 'java'){
            scConfirmarDescargaJava()
            return
        }
        const tab = byId(tabId)
        const activate = () => settingsNavItemListener(document.querySelector('.settingsNavItem[rSc="' + tabId + '"]'), false)
        const focus = () => focusSetting(tab, selector, terms)
        if(view === VIEWS.settings){
            activate()
            requestAnimationFrame(focus)
        } else {
            switchView(view, VIEWS.settings, 250, 250, activate, focus)
        }
    }

    const topics = [
        [label('sc2.adaptiveTitle'), 'settingsTabMods', '#settingsAdaptive', text('adaptiveTerms')],
        [text('memory'), 'settingsTabJava', '#settingsRamAuto', text('memoryTerms')],
        [text('extras'), 'settingsTabMods', '#settingsOptModsContainer', text('extrasTerms') + ' ' + text('extraNames').flat().join(' ')],
        [text('java'), 'java', null, text('javaTerms')],
        [text('storage'), 'settingsTabLauncher', '[dialogDirectory="true"]', text('storageTerms')],
        [Lang.queryEJS('landing.sc2.interfaceMotion'), 'settingsTabLauncher', '#scMotionSetting', text('motionTerms')],
        [text('title'), null, null, text('supportTerms')],
        [label('sc2.qualityTitle'), 'settingsTabMinecraft', '.settingsCalidad[selected]', text('qualityTerms')],
        [label('gameResolutionTitle'), 'settingsTabMinecraft', '#settingsGameWidth'],
        [label('sc2.fondoTitulo'), 'settingsTabLauncher', '.scFondoTarjeta[aria-checked="true"]', text('backgroundTerms')],
        [label('navAccount'), 'settingsTabAccount', '#settingsAddMicrosoftAccount', text('accountTerms')],
        [label('navResourcepacks'), 'settingsTabResourcepacks', '#settingsRpImport', text('packTerms')],
        [label('navShaders'), 'settingsTabShaders', '#settingsShadersImport'],
        [label('javaExecutableTitle'), 'settingsTabJava', '#settingsJavaExecSel'],
        [label('jvmOptsTitle'), 'settingsTabJava', '#settingsJVMOptsVal'],
        [label('navAbout'), 'settingsTabAbout', '#settingsAboutCurrentContainer'],
        [label('navUpdates'), 'settingsTabUpdate', '#settingsUpdateActionButton']
    ]
    for(const field of document.querySelectorAll('.settingsFieldContainer input[type="checkbox"][cValue]')){
        if(field.id === 'settingsRamAuto' || field.id === 'settingsAdaptive') continue
        const title = field.closest('.settingsFieldContainer').querySelector('.settingsFieldTitle')
        topics.push([title.textContent.trim(), field.closest('.settingsTab').id, '[cValue="' + field.getAttribute('cValue') + '"]'])
    }

    function find(){
        const terms = normalize(input.value).split(' ').filter(word => word && !text('skipWords').includes(word))
        results.replaceChildren()
        for(const [title, tab, selector, keywords = ''] of topics){
            const haystack = normalize(title + ' ' + keywords)
            if(!terms.every(word => haystack.includes(word))) continue
            const item = element('button', title)
            item.onclick = () => {
                if(!search.hasAttribute('aria-busy')) choose(tab, selector, terms)
            }
            results.append(item)
        }
        notice.textContent = results.childElementCount ? '' : text('empty')
        results.scrollTop = 0
    }
    input.addEventListener('input', find)
    search.addEventListener('keydown', event => {
        if(event.isComposing) return
        if(event.key === 'Enter' && event.target === input){
            event.preventDefault()
            results.firstElementChild?.click()
        } else if(['ArrowDown', 'ArrowUp'].includes(event.key)){
            event.preventDefault()
            const current = event.target
            const next = event.key === 'ArrowDown'
                ? (current === input ? results.firstElementChild : current.nextElementSibling)
                : (current === input ? results.lastElementChild : current.previousElementSibling)
            if(next && results.contains(next)) next.focus()
            else input.focus()
        }
    })

    function showSearch(){
        if(search.hasAttribute('aria-busy')) return
        input.value = ''
        find()
        open(search, input)
    }
    byId('scFindSettings').addEventListener('click', showSearch)
    document.addEventListener('keydown', event => {
        if(!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'k') return
        if(![VIEWS.landing, VIEWS.settings].includes(getCurrentView()) || blocked() || document.querySelector('dialog[open]')) return
        event.preventDefault()
        showSearch()
    })
})()
