import {motionAllowed} from './profile-motion'
import { curveBundle, interpolateRgb, easeCubicInOut, easeCubicOut, geoIdentity, geoPath, line, max, scaleSqrt, select, zoom, zoomIdentity } from 'd3'
import type { FeatureCollection, MultiPolygon } from 'geojson'
import { boroughs, codes, format, type Filters, type Manifest, type Result } from './model'

export type Geography = FeatureCollection<MultiPolygon, {name:string;borough:string}>
type Point = [number, number]
type Link = {start:Point; end:Point; oId:number; dId:number; origin:number; dest:number; n:number; title:string; key:string; delta:number}
const hubs:Point[] = [[-73.975,40.766],[-73.952,40.649],[-73.845,40.733],[-73.878,40.848],[-74.148,40.581]]
const colors = ['#d24a24','#196d7e','#c28125','#477754','#795781']
const positive='#ac492b',negative='#2f6979'
const warm=interpolateRgb('#f0eee6','#cb8e63'), cool=interpolateRgb('#eef1ec','#6898a4')
const volumeHeat=interpolateRgb('#fafbf7','#92b9b5')
function shade(value:number,diff:boolean){
  const strength=Math.min(1,Math.log1p(Math.abs(value))/Math.log1p(diff?5000:100000))
  return (diff?(value<0?cool:warm):volumeHeat)(strength)
}
const longitudeScale = Math.cos(40.72*Math.PI/180)
const bundle = line<Point>().curve(curveBundle.beta(.88))
const reduced = () => !motionAllowed()

function pathSamples(path:SVGPathElement):Point[] {
  const length=path.getTotalLength()
  return Array.from({length:25},(_,i)=>{
    const p=path.getPointAtLength(i*length/24)
    return [p.x,p.y]
  })
}

