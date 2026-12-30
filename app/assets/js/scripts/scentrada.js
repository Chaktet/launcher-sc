// The first view owns the readiness signal. Never wait for a full animation cycle.
;(() => {
    const shield = document.getElementById('loadingContainer')
    const status = document.getElementById('scOpeningStatus')
    const root = document.documentElement
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    try {
        const setting = localStorage.getItem('scMotion') ?? localStorage.getItem('winterMotion')
        shield.toggleAttribute('data-still', setting === 'off')
    } catch {
        // The OS preference still applies without access to local storage.
    }

    function hide(){
        if(shield.hidden) return
        shield.hidden = true
        document.removeEventListener('visibilitychange', onVisibility)
        scSoltarMemoriaTemporal()
    }

    function onVisibility(){
        if(document.hidden) hide()
    }

    window.scOpening = {
        preparing(){
            status.textContent = status.dataset.checking
        },
        finish(immediate = false){
            if(immediate || document.hidden || reduced.matches || shield.hasAttribute('data-still') ||
                root.matches('[data-sc-still], [data-pause-scene]')){
                hide()
                return
            }
            if(shield.hidden || shield.hasAttribute('data-ready')) return
            shield.setAttribute('aria-hidden', 'true')
            shield.setAttribute('data-ready', '')
            const reveal = shield.getAnimations().find(animation => animation.transitionProperty === 'visibility')
            if(!reveal){
                hide()
                return
            }
            document.addEventListener('visibilitychange', onVisibility)
            reveal.finished.then(hide, hide)
        }
    }
})()
