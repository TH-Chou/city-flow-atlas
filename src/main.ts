import { group, interpolateRgb, scaleLinear, select } from 'd3'
import { createMap, type Geography } from './map'
import {motionAllowed} from './profile-motion'
import { createTimeline } from './timeline'
import { createAnalysis } from './analysis'
import { boroughs, codes, format, initial, short, windowLabel, type Answer, type CityReference, type Filters, type Manifest, type Result } from './model'
import {createComparisonTimeline,daily,signed} from './comparison'
import {installFullscreen} from './fullscreen'
import {createPlayback} from './playback'
import {createStationMotion} from './station-motion'
import {months,dates,totalHours,julyHours,cohorts} from './months'
import {overview, type View} from './model'
import './style.css'
import './atlas-map.css'
import './workspace.css'
import {installWorkspace} from './workspace'
import {createConnections} from './connections'
import {createRadar} from './radar'

function el<T extends HTMLElement=HTMLElement>(id:string) {return document.getElementById(id) as T}
async function asset<T>(name:string):Promise<T> {
  const response=await fetch(import.meta.env.BASE_URL+'data/'+name+'.json')
  if(!response.ok)throw new Error('Data file unavailable: '+name)
  return response.json()
}
type MarchPoint=[number,number,number,string,number]
const retreatTemps:readonly [number,number,string][]=[
  [37.6,0,'Oct 18'],[36.0,0,'Oct 24'],[33.2,-9,'Nov 9'],[32.0,-21,'Nov 14'],
  [29.2,-11,'Nov 24'],[28.5,-20,'Nov 28'],[27.2,-24,'Dec 1'],[26.7,-30,'Dec 6'],[25.3,-26,'Dec 7']
]
function drawMarch(records:MarchPoint[]){
  const svg=select('#minard').attr('viewBox','0 0 320 136')
  const x=scaleLinear([24,38],[14,302]), y=scaleLinear([53.9,56],[82,13])
  const ty=scaleLinear([-32,2],[125,95])
  const retreatLat=(lon:number)=>{
    const main=records.filter(r=>r[4]===1 && r[3]==='R')
    let best=main[0]
    for(const pt of main)if(Math.abs(pt[0]-lon)<Math.abs(best[0]-lon))best=pt
    return y(best[1])
  }
  const guides=svg.append('g')
  guides.append('line').attr('x1',x(25.3)).attr('x2',x(37.6)).attr('y1',ty(0)).attr('y2',ty(0))
    .attr('stroke','#cbd7d6').attr('stroke-width',.7)
  for(const [lon,temp] of retreatTemps){
    guides.append('line').attr('x1',x(lon)).attr('x2',x(lon)).attr('y1',retreatLat(lon)).attr('y2',ty(temp))
      .attr('stroke','#c4d3d2').attr('stroke-width',.65).attr('stroke-dasharray','1.6 2')
  }
  const groups=[...group(records,d=>d[4]+'-'+d[3]).entries()]
    .sort((a,b)=>a[0].endsWith('A')===b[0].endsWith('A')?0:a[0].endsWith('A')?-1:1)
  const bands=svg.append('g')
  for(const [,pts] of groups) {
    const fill=pts[0][3]==='A'?'#b75d3d':'#32474e'
    for(let i=1;i<pts.length;i++){
      const a=pts[i-1],b=pts[i], x1=x(a[0]),y1=y(a[1]),x2=x(b[0]),y2=y(b[1])
      const dx=x2-x1,dy=y2-y1,len=Math.hypot(dx,dy)
      if(!len)continue
      const ox=-dy/len,oy=dx/len,w1=Math.max(.45,a[2]*.000032),w2=Math.max(.45,b[2]*.000032)
      const poly=[[x1+ox*w1,y1+oy*w1],[x2+ox*w2,y2+oy*w2],[x2-ox*w2,y2-oy*w2],[x1-ox*w1,y1-oy*w1]]
      bands.append('polygon').attr('points',poly.map(p=>p.join(',')).join(' ')).attr('fill',fill)
        .append('title').text((a[3]==='A'?'Advance':'Retreat')+' · '+format(a[2])+' to '+format(b[2])+' survivors')
      if(i<pts.length-1 && w2>.7)bands.append('circle').attr('cx',x2).attr('cy',y2).attr('r',w2).attr('fill',fill).attr('pointer-events','none')
    }
  }
  const tempPts=retreatTemps.map(([lon,t])=>x(lon)+','+ty(t)).join(' ')
  svg.append('polyline').attr('points',tempPts).attr('fill','none').attr('stroke','#2c6475').attr('stroke-width',1.2)
  const tempGroup=svg.append('g')
  for(const [lon,t,day] of retreatTemps){
    tempGroup.append('circle').attr('cx',x(lon)).attr('cy',ty(t)).attr('r',1.7).attr('fill','#2c6475')
      .append('title').text(day+' · '+t+'° Réaumur ('+Math.round(t*1.25)+'°C)')
  }
  svg.append('text').attr('class','tick-text').attr('x',10).attr('y',28).text('Niemen · 422k')
  svg.append('text').attr('class','tick-text').attr('x',312).attr('y',12).attr('text-anchor','end').text('Moscow · 100k')
  svg.append('text').attr('class','tick-text').attr('x',10).attr('y',99).text('Retreat °R')
  svg.append('text').attr('class','tick-text').attr('x',312).attr('y',ty(0)+3).attr('text-anchor','end').text('0°')
  svg.append('text').attr('class','tick-text').attr('x',x(26.7)).attr('y',134).attr('text-anchor','middle').text('−30°R (Dec 6)')
}
async function start(){
  const [sources,geo,march]=await Promise.all([
    Promise.all(months.map(month=>Promise.all([
      asset<Manifest>(month.directory+'manifest'),asset<CityReference>(month.directory+'hourly-reference')
    ]))),
    asset<Geography>('zones'),asset<MarchPoint[]>('minard')
  ])
  const [july,september]=sources
  const manifest:Manifest={...july[0],hours:totalHours,raw:july[0].raw+september[0].raw,
    retained:july[0].retained+september[0].retained,counts:{pickup:0,dropoff:0}}
  const reference:CityReference={pickup:[],dropoff:[]}
  for(const clock of ['pickup','dropoff'] as const){
    manifest.counts[clock]=july[0].counts[clock]+september[0].counts[clock]
    reference[clock]=july[1][clock].map((a,h)=>{
      const b=september[1][clock][h]
      return {trips:a.trips+b.trips,cents:a.cents+b.cents,seconds:a.seconds+b.seconds}
    })
  }
  const requested=new URLSearchParams(location.search).get('compare')
  drawMarch(march)
  const zone=el<HTMLSelectElement>('zone')
  for(const borough of boroughs){
    const group=document.createElement('optgroup')
    group.label=borough
    for(const [id,z] of Object.entries(manifest.zones).filter(([,z])=>z.borough===borough).sort((a,b)=>a[1].name.localeCompare(b[1].name)))
      group.append(new Option(z.name+' · '+id,id))
    zone.append(group)
  }
  const f:Filters={...initial}, cells:HTMLButtonElement[]=[]
  const worker=new Worker(new URL('./aggregate.worker.ts',import.meta.url),{type:'module'})
  const view:View={...overview}
  let sequence=0, busy=false, pendingLive=false, liveFrame=0
  const defaultBundled=el('bundle').getAttribute('aria-pressed')==='true'
  const selects=['day','period','clock'] as const
  for(const side of ['from','to']){
    const menu=el<HTMLSelectElement>(side)
    for(const month of months){
      const group=document.createElement('optgroup');group.label=month.label
      for(const date of dates.filter(d=>d.month===month))group.append(new Option(date.iso,date.iso))
      menu.append(group)
    }
  }
  function sync(){
    for(const key of selects)el<HTMLSelectElement>(key).value=f[key]
    const extra=[view.mode==='overview' && f.day!=='all'?el<HTMLSelectElement>('day').selectedOptions[0].text.replace('¹',''):'',f.period==='all'?'':el<HTMLSelectElement>('period').selectedOptions[0].text,f.noAirports?'No airport origins':''].filter(Boolean)
    el('filter-summary').textContent=extra.join(' · ')
    zone.value=String(f.zone)
    el<HTMLInputElement>('air').checked=f.noAirports
    el<HTMLSelectElement>('from').value=dates[Math.floor(f.from/24)].iso
    el<HTMLSelectElement>('to').value=dates[Math.ceil(f.to/24)-1].iso
    cells.forEach((cell,i)=>cell.setAttribute('aria-pressed',String(i===f.pair)))
  }
  function postQuery(){
    busy=true
    el('atlas').setAttribute('aria-busy','true')
    worker.postMessage({id:++sequence,filters:{...f},manifest,view:{...view},analysis:view.mode==='overview' && analysis.enabled()})
  }
  function query(patch:Partial<Filters>,keepFrame=false,live=false){
    Object.assign(f,patch)
    if(!keepFrame && Object.keys(patch).length)playback.reset()
    sync()
    if(live){
      if(busy){pendingLive=true;return}
      if(!liveFrame)liveFrame=requestAnimationFrame(()=>{
        liveFrame=0
        if(busy){pendingLive=true;return}
        postQuery()
      })
      return
    }
    if(liveFrame){cancelAnimationFrame(liveFrame);liveFrame=0}
    pendingLive=false
    postQuery()
  }
  function choosePair(id:number){
    previewPair(-1)
    query({pair:f.pair===id?-1:id})
  }
  function selectPlace(id:number,tour=false){
    query({zone:!tour && f.zone===id?0:id,pair:-1},tour)
  }
  const map=createMap(geo,manifest,choosePair,id=>selectPlace(id))
  const timeline=createTimeline((from,to,live)=>{
    if(!live || from!==f.from || to!==f.to)query({from,to},false,live)
  })
  const analysis=createAnalysis(manifest,reference,()=>query({}),(from,to)=>query({from,to}),
    (o,d)=>map.spotlight(o,d),id=>selectPlace(id))
  let radar:ReturnType<typeof createRadar>
  const playback=createPlayback(view,f,()=>query({}),band=>radar?.highlightBand(band))
  const station=createStationMotion(map,manifest,playback.pause,id=>selectPlace(id,true))
  radar=createRadar(reference,band=>playback.highlightBand(band))
  const connections=createConnections(manifest,(o,d)=>map.spotlight(o,d),id=>selectPlace(id))
  installFullscreen()
  const startHour=el<HTMLSelectElement>('cmp-start'),endHour=el<HTMLSelectElement>('cmp-end')
  const hourText=(n:number)=>String(n).padStart(2,'0')+':00'
  for(let h=0;h<24;h++){
    startHour.add(new Option(hourText(h),String(h)))
    endHour.add(new Option(hourText(h+1),String(h+1)))
  }
  function compareRange(start:number,end:number,live=false){
    if(live && start===view.start && end===view.end)return
    view.start=start;view.end=end;startHour.value=String(start);endHour.value=String(end)
    playback.reset();query({},false,live)
  }
  startHour.onchange=()=>compareRange(+startHour.value,Math.max(view.end,+startHour.value+1))
  endHour.onchange=()=>compareRange(Math.min(view.start,+endHour.value-1),+endHour.value)
  const compareTime=createComparisonTimeline(compareRange)
  function changeView(mode:View['mode']){
    Object.assign(view,overview,{mode});playback.reset()
    const url=new URL(location.href)
    url.searchParams.delete('month')
    if(mode==='overview')url.searchParams.delete('compare');else url.searchParams.set('compare',mode)
    history.replaceState(null,'',url)
    const on=mode!=='overview'
    document.body.classList.toggle('comparing',on)
    el<HTMLSelectElement>('day').closest('label')!.hidden=on
    for(const id of ['date-fields','time','daily-panel'])el(id).toggleAttribute('hidden',on)
    for(const id of ['compare-time','compare-hours','compare-key','comparison-report','cohort-values'])el(id).toggleAttribute('hidden',!on)
    document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===mode)))
    startHour.value='0';endHour.value='24'
    el('time-caption').textContent=on?'Trips per day · brush local hours':'Hourly trips · drag to select'
    if(on){
      const group=cohorts[mode]
      el('compare-key').innerHTML='<span>'+group.a+' · '+group.daysA+(group.daysA===1?' day':' days')+'</span><span>'+group.b+' · '+group.daysB+' days</span><i>Bars show the difference</i>'
    }
  }
  document.querySelectorAll<HTMLButtonElement>('[data-view]').forEach(b=>b.onclick=()=>{
    changeView(b.dataset.view as View['mode']);query({})
  })
  const inset=el('inset-body'),insetToggle=el('inset-toggle')
  let manualInset=false
  function expandMatrix(open:boolean){
    if(inset.hidden===!open)return
    previewPair(-1)
    inset.hidden=!open
    insetToggle.setAttribute('aria-expanded',String(open))
    insetToggle.setAttribute('aria-label',(open?'Collapse':'Expand')+' OD matrix')
    insetToggle.textContent=open?'−':'+'
  }
  insetToggle.onclick=()=>{
    manualInset=true
    expandMatrix(inset.hidden)
  }
  new ResizeObserver(([entry])=>{
    const {width,height}=entry.contentRect
    if(!manualInset && height)expandMatrix(height>=(width<670?490:390))
  }).observe(el('map'))
  function mode(on:boolean){
    map.setBundle(on)
    el('bands').setAttribute('aria-pressed',String(!on));el('bundle').setAttribute('aria-pressed',String(on))
  }
  el('zoom-core').onclick=()=>map.core()
  const mini=codes.map((code,i)=>{
    const row=document.createElement('div');row.className='mini-row';row.title=boroughs[i]
    row.innerHTML='<span>'+code+'</span><i><b></b></i><span></span>';el('origin-rows').append(row);return row
  })
  mode(defaultBundled)
  el('bands').onclick=()=>mode(false)
  el('bundle').onclick=()=>mode(true)
  const matrixElement=el('matrix')
  const caption=el('matrix-caption')
  const defaultCaption=caption.textContent
  function previewPair(id:number){
    const cell=cells[id]
    caption.textContent=cell?.dataset.summary??defaultCaption
    caption.title=cell?.getAttribute('aria-label')??''
    matrixElement.querySelectorAll('.label').forEach((label,index)=>{
      label.classList.toggle('axis-active',!!cell && (index===1+id%5 || index===6+Math.floor(id/5)))
    })
    map.preview(id)
  }
  matrixElement.addEventListener('pointerleave',()=>previewPair(-1))
  function label(text:string,title:string){
    const cell=document.createElement('span')
    cell.className='label';cell.textContent=text;cell.title=title;matrixElement.append(cell)
  }
  label('↘','Origin to destination')
  codes.forEach((c,i)=>label(c,boroughs[i]))
  codes.forEach((c,o)=>{
    label(c,boroughs[o])
    boroughs.forEach((_,d)=>{
      const i=o*5+d,cell=document.createElement('button')
      cell.type='button';cell.className='cell';cell.dataset.cell=String(i)
      cell.onclick=()=>choosePair(i)
      cell.onpointerenter=event=>{
        if(event.pointerType!=='touch')previewPair(i)
      }
      cell.onfocus=()=>{if(cell.matches(':focus-visible'))previewPair(i)}
      cell.onblur=()=>previewPair(-1)
      matrixElement.append(cell);cells.push(cell)
    })
  })
  for(const key of selects)el<HTMLSelectElement>(key).onchange=e=>query({[key]:(e.target as HTMLSelectElement).value})
  zone.onchange=()=>query({zone:+zone.value,pair:-1})
  el<HTMLInputElement>('air').onchange=e=>query({noAirports:(e.target as HTMLInputElement).checked})
  for(const side of ['from','to'] as const)el<HTMLSelectElement>(side).onchange=e=>{
    const input=e.target as HTMLSelectElement
    const day=dates.findIndex(d=>d.iso===input.value)+1
    if(!day){sync();return}
    if(side==='from')query({from:(day-1)*24,to:Math.max(f.to,day*24)})
    else query({to:day*24,from:Math.min(f.from,(day-1)*24)})
  }
  el('reset').onclick=()=>{changeView('overview');mode(defaultBundled);map.fit();query(initial)}
  el('unselect').onclick=()=>query(f.pair>=0?{pair:-1}:{zone:0})
  const studies:Record<string,Partial<Filters>>={airport:{day:'weekday',period:'night',pair:10},
    holiday:{zone:246,period:'late',from:72,to:96},control:{zone:246,period:'late',from:240,to:264}}
  document.querySelectorAll<HTMLButtonElement>('[data-study]').forEach(button=>button.onclick=()=>{
    const key=button.dataset.study!
    changeView(key==='contrast'?'holiday':'overview')
    if(key==='contrast')view.start=22
    startHour.value=String(view.start)
    map.fit()
    query({...initial,to:julyHours,...(key==='contrast'?{zone:246}:studies[key])})
    workspace.showMap()
  })
  const workspace=installWorkspace(()=>query({}))
  const mapped=new Set(geo.features.map(z=>Number(z.id)))
  const missing=Object.keys(manifest.zones).filter(id=>!mapped.has(+id))
  el('coverage').textContent=format(manifest.retained)+' of '+format(manifest.raw)+' pickup records pass the filters across July 2024 and September 2026. '+format(manifest.counts.dropoff)+' end in their source month. Zone IDs '+missing.join(', ')+' lack separate polygons. Their trips stay in all counts.'
  const ramp=interpolateRgb('#edf3f1','#124757')
  const red=interpolateRgb('#f4f3ed','#a4381b')
  const blue=interpolateRgb('#f4f3ed','#195667')
  let previousPlace=''
  function updateReadout(place:string,total:string){
    const heading=el('focus-label'),count=el('count')
    heading.textContent=place
    count.textContent=total
    if(previousPlace!==place && motionAllowed()){
      for(const node of [heading,count]){
        node.getAnimations().forEach(a=>a.cancel())
        node.animate([{opacity:.35,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],
          {duration:320,easing:'cubic-bezier(.18,.78,.22,1)'})
      }
    }
    previousPlace=place
  }
  function render(r:Result){
    const c=r.comparison
    const matrix=c?r.matrix.map((n,i)=>n/c.daysA-c.bMatrix[i]/c.daysB):r.matrix
    const largest=Math.max(...matrix.map(Math.abs))
    const compact=(v:number)=>Math.abs(v)>=1000?short(Math.abs(v)):daily(Math.abs(v))
    for(const [i,cell] of cells.entries()){
      const n=matrix[i],amount=largest?Math.log1p(Math.abs(n))/Math.log1p(largest):0
      cell.style.backgroundColor=(c?(n<0?blue:red):ramp)(amount)
      cell.style.color=amount>(c ? .69 : .63)?'#fff':'#0a2026'
      const sign=c?(n<0?'−':n>0?'+':''):''
      const abs=Math.abs(n)
      const wide=sign+(c?compact(n):short(n))
      const tight=abs>=10000 && abs<1e6?Math.round(abs/1000)+'k':
        abs>=100 && abs<1000?String(Math.round(abs)):(c?compact(n):short(n))
      cell.innerHTML='<span class="wide-cell">'+wide+'</span><span class="tight-cell">'+sign+tight+'</span>'
      const origin=Math.floor(i/5),dest=i%5
      const detail=c?c.a+' '+daily(r.matrix[i]/c.daysA)+' · '+c.b+' '+daily(c.bMatrix[i]/c.daysB)+' · Δ '+signed(n)+' trips/day':format(n)+' trips'
      cell.setAttribute('aria-label',boroughs[origin]+' → '+boroughs[dest]+' · '+detail)
      cell.dataset.summary=c?codes[origin]+' → '+codes[dest]+' · Δ '+signed(n)+' trips/day':codes[origin]+' → '+codes[dest]+' · '+format(n)+' trips'
    }
    const focusSelector=matchMedia('(hover: hover)').matches?'.cell:hover,.cell:focus-visible':'.cell:focus-visible'
    const hovered=matrixElement.querySelector<HTMLButtonElement>(focusSelector)
    previewPair(hovered?Number(hovered.dataset.cell):-1)
    const destinations=f.zone?f.clock==='pickup':f.clock==='dropoff'
    el('origin-title').textContent=(destinations?'Destinations':'Origins')+' by borough'
    const origins=Array<number>(5).fill(0)
    matrix.forEach((n,i)=>{if(f.pair<0 || f.pair===i)origins[destinations?i%5:Math.floor(i/5)]+=n})
    const peak=Math.max(...origins.map(Math.abs),1)
    mini.forEach((row,i)=>{
      const v=origins[i],bar=row.querySelector('b')!
      bar.style.transform='scaleX('+Math.abs(v)/peak+')'
      bar.style.background=c?(v<0?'#326778':'#ad4829'):'#567972'
      row.lastElementChild!.textContent=c?(v>0?'+':v<0?'−':'')+compact(v):short(v)
      row.title=boroughs[i]+' · '+(c?signed(v)+' trips/day difference':format(v)+' trips')
    })
    el('scale-max').textContent=(c && largest?'+':'')+compact(largest)
    el('scale-min').textContent=c && largest?'−'+compact(largest):'0'
    el('scale-unit').textContent=c?'Δ/day · log':'trips · log scale'
    el('heat-label').textContent=(f.zone?(f.clock==='pickup'?'Destinations':'Origins'):(f.clock==='pickup'?'Departures':'Arrivals'))+(c?' · Δ/day':' by zone')
    el('heat-range').textContent=c?'−5k   ·   0   ·   +5k':'0 – 100k+ trips'
    const place=f.zone?manifest.zones[f.zone].name:'All boroughs'
    const direction=f.pair<0?'':boroughs[Math.floor(f.pair/5)]+' → '+boroughs[f.pair%5]
    const focus=direction && f.zone?place+' · '+direction:direction || place
    const endpoint=f.clock==='pickup'?'Departures':'Arrivals'
    el('count-label').textContent=c?endpoint+' · Δ / day':endpoint
    updateReadout(focus,c?signed(r.total/c.daysA-c.bTotal/c.daysB):format(r.total))
    el('count').classList.toggle('negative',!!c && r.total/c.daysA<c.bTotal/c.daysB)
    el('unselect').hidden=f.pair<0 && !f.zone
    el('unselect').title=f.pair>=0?'Clear route':'Clear zone'
    el('unselect').setAttribute('aria-label',el('unselect').title)
    const share=r.city?(100*r.total/r.city).toFixed(3)+'%':'—'
    el('share').textContent=f.zone || f.pair>=0?share+' of '+format(r.city)+' citywide trips':
      format(r.activeHours)+' selected hours · Citywide'
    if(!f.zone && f.pair>=0 && Math.floor(f.pair/5)!==f.pair%5 && r.total){
      const cross=r.matrix.filter((_,i)=>Math.floor(i/5)!==i%5)
      el('share').textContent+=' · cross-borough rank '+(1+cross.filter(n=>n>r.total).length)+'/20'
    }
    const lead=c?c.deltaFlows[0]:r.flows[0]
    el('route-heading').textContent=c?'Largest route difference':'Leading interzone route'
    const route=el('route-name')
    route.replaceChildren()
    if(lead){
      for(const id of [lead.o,lead.d]){
        const stop=document.createElement('span')
        stop.textContent=manifest.zones[id].name
        route.append(stop)
      }
    }else route.textContent='No interzone trips'
    el('route-count').textContent=lead?(c?signed(lead.n)+' trips/day':format(lead.n)+' trips'):''
    el('window').textContent=windowLabel(f)+' · '+format(r.activeHours)+' hours · '+format(r.total)+' trips'
    map.update(r,{...f})
    radar(r,f,view)
    connections(r,f,view)
    if(c){
      const g=c
      const a=r.total/g.daysA,b=c.bTotal/g.daysB
      el('share').textContent=g.a+' minus '+g.b
      el('cohort-values').innerHTML='<div><span>'+g.a+'</span><strong>'+daily(a)+'</strong></div><div><span>'+g.b+'</span><strong>'+daily(b)+'</strong></div>'
      el('window').textContent=(view.frame<0?hourText(view.start)+'–'+hourText(view.end):hourText(view.frame)+'–'+hourText(view.frame+1))+' · Δ '+signed(a-b)+' trips/day'
      el('analysis-preview').textContent=g.a+' and '+g.b+' · cohort totals and shares'
      const row=(label:string,left:string,right:string)=>'<tr><th scope="row">'+label+'</th><td>'+left+'</td><td>'+right+'</td></tr>'
      const pct=(n:number,total:number)=>total?(100*n/total).toFixed(3)+'%':'—'
      el('comparison-report').innerHTML='<table><thead><tr><th>Cohorts</th><th>'+g.a+'</th><th>'+g.b+'</th></tr></thead><tbody>'+
        row('Days',String(g.daysA),String(g.daysB))+row('Selected trips',format(r.total),format(c.bTotal))+
        row('Trips per day',daily(a),daily(b))+row('Citywide trips',format(r.city),format(c.bCity))+
        row('Share of city',pct(r.total,r.city),pct(c.bTotal,c.bCity))+'</tbody></table>'+
        (r.city && c.bCity?'<p class="caption">Difference in city share · '+signed(100*(r.total/r.city-c.bTotal/c.bCity))+' percentage points.</p>':'')
      compareTime.update(r,view)
      playback.received(r.profile.map(n=>n/g.daysA),c.bProfile.map(n=>n/g.daysB))
    }else {
      timeline.update(r,{...f});analysis.update(r,f,view.frame);playback.received(r.profile)
      if(view.frame>=0)el('window').textContent=windowLabel(f)+' · '+hourText(view.frame)+'–'+hourText(view.frame+1)+' · '+format(r.total)+' trips'
    }
    el('atlas').setAttribute('aria-busy','false')
    el('status').textContent=''
    station.update(r,f,view)
  }
  worker.onmessage=({data}:MessageEvent<Answer>)=>{
    if(data.id!==sequence)return
    busy=false
    if(data.result)render(data.result)
    else fail(data.error || 'Could not calculate this selection.')
    if(pendingLive){
      pendingLive=false
      query({},true,true)
    }
  }
  worker.onerror=e=>fail(e.message || 'Could not start the data worker.')
  if(requested==='holiday' || requested==='week')changeView(requested)
  query({})
}
function fail(message:string){
  el('atlas').setAttribute('aria-busy','false')
  el('status').textContent='Could not load the explorer. '+message
}
start().catch(e=>fail(String(e)))
