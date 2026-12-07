/**
 * Vista de noticias de la portada: abrir, cargar el RSS y limpiar su HTML.
 * Salió de landing.js en la 1.18.0. Todos los ficheros de scripts/ comparten ámbito global; el orden está en landing.ejs.
 */
/**
 * News Loading Functions
 */

// DOM Cache
const newsContent                   = document.getElementById('newsContent')
const newsArticleTitle              = document.getElementById('newsArticleTitle')
const newsArticleDate               = document.getElementById('newsArticleDate')
const newsArticleAuthor             = document.getElementById('newsArticleAuthor')
const newsArticleComments           = document.getElementById('newsArticleComments')
const newsNavigationStatus          = document.getElementById('newsNavigationStatus')
const newsArticleContentScrollable  = document.getElementById('newsArticleContentScrollable')
const nELoadSpan                    = document.getElementById('nELoadSpan')

// News slide caches.
let newsActive = false

/**
 * Show the news UI via a slide animation.
 * 
 * @param {boolean} up True to slide up, otherwise false. 
 */
function slide_(up){
    // The news view opens over the body while the header and footer stay, so the
    // section tabs keep working; CSS does the fade (see rediseno.css).
    const landingContainer = document.getElementById('landingContainer')
    const newsContainer = document.getElementById('newsContainer')
    landingContainer.classList.toggle('sc2NewsOpen', up)
    newsContainer.setAttribute('aria-hidden', up ? 'false' : 'true')
    // Opening the news closes the events and gallery views (eventos.js, novedades.js).
    if(up && typeof scCerrarVistasExtra === 'function'){
        scCerrarVistasExtra()
    }
    scMarcarPestana(up ? 'newsButton' : 'sc2TabJugar')
}

/** Marks the section tab that is showing (header of the landing). */
function scMarcarPestana(id){
    for(const t of document.querySelectorAll('#sc2Nav .sc2Tab')){
        if(t.id === id){
            t.setAttribute('aria-current', 'page')
        } else {
            t.removeAttribute('aria-current')
        }
    }
}

// Bind news button.
document.getElementById('newsButton').onclick = () => {
    // Only the visible part of the landing is reachable with Tab.
    if(newsActive){
        $('#lower *').removeAttr('tabindex')
        $('#newsContainer *').attr('tabindex', '-1')
    } else {
        $('#lower *').attr('tabindex', '-1')
        $('#newsContainer, #newsContainer *').removeAttr('tabindex')
        // The RSS news count as seen only when their tab opens (novedades.js decides the tab first).
        if(newsAlertShown && (typeof scPestanaNovedades === 'undefined' || scPestanaNovedades === 'noticias')){
            $('#newsButtonAlert').fadeOut(2000)
            newsAlertShown = false
            ConfigManager.setNewsCacheDismissed(true)
            ConfigManager.save()
        }
    }
    slide_(!newsActive)
    newsActive = !newsActive
}

// Array to store article meta.
let newsArr = null

// News load animation listener.
let newsLoadingListener = null

/**
 * Set the news loading animation.
 * 
 * @param {boolean} val True to set loading animation, otherwise false.
 */
function setNewsLoading(val){
    if(val){
        const nLStr = Lang.queryJS('landing.news.checking')
        let dotStr = '..'
        nELoadSpan.innerHTML = nLStr + dotStr
        newsLoadingListener = setInterval(() => {
            if(dotStr.length >= 3){
                dotStr = ''
            } else {
                dotStr += '.'
            }
            nELoadSpan.innerHTML = nLStr + dotStr
        }, 750)
    } else {
        if(newsLoadingListener != null){
            clearInterval(newsLoadingListener)
            newsLoadingListener = null
        }
    }
}

// Bind retry button.
newsErrorRetry.onclick = () => {
    $('#newsErrorFailed').fadeOut(250, () => {
        initNews()
        $('#newsErrorLoading').fadeIn(250)
    })
}

