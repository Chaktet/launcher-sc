// The scene uses the same 900 x 300 coordinate space as the packaged illustration.
;(() => {
    const scene = document.getElementById('winterScene')
    const canvas = scene.querySelector('canvas')
    const c = canvas.getContext('2d')
    const toggle = scene.querySelector('button')
    const setting = document.getElementById('winterMotionSetting')
    setting.addEventListener('change', () => toggle.click())
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    let enabled = !motion.matches && localStorage.getItem('winterMotion') !== 'off'
    let visible = false
    let t = 0
    let last = 0
    let frame
    const canDraw = () => visible && !document.hidden && !document.documentElement.hasAttribute('data-sc-game-hidden')
    function animate(now) {
        if (now - last >= 1000 / 30) {
            t += Math.min(100, now - last) / 1000
            last = now
            market()
        }
        frame = requestAnimationFrame(animate)
    }
    function sync() {
        cancelAnimationFrame(frame)
        const paused = document.documentElement.hasAttribute('data-pause-scene')
        setting.disabled = paused
        setting.checked = enabled && !paused
        toggle.setAttribute('aria-pressed', String(enabled && !paused))
        if (!canDraw()) return
        market()
        if (enabled && !paused) frame = requestAnimationFrame(animate)
    }
    toggle.addEventListener('click', () => {
        enabled = !enabled
        localStorage.setItem('winterMotion', enabled ? 'on' : 'off')
        sync()
    })
    motion.addEventListener('change', () => {
        enabled = !motion.matches && localStorage.getItem('winterMotion') !== 'off'
        sync()
    })
    document.addEventListener('visibilitychange', sync)
    document.addEventListener('sc-game-visibility', sync)
    document.addEventListener('sc-layout', sync)
    new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting
        sync()
    }).observe(canvas)
    document.getElementById('winterTools').addEventListener('click', () => {
        if(document.getElementById('settingsNavDone').disabled) return
        document.querySelector('#scAjustesNav [data-sc-ir="sc2TabJugar"]').click()
        const repair = document.getElementById('sc2Repair')
        const observer = new IntersectionObserver(([entry]) => {
            if(entry.isIntersecting){
                observer.disconnect()
                repair.focus()
            }
        })
        observer.observe(repair)
    })

    // Reuse the verified landscape catalog. Screenshots stay on the player's PC.
    const album = document.getElementById('winterAlbum')
    const apply = document.getElementById('winterApply')
    const preview = album.querySelector('img')
    const status = album.querySelector('[role=status]')
    const choices = document.getElementById('winterChoices')
    const backgrounds = require('./assets/js/scfondos')
    let request = 0
    let selection
    function choose(item){
        request++
        apply.disabled = false
        selection = item
        status.textContent = ''
        preview.alt = item.nombre
        preview.src = backgrounds.miniatura(item)
        for(const button of choices.children){
            button.setAttribute('aria-pressed', String(button.dataset.id === item.id))
        }
    }
    document.getElementById('winterLandscapes').addEventListener('click', () => {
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
        album.showModal()
    })
    document.getElementById('winterClose').addEventListener('click', () => album.close())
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
    function glow(x, y, r, k) {
        let g = c.createRadialGradient(x, y, 0, x, y, r)
        g.addColorStop(0, 'rgba(255,220,124,' + k + ')')
        g.addColorStop(1, 'rgba(255,177,56,0)')
        c.fillStyle = g
        c.fillRect(x - r, y - r, r * 2, r * 2)
    }
    const train = new Image()
    train.onload = () => {
        if (canDraw()) market()
    }
    train.src = './assets/images/winter/express.png'
    function market() {
        c.save()
        c.setTransform(1.5, 0, 0, 1.5, 0, 0)
        c.clearRect(0, 0, 900, 300)
        c.globalCompositeOperation = 'screen'
        for (let i = 0; i < 170; i++) {
            const x = 290 + i * 2.65,
                y =
                    17 +
                    28 * Math.sin(i * 0.029 + 1.6 + 0.35 * Math.sin(t * 0.49)) +
                    11 * Math.cos(i * 0.05 + t * 0.24)
            const tone = i % 3 ? '73,253,201' : '136,174,249',
                v = 0.052 + 0.038 * Math.sin(t * 1.2 + i * 0.17)
            const ray = c.createLinearGradient(x, y - 39, x, y + 13)
            ray.addColorStop(0, 'rgba(' + tone + ',0)')
            ray.addColorStop(0.68, 'rgba(' + tone + ',' + v + ')')
            ray.addColorStop(1, 'rgba(' + tone + ',0)')
            c.fillStyle = ray
            c.fillRect(x, y - 39, 3.5, 52)
        }
        for (let i = 0; i < 43; i++) {
            const x = 150 + ((i * 183.41) % 600),
                y = (i * 13.7) % 47,
                f = Math.max(0, Math.sin(t * 2.2 + i * 9.9)) ** 8
            c.fillStyle = 'rgba(245,255,255,' + f + ')'
            c.fillRect(x - 2, y, 5, 1)
            c.fillRect(x, y - 2, 1, 5)
        }
        const flight = (t + 6.7) % 9
        if (flight < 1.22) {
            const x = 560 - flight * 200,
                y = 3 + flight * 58
            for (let j = 0; j < 22; j++) {
                c.fillStyle = 'rgba(229,246,255,' + (22 - j) * 0.04 * Math.sin(flight * 2.56) + ')'
                c.fillRect(x + j * 2, y - j * 0.58, 2, 1.6)
            }
            glow(x, y, 5, 0.97)
        }
        glow(602, 18, 25, 0.54 + 0.43 * Math.sin(3 * t))
        for (let i = 0; i < 27; i++) {
            const row = i % 4,
                k = Math.floor(i / 4),
                x = 598 + (k - 3) * (8 + row * 4.9),
                y = 48 + row * 31 + 7 * Math.cos(k * 0.95 + row)
            glow(x, y, 7, Math.max(0, Math.sin(3 * t + i * 1.42)) * 0.98)
        }
        for (let [x, y] of [
            [191, 147],
            [243, 136],
            [299, 100],
            [293, 158],
            [370, 145],
            [446, 169],
            [530, 112],
            [852, 123],
            [605, 268],
            [874, 150],
        ])
            glow(x, y, 20, 0.43 + 0.21 * Math.sin(t * 2 + x))
        for (let i = 0; i < 80; i++) {
            const x = 160 + ((i * 151.7) % 309),
                y = 210 + ((i * 19.7) % 61)
            c.fillStyle = 'rgba(255,234,186,' + (0.22 + 0.21 * Math.sin(3 * t + i)) + ')'
            c.fillRect(x + Math.cos(1.7 * t + i) * 7, y, 5 + (i % 9), 1)
        }
        c.globalCompositeOperation = 'source-over'
        if (train.complete && train.naturalWidth) {
            const cycle = t % 12,
                phase = Math.min(1, cycle / 5.5),
                back = cycle > 6
            let f = back ? 1 - Math.min((cycle - 6) / 5.5, 1) : phase
            const pos = (u) => 55 + 314 * (u * u * (3 - 2 * u))
            const x = pos(f),
                y = 257 - 13 * f,
                w = 123,
                h = (w * train.naturalHeight) / train.naturalWidth
            c.save()
            c.translate(x, y)
            c.fillStyle = '#21245566'
            c.beginPath()
            c.ellipse(w * 0.5, 0, w * 0.5, 3.8, 0, 0, Math.PI * 2)
            c.fill()
            c.save()
            c.scale(1, -1)
            c.globalAlpha = 0.25
            c.drawImage(train, 0, -h, w, h)
            c.restore()
            glow(w - 6, -h * 0.49, 19, 0.82)
            c.drawImage(train, 0, -h, w, h)
            c.restore()
            for (let k = 0; k < 14; k++) {
                let age = (t * 0.91 + k / 14) % 1,
                    previous = pos(Math.max(0, Math.min(1, f + (back ? 1 : -1) * age * 0.18))),
                    r = 1.3 + age * 6.3
                c.fillStyle = 'rgba(242,244,255,' + 0.54 * (1 - age) ** 1.5 + ')'
                c.beginPath()
                c.arc(
                    previous + w * 0.855 - 14 * age + Math.sin(age * 6 + t) * 3,
                    y - h - 34 * age,
                    r,
                    0,
                    Math.PI * 2,
                )
                c.fill()
            }
        }
        for (let i = 0; i < 208; i++) {
            let z = ((i * 47) % 211) / 211,
                x = 910 - ((i * 147.43 + t * (6 + z * 18) + Math.cos(t * 0.98 + i) * 11) % 940),
                y = (i * 77.82 + t * (16 + z * z * 56)) % 313,
                s = 0.65 + z ** 3 * 3
            c.fillStyle = 'rgba(247,252,255,' + (0.43 + 0.46 * z) + ')'
            c.fillRect(x, y, s, s)
        }
        c.restore()
    }
})()
