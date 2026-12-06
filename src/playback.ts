import { eligibleDay, eligiblePeriod, type Filters, type View } from './model'

export function createPlayback(view:View,filters:Filters,refresh:()=>void){
  const strip=document.querySelector<HTMLElement>('.hour-strip')!
  const button=document.querySelector<HTMLButtonElement>('#play-loop')!
  const label=document.getElementById('frame-label')!
  const clear=document.querySelector<HTMLButtonElement>('#all-frames')!
  const atlas=document.getElementById('atlas')!
  const bars:HTMLButtonElement[]=[]
  let playing=false,timer:ReturnType<typeof setTimeout>|undefined
  function eligible(h:number){
    if(!eligiblePeriod(filters.period,h))return false
    if(view.mode!=='overview')return h>=view.start && h<view.end
    for(let t=h;t<filters.to;t+=24)if(t>=filters.from && eligibleDay(Math.floor(t/24),filters.day))return true
    return false
  }
  function sync(){
    for(const [h,b] of bars.entries())b.disabled=!eligible(h)
    button.setAttribute('aria-pressed',String(playing));button.textContent=playing?'Pause':'Play day'
    button.disabled=!bars.some(b=>!b.disabled)
    clear.disabled=view.frame===-1
    atlas.classList.toggle('playing',playing)
  }
  function stop(){clearTimeout(timer);playing=false;sync()}
  function step(){
    const options=bars.map((_,h)=>h).filter(eligible)
    if(!options.length){stop();return}
    view.frame=options[(options.indexOf(view.frame)+1)%options.length]
    sync();refresh()
  }
  function schedule(){
    clearTimeout(timer)
    if(playing)timer=setTimeout(step,1250)
  }
  for(let h=0;h<24;h++){
    const b=document.createElement('button');b.type='button';b.append(document.createElement('i'))
    if([0,6,12,18,23].includes(h))b.dataset.tick=String(h).padStart(2,'0')
    b.onclick=()=>{stop();view.frame=h;sync();refresh()};bars.push(b);strip.append(b)
  }
  clear.onclick=()=>{stop();view.frame=-1;sync();refresh()}
  button.onclick=()=>{if(playing)stop();else{playing=true;step()}}
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  new IntersectionObserver(([entry])=>{if(!entry.isIntersecting && playing)stop()}).observe(document.querySelector('.map-frame')!)
  return {
    pause:stop,
    reset(){stop();view.frame=-1;sync()},
    received(profile:number[],baseline?:number[]){
      label.textContent=view.frame<0?'All hours':String(view.frame).padStart(2,'0')+':00'
      const magnitude=profile.map((n,h)=>baseline?n-baseline[h]:n)
      const high=Math.max(1,...magnitude.map(Math.abs))
      bars.forEach((b,h)=>{
        b.setAttribute('aria-pressed',String(view.frame===h))
        const v=magnitude[h],title=String(h).padStart(2,'0')+':00 · '+(v>0 && baseline?'+':'')+Number(v.toFixed(1)).toLocaleString('en-US')+(baseline?' trips/day difference':' trips')
        b.title=title;b.setAttribute('aria-label',title)
        b.firstElementChild!.setAttribute('style','transform:scaleY('+Math.max(.055,Math.abs(v)/high)+');'+(baseline?'background:'+(v<0?'#346a79':'#af593a'):''))
      })
      sync();schedule()
    }
  }
}
