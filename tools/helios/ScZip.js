// Byte-range reads for initial menu files and for incremental resource pack updates.
// Archive names never become destination paths. Only the signed distribution supplies those.
'use strict'
const fs = require('fs')
const crypto = require('crypto')
const path = require('path')
const https = require('https')
const zlib = require('zlib')
const Work = require('./ScWork')

const MB = 1024 * 1024
const MAX_DIRECTORY = 14 * MB
const FOOTER = 98
const HOST = 'https://descargas.servidorcobblemon.es'
const DISPATCH = new https.Agent({ keepAlive: true, maxSockets: 4, maxFreeSockets: 2 })

function requireValue(ok){
    if(!ok){
        throw new Error('SC: unsupported archive or incomplete range')
    }
}

// Fail closed on redirects, content encoding and whole-file replies to partial requests.
function read(url, start, length, size = null){
    return new Promise((resolve, reject) => {
        const address = new URL(url)
        requireValue([HOST, 'https://directo.servidorcobblemon.es'].includes(address.origin)
            && !address.username && !address.password && !address.hash)
        const range = start === 'suffix' ? '-' + length : start + '-' + (start + length - 1)
        const headers = { 'Accept-Encoding': 'identity' }
        if(start != null){
            headers.Range = 'bytes=' + range
        }
        const req = https.get(address, { headers, agent: DISPATCH }, res => {
            try {
                requireValue(!res.headers['content-encoding'] || res.headers['content-encoding'] === 'identity')
                if(start != null){
                    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers['content-range'])
                    requireValue(res.statusCode === 206 && match)
                    const total = Number(match[3])
                    requireValue(Number.isSafeInteger(total) && total >= length && total <= 2048 * MB
                        && (size == null || size === total) && Number(match[2]) < total
                        && Number(match[1]) === (start === 'suffix' ? total - length : start)
                        && Number(match[2]) - Number(match[1]) + 1 === length)
                    size = total
                } else {
                    requireValue(res.statusCode === 200)
                }
                const dest = Buffer.allocUnsafe(length)
                let pos = 0
                res.on('error', reject)
                res.on('aborted', () => reject(new Error('SC: truncated response')))
                res.on('data', chunk => {
                    if(pos + chunk.length > dest.length){
                        res.destroy(new Error('SC: response too large'))
                    } else {
                        chunk.copy(dest, pos)
                        pos += chunk.length
                    }
                })
                res.on('end', () => {
                    if(!res.complete || (start != null && pos !== length)){
                        reject(new Error('SC: incomplete response'))
                    } else {
                        resolve({ bytes: dest.subarray(0, pos), size })
                    }
                })
            } catch(e){
                res.destroy()
                reject(e)
            }
        })
        const timer = setTimeout(() => req.destroy(new Error('SC: range deadline')), length > MB ? 90000 : 15000)
        req.on('close', () => clearTimeout(timer))
        req.setTimeout(12000, () => req.destroy(new Error('SC: no response')))
        req.on('error', reject)
    })
}

function footer(tail, size){
    requireValue(tail.length === FOOTER && tail.readUInt32LE(76) === 0x06054b50 &&
        tail.readUInt16LE(96) === 0 && tail.readUInt32LE(80) === 0)
    const start = tail.readUInt32LE(92)
    const length = tail.readUInt32LE(88)
    let count = tail.readUInt16LE(86)
    if(count === 65535){
        requireValue(tail.readUInt32LE(0) === 0x06064b50 && tail.readUInt32LE(56) === 0x07064b50
            && Number(tail.readBigUInt64LE(48)) === start && Number(tail.readBigUInt64LE(40)) === length)
        count = Number(tail.readBigUInt64LE(32))
    }
    requireValue(count > 0 && count <= 120000 && length <= MAX_DIRECTORY && length >= count * 46
        && start >= 30 && [22, FOOTER].includes(size - start - length))
    return { start, count, length }
}

