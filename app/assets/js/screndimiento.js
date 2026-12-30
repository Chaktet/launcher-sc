/**
 * Performance helpers (1.9.0): automatic memory, PRO/LITE recommendation and the
 * one-click graphics presets. Pure functions plus small file edits; the UI lives
 * in settings.js / landing.js / overlay.js.
 */
const fs   = require('fs')
const os   = require('os')
const path = require('path')

const GB = 1073741824

// Electron reports KiB. Use reclaimable memory conservatively on macOS,
// without treating the entire file cache as unused RAM.
function memoriaDisponible(platform = process.platform, free = os.freemem(), read = fs.readFileSync, system = process.getSystemMemoryInfo){
    try {
        if(platform === 'linux'){
            const available = system?.().available
            if(Number.isFinite(available) && available > 0) return available * 1024
            const kb = /^MemAvailable:\s+(\d+)\s+kB/m.exec(read('/proc/meminfo', 'utf8'))
            if(kb) return Number(kb[1]) * 1024
        }
        if(platform === 'darwin' && system){
            const info = system()
            const unused = Number.isFinite(info.free) ? info.free * 1024 : free
            const reclaimable = Number.isFinite(info.purgeable) ? info.purgeable * 1024 : 0
            return Math.max(free, unused + reclaimable)
        }
    } catch(_e){
        // Fall back to the OS counter if Electron cannot query memory.
    }
    return free
}

function procesadores(){
    return os.availableParallelism?.() || os.cpus().length || 1
}

// Budget the heap separately from native libraries, the launcher and shared graphics.
// Keep the profile floor for loading resources, and report when it cannot fit safely.
function planRam(ram, totalBytes = os.totalmem(), availableBytes = memoriaDisponible(), cores = procesadores(), gpu = infoGpu()){
    const total = totalBytes / GB
    const available = Math.min(total, availableBytes / GB)
    const minimum = (ram?.minimum ?? 2048) / 1024
    const recommended = Math.max(minimum, (ram?.recommended ?? 4096) / 1024)
    const shared = gpu.integrada || /apple m\d|swiftshader|llvmpipe|radeon.*\b\d{3}m\b/i.test(gpu.renderer || '')
    const graphics = shared ? 1 : gpu.renderer ? 0 : 0.5
    const reserve = (total <= 8.5 ? 2.5 : 4) + graphics
    const spare = Math.min(total - reserve, available - 1.5 - graphics)
    const extra = cores >= 8 && !shared && gpu.renderer && total >= 16 ? 1 : 0
    const target = cores < 4 ? minimum : recommended + extra
    const max = Math.max(minimum, Math.floor(Math.min(target, spare) * 2) / 2)
    return { min: Math.min(1, max), max, pressure: spare < minimum }
}

function ramAutomatica(...args){
    return planRam(...args).max
}

/** "7G" / "5632M" in the format the config and the JVM use. */
function formatoJvm(gb){
    return gb % 1 === 0 ? gb + 'G' : Math.round(gb * 1024) + 'M'
}

/** "7 GB" / "5,5 GB" for the UI. */
function formatoGb(gb){
    return String(gb).replace('.', ',') + ' GB'
}

/** Profiles from heaviest to lightest. */
const NIVELES = ['pro', 'lite', 'superlite']

/**
 * Level of a profile by its id. «SuperLite» must be checked before «Lite»: the
 * rest of the launcher still treats any id containing «Lite» as a light profile
 * (docs/ARQUITECTURA.md), which is right for SUPER LITE too.
 *
 * @param {string} id Server id of the distribution.
 * @returns {'pro'|'lite'|'superlite'}
 */
function nivelDePerfil(id){
    const s = String(id || '')
    if(/superlite/i.test(s)){
        return 'superlite'
    }
    return /lite/i.test(s) ? 'lite' : 'pro'
}

let scGpuCache = null
/**
 * What the graphics card can do, read once through WebGL (renderer process).
 * maxTextura: the PRO and LITE packs build an 8192×8192 item atlas; a card that
 * cannot hold that texture shows broken items or crashes, SUPER LITE's atlas
 * is 2048 (measured 18-10). integrada: shares the PC's RAM (Intel UHD/Iris,
 * AMD «Radeon Graphics»/Vega iGPU): the atlas and the Pokémon textures come out
 * of the same RAM the game needs. Never throws: unknown = null / false.
 *
 * @returns {{maxTextura: number|null, renderer: string, integrada: boolean}}
 */