newsArticleContentScrollable.onscroll = (e) => {
    if(e.target.scrollTop > Number.parseFloat($('.newsArticleSpacerTop').css('height'))){
        newsContent.setAttribute('scrolled', '')
    } else {
        newsContent.removeAttribute('scrolled')
    }
}

/**
 * Reload the news without restarting.
 * 
 * @returns {Promise.<void>} A promise which resolves when the news
 * content has finished loading and transitioning.
 */
function reloadNews(){
    return new Promise((resolve, reject) => {
        $('#newsContent').fadeOut(250, () => {
            $('#newsErrorLoading').fadeIn(250)
            initNews().then(() => {
                resolve()
            })
        })
    })
}

let newsAlertShown = false

/**
 * Show the news alert indicating there is new news.
 */
function showNewsAlert(){
    newsAlertShown = true
    $(newsButtonAlert).fadeIn(250)
}

async function digestMessage(str) {
    const msgUint8 = new TextEncoder().encode(str)
    const hashBuffer = await crypto.subtle.digest('SHA-1', msgUint8)
    const hashArray = Array.from(new Uint8Array(hashBuffer))
    const hashHex = hashArray
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    return hashHex
}

/**
 * Initialize News UI. This will load the news and prepare
 * the UI accordingly.
 * 
 * @returns {Promise.<void>} A promise which resolves when the news
 * content has finished loading and transitioning.
 */
async function initNews(){

    setNewsLoading(true)

    const news = await loadNews()

    newsArr = news?.articles || null
    if(typeof scPonerDestacada === 'function'){
        scPonerDestacada(newsArr)
    }

    if(newsArr == null){
        // News Loading Failed
        setNewsLoading(false)

        await $('#newsErrorLoading').fadeOut(250).promise()
        await $('#newsErrorFailed').fadeIn(250).promise()

    } else if(newsArr.length === 0) {
        // No News Articles
        setNewsLoading(false)

        ConfigManager.setNewsCache({
            date: null,
            content: null,
            dismissed: false
        })
        ConfigManager.save()

        await $('#newsErrorLoading').fadeOut(250).promise()
        await $('#newsErrorNone').fadeIn(250).promise()
    } else {
        // Success
        setNewsLoading(false)

        const lN = newsArr[0]
        const cached = ConfigManager.getNewsCache()
        let newHash = await digestMessage(lN.content)
        let newDate = new Date(lN.pubDate)
        let isNew = false

        if(cached.date != null && cached.content != null){

            if(new Date(cached.date) >= newDate){

                // Compare Content
                if(cached.content !== newHash){
                    isNew = true
                    showNewsAlert()
                } else {
                    if(!cached.dismissed){
                        isNew = true
                        showNewsAlert()
                    }
                }

            } else {
                isNew = true
                showNewsAlert()
            }

        } else {
            isNew = true
            showNewsAlert()
        }

        if(isNew){
            ConfigManager.setNewsCache({
                date: newDate.getTime(),
                content: newHash,
                dismissed: false
            })
            ConfigManager.save()
        }

        const switchHandler = (forward) => {
            let cArt = parseInt(newsContent.getAttribute('article'))
            let nxtArt = forward ? (cArt >= newsArr.length-1 ? 0 : cArt + 1) : (cArt <= 0 ? newsArr.length-1 : cArt - 1)
    
            displayArticle(newsArr[nxtArt], nxtArt+1)
        }

        document.getElementById('newsNavigateRight').onclick = () => { switchHandler(true) }
        document.getElementById('newsNavigateLeft').onclick = () => { switchHandler(false) }
        await $('#newsErrorContainer').fadeOut(250).promise()
        displayArticle(newsArr[0], 1)
        await $('#newsContent').fadeIn(250).promise()
    }


}

/**
 * Add keyboard controls to the news UI. Left and right arrows toggle
 * between articles. If you are on the landing page, the up arrow will
 * open the news UI.
 */