function records(dir, { start, count, length }){
    let pos = 0
    const entries = []
    for(let i = 0; i < count; i++){
        requireValue(pos + 46 <= length && dir.readUInt32LE(pos) === 0x02014b50)
        const n = dir.readUInt16LE(pos + 28)
        const next = pos + 46 + n + dir.readUInt16LE(pos + 30) + dir.readUInt16LE(pos + 32)
        requireValue(n > 0 && n <= 2048 && next <= length && !(dir.readUInt16LE(pos + 8) & 1))
        const offset = dir.readUInt32LE(pos + 42)
        const packed = dir.readUInt32LE(pos + 20)
        const size = dir.readUInt32LE(pos + 24)
        const method = dir.readUInt16LE(pos + 10)
        const name = dir.toString('utf8', pos + 46, pos + 46 + n)
        const crc = dir.readUInt32LE(pos + 16)
        requireValue(offset + 30 + n + packed <= start)
        entries.push({ name, offset, size, packed, method, crc, stamp: dir.readUInt32LE(pos + 12) })
        pos = next
    }
    requireValue(pos === length)
    entries.sort((a,b) => a.offset - b.offset)
    for(let i = 0; i < entries.length; i++){
        const entry = entries[i]
        entry.end = entries[i+1]?.offset ?? start
        requireValue(entry.end >= entry.offset + 30 + entry.packed)
    }
    return entries
}

async function directory(url, size, fetch){
    const last = await fetch(url, 'suffix', FOOTER, size)
    const spec = footer(last.bytes, last.size)
    const dir = await fetch(url, spec.start, last.size - spec.start, last.size)
    return { entries: records(dir.bytes, spec), bytes: dir.bytes, total: last.size }
}

async function local(file, start, length){
    const bytes = Buffer.allocUnsafe(length)
    let pos = 0
    while(pos < length){
        const result = await file.read(bytes, pos, length - pos, start + pos)
        requireValue(result.bytesRead > 0)
        pos += result.bytesRead
    }
    return bytes
}

async function localDirectory(file){
    const size = (await file.stat()).size
    requireValue(size > FOOTER && size < 2048 * MB)
    const spec = footer(await local(file, size - FOOTER, FOOTER), size)
    return records(await local(file, spec.start, spec.length), spec)
}

// Only use regular files from our signed menu tree. Ignore custom or disabled paths.
function menus(server){
    const result = new Map()
    for(const mod of server?.modules || []){
        const raw = mod.rawModule
        const a = raw?.artifact
        if(raw?.type === 'File' && /^(config\/fancymenu|emotes)\//.test(a?.path)
            && a.size > 0 && a.size <= 4 * MB && /^[a-f0-9]{32}$/i.test(a.MD5)){
            result.set(path.resolve(mod.getPath()), a)
        }
    }
    return result
}

function unpack(chunk, record, base){
    const p = record.offset - base
    requireValue(chunk.readUInt32LE(p) === 0x04034b50 && chunk.readUInt16LE(p + 8) === record.method)
    const data = p + 30 + chunk.readUInt16LE(p + 26) + chunk.readUInt16LE(p + 28)
    requireValue(data + record.packed <= record.end - base)
    const raw = chunk.subarray(data, data + record.packed)
    requireValue(record.method === 0 || record.method === 8)
    return record.method === 0 ? raw : zlib.inflateRawSync(raw, { maxOutputLength: record.size })
}

async function put(asset, bytes){
    requireValue(bytes.length === asset.size && crypto.createHash('md5').update(bytes).digest('hex') === asset.hash)
    const tmp = Work.temporary(asset)
    await fs.promises.mkdir(path.dirname(asset.path), { recursive:true })
    const out = await fs.promises.open(tmp, 'wx')
    try {
        try {
            await out.writeFile(bytes)
        } finally {
            await out.close()
        }
        await fs.promises.rename(tmp, asset.path)
    } catch(e){
        await fs.promises.unlink(tmp).catch(() => {})
        throw e
    }
}