function infoGpu(){
    if(scGpuCache != null){
        return scGpuCache
    }
    let maxTextura = null
    let renderer = ''
    try {
        const c = document.createElement('canvas')
        const gl = c.getContext('webgl2') || c.getContext('webgl')
        if(gl){
            maxTextura = gl.getParameter(gl.MAX_TEXTURE_SIZE)
            const ext = gl.getExtension('WEBGL_debug_renderer_info')
            renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
            const lose = gl.getExtension('WEBGL_lose_context')
            if(lose){
                lose.loseContext()
            }
        }
    } catch(_e){
        // Sin WebGL (aceleración desactivada): se decide solo por RAM y núcleos.
    }
    const integrada = /(intel|uhd graphics|iris|hd graphics|radeon\(tm\) graphics|radeon graphics|vega \d+ graphics)/i.test(renderer)
        && !/\barc\b/i.test(renderer)
    scGpuCache = { maxTextura: typeof maxTextura === 'number' ? maxTextura : null, renderer, integrada }
    return scGpuCache
}

/**
 * Recommend by stable hardware capabilities. Temporary memory pressure
 * affects the heap, never the player's saved profile.
 * @returns {{nivel: 'pro'|'lite'|'superlite', lite: boolean, motivo: string}}
 *   lite = any light profile (older callers only knew PRO/LITE).
 */
function perfilRecomendado(totalBytes = os.totalmem(), nucleos = procesadores(), gpu = infoGpu()){
    const total = totalBytes / GB
    const r = (nivel, motivo) => ({ nivel, lite: nivel !== 'pro', motivo })
    if(gpu.maxTextura != null && gpu.maxTextura < 8192){
        return r('superlite', 'gpu')
    }
    if(nucleos < 4){
        return r('superlite', 'cpu')
    }
    if(total < 7){
        return r('superlite', 'ram')
    }
    if(/swiftshader|llvmpipe|software rasterizer|basic render driver/i.test(gpu.renderer || '')){
        return r('superlite', 'gpu')
    }
    if(gpu.integrada || /radeon.*\b\d{3}m\b/i.test(gpu.renderer || '')){
        return r(total < 9 ? 'superlite' : 'lite', 'gpu')
    }
    if(total < 10){
        return r('lite', 'ram')
    }
    if(nucleos < 6){
        return r('lite', 'cpu')
    }
    if(!gpu.renderer || /^(?:webgl|webkit webgl|unknown)$/i.test(gpu.renderer)){
        return r('lite', 'unknown')
    }
    return r('pro', '')
}

/**
 * The next lighter profile id in the distribution, or null when already on the
 * lightest one available.
 *
 * @param {string} id Current server id.
 * @param {Array<{rawServer: {id: string}}>} servers distribution.servers
 * @returns {string|null}
 */
function perfilMasLigero(id, servers){
    const actual = NIVELES.indexOf(nivelDePerfil(id))
    for(let i = actual + 1; i < NIVELES.length; i++){
        const s = (servers || []).find(x => nivelDePerfil(x.rawServer.id) === NIVELES[i])
        if(s != null){
            return s.rawServer.id
        }
    }
    return null
}

/**
 * Share the selection policy with first launch, including incomplete manifests.
 *
 * @param {Array<{rawServer: {id: string}}>} servers distribution.servers
 * @param {string} nivel Recommended level.
 * @returns {string|null} Server id.
 */
function perfilDisponible(servers, nivel = perfilRecomendado().nivel){
    return initialProfile(servers || [], null, nivel)
}

/**
 * Did this game session run out of memory? Reads the end of the instance's
 * latest.log, only if it was written after the session started (a log from an
 * earlier session must not trigger anything). Needs real memory evidence: a
 * resource pack failing for another reason (bad zip) is not a memory problem.
 * On 16-10 the pack was dropped because of an OutOfMemoryError while loading it,
 * and the error is in the same log.
 *
 * @param {string} instancia Instance directory of the profile.
 * @param {number} desde Session start (ms since epoch); 0 = do not check.
 * @returns {boolean}
 */
