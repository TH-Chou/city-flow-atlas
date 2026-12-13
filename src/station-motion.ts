import { format, type Filters, type Manifest, type Result, type View} from './model'
import {daily,signed} from './comparison'

interface TourMap {hasZone:(id:number)=>boolean;settle:()=>void}
const clockLabel=(hour:number)=>String(hour).padStart(2,'0')+':00'

function makeFlaps(){
  const board=document.getElementById('flap-board')!
  const label=board.textContent!
  const face=document.createElement('span')
  face.className='flaps';face.setAttribute('aria-hidden','true')
  for(const [index,ch] of [...label].entries()){
    const tile=document.createElement('span')
    if(ch===' '){tile.className='flap-gap';face.append(tile);continue}
    tile.className='flap';tile.style.setProperty('--delay',index*54+'ms')
    const widths:Record<string,number>={i:.36,n:.66,M:.91,o:.63,t:.47}
    tile.style.width=(widths[ch]??.64)+'em'
    for(const half of ['back-top','back-bottom','leaf-top','leaf-bottom']){
      const crop=document.createElement('span'),glyph=document.createElement('span')
      crop.className='flap-half '+half;glyph.textContent=ch;crop.append(glyph);tile.append(crop)
    }
    face.append(tile)
  }
  board.replaceChildren(face)
}
export function createStationMotion(map:TourMap,manifest:Manifest,pausePlayback:()=>void,selectPlace:(id:number)=>void){
  makeFlaps()
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  const tourButton=document.getElementById('tour-control')!
  const toggle=document.getElementById('motion-switch')!,watch=document.getElementById('watch-station')!
  const track=document.getElementById('wire-track')!,accessible=document.getElementById('wire-access')!
  const sets=Array.from({length:2},()=>{
    const group=document.createElement('div');group.className='wire-set';track.append(group)
    return Array.from({length:5},()=>{const bit=document.createElement('span');group.append(bit);return bit})
  })
  // Keep the ticker moving at the same speed when a new route changes the text width.
  let pass:Animation|undefined
  let distance=0
  function syncWire(){
    const width=track.scrollWidth/2
    if(!width || document.hidden || manualPause || motion.matches || document.body.classList.contains('wire-offscreen')){
      pass?.pause()
      return
    }
    if(width===distance && pass){
      if(pass.playState==='paused')pass.play()
      return
    }
    const msPerPixel=31
    const offset=Number(pass?.currentTime??0)%(width*msPerPixel)
    pass?.cancel()
    distance=width
    pass=track.animate([{transform:'translateX(0)'},{transform:'translateX(-'+width+'px)'}],
      {duration:width*msPerPixel,easing:'steps('+Math.round(width)+')',iterations:Infinity})
    pass.currentTime=offset
  }
  const landmarks=[161,138,246,132,65,186,145,230,41,168,74,181,206]
  let data:{r:Result;f:Filters;v:View}|undefined,places:number[]=[],index=-1,watchId=0
  let manualPause=false,tourPaused=false,visible=true,active=false,idleAt=0,timer:ReturnType<typeof setTimeout>|undefined
  function suspend(){
    clearTimeout(timer)
    watch.hidden=true
    active=false
  }
  function describe(){
    if(!data)return
    const {r,f,v}=data,c=r.comparison,g=c,endpoint=f.clock==='pickup'?'departures':'arrivals'
    const peak=r.profile.indexOf(Math.max(...r.profile))
    const leader=c?.deltaFlows[0]??r.flows[0]
    const bits=[
      c && g?g.a+' − '+g.b+'  /  '+signed(r.total/g.daysA-c.bTotal/g.daysB)+' trips per day':format(r.total)+' selected '+endpoint,
      v.frame>=0?'Hour in view  /  '+clockLabel(v.frame):'Peak hour'+(g?' · '+g.a:'')+'  /  '+(r.profile[peak]?clockLabel(peak):'—'),
      leader?manifest.zones[leader.o].name+' → '+manifest.zones[leader.d].name+'  /  '+(c?signed(leader.n)+' per day':format(leader.n)+' trips'):'No interzone routes',
      c && g?g.a+'  /  '+daily(r.total/g.daysA)+' per day':format(r.withinZone)+' same-zone trips',
      c && g?g.b+'  /  '+daily(c.bTotal/g.daysB)+' per day':'New York City  /  Yellow taxis'
    ]
    sets.forEach(set=>set.forEach((span,i)=>{if(span.textContent!==bits[i])span.textContent=bits[i]}))
    accessible.textContent=bits.join('. ')
    watch.hidden=!active || watchId!==f.zone
  }
  function available(){
    return !manualPause && !tourPaused && !motion.matches && !document.hidden && visible &&
      !document.querySelector('dialog[open]') && !document.getElementById('atlas')!.classList.contains('playing')
  }
  function schedule(){
    clearTimeout(timer)
    if(!data || !available() || !places.length){suspend();return}
    const wait=idleAt-performance.now()
    if(wait>0){timer=setTimeout(schedule,Math.ceil(wait));return}
    if(!active || places.length>1){
      index=(index+1)%places.length;watchId=places[index];active=true
      selectPlace(watchId)
    }
    timer=setTimeout(schedule,2000)
  }
  function activity(){
    idleAt=performance.now()+30000
    if(active)suspend()
    if(!manualPause && !tourPaused && !motion.matches && !document.hidden && visible){
      clearTimeout(timer);timer=setTimeout(schedule,30000)
    }
  }
  for(const event of ['pointermove','pointerdown','wheel','keydown','input','touchstart','scroll'])
    window.addEventListener(event,activity,{capture:true,passive:true})
  function preferences(){
    const off=manualPause || motion.matches
    document.body.classList.toggle('motion-quiet',off)
    document.body.classList.toggle('motion-background',document.hidden)
    syncWire()
    toggle.setAttribute('aria-pressed',String(off))
    toggle.textContent=motion.matches?'Reduced motion':manualPause?'Resume motion':'Pause motion'
    toggle.toggleAttribute('disabled',motion.matches)
    tourButton.textContent=tourPaused?'Resume tour':'Pause tour'
    tourButton.setAttribute('aria-pressed',String(tourPaused))
    tourButton.toggleAttribute('disabled',off)
    if(off || document.hidden){
      suspend()
      map.settle()
      pausePlayback()
    }else schedule()
  }
  tourButton.addEventListener('click',()=>{
    tourPaused=!tourPaused
    if(tourPaused)suspend();else idleAt=0
    preferences()
  })
  toggle.addEventListener('click',()=>{manualPause=!manualPause;if(!manualPause)idleAt=0;preferences()})
  document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('close',activity))
  motion.addEventListener('change',preferences)
  document.addEventListener('visibilitychange',preferences)
  new IntersectionObserver(([entry])=>{
    const next=entry.isIntersecting
    if(next===visible)return
    visible=next;if(visible)schedule();else suspend()
  }).observe(document.querySelector('.map-frame')!)
  for(const [selector,flag] of [['.opening','flaps-offscreen'],['.station-wire','wire-offscreen']]){
    new IntersectionObserver(([entry])=>{
      document.body.classList.toggle(flag,!entry.isIntersecting)
      if(flag==='wire-offscreen')syncWire()
    }).observe(document.querySelector(selector)!)
  }
  new ResizeObserver(syncWire).observe(track)
  preferences()
  return {update(r:Result,f:Filters,v:View){
    const first=!data
    data={r,f:{...f},v:{...v}}
    const counts=r.tourZones
    const eligible=(id:number)=>Math.abs(counts[id])>0 && map.hasZone(id)
    const leaders=Object.keys(manifest.zones).map(Number).filter(eligible).sort((a,b)=>Math.abs(counts[b])-Math.abs(counts[a]))
    places=[...new Set([...landmarks.filter(eligible),...leaders.slice(0,6)])]
    if(active && !places.includes(watchId)){suspend();schedule()}
    describe()
    if(first){
      // Start with the complete geography before the first two-second stop.
      idleAt=Math.max(idleAt,performance.now()+2000)
      schedule()
    }
  }}
}
