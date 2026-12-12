const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const ui = require('../app/assets/js/sclive')
const folder = path.resolve(__dirname, '../servidor/ui')
const data = JSON.parse(fs.readFileSync(path.join(folder, 'layout.json')))
ui.validate(data)
for(const hash of ui.assets(data)){
    const png = fs.readFileSync(path.join(folder, hash + '.png'))
    if(png.length > 2097152 || crypto.createHash('sha256').update(png).digest('hex') !== hash){
        throw new Error('Invalid UI asset')
    }
}
const key = process.env.SC_LAUNCHER_KEY || path.join(require('os').homedir(), '.sc-secrets/launcher-ed25519.pem')
const signature = crypto.sign(null, ui.bytes(data), fs.readFileSync(key)).toString('base64')
const packet = { data, signature }
ui.verify(packet)
const output = JSON.stringify(packet)
if(Buffer.byteLength(output) > 32768){ throw new Error('Layout exceeds 32 KiB') }
fs.writeFileSync(path.join(folder, 'current.json'), output)
console.log('Signed UI revision', data.revision)