function cierrePorMemoria(instancia, desde = 0){
    let fd = null
    try {
        const ruta = path.join(instancia, 'logs', 'latest.log')
        const st = fs.statSync(ruta)
        if(desde > 0 && st.mtimeMs < desde){
            return false
        }
        const tam = Math.min(st.size, 512 * 1024)
        fd = fs.openSync(ruta, 'r')
        const b = Buffer.alloc(tam)
        fs.readSync(fd, b, 0, tam, st.size - tam)
        return /java\.lang\.OutOfMemoryError|Java heap space|GC overhead limit exceeded/i.test(b.toString('utf8'))
    } catch(_e){
        return false
    } finally {
        if(fd != null){
            try { fs.closeSync(fd) } catch(_e){ /* nada */ }
        }
    }
}

/**
 * options.txt values per preset (Minecraft 1.21.1 keys). The server caps the
 * view distance anyway, so "alto" mostly buys smoother far terrain.
 */
const CALIDADES = {
    bajo: {
        renderDistance: '5', simulationDistance: '5', graphicsMode: '0', particles: '2',
        entityShadows: 'false', biomeBlendRadius: '0', mipmapLevels: '0',
        renderClouds: '"false"', entityDistanceScaling: '0.75'
    },
    medio: {
        renderDistance: '10', simulationDistance: '8', graphicsMode: '1', particles: '1',
        entityShadows: 'true', biomeBlendRadius: '2', mipmapLevels: '2',
        renderClouds: '"fast"', entityDistanceScaling: '1.0'
    },
    alto: {
        renderDistance: '14', simulationDistance: '10', graphicsMode: '1', particles: '0',
        entityShadows: 'true', biomeBlendRadius: '3', mipmapLevels: '4',
        renderClouds: '"true"', entityDistanceScaling: '1.25'
    }
}

/** Edits key:value lines keeping the file's line endings and everything else. */
function editarLineas(ruta, separador, valores){
    const raw = fs.existsSync(ruta) ? fs.readFileSync(ruta, 'utf8') : ''
    const eol = raw.includes('\r\n') ? '\r\n' : '\n'
    const lineas = raw.split(/\r?\n/)
    while(lineas.length > 0 && lineas[lineas.length - 1].trim() === ''){
        lineas.pop()
    }
    for(const [clave, valor] of Object.entries(valores)){
        const i = lineas.findIndex(l => l.startsWith(clave + separador))
        if(i >= 0){
            lineas[i] = clave + separador + valor
        } else {
            lineas.push(clave + separador + valor)
        }
    }
    const tmp = ruta + '.sc-tmp'
    fs.mkdirSync(path.dirname(ruta), { recursive: true })
    fs.writeFileSync(tmp, lineas.join(eol) + eol)
    fs.renameSync(tmp, ruta)
}

/**
 * Writes a preset into the instance. Must only run with the game closed
 * (Minecraft rewrites options.txt on exit and would undo it).
 * "bajo" also turns shaders off; the other presets leave the shader choice
 * alone. Returns false when options.txt does not exist yet (first launch
 * still pending), so the caller keeps the preset pending.
 *
 * @param {string} instancia Instance directory of the profile.
 * @param {'bajo'|'medio'|'alto'} nivel
 * @returns {boolean} True if written.
 */
function aplicarCalidad(instancia, nivel){
    const valores = CALIDADES[nivel]
    if(valores == null){
        throw new Error('Calidad desconocida: ' + nivel)
    }
    const opciones = path.join(instancia, 'options.txt')
    if(!fs.existsSync(opciones)){
        return false
    }
    editarLineas(opciones, ':', valores)
    if(nivel === 'bajo'){
        const iris = path.join(instancia, 'config', 'iris.properties')
        if(fs.existsSync(iris)){
            editarLineas(iris, '=', { enableShaders: 'false' })
        }
    }
    return true
}

/**
 * Shader packs we ship, in order of preference: PRO gets Complementary Reimagined,
 * LITE and SUPER LITE only carry superDuperVanilla.
 */
const SHADERS_POR_DEFECTO = [/^ComplementaryReimagined.*\.zip$/i, /^superDuperVanilla.*\.zip$/i]

/**
 * Gives Iris a shader pack to toggle when the player never picked one.
 *
 * Iris' K key only flips enableShaders; with an empty shaderPack it alternates
 * between «Cambiados los shaders a (off)» and «Shaders desactivados» and nothing
 * changes on screen. When the instance has no pack selected, this selects our
 * default one and leaves shaders OFF (nobody loses FPS); K then really turns it
 * on and off. A pack the player chose (even a missing one) is never touched.
 * Must run with the game closed (Iris rewrites iris.properties when toggling).
 *
 * @param {string} instancia Instance directory of the profile.
 * @returns {string|null} The pack written, or null if nothing changed.
 */