export function createMap(geo:Geography, manifest:Manifest, choosePair:(i:number)=>void, chooseZone:(i:number)=>void) {
  const svg = select<SVGSVGElement,unknown>('#map')
  const tip = document.querySelector<HTMLElement>('#map-tip')!
  const flowKey=document.getElementById('flow-key')!
  function updateKey(comparing:boolean){
    const labels=comparing?['Increase','Decrease']:codes
    const swatches=comparing?[positive,negative]:colors
    flowKey.textContent=comparing?'Δ/day':'From'
    labels.forEach((text,i)=>{
      const item=document.createElement('span')
      item.style.setProperty('--swatch',swatches[i])
      item.textContent=text
      if(!comparing)item.title=boroughs[i]
      flowKey.append(item)
    })
  }
  updateKey(false)
  const scene=svg.append('g')
  const graticule=scene.append('g').attr('class','graticule').attr('pointer-events','none')
  const landLayer=scene.append('g')
  const retiring=scene.append('g').attr('aria-hidden','true').attr('pointer-events','none')
  const routes=scene.append('g').attr('class','routes')
  const highlightLayer=scene.append('g').attr('pointer-events','none')
  const highlight=highlightLayer.append('path').attr('class','highlight-path')
  const highlightOrigin=highlightLayer.append('circle').attr('class','highlight-origin').attr('r',3.6).attr('display','none')
  const highlightDest=highlightLayer.append('circle').attr('class','highlight-dest').attr('r',3.8).attr('display','none')
  const places=scene.append('g').attr('pointer-events','none')
  const target=scene.append('g').attr('class','tour-target').attr('pointer-events','none').attr('display','none')
  target.append('circle').attr('class','target-ring').attr('r',10)
  target.append('circle').attr('class','target-center').attr('r',4)
  const nameplate=target.append('rect').attr('class','target-plate').attr('height',23).attr('y',-39).attr('rx',3)
  const targetLabel=target.append('text').attr('class','target-name').attr('text-anchor','middle').attr('y',-23)
  let watched=0
  const coastline=structuredClone(geo)
  for(const feat of coastline.features) for(const poly of feat.geometry.coordinates)
    for(const ring of poly) for(const pt of ring) pt[0]*=longitudeScale
  const projection=geoIdentity().reflectY(true), path=geoPath(projection)
  const center = new Map<number,Point>()
  const projected=(pt:Point):Point=>projection([pt[0]*longitudeScale,pt[1]])!
  let inspectedCell:HTMLElement|null=null
  let hoverCandidate:Element|null=null, highlighted:Element|null=null
  let hoverTimer:ReturnType<typeof setTimeout>|undefined
  let movingCamera=false, cameraScale=1, spotlit=false
  let focusTransform=zoomIdentity
  let mapWidth=0
  function placePins(start:Point|null,end:Point|null){
    if(!start || !end){
      highlightOrigin.attr('display','none')
      highlightDest.attr('display','none')
      return
    }
    highlightOrigin.attr('display',null).attr('cx',start[0]).attr('cy',start[1]).attr('r',3.6/cameraScale)
    highlightDest.attr('display',null).attr('cx',end[0]).attr('cy',end[1]).attr('r',3.8/cameraScale)
  }
  function hide(){
    clearTimeout(hoverTimer)
    hoverCandidate=null
    highlighted?.classList.remove('map-hover')
    highlighted=null
    if(spotlit){
      spotlit=false
      zones.classed('map-hover',false)
      routes.classed('previewing',false)
      routes.selectAll('.route').classed('preview-route',false)
    }
    inspectedCell?.classList.remove('route-active')
    inspectedCell=null
    highlight.attr('d',null)
    placePins(null,null)
    if(!tip.hidden)tip.hidden=true
  }
  function inspect(event:PointerEvent){
    if(movingCamera || event.buttons || event.pointerType==='touch')return
    const node=(event.target as Element).closest('.zone-shape, .route')
    if(node===hoverCandidate)return
    clearTimeout(hoverTimer)
    hoverCandidate=node
    if(node===highlighted)return
    // Keep the last stable reading while the pointer crosses tightly packed routes.
    hoverTimer=setTimeout(()=>{
      if(!node || !node.isConnected || !current){hide();return}
      const comparison=!!current.r.comparison
      inspectedCell?.classList.remove('route-active')
      inspectedCell=null
      let name:string,value:number
      if(node.classList.contains('route')){
        const flow=select<Element,Link>(node).datum()
        name=flow.title;value=flow.delta
        inspectedCell=document.querySelector('[data-cell="'+(flow.origin*5+flow.dest)+'"]')
        inspectedCell?.classList.add('route-active')
        highlight.attr('d',node.querySelector('.ribbon')!.getAttribute('d'))
        placePins(flow.start,flow.end)
      }else{
        const zone=select<Element,Geography['features'][number]>(node).datum()
        highlight.attr('d',null)
        placePins(null,null)
        name=zone.properties.name
        value=(current.r.comparison?.deltaHeat??current.r.heatZones)[Number(zone.id)]
      }
      highlighted?.classList.remove('map-hover')
      node.classList.add('map-hover')
      highlighted=node
      tip.textContent=name+' · '+(comparison && value>0?'+':'')+format(Math.round(value*10)/10)+
        (comparison?' trips/day difference':value===1?' trip':' trips')
      if(tip.hidden)tip.hidden=false
    },100)
  }
  svg.on('pointermove.inspect',inspect).on('pointerleave.inspect pointercancel.inspect',hide)
  const zones=landLayer.selectAll('path').data(coastline.features).join('path').attr('class','zone-shape').attr('fill','#edf2ef')
    .on('click',(_,d)=>{hide();chooseZone(Number(d.id))})
  function fitLabels(){
    const bounds=svg.node()!.getBoundingClientRect()
    const panels=Array.from(document.querySelectorAll('.map-readout,.map-tools,.origin-profile,.matrix-inset,.map-key'))
      .map(node=>node.getBoundingClientRect()).filter(box=>box.width)
    const labels=Array.from(places.node()!.querySelectorAll('text'))
    const boxes=labels.map(label=>label.getBoundingClientRect())
    labels.forEach((label,i)=>{
      const {left,top,right,bottom}=boxes[i]
      const clipped=left<bounds.left+3 || right>bounds.right-3 || top<bounds.top+3 || bottom>bounds.bottom-3
      const covered=panels.some(box=>left<box.right && right>box.left && top<box.bottom && bottom>box.top)
      label.style.visibility=clipped || covered?'hidden':'visible'
    })
  }
  const camera=zoom<SVGSVGElement,unknown>().scaleExtent([1,8])
    .filter(e=>e.type!=='dblclick' && !e.button)
    .wheelDelta(e=>-e.deltaY*(e.deltaMode===1?.05:e.deltaMode?1:.0022)*(e.ctrlKey?4.5:1))
    .on('start.inspect',()=>{movingCamera=true;hide()})
    .on('end.inspect',()=>{movingCamera=false;fitLabels()})
    .on('zoom',e=>{
      cameraScale=e.transform.k
      scene.attr('transform',e.transform.toString())
      places.style('--map-k',e.transform.k)
      if(highlightOrigin.attr('display')===null){
        highlightOrigin.attr('r',3.6/cameraScale)
        highlightDest.attr('r',3.8/cameraScale)
      }
      const at=center.get(watched)
      if(at){
        target.attr('transform','translate('+at+') scale('+1/e.transform.k+')')
        const [x,y]=e.transform.apply(at)
        const w=mapWidth
        const half=Number(nameplate.attr('width'))/2
        const dx=Math.max(half+6-x,Math.min(0,w-6-half-x))
        const dy=y<40?55:0
        nameplate.attr('x',dx-half).attr('y',dy-39)
        targetLabel.attr('x',dx).attr('y',dy-23)
      }
    })
  svg.call(camera)
  function zoomTo(factor:number) {
    const t=svg.transition().duration(reduced()?0:260).ease(easeCubicOut)
    if(factor)t.call(camera.scaleBy,factor)
    else t.call(camera.transform,zoomIdentity)
  }
  document.getElementById('zoom-in')!.onclick=()=>zoomTo(1.55)
  document.getElementById('zoom-out')!.onclick=()=>zoomTo(1/1.55)
  document.getElementById('zoom-reset')!.onclick=()=>zoomTo(0)
  let current:{r:Result;f:Filters}|undefined, bundled=false
  let lightTimer:ReturnType<typeof setTimeout>|undefined
  function retractRoutes(clock:Filters['clock']){
    retiring.selectAll('*').remove()
    if(reduced())return
    const ghost=retiring.append('g').attr('class','retiring-routes')
    const end=clock==='pickup'?1:-1
    routes.selectAll<SVGPathElement,Link>('.ribbon').each(function(){
      const growth=this.getAnimations().find(a=>a.id==='flow-growth')
      const progress=growth?.effect?.getComputedTiming().progress
      const offset=growth?end*(1-(progress??0)):0
      const path=this.cloneNode(false) as SVGPathElement
      path.setAttribute('stroke-dasharray','1 1')
      ghost.node()!.append(path)
      path.animate([{strokeDashoffset:String(offset)},{strokeDashoffset:String(end)}],
        {id:'flow-retract',duration:160,easing:'cubic-bezier(.45,.05,.82,.5)',fill:'forwards'})
    })
    const fade=ghost.node()!.animate([{opacity:.78},{opacity:0}],{duration:165,easing:'ease-in',fill:'forwards'})
    fade.onfinish=()=>ghost.remove()
  }
  function focusZone(id:number,animate:boolean,r:Result,f:Filters){
    watched=id
    const pt=center.get(id)
    if(!pt){target.attr('display','none');return}
    target.attr('display',null)
    targetLabel.attr('display',null).text(manifest.zones[id].name)
    const {width:w,height:h}=svg.node()!.getBoundingClientRect()
    if(!w || !h)return
    nameplate.attr('width',Math.ceil(targetLabel.node()!.getComputedTextLength())+18)
    const compact=w<670
    // Frame the selected zone together with the weighted center of its main partners.
    const flows=r.comparison?.deltaFlows??r.mapFlows
    let dx=0,dy=0,weight=0
    for(const flow of flows.slice(0,18)){
      const partner=center.get(f.clock==='pickup'?flow.d:flow.o)
      if(!partner)continue
      const volume=Math.abs(flow.n)
      dx+=(pt[0]-partner[0])*volume
      dy+=(pt[1]-partner[1])*volume
      weight+=volume
    }
    dx/=weight||1
    dy/=weight||1
    const k=Math.max(1.1,Math.min(compact?1.5:1.85,w*.32/(Math.abs(dx)||1),h*.32/(Math.abs(dy)||1)))
    const cx=w*(compact ? .50 : .47)+dx*k*.45
    const cy=h*(compact && h>=490 ? .42 : .48)+dy*k*.30
    const hideName=h<400 || Number(nameplate.attr('width'))>Math.min(230,w*.56)
    nameplate.attr('display',hideName?'none':null)
    targetLabel.attr('display',hideName?'none':null)
    focusTransform=zoomIdentity.translate(cx,cy).scale(k).translate(-pt[0],-pt[1])
    svg.interrupt()
    if(animate && !reduced()){
      svg.transition().duration(560).ease(easeCubicInOut).call(camera.transform,focusTransform)
      target.node()!.animate([{opacity:0},{opacity:1}],{duration:250,easing:'ease-out'})
    }else svg.call(camera.transform,focusTransform)
  }
  function curveBetween(start:Point,end:Point,originBorough:number,destBorough:number){
    const [x,y]=start,[u,v]=end,dx=u-x,dy=v-y
    if(bundled) {
      // Keep both controls between the endpoints along the travel axis.
      // This prevents local routes from doubling back around a distant hub.
      const anchors=hubs.map(projected)
      const corridor=projected([-73.957,40.723])
      const len=Math.hypot(dx,dy)||1
      const ux=dx/len,uy=dy/len
      const control=(hub:Point,from:number,to:number):Point=>{
        const hx=.56*hub[0]+.44*corridor[0]-x
        const hy=.56*hub[1]+.44*corridor[1]-y
        const along=Math.max(from*len,Math.min(to*len,hx*ux+hy*uy))
        const side=Math.max(-.33*len,Math.min(.33*len,hy*ux-hx*uy))+Math.min(3,.11*len)
        return [x+along*ux-side*uy,y+along*uy+side*ux]
      }
      const a=control(anchors[originBorough],.14,.46)
      const b=control(anchors[destBorough],.54,.86)
      return bundle([start,a,b,end])!
    }
    return 'M'+x+','+y+' Q'+((x+u)/2-dy*.20)+','+((y+v)/2+dx*.20)+' '+u+','+v
  }
  function drawRoutes(animate=false,morph=false,grow=false,growClock:Filters['clock']='pickup') {
    if(!current)return
    const {r,f}=current, cmp=r.comparison
    const anchors=hubs.map(projected)
    const links:Link[]=[]
    const data=cmp?.deltaFlows??r.mapFlows
    for(const flow of data){
      const a=center.get(flow.o),b=center.get(flow.d)
      if(!a || !b)continue
      const orig=manifest.zones[flow.o],dest=manifest.zones[flow.d]
      links.push({start:a,end:b,oId:flow.o,dId:flow.d,origin:boroughs.indexOf(orig.borough),dest:boroughs.indexOf(dest.borough),
        n:Math.abs(flow.n),delta:flow.n,key:flow.o+'-'+flow.d,title:orig.name+' → '+dest.name})
    }
    const highest=max(links,d=>d.n) || 1
    const width=scaleSqrt().domain([0,highest]).range(f.zone?[.52,3.2]:[.42,3.6])
    const color=(d:Link)=>cmp?(d.delta<0?negative:positive):colors[d.origin]
    const shapes=new Map(links.map(link=>[link,curveBetween(link.start,link.end,link.origin,link.dest)]))
    const shapeFor=(link:Link)=>shapes.get(link)!
    const softTransition=animate && !grow && !morph && !reduced()
    const groups=routes.selectAll<SVGGElement,Link>('g.route').data(links,d=>d.key).join(
      enter=>{
        const g=enter.append('g').attr('class','route')
        g.append('path').attr('class','ribbon').attr('pathLength',1)
        g.append('path').attr('class','bearing').attr('pointer-events','none')
        g.append('path').attr('class','route-hit')
        g.append('circle').attr('class','endpoint').attr('pointer-events','none')
        if(softTransition)g.each(function(){
          this.animate([{opacity:0},{opacity:1}],{duration:220,easing:'ease-out'})
        })
        return g
      },
      update=>update,
      exit=>{
        if(softTransition){
          exit.each(function(){
            const node=this as SVGGElement
            node.classList.remove('route')
            node.style.pointerEvents='none'
            retiring.node()!.append(node)
            const fade=node.animate([{opacity:1},{opacity:0}],{duration:170,easing:'ease-out',fill:'forwards'})
            fade.onfinish=()=>node.remove()
          })
        }else exit.remove()
      }).order()
    // Limit simultaneous beacons to the busiest routes, while retaining every mapped line.
    groups.each(function(d,i){
      const beacon=select(this).selectAll<SVGGElement,Link>('g.traveller').data(i<36?[d]:[]).join(enter=>{
        const group=enter.append('g').attr('class','traveller').attr('aria-hidden','true').attr('pointer-events','none')
        for(const cls of ['signal-rim','signal-core'])group.append('path').attr('class',cls).attr('pathLength',100)
        return group
      })
      const distance=Math.hypot(d.end[0]-d.start[0],d.end[1]-d.start[1])
      beacon.style('--travel-time',(900+Math.min(1300,distance*3)+(i%7)*47)+'ms')
        .style('--travel-delay',(i%11)*43+'ms')
    })
    groups.select<SVGCircleElement>('.endpoint')
      .attr('display',(_,i)=>(f.zone || f.pair>=0) && i<18?null:'none')
      .attr('cx',d=>growClock==='pickup'?d.end[0]:d.start[0])
      .attr('cy',d=>growClock==='pickup'?d.end[1]:d.start[1])
      .attr('fill',color).attr('r',d=>.85+width(d.n)*.44)
    const ribbons=groups.select<SVGPathElement>('.ribbon').interrupt().attr('stroke',color)
      .attr('stroke-opacity',d=>(f.zone || f.pair>=0 ? .57 : .46)+.39*Math.sqrt(d.n/highest)).attr('stroke-width',d=>width(d.n))
    if(grow && !reduced()){
      const distance=(d:Link)=>Math.hypot(d.end[0]-d.start[0],d.end[1]-d.start[1])
      const longest=max(links,distance) || 1
      ribbons.attr('pathLength',1).each(function(link,index){
        const reach=distance(link)/longest
        const delay=72+40*reach+index%6*7,duration=250+115*reach
        this.getAnimations().filter(a=>a.id==='flow-growth').forEach(a=>a.cancel())
        // A negative offset reveals an arrival from its selected destination back to the origin.
        this.animate([{strokeDasharray:'1 1',strokeDashoffset:growClock==='pickup'?'1':'-1'},
          {strokeDasharray:'1 1',strokeDashoffset:'0'}],
          {id:'flow-growth',duration,delay,fill:'backwards',easing:'cubic-bezier(.21,.72,.22,1)'})
        const arrow=this.parentElement?.querySelector('.bearing')
        if(arrow)arrow.animate([{opacity:0},{opacity:1}],
          {id:'flow-bearing',delay:delay+duration*.48,duration:90,fill:'backwards'})
      })
    }
    groups.selectAll<SVGPathElement,Link>('.traveller path').each(function(){
      const link=select(this.parentNode as SVGGElement).datum() as Link
      this.setAttribute('d',shapeFor(link))
    })
    if(morph && !reduced()){
      ribbons.transition().duration(380).ease(easeCubicOut).attrTween('d',function(d){
        const before=pathSamples(this),target=shapeFor(d)
        const guide=document.createElementNS('http://www.w3.org/2000/svg','path')
        guide.setAttribute('d',target)
        const after=pathSamples(guide)
        const signals=this.parentElement!.querySelectorAll('.traveller path')
        return t=>{
          const shape=t===1?target:'M'+before.map(([x,y],i)=>
            (x+(after[i][0]-x)*t)+','+(y+(after[i][1]-y)*t)).join('L')
          signals.forEach(signal=>signal.setAttribute('d',shape))
          return shape
        }
      })
    }else ribbons.attr('d',shapeFor)
    groups.select('.route-hit').attr('d',shapeFor).attr('stroke-width',d=>Math.max(width(d.n),5))
    const placedArrows:Point[]=[]
    groups.select<SVGPathElement>('.bearing').interrupt().each(function(d){
      const mark=select(this)
      if(placedArrows.length>=16){mark.attr('d',null);return}
      const guide=this.parentElement!.querySelector<SVGPathElement>('.route-hit')!
      const length=guide.getTotalLength()
      if(length<22){mark.attr('d',null);return}
      const pt=guide.getPointAtLength(length*.62)
      if(placedArrows.some(([ax,ay])=>Math.hypot(pt.x-ax,pt.y-ay)<20)){mark.attr('d',null);return}
      placedArrows.push([pt.x,pt.y])
      const next=guide.getPointAtLength(length*.62+1)
      const angle=180*Math.atan2(next.y-pt.y,next.x-pt.x)/Math.PI
      mark.attr('d','M-2.5,-2.5L1,0L-2.5,2.5').attr('fill','none').attr('stroke',color(d))
        .attr('stroke-width',1.5).attr('transform','translate('+pt.x+','+pt.y+') rotate('+angle+')').attr('opacity',1)
      if(morph && !reduced())mark.attr('opacity',0).transition().delay(240).duration(130).attr('opacity',1)
    })
    groups.on('click',(_,d)=>{hide();choosePair(d.origin*5+d.dest)})
    routes.selectAll('path.focus-line').remove()
    if(animate && !f.zone && !grow && !morph && links.length && !reduced() && !svg.node()!.closest('.playing')) {
      const trace=routes.append('path').attr('class','focus-line').attr('pathLength',1).attr('d',shapeFor(links[0]))
      trace.on('animationend',()=>trace.remove())
    }
    zones.attr('fill',d=>shade((cmp?.deltaHeat??r.heatZones)[Number(d.id)]??0,!!cmp))
      .classed('selected-zone',d=>Number(d.id)===f.zone)
    places.selectAll('*').remove()
    const offsets:Point[]=[[-9,-10],[1,16],[8,-8],[5,-9],[-2,16]]
    boroughs.forEach((s,i)=>{
      const [x,y]=anchors[i]
      const selected=center.get(f.zone)
      if(selected && Math.hypot(x-selected[0],y-selected[1])<54)return
      places.append('text').attr('class','map-label').attr('x',x+offsets[i][0]).attr('y',y+offsets[i][1])
        .attr('text-anchor',i===0?'end':i===2?'start':'middle').text(s)
    })
    const [wx,wy]=projected([-74.012,40.578])
    places.append('text').attr('class','water').attr('x',wx).attr('y',wy).attr('text-anchor','middle').text('Lower New York Bay')
    fitLabels()
    const visible=links.reduce((sum,l)=>sum+l.n,0),part=r.total?(100*visible/r.total).toFixed(1):'0.0'
    document.getElementById('map-legend')!.textContent=links.length+' zone routes · '+(cmp?'ranked by absolute daily change':part+'% of selected trips')
    document.getElementById('map-peak')!.textContent=links.length?format(Math.round(links[0].n*10)/10)+(cmp?' trips/day':' trips'):'0 trips'
  }
  function layout() {
    const {width:w,height:h}=svg.node()!.getBoundingClientRect()
    if(!w || !h)return
    mapWidth=w
    svg.attr('viewBox','0 0 '+w+' '+h)
    const compact=w<670
    const left=compact?12:Math.min(98,w*.095)
    const right=compact?12:Math.min(285,w*.25)
    const bottom=compact && h>=490?196:22
    const top=compact?Math.min(100,h*.24):22
    projection.fitExtent([[left,top],[w-right,Math.max(top+30,h-bottom)]],coastline)
    const grid:string[]=[]
    for(let i=0;i<=20;i++){
      const lon=-75+i*.1,lat=39.7+i*.1
      grid.push('M'+projected([lon,39.7])+'V'+projected([lon,41.7])[1])
      grid.push('M'+projected([-75,lat])+'H'+projected([-73,lat])[0])
    }
    graticule.selectAll('path').data(grid).join('path').attr('d',d=>d)
    zones.attr('d',d=>path(d))
    for(const z of coastline.features)center.set(Number(z.id),path.centroid(z))
    camera.translateExtent([[-w*.35,-h*.35],[w*1.35,h*1.35]])
    drawRoutes()
    if(watched && current)focusZone(watched,false,current.r,current.f)
  }
  new ResizeObserver(fitLabels).observe(document.querySelector('.matrix-inset')!)
  new IntersectionObserver(([entry])=>routes.classed('signals-offscreen',!entry.isIntersecting)).observe(svg.node()!)
  new ResizeObserver(layout).observe(svg.node()!)
  layout()
  return {
    update(r:Result,f:Filters){
      const prev=current?.f
      const growClock:Filters['clock']=!f.zone && f.pair>=0?'pickup':f.clock
      const prevClock:Filters['clock']=!prev?.zone && (prev?.pair??-1)>=0?'pickup':(prev?.clock??f.clock)
      const zoneChanged=(prev?.zone??0)!==f.zone
      const pairChanged=!f.zone && !(prev?.zone) && (prev?.pair??-1)!==f.pair
      const grow=(f.zone!==0 && (zoneChanged || f.clock!==prev?.clock)) || (f.pair>=0 && pairChanged)
      const changed=zoneChanged || pairChanged || grow
      if(changed){
        clearTimeout(lightTimer)
        retractRoutes(prevClock)
        routes.selectAll('*').remove()
        routes.classed('signals-ready',false).classed('entering-place',true)
        if(zoneChanged || f.zone){
          focusZone(f.zone,true,r,f)
          if(!f.zone || !center.has(f.zone))zoomTo(0)
        }
      }
      if(!!current?.r.comparison!==!!r.comparison)updateKey(!!r.comparison)
      current={r,f};hide();drawRoutes(true,false,grow,growClock)
      const hasSignals=!!f.zone || f.pair>=0
      if(changed){
        const light=()=>routes.classed('entering-place',false).classed('signals-ready',hasSignals)
        if(grow && !reduced())lightTimer=setTimeout(light,515)
        else light()
      }else routes.classed('signals-ready',hasSignals)
    },
    setBundle(on:boolean){
      if(bundled===on)return
      hide();bundled=on
      const growClock:Filters['clock']=current && !current.f.zone && current.f.pair>=0?'pickup':(current?.f.clock??'pickup')
      drawRoutes(true,true,false,growClock)
    },
    hasZone(id:number){return center.has(id)},
    preview(pair:number){
      if(pair<0 && !routes.classed('previewing'))return
      routes.classed('previewing',pair>=0)
      routes.selectAll<SVGGElement,Link>('.route')
        .classed('preview-route',d=>d.origin*5+d.dest===pair)
    },
    spotlight(originId:number,destId=0){
      hide()
      if(originId<=0)return
      spotlit=true
      zones.classed('map-hover',d=>{
        const zid=Number(d.id)
        return (originId>0 && zid===originId) || (destId>0 && zid===destId)
      })
      if(destId>0){
        const key=originId+'-'+destId
        routes.classed('previewing',true)
        let matchedPath:string|null=null
        routes.selectAll<SVGGElement,Link>('.route').classed('preview-route',function(d){
          const hit=d.key===key
          if(hit)matchedPath=this.querySelector('.ribbon')?.getAttribute('d')??null
          return hit
        })
        const a=center.get(originId),b=center.get(destId)
        const orig=manifest.zones[originId],dest=manifest.zones[destId]
        if(a && b && orig && dest){
          highlight.attr('d',matchedPath??curveBetween(a,b,boroughs.indexOf(orig.borough),boroughs.indexOf(dest.borough)))
          placePins(a,b)
        }
        if(orig && dest){
          inspectedCell=document.querySelector('[data-cell="'+(boroughs.indexOf(orig.borough)*5+boroughs.indexOf(dest.borough))+'"]')
          inspectedCell?.classList.add('route-active')
        }
      }else{
        routes.classed('previewing',true)
        routes.selectAll<SVGGElement,Link>('.route')
          .classed('preview-route',d=>d.oId===originId || d.dId===originId)
      }
    },
    settle(){
      clearTimeout(lightTimer)
      if(movingCamera && watched)svg.interrupt().call(camera.transform,focusTransform)
      else svg.interrupt()
      retiring.selectAll('*').remove()
      routes.selectAll('*').interrupt()
      for(const animation of svg.node()!.getAnimations({subtree:true}))animation.cancel()
      routes.classed('entering-place',false).classed('signals-ready',!!watched || (current?.f.pair??-1)>=0)
      drawRoutes()
    },
    core(){
      const {width:w,height:h}=svg.node()!.getBoundingClientRect(),pt=projected([-73.955,40.75])
      const transform=zoomIdentity.translate(w*(w<650?.5:.46),h*(w<650?.38:.47)).scale(2.6).translate(-pt[0],-pt[1])
      svg.transition().duration(reduced()?0:420).ease(easeCubicOut).call(camera.transform,transform)
    },
    fit(){zoomTo(0)}
  }
}
