// Check for the SC-03 ENOENT of 16-10: after the data folder changes, rebuilding the distribution with the new
// folders must point the Fabric version JSON at the new common folder. Run: node tools/prueba-carpeta-datos.js
const path = require('path')
const assert = require('node:assert/strict')
const { HeliosDistribution } = require('helios-core/common')

// Local sample: a build must not depend on the download server being reachable from GitHub.
const artifact = { size: 1, MD5: 'x', url: 'https://example.invalid/x' }
const raw = { version: '1.0.0', rss: '', servers: [{ id: 'S-1.21.1', name: 'S', description: '', version: '1', address: 'localhost:25565',
    minecraftVersion: '1.21.1', mainServer: true, autoconnect: false, modules: [{ id: 'net.fabricmc:fabric-loader:0.19.3', name: 'Fabric', type: 'Fabric', artifact,
        subModules: [{ id: '1.21.1-fabric-0.19.3', name: 'Fabric (version.json)', type: 'VersionManifest', artifact }] }] }] }

async function main(){
    // Every code unit of a file name must survive path compaction. A profile
    // change rebuilds the index with different roots and the same raw inputs.
    const files = ['título y música', 'e\u0301', '雪', '🎮', 'a'.repeat(120)]
        .map(name => 'config/fancymenu/assets/' + name + '.png')
    raw.servers[0].modules.push(...files.map(file => ({
        type: 'File', id: file, name: file, artifact: { ...artifact, path: file }
    })))
    const checkFiles = (distro, base) => {
        const server = distro.getMainServer()
        assert.deepEqual(server.modules.slice(1).map(m => m.getPath()),
            files.map(file => path.join(base, server.rawServer.id, file)))
        assert.deepEqual(server.rawServer.modules.slice(1).map(m => m.artifact.path), files)
    }
    const viejo = 'C:\\Users\\X\\AppData\\Roaming\\.helioslauncher'
    const nuevo = 'D:\\Servidor cobblemon'
    const DistroAPI = { commonDir: path.join(viejo, 'common'), instanceDir: path.join(viejo, 'instances') }
    DistroAPI.distribution = new HeliosDistribution(raw, DistroAPI.commonDir, DistroAPI.instanceDir)
    checkFiles(DistroAPI.distribution, DistroAPI.instanceDir)

    const rutaLoader = d => {
        const serv = d.getMainServer()
        const loader = serv.modules.find(m => m.rawModule.type === 'Fabric' || m.rawModule.type === 'ForgeHosted')
        const manifiesto = loader.subModules.find(m => m.rawModule.type === 'VersionManifest')
        return manifiesto.getPath()
    }
    console.log('antes:  ', rutaLoader(DistroAPI.distribution))

    // Same steps as scAlinearCarpetasDistro in landing.js
    const common = path.join(nuevo, 'common'), instancias = path.join(nuevo, 'instances')
    DistroAPI.commonDir = common
    DistroAPI.instanceDir = instancias
    DistroAPI.distribution = new HeliosDistribution(DistroAPI.distribution.rawDistribution, common, instancias)
    checkFiles(DistroAPI.distribution, instancias)

    const despues = rutaLoader(DistroAPI.distribution)
    console.log('después:', despues)
    if(!despues.startsWith(common)) { console.error('FALLO: sigue en la carpeta vieja'); process.exit(1) }
    console.log('OK')
}
main().catch(e => { console.error(e); process.exit(1) })