// Limit both overfetch and peak memory. Never download this archive in full.
function batches(entries){
    const groups = []
    for(const entry of entries){
        let group = groups.at(-1)
        const gap = group ? entry.offset - group.end : 0
        if(!group || gap > 16384 || group.waste + gap > 65536 || entry.end - group.start > 8 * MB){
            group = { start: entry.offset, end: entry.offset, entries: [], waste: 0 }
            groups.push(group)
        }
        group.waste += entry.offset - group.end
        group.end = entry.end
        group.entries.push(entry)
    }
    return groups.filter(g => g.entries.length >= 3)
}

async function bootstrap(server, assets, done, fetch = read){
    if(assets.length < 96){
        return
    }
    const known = menus(server)
    const needed = new Map()
    for(const asset of assets){
        const a = known.get(path.resolve(asset.path))
        if(a && a.MD5 === asset.hash && a.size === asset.size && asset.algo === 'md5'){
            needed.set('overrides/' + a.path, asset)
        }
    }
    if(needed.size < 96){
        return
    }
    const { mrpack } = JSON.parse((await fetch(HOST + '/descargas.json', null, 8192)).bytes.toString('utf8'))
    requireValue(typeof mrpack === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}$/.test(mrpack))
    const url = HOST + '/ServidorCobblemon-' + mrpack + '.mrpack'
    const { entries, total } = await directory(url, null, fetch)
    const wanted = entries.filter(entry => {
        const target = needed.get(entry.name)
        if(!target || entry.size !== target.size || entry.end - entry.offset > 5 * MB){
            return false
        }
        entry.asset = target
        needed.delete(entry.name)
        return true
    })
    const groups = batches(wanted)
    let mismatches = 0
    for(const group of groups.slice(0, 72)){
        const bytes = (await fetch(url, group.start, group.end - group.start, total)).bytes
        for(let i = 0; i < group.entries.length; i += 6){
            await Promise.all(group.entries.slice(i, i + 6).map(async entry => {
                try {
                    await put(entry.asset, unpack(bytes, entry, group.start))
                    done(entry.asset)
                } catch(_e){
                    mismatches++
                }
            }))
            if(mismatches > 12){
                return
            }
        }
    }
}

function spans(previous, next){
    const index = new Map(previous.map(e => [e.name, e]))
    const gaps = []
    let lastRemote = -1
    const sources = next.map((entry, i) => {
        const old = index.get(entry.name)
        if(old && old.crc === entry.crc && old.size === entry.size && old.stamp === entry.stamp
            && old.method === entry.method && old.packed === entry.packed && old.end - old.offset === entry.end - entry.offset){
            return old
        }
        if(lastRemote >= 0 && lastRemote + 1 < i){
            gaps.push({ start: lastRemote + 1, end: i, cost: entry.offset - next[lastRemote].end })
        }
        lastRemote = i
        return null
    })
    // Keep the largest local islands when a profile switch changes scattered textures.
    // The network budget below is checked before reading any of the resulting spans.
    if(gaps.length >= 24){
        gaps.sort((a, b) => a.cost - b.cost)
        for(const gap of gaps.slice(0, gaps.length - 23)){
            sources.fill(null, gap.start, gap.end)
        }
    }
    const plan = []
    for(const [i, entry] of next.entries()){
        const reusable = sources[i]
        const offset = (reusable || entry).offset
        const prior = plan.at(-1)
        const length = entry.end - entry.offset
        if(prior && prior.local === !!reusable && prior.offset + prior.length === offset){
            prior.length += length
        } else {
            plan.push({ local: !!reusable, offset, length })
        }
    }
    return plan
}

// SC Menus changes version folders on each release. A prior jar is only a
// read-only source of matching records. Never use ZIP names to locate a mod.
const VERSION = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/
function isMenuJar(asset){
    const version = path.basename(path.dirname(asset.path))
    return VERSION.test(version)
        && path.basename(asset.path) === 'sc_menus_cliente-' + version + '.jar'
        && path.basename(path.dirname(path.dirname(asset.path))) === 'sc_menus_cliente'
        && asset.url.split('?')[0].endsWith('/fabricmods/required/sc-menus-cliente-' + version + '.jar')
}

