const crypto = require('crypto')
const fs = require('fs-extra')
const path = require('path')
const { publicKey } = require('./sclista')

const targets = {
    profilePanel: '#sc2Panel', eventsTab: '#sc2TabEventos', newsTab: '#newsButton',
    galleryTab: '#sc2TabGaleria', settingsTab: '#settingsMediaButton', playTab: '#sc2TabJugar',
    skinHeader: '#scSkinPanel .panel-head', skinDrop: '#scSkinDrop', skinModels: '#scSkinPanel .model',
    skinFooter: '#scSkinPanel .panel-foot', skinTitle: '#scSkinTitulo', account: '#user_content',
    calendarHeader: '#sc2CalHeader', month: '#winterMonth', galleryHeader: '#sc2GaleriaHeader',
    newsControls: '.sc2NewsSwitchBtn', filters: '.sc2NovFiltro', album: '#winterAlbum',
    support: '#sc2Tools', repair: '#sc2Repair', hero: '#left', sceneArt: '#winterScene canvas',
    home: '#landingContainer', play: '#launch_button', tabs: '.sc2Tab',
    links: '#sc2Links .sc2Link', banner: '#sc2NewsCard', event: '#sc2EventCard',
    news: '#sc2NewsFrame', calendar: '#sc2EventosFrame', gallery: '#sc2GaleriaFrame',
    settings: '#settingsContainer', settingsTabs: '.settingsNavItem', skin: '#scSkinPanel',
    skinButtons: '#scSkinPanel .btn', skinTabs: '#scSkinPanel .tab',
    preview: '#scSkinPanel .preview-stage', title: '#sc2Hero', subtitle: '#sc2Sub',
    tools: '#winterTools', profile: '#sc2ProfileChange', nav: '#sc2Nav',
    galleryIcon: '#sc2TabGaleria img', newsIcon: '#newsButton img',
    eventsIcon: '#sc2TabEventos img', settingsIcon: '#settingsMediaButton img',
    notice: '#overlayDesc', window: '#frameBar', scene: '#winterScene'
}
const labels = { news: '#newsButtonText', play: '#launch_button', kicker: '#sc2Kicker', subtitle: '#sc2Sub .winterCopy' }
const optional = { landscapes: '#winterLandscapes', motion: '#winterScene button', featured: '#sc2NewsCard', eventCard: '#sc2EventCard', reminders: null }
const units = { fontSize: [12, 34], paddingInline: [0, 28], gap: [0, 24], borderRadius: [0, 20], marginTop: [-8, 16], letterSpacing: [0, 3] }
const colors = ['color', 'backgroundColor', 'borderColor']
const root = 'https://raw.githubusercontent.com/Chaktet/launcher-sc/main/servidor/ui/'
const digest = b => crypto.createHash('sha256').update(b).digest('hex')
const bytes = data => Buffer.from('sc-ui-1\n' + JSON.stringify(data))
const assets = data => [...new Set(Object.values(data.styles).map(s => s.image).filter(Boolean))]
function ensure(ok){
    if(!ok){ throw new Error('Invalid launcher layout') }
}
let hints = {}
exports.hint = code => hints[code] || ''
function validate(data){
    for(const [key, value] of Object.entries(data.hints || {})){
        ensure(/^SC-\d{2}$/.test(key) && typeof value === 'string' && value.length <= 180 && !/[<>&]/.test(value))
    }
    ensure(data.schema === 1 && Number.isSafeInteger(data.revision) && data.revision > 0)
    for(const [name, rules] of Object.entries(data.styles)){
        ensure(Object.hasOwn(targets, name))
        for(const [k, v] of Object.entries(rules)){
            if(Object.hasOwn(units, k)){
                ensure(Number.isInteger(v) && v >= units[k][0] && v <= units[k][1])
            } else if(colors.includes(k)){
                ensure(typeof v === 'string' && /^#[a-f0-9]{6}$/i.test(v))
            } else if(k === 'image'){
                ensure(typeof v === 'string' && /^[a-f0-9]{64}$/.test(v))
            } else if(k === 'face'){
                ensure(['ice','blue','play','paper','plain'].includes(v))
            } else if(k === 'animation'){
                ensure(['none','pulse','lift'].includes(v))
            } else if(k === 'align'){
                ensure(['center','flex-start','flex-end','space-between'].includes(v))
            } else {
                ensure(k === 'order' && Number.isInteger(v) && Math.abs(v) <= 10)
            }
        }
    }
    for(const [k, v] of Object.entries(data.labels)){
        ensure(Object.hasOwn(labels, k) && typeof v === 'string' && v.trim() && v.length <= (k === 'play' ? 10 : 64))
    }
    ensure(Array.isArray(data.off) && data.off.every(k => Object.hasOwn(optional, k)))
    ensure(assets(data).length <= 8)
}
function verify(packet, key = publicKey){
    const pub = crypto.createPublicKey({ key: Buffer.from(key, 'base64'), type: 'spki', format: 'der' })
    ensure(crypto.verify(null, bytes(packet.data), pub, Buffer.from(packet.signature, 'base64')))
    validate(packet.data)
    return packet.data
}
async function read(name, limit){
    const response = await fetch(root + name, { signal: AbortSignal.timeout(12000), redirect: 'error', cache: 'no-cache' })
    ensure(response.ok)
    let size = 0
    const chunks = []
    for await (const chunk of response.body){
        size += chunk.byteLength
        ensure(size <= limit)
        chunks.push(chunk)
    }
    return Buffer.concat(chunks)
}
function css(data, images){
    let out = ''
    for(const [name, rules] of Object.entries(data.styles)){
        const props = []
        for(const [key, value] of Object.entries(rules)){
            if(key === 'image'){
                const url = 'url("' + images.get(value) + '")'
                if(name.endsWith('Icon')){
                    props.push('content:' + url)
                } else {
                    props.push('border-image:none', 'background:' + url + ' center/100% 100% no-repeat')
                }
            } else if(key === 'face'){
                const art = { ice: '10', blue: '11', play: '12', paper: 'paper' }
                const slice = value === 'paper' ? '112 fill / 24px' : '0 fill / 0 / 6px 0 1px'
                props.push('border-image:' + (value === 'plain' ? 'none' : 'url(./assets/images/winter/' + art[value] + '.png) ' + slice))
            } else if(key === 'animation'){
                props.push('animation:' + (value === 'none' ? 'none' : 'scLive' + value + ' 2s ease-in-out infinite'))
            } else {
                const prop = key === 'align' ? 'justify-content' : key.replace(/[A-Z]/g, s => '-' + s.toLowerCase())
                if(key === 'backgroundColor'){ props.push('border-image:none') }
                props.push(prop + ':' + value + (Object.hasOwn(units, key) ? 'px' : ''))
            }
        }
        if(props.length){
            out += 'body:not(#scUnused):not(#scUnused):not(#scUnused):not(#scUnused) ' + targets[name] + '{' + props.join('!important;') + '!important}'
        }
    }
    for(const key of data.off){
        if(optional[key]){ out += 'body #main ' + optional[key] + '{display:none!important}' }
    }
    return out
}
function fits(){
    for(const el of document.querySelectorAll('#launch_button,.sc2Tab,#sc2Repair,#sc2Hero,#sc2Sub,#scSkinPanel .btn,#scSkinPanel .tab')){
        if(el.clientWidth && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)){ return false }
    }
    return true
}
function apply(data, images){
    const style = document.createElement('style')
    style.textContent = css(data, images)
    const undo = []
    const revert = () => {
        style.remove()
        for(const restore of undo){ restore() }
    }
    try {
        document.head.append(style)
        hints = data.hints || {}
        undo.push(() => { hints = {} })
        if(data.off.includes('reminders')){
            document.documentElement.setAttribute('data-pause-reminders', '')
            undo.push(() => document.documentElement.removeAttribute('data-pause-reminders'))
        }
        if(data.off.includes('motion')){
            const pause = flag => {
                document.documentElement.toggleAttribute('data-pause-scene', flag)
                document.dispatchEvent(new Event('sc-layout'))
            }
            undo.push(() => pause(false))
            pause(true)
        }
        for(const [key, text] of Object.entries(data.labels)){
            const el = document.querySelector(labels[key])
            ensure(el)
            const attribute = key === 'play'
            const original = attribute ? el.getAttribute('aria-label') : el.textContent
            const set = value => attribute ? el.setAttribute('aria-label', value) : el.textContent = value
            undo.push(() => set(original))
            set(text)
        }
        ensure(fits())
        return revert
    } catch(err){
        revert()
        throw err
    }
}
async function start(folder, preview){
    const dir = path.join(folder, 'ui-v1')
    const cache = path.join(dir, 'current.json')
    const prior = path.join(dir, 'previous.json')
    await fs.ensureDir(dir)
    let current
    let revert = () => {}
    let busy = false
    async function install(packet, online){
        const data = verify(packet)
        if(current && (preview ? packet.signature === current.signature : data.revision <= current.data.revision)){ return }
        const images = new Map()
        for(const hash of assets(data)){
            const file = path.join(dir, hash + '.png')
            let buffer = await fs.readFile(file).catch(() => null)
            if(!buffer || digest(buffer) !== hash){
                ensure(online)
                buffer = preview ? await fs.readFile(path.join(path.dirname(preview), hash + '.png')) : await read(hash + '.png', 2097152)
                ensure(digest(buffer) === hash)
                if(!preview){ await fs.writeFile(file, buffer) }
            }
            ensure(buffer.readUInt32BE(0) === 0x89504e47 && buffer.readUInt32BE(16) <= 4096 && buffer.readUInt32BE(20) <= 4096)
            const img = new Image()
            img.src = 'data:image/png;base64,' + buffer.toString('base64')
            await img.decode()
            images.set(hash, img.src)
        }
        const last = current
        revert()
        try {
            revert = apply(data, images)
            if(online && !preview){
                if(last){ await fs.writeJson(prior, last) }
                await fs.writeJson(cache + '.tmp', packet)
                await fs.rename(cache + '.tmp', cache)
            }
            current = packet
        } catch(err){
            revert()
            current = null
            if(last){ await install(last, false) }
            throw err
        }
    }
    for(const file of (preview ? [] : [cache, prior])){
        try {
            await install(await fs.readJson(file), false)
            break
        } catch(_err){ /* Try the previous signed layout, then bundled defaults. */ }
    }
    let rejected
    async function checkVisible(){
        if(busy || !current || fits()){ return }
        busy = true
        try {
            rejected = current.signature
            revert()
            current = null
            if(!preview){
                const old = await fs.readJson(prior).catch(() => null)
                if(old && old.signature !== rejected){ await install(old, false) }
                if(current){ await fs.writeJson(cache, current) }
                else { await fs.remove(cache) }
            }
        } catch(err){
            console.warn('Using bundled layout', err.message)
        } finally {
            busy = false
        }
    }
    if(typeof MutationObserver !== 'undefined'){
        let queued = false
        const schedule = () => {
            if(queued){ return }
            queued = true
            requestAnimationFrame(() => {
                queued = false
                checkVisible()
            })
        }
        window.addEventListener('resize', schedule)
        const sizes = new ResizeObserver(schedule)
        for(const el of document.querySelectorAll('#landingContainer,#sc2Nav,#launch_button,#sc2Hero')){
            sizes.observe(el)
        }
        new MutationObserver(schedule).observe(document.body, {
            childList: true, subtree: true, attributes: true, attributeFilter: ['hidden','aria-hidden','class']
        })
        document.fonts.ready.then(schedule)
    }
    async function poll(){
        if(busy || document.hidden || document.documentElement.hasAttribute('data-sc-game-hidden')){ return }
        busy = true
        try {
            const packet = preview ? await fs.readJson(preview) : JSON.parse((await read('current.json', 32768)).toString())
            if(packet.signature !== rejected){ await install(packet, true) }
        } catch(err){
            console.warn('UI update skipped', err.message)
        } finally {
            busy = false
            await checkVisible()
        }
    }
    setInterval(poll, preview ? 5000 : 60000)
    document.addEventListener('visibilitychange', poll)
    document.addEventListener('sc-game-visibility', poll)
    await poll()
}
module.exports = { hint: exports.hint, bytes, verify, validate, start, css, apply, assets }