document.addEventListener('keydown', (e) => {
    if(newsActive){
        if(e.key === 'ArrowRight' || e.key === 'ArrowLeft'){
            document.getElementById(e.key === 'ArrowRight' ? 'newsNavigateRight' : 'newsNavigateLeft').click()
        }
        // Interferes with scrolling an article using the down arrow.
        // Not sure of a straight forward solution at this point.
        // if(e.key === 'ArrowDown'){
        //     document.getElementById('newsButton').click()
        // }
    } else {
        if(getCurrentView() === VIEWS.landing){
            if(e.key === 'ArrowUp'){
                document.getElementById('newsButton').click()
            }
        }
    }
})

// ---------------------------------------------------------------------------
// Limpieza del HTML de las noticias
// ---------------------------------------------------------------------------

// El contenido de news.xml iba tal cual a innerHTML, y este renderer tiene Node
// (nodeIntegration): un <img onerror> o un <script> colado en el feed (web
// comprometida, error al publicar) ejecutaba código en el PC de cada jugador.
// Lista blanca sin dependencias: lo que no está aquí se quita.
const SC_NOTICIA_ETIQUETAS = new Set(['A', 'B', 'I', 'EM', 'STRONG', 'P', 'BR', 'UL', 'OL', 'LI',
    'H1', 'H2', 'H3', 'H4', 'IMG', 'SPAN', 'DIV'])
// Estas se quitan CON su contenido; el resto de etiquetas desconocidas se
// desenvuelven (se queda su texto).
const SC_NOTICIA_FUERA = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'FRAME', 'FRAMESET', 'OBJECT', 'EMBED',
    'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'META', 'BASE', 'LINK', 'TEMPLATE', 'SVG', 'MATH', 'NOSCRIPT'])
const SC_NOTICIA_ATRIBUTOS = new Set(['href', 'src', 'alt', 'title', 'class', 'style', 'width', 'height'])

/**
 * Devuelve la URL si es http(s) (o data:image si `imagen`), y '#' si no.
 * Bloquea javascript:, file:, data: de otro tipo y similares.
 */
function scUrlSegura(url, imagen){
    const u = String(url == null ? '' : url).trim()
    if(/^https?:\/\//i.test(u)){
        return u
    }
    if(imagen && /^data:image\/(png|jpe?g|gif|webp);/i.test(u)){
        return u
    }
    return '#'
}

