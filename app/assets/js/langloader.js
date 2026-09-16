const fs = require('fs-extra')
const path = require('path')
const toml = require('toml')
const merge = require('lodash.merge')

let lang

exports.loadLanguage = function(id){
    lang = merge(lang || {}, toml.parse(fs.readFileSync(path.join(__dirname, '..', 'lang', `${id}.toml`))) || {})
}

// Recorre la ruta sin dar por hecho que existe. Antes se hacia a pelo en
// query(): si faltaba una tabla intermedia, el `res[q]` de la vuelta siguiente
// reventaba con "Cannot read properties of undefined" y se llevaba por delante
// a quien la hubiera llamado; si lo que faltaba era la clave final, devolvia
// undefined sin quejarse y el launcher acababa pintando "undefined" en la
// interfaz. Las dos cosas han estado activas durante meses (el boton de
// servidor y el aviso de cierre de sesion de Microsoft) porque ninguna decia
// que clave faltaba.
function scResolverRuta(id){
    let res = lang
    for(const q of id.split('.')){
        if(res == null){
            return undefined
        }
        res = res[q]
    }
    return res
}

exports.query = function(id, placeHolders){
    let text = scResolverRuta(id)

    // Devolver el id, y no undefined, deja el fallo a la vista en la interfaz y
    // ademas no rompe a quien encadene .replace() sobre el resultado.
    if(text === undefined){
        console.warn(`[idiomas] falta la clave "${id}" en los .toml`)
        return id
    }
    if (placeHolders) {
        Object.entries(placeHolders).forEach(([key, value]) => {
            text = text.replace(`{${key}}`, value)
        })
    }
    return text
}

exports.queryJS = function(id, placeHolders){
    return exports.query(`js.${id}`, placeHolders)
}

exports.queryEJS = function(id, placeHolders){
    return exports.query(`ejs.${id}`, placeHolders)
}

exports.setupLanguage = function(){
    // Load Language Files
    exports.loadLanguage('en_US')
    // Uncomment this when translations are ready
    //exports.loadLanguage('xx_XX')

    // Load Custom Language File for Launcher Customizer
    exports.loadLanguage('_custom')
}