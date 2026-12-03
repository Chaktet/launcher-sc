#!/usr/bin/env node
// cambia_mods.js · cambia varios mods de los perfiles de PC de un distribution.json en un solo paso (03-12-2026, plan
// docs/PLAN-OPTIMIZACION-2026-12.md). Cada cambio: `quita` = regex sobre el nombre del jar publicado; `pon` = jar local
// nuevo (o null para quitar el mod). El módulo nuevo conserva el sitio, el nombre, el «required» y la carpeta
// (required/optionalon/optionaloff) del que sustituye; un `pon` sin módulo previo se añade en required/ al final.
// SUPER LITE usa la carpeta de LITE (como sc-memoria-cliente y sc-gts-cliente).
// Seguro de repetir: si el módulo ya apunta al jar nuevo con el mismo MD5, no cambia nada.
// Uso: node cambia_mods.js <distribution in> <cambios.json> <distribution out> [<subidas.txt>]
//   cambios.json: [{ "quita": "^sodium-fabric-", "pon": "E:/.../sodium-fabric-0.8.13+mc1.21.1.jar", "perfiles": ["PRO","LITE","SUPERLITE"] }]
//   subidas.txt: una línea «<carpeta relativa a launcher/>\t<jar local>» por cada jar que hay que subir (sin repetir).
'use strict'
const fs = require('fs'), path = require('path'), crypto = require('crypto')
const [entrada, cambiosF, salida, subidasF] = process.argv.slice(2)
if (!entrada || !cambiosF || !salida) { console.error('uso: node cambia_mods.js <in.json> <cambios.json> <out.json> [subidas.txt]'); process.exit(2) }
const BASE = 'https://descargas.servidorcobblemon.es/launcher/'
const PERFIL = { PRO: 'ServidorCobblemon-1.21.1', LITE: 'ServidorCobblemonLite-1.21.1', SUPERLITE: 'ServidorCobblemonSuperLite-1.21.1' }
const CARPETA = { PRO: 'ServidorCobblemon-1.21.1', LITE: 'ServidorCobblemonLite-1.21.1', SUPERLITE: 'ServidorCobblemonLite-1.21.1' }
const d = JSON.parse(fs.readFileSync(entrada, 'utf8'))
const cambios = JSON.parse(fs.readFileSync(cambiosF, 'utf8'))
const nombreUrl = u => decodeURIComponent(u.split('?')[0].split('/').pop())
const subidas = new Map()
let errores = 0
for (const c of cambios) {
  const re = new RegExp(c.quita, 'i')
  const jar = c.pon ? { buf: fs.readFileSync(c.pon), nombre: path.basename(c.pon) } : null
  if (jar) {
    jar.md5 = crypto.createHash('md5').update(jar.buf).digest('hex')
    // la versión del fabric.mod.json va en el id (grupo:artefacto:<versión>@jar), como hace Nebula
    const m = /"version"\s*:\s*"([^"]+)"/.exec(require('child_process').execFileSync('node', ['-e',
      "const {openZip,read}=require('E:/RESOURCE-MC/herramientas/zipio.js');const z=openZip(process.argv[1]);process.stdout.write(read(z,z.entries.find(e=>e.name==='fabric.mod.json')).toString('utf8'))", c.pon]).toString())
    jar.version = m ? m[1] : null
    if (!jar.version) { console.error(`${jar.nombre}: sin versión en fabric.mod.json`); errores++; continue }
    if (!re.test(jar.nombre)) { console.error(`${jar.nombre} no casa con su propia regex ${c.quita}: el siguiente paso no lo encontraría`); errores++; continue }
  }
  for (const p of c.perfiles) {
    const s = d.servers.find(x => x.id === PERFIL[p])
    if (!s) { console.error('falta el perfil ' + p); errores++; continue }
    const idx = s.modules.map((m, i) => [m, i]).filter(([m]) => m.type === 'FabricMod' && re.test(nombreUrl(m.artifact.url)))
    if (idx.length > 1) { console.error(`${p}: ${c.quita} casa con ${idx.length} módulos`); errores++; continue }
    if (idx.length && idx[0][0].subModules?.length) { console.error(`${p}: ${c.quita} tiene subModules, no lo toco`); errores++; continue }
    if (!jar) {
      if (idx.length) { s.modules.splice(idx[0][1], 1); console.log(`${p}: fuera ${nombreUrl(idx[0][0].artifact.url)}`) }
      else console.log(`${p}: ${c.quita} ya no está`)
      continue
    }
    const viejo = idx.length ? idx[0][0] : null
    const sub = viejo ? viejo.artifact.url.split('/fabricmods/')[1].split('/')[0] : 'required'
    const carpeta = `servers/${CARPETA[p]}/fabricmods/${sub}/`
    const url = BASE + carpeta + jar.nombre
    if (viejo && viejo.artifact.url.split('?')[0] === url && viejo.artifact.MD5 === jar.md5) { console.log(`${p}: ${jar.nombre} ya está`); continue }
    const grupo = viejo ? viejo.id.replace(/:[^:]*@jar$/, '') : `generated.fabricmod:${jar.nombre.replace(/[-_+]v?\d.*$/, '').toLowerCase()}`
    const nuevo = { ...(viejo || { name: c.nombre || jar.nombre.replace(/[-_+]v?\d.*$/, ''), type: 'FabricMod' }), id: `${grupo}:${jar.version}@jar`,
      artifact: { size: jar.buf.length, url, MD5: jar.md5 } }
    if (viejo) s.modules[idx[0][1]] = nuevo; else s.modules.push(nuevo)
    subidas.set(carpeta + jar.nombre, c.pon)
    console.log(`${p}: ${viejo ? nombreUrl(viejo.artifact.url) : '(nuevo)'} -> ${jar.nombre} [${sub}] md5 ${jar.md5}`)
  }
}
if (errores) { console.error(`${errores} error(es): no escribo nada`); process.exit(1) }
// ningún mod dos veces por perfil (mismo id sin versión)
for (const s of d.servers) {
  const ids = s.modules.filter(m => m.type === 'FabricMod').map(m => m.id.replace(/:[^:]*@jar$/, ''))
  const dup = ids.filter((x, i) => ids.indexOf(x) !== i)
  if (dup.length) { console.error(`${s.id}: módulo repetido ${dup.join(', ')}`); process.exit(1) }
}
fs.writeFileSync(salida, JSON.stringify(d, null, 2))
if (subidasF) fs.writeFileSync(subidasF, [...subidas].map(([r, l]) => `${path.posix.dirname(r)}\t${l}`).join('\n') + '\n')
console.log(`escrito ${salida}; ${subidas.size} jar(s) para subir`)