function scLimpiarHtmlNoticia(html){
    // <template>: el contenido se parsea inerte, sin cargar imágenes ni ejecutar nada.
    const t = document.createElement('template')
    t.innerHTML = String(html == null ? '' : html)
    const limpiar = (padre) => {
        for(const nodo of Array.from(padre.childNodes)){
            if(nodo.nodeType === Node.COMMENT_NODE){
                nodo.remove()
                continue
            }
            if(nodo.nodeType !== Node.ELEMENT_NODE){
                continue
            }
            const tag = nodo.tagName.toUpperCase()
            if(SC_NOTICIA_FUERA.has(tag)){
                nodo.remove()
                continue
            }
            limpiar(nodo)
            if(!SC_NOTICIA_ETIQUETAS.has(tag)){
                nodo.replaceWith(...Array.from(nodo.childNodes))
                continue
            }
            for(const at of Array.from(nodo.attributes)){
                const nombre = at.name.toLowerCase()
                if(!SC_NOTICIA_ATRIBUTOS.has(nombre)){
                    nodo.removeAttribute(at.name)
                } else if(nombre === 'href' || nombre === 'src'){
                    nodo.setAttribute(at.name, scUrlSegura(at.value, nombre === 'src' && tag === 'IMG'))
                } else if(nombre === 'style' && /url\s*\(|expression|@import|behavior/i.test(at.value)){
                    nodo.removeAttribute(at.name)
                }
            }
        }
    }
    limpiar(t.content)
    const caja = document.createElement('div')
    caja.appendChild(t.content)
    return caja.innerHTML
}

/**
 * Display a news article on the UI.
 * 
 * @param {Object} articleObject The article meta object.
 * @param {number} index The article index.
 */
function displayArticle(articleObject, index){
    newsArticleTitle.innerHTML = sc$escapeHtml(articleObject.title)
    newsArticleTitle.href = scUrlSegura(articleObject.link, false)
    newsArticleAuthor.textContent = articleObject.author ? articleObject.author : ''
    newsArticleDate.textContent = articleObject.date
    newsArticleComments.innerHTML = sc$escapeHtml(articleObject.comments)
    newsArticleComments.href = scUrlSegura(articleObject.commentsLink, false)
    newsArticleContentScrollable.innerHTML = '<div id="newsArticleContentWrapper"><div class="newsArticleSpacerTop"></div>' + scLimpiarHtmlNoticia(articleObject.content) + '<div class="newsArticleSpacerBot"></div></div>'
    Array.from(newsArticleContentScrollable.getElementsByClassName('bbCodeSpoilerButton')).forEach(v => {
        v.onclick = () => {
            const text = v.parentElement.getElementsByClassName('bbCodeSpoilerText')[0]
            text.style.display = text.style.display === 'block' ? 'none' : 'block'
        }
    })
    // Imágenes con tope de alto, junto a su texto y ampliables (scnoticias.js, 1.16.12).
    if(typeof scPrepararNoticia === 'function'){
        scPrepararNoticia(newsArticleContentScrollable)
    }
    newsNavigationStatus.innerHTML = Lang.query('ejs.landing.newsNavigationStatus', {currentPage: index, totalPages: newsArr.length})
    newsContent.setAttribute('article', index-1)
}

/**
 * Load news information from the RSS feed specified in the
 * distribution index.
 */
async function loadNews(){

    const distroData = await DistroAPI.getDistribution()
    if(!distroData.rawDistribution.rss) {
        loggerLanding.debug('No RSS feed provided.')
        return null
    }

    const promise = new Promise((resolve, reject) => {
        
        const newsFeed = distroData.rawDistribution.rss
        const newsHost = new URL(newsFeed).origin + '/'
        $.ajax({
            url: newsFeed,
            success: (data) => {
                const items = $(data).find('item')
                const articles = []

                for(let i=0; i<items.length; i++){
                // JQuery Element
                    const el = $(items[i])

                    // Resolve date. Our feed publishes the day at 00:00 UTC, so no time.
                    const date = new Date(el.find('pubDate').text()).toLocaleDateString('es-ES', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC'})

                    // Our feed has no comments; show the count only if a feed sends one.
                    const nComments = el.find('slash\\:comments').text()
                    const comments = nComments ? nComments + (nComments === '1' ? ' comentario' : ' comentarios') : ''

                    // Fix relative links in content. Our feed (news.xml) only has a plain
                    // <description>; without this fallback every article showed empty.
                    let content = el.find('content\\:encoded').text()
                    if(!content.trim()){
                        content = el.find('description').text().split(/\n\s*\n/)
                            .map(p => '<p>' + sc$escapeHtml(p.trim()) + '</p>').join('')
                    }
                    let regex = /src="(?!http:\/\/|https:\/\/)(.+?)"/g
                    let matches
                    while((matches = regex.exec(content))){
                        content = content.replace(`"${matches[1]}"`, `"${newsHost + matches[1]}"`)
                    }

                    let link   = el.find('link').text()
                    let title  = el.find('title').text()
                    let author = el.find('dc\\:creator').text()

                    // Generate article.
                    articles.push(
                        {
                            link,
                            title,
                            date,
                            // Raw RFC date: initNews compares it with the cache (the Spanish one does not parse).
                            pubDate: el.find('pubDate').text(),
                            // 1.16.1 · <category>destacada</category>: the landing card shows it before the server notes
                            guid: el.find('guid').text().trim(),
                            destacada: el.find('category').toArray().some(c => $(c).text().trim().toLowerCase() === 'destacada'),
                            author,
                            content,
                            comments,
                            commentsLink: link + '#comments'
                        }
                    )
                }
                resolve({
                    articles
                })
            },
            timeout: 2500
        }).catch(err => {
            resolve({
                articles: null
            })
        })
    })

    return await promise
}
