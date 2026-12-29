'use strict'

const { conVigilancia } = require('./scvigila')

let active = null

// Claim the receiver synchronously, before verification yields to the UI.
function track(child){
    active = child
    const release = () => {
        child.removeListener('exit', release)
        child.removeListener('close', release)
        if(active === child) active = null
    }
    child.once('exit', release)
    child.once('close', release)
}

// A receiver only advertises cancellation while writing to its own staging area.
// Never treat sending a message as completion: the next launch must wait for close.
async function run(child, button, start, onStop, timeout){
    let stopping = false
    let resolveClose
    const closed = new Promise(resolve => { resolveClose = resolve })
    const ready = message => {
        if(message?.response === 'scPackReady' && !stopping && child.connected){
            button.hidden = false
        } else if(message?.response === 'scPackFinished'){
            button.hidden = true
        }
    }
    const stop = () => {
        if(stopping || button.hidden || !child.connected) return
        stopping = true
        button.disabled = true
        onStop()
        // A close racing this send is handled by the same close listener.
        child.send({ action: 'scCancelPack' }, () => {})
    }
    // On Windows the process can exit after a parent disconnect without a separate
    // close notification. Either event proves that the receiver can no longer write.
    child.once('exit', resolveClose)
    child.once('close', resolveClose)
    if(button){
        button.disabled = false
        button.addEventListener('click', stop)
        child.on('message', ready)
    }
    try {
        const work = start()
        // The normal watchdog handles a clean exit with no response. A terminated
        // receiver may instead have a nonzero status, which also ends cancellation.
        const finish = closed.then(() => stopping ? undefined : work)
        await conVigilancia(Promise.race([work, finish]), child, timeout)
        return !stopping
    } catch(error){
        if(!stopping) throw error
        return false
    } finally {
        if(button){
            child.removeListener('message', ready)
            button.removeEventListener('click', stop)
            button.hidden = true
            button.disabled = false
        }
        if(stopping){
            // A late request can race downloadComplete. The receiver is then
            // idle with IPC still open and needs the usual disconnect.
            if(child.connected) child.disconnect()
            await closed
        }
        child.removeListener('exit', resolveClose)
        child.removeListener('close', resolveClose)
        if(active === child) active = null
    }
}

module.exports = { run, track, busy: () => active !== null }
