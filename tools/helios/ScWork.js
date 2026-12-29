'use strict'

const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

const roots = new WeakMap()
const OWNER = 'SC Launcher temporary files v1\n'
const record = /^(part|tmp)-([1-9]\d{0,9})-([0-9a-f]{32})$/
const key = value => crypto.createHash('sha256').update(value).digest('hex').slice(0,32)
const slot = asset => key(JSON.stringify([path.resolve(asset.path), asset.algo, asset.hash, asset.size]))
const inside = (root, file) => {
    const rel = path.relative(root, file)
    return rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

function gone(pid){
    // No signals are sent. Keep work owned by another active or inaccessible process.
    if(pid === process.pid) return true
    try {
        process.kill(pid, 0)
        return false
    } catch(e){
        return e.code === 'ESRCH'
    }
}

async function regular(file){
    const info = await fs.promises.lstat(file).catch(() => null)
    return info?.isFile() && info.nlink === 1
}

async function prepareRoot(parent, profile, assets){
    const dir = path.join(parent, '.sc-transfer-v1-' + key(profile))
    const marker = path.join(dir, 'owner')
    let info = await fs.promises.lstat(dir).catch(e => {
        if(e.code !== 'ENOENT') throw e
    })
    if(!info){
        if(!assets.length) return
        await fs.promises.mkdir(parent, { recursive: true })
        await fs.promises.mkdir(dir)
        await fs.promises.writeFile(marker, OWNER, { flag: 'wx' })
        info = await fs.promises.lstat(dir)
    }
    if(!info.isDirectory() || !await regular(marker) || (await fs.promises.stat(marker)).size !== OWNER.length
            || await fs.promises.readFile(marker, 'utf8') !== OWNER){
        // Leave an unrelated directory alone. The transfer can still use a sibling
        // temporary file, including after an interruption while creating the marker.
        return
    }
    const wanted = new Set()
    for(const asset of assets){
        roots.set(asset, dir)
        if(asset.hash && asset.size >= 4194304) wanted.add(slot(asset))
    }
    // Only exact SC names under our marked directory, never unknown files, links or subdirectories.
    const dead = new Map()
    for(const name of await fs.promises.readdir(dir)){
        const match = record.exec(name)
        if(!match) continue
        const [, kind, owner, id] = match
        if(!dead.has(owner)) dead.set(owner, gone(Number(owner)))
        if(!dead.get(owner)) continue
        const prior = path.join(dir, name)
        if(!await regular(prior)) continue
        if(kind === 'part' && wanted.has(id)){
            const next = path.join(dir, 'part-' + process.pid + '-' + id)
            if(prior === next) continue
            // Never replace an unknown path. Older workers can each have a partial.
            const existing = await fs.promises.lstat(next).catch(e => {
                if(e.code !== 'ENOENT') throw e
            })
            if(!existing){
                await fs.promises.rename(prior, next)
                continue
            }
            if(!existing.isFile() || existing.nlink !== 1) continue
            if((await fs.promises.stat(prior)).size > existing.size){
                await fs.promises.rename(prior, next)
                continue
            }
        }
        await fs.promises.unlink(prior)
    }
}

// Called at validation time even for a warm launch. One namespace per installation and
// volume, under the launcher's single-instance lock. No filenames come from ZIP entries.
async function prepare(assets, common, instances, profile){
    const groups = new Map([[instances, []], [common, []]])
    for(const asset of assets){
        const root = inside(instances, asset.path) ? instances : inside(common, asset.path) ? common : null
        if(root) groups.get(root).push(asset)
    }
    for(const [root, pending] of groups){
        try {
            await prepareRoot(root, profile, pending)
        } catch(e){
            // A locked or missing stale file must not keep a verified install offline.
            if(!['ENOENT', 'EEXIST', 'EBUSY', 'EACCES', 'EPERM', 'ENOTDIR'].includes(e.code)) throw e
        }
    }
}

function temporary(asset){
    const dir = roots.get(asset) || path.dirname(asset.path)
    return path.join(dir, 'tmp-' + process.pid + '-' + crypto.randomBytes(16).toString('hex'))
}

function partial(asset){
    const dir = roots.get(asset)
    // Standalone archive checks have no launcher instance.
    return dir ? path.join(dir, 'part-' + process.pid + '-' + slot(asset)) : asset.path + '.sc-' + asset.hash + '.part'
}

module.exports = { prepare, temporary, partial, managed: asset => roots.has(asset) }