async function priorMenu(file){
    const root = path.dirname(path.dirname(file))
    const folder = fs.lstatSync(root, { throwIfNoEntry: false })
    if(!folder?.isDirectory()){
        return null
    }
    const versions = []
    const children = await fs.promises.opendir(root)
    let count = 0
    for await (const item of children){
        if(++count > 2048){
            return null
        }
        if(item.isDirectory() && VERSION.test(item.name)){
            versions.push(item.name)
        }
    }
    // Some versions have already been cleaned up. Try the newest installed
    // candidates without scanning another mod, following links or removing old files.
    versions.sort((a,b) => b.localeCompare(a, 'en', { numeric: true }))
    for(const version of versions.slice(0, 32)){
        const candidate = path.join(root, version, 'sc_menus_cliente-' + version + '.jar')
        const info = fs.lstatSync(candidate, { throwIfNoEntry: false })
        if(info?.isFile() && info.size >= 8 * MB && info.size < 2048 * MB){
            return candidate
        }
    }
    return null
}

function canUpdate(asset){
    return resumable(asset) && asset.size >= 8 * MB && (path.basename(asset.path) === 'SC-Pack.zip'
        || (path.basename(path.dirname(asset.path)) === 'resourcepacks' && asset.path.endsWith('.zip'))
        || isMenuJar(asset))
}

async function delta(asset, progress, fetch = read, distribution){
    if(!canUpdate(asset)){
        return false
    }
    const tmp = Work.temporary(asset)
    let source
    let dest
    let pending = false
    try {
        let base = asset.path
        let before = fs.lstatSync(base, { throwIfNoEntry: false })
        if(!before && isMenuJar(asset)){
            const prior = await priorMenu(asset.path)
            if(!prior){
                return false
            }
            base = prior
            before = fs.lstatSync(base, { throwIfNoEntry: false })
        }
        if(!before && path.basename(asset.path) === 'SC-Pack.zip'){
            // Only the same named pack in another signed profile can seed a new instance.
            find: for(const server of distribution?.servers || []){
                for(const mod of server.modules){
                    if(mod.rawModule?.type !== 'File' || mod.rawModule.artifact?.path !== 'resourcepacks/SC-Pack.zip'){
                        continue
                    }
                    const candidate = mod.getPath()
                    const info = fs.lstatSync(candidate, { throwIfNoEntry: false })
                    if(info?.isFile() && info.size >= 8 * MB && info.size < 2048 * MB){
                        base = candidate
                        before = info
                        break find
                    }
                }
            }
        }
        if(!before?.isFile() || before.size < 8 * MB || before.size >= 2048 * MB){
            return false
        }
        source = await fs.promises.open(base, 'r')
        const prev = await localDirectory(source)
        const next = await directory(asset.url, asset.size, fetch)
        const plan = spans(prev, next.entries)
        const remote = plan.filter(p => !p.local)
        const network = remote.reduce((n,p) => n + p.length, next.bytes.length + FOOTER)
        requireValue(remote.length <= 24 && network < asset.size * 0.78 && plan.length < 4096)
        const digest = crypto.createHash('md5')
        await fs.promises.mkdir(path.dirname(asset.path), { recursive: true })
        dest = await fs.promises.open(tmp, 'wx')
        pending = true
        let written = 0
        const append = async bytes => {
            let pos = 0
            while(pos < bytes.length){
                const result = await dest.write(bytes, pos, bytes.length - pos)
                requireValue(result.bytesWritten > 0)
                pos += result.bytesWritten
            }
            digest.update(bytes)
            written += bytes.length
            progress(written, true)
        }
        for(const part of plan){
            const cap = part.local ? MB : 8 * MB
            for(let i = 0; i < part.length; i += cap){
                const length = Math.min(cap, part.length - i)
                const offset = part.offset + i
                await append(part.local ? await local(source, offset, length)
                    : (await fetch(asset.url, offset, length, asset.size)).bytes)
            }
        }
        await append(next.bytes)
        requireValue(written === asset.size && digest.digest('hex') === asset.hash)
        await dest.close()
        await source.close()
        const current = await fs.promises.lstat(base)
        if(base !== asset.path){
            requireValue(!fs.lstatSync(asset.path, { throwIfNoEntry: false }))
        }
        requireValue(current.ino === before.ino && current.size === before.size && current.mtimeMs === before.mtimeMs)
        await fs.promises.rename(tmp, asset.path)
        pending = false
        return true
    } finally {
        await dest?.close().catch(() => {})
        await source?.close().catch(() => {})
        if(pending){
            await fs.promises.unlink(tmp).catch(() => {})
        }
    }
}

