/**
 * Pruebas de scskinmojang.js (cambiar la skin de una cuenta Microsoft desde el launcher).
 * Habla con un servidor falso en 127.0.0.1 que imita a api.minecraftservices.com; nunca toca la cuenta de nadie.
 *
 *   node tools/prueba-skin-premium.js
 */
const http = require('http')
const { subirSkin, quitarSkin, bajarPng, urlActiva } = require('../app/assets/js/scskinmojang')

let fallos = 0
const ok = (cond, nombre) => {
    console.log(`${cond ? 'OK   ' : 'FALLA'} ${nombre}`)
    if(!cond) fallos++
}

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 7)])
let modo = 'ok'
let ultima = null

const servidor = http.createServer((req, res) => {
    const trozos = []
    req.on('data', d => trozos.push(d))
    req.on('end', () => {
        ultima = { metodo: req.method, ruta: req.url, auth: req.headers.authorization, tipo: req.headers['content-type'] || '', cuerpo: Buffer.concat(trozos) }
        if(req.url === '/textura/abc') { res.writeHead(200); return res.end(png) }
        if(req.url === '/textura/enorme') { res.writeHead(200); return res.end(Buffer.alloc(40000)) }
        if(modo === 'caducada') { res.writeHead(401); return res.end('{"error":"UnauthorizedOperationException"}') }
        if(modo === 'limite') { res.writeHead(429, { 'Retry-After': '37' }); return res.end('{}') }
        if(modo === 'rechaza') { res.writeHead(400); return res.end('{"error":"BadRequest"}') }
        if(modo === 'caido') { res.writeHead(503); return res.end('<html>cloudflare</html>') }
        if(req.method === 'DELETE') { res.writeHead(204); return res.end() }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ id: 'x', name: 'Prueba', skins: [
            { state: 'INACTIVE', url: 'http://textures.minecraft.net/texture/viejo' },
            { state: 'ACTIVE', url: 'http://textures.minecraft.net/texture/nuevo', variant: 'SLIM' }] }))
    })
})

servidor.listen(0, '127.0.0.1', async () => {
    const local = servidor.address().port
    try {
        let r = await subirSkin({ token: 'TOKEN-FALSO', png, fino: true, local })
        ok(r.status === 200 && r.data.ok, 'subir: 200 ok')
        ok(r.data.url === 'https://textures.minecraft.net/texture/nuevo', 'subir: devuelve la textura ACTIVA por https')
        ok(ultima.metodo === 'POST' && ultima.ruta === '/minecraft/profile/skins', 'subir: POST /minecraft/profile/skins')
        ok(ultima.auth === 'Bearer TOKEN-FALSO', 'subir: lleva el token de la cuenta')
        ok(/^multipart\/form-data; boundary=/.test(ultima.tipo), 'subir: multipart')
        const txt = ultima.cuerpo.toString('latin1')
        ok(/name="variant"\r\n\r\nslim\r\n/.test(txt), 'subir: variant=slim para brazos finos')
        ok(/name="file"; filename="skin.png"\r\nContent-Type: image\/png/.test(txt), 'subir: campo file con la PNG')
        ok(ultima.cuerpo.includes(png), 'subir: los bytes de la PNG viajan enteros')

        await subirSkin({ token: 'T', png, fino: false, local })
        ok(/name="variant"\r\n\r\nclassic\r\n/.test(ultima.cuerpo.toString('latin1')), 'subir: variant=classic por defecto')

        r = await quitarSkin({ token: 'TOKEN-FALSO', local })
        ok(r.status === 200 && r.data.ok && r.data.url === null, 'quitar: 204 se da por hecho, sin textura')
        ok(ultima.metodo === 'DELETE' && ultima.ruta === '/minecraft/profile/skins/active', 'quitar: DELETE …/skins/active')

        modo = 'caducada'
        r = await subirSkin({ token: 'T', png, local })
        ok(r.data.error === 'ms_sesion', 'sesión caducada (401) → ms_sesion')
        modo = 'limite'
        r = await subirSkin({ token: 'T', png, local })
        ok(r.status === 429 && r.data.error === 'espera_minuto' && r.espera === 37, '429 → espera_minuto con los 37 s de Retry-After')
        modo = 'rechaza'
        r = await subirSkin({ token: 'T', png, local })
        ok(r.data.error === 'png_medida', '400 → png_medida')
        modo = 'caido'
        r = await subirSkin({ token: 'T', png, local })
        ok(r.data.error === 'servidor' && r.status === 500, '503 con HTML → servidor')
        modo = 'ok'

        r = await subirSkin({ token: 'T', png: Buffer.alloc(30000), local })
        ok(r.data.error === 'png_medida' && ultima.cuerpo.length < 20000, 'PNG de más de 24 KB: ni se envía')
        r = await subirSkin({ token: '', png, local })
        ok(r.data.error === 'png_medida', 'sin token: no se envía nada')
        r = await quitarSkin({ token: '', local })
        ok(r.data.error === 'ms_sesion', 'quitar sin token → ms_sesion')

        const b = await bajarPng('https://textures.minecraft.net/textura/abc', { local })
        ok(Buffer.isBuffer(b) && b.equals(png), 'bajarPng: baja la textura entera')
        ok(await bajarPng('https://textures.minecraft.net/textura/enorme', { local }) === null, 'bajarPng: más de 24 KB → null')
        ok(await bajarPng('https://evil.example.com/x.png') === null, 'bajarPng: otro host (sin modo local) → null, sin conectar')
        ok(await bajarPng('no es una url') === null, 'bajarPng: url rota → null')

        ok(urlActiva({ skins: [{ state: 'ACTIVE', url: 'https://evil.example.com/a' }] }) === null, 'urlActiva: ignora hosts que no son de Mojang')
        ok(urlActiva({}) === null, 'urlActiva: perfil sin skins → null')
    } catch(e){
        console.log('FALLA excepción', e)
        fallos++
    }
    servidor.close()
    console.log(fallos === 0 ? 'SKIN PREMIUM OK' : `${fallos} FALLAN`)
    process.exit(fallos === 0 ? 0 : 1)
})
