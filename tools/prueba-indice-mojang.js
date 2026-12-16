/**
 * The Mojang JSON files (version and asset index) must survive a launch without network.
 * Ticket #0340: helios stored them re-serialised, so their SHA1 never matched, they were downloaded on every launch
 * and any network cut ended in SC-03 "Failed to download 17 asset index" with the file already on disk.
 */
const assert = require('assert/strict')
const crypto = require('crypto')
const fs = require('fs')
const http = require('http')
const os = require('os')
const path = require('path')
const { MojangIndexProcessor } = require('../node_modules/helios-core/dist/dl/mojang/MojangIndexProcessor')

const sha1 = b => crypto.createHash('sha1').update(b).digest('hex')
// Spaces after the separators, like Mojang's own files
const original = Buffer.from('{"objects": {"icons/a.png": {"hash": "bdf48ef6b5d0d23bbb02e17d04865216179f510a", "size": 3665}}}')
const contenido = JSON.parse(original.toString())
const hash = { algo: 'sha1', value: sha1(original) }

async function main(){
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-indice-'))
    let peticiones = 0, cuerpo = original
    const servidor = http.createServer((_q, r) => { peticiones++; r.end(cuerpo) })
    await new Promise(ok => servidor.listen(0, '127.0.0.1', ok))
    const url = `http://127.0.0.1:${servidor.address().port}/17.json`
    const archivo = path.join(dir, 'assets', 'indexes', '17.json')
    const p = new MojangIndexProcessor(dir, '1.21.1')
    const leer = () => p.loadContentWithRemoteFallback(url, archivo, hash)
    try {
        // First launch: downloaded and stored byte for byte
        assert.deepEqual(await leer(), contenido)
        assert.equal(sha1(fs.readFileSync(archivo)), hash.value, 'the stored file keeps the official SHA1')
        // Second launch: nothing is downloaded again
        assert.deepEqual(await leer(), contenido)
        assert.equal(peticiones, 1)

        // A copy left by an older launcher (same content, other SHA1) is replaced while there is network
        fs.writeFileSync(archivo, JSON.stringify(contenido))
        assert.deepEqual(await leer(), contenido)
        assert.equal(sha1(fs.readFileSync(archivo)), hash.value)

        // A login page of a hotel or school network never replaces the good copy
        fs.writeFileSync(archivo, JSON.stringify(contenido))
        cuerpo = Buffer.from('<html>login</html>')
        assert.deepEqual(await leer(), contenido)
        cuerpo = Buffer.from('{"error": "blocked"}')
        assert.deepEqual(await leer(), contenido)
        assert.deepEqual(JSON.parse(fs.readFileSync(archivo, 'utf8')), contenido)

        // No network at all: the copy on disk is used
        servidor.closeAllConnections()
        await new Promise(ok => servidor.close(ok))
        assert.deepEqual(await leer(), contenido)
        // No network and a damaged or missing copy: still the known error, never an exception of another kind
        fs.writeFileSync(archivo, '{"objects": {"ico')
        assert.equal(await leer(), null)
        fs.rmSync(archivo)
        assert.equal(await leer(), null)
        console.log('OK')
    } finally {
        fs.rmSync(dir, { recursive: true, force: true })
    }
}
main().catch(e => { console.error(e); process.exit(1) })
