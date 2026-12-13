export function installWorkspace(requestAnalysis:()=>void){
  const tabs=Array.from(document.querySelectorAll<HTMLButtonElement>('.rail-tabs [role="tab"]'))
  const panes=document.querySelectorAll<HTMLButtonElement>('[data-pane]')
  const references=Array.from(document.querySelectorAll<HTMLDialogElement>('dialog'))
  function choosePane(name:string){
    document.body.dataset.mobilePane=name
    panes.forEach(button=>button.setAttribute('aria-pressed',String(name===button.dataset.pane)))
  }
  panes.forEach(button=>button.onclick=()=>choosePane(button.dataset.pane!))
  function chooseTab(tab:HTMLButtonElement){
    if(tab.getAttribute('aria-selected')==='true')return
    for(const button of tabs){
      const active=button===tab
      button.tabIndex=active?0:-1
      button.setAttribute('aria-selected',String(active))
      document.getElementById(button.getAttribute('aria-controls')!)!.hidden=!active
    }
    if(tab.id==='analysis-link')requestAnalysis()
  }
  tabs.forEach((tab,index)=>{
    tab.onclick=()=>chooseTab(tab)
    tab.onkeydown=event=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
      event.preventDefault()
      const next=event.key==='Home'?tabs[0]:event.key==='End'?tabs[tabs.length-1]:tabs[(index+(event.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length]
      chooseTab(next);next.focus()
    }
  })
  function showMap(){
    choosePane('map')
    if(location.hash)history.replaceState(null,'',location.pathname+location.search)
    for(const dialog of references)if(dialog.open)dialog.close()
  }
  function followHash(){
    const name=location.hash.slice(1)
    for(const dialog of references){
      if(name===dialog.id){if(!dialog.open)dialog.showModal()}
      else if(dialog.open)dialog.close()
    }
    if(name==='analysis'){choosePane('inspector');chooseTab(tabs[1])}
    else if(name==='atlas' || name==='top')showMap()
  }
  references.forEach(dialog=>{
    dialog.addEventListener('close',()=>{
      if(location.hash==='#'+dialog.id)history.replaceState(null,'',location.pathname+location.search)
      if(!document.querySelector('dialog[open]'))document.querySelector<HTMLElement>('.mast a[href="#'+dialog.id+'"]')?.focus({preventScroll:true})
    })
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return
      const box=dialog.getBoundingClientRect()
      if(event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom)dialog.close()
    })
  })
  window.addEventListener('hashchange',followHash)
  followHash()
  return {showMap}
}
