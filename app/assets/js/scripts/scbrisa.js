// Decorative only. Coordinates are in the original 1672 x 941 illustration.
// The compositor moves small layers. No timers, frame loop or media decoder.
window.scHarborMotion = function(scene){
    let breeze
    function build(){
        const root = document.createElement('div')
        root.className = 'scBreeze'
        root.setAttribute('aria-hidden', 'true')
        function layer(name, x, y, width, height, sx, sy, sw, sh){
            const el = document.createElement('span')
            el.className = name
            const s = el.style
            s.left = 100 * x / 1672 + '%'
            s.top = 100 * y / 941 + '%'
            s.width = 100 * width / 1672 + '%'
            s.height = 100 * height / 941 + '%'
            if(sx != null){
                el.classList.add('scSlice')
                s.backgroundSize = (76800 / sw) + '% ' + (96000 / sh) + '%'
                s.backgroundPosition = (sw === 768 ? 0 : 100 * sx / (768 - sw)) + '% ' + (100 * sy / (960 - sh)) + '%'
            }
            root.appendChild(el)
        }
        // Each wave field and its specular highlights drift together.
        for(let i = 0; i < 4; i++){
            layer('scTide scTide' + i, 540, 501, 768, 192, 0, i * 192, 768, 192)
        }
        layer('scInlet', 1440, 545, 160, 96, 0, 864, 160, 96)
        layer('scCumulus', 1212, 52, 109, 45, 0, 768, 192, 80)
        layer('scWisp', 1013, 126, 92, 38, 192, 768, 192, 80)
        layer('scRays', 1267, 100, 420, 265, 448, 768, 320, 192)
        layer('scMotes', 1389, 173, 247, 106, 160, 864, 224, 96)
        layer('scHearth', 1040, 251, 193, 167)
        layer('scLantern', 1545, 486, 174, 150)
        layer('scLantern scNear', 554, 543, 202, 152)
        layer('scLeaf', 1469, -35, 25, 25, 384, 832, 64, 64)
        layer('scLeaf scVine', 673, 77, 21, 21, 384, 768, 64, 64)
        layer('scWake', 1162, 599, 84, 20)
        layer('scWake scLeftBank', 885, 603, 84, 20)
        return root
    }
    return function(enabled, light){
        if(!enabled){
            if(breeze) breeze.removeAttribute('data-sc-motion')
            return
        }
        if(!breeze){
            breeze = build()
            scene.prepend(breeze)
        }
        const mode = light ? 'light' : 'full'
        if(breeze.dataset.scMotion !== mode) breeze.dataset.scMotion = mode
    }
}
