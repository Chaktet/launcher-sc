/* Keep the small progress panel and the optional detail view on the same
 * events. There is no clock simulating the progress of files or Minecraft. */
const ScProgreso = (() => {
    const byId = id => document.getElementById(id)
    const dialog = byId('scProgressDialog')
    const steps = byId('scProgressSteps')
    const info = byId('scProgressInfo')
    const names = ['Java', 'Check', 'Download', 'Start']
    const text = key => Lang.queryJS('landing.sc2.step' + key)
    let current = null
    let repair = false
    const visited = new Set()

    function updateInfo(){
        if(!dialog.open) return
        info.textContent = ['launch_details_text', 'launch_progress_label', 'sc2DlBytes', 'sc2DlSpeed']
            .map(id => byId(id).textContent.trim()).filter(Boolean).join(' · ')
    }

    function render(){
        if(!dialog.open) return
        const index = current === 'Done' ? names.length : names.indexOf(current)
        const rows = []
        for(const [i, name] of names.entries()){
            if(name === 'Java' && !visited.has(name)) continue
            const row = document.createElement('li')
            const state = document.createElement('span')
            if(i === index){
                row.setAttribute('aria-current', 'step')
                state.textContent = text('Now')
            } else if(i > index){
                state.textContent = text('Wait')
            } else {
                state.textContent = text(visited.has(name) ? 'Done' : 'Skip')
            }
            row.append(text(name === 'Start' && repair ? 'Apply' : name), state)
            rows.push(row)
        }
        steps.replaceChildren(...rows)
        updateInfo()
    }

    function stage(name, repairOnly){
        if(repairOnly != null) repair = repairOnly
        if(!name || name === current) return
        // A retry starts a new set of checks, even if a prior transfer failed.
        if(name === 'Java' || name === 'Check') visited.delete('Download')
        current = name
        visited.add(name)
        render()
    }

    function close(){
        if(dialog.open) dialog.close()
        visited.clear()
        current = null
        repair = false
    }

    const observer = new MutationObserver(updateInfo)
    byId('scProgressMore').addEventListener('click', () => {
        if(dialog.open || byId('launch_details').style.display === 'none') return
        dialog.showModal()
        render()
        observer.observe(byId('launch_details'), { subtree: true, childList: true, characterData: true })
    })
    dialog.addEventListener('keydown', event => event.stopPropagation())
    dialog.addEventListener('close', () => {
        if(!dialog.open) observer.disconnect()
    })
    dialog.querySelector('button').addEventListener('click', event => {
        event.preventDefault()
        dialog.close()
    })
    return { stage, close }
})()
