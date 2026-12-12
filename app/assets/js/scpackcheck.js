const fs = require('fs')
const crypto = require('crypto')
const path = require('path')

// Check the installed file independently of the downloader and its stat cache.
exports.verify = async function(server, directory){
    const file = path.join(directory, 'SC-Pack.zip')
    const pack = server.modules.find(m => m.getPath() === file)?.rawModule.artifact
    if(!pack || (await fs.promises.stat(file)).size !== pack.size){
        throw new Error('Missing or incomplete SC-Pack.zip')
    }
    const hash = crypto.createHash('md5')
    for await (const chunk of fs.createReadStream(file)){
        hash.update(chunk)
    }
    if(hash.digest('hex') !== pack.MD5.toLowerCase()){
        throw new Error('SC-Pack.zip does not match the signed distribution')
    }
}

exports.active = function(options){
    const lines = fs.readFileSync(options, 'utf8').split(/\r?\n/).filter(l => l.startsWith('resourcePacks:'))
    const list = lines.length === 1 ? JSON.parse(lines[0].slice(14)) : []
    if(list.at(-1) !== 'file/SC-Pack.zip' || list.indexOf('file/SC-Pack.zip') !== list.length - 1){
        throw new Error('SC-Pack.zip is not active at highest priority')
    }
}

// Minecraft uses the last entry. Preserve the last readable list and every unrelated setting.
exports.normalize = function(options){
    const raw = fs.readFileSync(options, 'utf8')
    const rows = raw.split(/\r?\n/)
    const packs = rows.filter(row => row.startsWith('resourcePacks:'))
    if(packs.length < 2){ return }
    const best = packs.reverse().find(row => {
        try {
            const values = JSON.parse(row.slice(14))
            return Array.isArray(values) && values.every(value => typeof value === 'string')
        } catch(_err){ return false }
    })
    const clean = rows.filter(row => !row.startsWith('resourcePacks:'))
    clean.splice(rows.indexOf(packs.at(-1)), 0, best || 'resourcePacks:[]')
    const tmp = options + '.sc-repair-' + process.pid
    fs.writeFileSync(tmp, clean.join(raw.includes('\r\n') ? '\r\n' : '\n'), { flag: 'wx' })
    try {
        fs.renameSync(tmp, options)
    } finally {
        fs.rmSync(tmp, { force: true })
    }
}

exports.ensureOrder = function(options, rewrite){
    try {
        exports.active(options)
    } catch(_err){
        rewrite()
    }
}