function shaderPorDefecto(instancia){
    const carpeta = path.join(instancia, 'shaderpacks')
    if(!fs.existsSync(carpeta)){
        return null
    }
    const zips = fs.readdirSync(carpeta)
    let pack = null
    for(const patron of SHADERS_POR_DEFECTO){
        pack = zips.find(f => patron.test(f)) || null
        if(pack != null){
            break
        }
    }
    if(pack == null){
        return null
    }
    const iris = path.join(instancia, 'config', 'iris.properties')
    if(fs.existsSync(iris)){
        const linea = fs.readFileSync(iris, 'utf8').split(/\r?\n/).find(l => l.startsWith('shaderPack='))
        const actual = linea == null ? '' : linea.slice('shaderPack='.length).trim()
        // Iris treats "(internal)" the same as empty: no pack.
        if(actual !== '' && actual !== '(internal)'){
            return null
        }
    }
    editarLineas(iris, '=', { enableShaders: 'false', shaderPack: pack })
    return pack
}

// A profile is also a separate Minecraft instance. Adapt workloads in the selected
// instance after first setup so a hardware change never hides saves, mods or controls.
function initialProfile(servers, previous, recommendation){
    const ids = servers.map(s => s.rawServer.id)
    if(ids.includes(previous)){
        return previous
    }
    const target = recommendation || perfilRecomendado().nivel
    const match = ids.find(id => nivelDePerfil(id) === target)
    if(match != null){
        return match
    }
    // Prefer the next lighter available profile if the manifest omits the target.
    const order = NIVELES.slice(NIVELES.indexOf(target) + 1)
        .concat(NIVELES.slice(0, NIVELES.indexOf(target)).reverse())
    for(const tier of order){
        const id = ids.find(id => nivelDePerfil(id) === tier)
        if(id != null){
            return id
        }
    }
    return ids[0] ?? null
}

// Legacy versions populated all profiles on startup. Protect any existing installation
// and any non-default configuration, including choices made without launching the game.
function inheritDisabled(source, target, server, instances){
    if(!target || target.visited === true || !server || target.id !== server.rawServer.id){
        return
    }
    target.visited = true
    if(!source?.mods || !target.mods || source.id === target.id){
        return
    }
    const dir = path.join(instances, target.id)
    if(['options.txt', 'logs', 'saves'].some(name => fs.existsSync(path.join(dir, name)))){
        return
    }
    const defaults = new Map()
    for(const mod of server.modules){
        const requirement = mod.getRequired()
        if(!requirement.value){
            defaults.set(mod.getVersionlessMavenIdentifier(), requirement.def)
        }
    }
    const entries = Object.entries(target.mods)
    if(entries.some(([key, value]) => typeof value !== 'boolean' || defaults.get(key) !== value)){
        return
    }
    for(const [key, enabled] of entries){
        if(enabled && Object.hasOwn(source.mods, key) && source.mods[key] === false){
            target.mods[key] = false
        }
    }
}

// Window dimensions are numbers in the game argument list. Only JVM flags are strings.
function enableJvmFlag(args, key){
    if(!args.some(arg => typeof arg === 'string' && arg.startsWith(key + '='))){
        args.unshift(key + '=true')
    }
}

function adaptiveJvm(args, total = os.totalmem(), free = memoriaDisponible(), cores = procesadores(), gpu = infoGpu()){
    // Leave explicit player arguments intact. Bound texture uploads on shared graphics,
    // slow CPUs and machines with little headroom, including users who already run PRO.
    const tier = perfilRecomendado(total, cores, gpu).nivel
    if(tier !== 'pro' || free < 5 * GB){
        enableJvmFlag(args, '-Dsc.memoria.shared')
    }
}

module.exports = { initialProfile, inheritDisabled, adaptiveJvm, enableJvmFlag, planRam, memoriaDisponible, ramAutomatica, formatoJvm, formatoGb, perfilRecomendado, aplicarCalidad, CALIDADES, shaderPorDefecto,
    NIVELES, nivelDePerfil, infoGpu, perfilMasLigero, perfilDisponible, cierrePorMemoria }