function resumable(asset){
    return asset.algo === 'md5' && /^[a-f0-9]{32}$/i.test(asset.hash)
        && Number.isSafeInteger(asset.size) && asset.size >= 4 * MB && asset.size <= 2048 * MB
        && /^https:\/\/(?:descargas|directo)\.servidorcobblemon\.es\/launcher\/servers\//.test(asset.url)
}

// Only committed blocks from this exact signed artifact are reusable. The original
// file stays intact until the full digest matches, even after a process termination.
const partialPath = Work.partial

async function clearPartial(asset){
    await fs.promises.unlink(partialPath(asset)).catch(() => {})
}

async function resume(asset, progress, fetch = read){
    const tmp = partialPath(asset)
    await fs.promises.mkdir(path.dirname(asset.path), { recursive: true })
    const previous = await fs.promises.lstat(tmp).catch(e => {
        if(e.code !== 'ENOENT'){
            throw e
        }
        return null
    })
    requireValue(!previous || (previous.isFile() && previous.nlink === 1))
    if(previous && previous.size > asset.size){
        await fs.promises.unlink(tmp)
        return false
    }
    let offset = previous?.size || 0
    const out = await fs.promises.open(tmp, previous ? 'r+' : 'wx+')
    const digest = crypto.createHash('md5')
    try {
        for(let i = 0; i < offset; i += MB){
            digest.update(await local(out, i, Math.min(MB, offset - i)))
        }
        progress(offset, offset > 0)
        let retries = 0
        while(offset < asset.size){
            const length = Math.min(4 * MB, asset.size - offset)
            let block
            try {
                block = (await fetch(asset.url, offset, length, asset.size)).bytes
                requireValue(block.length === length)
            } catch(e){
                if(!offset || ++retries > 2){
                    throw e
                }
                continue
            }
            const result = await out.write(block, 0, length, offset)
            requireValue(result.bytesWritten === length)
            digest.update(block)
            offset += length
            progress(offset)
        }
        requireValue((await out.stat()).size === asset.size)
    } finally {
        await out.close()
        if(!offset){
            await clearPartial(asset)
        }
    }
    if(digest.digest('hex') !== asset.hash){
        await fs.promises.unlink(tmp)
        return false
    }
    await fs.promises.rename(tmp, asset.path)
    return true
}

async function update(asset, progress, fetch = read, distribution){
    if(!resumable(asset)){
        return false
    }
    if(canUpdate(asset) && !fs.existsSync(partialPath(asset))){
        try {
            if(await delta(asset, progress, fetch, distribution)){
                return true
            }
        } catch(_e){
            progress(0)
        }
    }
    try {
        if(await resume(asset, progress, fetch)){
            return true
        }
    } catch(_e){
        // Proxies may reject Range. Keep the partial for the next launch and use
        // the launcher's normal downloader, which also supports the alternate host.
    }
    progress(0)
    return false
}

module.exports = { bootstrap, clearPartial, delta, menus, read, resume, resumable, update }
