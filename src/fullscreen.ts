export function installFullscreen(){
  const stage=document.getElementById('map-stage')!,button=document.getElementById('fullscreen')!
  let fallback=false,pending=false
  function sync(){
    const on=fallback || document.fullscreenElement===stage
    stage.classList.toggle('expanded-map',on)
    document.body.classList.toggle('fullscreen-fallback',fallback)
    button.setAttribute('aria-pressed',String(on))
    button.textContent=on?'Exit full screen':'Full screen'
  }
  async function toggle(){
    if(pending)return
    pending=true
    try {
      if(fallback)fallback=false
      else if(document.fullscreenElement===stage)await document.exitFullscreen()
      else if(document.fullscreenEnabled && stage.requestFullscreen){
        try{await stage.requestFullscreen()}catch{fallback=true}
      }else fallback=true
    }finally{sync();pending=false}
  }
  button.onclick=toggle
  document.addEventListener('fullscreenchange',sync)
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape' && fallback){fallback=false;sync();button.focus({preventScroll:true})}
  })
}
